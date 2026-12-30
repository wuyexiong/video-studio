"""Zero-eager-numpy BGM library discovery, Range audio streaming helpers, CLI overrides, and fast audio-only preview remix."""

from __future__ import annotations

import base64
import copy
import hashlib
import json
import os
import re
import shutil
import subprocess
import threading
import time
import urllib.parse
import wave
from http import HTTPStatus
from pathlib import Path
from typing import Any

from .bgm_segments import (
    DEFAULT_BGM_CROSSFADE_SEC,
    apply_cli_bgm_overrides_impl,
    build_saved_bgm_entry,
    clamp_bgm_crossfade_sec,
    enrich_bgm_segments,
    extract_project_chapters_for_bgm,
    format_normalized_bgm_summary,
    parse_raw_bgm_segments,
)
from .config import FFMPEG, SKILL_ROOT, find_banned_bgm_reason, sha256_str


BGM_AUDIO_EXTS: tuple[str, ...] = (".mp3", ".wav", ".m4a", ".ogg", ".flac")
DEFAULT_BGM_GAIN_DB: float = -28.0
MIN_BGM_GAIN_DB: float = -48.0
MAX_BGM_GAIN_DB: float = -12.0
DEFAULT_BGM_DUCK_DB: float = -7.0
MIN_BGM_DUCK_DB: float = -24.0
MAX_BGM_DUCK_DB: float = 0.0

_DISABLE_TOKENS = {"", "none", "off", "false", "mute", "silent"}
_FFMPEG_DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)")
_DURATION_CACHE: dict[str, tuple[int, int, float]] = {}
_REMIX_LOCK = threading.Lock()
_REMIX_PROGRESS: dict[str, dict[str, Any]] = {}


def _set_remix_progress(
    proj_dir: Path | None, *, active: bool, phase: str, percent: int, step_label: str,
    chapter_current: int = 0, chapter_total: int = 0, started_at: float | None = None,
) -> None:
    key = str(proj_dir.resolve()) if proj_dir is not None else "_latest"
    now = time.time()
    with _REMIX_LOCK:
        prev = _REMIX_PROGRESS.get(key) or {}
        t0 = started_at if started_at is not None else float(prev.get("startedAt") or now)
        snap = {
            "ok": True, "active": bool(active), "phase": phase,
            "percent": max(0, min(100, int(percent))), "stepLabel": step_label,
            "chapterCurrent": int(chapter_current), "chapterTotal": int(chapter_total),
            "startedAt": t0, "elapsedMs": max(0, int(round((now - t0) * 1000))),
        }
        _REMIX_PROGRESS[key] = snap
        _REMIX_PROGRESS["_latest"] = snap


def get_bgm_remix_progress(proj_dir: Path | None = None) -> dict[str, Any]:
    default_idle = {
        "ok": True, "active": False, "phase": "idle", "percent": 0,
        "stepLabel": "", "chapterCurrent": 0, "chapterTotal": 0, "startedAt": 0.0, "elapsedMs": 0,
    }
    key = str(proj_dir.resolve()) if proj_dir is not None else "_latest"
    with _REMIX_LOCK:
        entry = _REMIX_PROGRESS.get(key) if proj_dir is not None else _REMIX_PROGRESS.get("_latest")
        snap = dict(entry or default_idle)
    if snap.get("active") and snap.get("startedAt"):
        snap["elapsedMs"] = max(0, int(round((time.time() - float(snap["startedAt"])) * 1000)))
    return snap


def clamp_bgm_gain_db(value: Any, default: float = DEFAULT_BGM_GAIN_DB) -> float:
    if value is None or isinstance(value, bool):
        return default
    try:
        return round(max(MIN_BGM_GAIN_DB, min(MAX_BGM_GAIN_DB, float(value))), 2)
    except (TypeError, ValueError):
        return default


def clamp_bgm_duck_db(value: Any, default: float = DEFAULT_BGM_DUCK_DB) -> float:
    if value is None or isinstance(value, bool):
        return default
    try:
        return round(max(MIN_BGM_DUCK_DB, min(MAX_BGM_DUCK_DB, float(value))), 2)
    except (TypeError, ValueError):
        return default


def get_primary_shared_bgm_dir(ensure_exists: bool = False) -> Path:
    env_dir = (os.environ.get("VSTUDIO_BGM_DIR") or "").strip()
    target = Path(env_dir).expanduser() if env_dir else (Path.home() / "Movies" / "videoStudio" / "_shared_audio" / "bgm")
    if ensure_exists:
        target.mkdir(parents=True, exist_ok=True)
    return target.resolve()


def list_shared_bgm_dirs() -> list[Path]:
    home = Path.home()
    env_dir = (os.environ.get("VSTUDIO_BGM_DIR") or "").strip()
    raw_dirs: list[Path] = []
    if env_dir:
        raw_dirs.append(Path(env_dir).expanduser())
    raw_dirs.extend([
        home / "Movies" / "videoStudio" / "_shared_audio" / "bgm",
        SKILL_ROOT / "assets" / "bgm",
    ])
    out: list[Path] = []
    seen: set[str] = set()
    for d in raw_dirs:
        try:
            if d.is_dir():
                resolved = d.resolve()
                key = str(resolved)
                if key not in seen:
                    seen.add(key)
                    out.append(resolved)
        except OSError:
            continue
    return out


def list_project_bgm_dirs(proj_dir: Path | None) -> list[tuple[Path, str]]:
    if proj_dir is None:
        return []
    base = proj_dir.resolve()
    pairs: list[tuple[Path, str]] = []
    for rel_prefix in ("assets/bgm", "assets/shared/bgm"):
        sub = (base / rel_prefix).resolve()
        if sub.is_dir() and sub.is_relative_to(base):
            pairs.append((sub, rel_prefix))
    return pairs


def resolve_bgm_file_light(raw_ref: str, proj_dir: Path | None = None) -> Path | None:
    raw = str(raw_ref or "").strip()
    if not raw or raw.lower() in _DISABLE_TOKENS:
        return None
    cand_p = Path(raw).expanduser()
    if cand_p.is_absolute() and cand_p.is_file():
        return cand_p.resolve()
    if proj_dir is not None:
        base_proj = proj_dir.resolve()
        rel_p = (base_proj / raw).resolve()
        if rel_p.is_file() and rel_p.is_relative_to(base_proj):
            return rel_p
    search_dirs: list[Path] = [d for d, _ in list_project_bgm_dirs(proj_dir)]
    search_dirs.extend(list_shared_bgm_dirs())
    stem = Path(raw).stem
    for d in search_dirs:
        p = (d / raw).resolve()
        if p.is_file() and p.is_relative_to(d):
            return p
        for ext in BGM_AUDIO_EXTS:
            p2 = (d / f"{stem}{ext}").resolve()
            if p2.is_file() and p2.is_relative_to(d):
                return p2
    return None


def apply_cli_bgm_overrides(
    proj: dict[str, Any], *, bgm: str | None = None, no_bgm: bool = False,
    bgm_gain_db: float | None = None, bgm_duck_db: float | None = None,
) -> None:
    """Apply in-memory CLI BGM overrides (`--bgm`, `--no-bgm`, `--bgm-gain-db`, `--bgm-duck-db`) without mutating disk JSON."""
    apply_cli_bgm_overrides_impl(
        proj, bgm=bgm, no_bgm=no_bgm, bgm_gain_db=bgm_gain_db, bgm_duck_db=bgm_duck_db,
        default_gain_db=DEFAULT_BGM_GAIN_DB, default_duck_db=DEFAULT_BGM_DUCK_DB,
        clamp_gain_fn=clamp_bgm_gain_db, clamp_duck_fn=clamp_bgm_duck_db,
    )


def normalize_bgm_config(raw_bgm: Any, proj_dir: Path | None = None, total_chapters: int | None = None) -> dict[str, Any]:
    """Normalize project `bgm` field (None | bool | str | dict, single or segments[]) into a predictable UI/API structure."""
    enabled, file_ref = False, ""
    gain_db, duck_db = DEFAULT_BGM_GAIN_DB, DEFAULT_BGM_DUCK_DB
    mute_scenes: list[str] = []
    fade_in_sec, fade_out_sec, crossfade_sec = 0.8, 1.2, DEFAULT_BGM_CROSSFADE_SEC
    segments: list[dict[str, Any]] = []

    if isinstance(raw_bgm, str):
        s = raw_bgm.strip()
        if s and s.lower() not in _DISABLE_TOKENS:
            enabled = True
            file_ref = s
    elif isinstance(raw_bgm, dict):
        file_ref = str(raw_bgm.get("file") or raw_bgm.get("name") or "").strip()
        if file_ref.lower() in _DISABLE_TOKENS:
            file_ref = ""
        gain_db = clamp_bgm_gain_db(raw_bgm.get("gain_db"), DEFAULT_BGM_GAIN_DB)
        duck_db = clamp_bgm_duck_db(raw_bgm.get("duck_db"), DEFAULT_BGM_DUCK_DB)
        crossfade_sec = clamp_bgm_crossfade_sec(raw_bgm.get("crossfade_sec", raw_bgm.get("crossfadeSec")))
        parsed_segs = parse_raw_bgm_segments(
            raw_bgm, default_gain_db=gain_db, default_duck_db=duck_db,
            clamp_gain_fn=clamp_bgm_gain_db, clamp_duck_fn=clamp_bgm_duck_db, total_chapters=total_chapters,
        )
        segments = enrich_bgm_segments(parsed_segs, proj_dir=proj_dir, resolve_file_fn=resolve_bgm_file_light)
        if not file_ref and segments:
            file_ref = segments[0]["file"]
        enabled = (raw_bgm.get("enabled") is not False) and bool(file_ref or segments)
        raw_mutes = raw_bgm.get("mute_scenes")
        if isinstance(raw_mutes, list):
            seen_m: set[str] = set()
            for item in raw_mutes:
                sid = str(item or "").strip()
                if sid and sid not in seen_m:
                    seen_m.add(sid)
                    mute_scenes.append(sid)
        try:
            if raw_bgm.get("fade_in_sec") is not None:
                fade_in_sec = max(0.0, min(10.0, float(raw_bgm["fade_in_sec"])))
            if raw_bgm.get("fade_out_sec") is not None:
                fade_out_sec = max(0.0, min(10.0, float(raw_bgm["fade_out_sec"])))
        except (TypeError, ValueError):
            pass

    resolved = resolve_bgm_file_light(file_ref, proj_dir=proj_dir) if file_ref else None
    mode = "segments" if segments else "single"
    any_exists = any(s["exists"] for s in segments) if segments else bool(resolved and resolved.is_file())
    return {
        "enabled": enabled, "mode": mode, "file": file_ref, "gain_db": gain_db, "duck_db": duck_db,
        "crossfade_sec": crossfade_sec, "segments": segments,
        "mute_scenes": mute_scenes, "fade_in_sec": round(fade_in_sec, 2), "fade_out_sec": round(fade_out_sec, 2),
        "resolvedPath": str(resolved) if resolved else "",
        "resolvedName": resolved.name if resolved else (Path(file_ref).name if file_ref else ""),
        "exists": any_exists,
    }


def format_active_bgm_summary(raw_bgm: Any, proj_dir: Path | None = None, total_chapters: int | None = None) -> str | None:
    """Format post-export BGM telemetry summary line when BGM is active and resolved."""
    return format_normalized_bgm_summary(normalize_bgm_config(raw_bgm, proj_dir=proj_dir, total_chapters=total_chapters))


def probe_audio_duration_sec(audio_path: Path) -> float:
    """Fast cached duration probe using stdlib `wave` for PCM WAVs and `ffmpeg -i` header parse for MP3/M4A/OGG/FLAC."""
    try:
        st = audio_path.stat()
    except OSError:
        return 0.0
    cache_key = str(audio_path)
    cached = _DURATION_CACHE.get(cache_key)
    if cached and cached[0] == st.st_mtime_ns and cached[1] == st.st_size:
        return cached[2]

    dur = 0.0
    if audio_path.suffix.lower() == ".wav":
        try:
            with wave.open(str(audio_path), "rb") as wf:
                rate = wf.getframerate()
                if rate > 0:
                    dur = round(wf.getnframes() / float(rate), 2)
        except Exception:
            dur = 0.0

    if dur <= 0.0 and FFMPEG:
        try:
            proc = subprocess.run(
                [str(FFMPEG), "-hide_banner", "-nostdin", "-i", str(audio_path)],
                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, timeout=3.5, check=False,
            )
            m = _FFMPEG_DURATION_RE.search(proc.stderr or "")
            if m:
                dur = round(int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)), 2)
        except Exception:
            dur = 0.0

    if len(_DURATION_CACHE) > 256:
        _DURATION_CACHE.clear()
    _DURATION_CACHE[cache_key] = (st.st_mtime_ns, st.st_size, dur)
    return dur


def _load_manifest_notes(folder: Path) -> dict[str, str]:
    manifest_p = folder / "MANIFEST.md"
    if not manifest_p.is_file():
        return {}
    notes: dict[str, str] = {}
    try:
        for raw_line in manifest_p.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if not line or line.startswith(("#", "| ---", "| :", "|:")):
                continue
            if "|" in line:
                cells = [c.strip().strip("`") for c in line.strip("|").split("|") if c.strip()]
                if len(cells) >= 2:
                    key_cand = Path(cells[0]).name
                    note_txt = " · ".join(c for c in cells[1:] if c)
                    if key_cand:
                        notes[key_cand.lower()] = note_txt
                        notes[Path(key_cand).stem.lower()] = note_txt
            elif line.startswith(("-", "*")):
                m = re.match(r"^[-*]\s+`?([^`:\s]+)`?\s*[:：—-]\s*(.+)$", line)
                if m:
                    k_name = Path(m.group(1).strip()).name
                    notes[k_name.lower()] = m.group(2).strip()
                    notes[Path(k_name).stem.lower()] = m.group(2).strip()
    except OSError:
        return {}
    return notes


def _read_track_sidecar_meta(audio_path: Path, manifest_notes: dict[str, str]) -> dict[str, str]:
    title = ""
    note_parts: list[str] = []
    license_str = ""
    source_str = ""

    for sidecar in (audio_path.with_suffix(".json"), audio_path.parent / f"{audio_path.name}.json"):
        if sidecar.is_file():
            try:
                obj = json.loads(sidecar.read_text(encoding="utf-8"))
                if isinstance(obj, dict):
                    title = str(obj.get("title") or obj.get("name") or "").strip()
                    license_str = str(obj.get("license") or "").strip()
                    source_str = str(obj.get("source") or obj.get("author") or obj.get("artist") or "").strip()
                    raw_note = str(obj.get("note") or obj.get("description") or obj.get("mood") or "").strip()
                    if raw_note:
                        note_parts.append(raw_note)
                    break
            except Exception:
                pass

    if source_str:
        note_parts.append(source_str)
    if license_str:
        note_parts.append(license_str)
    manifest_hit = manifest_notes.get(audio_path.name.lower()) or manifest_notes.get(audio_path.stem.lower()) or ""
    if manifest_hit and manifest_hit not in note_parts:
        note_parts.append(manifest_hit)

    if not title:
        clean_stem = re.sub(r"[_-]+", " ", audio_path.stem).strip()
        title = clean_stem or audio_path.name

    return {"name": title, "note": " · ".join(note_parts), "license": license_str, "source": source_str}


def _extract_project_scenes_for_bgm(proj: dict[str, Any] | None) -> list[dict[str, Any]]:
    if not isinstance(proj, dict):
        return []
    out: list[dict[str, Any]] = []
    for ch_idx, ch in enumerate(proj.get("chapters") or [], 1):
        if not isinstance(ch, dict):
            continue
        for sc in ch.get("scenes") or []:
            if not isinstance(sc, dict) or bool(sc.get("disabled")) or not sc.get("id"):
                continue
            data = sc.get("data") if isinstance(sc.get("data"), dict) else {}
            label = str(
                data.get("headline") or data.get("title") or data.get("topTitle")
                or data.get("heroText") or sc.get("primitive") or ""
            ).strip()
            out.append({
                "id": str(sc["id"]), "chapterIndex": ch_idx,
                "primitive": str(sc.get("primitive") or ""), "label": label[:32],
            })
    return out


def scan_bgm_library(
    proj_dir: Path | None = None,
    proj: dict[str, Any] | None = None,
    project_query: str = "",
) -> dict[str, Any]:
    """Scan shared (`~/Movies/videoStudio/_shared_audio/bgm`, `$VSTUDIO_BGM_DIR`) and project (`assets/bgm`, `assets/shared/bgm`) tracks."""
    tracks: list[dict[str, Any]] = []
    seen_resolved: set[str] = set()
    proj_q = f"&project={urllib.parse.quote(project_query)}" if project_query else ""

    scan_plan: list[tuple[Path, str, str]] = []
    for p_dir, rel_prefix in list_project_bgm_dirs(proj_dir):
        scan_plan.append((p_dir, "project", rel_prefix))
    for s_dir in list_shared_bgm_dirs():
        scan_plan.append((s_dir, "shared", ""))

    for folder, scope, rel_prefix in scan_plan:
        manifest_notes = _load_manifest_notes(folder)
        try:
            entries = sorted(folder.iterdir(), key=lambda p: p.name.lower())
        except OSError:
            continue
        for item in entries:
            if not item.is_file() or item.name.startswith("."):
                continue
            if item.suffix.lower() not in BGM_AUDIO_EXTS:
                continue
            if find_banned_bgm_reason(item.name) is not None:
                continue
            try:
                resolved = item.resolve()
                st = resolved.stat()
            except OSError:
                continue
            res_key = str(resolved)
            if res_key in seen_resolved:
                continue
            seen_resolved.add(res_key)

            file_ref = f"{rel_prefix}/{item.name}" if rel_prefix else item.name
            meta = _read_track_sidecar_meta(resolved, manifest_notes)
            stream_url = f"/api/bgm/stream?scope={scope}&file={urllib.parse.quote(file_ref)}{proj_q}"
            tracks.append({
                "id": sha256_str(f"{scope}:{file_ref}:{resolved}")[:12],
                "name": meta["name"], "fileName": item.name, "file": file_ref, "scope": scope,
                "durationSec": probe_audio_duration_sec(resolved), "sizeBytes": st.st_size,
                "streamUrl": stream_url, "note": meta["note"], "license": meta["license"], "source": meta["source"],
            })

    shared_dir = get_primary_shared_bgm_dir(ensure_exists=False)
    proj_bgm_dir = str((proj_dir.resolve() / "assets" / "bgm")) if proj_dir else ""
    chapters_meta = extract_project_chapters_for_bgm(proj)
    return {
        "ok": True, "sharedDir": str(shared_dir), "sharedDirExists": shared_dir.is_dir(),
        "projectBgmDir": proj_bgm_dir,
        "currentBgm": normalize_bgm_config(
            proj.get("bgm") if isinstance(proj, dict) else None,
            proj_dir=proj_dir, total_chapters=len(chapters_meta) or None,
        ),
        "chapters": chapters_meta, "scenes": _extract_project_scenes_for_bgm(proj), "tracks": tracks,
    }


def resolve_bgm_stream_target(scope: str, file_ref: str, proj_dir: Path | None = None) -> Path | None:
    """Resolve and strictly contain an audio stream request within allowed BGM folders."""
    clean_ref = urllib.parse.unquote(str(file_ref or "")).strip().lstrip("/")
    if not clean_ref or "\x00" in clean_ref:
        return None
    parts = Path(clean_ref).parts
    if any(p in {"", ".", ".."} or p.startswith(".") for p in parts):
        return None
    if Path(clean_ref).suffix.lower() not in BGM_AUDIO_EXTS:
        return None
    if find_banned_bgm_reason(clean_ref) is not None:
        return None

    clean_scope = str(scope or "shared").strip().lower()
    if clean_scope == "project":
        if proj_dir is None:
            return None
        base = proj_dir.resolve()
        cand = (base / clean_ref).resolve()
        allowed_roots = [d for d, _ in list_project_bgm_dirs(base)]
        if cand.is_file() and any(cand.is_relative_to(root) for root in allowed_roots):
            return cand
        for root in allowed_roots:
            cand2 = (root / Path(clean_ref).name).resolve()
            if cand2.is_file() and cand2.is_relative_to(root):
                return cand2
        return None

    if clean_scope == "shared":
        for s_dir in list_shared_bgm_dirs():
            cand = (s_dir / Path(clean_ref).name).resolve()
            if cand.is_file() and cand.is_relative_to(s_dir):
                return cand
        return None
    return None


def _sanitize_bgm_filename(raw_name: str) -> str:
    p = Path(str(raw_name or "").strip())
    ext = p.suffix.lower()
    if ext not in BGM_AUDIO_EXTS:
        raise ValueError(f"不支持的音频格式 {ext or '(无后缀)'}，仅支持 {', '.join(BGM_AUDIO_EXTS)}")
    banned = find_banned_bgm_reason(p.name)
    if banned:
        raise ValueError(f"[Audio Hygiene] {banned}")
    raw_stem = re.sub(r"[^\w\u4e00-\u9fff.-]+", "_", p.stem).strip("._-") or "bgm_track"
    safe_name = f"{raw_stem}{ext}"
    banned_after = find_banned_bgm_reason(safe_name)
    if banned_after:
        raise ValueError(f"[Audio Hygiene] {banned_after}")
    return safe_name


def import_bgm_track(
    *, scope: str = "shared", proj_dir: Path | None = None,
    source_path: Path | None = None, file_name: str = "", base64_data: str = "",
) -> dict[str, Any]:
    """Import a local royalty-free music file into shared global library or project `assets/bgm/`."""
    clean_scope = str(scope or "shared").strip().lower()
    if clean_scope not in {"shared", "project"}:
        raise ValueError("scope must be 'shared' or 'project'")
    if clean_scope == "project" and proj_dir is None:
        raise ValueError("导入到当前工程需要先打开一个活动工程")

    if source_path is not None:
        src = Path(source_path).expanduser().resolve()
        if not src.is_file():
            raise FileNotFoundError(f"未找到本地音频文件：{src}")
        safe_name = _sanitize_bgm_filename(file_name or src.name)
        raw_bytes: bytes | None = None
    elif file_name and base64_data:
        safe_name = _sanitize_bgm_filename(file_name)
        try:
            raw_bytes = base64.b64decode(base64_data)
        except Exception as exc:
            raise ValueError(f"音频 Base64 解码失败：{exc}") from exc
        if not raw_bytes:
            raise ValueError("导入的音频内容为空")
        src = None
    else:
        raise ValueError("请提供 'sourcePath' 或 ('fileName' + 'base64Data')")

    if clean_scope == "shared":
        dst_dir = get_primary_shared_bgm_dir(ensure_exists=True)
        rel_prefix = ""
    else:
        assert proj_dir is not None
        dst_dir = (proj_dir.resolve() / "assets" / "bgm").resolve()
        dst_dir.mkdir(parents=True, exist_ok=True)
        rel_prefix = "assets/bgm"

    dst_path = (dst_dir / safe_name).resolve()
    if not dst_path.is_relative_to(dst_dir):
        raise ValueError("目标文件名越界")

    if src is not None and src == dst_path:
        pass
    else:
        from .fs_sync import make_unique_tmp_path

        tmp_dst = make_unique_tmp_path(dst_path, ".tmp")
        try:
            if src is not None:
                shutil.copy2(src, tmp_dst)
            else:
                assert raw_bytes is not None
                tmp_dst.write_bytes(raw_bytes)
            tmp_dst.replace(dst_path)
        finally:
            tmp_dst.unlink(missing_ok=True)

    file_ref = f"{rel_prefix}/{safe_name}" if rel_prefix else safe_name
    st = dst_path.stat()
    meta = _read_track_sidecar_meta(dst_path, _load_manifest_notes(dst_dir))
    return {
        "id": sha256_str(f"{clean_scope}:{file_ref}:{dst_path}")[:12],
        "name": meta["name"], "fileName": safe_name, "file": file_ref, "scope": clean_scope,
        "durationSec": probe_audio_duration_sec(dst_path), "sizeBytes": st.st_size,
        "streamUrl": f"/api/bgm/stream?scope={clean_scope}&file={urllib.parse.quote(file_ref)}",
        "note": meta["note"], "license": meta["license"], "source": meta["source"],
    }


def remix_project_bgm_preview(
    proj: dict[str, Any], proj_dir: Path, out_dir: Path, t0_override: float | None = None, proj_file: Path | None = None,
) -> dict[str, Any]:
    """Fast audio-only preview remix: reuses 100% of cached TTS WAVs, skips captures/storyboards, and updates preview_bundle.json."""
    from .fs_sync import bgm_remix_lock, project_edit_lock
    from .project_discovery import read_json_dict, resolve_preview_paths, safe_slug_name
    from .project_editor import fast_patch_preview_bundle, rebuild_dry_preview_bundle

    with bgm_remix_lock(out_dir):
        t0 = t0_override if t0_override is not None else time.time()
        proj_copy = copy.deepcopy(proj)
        slug = safe_slug_name(str(proj_copy.get("slug") or "project"))
        fps = int(proj_copy.get("fps") or 30)
        speed_default = float(proj_copy.get("speed_factor") or 1.06)
        total_ch = max(1, sum(1 for c in (proj_copy.get("chapters") or []) if any(not bool(s.get("disabled")) for s in (c.get("scenes") or []))))
        out_dir.mkdir(parents=True, exist_ok=True)
        cache_dir = out_dir / ".vstudio_cache"
        cache_dir.mkdir(parents=True, exist_ok=True)

        paths = resolve_preview_paths(proj_dir, out_dir, slug)
        existing_identity = read_json_dict(paths["studioPropsPath"])
        existing_bundle = read_json_dict(paths["bundlePath"])
        existing_mode = str(existing_identity.get("mode") or existing_bundle.get("mode") or "")

        has_any_voice_cache = (
            any(cache_dir.glob("clause_*.wav")) or any(cache_dir.glob("group_*.json")) or any(cache_dir.glob("human_clean_*.wav"))
        )
        if existing_mode == "dry-preview" and not has_any_voice_cache:
            with project_edit_lock(proj_dir):
                latest_proj = read_json_dict(proj_file) if proj_file and proj_file.is_file() else proj_copy
                meta = fast_patch_preview_bundle(latest_proj or proj_copy, proj_dir, out_dir, slug) or rebuild_dry_preview_bundle(latest_proj or proj_copy, proj_dir, out_dir)
            _set_remix_progress(proj_dir, active=False, phase="done", percent=100, step_label="已更新无声排版预览配置", chapter_current=total_ch, chapter_total=total_ch, started_at=t0)
            return {
                "remixed": False, "mode": "dry-preview", "bundleVersion": str((meta or {}).get("bundleVersion") or ""),
                "elapsedMs": int(round((time.time() - t0) * 1000)),
                "message": "当前为无声排版预览 (--dry-preview)，BGM 配置已保存；生成真声预览或导出时自动混入",
            }

        _set_remix_progress(proj_dir, active=True, phase="loading_engine", percent=18, step_label=f"正在加载混音引擎与配音干声缓存 (共 {total_ch} 章)…", chapter_current=0, chapter_total=total_ch, started_at=t0)
        from .chapter_builders import TTSCacheMissError, build_chapters_clone_mode, build_chapters_passthrough_mode
        from .studio_daemon import stage_preview_bundle

        def _on_ch_done(ch_obj: dict[str, Any]) -> None:
            idx = int(ch_obj.get("chapterIndex") or 1)
            pct = 22 + int(round(56.0 * min(1.0, idx / float(total_ch))))
            label = f"已完成第 {idx} / {total_ch} 章闪避混音 (Ch{idx:02d})" if idx >= total_ch else f"正在重混第 {idx + 1} / {total_ch} 章闪避音轨 (Ch{idx + 1:02d})…"
            _set_remix_progress(proj_dir, active=True, phase="mixing_chapter", percent=pct, step_label=label, chapter_current=idx, chapter_total=total_ch, started_at=t0)

        _set_remix_progress(proj_dir, active=True, phase="mixing_chapter", percent=22, step_label=f"正在重混第 1 / {total_ch} 章闪避音轨 (Ch01)…", chapter_current=0, chapter_total=total_ch, started_at=t0)
        try:
            raw_voice = proj_copy.get("raw_voice_path")
            if raw_voice or proj_copy.get("voice_mode") == "passthrough":
                if not raw_voice or not (proj_dir / str(raw_voice)).resolve().is_file():
                    raise TTSCacheMissError("Passthrough raw_voice_path not available for cached audio remix")
                chapters = build_chapters_passthrough_mode(
                    proj_copy, (proj_dir / str(raw_voice)).resolve(), cache_dir, fps=fps, proj_dir=proj_dir, on_chapter_done=_on_ch_done
                )
            else:
                chapters = build_chapters_clone_mode(
                    proj_copy, cache_dir, speed_default=speed_default, fps=fps, proj_dir=proj_dir, forbid_tts_synth=True, on_chapter_done=_on_ch_done
                )
        except TTSCacheMissError:
            with project_edit_lock(proj_dir):
                latest_proj = read_json_dict(proj_file) if proj_file and proj_file.is_file() else proj_copy
                meta = fast_patch_preview_bundle(latest_proj or proj_copy, proj_dir, out_dir, slug) or existing_identity
            _set_remix_progress(proj_dir, active=False, phase="done", percent=100, step_label="BGM 配置已保存（待首次真声合成）", chapter_current=total_ch, chapter_total=total_ch, started_at=t0)
            return {
                "remixed": False, "needsTtsRebuild": True, "mode": existing_mode or "dry-preview",
                "bundleVersion": str((meta or {}).get("bundleVersion") or ""),
                "elapsedMs": int(round((time.time() - t0) * 1000)),
                "message": "BGM 配置已保存；检测到尚未合成配音的台词，请先运行真声预览 (--preview)",
            }

        _set_remix_progress(proj_dir, active=True, phase="mastering_bundle", percent=86, step_label="正在封装连续预览主音轨 (M4A) 与时间轴…", chapter_current=total_ch, chapter_total=total_ch, started_at=t0)
        pub_hint_str = str(existing_identity.get("publicRoot") or "").strip()
        pub_override = Path(pub_hint_str) if pub_hint_str and Path(pub_hint_str).is_dir() else None
        with project_edit_lock(proj_dir):
            latest_disk = read_json_dict(proj_file) if proj_file and proj_file.is_file() else {}
            stage_proj = latest_disk if latest_disk.get("chapters") else proj_copy
            _, studio_props_path, _, _ = stage_preview_bundle(
                proj=stage_proj, proj_dir=proj_dir, out_dir=out_dir, chapters=chapters, slug=slug, fps=fps, mode_name="preview", public_root_override=pub_override
            )
            if latest_disk.get("chapters") and latest_disk != proj_copy:
                fast_patch_preview_bundle(latest_disk, proj_dir, out_dir, slug)
            new_identity = read_json_dict(studio_props_path)
            new_bundle = read_json_dict(paths["bundlePath"])
        _set_remix_progress(proj_dir, active=False, phase="done", percent=100, step_label="预览音轨重混完成", chapter_current=total_ch, chapter_total=total_ch, started_at=t0)
        return {
            "remixed": True, "mode": "preview", "bundleVersion": str(new_identity.get("bundleVersion") or ""),
            "masterAudioFile": str(new_bundle.get("masterAudioFile") or ""),
            "chapterAudioFiles": [str(c.get("audioFile") or "") for c in (new_bundle.get("chapters") or [])],
            "elapsedMs": int(round((time.time() - t0) * 1000)), "message": "已完成预览音频重混并热更新播放器",
        }


def save_project_bgm_config(
    proj_file: Path,
    out_dir: Path,
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Atomically write `bgm` config back to `video_project*.json`, record undo history, and optionally fast-remix preview."""
    from .fs_sync import atomic_write_text, project_edit_lock
    from .linter import lint_project
    from .project_discovery import safe_slug_name
    from .project_editor import EditHistoryStore, fast_patch_preview_bundle

    proj_file = proj_file.resolve()
    proj_dir = proj_file.parent
    out_dir = out_dir.resolve()
    with project_edit_lock(proj_dir):
        orig_raw_text = proj_file.read_text(encoding="utf-8")
        proj = json.loads(orig_raw_text)
        slug = safe_slug_name(str(proj.get("slug") or proj_file.stem))

        total_ch = max(1, len(extract_project_chapters_for_bgm(proj)))
        mutated = copy.deepcopy(proj)
        new_bgm, label_track = build_saved_bgm_entry(
            mutated.get("bgm"), payload, total_chapters=total_ch,
            default_gain_db=DEFAULT_BGM_GAIN_DB, default_duck_db=DEFAULT_BGM_DUCK_DB,
            find_banned_fn=find_banned_bgm_reason, clamp_gain_fn=clamp_bgm_gain_db, clamp_duck_fn=clamp_bgm_duck_db,
        )
        mutated["bgm"] = new_bgm
        if mutated.get("ambient_bed") is True:
            mutated["ambient_bed"] = False

        lint_warnings = lint_project(copy.deepcopy(mutated), strict_sync=False, proj_dir=proj_dir)

        new_raw_text = json.dumps(mutated, ensure_ascii=False, indent=2) + "\n"
        new_hash = hashlib.sha256(new_raw_text.encode("utf-8")).hexdigest()
        atomic_write_text(proj_file, new_raw_text)

        hist_status = EditHistoryStore(out_dir, slug).record_before_write(
            orig_raw_text, new_hash, f"更新 BGM ({label_track})"
        )

    remix_res: dict[str, Any] = {"remixed": False, "bundleVersion": ""}
    if bool(payload.get("remixPreview", False)):
        t_start = time.time()
        _set_remix_progress(proj_dir, active=True, phase="saving", percent=10, step_label="正在写入工程 BGM 配置并准备重混…", started_at=t_start)
        try:
            remix_res = remix_project_bgm_preview(mutated, proj_dir, out_dir, t0_override=t_start, proj_file=proj_file)
        except Exception as exc:
            _set_remix_progress(proj_dir, active=False, phase="error", percent=0, step_label=f"重混失败：{exc}", started_at=t_start)
            raise
    else:
        with project_edit_lock(proj_dir):
            patched_meta = fast_patch_preview_bundle(mutated, proj_dir, out_dir, slug)
        if patched_meta:
            remix_res["bundleVersion"] = str(patched_meta.get("bundleVersion") or "")
            remix_res["mode"] = str(patched_meta.get("mode") or "")

    return {
        "ok": True, "bgm": normalize_bgm_config(mutated["bgm"], proj_dir=proj_dir, total_chapters=total_ch),
        "rawBgm": mutated["bgm"], "sourceHash": new_hash, "lintWarnings": lint_warnings, "history": hist_status, **remix_res,
    }


def handle_bgm_http_get(
    handler: Any, req_path: str, qs: dict[str, list[str]], *,
    active_proj_dir: Path | None, active_proj_file: Path | None,
    is_allowed_project_dir_fn=None, head_only: bool = False,
) -> bool:
    """Shared GET/HEAD handler for `/api/bgm/library`, `/api/bgm/stream`, and `/api/bgm/remix-progress`."""
    if req_path not in ("/api/bgm/library", "/api/bgm/stream", "/api/bgm/remix-progress"):
        return False
    if req_path == "/api/bgm/remix-progress":
        handler._send_json(get_bgm_remix_progress(active_proj_dir), head_only=head_only)
        return True

    proj_param = (qs.get("project") or [""])[0].strip()
    target_proj_dir = active_proj_dir
    if proj_param:
        cand_dir = Path(proj_param).expanduser().resolve()
        if cand_dir.is_file():
            cand_dir = cand_dir.parent
        allowed = (
            (active_proj_dir is not None and cand_dir == active_proj_dir.resolve())
            or (is_allowed_project_dir_fn is not None and bool(is_allowed_project_dir_fn(cand_dir)))
        )
        if not allowed:
            handler._send_json({"ok": False, "error": "Project directory not authorized"}, status=HTTPStatus.FORBIDDEN, head_only=head_only)
            return True
        target_proj_dir = cand_dir

    if req_path == "/api/bgm/library":
        proj_obj: dict[str, Any] | None = None
        if active_proj_file and active_proj_file.is_file() and target_proj_dir and active_proj_dir and target_proj_dir.resolve() == active_proj_dir.resolve():
            try:
                proj_obj = json.loads(active_proj_file.read_text(encoding="utf-8"))
            except Exception:
                proj_obj = None
        elif target_proj_dir:
            for fn in ("video_project.json", "video_project_en.json"):
                fp = target_proj_dir / fn
                if fp.is_file():
                    try:
                        proj_obj = json.loads(fp.read_text(encoding="utf-8"))
                        break
                    except Exception:
                        pass
        lib = scan_bgm_library(
            proj_dir=target_proj_dir,
            proj=proj_obj,
            project_query=str(target_proj_dir) if (proj_param and target_proj_dir) else "",
        )
        handler._send_json(lib, head_only=head_only)
        return True

    scope = (qs.get("scope") or ["shared"])[0]
    file_ref = (qs.get("file") or [""])[0]
    audio_p = resolve_bgm_stream_target(scope, file_ref, proj_dir=target_proj_dir)
    if audio_p is None or not audio_p.is_file():
        handler._send_bytes(b"BGM track not found", "text/plain; charset=utf-8", status=HTTPStatus.NOT_FOUND, head_only=head_only)
        return True
    handler._serve_file_with_range(audio_p, cache_control="no-cache", head_only=head_only)
    return True


def handle_bgm_http_post(
    handler: Any, req_path: str, payload: dict[str, Any], *,
    active_proj_dir: Path | None, active_proj_file: Path | None, active_out_dir: Path | None,
) -> bool:
    """Shared POST handler for `/api/bgm/import`, `/api/bgm/ensure-dir`, and `/api/project/bgm`."""
    if req_path == "/api/bgm/ensure-dir":
        shared_dir = get_primary_shared_bgm_dir(ensure_exists=True)
        handler._send_json({"ok": True, "sharedDir": str(shared_dir)})
        return True

    if req_path == "/api/bgm/import":
        scope = str(payload.get("scope") or "shared").strip().lower()
        src_str = str(payload.get("sourcePath") or "").strip()
        file_name = str(payload.get("fileName") or "").strip()
        b64_data = str(payload.get("base64Data") or "").strip()
        try:
            imported = import_bgm_track(
                scope=scope,
                proj_dir=active_proj_dir,
                source_path=Path(src_str) if src_str else None,
                file_name=file_name,
                base64_data=b64_data,
            )
            proj_obj = None
            if active_proj_file and active_proj_file.is_file():
                try:
                    proj_obj = json.loads(active_proj_file.read_text(encoding="utf-8"))
                except Exception:
                    proj_obj = None
            lib = scan_bgm_library(proj_dir=active_proj_dir, proj=proj_obj)
            handler._send_json({"ok": True, "imported": imported, **lib})
        except FileNotFoundError as exc:
            handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.NOT_FOUND)
        except Exception as exc:
            handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
        return True

    if req_path == "/api/project/bgm":
        if not active_proj_file or not active_out_dir:
            handler._send_json({"ok": False, "error": "No active project open"}, status=HTTPStatus.BAD_REQUEST)
            return True
        try:
            res = save_project_bgm_config(active_proj_file, active_out_dir, payload)
            handler._send_json(res)
        except Exception as exc:
            handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
        return True

    return False
