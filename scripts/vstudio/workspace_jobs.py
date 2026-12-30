"""Workspace multi-project state store and async build/export subprocess job manager."""

from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from .avatar import resolve_avatar_config
from .bgm_library import clamp_bgm_duck_db, clamp_bgm_gain_db
from .config import CHROME_PATH, FFMPEG, NODE_BIN, SKILL_ROOT, detect_chrome_executable, find_banned_bgm_reason
from .fs_sync import atomic_write_json, project_edit_lock
from .encode_profile import (
    DEFAULT_CODEC,
    DEFAULT_CRF_BY_CODEC,
    DEFAULT_PRESET_BY_CODEC,
    VALID_X264_PRESETS,
    normalize_codec,
    resolve_master_output_suffix,
)
from .mlx_audio_daemon import get_mlx_audio_daemon_status
from .voice_registry import get_tts_server_status
from .project_editor import (
    EditHistoryStore,
    compute_file_sha256,
    discover_project_dir,
    fast_patch_preview_bundle,
    rebuild_dry_preview_bundle,
    resolve_preview_paths,
)
from .review_server import _read_json_safe


_MAX_RECENT_PROJECTS = 24
_VALID_X264_PRESETS = set(VALID_X264_PRESETS)


def build_job_command(
    kind: str,
    proj_file: Path,
    out_dir: Path,
    slug: str,
    payload: dict[str, Any],
) -> tuple[str, list[str], str]:
    """Build `(label, argv, expected_output)` for Desktop background preview/export jobs."""
    base_cmd = [sys.executable, str(SKILL_ROOT / "scripts" / "build_video.py"), "--project", str(proj_file), "--out-dir", str(out_dir)]
    expected_out = ""
    if kind == "dry-preview":
        label, cmd = f"无声排版预览 · {slug}", [*base_cmd, "--dry-preview", "--no-studio", "--no-open"]
        if payload.get("noStoryboard"):
            cmd.append("--no-storyboard")
    elif kind == "preview":
        label, cmd = f"增量配音与录屏预览 · {slug}", [*base_cmd, "--preview", "--no-studio", "--no-open"]
        if payload.get("noStoryboard"):
            cmd.append("--no-storyboard")
    elif kind in {"export-1080p", "export-1080p60", "export-4k30", "export-4k60"}:
        preset_defaults = {
            "export-1080p": ("1080p", 30, "1080p30 快速成片"),
            "export-1080p60": ("1080p", 60, "1080p60 流畅成片"),
            "export-4k30": ("4k", 30, "4K30 终版母带"),
            "export-4k60": ("4k", 60, "4K60 高帧母带"),
        }
        def_res, def_fps, def_title = preset_defaults[kind]
        raw_res = str(payload.get("resolution") or "").strip().lower()
        res = raw_res if raw_res in {"1080p", "4k"} else def_res
        try:
            fps_val = int(payload["fps"]) if payload.get("fps") is not None else def_fps
            if fps_val not in {24, 25, 30, 50, 60}:
                fps_val = def_fps
        except (TypeError, ValueError):
            fps_val = def_fps
        codec = normalize_codec(payload.get("codec") or DEFAULT_CODEC)
        def_crf = DEFAULT_CRF_BY_CODEC[codec]
        try:
            crf_val = int(payload["crf"]) if payload.get("crf") is not None else def_crf
            crf_val = max(12, min(32, crf_val))
        except (TypeError, ValueError):
            crf_val = def_crf
        raw_x264 = str(payload.get("x264Preset") or "").strip().lower()
        x264_preset = raw_x264 if raw_x264 in _VALID_X264_PRESETS else DEFAULT_PRESET_BY_CODEC[codec]

        out_suffix = resolve_master_output_suffix(2 if res == "4k" else 1, fps_val, codec=codec)
        expected_out = str(out_dir / f"{slug}_{out_suffix}.mp4")
        codec_badge = " (H.265)" if codec == "h265" else ""
        label = f"导出 {def_title}{codec_badge} · {slug}"
        cmd = [
            *base_cmd,
            "--export",
            "--resolution",
            res,
            "--fps",
            str(fps_val),
            "--codec",
            codec,
            "--crf",
            str(crf_val),
            "--x264-preset",
            x264_preset,
        ]
        if payload.get("jpegQuality") is not None:
            try:
                jq_val = max(70, min(100, int(payload["jpegQuality"])))
                cmd.extend(["--jpeg-quality", str(jq_val)])
            except (TypeError, ValueError):
                pass
    else:
        raise ValueError(f"Unknown job kind: {kind!r}")

    if payload.get("subtitles") is True:
        cmd.append("--subtitles")
    elif payload.get("subtitles") is False:
        cmd.append("--no-subtitles")

    if payload.get("waveform") is True:
        cmd.append("--waveform")
    elif payload.get("waveform") is False:
        cmd.append("--no-waveform")

    raw_avatar = payload.get("avatar")
    if raw_avatar is False or (isinstance(raw_avatar, str) and raw_avatar.strip().lower() in {"none", "off", "false", "0"}):
        cmd.append("--no-avatar")
    elif raw_avatar is True or (isinstance(raw_avatar, str) and raw_avatar.strip().lower() in {"on", "true", "default"}):
        cmd.extend(["--avatar", "default"])
    elif isinstance(raw_avatar, str) and raw_avatar.strip() and raw_avatar.strip().lower() != "auto":
        av_val = raw_avatar.strip()
        if av_val.startswith("-"):
            raise ValueError("Invalid avatar path/name (cannot start with '-')")
        cmd.extend(["--avatar", av_val])
    elif payload.get("noAvatar") is True:
        cmd.append("--no-avatar")

    if payload.get("noQaSheet") is True:
        cmd.append("--no-qa-sheet")

    raw_bgm = payload.get("bgm")
    no_bgm_flag = bool(payload.get("noBgm") is True)
    has_custom_bgm = (
        isinstance(raw_bgm, str)
        and bool(raw_bgm.strip())
        and raw_bgm.strip().lower() not in {"none", "off", "false", "auto", "default", "project"}
    )
    if no_bgm_flag and has_custom_bgm:
        raise ValueError("Choose either custom 'bgm' or 'noBgm', not both.")
    if (
        no_bgm_flag
        or raw_bgm is False
        or (isinstance(raw_bgm, str) and raw_bgm.strip().lower() in {"none", "off", "false"})
    ):
        cmd.append("--no-bgm")
    else:
        if has_custom_bgm:
            assert isinstance(raw_bgm, str)
            bgm_val = raw_bgm.strip()
            if bgm_val.startswith("-"):
                raise ValueError("Invalid BGM path/name (cannot start with '-')")
            banned = find_banned_bgm_reason(bgm_val)
            if banned:
                raise ValueError(f"Banned BGM track: {banned}")
            cmd.extend(["--bgm", bgm_val])
        if payload.get("bgmGainDb") is not None:
            cmd.extend(["--bgm-gain-db", str(clamp_bgm_gain_db(payload.get("bgmGainDb")))])
        if payload.get("bgmDuckDb") is not None:
            cmd.extend(["--bgm-duck-db", str(clamp_bgm_duck_db(payload.get("bgmDuckDb")))])

    if payload.get("forceRender") is True:
        cmd.append("--force-render")
    if payload.get("noSceneCache") is True and kind.startswith("export-"):
        cmd.append("--no-scene-cache")
    if payload.get("hardwareEncoding") is True and kind.startswith("export-"):
        cmd.append("--hardware-encoding")
    return label, cmd, expected_out


def default_desktop_state_path() -> Path:
    override = os.environ.get("VSTUDIO_DESKTOP_STATE")
    if override:
        return Path(override).expanduser().resolve()
    return (Path.home() / ".config" / "video-studio" / "desktop_state.json").resolve()


def parse_job_progress(line: str, current_pct: int, current_stage: str) -> tuple[int, str]:
    s = (line or "").strip()
    if not s:
        return current_pct, current_stage
    if "Lint passed" in s or "LINT WARN" in s:
        return max(current_pct, 8), "校验工程 Schema & Lint"
    if "[VoiceClone" in s or "Synthesiz" in s or "TTS" in s:
        return max(current_pct, min(42, current_pct + 2)), "语音克隆合成与对齐"
    if "[Capture" in s or "capture_web" in s:
        return max(current_pct, 48), "录制 60fps 网页素材"
    if "Timeline Ready" in s or "DRY-PREVIEW" in s:
        return max(current_pct, 60), "组装时间轴与波形"
    if "[Storyboard]" in s or "storyboard" in s.lower():
        return max(current_pct, 78), "渲染分镜总览图"
    if "[Bundle]" in s:
        return max(current_pct, 55), "编译 Remotion 渲染包"
    if "[SceneCache" in s or "[BatchRender" in s:
        return max(current_pct, 62), "调度场景级增量渲染"
    if "[Render " in s or "Rendering chapter" in s or "render " in s.lower() or "Studio16x9" in s:
        return max(current_pct, min(90, current_pct + 3)), "渲染视频画面"
    if "QA contact sheet" in s or "qa_sheet" in s:
        return max(current_pct, 94), "生成 2×3 质检抽帧表"
    if "Master Ready" in s or "_16x9.mp4" in s or "Done!" in s:
        return max(current_pct, 97), "封装终版 MP4 与字幕"
    return current_pct, current_stage


class JobRecord:
    def __init__(
        self,
        job_id: str,
        kind: str,
        label: str,
        project_dir: str,
        edition_id: str,
        slug: str,
        out_dir: str,
        cmd: list[str],
    ) -> None:
        self.id = job_id
        self.kind = kind
        self.label = label
        self.project_dir = project_dir
        self.edition_id = edition_id
        self.slug = slug
        self.out_dir = out_dir
        self.cmd = cmd
        self.status = "running"
        self.progress = 5
        self.stage = "启动任务..."
        self.started_at = round(time.time(), 3)
        self.finished_at: float | None = None
        self.return_code: int | None = None
        self.error = ""
        self.output_path = ""
        self.logs: list[str] = []
        self.log_seq: int = 0
        self.proc: subprocess.Popen[str] | None = None
        self.proc_lock = threading.Lock()
        self.cond = threading.Condition()

    def to_dict(self, include_logs: bool = False) -> dict[str, Any]:
        d: dict[str, Any] = {
            "id": self.id,
            "kind": self.kind,
            "label": self.label,
            "projectDir": self.project_dir,
            "editionId": self.edition_id,
            "slug": self.slug,
            "outDir": self.out_dir,
            "status": self.status,
            "progress": self.progress,
            "stage": self.stage,
            "startedAt": self.started_at,
            "finishedAt": self.finished_at,
            "returnCode": self.return_code,
            "error": self.error,
            "outputPath": self.output_path,
            "logCount": self.log_seq,
        }
        if include_logs:
            d["logs"] = list(self.logs[-200:])
        return d


class JobManager:
    """Manages async `build_video.py` preview/export subprocesses with live SSE log & progress streaming."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, JobRecord] = {}
        self._order: list[str] = []

    def list_jobs(self) -> list[dict[str, Any]]:
        with self._lock:
            return [self._jobs[jid].to_dict(include_logs=False) for jid in reversed(self._order[-20:]) if jid in self._jobs]

    def get_job(self, job_id: str) -> JobRecord | None:
        with self._lock:
            return self._jobs.get(job_id)

    def find_running_job_for(self, project_dir: str, edition_id: str | None = None) -> JobRecord | None:
        resolved_dir = str(Path(project_dir).resolve())
        with self._lock:
            return self._find_running_unlocked(resolved_dir, edition_id)

    def _find_running_unlocked(self, resolved_dir: str, edition_id: str | None = None) -> JobRecord | None:
        for jid in reversed(self._order):
            rec = self._jobs.get(jid)
            if (
                rec is not None
                and rec.status == "running"
                and (edition_id is None or rec.edition_id == edition_id)
                and str(Path(rec.project_dir).resolve()) == resolved_dir
            ):
                return rec
        return None

    def _prune_old_jobs_unlocked(self, max_keep: int = 48) -> None:
        if len(self._order) <= max_keep:
            return
        keep_ids: list[str] = []
        terminal_kept = 0
        for jid in reversed(self._order):
            rec = self._jobs.get(jid)
            if rec is None:
                continue
            if rec.status == "running":
                keep_ids.append(jid)
            elif terminal_kept < max_keep:
                keep_ids.append(jid)
                terminal_kept += 1
            else:
                self._jobs.pop(jid, None)
        keep_ids.reverse()
        self._order = keep_ids

    def start_subprocess_job(
        self,
        kind: str,
        label: str,
        project_dir: str,
        edition_id: str,
        slug: str,
        out_dir: str,
        cmd: list[str],
        cwd: Path,
        expected_output: str = "",
        prevent_duplicate_edition: bool = False,
    ) -> JobRecord:
        resolved_dir = str(Path(project_dir).resolve())
        job_id = f"job_{uuid.uuid4().hex[:10]}"
        rec = JobRecord(job_id, kind, label, project_dir, edition_id, slug, out_dir, cmd)
        rec.output_path = expected_output
        with self._lock:
            if prevent_duplicate_edition:
                existing = self._find_running_unlocked(resolved_dir, edition_id)
                if existing is not None:
                    raise RuntimeError(f"当前版本已有后台任务「{existing.label}」正在运行，请等待完成或先点击停止。")
            self._jobs[job_id] = rec
            self._order.append(job_id)
            self._prune_old_jobs_unlocked()

        def _terminate_process_group(proc: subprocess.Popen[str]) -> None:
            with rec.proc_lock:
                if proc.poll() is None:
                    if os.name != "nt":
                        try:
                            os.killpg(proc.pid, signal.SIGTERM)
                        except ProcessLookupError:
                            return
                    else:
                        proc.terminate()
                    try:
                        proc.wait(timeout=2.5)
                    except subprocess.TimeoutExpired:
                        pass
                if os.name != "nt":
                    # Even if group leader exited, escalate SIGKILL if any grandchild in pgid survived holding pipes
                    try:
                        os.killpg(proc.pid, 0)
                        os.killpg(proc.pid, signal.SIGKILL)
                    except (ProcessLookupError, PermissionError):
                        pass
                elif proc.poll() is None:
                    proc.kill()
                if proc.poll() is None:
                    try:
                        proc.wait(timeout=1.5)
                    except subprocess.TimeoutExpired:
                        pass

        def _runner() -> None:
            proc: subprocess.Popen[str] | None = None
            try:
                with rec.cond:
                    if rec.status == "cancelled":
                        rec.finished_at = round(time.time(), 3)
                        rec.stage = "已取消"
                        rec.cond.notify_all()
                        return
                env = dict(os.environ)
                env["PYTHONUNBUFFERED"] = "1"
                extra_dirs: list[str] = []
                for bin_cand in (NODE_BIN, FFMPEG, sys.executable):
                    if bin_cand and Path(bin_cand).is_file():
                        extra_dirs.append(str(Path(bin_cand).parent))
                if extra_dirs:
                    cur_parts = [p for p in env.get("PATH", "").split(os.pathsep) if p]
                    merged_parts = list(dict.fromkeys([*extra_dirs, *cur_parts]))
                    env["PATH"] = os.pathsep.join(merged_parts)
                proc = subprocess.Popen(
                    cmd,
                    cwd=str(cwd),
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    bufsize=1,
                    env=env,
                    start_new_session=(os.name != "nt"),
                )
                cancelled_on_spawn = False
                with rec.cond:
                    rec.proc = proc
                    if rec.status == "cancelled":
                        cancelled_on_spawn = True
                if cancelled_on_spawn:
                    _terminate_process_group(proc)
                assert proc.stdout is not None
                for raw_line in proc.stdout:
                    line = raw_line.rstrip("\r\n")
                    with rec.cond:
                        rec.logs.append(line)
                        rec.log_seq += 1
                        if len(rec.logs) > 400:
                            rec.logs = rec.logs[-400:]
                        rec.progress, rec.stage = parse_job_progress(line, rec.progress, rec.stage)
                        rec.cond.notify_all()
                with rec.proc_lock:
                    rc = proc.wait()
                with rec.cond:
                    rec.return_code = rc
                    rec.finished_at = round(time.time(), 3)
                    if rec.status == "cancelled":
                        rec.stage = "已取消"
                    elif rc == 0:
                        rec.status = "done"
                        rec.progress = 100
                        rec.stage = "完成"
                    else:
                        rec.status = "error"
                        rec.stage = f"失败 (exit {rc})"
                        rec.error = "\n".join(rec.logs[-8:]) or f"Process exited with code {rc}"
                    rec.cond.notify_all()
            except Exception as exc:
                with rec.cond:
                    rec.status = "error"
                    rec.finished_at = round(time.time(), 3)
                    rec.stage = "启动异常"
                    rec.error = str(exc)
                    rec.logs.append(f"[ERROR] {exc}")
                    rec.log_seq += 1
                    rec.cond.notify_all()
            finally:
                if proc is not None and proc.stdout is not None:
                    try:
                        proc.stdout.close()
                    except Exception:
                        pass

        rec._killer = _terminate_process_group  # type: ignore[attr-defined]
        threading.Thread(target=_runner, name=f"vstudio-{job_id}", daemon=True).start()
        return rec

    def cancel_job(self, job_id: str) -> bool:
        rec = self.get_job(job_id)
        if not rec:
            return False
        with rec.cond:
            if rec.status != "running":
                return False
            rec.status = "cancelled"
            rec.stage = "正在终止..."
            proc = rec.proc
            killer = getattr(rec, "_killer", None)
            rec.cond.notify_all()
        if proc is not None and callable(killer):
            try:
                killer(proc)
            except Exception:
                pass
        return True

    def shutdown_all(self) -> None:
        with self._lock:
            running_ids = [jid for jid, r in self._jobs.items() if r.status == "running"]
        for jid in running_ids:
            self.cancel_job(jid)


class WorkspaceState:
    """Thread-safe multi-project desktop workspace state persisted in `~/.config/video-studio/desktop_state.json`."""

    def __init__(self, dist_dir: Path, state_path: Path | None = None) -> None:
        self.dist_dir = dist_dir.resolve()
        self.state_path = (state_path or default_desktop_state_path()).resolve()
        self._lock = threading.RLock()
        self._context_gen: int = 0
        self.active_project_dir: Path | None = None
        self.active_edition_id: str = ""
        self._active_fast_meta: dict[str, Any] | None = None
        self.jobs = JobManager()
        self._persisted = self._load_persisted()

    def _load_persisted(self) -> dict[str, Any]:
        data = _read_json_safe(self.state_path)
        if not isinstance(data.get("recentProjects"), list):
            data["recentProjects"] = []
        if not isinstance(data.get("hyperframesHistory"), list):
            data["hyperframesHistory"] = []
        return data

    def _save_persisted(self) -> None:
        try:
            self.state_path.parent.mkdir(parents=True, exist_ok=True)
            atomic_write_json(self.state_path, self._persisted)
        except OSError:
            pass

    def _record_recent(self, proj_dir: Path, edition_id: str) -> None:
        p_str = str(proj_dir.resolve())
        recents = [
            it for it in (self._persisted.get("recentProjects") or []) if isinstance(it, dict) and str(it.get("path") or "") != p_str
        ]
        recents.insert(0, {"path": p_str, "lastOpenedAt": round(time.time(), 3), "lastEditionId": edition_id})
        self._persisted["recentProjects"] = recents[:_MAX_RECENT_PROJECTS]
        self._persisted["lastProjectDir"] = p_str
        self._persisted["lastEditionId"] = edition_id
        self._save_persisted()

    def app_hash(self) -> str:
        hf = self.dist_dir / "build.hash"
        try:
            return hf.read_text(encoding="utf-8").strip() if hf.is_file() else ""
        except OSError:
            return ""

    def list_recent_projects(self) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        with self._lock:
            recents = list(self._persisted.get("recentProjects") or [])
        for entry in recents:
            p_str = str(entry.get("path") or "")
            if not p_str or not Path(p_str).exists():
                continue
            try:
                info = discover_project_dir(p_str)
                info["lastOpenedAt"] = entry.get("lastOpenedAt", 0)
                info["lastEditionId"] = entry.get("lastEditionId", info["defaultEditionId"])
                out.append(info)
            except Exception:
                continue
        return out

    def list_recent_project_dirs(self) -> list[str]:
        with self._lock:
            recents = list(self._persisted.get("recentProjects") or [])
        out: list[str] = []
        for entry in recents:
            p_str = str(entry.get("path") or "").strip() if isinstance(entry, dict) else ""
            if p_str and Path(p_str).exists():
                out.append(p_str)
        return out

    def list_hyperframes_history(self) -> list[str]:
        with self._lock:
            raw = list(self._persisted.get("hyperframesHistory") or [])
        return [str(p).strip() for p in raw if isinstance(p, str) and p.strip()]

    def record_hyperframes_dirs(self, dirs: list[str]) -> None:
        cleaned: list[str] = []
        for d in dirs:
            if not d:
                continue
            try:
                p = Path(d).expanduser().resolve()
                if p.is_dir() and (p / "hyperframes.json").is_file():
                    cleaned.append(str(p))
            except OSError:
                continue
        if not cleaned:
            return
        with self._lock:
            existing = [
                str(p)
                for p in (self._persisted.get("hyperframesHistory") or [])
                if isinstance(p, str) and p not in cleaned
            ]
            self._persisted["hyperframesHistory"] = [*cleaned, *existing][:_MAX_RECENT_PROJECTS]
            self._save_persisted()

    def remove_recent(self, project_dir: str) -> None:
        target = str(Path(project_dir).expanduser().resolve())
        with self._lock:
            self._persisted["recentProjects"] = [
                it for it in (self._persisted.get("recentProjects") or []) if isinstance(it, dict) and str(it.get("path") or "") != target
            ]
            if self._persisted.get("lastProjectDir") == target:
                self._persisted["lastProjectDir"] = ""
            self._save_persisted()

    def open_project(self, target_path: str | Path, edition_id: str | None = None, auto_dry_preview: bool = True) -> dict[str, Any]:
        info = discover_project_dir(target_path)
        editions = info["editions"]
        chosen = next((ed for ed in editions if edition_id and ed["editionId"] == edition_id), None)
        if chosen is None:
            chosen = next((ed for ed in editions if ed["editionId"] == info["defaultEditionId"]), editions[0])

        proj_dir = Path(info["projectDir"]).resolve()
        proj_file = Path(chosen["projectFile"]).resolve()
        out_dir = Path(chosen["outDir"]).resolve()
        slug = str(chosen["slug"])

        with project_edit_lock(proj_dir):
            try:
                proj_obj = json.loads(proj_file.read_text(encoding="utf-8"))
            except Exception as exc:
                raise ValueError(f"{proj_file.name} JSON 语法错误：{exc}") from exc
            if not isinstance(proj_obj, dict) or not isinstance(proj_obj.get("chapters"), list):
                raise ValueError(f"{proj_file.name} 缺少有效的 chapters 数组")
            enabled_cnt = sum(
                1
                for ch in proj_obj.get("chapters") or []
                if isinstance(ch, dict)
                for sc in (ch.get("scenes") or [])
                if isinstance(sc, dict) and not bool(sc.get("disabled"))
            )
            if enabled_cnt <= 0:
                raise ValueError(f"{proj_file.name} 没有任何可播放的分镜幕（chapters 为空或全部被隐藏）")

            cur_hash = compute_file_sha256(proj_file)
            hist = EditHistoryStore(out_dir, slug)
            if not hist.status(current_hash=cur_hash)["lastWrittenHash"]:
                hist.set_known_hash(cur_hash)

            bundle_err = ""
            if auto_dry_preview and not chosen.get("hasPreviewBundle"):
                try:
                    rebuild_dry_preview_bundle(proj_obj, proj_dir, out_dir)
                    info = discover_project_dir(proj_dir)
                    chosen = next((ed for ed in info["editions"] if ed["editionId"] == chosen["editionId"]), info["editions"][0])
                except Exception as exc:
                    bundle_err = str(exc)
                    print(f"[vstudio-workspace] Failed to build dry-preview bundle for {proj_file}: {exc}", file=sys.stderr, flush=True)
            elif chosen.get("hasPreviewBundle"):
                try:
                    if resolve_avatar_config(proj_obj, proj_dir=proj_dir) is not None:
                        pub_dir = resolve_preview_paths(proj_dir, out_dir, slug)["previewPubDir"]
                        if pub_dir.is_dir() and not any(pub_dir.glob("avatar_*")):
                            fast_patch_preview_bundle(proj_obj, proj_dir, out_dir, slug)
                except Exception:
                    pass

        with self._lock:
            self._context_gen += 1
            self.active_project_dir = proj_dir
            self.active_edition_id = chosen["editionId"]
            self._active_fast_meta = {
                "gen": self._context_gen,
                "projDir": proj_dir,
                "projFile": proj_file,
                "outDir": out_dir,
                "slug": slug,
                "edition": dict(chosen),
            }
            self._record_recent(proj_dir, chosen["editionId"])
            return {"ok": True, "project": info, "activeEdition": chosen, "bundleError": bundle_err}

    def close_project(self) -> None:
        with self._lock:
            self._context_gen += 1
            self.active_project_dir = None
            self.active_edition_id = ""
            self._active_fast_meta = None

    def close_if_active(self, target_dir: Path) -> bool:
        resolved = target_dir.resolve()
        with self._lock:
            if self.active_project_dir is not None and self.active_project_dir.resolve() == resolved:
                self._context_gen += 1
                self.active_project_dir = None
                self.active_edition_id = ""
                self._active_fast_meta = None
                return True
            return False

    def active_fast_paths(self) -> dict[str, Any] | None:
        """Zero-walk fast-path returning active project paths without re-scanning `.vstudio_cache` or `preview_bundle.json`."""
        with self._lock:
            if self.active_project_dir is None or not self.active_project_dir.exists():
                self._active_fast_meta = None
                return None
            meta = self._active_fast_meta
            valid_meta = (
                meta is not None
                and meta.get("gen") == self._context_gen
                and meta.get("projDir") == self.active_project_dir
                and meta.get("edition", {}).get("editionId") == self.active_edition_id
            )
        if not valid_meta or meta is None or not Path(meta["projFile"]).is_file():
            return self.active_paths()
        proj_dir: Path = meta["projDir"]
        out_dir: Path = meta["outDir"]
        slug = str(meta["slug"])
        sb_path = out_dir / f"{slug}_storyboard_sheet.jpg"
        ed_copy = dict(meta["edition"])
        ed_copy["hasStoryboard"] = sb_path.is_file()
        ed_copy["storyboardPath"] = str(sb_path) if sb_path.is_file() else ""
        return {
            "edition": ed_copy,
            "projDir": proj_dir,
            "projFile": meta["projFile"],
            "outDir": out_dir,
            "slug": slug,
            **resolve_preview_paths(proj_dir, out_dir, slug),
        }

    def get_active_context(self) -> tuple[dict[str, Any], dict[str, Any]] | tuple[None, None]:
        with self._lock:
            if self.active_project_dir is None or not self.active_project_dir.exists():
                return None, None
            try:
                info = discover_project_dir(self.active_project_dir)
            except Exception:
                return None, None
            chosen = next((ed for ed in info["editions"] if ed["editionId"] == self.active_edition_id), info["editions"][0])
            self.active_edition_id = chosen["editionId"]
            return info, chosen

    def active_paths(self) -> dict[str, Any] | None:
        with self._lock:
            gen_before = self._context_gen
            info, chosen = self.get_active_context()
            if not info or not chosen:
                return None
            proj_dir = Path(info["projectDir"]).resolve()
            proj_file = Path(chosen["projectFile"]).resolve()
            out_dir = Path(chosen["outDir"]).resolve()
            slug = str(chosen["slug"])
            if self._context_gen == gen_before and self.active_project_dir == proj_dir:
                self._active_fast_meta = {
                    "gen": self._context_gen,
                    "projDir": proj_dir,
                    "projFile": proj_file,
                    "outDir": out_dir,
                    "slug": slug,
                    "edition": dict(chosen),
                }
        return {
            "project": info,
            "edition": chosen,
            "projDir": proj_dir,
            "projFile": proj_file,
            "outDir": out_dir,
            "slug": slug,
            **resolve_preview_paths(proj_dir, out_dir, slug),
        }

    def environment_info(self) -> dict[str, Any]:
        try:
            mlx_st = get_mlx_audio_daemon_status()
        except Exception:
            mlx_st = None
        try:
            tts_st = get_tts_server_status()
        except Exception:
            tts_st = None
        mlx_models = list((mlx_st or {}).get("loaded_models") or [])
        chrome_exec = detect_chrome_executable() or CHROME_PATH
        return {
            "skillRoot": str(SKILL_ROOT),
            "pythonBin": sys.executable,
            "nodeBin": NODE_BIN,
            "nodeReady": bool(NODE_BIN and (Path(NODE_BIN).is_file() or shutil.which(NODE_BIN))),
            "ffmpegBin": FFMPEG,
            "ffmpegReady": bool(FFMPEG and (Path(FFMPEG).is_file() or FFMPEG == "ffmpeg")),
            "chromePath": chrome_exec,
            "chromeReady": bool(chrome_exec and Path(chrome_exec).is_file()),
            "mlxDaemonOnline": bool(mlx_st),
            "mlxLoadedModels": mlx_models,
            "ttsServerOnline": bool(tts_st),
            "ttsModelLoaded": bool((tts_st or {}).get("modelLoaded")),
            "ttsRssBytes": int((tts_st or {}).get("rssBytes") or 0),
            "ttsModelName": str((tts_st or {}).get("modelName") or ""),
        }

    def is_known_project_dir(self, cand_dir: Path) -> bool:
        resolved = cand_dir.resolve()
        with self._lock:
            if self.active_project_dir and self.active_project_dir.resolve() == resolved:
                return True
            for it in self._persisted.get("recentProjects") or []:
                p = str(it.get("path") or "")
                if p and Path(p).resolve() == resolved:
                    return True
        return False
