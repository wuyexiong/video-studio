"""Multi-agent isolated Remotion Studio port allocation, bundle staging, and live-reload daemon management."""

import fcntl
import json
import os
import re
import shutil
import signal as py_signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from pathlib import Path

from .config import LOCAL_CONFIG, LSOF_BIN, NODE_BIN, NO_PROXY_OPENER, REMOTION_BIN, RUNTIME_DIR, SKILL_ROOT, sha256_str
from .avatar import resolve_avatar_config, stage_avatar_pack
from .preview_review import compute_and_apply_preview_diff, write_script_review_sheet


PREVIEW_BASE_PORT = 3310


PREVIEW_MAX_SCAN = 50


PREVIEW_LOCK_PATH = RUNTIME_DIR / ".preview_ports.lock"


PREVIEW_REGISTRY_PATH = RUNTIME_DIR / ".preview_servers.json"


_REMOTION_INPUT_PROPS_RE = re.compile(r"window\.remotion_inputProps\s*=\s*(.+?);</script>", re.DOTALL)


_NO_PROXY_OPENER = NO_PROXY_OPENER


def is_port_listening(port: int, host: str = "127.0.0.1") -> bool:
    try:
        with socket.create_connection((host, int(port)), timeout=0.08):
            return True
    except OSError:
        return False


def atomic_write_json(target_path: Path, data: dict, compact: bool = False) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_p = target_path.with_suffix(f".{os.getpid()}.tmp.json")
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")) if compact else json.dumps(data, ensure_ascii=False, indent=2)
    tmp_p.write_text(raw, encoding="utf-8")
    tmp_p.replace(target_path)


def parse_remotion_studio_html(html_text: str, port: int = 0) -> dict:
    """Extract active project metadata from Remotion Studio's index.html payload."""
    m = _REMOTION_INPUT_PROPS_RE.search(html_text or "")
    if m:
        raw_expr = m.group(1).strip()
        try:
            decoded = json.loads(raw_expr)
            if isinstance(decoded, str):
                decoded = json.loads(decoded)
            if isinstance(decoded, dict):
                return {
                    "status": "remotion",
                    "port": int(port),
                    "slug": str(decoded.get("slug") or ""),
                    "previewKey": str(decoded.get("previewKey") or ""),
                    "projectDir": str(decoded.get("projectDir") or ""),
                    "projectTitle": str(decoded.get("projectTitle") or ""),
                    "publicRoot": str(decoded.get("publicRoot") or ""),
                    "bundleVersion": str(decoded.get("bundleVersion") or ""),
                    "engine": str(decoded.get("engine") or "classic"),
                }
        except Exception:
            pass
    if "window.remotion_" in (html_text or ""):
        return {
            "status": "remotion",
            "port": int(port),
            "slug": "",
            "previewKey": "",
            "projectDir": "",
            "projectTitle": "",
            "publicRoot": "",
            "bundleVersion": "",
            "engine": "classic",
        }
    return {"status": "other", "port": int(port)}


def inspect_studio_port(port: int, host: str = "127.0.0.1") -> dict:
    """Probe a local port (bypassing any system HTTP proxy) to check if it serves a Remotion project."""
    if not is_port_listening(port, host=host):
        return {"status": "free", "port": int(port)}
    try:
        req = urllib.request.Request(f"http://{host}:{int(port)}/", method="GET")
        with _NO_PROXY_OPENER.open(req, timeout=0.8) as resp:
            html_text = resp.read().decode("utf-8", errors="ignore")
        return parse_remotion_studio_html(html_text, port=int(port))
    except Exception:
        return {"status": "other", "port": int(port)}


def _port_matches_project(port_info: dict, proj_dir: Path, slug: str, preview_key: str) -> bool:
    if port_info.get("status") != "remotion":
        return False
    p_dir = port_info.get("projectDir", "")
    if p_dir:
        try:
            same_dir = Path(p_dir).resolve() == proj_dir.resolve()
        except Exception:
            same_dir = p_dir == str(proj_dir.resolve())
        if not same_dir:
            return False
        p_key = port_info.get("previewKey", "")
        return (not p_key) or (p_key == preview_key)
    # Backward-compatible match for pre-upgrade Studio processes that only embedded 'slug'
    return bool(slug and port_info.get("slug") == slug)


def resolve_preview_key(slug: str, proj_dir: Path, public_root: Path | None = None) -> str:
    """
    Generate an isolated `public/preview_<key>` folder name for a project.
    Uses clean `preview_<slug>` by default, and automatically appends a 6-char path hash
    if another workspace directory already claimed the same slug.
    """
    pub_dir = public_root or (RUNTIME_DIR / "public")
    safe_slug = re.sub(r"[^A-Za-z0-9_-]+", "_", slug or "project").strip("_") or "project"
    base_key = f"preview_{safe_slug}"
    resolved_dir = str(proj_dir.resolve())
    existing_bundle = pub_dir / base_key / "preview_bundle.json"
    if existing_bundle.is_file():
        try:
            meta = json.loads(existing_bundle.read_text(encoding="utf-8"))
            owner_dir = str(meta.get("projectDir") or "")
            if owner_dir and Path(owner_dir).resolve() != Path(resolved_dir):
                return f"{base_key}_{sha256_str(resolved_dir)[:6]}"
        except Exception:
            pass
    return base_key


def _load_preview_registry() -> dict:
    if PREVIEW_REGISTRY_PATH.is_file():
        try:
            data = json.loads(PREVIEW_REGISTRY_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {}


def _save_preview_registry(reg: dict) -> None:
    atomic_write_json(PREVIEW_REGISTRY_PATH, reg)


def choose_studio_port_from_states(
    proj_dir: Path,
    slug: str,
    preview_key: str,
    requested_port: int | None,
    cached_port: int | None,
    inspector,
    base_port: int = PREVIEW_BASE_PORT,
    max_scan: int = PREVIEW_MAX_SCAN,
) -> tuple[int, bool, dict | None]:
    """
    Pure port-selection policy (unit-testable via custom `inspector(port)`):
    Returns `(selected_port, already_running_this_project, conflict_info_if_shifted)`.
    """
    # 1. Fast-path: check cached port for this exact project
    if cached_port is not None and (requested_port is None or requested_port == cached_port):
        c_info = inspector(int(cached_port))
        if _port_matches_project(c_info, proj_dir, slug, preview_key):
            return int(cached_port), True, None

    conflict_info: dict | None = None
    if requested_port is not None:
        r_info = inspector(int(requested_port))
        if _port_matches_project(r_info, proj_dir, slug, preview_key):
            return int(requested_port), True, None
        if r_info.get("status") == "free":
            return int(requested_port), False, None
        conflict_info = r_info

    # 2. Scan port pool to either reuse an existing Studio serving this project or pick the lowest free port
    first_free: int | None = None
    for p in range(int(base_port), int(base_port) + int(max_scan)):
        if requested_port is not None and p == int(requested_port) and conflict_info is not None:
            continue
        info = inspector(p)
        if _port_matches_project(info, proj_dir, slug, preview_key):
            return p, True, conflict_info
        if first_free is None and info.get("status") == "free":
            first_free = p

    if first_free is not None:
        return first_free, False, conflict_info
    raise RuntimeError(f"No free preview ports available in range {base_port}..{base_port + max_scan - 1}.")


def list_active_studios(base_port: int = PREVIEW_BASE_PORT, max_scan: int = PREVIEW_MAX_SCAN) -> list[dict]:
    active = []
    for p in range(int(base_port), int(base_port) + int(max_scan)):
        info = inspect_studio_port(p)
        if info.get("status") == "remotion":
            active.append(info)
    return active


def print_chapter_timeline_summary(chapters: list[dict], mode_label: str) -> None:
    if not chapters:
        return
    tot = chapters[0].get("globalTotalDurationSec", 0.0)
    tot_mm, tot_ss = divmod(int(round(tot)), 60)
    print(f"\n==> [{mode_label}] Timeline Ready — Total: {tot_mm:02d}:{tot_ss:02d} ({tot:.2f}s, {len(chapters)} chapters)")
    for ch in chapters:
        st = float(ch["chapterStartOffsetSec"])
        dur = float(ch["chapterDurationSec"])
        mm, ss = divmod(int(st), 60)
        n_sc = len(ch.get("scenes", []))
        print(f"    Ch {ch['chapterIndex']:02d} | {mm:02d}:{ss:02d} ({st:6.2f}s – {st + dur:6.2f}s) | {n_sc:2d} scenes | {ch['chapterTitle']}")


def resolve_project_public_root(proj_dir: Path, out_dir: Path, slug: str) -> Path:
    """
    Determine the isolated `--public-dir` root for this project's Remotion Studio.
    - New Studio servers stage inside `<out_dir>/.vstudio_cache/studio_public` so concurrent projects
      never bloat shared `runtime/public/` or trigger cross-agent filesystem watcher storms.
    - If a legacy Studio server for this project is already running without `publicRoot`, keep staging
      into `runtime/public` so its open tab continues hot-reloading seamlessly without restart.
    """
    default_isolated = (out_dir / ".vstudio_cache" / "studio_public").resolve()
    candidate_ports: list[int] = []
    local_srv = out_dir / "preview_server.json"
    if local_srv.is_file():
        try:
            p = int(json.loads(local_srv.read_text(encoding="utf-8")).get("port"))
            candidate_ports.append(p)
        except Exception:
            pass
    reg = _load_preview_registry()
    dir_key = str(proj_dir.resolve())
    if dir_key in reg:
        try:
            p = int(reg[dir_key].get("port"))
            if p not in candidate_ports:
                candidate_ports.append(p)
        except Exception:
            pass
    for p in range(PREVIEW_BASE_PORT, PREVIEW_BASE_PORT + PREVIEW_MAX_SCAN):
        if p not in candidate_ports:
            candidate_ports.append(p)

    for p in candidate_ports:
        info = inspect_studio_port(p)
        if _port_matches_project(info, proj_dir, slug, info.get("previewKey") or f"preview_{slug}"):
            pub_r = info.get("publicRoot") or ""
            return Path(pub_r).resolve() if pub_r else (RUNTIME_DIR / "public").resolve()
    return default_isolated


def stage_preview_bundle(
    proj: dict,
    proj_dir: Path,
    out_dir: Path,
    chapters: list[dict],
    slug: str,
    fps: int,
    mode_name: str,
    avatar_override: str | None = None,
) -> tuple[Path, Path, str, Path]:
    """
    Persistently stage chapter WAVs & visual media into isolated `<public_root>/<preview_key>/`
    with mtime+size content-hashed asset filenames (preventing stale browser `<audio>`/`<video>` caching)
    and atomically write:
      1. `<public_root>/<preview_key>/preview_bundle.json` (per-project preview payload)
      2. `<out_dir>/preview_<slug>_studio_props.json` (lightweight startup & `bundleVersion` hot-reload trigger)
      3. `<out_dir>/preview_<slug>_props.json` (full chapter+waveform bundle for tooling & inspection)
    """
    from .chapter_builders import compute_synthetic_waveform_frames, compute_voice_waveform_frames

    public_root = resolve_project_public_root(proj_dir, out_dir, slug)
    preview_rel = resolve_preview_key(slug, proj_dir, public_root=public_root)
    preview_pub_dir = public_root / preview_rel
    preview_pub_dir.mkdir(parents=True, exist_ok=True)

    total_ch = len(chapters)
    all_ch_durs = [c_item["chapterDurationSec"] for c_item in chapters]
    chapter_payloads: list[dict] = []
    keep_files: set[str] = {"preview_bundle.json"}
    master_audio_inputs: list[tuple[Path, float, str]] = []

    avatar_cfg = resolve_avatar_config(proj, proj_dir=proj_dir, avatar_override=avatar_override)
    avatar_payload, avatar_keep, _ = stage_avatar_pack(
        avatar_cfg, preview_pub_dir, preview_rel, use_hardlink=False
    )
    keep_files.update(avatar_keep)

    for ch in chapters:
        c_num = ch["chapterIndex"]
        audio_abs = ch.get("audioAbsPath", "")
        audio_rel_path = ""
        if audio_abs and Path(audio_abs).is_file():
            a_path = Path(audio_abs)
            a_st = a_path.stat()
            a_sig = sha256_str(f"{a_path}|{a_st.st_size}|{a_st.st_mtime_ns}")[:8]
            audio_name = f"chap_{c_num:02d}_{a_sig}.wav"
            dst_wav = preview_pub_dir / audio_name
            if not dst_wav.is_file():
                shutil.copy2(audio_abs, dst_wav)
            keep_files.add(audio_name)
            audio_rel_path = f"{preview_rel}/{audio_name}"
            master_audio_inputs.append((a_path, float(ch["chapterDurationSec"]), audio_name))
            waveform_frames = compute_voice_waveform_frames(audio_abs, fps=fps, n_bars=16)
        else:
            waveform_frames = compute_synthetic_waveform_frames(
                ch.get("captions", []), ch["chapterDurationSec"], fps=fps, n_bars=16
            )

        staged_scenes = json.loads(json.dumps(ch["scenes"]))
        for sc in staged_scenes:
            d = sc.get("data", {})
            for field in ("videoFile", "avatarFile", "imageFile", "secondaryImageFile"):
                raw_ref = d.get(field)
                if not raw_ref:
                    continue
                src_f = (proj_dir / raw_ref).resolve()
                if src_f.is_file():
                    f_st = src_f.stat()
                    f_sig = sha256_str(f"{src_f}|{f_st.st_size}|{f_st.st_mtime_ns}")[:8]
                    dst_name = f"{src_f.stem}_{f_sig}{src_f.suffix}"
                    dst_f = preview_pub_dir / dst_name
                    if not dst_f.is_file():
                        shutil.copy2(src_f, dst_f)
                    keep_files.add(dst_name)
                    d[field] = f"{preview_rel}/{dst_name}"
                else:
                    # Graceful placeholder during --dry-preview before Chrome captures run
                    d[field] = ""
                    if field == "videoFile" and not d.get("placeholderLabel"):
                        d["placeholderLabel"] = f"Preview Pending Capture · {Path(raw_ref).name}"

        ch_payload_obj = {
            "fps": fps,
            "chapterIndex": c_num,
            "totalChapters": total_ch,
            "chapterTitle": ch["chapterTitle"],
            "chapterStartOffsetSec": ch["chapterStartOffsetSec"],
            "chapterDurationSec": ch["chapterDurationSec"],
            "globalTotalDurationSec": ch["globalTotalDurationSec"],
            "chapterDurationsSec": all_ch_durs,
            "audioFile": audio_rel_path,
            "showWaveform": bool(proj.get("show_waveform", True)),
            "waveformStyle": str(proj.get("waveform_style", "silk_prism") or "silk_prism"),
            "showSubtitles": bool(proj.get("show_subtitles", True)),
            "subtitleFontSize": int(proj.get("subtitle_font_size", 56)),
            "chapterHudFontSize": int(proj.get("chapter_hud_font_size", 40)),
            "waveform": waveform_frames,
            "scenes": staged_scenes,
            "captions": ch["captions"],
        }
        if avatar_payload:
            ch_payload_obj["avatar"] = avatar_payload
        chapter_payloads.append(ch_payload_obj)

    # Stage a single continuous PCM WAV master track for multi-chapter full-video preview so
    # browser <audio> never unmounts/re-buffers across chapter boundaries (eliminating first-word clipping).
    master_audio_rel = ""
    if total_ch > 1 and len(master_audio_inputs) == total_ch:
        try:
            import numpy as np
            import soundfile as sf

            sig_parts = [f"{name}:{round(dur, 6)}" for _, dur, name in master_audio_inputs]
            master_sig = sha256_str(f"master_preview_v1|fps={fps}|{'|'.join(sig_parts)}")[:10]
            master_name = f"master_preview_{master_sig}.wav"
            dst_master = preview_pub_dir / master_name
            if not dst_master.is_file():
                sr_target = 48000
                chunks = []
                for wav_p, ch_dur, _ in master_audio_inputs:
                    arr, sr = sf.read(str(wav_p), dtype="float32")
                    if arr.ndim > 1:
                        arr = arr.mean(axis=1)
                    sr_target = int(sr) if sr else sr_target
                    samples_per_frame = max(1, sr_target // max(1, int(fps)))
                    expected_frames = max(30, int(round((ch_dur or 5.0) * fps)))
                    expected_samples = expected_frames * samples_per_frame
                    if len(arr) < expected_samples:
                        arr = np.concatenate([arr, np.zeros(expected_samples - len(arr), dtype=np.float32)])
                    elif len(arr) > expected_samples:
                        arr = arr[:expected_samples]
                    chunks.append(arr)
                master_pcm = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)
                tmp_master = preview_pub_dir / f".{master_name}.{os.getpid()}.tmp.wav"
                sf.write(str(tmp_master), master_pcm, sr_target, subtype="PCM_16")
                tmp_master.replace(dst_master)
            keep_files.add(master_name)
            master_audio_rel = f"{preview_rel}/{master_name}"
        except Exception as exc:
            print(f"[Preview Audio] Failed to build continuous master WAV (falling back to per-chapter audio): {exc}")
            master_audio_rel = ""

    resolved_proj_dir = str(proj_dir.resolve())
    project_title = proj.get("title", slug)
    diff_windows, diff_summary = compute_and_apply_preview_diff(
        chapters_raw=chapters,
        chapter_payloads=chapter_payloads,
        proj_dir=proj_dir,
        out_dir=out_dir,
        slug=slug,
    )
    bundle_version = sha256_str(
        json.dumps(
            {
                "mode": mode_name,
                "title": project_title,
                "masterAudioFile": master_audio_rel,
                "chapters": chapter_payloads,
                "diffWindows": diff_windows,
            },
            ensure_ascii=False,
            sort_keys=True,
        )
    )[:12]
    total_dur_sec = round(float(chapter_payloads[0].get("globalTotalDurationSec") or 0.0), 3) if chapter_payloads else 0.0
    identity_meta = {
        "slug": slug,
        "previewKey": preview_rel,
        "projectDir": resolved_proj_dir,
        "projectTitle": project_title,
        "publicRoot": str(public_root),
        "bundleVersion": bundle_version,
        "mode": mode_name,
        "totalDurationSec": total_dur_sec,
    }
    full_bundle = {
        **identity_meta,
        "masterAudioFile": master_audio_rel,
        "chapters": chapter_payloads,
        "payload": chapter_payloads[0] if chapter_payloads else {},
        "diffWindows": diff_windows,
        "diffSummary": diff_summary,
    }

    preview_props_path = out_dir / f"preview_{slug}_props.json"
    studio_props_path = out_dir / f"preview_{slug}_studio_props.json"
    per_project_pub_json = preview_pub_dir / "preview_bundle.json"
    review_md_path = out_dir / f"{slug}_script_review.md"

    # Write compact preview_bundle.json BEFORE bumping studio_props_path (bundleVersion) so 100ms watchFile sees ready bundle!
    atomic_write_json(per_project_pub_json, full_bundle, compact=True)
    atomic_write_json(preview_props_path, full_bundle, compact=True)
    atomic_write_json(studio_props_path, identity_meta)

    # Gracefully prune superseded hashed WAV/MP4 copies (>180s old) AFTER updating bundle pointers
    # so an already-open browser tab never hits HTTP 404 mid-stream during live reload.
    now_ts = time.time()
    for existing_f in preview_pub_dir.iterdir():
        if existing_f.is_file() and existing_f.name not in keep_files:
            try:
                if (now_ts - existing_f.stat().st_mtime) > 180.0:
                    existing_f.unlink(missing_ok=True)
            except OSError:
                pass
    write_script_review_sheet(proj, chapter_payloads, diff_summary, review_md_path, mode_name=mode_name)
    if diff_summary.get("changedCount", 0) > 0:
        changed_preview = ", ".join(diff_summary["changedSceneKeys"][:8])
        if len(diff_summary["changedSceneKeys"]) > 8:
            changed_preview += ", ..."
        print(
            f"==> [Delta Review · Round {diff_summary['round']}] {diff_summary['changedCount']} scene(s) changed "
            f"({changed_preview}) -> switch to 'StudioDiffPreview' in Studio sidebar!"
        )
    print(f"==> [Script Review] Dual-track scene/clause sheet: {review_md_path}")
    return preview_props_path, studio_props_path, preview_rel, public_root


def ensure_review_app_built(runtime_dir: Path = RUNTIME_DIR, force: bool = False) -> Path:
    """Build (or reuse cached) @remotion/player Two-Way Review App bundle via local esbuild (<40ms)."""
    build_script = runtime_dir / "scripts" / "build-review-app.mjs"
    dist_dir = runtime_dir / ".vstudio_review_dist"
    cmd = [NODE_BIN, str(build_script)]
    if force:
        cmd.append("--force")
    res = subprocess.run(cmd, cwd=str(runtime_dir), capture_output=True, text=True, check=False)
    if res.returncode != 0 or not (dist_dir / "review_app.js").is_file():
        raise RuntimeError(
            f"Failed to build @remotion/player review app ({build_script}):\n"
            f"STDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}"
        )
    return dist_dir


def _resolve_desktop_app_path() -> Path | None:
    if sys.platform != "darwin":
        return None
    cand = Path(os.environ.get("VSTUDIO_DESKTOP_APP_PATH") or "/Applications/Video Studio.app").expanduser()
    return cand if cand.exists() else None


def _build_desktop_deeplink(proj_dir: Path, out_dir: Path, slug: str) -> str:
    params = {"project": str(proj_dir.resolve()), "slug": slug}
    if out_dir.name == "video_output_en":
        params["edition"] = "en"
    elif out_dir.name == "video_output":
        params["edition"] = "zh"
    return f"vstudio://open?{urllib.parse.urlencode(params)}"


def _open_preview_target(url: str, proj_dir: Path, slug: str) -> None:
    """Open preview in Video Studio.app when `prefer_desktop_app` is enabled and installed, else default browser."""
    try:
        if LOCAL_CONFIG.get("prefer_desktop_app") and _resolve_desktop_app_path():
            q = urllib.parse.urlencode({"project": str(proj_dir.resolve()), "slug": slug})
            subprocess.Popen(["open", f"vstudio://open?{q}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
        webbrowser.open(url)
    except Exception:
        pass


def _is_remotion_pid(pid: int) -> bool:
    try:
        res = subprocess.run(["/bin/ps", "-p", str(int(pid)), "-o", "command="], capture_output=True, text=True, check=False)
        cmd_str = (res.stdout or "").lower()
        return "remotion" in cmd_str or "node" in cmd_str or "review_server" in cmd_str
    except Exception:
        return False


def _kill_port_listeners(port: int) -> bool:
    killed = False
    try:
        res = subprocess.run(
            [LSOF_BIN, "-ti", f"TCP:{int(port)}", "-sTCP:LISTEN"],
            capture_output=True,
            text=True,
            check=False,
        )
        for line in (res.stdout or "").splitlines():
            line = line.strip()
            if line.isdigit():
                try:
                    os.kill(int(line), py_signal.SIGTERM)
                    killed = True
                except Exception:
                    pass
    except Exception:
        pass
    return killed


def stop_project_studio(proj_dir: Path, out_dir: Path, slug: str) -> bool:
    """Stop only the Remotion Studio instance belonging to this project and prune legacy shared preview dirs."""
    stopped = False
    PREVIEW_LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(PREVIEW_LOCK_PATH, "a+", encoding="utf-8") as lock_f:
        fcntl.flock(lock_f.fileno(), fcntl.LOCK_EX)
        reg = _load_preview_registry()
        dir_key = str(proj_dir.resolve())
        entry = reg.get(dir_key) or {}
        pid = entry.get("pid")
        entry_preview_key = str(entry.get("previewKey") or "")
        cand_ports: list[int] = []
        if entry.get("port"):
            cand_ports.append(int(entry["port"]))
        for p in range(PREVIEW_BASE_PORT, PREVIEW_BASE_PORT + PREVIEW_MAX_SCAN):
            if p not in cand_ports:
                cand_ports.append(p)

        for port in cand_ports:
            info = inspect_studio_port(int(port))
            if _port_matches_project(info, proj_dir, slug, info.get("previewKey") or f"preview_{slug}"):
                if pid and _is_remotion_pid(int(pid)):
                    try:
                        os.killpg(os.getpgid(int(pid)), py_signal.SIGTERM)
                        stopped = True
                    except Exception:
                        try:
                            os.kill(int(pid), py_signal.SIGTERM)
                            stopped = True
                        except Exception:
                            pass
                if _kill_port_listeners(int(port)):
                    stopped = True
        reg.pop(dir_key, None)
        _save_preview_registry(reg)
    for fn in ("preview_server.json", "preview_url.txt"):
        (out_dir / fn).unlink(missing_ok=True)
    # Clean up any legacy staged preview folder inside shared runtime/public owned by this project
    for cand_key in filter(None, {entry_preview_key, f"preview_{slug}"}):
        legacy_dir = RUNTIME_DIR / "public" / cand_key
        bundle_p = legacy_dir / "preview_bundle.json"
        if bundle_p.is_file():
            try:
                owner = str(json.loads(bundle_p.read_text(encoding="utf-8")).get("projectDir") or "")
                if not owner or Path(owner).resolve() == proj_dir.resolve():
                    shutil.rmtree(legacy_dir, ignore_errors=True)
            except Exception:
                pass
    return stopped


def launch_or_refresh_studio(
    preview_props_path: Path,
    studio_props_path: Path,
    proj_dir: Path,
    out_dir: Path,
    slug: str,
    preview_key: str,
    public_root: Path,
    project_title: str,
    requested_port: int | None = None,
    no_studio: bool = False,
    no_open: bool = False,
    foreground: bool = False,
    classic_studio: bool = False,
) -> int | None:
    use_custom_pub = public_root.resolve() != (RUNTIME_DIR / "public").resolve()
    pub_flag_str = f" --public-dir={public_root}" if use_custom_pub else ""
    desired_engine = "classic" if classic_studio else "review-player"
    if no_studio:
        hint_port = requested_port or PREVIEW_BASE_PORT
        print(f"==> [Preview Staged] Bundle written to: {public_root / preview_key / 'preview_bundle.json'}")
        print(f"    Props written to: {preview_props_path}")
        print(
            f"    To launch Classic Studio manually: (cd {RUNTIME_DIR} && {REMOTION_BIN} studio src/index.ts "
            f"--port={hint_port}{pub_flag_str} --props={studio_props_path})"
        )
        return None

    # Zero-port macOS Desktop App direct handoff when opt-in `prefer_desktop_app` is enabled & installed
    if not classic_studio and not foreground and requested_port is None and bool(LOCAL_CONFIG.get("prefer_desktop_app")) and _resolve_desktop_app_path():
        deep_url = _build_desktop_deeplink(proj_dir, out_dir, slug)
        (out_dir / "preview_url.txt").write_text(f"{deep_url}\n", encoding="utf-8")
        try:
            subprocess.Popen(["open", "-g", deep_url] if no_open else ["open", deep_url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception:
            pass
        print(f"==> [Desktop App] Ready in Video Studio.app for '{slug}' ({project_title}): {deep_url} (zero web ports spawned)")
        return 0

    PREVIEW_LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(PREVIEW_LOCK_PATH, "a+", encoding="utf-8") as lock_f:
        fcntl.flock(lock_f.fileno(), fcntl.LOCK_EX)

        reg = _load_preview_registry()
        dir_key = str(proj_dir.resolve())
        cached_port = None
        local_srv_file = out_dir / "preview_server.json"
        local_url_file = out_dir / "preview_url.txt"
        if local_srv_file.is_file():
            try:
                cached_port = int(json.loads(local_srv_file.read_text(encoding="utf-8")).get("port"))
            except Exception:
                cached_port = None
        if cached_port is None and dir_key in reg:
            try:
                cached_port = int(reg[dir_key].get("port"))
            except Exception:
                cached_port = None

        port, already_running, conflict_info = choose_studio_port_from_states(
            proj_dir=proj_dir,
            slug=slug,
            preview_key=preview_key,
            requested_port=requested_port,
            cached_port=cached_port,
            inspector=inspect_studio_port,
        )
        url = f"http://localhost:{port}"

        if conflict_info is not None:
            other_owner = conflict_info.get("projectTitle") or conflict_info.get("slug") or "another service"
            print(
                f"==> [Port Conflict Avoided] Port {requested_port} is busy serving '{other_owner}'; "
                f"isolated '{slug}' onto port {port} ({url})."
            )
        elif requested_port is None and port != PREVIEW_BASE_PORT and not already_running:
            print(
                f"==> [Multi-Agent Isolation] Port {PREVIEW_BASE_PORT} is occupied by another project; "
                f"auto-assigned isolated port {port} ({url}) for '{slug}'."
            )

        if already_running:
            running_info = inspect_studio_port(port)
            running_engine = str(running_info.get("engine") or "classic")
            if running_engine != desired_engine:
                print(
                    f"==> [Engine Upgrade] Replacing '{running_engine}' server on port {port} "
                    f"with '{desired_engine}' for '{slug}'..."
                )
                old_pid = reg.get(dir_key, {}).get("pid")
                if old_pid and _is_remotion_pid(int(old_pid)):
                    try:
                        os.killpg(os.getpgid(int(old_pid)), py_signal.SIGTERM)
                    except Exception:
                        try:
                            os.kill(int(old_pid), py_signal.SIGTERM)
                        except Exception:
                            pass
                _kill_port_listeners(port)
                for _ in range(30):
                    if not is_port_listening(port):
                        break
                    time.sleep(0.1)
                already_running = False

        if already_running:
            if desired_engine == "review-player":
                ensure_review_app_built(RUNTIME_DIR)
            srv_meta = {
                "port": port,
                "url": url,
                "slug": slug,
                "previewKey": preview_key,
                "publicRoot": str(public_root),
                "projectDir": dir_key,
                "projectTitle": project_title,
                "propsPath": str(studio_props_path),
                "engine": desired_engine,
                "updatedAt": round(time.time(), 2),
                "pid": reg.get(dir_key, {}).get("pid"),
            }
            reg[dir_key] = srv_meta
            _save_preview_registry(reg)
            atomic_write_json(local_srv_file, srv_meta)
            local_url_file.write_text(f"{url}\n", encoding="utf-8")
            engine_label = "Two-Way Review Studio (@remotion/player)" if desired_engine == "review-player" else "Remotion Studio"
            print(f"==> [Live Reload] {engine_label} for '{slug}' is already running at {url}!")
            print(f"    Updated {preview_key}/preview_bundle.json — open tab hot-reloaded in place with zero impact on other ports.")
            return port

        if desired_engine == "review-player":
            dist_dir = ensure_review_app_built(RUNTIME_DIR)
            scripts_dir = str(SKILL_ROOT / "scripts")
            child_env = dict(os.environ)
            child_env["PYTHONPATH"] = (
                f"{scripts_dir}{os.pathsep}{child_env['PYTHONPATH']}" if child_env.get("PYTHONPATH") else scripts_dir
            )
            cmd = [
                sys.executable,
                "-m",
                "vstudio.review_server",
                f"--port={port}",
                f"--props={studio_props_path}",
                f"--public-dir={public_root}",
                f"--out-dir={out_dir}",
                f"--dist-dir={dist_dir}",
            ]
            run_cwd = str(SKILL_ROOT)
            log_name = f"review_studio_{port}.log"
        else:
            child_env = None
            cmd = [
                str(REMOTION_BIN),
                "studio",
                "src/index.ts",
                f"--port={port}",
                f"--props={studio_props_path}",
            ]
            if use_custom_pub:
                cmd.append(f"--public-dir={public_root}")
            if no_open:
                cmd.append("--no-open")
            run_cwd = str(RUNTIME_DIR)
            log_name = f"remotion_studio_{port}.log"

        if foreground:
            # Release lock right before blocking in interactive foreground mode
            fcntl.flock(lock_f.fileno(), fcntl.LOCK_UN)
            local_url_file.write_text(f"{url}\n", encoding="utf-8")
            engine_label = "Two-Way Review Studio" if desired_engine == "review-player" else "Remotion Studio"
            print(f"==> Starting {engine_label} foreground preview for '{slug}' at {url} (Ctrl+C to stop)...")
            if desired_engine == "review-player" and not no_open:
                _open_preview_target(url, proj_dir, slug)
            subprocess.run(cmd, cwd=run_cwd, env=child_env, check=True)
            return port

        log_dir = out_dir / ".vstudio_cache"
        log_dir.mkdir(parents=True, exist_ok=True)
        log_path = log_dir / log_name
        log_f = open(log_path, "ab")
        try:
            proc = subprocess.Popen(
                cmd,
                cwd=run_cwd,
                env=child_env,
                stdin=subprocess.DEVNULL,
                stdout=log_f,
                stderr=log_f,
                start_new_session=True,
                close_fds=True,
            )
        finally:
            log_f.close()

        # Hold the port lock briefly until the new server binds TCP so simultaneous agents never race on the same port
        ready = False
        for _ in range(80):
            if proc.poll() is not None:
                tail = log_path.read_text(encoding="utf-8", errors="ignore")[-1200:] if log_path.is_file() else ""
                raise RuntimeError(f"Preview Studio ({desired_engine}) failed to start on port {port} (exit {proc.returncode}):\n{tail}")
            if is_port_listening(port):
                ready = True
                break
            time.sleep(0.15)

        if not ready:
            raise RuntimeError(f"Timed out waiting for Preview Studio ({desired_engine}) to listen on {url}. Check {log_path}")

        if desired_engine == "review-player" and not no_open:
            _open_preview_target(url, proj_dir, slug)

        srv_meta = {
            "port": port,
            "url": url,
            "pid": proc.pid,
            "slug": slug,
            "previewKey": preview_key,
            "publicRoot": str(public_root),
            "projectDir": dir_key,
            "projectTitle": project_title,
            "propsPath": str(studio_props_path),
            "engine": desired_engine,
            "logPath": str(log_path),
            "updatedAt": round(time.time(), 2),
        }
        reg[dir_key] = srv_meta
        _save_preview_registry(reg)
        atomic_write_json(local_srv_file, srv_meta)
        local_url_file.write_text(f"{url}\n", encoding="utf-8")
        engine_label = (
            "Two-Way Review Studio (@remotion/player)"
            if desired_engine == "review-player"
            else "Dedicated Remotion Studio"
        )
        print(f"==> [Studio Ready] {engine_label} for '{slug}' ({project_title}) live at: {url} (PID {proc.pid})")
        return port
