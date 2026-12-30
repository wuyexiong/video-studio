"""Scene-level incremental render partitioning, dependency-exact hashing, and lossless stitching."""

from __future__ import annotations

import json
import math
import os
import re
import shutil
from pathlib import Path
from typing import Any

from .config import sha256_str
from .encode_profile import (
    DEFAULT_CODEC,
    DEFAULT_COLOR_SPACE,
    DEFAULT_JPEG_QUALITY,
    build_encode_cache_signature,
)
from .render_planner import compute_chapter_frame_count


def _hardlink_or_copy(src: Path, dst: Path, overwrite: bool = False) -> None:
    """Create a zero-copy hardlink when on the same filesystem, falling back to shutil.copy2."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() or dst.is_symlink():
        if not overwrite:
            return
        dst.unlink(missing_ok=True)
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def assemble_job_bundle_dir(cached_bundle_dir: Path, job_bundle_dir: Path) -> Path:
    """
    Assemble a per-job Remotion bundle directory using hardlinks (no symlinks — 100% compatible with
    Remotion's `serve-handler` static server!) while preserving any already-staged `job_bundle_dir/public/`.
    """
    job_bundle_dir.mkdir(parents=True, exist_ok=True)
    for item in cached_bundle_dir.rglob("*"):
        rel = item.relative_to(cached_bundle_dir)
        if not rel.parts or rel.parts[0] == "public" or item.name == ".bundle_ready":
            continue
        dst = job_bundle_dir / rel
        if item.is_dir():
            dst.mkdir(parents=True, exist_ok=True)
        elif item.is_file():
            _hardlink_or_copy(item, dst, overwrite=True)
    pub_dir = job_bundle_dir / "public"
    pub_dir.mkdir(parents=True, exist_ok=True)
    return pub_dir


def quantize_chapter_flex_weights(durations_sec: list[float], buckets: int = 24) -> list[int]:
    """
    Quantize multi-chapter durations into coarse integer flex weights (default 24 buckets ~ 4% steps)
    so minor spoken timing edits in Chapter 1 do NOT cascade-invalidate MP4 caches for Chapters 2..N.
    """
    if len(durations_sec) <= 1:
        return [1] * len(durations_sec)
    clamped = [max(0.1, float(d)) for d in durations_sec]
    total = max(0.1, sum(clamped))
    return [max(1, int(round((d / total) * buckets))) for d in clamped]


def build_chapter_render_cache_key(
    payload: dict,
    stable_job_rel: str,
    job_rel: str,
    audio_filename: str,
    runtime_src_hash: str,
    render_scale: int = 1,
    hardware_encoding: bool = False,
    crf: int = 19,
    x264_preset: str | None = None,
    muted: bool = False,
    codec: str = DEFAULT_CODEC,
    jpeg_quality: int = DEFAULT_JPEG_QUALITY,
    color_space: str = DEFAULT_COLOR_SPACE,
) -> str:
    """
    Compute a chapter-isolated MP4 render cache key:
    - Strips cross-chapter `chapterStartOffsetSec`, `globalTotalDurationSec`, and raw `chapterDurationsSec`
      so editing Chapter K never invalidates unaffected Chapters != K unless coarse flex proportions shift.
    """
    canonical_payload = dict(payload)
    canonical_payload["chapterStartOffsetSec"] = 0.0
    canonical_payload["globalTotalDurationSec"] = canonical_payload.get("chapterDurationSec", 0.0)
    canonical_payload.pop("chapterDurationsSec", None)
    props_json = json.dumps({"payload": canonical_payload}, ensure_ascii=False, sort_keys=True)
    stable_props = props_json.replace(f"{job_rel}/", f"{stable_job_rel}/")
    enc_sig = build_encode_cache_signature(
        render_scale=render_scale,
        hardware_encoding=hardware_encoding,
        crf=crf,
        x264_preset=x264_preset,
        muted=muted,
        codec=codec,
        jpeg_quality=jpeg_quality,
        color_space=color_space,
    )
    return sha256_str(stable_props + "|" + audio_filename + "|" + runtime_src_hash + enc_sig)


def _js_round(value: float) -> int:
    """Match JavaScript `Math.round(x)` (half towards +infinity) for Remotion frame parity."""
    return int(math.floor(float(value) + 0.5))


def _safe_scene_tag(scene_ids: list[str], seg_idx: int) -> str:
    joined = "_".join(str(s) for s in scene_ids[:2] if s) or f"seg{seg_idx:02d}"
    clean = re.sub(r"[^A-Za-z0-9_-]+", "_", joined).strip("_")[:36] or f"seg{seg_idx:02d}"
    return f"{seg_idx:02d}_{clean}"


def _is_avatar_visible_on_scene(avatar: dict[str, Any] | None, scene: dict[str, Any] | None) -> bool:
    """Mirror `isAvatarVisibleOnScene` in `AvatarOverlay.tsx` so scene re-entry springs stay cache-exact."""
    if not isinstance(avatar, dict) or avatar.get("enabled") is False:
        return False
    sprites = avatar.get("sprites")
    if not isinstance(sprites, dict) or not sprites.get("idle"):
        return False
    if not isinstance(scene, dict):
        return True
    if scene.get("avatar") is False:
        return False
    if scene.get("avatar") is True:
        return True
    if avatar.get("hideOnChapterCards") and scene.get("primitive") == "chapter_card":
        return False
    return True


def partition_chapter_into_scene_segments(
    scenes: list[dict[str, Any]],
    total_frames: int,
    fps: int,
) -> list[dict[str, Any]]:
    """
    Partition a chapter's `[0, total_frames - 1]` timeline into contiguous, non-overlapping,
    frame-exact scene segments matching `StudioVideo.tsx`'s `Math.round((sc.start || 0) * fps)`.

    Guarantees:
    - Segment 0 always starts at frame 0.
    - Segment k+1 starts at `segment[k].end_frame + 1` (zero gaps, zero overlaps).
    - Last segment always ends at `total_frames - 1`.
    - Degenerate scenes rounding to the same start frame merge into one segment.
    """
    n_frames = max(1, int(total_frames))
    safe_fps = max(1, int(fps or 30))
    if not scenes:
        return [
            {
                "seg_idx": 0,
                "scene_ids": ["chapter"],
                "scenes": [],
                "start_frame": 0,
                "end_frame": n_frames - 1,
                "frame_count": n_frames,
            }
        ]

    ordered = sorted(
        (sc for sc in scenes if isinstance(sc, dict)),
        key=lambda s: (float(s.get("start") or 0.0), float(s.get("end") or 0.0)),
    )
    if not ordered:
        return [
            {
                "seg_idx": 0,
                "scene_ids": ["chapter"],
                "scenes": [],
                "start_frame": 0,
                "end_frame": n_frames - 1,
                "frame_count": n_frames,
            }
        ]

    # Group scenes by clamped start frame so every segment has >= 1 frame
    grouped: list[tuple[int, list[dict[str, Any]]]] = []
    for idx, sc in enumerate(ordered):
        raw_start_f = 0 if idx == 0 else _js_round(float(sc.get("start") or 0.0) * safe_fps)
        clamped_f = max(0, min(n_frames - 1, raw_start_f))
        if grouped and clamped_f <= grouped[-1][0]:
            grouped[-1][1].append(sc)
        else:
            grouped.append((clamped_f, [sc]))

    segments: list[dict[str, Any]] = []
    for seg_idx, (f_start, sc_list) in enumerate(grouped):
        f_end = (grouped[seg_idx + 1][0] - 1) if (seg_idx + 1 < len(grouped)) else (n_frames - 1)
        f_end = max(f_start, min(n_frames - 1, f_end))
        segments.append(
            {
                "seg_idx": seg_idx,
                "scene_ids": [str(s.get("id") or f"sc{seg_idx}") for s in sc_list],
                "scenes": sc_list,
                "start_frame": f_start,
                "end_frame": f_end,
                "frame_count": f_end - f_start + 1,
            }
        )
    return segments


def _is_scene_full_bleed(sc: dict[str, Any]) -> bool:
    """Mirror `isSceneFullBleed` in `runtime/src/core/types.ts` for 0.02s Chapter-HUD lookahead invalidation."""
    prim = str(sc.get("primitive") or "")
    raw_d = sc.get("data")
    d = raw_d if isinstance(raw_d, dict) else {}
    wants_framed = d.get("mode") in ("framed", "window") or d.get("fullBleed") is False
    if prim == "live_web_showcase":
        return not wants_framed
    if prim == "spotlight_window_tour":
        if d.get("mode") == "dual_phone_compare":
            return False
        has_real_media = bool(d.get("videoFile") or d.get("imageFile"))
        tree_items = d.get("treeItems")
        has_tree = isinstance(tree_items, list) and len(tree_items) > 0
        return bool(d.get("mode") == "full_bleed_evidence" or d.get("fullBleed") is True or (has_real_media and not has_tree and not wants_framed))
    return False


def build_scene_render_cache_key(
    payload: dict[str, Any],
    segment: dict[str, Any],
    total_frames: int,
    stable_job_rel: str,
    job_rel: str,
    runtime_src_hash: str,
    render_scale: int = 1,
    hardware_encoding: bool = False,
    crf: int = 19,
    x264_preset: str | None = None,
    muted: bool = True,
    codec: str = DEFAULT_CODEC,
    jpeg_quality: int = DEFAULT_JPEG_QUALITY,
    color_space: str = DEFAULT_COLOR_SPACE,
) -> str:
    """
    Compute a pixel-exact render cache key for a single scene segment `[start_frame, end_frame]`.
    Captures every visual dependency read by `StudioVideo.tsx` & `AvatarOverlay.tsx`:
    - Chapter chrome & progress bar (`chapterDurationSec`, `chapterFlexWeights`, HUD sizes/flags)
    - Segment frame bounds (`start_frame`, `end_frame`, `total_frames`)
    - Overlapping scenes + `prevScene` avatar visibility (controls 18-frame avatar re-entry spring)
    - Overlapping captions (±0.50s margin + next caption start for 0.38s breath-bridge `holdEnd`)
    - Waveform slice including 0.65s hysteresis lookback before `start_frame` for avatar mouth state
    - Runtime source hash & encoding parameters
    """
    fps = max(1, int(payload.get("fps") or 30))
    f_start = int(segment["start_frame"])
    f_end = int(segment["end_frame"])
    t_start = f_start / float(fps)
    t_end = (f_end + 1) / float(fps)

    all_scenes = payload.get("scenes") if isinstance(payload.get("scenes"), list) else []
    overlapping_scenes: list[dict[str, Any]] = []
    for sc in all_scenes:
        if not isinstance(sc, dict):
            continue
        sc_start_f = _js_round(float(sc.get("start") or 0.0) * fps)
        sc_end_f = max(sc_start_f + 1, _js_round(float(sc.get("end") or 0.0) * fps))
        if sc_end_f > f_start and sc_start_f <= f_end:
            overlapping_scenes.append(sc)
    if not overlapping_scenes:
        overlapping_scenes = list(segment.get("scenes") or [])

    # Mirror AvatarOverlay prevScene visibility & StudioVideo's 0.02s activeScene boundary lookahead
    avatar_cfg = payload.get("avatar") if isinstance(payload.get("avatar"), dict) else None
    first_sc = overlapping_scenes[0] if overlapping_scenes else None
    last_sc = overlapping_scenes[-1] if overlapping_scenes else None
    prev_avatar_visible: bool | None = None
    next_scene_avatar_meta: dict[str, Any] | None = None
    next_scene_full_bleed = False
    if avatar_cfg and isinstance(first_sc, dict):
        first_start = float(first_sc.get("start") or 0.0)
        for cand in all_scenes:
            if cand is first_sc or not isinstance(cand, dict):
                continue
            if abs(float(cand.get("end") or 0.0) - first_start) < 0.08:
                prev_avatar_visible = _is_avatar_visible_on_scene(avatar_cfg, cand)
                break
    if isinstance(last_sc, dict):
        for cand in all_scenes:
            if cand is last_sc or not isinstance(cand, dict):
                continue
            cand_start = float(cand.get("start") or 0.0)
            if cand_start >= t_start and (cand_start - t_end) <= 0.05 and cand not in overlapping_scenes:
                next_scene_full_bleed = _is_scene_full_bleed(cand)
                if avatar_cfg:
                    next_scene_avatar_meta = {
                        "start": cand.get("start"),
                        "primitive": cand.get("primitive"),
                        "avatar": cand.get("avatar"),
                        "avatarMood": cand.get("avatarMood"),
                        "avatarMoodDurationSec": cand.get("avatarMoodDurationSec"),
                    }
                break

    # Captions overlapping [t_start - 0.50, t_end + 0.50] plus following caption start (0.38s bridge)
    all_captions = payload.get("captions") if isinstance(payload.get("captions"), list) else []
    relevant_captions: list[dict[str, Any]] = []
    next_cap_start: float | None = None
    for idx, cap in enumerate(all_captions):
        if not isinstance(cap, dict):
            continue
        c_s = float(cap.get("start") or 0.0)
        c_e = float(cap.get("end") or c_s)
        if c_e >= t_start - 0.50 and c_s <= t_end + 0.50:
            relevant_captions.append(cap)
            if idx + 1 < len(all_captions) and isinstance(all_captions[idx + 1], dict):
                next_cap_start = float(all_captions[idx + 1].get("start") or 0.0)

    # Waveform slice including AvatarOverlay's deterministic RMS lookback window
    all_wf = payload.get("waveform") if isinstance(payload.get("waveform"), list) else []
    lookback = max(18, _js_round(fps * 0.65))
    wf_lo = max(0, f_start - lookback)
    wf_hi = min(len(all_wf), f_end + 1)
    wf_slice = all_wf[wf_lo:wf_hi] if all_wf else []

    seg_weights = (
        payload.get("chapterFlexWeights")
        if isinstance(payload.get("chapterFlexWeights"), list) and len(payload["chapterFlexWeights"]) > 1
        else payload.get("chapterDurationsSec")
    )

    canonical_scene_doc = {
        "v": "scene_v1",
        "fps": fps,
        "chapterIndex": payload.get("chapterIndex"),
        "totalChapters": payload.get("totalChapters"),
        "chapterTitle": payload.get("chapterTitle"),
        "chapterDurationSec": payload.get("chapterDurationSec"),
        "segWeights": seg_weights,
        "showWaveform": payload.get("showWaveform"),
        "waveformStyle": payload.get("waveformStyle"),
        "showSubtitles": payload.get("showSubtitles"),
        "subtitleFontSize": payload.get("subtitleFontSize"),
        "chapterHudFontSize": payload.get("chapterHudFontSize"),
        "avatar": avatar_cfg,
        "prevAvatarVisible": prev_avatar_visible,
        "nextSceneAvatarMeta": next_scene_avatar_meta,
        "frameRange": [f_start, f_end, int(total_frames)],
        "scenes": overlapping_scenes,
        "captions": relevant_captions,
        "nextCapStart": next_cap_start,
        "waveform": wf_slice,
    }
    if next_scene_full_bleed:
        canonical_scene_doc["nextSceneFullBleed"] = True
    raw_json = json.dumps(canonical_scene_doc, ensure_ascii=False, sort_keys=True)
    stable_json = raw_json.replace(f"{job_rel}/", f"{stable_job_rel}/")

    enc_sig = build_encode_cache_signature(
        render_scale=render_scale,
        hardware_encoding=hardware_encoding,
        crf=crf,
        x264_preset=x264_preset,
        muted=muted,
        codec=codec,
        jpeg_quality=jpeg_quality,
        color_space=color_space,
    )
    return sha256_str(stable_json + "|" + runtime_src_hash + enc_sig)


def prepare_chapter_scene_plan(
    job: dict[str, Any],
    payload: dict[str, Any],
    per_scene_mtimes: dict[str, float],
    avatar_mtime: float,
    stable_job_rel: str,
    job_rel: str,
    runtime_src_hash: str,
    cache_dir: Path,
    slug: str,
    fps: int,
    render_scale: int,
    hardware_encoding: bool,
    crf: int,
    x264_preset: str | None,
    muted: bool,
    force_render: bool,
    codec: str = DEFAULT_CODEC,
    jpeg_quality: int = DEFAULT_JPEG_QUALITY,
    color_space: str = DEFAULT_COLOR_SPACE,
) -> list[dict[str, Any]]:
    """
    Build per-scene cache entries for a dirty chapter job.
    Returns an empty list when the chapter has <= 1 scene segment (so it renders directly as one chapter).
    """
    total_frames = compute_chapter_frame_count(float(payload.get("chapterDurationSec") or 0.0), fps)
    segments = partition_chapter_into_scene_segments(payload.get("scenes") or [], total_frames, fps)
    if len(segments) <= 1:
        return []

    c_num = int(job["c_num"])
    spec_tag = str(job["spec_tag"])
    entries: list[dict[str, Any]] = []
    all_scenes = payload.get("scenes") if isinstance(payload.get("scenes"), list) else []
    for seg in segments:
        f_s, f_e = int(seg["start_frame"]), int(seg["end_frame"])
        overlap_ids = list(seg["scene_ids"])
        for sc in all_scenes:
            if not isinstance(sc, dict) or sc.get("id") is None:
                continue
            sc_sf = _js_round(float(sc.get("start") or 0.0) * fps)
            sc_ef = max(sc_sf + 1, _js_round(float(sc.get("end") or 0.0) * fps))
            if sc_ef > f_s and sc_sf <= f_e:
                sid = str(sc["id"])
                if sid not in overlap_ids:
                    overlap_ids.append(sid)
        scene_key = build_scene_render_cache_key(
            payload=payload,
            segment=seg,
            total_frames=total_frames,
            stable_job_rel=stable_job_rel,
            job_rel=job_rel,
            runtime_src_hash=runtime_src_hash,
            render_scale=render_scale,
            hardware_encoding=hardware_encoding,
            crf=crf,
            x264_preset=x264_preset,
            muted=muted,
            codec=codec,
            jpeg_quality=jpeg_quality,
            color_space=color_space,
        )
        seg_tag = _safe_scene_tag(seg["scene_ids"], seg["seg_idx"])
        scene_mp4 = cache_dir / f"scene_{slug}_{spec_tag}_ch{c_num:02d}_{seg_tag}_{scene_key}.mp4"
        seg_asset_mtime = max(
            [float(avatar_mtime)] + [float(per_scene_mtimes.get(sid, 0.0)) for sid in overlap_ids]
        )
        asset_updated = scene_mp4.exists() and (seg_asset_mtime > scene_mp4.stat().st_mtime)
        needs_render = bool(force_render or not scene_mp4.exists() or asset_updated)
        entries.append(
            {
                **seg,
                "c_num": c_num,
                "total_frames": total_frames,
                "scene_key": scene_key,
                "seg_tag": seg_tag,
                "scene_mp4": scene_mp4,
                "latest_asset_mtime": seg_asset_mtime,
                "needs_render": needs_render,
            }
        )
    return entries
