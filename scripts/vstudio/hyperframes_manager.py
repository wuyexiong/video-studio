"""Detect, inspect, stop, and on-demand start local `hyperframes preview` background servers."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import time
import urllib.request
import webbrowser
from http import HTTPStatus
from pathlib import Path
from typing import Any

from .config import FFMPEG, LOCAL_CONFIG, LSOF_BIN, NODE_BIN, NO_PROXY_OPENER, _version_sort_key

_ONE_SHOT_PREVIEW_FLAGS = {
    "--list", "--status", "--stop", "--kill-all", "--help", "-h", "--selection", "--context", "--version", "-v",
    "--background", "--json",
}
_VALUE_FLAGS = {
    "--port", "--browser-path", "--user-data-dir", "--remote-debugging-port", "--context-fields", "--context-detail",
}
_LSOF_PORT_RE = re.compile(r":(\d+)$")


def hyperframes_state_previews_dir() -> Path:
    """Resolve HyperFrames' preview lifecycle state directory (`~/.local/state/hyperframes/previews`)."""
    xdg_state = (os.environ.get("XDG_STATE_HOME") or "").strip()
    base = Path(xdg_state).expanduser() if xdg_state else (Path.home() / ".local" / "state")
    return base / "hyperframes" / "previews"


def hyperframes_running_dir() -> Path:
    return Path.home() / ".hyperframes" / "running"


def _normalize_hf_dir_key(project_dir: str | Path) -> str:
    resolved = str(Path(project_dir).expanduser().resolve()).replace("\\", "/")
    return resolved.lower() if os.name == "nt" else resolved


def preview_session_file_for_dir(project_dir: str | Path, previews_dir: Path | None = None) -> Path:
    key = hashlib.sha256(_normalize_hf_dir_key(project_dir).encode("utf-8")).hexdigest()[:16]
    return (previews_dir or hyperframes_state_previews_dir()) / f"{key}.json"


def is_hyperframes_project_dir(path: str | Path) -> bool:
    try:
        p = Path(path).expanduser().resolve()
        return p.is_dir() and (p / "hyperframes.json").is_file()
    except OSError:
        return False


def discover_hyperframes_subdirs(proj_dir: str | Path) -> list[dict[str, str]]:
    """Find direct child directories containing `hyperframes.json` inside a Video Studio project."""
    out: list[dict[str, str]] = []
    try:
        root = Path(proj_dir).expanduser().resolve()
        if not root.is_dir():
            return out
        for entry in sorted(root.iterdir(), key=lambda p: p.name.lower()):
            if not entry.name.startswith(".") and entry.is_dir() and (entry / "hyperframes.json").is_file():
                resolved = entry.resolve()
                out.append({"projectDir": str(resolved), "projectName": resolved.name})
    except OSError:
        return out
    return out


def detect_hyperframes_executable(explicit: str | None = None, node_bin: str | None = None) -> str:
    """Resolve the `hyperframes` CLI executable even under minimal Finder/Dock PATH."""
    override = explicit or os.environ.get("VSTUDIO_HYPERFRAMES") or LOCAL_CONFIG.get("hyperframes_bin")
    if override and Path(str(override)).expanduser().is_file():
        return str(Path(str(override)).expanduser())
    found = shutil.which("hyperframes")
    if found:
        return found

    resolved_node = node_bin or NODE_BIN
    candidates: list[Path] = []
    if resolved_node and resolved_node != "node":
        node_p = Path(resolved_node).expanduser()
        candidates.append(node_p.parent / "hyperframes")
        try:
            candidates.append(node_p.resolve().parent / "hyperframes")
        except OSError:
            pass

    home = Path.home()
    fnm_dir = os.environ.get("FNM_DIR")
    if fnm_dir:
        candidates.append(Path(fnm_dir).expanduser() / "aliases" / "default" / "bin" / "hyperframes")
    candidates.extend([
        home / ".local" / "share" / "fnm" / "aliases" / "default" / "bin" / "hyperframes",
        home / "Library" / "Application Support" / "fnm" / "aliases" / "default" / "bin" / "hyperframes",
        home / ".fnm" / "aliases" / "default" / "bin" / "hyperframes",
        home / ".volta" / "bin" / "hyperframes",
        home / ".local" / "share" / "mise" / "shims" / "hyperframes",
        home / ".asdf" / "shims" / "hyperframes",
        home / ".nodenv" / "shims" / "hyperframes",
        home / ".npm-global" / "bin" / "hyperframes",
        home / "n" / "bin" / "hyperframes",
        home / ".local" / "bin" / "hyperframes",
        Path("/opt/homebrew/bin/hyperframes"),
        Path("/usr/local/bin/hyperframes"),
        Path("/usr/bin/hyperframes"),
    ])
    for cand in candidates:
        try:
            if cand.is_file():
                return str(cand)
        except OSError:
            continue

    for base, rel_parts in (
        (home / ".local" / "share" / "fnm" / "node-versions", ("installation", "bin", "hyperframes")),
        (home / "Library" / "Application Support" / "fnm" / "node-versions", ("installation", "bin", "hyperframes")),
        (home / ".nvm" / "versions" / "node", ("bin", "hyperframes")),
    ):
        try:
            if base.is_dir():
                vers = sorted((d for d in base.iterdir() if d.is_dir()), key=lambda p: _version_sort_key(p.name), reverse=True)
                for vd in vers:
                    cand = vd.joinpath(*rel_parts)
                    if cand.is_file():
                        return str(cand)
        except OSError:
            continue
    return ""


def _tokenize_command(cmd: str) -> list[str]:
    try:
        return shlex.split(cmd)
    except ValueError:
        return cmd.split()


def is_hyperframes_preview_server_command(cmd: str) -> bool:
    """Return True strictly for long-running `hyperframes preview` server processes (excluding one-shot CLI queries)."""
    low = (cmd or "").lower()
    if "hyperframes" not in low or "preview" not in low or "chrome-headless-shell" in low or "--hyperframes-owned-browser" in low:
        return False
    tokens = _tokenize_command(cmd)
    hf_idx = next((i for i, t in enumerate(tokens[:4]) if os.path.basename(t).lower() in {"hyperframes", "hyperframes.mjs", "hyperframes.js"}), -1)
    if hf_idx < 0 or hf_idx + 1 >= len(tokens) or tokens[hf_idx + 1] != "preview":
        return False
    return not any(tok.split("=", 1)[0] in _ONE_SHOT_PREVIEW_FLAGS for tok in tokens[hf_idx + 2 :])


def _extract_preview_positional_dir(cmd: str) -> str:
    tokens = _tokenize_command(cmd)
    hf_idx = next((i for i, t in enumerate(tokens[:4]) if os.path.basename(t).lower() in {"hyperframes", "hyperframes.mjs", "hyperframes.js"}), -1)
    if hf_idx < 0 or hf_idx + 2 >= len(tokens):
        return ""
    skip_next = False
    for tok in tokens[hf_idx + 2 :]:
        if skip_next:
            skip_next = False
            continue
        if tok.startswith("-"):
            skip_next = tok in _VALUE_FLAGS
            continue
        return tok
    return ""


def _read_process_table() -> dict[int, dict[str, Any]]:
    procs: dict[int, dict[str, Any]] = {}
    try:
        res = subprocess.run(["/bin/ps", "-axo", "pid=,ppid=,pgid=,rss=,etime=,command="], capture_output=True, text=True, timeout=4.0, check=False)
        if res.returncode != 0:
            return procs
    except Exception:
        return procs
    for line in (res.stdout or "").splitlines():
        parts = line.strip().split(None, 5)
        if len(parts) < 6:
            continue
        try:
            pid, ppid, pgid, rss_kb = int(parts[0]), int(parts[1]), int(parts[2]), int(parts[3])
        except ValueError:
            continue
        procs[pid] = {"pid": pid, "ppid": ppid, "pgid": pgid, "rssBytes": max(0, rss_kb) * 1024, "uptime": parts[4].strip(), "command": parts[5]}
    return procs


def _collect_descendants(root_pid: int, children_by_ppid: dict[int, list[int]]) -> list[int]:
    descendants: list[int] = []
    seen = {root_pid}
    stack = list(children_by_ppid.get(root_pid, ()))
    while stack:
        cur = stack.pop()
        if cur not in seen:
            seen.add(cur)
            descendants.append(cur)
            stack.extend(children_by_ppid.get(cur, ()))
    return descendants


def _load_saved_sessions(previews_dir: Path | None = None) -> dict[int, dict[str, Any]]:
    by_pid: dict[int, dict[str, Any]] = {}
    sdir = previews_dir or hyperframes_state_previews_dir()
    if not sdir.is_dir():
        return by_pid
    for jf in list(sdir.glob("*.json")):
        try:
            obj = json.loads(jf.read_text(encoding="utf-8"))
            if isinstance(obj, dict) and isinstance(obj.get("pid"), int) and obj["pid"] > 0:
                obj["_sessionFile"] = str(jf)
                by_pid[int(obj["pid"])] = obj
        except Exception:
            continue
    return by_pid


def _probe_hyperframes_config(port: int, timeout: float = 0.25) -> dict[str, Any] | None:
    if port <= 0:
        return None
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{int(port)}/__hyperframes_config", method="GET")
        with NO_PROXY_OPENER.open(req, timeout=timeout) as resp:
            if resp.status != 200:
                return None
            obj = json.loads(resp.read(8192).decode("utf-8", errors="ignore"))
        return obj if isinstance(obj, dict) and obj.get("isHyperframes") is True else None
    except Exception:
        return None


def _lookup_listening_ports_by_pid(pids: list[int]) -> dict[int, int]:
    if not pids:
        return {}
    out: dict[int, int] = {}
    try:
        res = subprocess.run([LSOF_BIN, "-a", "-p", ",".join(str(int(p)) for p in pids), "-iTCP", "-sTCP:LISTEN", "-P", "-n", "-Fpn"], capture_output=True, text=True, timeout=3.0, check=False)
    except Exception:
        return out
    cur_pid = 0
    for line in (res.stdout or "").splitlines():
        if line.startswith("p") and line[1:].isdigit():
            cur_pid = int(line[1:])
        elif line.startswith("n") and cur_pid > 0 and cur_pid not in out:
            m = _LSOF_PORT_RE.search(line[1:].strip())
            if m:
                out[cur_pid] = int(m.group(1))
    return out


def _lookup_process_cwd(pid: int) -> str:
    try:
        res = subprocess.run([LSOF_BIN, "-a", "-p", str(int(pid)), "-d", "cwd", "-Fn"], capture_output=True, text=True, timeout=2.0, check=False)
        for line in (res.stdout or "").splitlines():
            if line.startswith("n") and len(line) > 1:
                return line[1:].strip()
    except Exception:
        pass
    return ""


def _resolve_parent_vstudio_project(hf_dir: str) -> tuple[str, str]:
    if not hf_dir:
        return "", ""
    try:
        p = Path(hf_dir).expanduser().resolve()
        parent = p.parent
        if parent != p and parent.is_dir() and any(parent.glob("video_project*.json")):
            return str(parent), parent.name
    except OSError:
        pass
    return "", ""


def _is_chrome_process(cmd: str) -> bool:
    low = (cmd or "").lower()
    return "chrome-headless-shell" in low or "chromium" in low or "--hyperframes-owned-browser" in low


def list_running_hyperframes_previews(
    recent_project_dirs: list[str] | None = None,
    previews_dir: Path | None = None,
    procs: dict[int, dict[str, Any]] | None = None,
    probe_fn=_probe_hyperframes_config,
) -> list[dict[str, Any]]:
    """Return all currently running `hyperframes preview` servers with process-tree memory & port metadata."""
    table = procs if procs is not None else _read_process_table()
    if not table:
        return []
    children_by_ppid: dict[int, list[int]] = {}
    for pid, info in table.items():
        children_by_ppid.setdefault(int(info["ppid"]), []).append(pid)

    matched_pids = {pid for pid, info in table.items() if is_hyperframes_preview_server_command(str(info.get("command") or ""))}
    root_pids = sorted(pid for pid in matched_pids if int(table[pid]["ppid"]) not in matched_pids)
    if not root_pids:
        return []

    saved_by_pid = _load_saved_sessions(previews_dir=previews_dir)
    missing_port_pids = [pid for pid in root_pids if not int((saved_by_pid.get(pid) or {}).get("port") or 0)]
    lsof_ports = _lookup_listening_ports_by_pid(missing_port_pids) if (missing_port_pids and procs is None) else {}
    recent_set = {str(Path(d).expanduser().resolve()) for d in (recent_project_dirs or []) if d}
    items: list[dict[str, Any]] = []

    for pid in root_pids:
        root_info = table[pid]
        desc = _collect_descendants(pid, children_by_ppid)
        tree_pids = [pid, *desc]
        node_rss = chrome_rss = node_cnt = chrome_cnt = 0
        for tp in tree_pids:
            t_info = table.get(tp)
            if not t_info:
                continue
            r_bytes = int(t_info.get("rssBytes") or 0)
            if _is_chrome_process(str(t_info.get("command") or "")):
                chrome_rss += r_bytes
                chrome_cnt += 1
            else:
                node_rss += r_bytes
                node_cnt += 1

        saved = saved_by_pid.get(pid) or {}
        port = int(saved.get("port") or 0) or int(lsof_ports.get(pid) or 0)
        cfg = probe_fn(port) if port > 0 else None
        proj_dir = str((cfg or {}).get("projectDir") or saved.get("projectDir") or "").strip()
        if not proj_dir and procs is None:
            cwd = _lookup_process_cwd(pid)
            pos = _extract_preview_positional_dir(str(root_info.get("command") or ""))
            if cwd and pos:
                proj_dir = str((Path(cwd) / pos).resolve())
            elif cwd:
                proj_dir = str(Path(cwd).resolve())
        if proj_dir:
            try:
                proj_dir = str(Path(proj_dir).expanduser().resolve())
            except OSError:
                pass

        proj_name = str((cfg or {}).get("projectName") or (Path(proj_dir).name if proj_dir else f"hyperframes-{pid}"))
        parent_dir, parent_name = _resolve_parent_vstudio_project(proj_dir)
        server_url = f"http://127.0.0.1:{port}" if port > 0 else ""
        items.append({
            "pid": pid,
            "port": port,
            "projectDir": proj_dir,
            "projectName": proj_name,
            "parentProjectDir": parent_dir,
            "parentProjectName": parent_name,
            "serverUrl": server_url,
            "studioUrl": f"{server_url}/#project/{proj_name}" if server_url else "",
            "rssBytes": node_rss + chrome_rss,
            "nodeRssBytes": node_rss,
            "chromeRssBytes": chrome_rss,
            "processCount": len(tree_pids),
            "nodeProcessCount": node_cnt,
            "chromeProcessCount": chrome_cnt,
            "uptime": str(root_info.get("uptime") or ""),
            "version": str((cfg or {}).get("version") or ""),
            "inRecentProjects": bool(parent_dir and parent_dir in recent_set),
            "descendantPids": desc,
        })

    items.sort(key=lambda x: (not x["inRecentProjects"], x["parentProjectName"].lower(), x["port"] or 99999, x["pid"]))
    return items


def build_hyperframes_status(
    recent_project_dirs: list[str] | None = None,
    history_dirs: list[str] | None = None,
    previews_dir: Path | None = None,
    procs: dict[int, dict[str, Any]] | None = None,
    probe_fn=_probe_hyperframes_config,
) -> dict[str, Any]:
    """Assemble full HyperFrames Preview status: running services, memory totals, and stopped restartable dirs."""
    cli_path = detect_hyperframes_executable()
    running_raw = list_running_hyperframes_previews(recent_project_dirs=recent_project_dirs, previews_dir=previews_dir, procs=procs, probe_fn=probe_fn)
    running_dirs_norm = {_normalize_hf_dir_key(it["projectDir"]) for it in running_raw if it["projectDir"]}
    running_public = [{k: v for k, v in it.items() if k != "descendantPids"} for it in running_raw]

    recent_resolved = [str(Path(d).expanduser().resolve()) for d in (recent_project_dirs or []) if d and Path(d).exists()]
    recent_set = set(recent_resolved)
    stopped: list[dict[str, Any]] = []
    seen_stopped: set[str] = set()

    def _add_stopped(hf_dir_str: str, source: str) -> None:
        if not hf_dir_str or not is_hyperframes_project_dir(hf_dir_str):
            return
        resolved = str(Path(hf_dir_str).expanduser().resolve())
        norm = _normalize_hf_dir_key(resolved)
        if norm in running_dirs_norm or norm in seen_stopped:
            return
        seen_stopped.add(norm)
        parent_dir, parent_name = _resolve_parent_vstudio_project(resolved)
        try:
            mtime = (Path(resolved) / "hyperframes.json").stat().st_mtime
        except OSError:
            mtime = 0.0
        stopped.append({
            "projectDir": resolved,
            "projectName": Path(resolved).name,
            "parentProjectDir": parent_dir,
            "parentProjectName": parent_name,
            "source": source,
            "inRecentProjects": bool(parent_dir and parent_dir in recent_set),
            "updatedAt": round(mtime, 3),
        })

    for proj_dir in recent_resolved:
        for sub in discover_hyperframes_subdirs(proj_dir):
            _add_stopped(sub["projectDir"], "recent-project")
    for hist_dir in history_dirs or []:
        _add_stopped(hist_dir, "stopped-history")

    summary = {
        "runningCount": len(running_public),
        "totalProcessCount": sum(int(it["processCount"]) for it in running_public),
        "totalNodeProcessCount": sum(int(it["nodeProcessCount"]) for it in running_public),
        "totalChromeProcessCount": sum(int(it["chromeProcessCount"]) for it in running_public),
        "totalRssBytes": sum(int(it["rssBytes"]) for it in running_public),
        "totalNodeRssBytes": sum(int(it["nodeRssBytes"]) for it in running_public),
        "totalChromeRssBytes": sum(int(it["chromeRssBytes"]) for it in running_public),
        "stoppedCount": len(stopped),
    }
    return {"ok": True, "cliAvailable": bool(cli_path), "cliPath": cli_path, "summary": summary, "running": running_public, "stopped": stopped}


def _pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        os.kill(int(pid), 0)
        return True
    except (ProcessLookupError, PermissionError, OSError):
        return False


def _cleanup_hyperframes_session_files(
    stopped_pids: set[int], stopped_dirs: set[str], previews_dir: Path | None = None, running_dir: Path | None = None,
) -> None:
    sdir = previews_dir or hyperframes_state_previews_dir()
    norm_dirs = {_normalize_hf_dir_key(d) for d in stopped_dirs if d}
    if sdir.is_dir():
        for jf in list(sdir.glob("*.json")):
            try:
                obj = json.loads(jf.read_text(encoding="utf-8"))
                j_pid = int(obj.get("pid") or 0)
                j_dir = _normalize_hf_dir_key(obj["projectDir"]) if obj.get("projectDir") else ""
                if (j_pid in stopped_pids) or (j_dir and j_dir in norm_dirs and not _pid_alive(j_pid)):
                    jf.unlink(missing_ok=True)
                    jf.with_suffix(".port").unlink(missing_ok=True)
            except Exception:
                continue
    rdir = running_dir or hyperframes_running_dir()
    if rdir.is_dir():
        for pid in stopped_pids:
            try:
                (rdir / str(int(pid))).unlink(missing_ok=True)
            except OSError:
                pass


def stop_hyperframes_previews(
    *,
    stop_all: bool = False,
    pid: int | None = None,
    port: int | None = None,
    project_dir: str | None = None,
    previews_dir: Path | None = None,
    running_dir: Path | None = None,
    grace_timeout_sec: float = 1.8,
) -> dict[str, Any]:
    """Safely terminate verified `hyperframes preview` server(s) and their entire descendant process tree."""
    live = list_running_hyperframes_previews(previews_dir=previews_dir)
    target_norm = _normalize_hf_dir_key(project_dir) if project_dir else ""
    targets = [
        item for item in live
        if stop_all
        or (pid is not None and int(item["pid"]) == int(pid))
        or (port is not None and int(port) > 0 and int(item["port"]) == int(port))
        or (target_norm and item["projectDir"] and _normalize_hf_dir_key(item["projectDir"]) == target_norm)
    ]
    if not targets:
        return {"ok": True, "stopped": [], "reclaimedBytes": 0, "stoppedDirs": []}

    root_pids = [int(t["pid"]) for t in targets]
    all_descendants = {int(dp) for t in targets for dp in (t.get("descendantPids") or [])}
    watched = set(root_pids) | all_descendants

    def _active_watched_pids(candidates: set[int]) -> set[int]:
        alive_cand = {p for p in candidates if _pid_alive(p)}
        if not alive_cand:
            return set()
        ptab = _read_process_table()
        if not ptab:
            return alive_cand
        verified: set[int] = set()
        for p in alive_cand:
            row = ptab.get(p)
            if not row:
                continue
            state_str = str(row.get("state") or "")
            if state_str.startswith("Z"):
                continue
            if p in root_pids:
                if is_hyperframes_preview_server_command(str(row.get("command") or "")):
                    verified.add(p)
            else:
                # Descendant must still have an ancestor in `watched` or be an owned chromium/node child
                ppid = int(row.get("ppid") or 0)
                cmd_low = str(row.get("command") or "").lower()
                if ppid in watched or "hyperframes" in cmd_low or "chrome" in cmd_low or "chromium" in cmd_low:
                    verified.add(p)
        return verified

    for rpid in root_pids:
        try:
            os.kill(rpid, signal.SIGTERM)
        except OSError:
            pass

    deadline = time.monotonic() + max(0.2, float(grace_timeout_sec))
    while time.monotonic() < deadline and _active_watched_pids(watched):
        time.sleep(0.08)

    survivors = _active_watched_pids(watched)
    if survivors:
        for sp in survivors:
            try:
                os.kill(sp, signal.SIGTERM)
            except OSError:
                pass
        end_term = time.monotonic() + 0.6
        while time.monotonic() < end_term:
            survivors = _active_watched_pids(survivors)
            if not survivors:
                break
            time.sleep(0.08)
    if survivors:
        for sp in list(survivors):
            try:
                os.kill(sp, signal.SIGKILL)
            except OSError:
                pass
        time.sleep(0.1)

    remaining_roots = _active_watched_pids(set(root_pids))
    stopped_records: list[dict[str, Any]] = []
    stopped_pids: set[int] = set()
    stopped_dirs: set[str] = set()
    for t in targets:
        rpid = int(t["pid"])
        if rpid not in remaining_roots:
            stopped_pids.add(rpid)
            if t["projectDir"]:
                stopped_dirs.add(str(t["projectDir"]))
            stopped_records.append({
                "pid": rpid, "port": int(t["port"]), "projectName": str(t["projectName"]),
                "projectDir": str(t["projectDir"]), "reclaimedBytes": int(t["rssBytes"]),
            })

    _cleanup_hyperframes_session_files(stopped_pids, stopped_dirs, previews_dir=previews_dir, running_dir=running_dir)
    return {"ok": True, "stopped": stopped_records, "reclaimedBytes": sum(int(r["reclaimedBytes"]) for r in stopped_records), "stoppedDirs": sorted(stopped_dirs)}


def _build_hyperframes_spawn_cmd_and_env(cli_path: str, args: list[str]) -> tuple[list[str], dict[str, str]]:
    env = dict(os.environ)
    extra_dirs: list[str] = []
    for bin_cand in (cli_path, NODE_BIN, FFMPEG):
        if bin_cand:
            bp = Path(bin_cand).expanduser()
            if bp.is_file():
                extra_dirs.append(str(bp.parent))
                try:
                    extra_dirs.append(str(bp.resolve().parent))
                except OSError:
                    pass
    for std_dir in ("/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"):
        if Path(std_dir).is_dir():
            extra_dirs.append(std_dir)
    env["PATH"] = os.pathsep.join(list(dict.fromkeys([*extra_dirs, *(p for p in env.get("PATH", "").split(os.pathsep) if p)])))

    use_node = False
    if NODE_BIN and NODE_BIN != "node" and Path(NODE_BIN).is_file():
        try:
            with Path(cli_path).open("rb") as fh:
                head = fh.read(96)
            use_node = head.startswith(b"#!") and b"node" in head.splitlines()[0]
        except OSError:
            use_node = False
    return ([NODE_BIN, cli_path, *args] if use_node else [cli_path, *args]), env


def open_url_in_system_browser(url: str) -> bool:
    if not url:
        return False
    try:
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost"} or parsed.username or parsed.password or not parsed.port:
            return False
        if sys.platform == "darwin":
            res = subprocess.run(["open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3.0, check=False)
            return res.returncode == 0
        return bool(webbrowser.open(url))
    except Exception:
        return False


def start_hyperframes_preview(project_dir: str | Path, *, open_browser: bool = False, timeout_sec: float = 25.0) -> dict[str, Any]:
    """Start a managed background `hyperframes preview` server for a verified HyperFrames directory."""
    target = Path(project_dir).expanduser().resolve()
    if not target.is_dir():
        raise FileNotFoundError(f"目录不存在：{target}")
    if not (target / "hyperframes.json").is_file():
        raise ValueError(f"目录中未找到 hyperframes.json：{target}")
    cli_path = detect_hyperframes_executable()
    if not cli_path:
        raise RuntimeError("未检测到本机 hyperframes CLI，请先全局安装 hyperframes 或在配置中指定路径。")

    cmd, env = _build_hyperframes_spawn_cmd_and_env(cli_path, ["preview", str(target), "--background", "--no-open", "--json"])
    res = subprocess.run(cmd, cwd=str(target), env=env, capture_output=True, text=True, timeout=timeout_sec, check=False)

    parsed: dict[str, Any] = {}
    for line in reversed((res.stdout or "").splitlines()):
        s = line.strip()
        if s.startswith("{") and s.endswith("}"):
            try:
                obj = json.loads(s)
                if isinstance(obj, dict):
                    parsed = obj
                    break
            except ValueError:
                continue

    if res.returncode != 0 or parsed.get("ok") is False:
        err_obj = parsed.get("error") if isinstance(parsed.get("error"), dict) else {}
        err_msg = str(err_obj.get("message") or (res.stderr or "").strip() or (res.stdout or "").strip() or f"exit {res.returncode}")
        raise RuntimeError(f"启动 HyperFrames Preview 失败：{err_msg}")

    result_obj = parsed.get("result") if isinstance(parsed.get("result"), dict) else {}
    port = int(result_obj.get("port") or 0)
    proj_name = str(result_obj.get("projectName") or target.name)
    server_url = str(result_obj.get("serverUrl") or (f"http://127.0.0.1:{port}" if port else ""))
    studio_url = str(result_obj.get("studioUrl") or (f"{server_url}/#project/{proj_name}" if server_url else ""))
    if open_browser and studio_url:
        open_url_in_system_browser(studio_url)
    return {
        "ok": True,
        "started": {
            "pid": int(result_obj.get("pid") or 0),
            "port": port,
            "projectDir": str(target),
            "projectName": proj_name,
            "serverUrl": server_url,
            "studioUrl": studio_url,
            "reused": str(result_obj.get("state") or "") == "reused",
        },
    }


def open_running_hyperframes_preview(*, port: int | None = None, project_dir: str | None = None, previews_dir: Path | None = None) -> dict[str, Any]:
    """Open a verified running local HyperFrames preview URL in the system default browser."""
    live = list_running_hyperframes_previews(previews_dir=previews_dir)
    target_norm = _normalize_hf_dir_key(project_dir) if project_dir else ""
    matched = next(
        (
            it for it in live
            if (port is not None and int(port) > 0 and int(it["port"]) == int(port))
            or (target_norm and it["projectDir"] and _normalize_hf_dir_key(it["projectDir"]) == target_norm)
        ),
        None,
    )
    if not matched or not matched.get("studioUrl"):
        raise FileNotFoundError("未找到运行中的对应 HyperFrames Preview 服务")
    return {"ok": open_url_in_system_browser(str(matched["studioUrl"])), "url": str(matched["studioUrl"]), "port": int(matched["port"])}


def _parse_opt_int(val: Any, name: str) -> int | None:
    if val is None:
        return None
    try:
        return int(val)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid integer '{name}': {val!r}") from exc


def handle_hyperframes_post(req_path: str, payload: dict[str, Any], state: Any) -> tuple[int, dict[str, Any]]:
    """Dispatch `/api/workspace/hyperframes/{stop,start,open}` POST requests for `workspace_server.py`."""
    if req_path == "/api/workspace/hyperframes/stop":
        try:
            stop_res = stop_hyperframes_previews(
                stop_all=bool(payload.get("all", False)),
                pid=_parse_opt_int(payload.get("pid"), "pid"),
                port=_parse_opt_int(payload.get("port"), "port"),
                project_dir=str(payload.get("projectDir") or "").strip() or None,
            )
        except ValueError as exc:
            return int(HTTPStatus.BAD_REQUEST), {"ok": False, "error": str(exc)}
        state.record_hyperframes_dirs(stop_res.get("stoppedDirs") or [])
        status = build_hyperframes_status(recent_project_dirs=state.list_recent_project_dirs(), history_dirs=state.list_hyperframes_history())
        return int(HTTPStatus.OK), {**stop_res, "status": status}

    if req_path == "/api/workspace/hyperframes/start":
        p_str = str(payload.get("projectDir") or "").strip()
        if not p_str:
            return int(HTTPStatus.BAD_REQUEST), {"ok": False, "error": "Missing 'projectDir'"}
        try:
            res = start_hyperframes_preview(p_str, open_browser=bool(payload.get("openBrowser", False)))
            state.record_hyperframes_dirs([res["started"]["projectDir"]])
            status = build_hyperframes_status(recent_project_dirs=state.list_recent_project_dirs(), history_dirs=state.list_hyperframes_history())
            return int(HTTPStatus.OK), {**res, "status": status}
        except FileNotFoundError as exc:
            return int(HTTPStatus.NOT_FOUND), {"ok": False, "error": str(exc)}
        except Exception as exc:
            return int(HTTPStatus.BAD_REQUEST), {"ok": False, "error": str(exc)}

    if req_path == "/api/workspace/hyperframes/open":
        try:
            res = open_running_hyperframes_preview(
                port=_parse_opt_int(payload.get("port"), "port"),
                project_dir=str(payload.get("projectDir") or "").strip() or None,
            )
            return int(HTTPStatus.OK), res
        except ValueError as exc:
            return int(HTTPStatus.BAD_REQUEST), {"ok": False, "error": str(exc)}
        except FileNotFoundError as exc:
            return int(HTTPStatus.NOT_FOUND), {"ok": False, "error": str(exc)}

    return int(HTTPStatus.NOT_FOUND), {"ok": False, "error": "Not Found"}
