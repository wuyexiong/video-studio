"""Curated SFX library resolution, continuous voice-ducked BGM mixing, and pause_scale helpers."""

from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path
import numpy as np
from scipy import signal

from .bgm_library import (
    BGM_AUDIO_EXTS, DEFAULT_BGM_DUCK_DB, DEFAULT_BGM_GAIN_DB,
    clamp_bgm_duck_db, clamp_bgm_gain_db, list_shared_bgm_dirs, resolve_bgm_file_light,
)
from .bgm_segments import clamp_bgm_crossfade_sec, has_raw_bgm_segments, resolve_chapter_bgm_plan
from .config import (
    BANNED_SFX_EXACT, BANNED_SFX_RE, FFMPEG, SAFE_SFX_WHITELIST,
    find_banned_bgm_reason, find_banned_sfx_reason, sha256_str,
)
from .fs_sync import make_unique_tmp_path


_SFX_PCM_CACHE: dict[tuple[str, int, int, int], np.ndarray] = {}
_BGM_PCM_CACHE: dict[tuple[str, int, int, int], np.ndarray] = {}
_BGM_TRACK_RMS_CACHE: dict[tuple[str, int, int, int], float] = {}
_MAX_CACHED_BGM_SAMPLES = 20 * 60 * 48000


def _compute_active_rms(arr: np.ndarray) -> float:
    """Compute track-global active RMS across non-silent (> -50 dBFS) 50ms frames with a safe floor."""
    if len(arr) == 0:
        return 0.05
    win = 2400
    if len(arr) >= win:
        n_frames = len(arr) // win
        framed = arr[: n_frames * win].reshape(n_frames, win)
        frame_rms = np.sqrt(np.mean(framed * framed, axis=1))
        active = frame_rms[frame_rms > 0.00316]  # > -50 dBFS
        if len(active) > 0:
            return max(1e-3, float(np.sqrt(np.mean(active * active))))
    return max(1e-3, float(np.sqrt(np.mean(arr * arr))))


def _load_or_slice_bgm_mono(bgm_file: Path, sr: int, start_sec: float, n_len: int) -> tuple[np.ndarray, float]:
    """Decode BGM once into a bounded 2-track RAM cache and return `(slice_pcm, track_global_active_rms)`."""
    st = bgm_file.stat()
    cache_key = (str(bgm_file), int(st.st_size), int(st.st_mtime_ns), int(sr))
    full_pcm = _BGM_PCM_CACHE.get(cache_key)
    if full_pcm is None and st.st_size <= 80 * 1024 * 1024:
        decoded = _decode_audio_mono_f32(bgm_file, sr=sr)
        if 0 < len(decoded) <= _MAX_CACHED_BGM_SAMPLES:
            if len(_BGM_PCM_CACHE) >= 2:
                _BGM_PCM_CACHE.pop(next(iter(_BGM_PCM_CACHE)), None)
            _BGM_PCM_CACHE[cache_key] = decoded
            _BGM_TRACK_RMS_CACHE[cache_key] = _compute_active_rms(decoded)
            full_pcm = decoded
    track_rms = _BGM_TRACK_RMS_CACHE.get(cache_key)
    if full_pcm is not None and len(full_pcm) > 0:
        if track_rms is None:
            track_rms = _compute_active_rms(full_pcm)
            _BGM_TRACK_RMS_CACHE[cache_key] = track_rms
        total_n = len(full_pcm)
        start_idx = int(round(max(0.0, float(start_sec)) * sr)) % total_n
        if start_idx + n_len <= total_n:
            return full_pcm[start_idx : start_idx + n_len].astype(np.float32, copy=True), track_rms
        head = full_pcm[start_idx:]
        rem = n_len - len(head)
        q, r = divmod(rem, total_n)
        parts = [head]
        if q > 0:
            parts.extend([full_pcm] * q)
        if r > 0:
            parts.append(full_pcm[:r])
        return np.concatenate(parts).astype(np.float32, copy=True), track_rms
    dur_sec = (n_len / float(sr)) + 0.15
    bgm = _decode_audio_mono_f32(bgm_file, sr=sr, start_sec=max(0.0, float(start_sec)), duration_sec=dur_sec, loop=True)
    if len(bgm) == 0:
        return bgm, 0.05
    if track_rms is None:
        track_rms = _compute_active_rms(bgm)
        _BGM_TRACK_RMS_CACHE[cache_key] = track_rms
    if len(bgm) < n_len:
        bgm = np.tile(bgm, int(np.ceil(n_len / float(len(bgm)))))
    return bgm[:n_len].astype(np.float32, copy=True), track_rms


def resolve_pause_scale(proj: dict, ch: dict | None = None, sc: dict | None = None) -> float:
    raw = None
    if isinstance(sc, dict) and sc.get("pause_scale") is not None:
        raw = sc.get("pause_scale")
    elif isinstance(ch, dict) and ch.get("pause_scale") is not None:
        raw = ch.get("pause_scale")
    elif isinstance(proj, dict) and proj.get("pause_scale") is not None:
        raw = proj.get("pause_scale")
    if raw is None or isinstance(raw, bool):
        return 1.0
    try:
        return max(0.25, min(2.0, float(raw)))
    except (TypeError, ValueError):
        return 1.0


def parse_sfx_cue(
    raw_sfx,
    default_kind: str,
    default_gain_db: float | None = None,
) -> tuple[str, float | None, float, str] | None:
    """Parse bool | str | dict SFX spec into (kind, gain_db, offset_sec, align)."""
    if raw_sfx is False or raw_sfx is None:
        return None
    if raw_sfx is True:
        return (default_kind, default_gain_db, -0.045, "start")
    if isinstance(raw_sfx, str):
        name = raw_sfx.strip()
        if not name or name.lower() in ("none", "off", "false", "mute", "silent"):
            return None
        align = "end" if name.lower() in ("riser", "whoosh-cinematic") else "start"
        offset = 0.0 if align == "end" else -0.045
        return (name, default_gain_db, offset, align)
    if isinstance(raw_sfx, dict):
        name = str(raw_sfx.get("name") or raw_sfx.get("file") or default_kind).strip()
        if not name or name.lower() in ("none", "off", "false", "mute", "silent"):
            return None
        gain_raw = raw_sfx.get("gain_db", default_gain_db)
        gain_db = float(gain_raw) if gain_raw is not None else default_gain_db
        align = str(raw_sfx.get("align") or ("end" if name.lower() in ("riser", "whoosh-cinematic") else "start")).lower()
        offset = float(raw_sfx.get("offset_sec", 0.0 if align == "end" else -0.045))
        return (name, gain_db, offset, align)
    return None


def _sfx_library_dirs() -> list[Path]:
    home = Path.home()
    skill_root = Path(__file__).resolve().parents[2]
    env_dir = (os.environ.get("VSTUDIO_SFX_DIR") or "").strip()
    dirs: list[Path] = []
    if env_dir:
        dirs.append(Path(env_dir).expanduser())
    dirs.extend([
        home / "Movies" / "videoStudio" / "_shared_audio" / "sfx",
        skill_root / "assets" / "sfx",
        home / ".gemini" / "antigravity-cli" / "skills" / "media-use" / "audio" / "assets" / "sfx",
        home / ".gemini" / "config" / "skills" / "media-use" / "audio" / "assets" / "sfx",
    ])
    return [d for d in dirs if d.is_dir()]


def _bgm_library_dirs() -> list[Path]:
    return list_shared_bgm_dirs()


def _decode_audio_mono_f32(
    path: Path,
    sr: int = 48000,
    start_sec: float | None = None,
    duration_sec: float | None = None,
    loop: bool = False,
) -> np.ndarray:
    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error"]
    if loop:
        cmd.extend(["-stream_loop", "-1"])
    if start_sec is not None and start_sec > 0.0:
        cmd.extend(["-ss", f"{start_sec:.3f}"])
    cmd.extend(["-i", str(path)])
    if duration_sec is not None and duration_sec > 0.0:
        cmd.extend(["-t", f"{duration_sec:.3f}"])
    cmd.extend(["-ac", "1", "-ar", str(sr), "-f", "f32le", "pipe:1"])
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    if not proc.stdout:
        return np.zeros(0, dtype=np.float32)
    return np.frombuffer(proc.stdout, dtype=np.float32).copy()


def resolve_sfx_file(name_or_path: str, proj_dir: Path | None = None) -> Path | None:
    raw = str(name_or_path or "").strip()
    if not raw or raw in ("warm_pop", "soft_transition"):
        return None
    cand_p = Path(raw).expanduser()
    if cand_p.is_absolute() and cand_p.is_file():
        return cand_p.resolve()
    if proj_dir is not None:
        rel_p = (proj_dir / raw).resolve()
        if rel_p.is_file() and rel_p.is_relative_to(proj_dir.resolve()):
            return rel_p
    slug = re.sub(r"[^a-z0-9._-]+", "-", raw.lower()).strip("-")
    stem = Path(slug).stem if Path(slug).suffix in (".mp3", ".wav", ".m4a", ".ogg", ".flac") else slug
    search_dirs: list[Path] = []
    if proj_dir is not None:
        for sub in (proj_dir / "assets" / "sfx", proj_dir / "assets" / "shared" / "sfx"):
            if sub.is_dir():
                search_dirs.append(sub)
    search_dirs.extend(_sfx_library_dirs())
    for d in search_dirs:
        for ext in ("", ".mp3", ".wav", ".m4a", ".ogg"):
            p = d / (slug if ext == "" else f"{stem}{ext}")
            if p.is_file():
                return p.resolve()
    return None


def resolve_bgm_file(raw_ref: str, proj_dir: Path | None = None) -> Path | None:
    return resolve_bgm_file_light(raw_ref, proj_dir=proj_dir)


def _file_stat_sig(raw_file: str, proj_dir: Path | None) -> str | None:
    resolved = resolve_bgm_file(raw_file, proj_dir=proj_dir)
    if resolved and resolved.is_file():
        st = resolved.stat()
        return f"{resolved}|{st.st_size}|{st.st_mtime_ns}"
    return None


def bgm_cache_fingerprint(
    bgm_cfg,
    proj_dir: Path | None,
    *,
    chapter_number: int | None = None,
    total_chapters: int | None = None,
) -> dict | None:
    if not bgm_cfg:
        return None
    cfg = {"file": bgm_cfg} if isinstance(bgm_cfg, str) else (dict(bgm_cfg) if isinstance(bgm_cfg, dict) else None)
    if not cfg or cfg.get("enabled") is False:
        return None
    if has_raw_bgm_segments(cfg) and cfg.get("_mode") not in ("segments", "intra_chapter_split"):
        plan = resolve_chapter_bgm_plan(
            cfg,
            chapter_number=chapter_number or 1,
            total_chapters=total_chapters or 1,
            clamp_gain_fn=clamp_bgm_gain_db,
            clamp_duck_fn=clamp_bgm_duck_db,
            default_gain_db=DEFAULT_BGM_GAIN_DB,
            default_duck_db=DEFAULT_BGM_DUCK_DB,
        )
        if not plan:
            return None
        cfg = dict(plan)

    if cfg.get("_mode") == "intra_chapter_split" and isinstance(cfg.get("segments"), list):
        seg_fps = [
            {
                "file": str(s["file"]),
                "gain_db": clamp_bgm_gain_db(s.get("gain_db")),
                "_resolved": _file_stat_sig(str(s["file"]), proj_dir),
            }
            for s in cfg["segments"]
        ]
        out_fp: dict = {
            "_mode": "intra_chapter_split",
            "segments": seg_fps,
            "duck_db": clamp_bgm_duck_db(cfg.get("duck_db")),
            "crossfade_sec": clamp_bgm_crossfade_sec(cfg.get("crossfade_sec")),
        }
        if isinstance(cfg.get("mute_scenes"), list):
            out_fp["mute_scenes"] = [str(x) for x in cfg["mute_scenes"] if str(x or "").strip()]
        if cfg.get("mute_max_sec") is not None:
            out_fp["mute_max_sec"] = cfg.get("mute_max_sec")
        return out_fp

    raw_file = str(cfg.get("file") or cfg.get("name") or "").strip()
    if not raw_file or raw_file.lower() in ("none", "off", "false", "mute", "silent"):
        return None
    cfg["file"] = raw_file
    cfg["gain_db"] = clamp_bgm_gain_db(cfg.get("gain_db"))
    cfg["duck_db"] = clamp_bgm_duck_db(cfg.get("duck_db"))
    if "mute_scenes" in cfg and isinstance(cfg.get("mute_scenes"), list):
        cfg["mute_scenes"] = [str(x) for x in cfg["mute_scenes"] if str(x or "").strip()]
    cfg["_resolved"] = _file_stat_sig(raw_file, proj_dir)
    return cfg


def prepare_chapter_bgm_runtime(
    bgm_cfg: dict | str | None,
    *,
    proj_dir: Path | None,
    chapter_number: int,
    total_chapters: int,
    total_samples_acc: int,
    seg_elapsed_samples: dict[int, int],
    sr: int,
) -> tuple[dict | str | None, dict | None, float, int | None]:
    """Resolve per-chapter BGM plan, cache fingerprint, and segment-local start offset (0.0 on new segment)."""
    if not bgm_cfg:
        return None, None, round(total_samples_acc / float(sr), 3), None
    if not has_raw_bgm_segments(bgm_cfg):
        fp = bgm_cache_fingerprint(bgm_cfg, proj_dir)
        return bgm_cfg, fp, round(total_samples_acc / float(sr), 3), (0 if fp else None)
    plan = resolve_chapter_bgm_plan(
        bgm_cfg,
        chapter_number=chapter_number,
        total_chapters=total_chapters,
        clamp_gain_fn=clamp_bgm_gain_db,
        clamp_duck_fn=clamp_bgm_duck_db,
        default_gain_db=DEFAULT_BGM_GAIN_DB,
        default_duck_db=DEFAULT_BGM_DUCK_DB,
    )
    if not plan:
        return None, None, 0.0, None
    seg_idx = int(plan.get("_segment_index", 0))
    fp = bgm_cache_fingerprint(plan, proj_dir)
    offset_sec = round(seg_elapsed_samples.get(seg_idx, 0) / float(sr), 3)
    return plan, fp, offset_sec, (seg_idx if fp else None)


def make_warm_sfx(
    kind: str,
    sr: int = 48000,
    proj_dir: Path | None = None,
    gain_db: float | None = None,
) -> np.ndarray:
    banned_reason = find_banned_sfx_reason(kind)
    if banned_reason:
        raise ValueError(f"[Banned SFX] {banned_reason}")
    sfx_path = resolve_sfx_file(kind, proj_dir=proj_dir)
    if sfx_path is not None:
        try:
            sfx_st = sfx_path.stat()
            cache_key = (str(sfx_path), int(sfx_st.st_size), int(sfx_st.st_mtime_ns), int(sr))
        except OSError:
            cache_key = (str(sfx_path), 0, 0, int(sr))
        base = _SFX_PCM_CACHE.get(cache_key)
        if base is None:
            try:
                raw_pcm = _decode_audio_mono_f32(sfx_path, sr=sr)
                peak = float(np.max(np.abs(raw_pcm))) if len(raw_pcm) else 0.0
                if peak > 1e-6:
                    raw_pcm = (raw_pcm / peak).astype(np.float32)
                fade = min(int(0.008 * sr), len(raw_pcm) // 4)
                if fade > 1:
                    raw_pcm[:fade] *= np.linspace(0.0, 1.0, fade, dtype=np.float32)
                    raw_pcm[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)
                base = raw_pcm
                _SFX_PCM_CACHE[cache_key] = base
            except Exception as exc:
                print(f"[SFX Warn] Failed decoding {sfx_path.name} ({exc}); falling back to synthetic cue.")
                base = None
        if base is not None and len(base) > 0:
            db = -16.0 if gain_db is None else float(gain_db)
            lin = float(10.0 ** (max(-42.0, min(0.0, db)) / 20.0))
            return (base * lin).astype(np.float32)

    if kind == "warm_pop":
        dur = 0.055
        t = np.linspace(0, dur, int(sr * dur), endpoint=False)
        freq = np.linspace(310, 140, len(t))
        env = np.exp(-t * 62.0) * np.sin(np.pi * np.minimum(1.0, t / 0.006) * 0.5)
        return (np.sin(2 * np.pi * np.cumsum(freq) / sr) * env * 0.080).astype(np.float32)
    dur = 0.13
    t = np.linspace(0, dur, int(sr * dur), endpoint=False)
    noise = np.random.default_rng(42).normal(0, 1, len(t))
    sos = signal.butter(3, [220, 1100], btype="bandpass", fs=sr, output="sos")
    return (signal.sosfilt(sos, noise) * (np.sin(np.pi * (t / dur)) ** 1.7) * 0.050).astype(np.float32)


def _render_normalized_bgm_slice(
    raw_file: str,
    *,
    start_sec: float,
    n_len: int,
    gain_db: float,
    sr: int,
    proj_dir: Path | None,
) -> np.ndarray | None:
    bgm_file = resolve_bgm_file(raw_file, proj_dir=proj_dir)
    if bgm_file is None:
        print(f"[BGM Warn] BGM file not found ({raw_file!r}); continuing without music bed.")
        return None
    try:
        bgm, track_rms = _load_or_slice_bgm_mono(bgm_file, sr=sr, start_sec=float(start_sec), n_len=n_len)
    except Exception as exc:
        print(f"[BGM Warn] Failed decoding BGM {bgm_file.name} ({exc}); continuing without music bed.")
        return None
    if len(bgm) == 0:
        return None
    target_rms = float(10.0 ** (max(-48.0, min(-12.0, float(gain_db))) / 20.0))
    gain_scale = min(12.0, target_rms / max(1e-3, float(track_rms)))
    return np.clip(bgm * gain_scale, -0.35, 0.35).astype(np.float32)


def _cosine_ramp(n: int, fade_in: bool) -> np.ndarray:
    t = np.linspace(0.0, 1.0, max(1, n), dtype=np.float32)
    curve = (0.5 * (1.0 - np.cos(np.pi * t))).astype(np.float32)
    return curve if fade_in else (1.0 - curve)


def render_ducked_bgm_track(
    voice_mono: np.ndarray,
    bgm_cfg: dict | str | None,
    chapter_start_sec: float,
    scenes_payload: list[dict],
    sr: int = 48000,
    proj_dir: Path | None = None,
    is_first_chapter: bool = False,
    is_last_chapter: bool = False,
    chapter_number: int | None = None,
    total_chapters: int | None = None,
) -> np.ndarray | None:
    """Decode continuous looped BGM slice (single or chapter-relay segments[]) with voice ducking & twist drops."""
    if not bgm_cfg:
        return None
    cfg = {"file": bgm_cfg} if isinstance(bgm_cfg, str) else (dict(bgm_cfg) if isinstance(bgm_cfg, dict) else None)
    if not cfg or cfg.get("enabled") is False:
        return None
    banned_reason = find_banned_bgm_reason(cfg)
    if banned_reason:
        raise ValueError(f"[Banned BGM] {banned_reason}")
    if has_raw_bgm_segments(cfg) and cfg.get("_mode") not in ("segments", "intra_chapter_split"):
        plan = resolve_chapter_bgm_plan(
            cfg,
            chapter_number=chapter_number or 1,
            total_chapters=total_chapters or 1,
            clamp_gain_fn=clamp_bgm_gain_db,
            clamp_duck_fn=clamp_bgm_duck_db,
            default_gain_db=DEFAULT_BGM_GAIN_DB,
            default_duck_db=DEFAULT_BGM_DUCK_DB,
        )
        if not plan:
            return None
        cfg = plan

    n_len = len(voice_mono)
    if n_len <= 0:
        return None

    if cfg.get("_mode") == "intra_chapter_split" and isinstance(cfg.get("segments"), list):
        segs = cfg["segments"]
        k = len(segs)
        if k <= 0:
            return None
        bgm = np.zeros(n_len, dtype=np.float32)
        cf_sec = clamp_bgm_crossfade_sec(cfg.get("crossfade_sec"))
        part_len = max(1, n_len // k)
        cf_half = min(part_len // 3, int(round((cf_sec * 0.5) * sr)))
        any_loaded = False
        for idx, seg in enumerate(segs):
            base_s0 = idx * part_len
            base_s1 = n_len if idx == k - 1 else (idx + 1) * part_len
            s0 = max(0, base_s0 - (cf_half if idx > 0 else 0))
            s1 = min(n_len, base_s1 + (cf_half if idx < k - 1 else 0))
            if s1 <= s0:
                continue
            piece = _render_normalized_bgm_slice(
                str(seg["file"]), start_sec=0.0, n_len=s1 - s0,
                gain_db=float(seg.get("gain_db", cfg.get("gain_db", -28.0))), sr=sr, proj_dir=proj_dir,
            )
            if piece is None:
                continue
            any_loaded = True
            ov = min(len(piece) // 2, cf_half * 2)
            if idx > 0 and ov > 1:
                piece[:ov] *= _cosine_ramp(ov, fade_in=True)
            if idx < k - 1 and ov > 1:
                piece[-ov:] *= _cosine_ramp(ov, fade_in=False)
            bgm[s0:s1] += piece
        if not any_loaded:
            return None
        bgm = np.clip(bgm, -0.35, 0.35).astype(np.float32)
    else:
        raw_file = str(cfg.get("file") or cfg.get("name") or "").strip()
        if not raw_file or raw_file.lower() in ("none", "off", "false", "mute", "silent"):
            return None
        bgm = _render_normalized_bgm_slice(
            raw_file, start_sec=float(chapter_start_sec), n_len=n_len,
            gain_db=float(cfg.get("gain_db", -28.0)), sr=sr, proj_dir=proj_dir,
        )
        if bgm is None:
            return None

    duck_db = float(cfg.get("duck_db", -7.0))
    if duck_db < -0.1:
        hop = max(1, int(0.020 * sr))
        n_blocks = int(np.ceil(n_len / float(hop)))
        padded_v = np.pad(voice_mono, (0, n_blocks * hop - n_len))
        block_rms = np.sqrt(np.mean(padded_v.reshape(n_blocks, hop) ** 2, axis=1))
        active = np.clip((block_rms - 0.014) / 0.030, 0.0, 1.0)
        atk = 1.0 - np.exp(-0.020 / 0.060)
        rel = 1.0 - np.exp(-0.020 / 0.320)
        env = np.zeros(n_blocks, dtype=np.float32)
        cur_e = 0.0
        for i in range(n_blocks):
            a = float(active[i])
            cur_e = cur_e + (atk if a > cur_e else rel) * (a - cur_e)
            env[i] = cur_e
        duck_lin = float(10.0 ** (max(-24.0, min(0.0, duck_db)) / 20.0))
        gain_blocks = 1.0 - env * (1.0 - duck_lin)
        gain_samples = np.interp(
            np.arange(n_len, dtype=np.float32),
            np.arange(n_blocks, dtype=np.float32) * hop,
            gain_blocks,
        ).astype(np.float32)
        bgm *= gain_samples

    mute_scenes = {str(x) for x in (cfg.get("mute_scenes") or []) if x}
    if mute_scenes and scenes_payload:
        lead_s = max(0.0, min(3.0, float(cfg.get("mute_lead_sec", 0.85))))
        ramp_s = max(0.08, min(1.0, float(cfg.get("mute_ramp_sec", 0.35))))
        raw_max_s = cfg.get("mute_max_sec")
        # Default safety cap (3.5s) prevents muting an entire 20-35s narrative scene into dead air;
        # pass mute_max_sec=0 explicitly only when full-scene silence is genuinely intended.
        max_mute_s = 3.5 if raw_max_s is None else float(raw_max_s)
        ramp_n = max(1, int(ramp_s * sr))
        mask = np.ones(n_len, dtype=np.float32)
        for sc_p in scenes_payload:
            if str(sc_p.get("id") or "") not in mute_scenes:
                continue
            sc_start = max(0.0, float(sc_p.get("start", 0.0)))
            sc_end = max(sc_start, float(sc_p.get("end", 0.0)))
            was_capped = False
            eff_end = sc_end
            if max_mute_s > 0.0 and (sc_end - sc_start) > max_mute_s:
                eff_end = sc_start + max_mute_s
                was_capped = True
            s0 = max(0, int(max(0.0, sc_start - lead_s) * sr))
            s1 = min(n_len, int(eff_end * sr))
            if s1 <= s0:
                continue
            r_in0 = max(0, s0 - ramp_n)
            if s0 > r_in0:
                mask[r_in0:s0] = np.minimum(mask[r_in0:s0], np.linspace(1.0, 0.0, s0 - r_in0, dtype=np.float32))
            mask[s0:s1] = 0.0
            out_ramp_n = max(ramp_n, int(0.65 * sr)) if was_capped else ramp_n
            r_out1 = min(n_len, s1 + out_ramp_n)
            if r_out1 > s1:
                mask[s1:r_out1] = np.minimum(mask[s1:r_out1], np.linspace(0.0, 1.0, r_out1 - s1, dtype=np.float32))
        bgm *= mask

    half_cf = max(0.04, clamp_bgm_crossfade_sec(cfg.get("crossfade_sec")) * 0.5)
    is_seg_start = bool(cfg.get("_is_segment_start", is_first_chapter))
    is_seg_end = bool(cfg.get("_is_segment_end", is_last_chapter))
    has_prev_seg = bool(cfg.get("_has_prev_segment", False))
    has_next_seg = bool(cfg.get("_has_next_segment", False))

    if is_first_chapter:
        fade_in_s = float(cfg.get("fade_in_sec", 0.8))
    elif is_seg_start:
        fade_in_s = half_cf if has_prev_seg else float(cfg.get("fade_in_sec", 0.8))
    else:
        fade_in_s = 0.04

    if is_last_chapter:
        fade_out_s = float(cfg.get("fade_out_sec", 1.2))
    elif is_seg_end:
        fade_out_s = half_cf if has_next_seg else float(cfg.get("fade_out_sec", 1.2))
    else:
        fade_out_s = 0.04

    fi_n = min(n_len // 4, max(1, int(fade_in_s * sr)))
    fo_n = min(n_len // 4, max(1, int(fade_out_s * sr)))
    bgm[:fi_n] *= _cosine_ramp(fi_n, fade_in=True) if fade_in_s >= 0.1 else np.linspace(0.0, 1.0, fi_n, dtype=np.float32)
    bgm[-fo_n:] *= _cosine_ramp(fo_n, fade_in=False) if fade_out_s >= 0.1 else np.linspace(1.0, 0.0, fo_n, dtype=np.float32)
    return bgm


def mix_chapter_audio_fx(
    norm_v: np.ndarray,
    sfx_list: list[tuple[float, str, float | None, str]],
    bgm_cfg: dict | str | None,
    enable_ambient_bed: bool,
    chapter_start_sec: float,
    scenes_payload: list[dict],
    sr: int,
    proj_dir: Path | None,
    is_first_chapter: bool,
    is_last_chapter: bool,
    chapter_number: int | None = None,
    total_chapters: int | None = None,
) -> np.ndarray:
    """Layer ducked BGM (or optional legacy ambient bed) and aligned SFX cues onto mastered narration."""
    n_len = len(norm_v)
    mix = norm_v.copy()
    bgm_track = render_ducked_bgm_track(
        voice_mono=norm_v,
        bgm_cfg=bgm_cfg,
        chapter_start_sec=chapter_start_sec,
        scenes_payload=scenes_payload,
        sr=sr,
        proj_dir=proj_dir,
        is_first_chapter=is_first_chapter,
        is_last_chapter=is_last_chapter,
        chapter_number=chapter_number,
        total_chapters=total_chapters,
    )
    if bgm_track is not None:
        mix = mix + bgm_track
    elif enable_ambient_bed:
        t_ax = np.arange(n_len, dtype=np.float32) / sr
        bed = 0.002 * np.sin(2 * np.pi * 110.0 * t_ax)
        fn = min(int(0.45 * sr), n_len // 4)
        bed[:fn] *= np.linspace(0, 1, fn)
        bed[-fn:] *= np.linspace(1, 0, fn)
        mix = mix + bed
    for st, sk, sg, salign in sfx_list:
        sfx = make_warm_sfx(sk, sr=sr, proj_dir=proj_dir, gain_db=sg)
        if len(sfx) == 0:
            continue
        if salign == "end":
            i1_target = int(st * sr)
            i0_raw = i1_target - len(sfx)
            src_off = max(0, -i0_raw)
            i0 = max(0, i0_raw)
            i1 = min(n_len, i0 + (len(sfx) - src_off))
            if i1 > i0:
                mix[i0:i1] += sfx[src_off : src_off + (i1 - i0)]
        else:
            i0 = max(0, int(st * sr))
            i1 = min(n_len, i0 + len(sfx))
            if i1 > i0:
                mix[i0:i1] += sfx[: i1 - i0]
    return np.clip(mix, -0.92, 0.92).astype(np.float32)


def build_chapter_fx_hash_payload(
    *,
    proj: dict,
    ch: dict,
    scenes_in: list[dict],
    scenes_payload: list[dict],
    reg: dict,
    default_voice: str,
    fps: int,
    speed_default: float,
    enable_ambient_bed: bool,
    enable_group_tts: bool,
    bgm_fp: str | None,
    ch_start_sec_est: float,
    default_sfx_gain_db: float | None,
    proj_dir: Path | None,
    resolve_clause_pause_fn,
) -> dict:
    """Build deterministic cache-key payload covering voice weights, pause_scale, BGM offset, and SFX cues."""
    def _sfx_ref(raw_sfx) -> str | None:
        if not isinstance(raw_sfx, (str, dict)):
            return None
        name = raw_sfx.get("name", "") if isinstance(raw_sfx, dict) else raw_sfx
        p = resolve_sfx_file(str(name or ""), proj_dir)
        if p is None:
            return str(name or "")
        try:
            st = p.stat()
            return f"{p}|{st.st_size}|{st.st_mtime_ns}"
        except OSError:
            return str(p)

    return {
        "v": "v12_pause_mood_bgm_sfx",
        "fps": fps,
        "speed_default": speed_default,
        "pause_scale": resolve_pause_scale(proj, ch),
        "ambient_bed": enable_ambient_bed,
        "bgm": bgm_fp,
        "bgm_offset_sec": ch_start_sec_est if bgm_fp else 0.0,
        "sfx_gain_db": default_sfx_gain_db,
        "group_tts": enable_group_tts,
        "chapter_tail_pause_ms": ch.get("chapter_tail_pause_ms"),
        "scenes": [
            {
                "id": s_out["id"],
                "primitive": s_in.get("primitive"),
                "avatar_mood": s_in.get("avatarMood"),
                "sfx": s_in.get("sfx"),
                "sfx_resolved": _sfx_ref(s_in.get("sfx")),
                "preset": s_in.get("preset") or proj.get("default_preset") or "chat",
                "speed": float(s_in.get("speed") or speed_default),
                "pause_scale": resolve_pause_scale(proj, ch, s_in),
                "pause_after_ms": s_in.get("pause_after_ms"),
                "clauses": [
                    (
                        c.get("voice", default_voice),
                        reg.get("voices", {}).get(c.get("voice", default_voice), {}).get("gpt_weights", ""),
                        reg.get("voices", {}).get(c.get("voice", default_voice), {}).get("sovits_weights", ""),
                        tuple(reg.get("voices", {}).get(c.get("voice", default_voice), {}).get("aux_ref_audio_paths", [])),
                        c.get("preset", "chat"),
                        c["ttsText"],
                        c["start"],
                        c["end"],
                        resolve_clause_pause_fn(cl_raw),
                        c.get("avatarMood"),
                        cl_raw.get("sfx") if isinstance(cl_raw, dict) else None,
                        _sfx_ref(cl_raw.get("sfx")) if isinstance(cl_raw, dict) else None,
                    )
                    for c, cl_raw in zip(s_out["clauses"], s_in.get("clauses", []))
                ],
            }
            for s_out, s_in in zip(scenes_payload, scenes_in)
        ],
    }


def master_or_load_voice_stem(
    *,
    dry_arr: np.ndarray,
    ch_hash_payload: dict,
    ch_idx: int,
    cache_dir: Path,
    sr: int,
    fps: int,
    podcast_master_af: str,
    pad_fn,
) -> np.ndarray:
    """Master dry chapter narration via PODCAST_MASTER_AF once and cache it independently of BGM/SFX changes."""
    import json
    import soundfile as sf

    voice_only_scenes = [
        {
            **{k: v for k, v in sc.items() if k not in ("sfx", "sfx_resolved", "clauses")},
            "clauses": [cl[:10] for cl in (sc.get("clauses") or [])],
        }
        for sc in (ch_hash_payload.get("scenes") or [])
    ]
    voice_only_payload = {
        k: v
        for k, v in ch_hash_payload.items()
        if k not in ("bgm", "bgm_offset_sec", "ambient_bed", "sfx_gain_db", "scenes")
    }
    voice_only_payload["scenes"] = voice_only_scenes
    voice_hash = sha256_str(json.dumps(voice_only_payload, ensure_ascii=False, sort_keys=True))
    voice_master_p = cache_dir / f"voice_master_{ch_idx + 1:02d}_{voice_hash}.wav"
    if voice_master_p.is_file() and voice_master_p.stat().st_size > 0:
        try:
            cached_norm, _ = sf.read(str(voice_master_p), dtype="float32")
            return pad_fn(cached_norm, sr=sr, fps=fps)
        except Exception:
            voice_master_p.unlink(missing_ok=True)

    tmp_dry = make_unique_tmp_path(voice_master_p, ".dry.wav")
    tmp_norm = make_unique_tmp_path(voice_master_p, ".norm.wav")
    try:
        sf.write(str(tmp_dry), dry_arr, sr, subtype="PCM_16")
        subprocess.run(
            [FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(tmp_dry), "-af", podcast_master_af, "-ar", str(sr), "-ac", "1", "-c:a", "pcm_s16le", str(tmp_norm)],
            check=True,
        )
        norm_v, _ = sf.read(str(tmp_norm), dtype="float32")
    finally:
        tmp_dry.unlink(missing_ok=True)
        tmp_norm.unlink(missing_ok=True)

    norm_v = pad_fn(norm_v, sr=sr, fps=fps)
    tmp_vm = make_unique_tmp_path(voice_master_p, ".wav")
    try:
        sf.write(str(tmp_vm), norm_v, sr, subtype="PCM_16")
        tmp_vm.replace(voice_master_p)
    except OSError:
        pass
    finally:
        tmp_vm.unlink(missing_ok=True)
    return norm_v


def build_preview_master_audio(
    master_audio_inputs: list[tuple[Path, float, str]],
    preview_pub_dir: Path,
    preview_rel: str,
    fps: int,
    ffmpeg_bin: str = FFMPEG,
    prefer_m4a: bool = True,
) -> tuple[str, str]:
    """
    Build a single continuous master preview audio track (`master_preview_<sig>.m4a` at 192k AAC,
    ~4x smaller than 48kHz PCM WAV in disk cache & Chromium audio buffer) with graceful WAV fallback.
    Returns `(filename_to_keep, relative_public_path)` or `("", "")` on failure.
    """
    if not master_audio_inputs:
        return "", ""
    import soundfile as sf

    sig_parts = [f"{name}:{round(dur, 6)}" for _, dur, name in master_audio_inputs]
    use_m4a = bool(prefer_m4a and ffmpeg_bin)
    fmt_tag = "m4a_192k" if use_m4a else "wav_pcm16"
    master_sig = sha256_str(f"master_preview_v2|{fmt_tag}|fps={fps}|{'|'.join(sig_parts)}")[:10]
    m4a_name = f"master_preview_{master_sig}.m4a"
    wav_name = f"master_preview_{master_sig}.wav"
    dst_m4a = preview_pub_dir / m4a_name
    dst_wav = preview_pub_dir / wav_name

    if use_m4a and dst_m4a.is_file() and dst_m4a.stat().st_size > 0:
        return m4a_name, f"{preview_rel}/{m4a_name}"
    if (not use_m4a) and dst_wav.is_file() and dst_wav.stat().st_size > 0:
        return wav_name, f"{preview_rel}/{wav_name}"

    sr_target = 48000
    chunks: list[np.ndarray] = []
    for wav_p, ch_dur, _ in master_audio_inputs:
        arr, sr = sf.read(str(wav_p), dtype="float32")
        if arr.ndim > 1:
            arr = arr.mean(axis=1)
        sr_target = int(sr) if sr else sr_target
        safe_fps = max(1, int(fps))
        expected_frames = max(30, int(round((ch_dur or 5.0) * safe_fps)))
        expected_samples = (
            expected_frames * max(1, sr_target // safe_fps)
            if sr_target % safe_fps == 0
            else max(1, int(round(expected_frames * float(sr_target) / float(safe_fps))))
        )
        if len(arr) < expected_samples:
            arr = np.concatenate([arr, np.zeros(expected_samples - len(arr), dtype=np.float32)])
        elif len(arr) > expected_samples:
            arr = arr[:expected_samples]
        chunks.append(arr)
    master_pcm = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)

    from .fs_sync import make_unique_tmp_path

    tmp_wav = make_unique_tmp_path(preview_pub_dir / wav_name, ".wav")
    tmp_m4a = make_unique_tmp_path(preview_pub_dir / m4a_name, ".m4a")
    try:
        sf.write(str(tmp_wav), master_pcm, sr_target, subtype="PCM_16")
        if prefer_m4a and ffmpeg_bin:
            res = subprocess.run(
                [
                    str(ffmpeg_bin), "-y", "-hide_banner", "-loglevel", "error",
                    "-i", str(tmp_wav),
                    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
                    str(tmp_m4a),
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
            if res.returncode == 0 and tmp_m4a.is_file() and tmp_m4a.stat().st_size > 0:
                tmp_m4a.replace(dst_m4a)
                return m4a_name, f"{preview_rel}/{m4a_name}"
        tmp_wav.replace(dst_wav)
        return wav_name, f"{preview_rel}/{wav_name}"
    finally:
        tmp_wav.unlink(missing_ok=True)
        tmp_m4a.unlink(missing_ok=True)

