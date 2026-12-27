"""LPT chapter/scene scheduling, persistent-browser batch execution, `--frames` chunking, and lossless H.264 stitching."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any, Callable


def compute_chapter_frame_count(chapter_duration_sec: float, fps: int) -> int:
    """Match `Root.tsx` `Studio16x9` `Math.max(30, Math.round((dur || 5) * fps))` exactly (JS half-up rounding)."""
    safe_fps = max(1, int(fps or 30))
    raw_dur = float(chapter_duration_sec or 0.0)
    eff_dur = raw_dur if raw_dur > 0.0 else 5.0
    return max(30, int(math.floor(eff_dur * safe_fps + 0.5)))


def split_frame_range(total_frames: int, num_chunks: int, start_offset: int = 0) -> list[tuple[int, int]]:
    """Partition `[start_offset, start_offset + total_frames - 1]` into `num_chunks` contiguous inclusive ranges."""
    n = max(1, int(total_frames))
    k = max(1, min(int(num_chunks), n))
    base_off = int(start_offset)
    if k == 1:
        return [(base_off, base_off + n - 1)]
    base, rem = divmod(n, k)
    ranges: list[tuple[int, int]] = []
    cursor = base_off
    for idx in range(k):
        size = base + (1 if idx < rem else 0)
        ranges.append((cursor, cursor + size - 1))
        cursor += size
    return ranges


def _resolve_worker_pool_defaults(
    render_scale: int,
    hardware_encoding: bool,
    explicit_parallel_chapters: int | None,
    cpu_count: int | None,
) -> tuple[int, int]:
    n_cpu = max(1, int(cpu_count if cpu_count is not None else (os.cpu_count() or 4)))
    if explicit_parallel_chapters is not None:
        target_workers = max(1, int(explicit_parallel_chapters))
    elif n_cpu < 12:
        target_workers = 1
    else:
        max_auto = 3 if (int(render_scale) < 2 or hardware_encoding) else 2
        target_workers = max(1, min(max_auto, n_cpu // 6))
    return n_cpu, target_workers


def _resolve_per_worker_concurrency(
    n_cpu: int,
    effective_workers: int,
    explicit_concurrency: str | None,
) -> str:
    if explicit_concurrency is not None and str(explicit_concurrency).strip():
        return str(explicit_concurrency).strip()
    if effective_workers > 1:
        return str(min(6, max(2, n_cpu // effective_workers)))
    if n_cpu >= 12:
        return "6"
    if n_cpu >= 8:
        return "4"
    return str(max(1, n_cpu // 2))


def plan_render_tasks(
    jobs_to_render: list[dict[str, Any]],
    fps: int,
    render_scale: int = 1,
    hardware_encoding: bool = False,
    explicit_concurrency: str | None = None,
    explicit_parallel_chapters: int | None = None,
    cpu_count: int | None = None,
    min_chunk_frames: int = 900,
) -> tuple[list[dict[str, Any]], int, str]:
    """
    Build an LPT-ordered (Longest-Processing-Time-First) list of render tasks across chapters or dirty scenes:
    - When a chapter job carries `scene_segments`, schedules ONLY dirty scenes (`needs_render=True`) as
      frame-exact render units so unchanged scenes hit cache with zero re-rendering.
    - Automatically splits under-saturated or disproportionately long render units (`>= 2 * min_chunk_frames`)
      into contiguous `--frames=start-end` chunks for parallel Chrome workers.
    - Allows 3 parallel 4K workers on >=18-core Apple Silicon when `--hardware-encoding` offloads H.264 off CPU.
    """
    if not jobs_to_render:
        return [], 1, str(explicit_concurrency or "4")

    n_cpu, target_workers = _resolve_worker_pool_defaults(
        render_scale=render_scale,
        hardware_encoding=hardware_encoding,
        explicit_parallel_chapters=explicit_parallel_chapters,
        cpu_count=cpu_count,
    )

    # Expand jobs into atomic render units (either dirty scene segments or whole chapters)
    units: list[dict[str, Any]] = []
    for job in jobs_to_render:
        dur = float(job["ch"].get("chapterDurationSec") or 0.0)
        chap_total_f = compute_chapter_frame_count(dur, fps)
        scene_segs = job.get("scene_segments") or []
        if scene_segs:
            for seg in scene_segs:
                if not seg.get("needs_render", True):
                    continue
                f_s = int(seg["start_frame"])
                f_e = int(seg["end_frame"])
                units.append(
                    {
                        "unit_id": f"ch{int(job['c_num']):02d}_seg{int(seg['seg_idx']):02d}",
                        "job": job,
                        "c_num": int(job["c_num"]),
                        "scene_seg": seg,
                        "seg_idx": int(seg["seg_idx"]),
                        "total_frames": chap_total_f,
                        "base_start": f_s,
                        "base_end": f_e,
                        "unit_frames": max(1, f_e - f_s + 1),
                        "target_mp4": Path(seg["scene_mp4"]),
                        "is_scene_unit": True,
                    }
                )
        else:
            units.append(
                {
                    "unit_id": f"ch{int(job['c_num']):02d}",
                    "job": job,
                    "c_num": int(job["c_num"]),
                    "scene_seg": None,
                    "seg_idx": -1,
                    "total_frames": chap_total_f,
                    "base_start": 0,
                    "base_end": chap_total_f - 1,
                    "unit_frames": chap_total_f,
                    "target_mp4": Path(job["chap_mp4"]),
                    "is_scene_unit": False,
                }
            )

    if not units:
        return [], 1, _resolve_per_worker_concurrency(n_cpu, 1, explicit_concurrency)

    avg_frames = sum(u["unit_frames"] for u in units) / max(1, len(units))
    chunk_counts: dict[str, int] = {u["unit_id"]: 1 for u in units}

    if target_workers > 1 and explicit_parallel_chapters != 1:
        # 1. Under-saturated pool: split longest eligible units to saturate parallel workers
        total_tasks = len(units)
        while total_tasks < target_workers:
            best_uid: str | None = None
            best_per_chunk = 0.0
            for u in units:
                uid = u["unit_id"]
                cur_k = chunk_counts[uid]
                next_k = cur_k + 1
                if u["unit_frames"] // next_k >= min_chunk_frames:
                    per_chunk = u["unit_frames"] / float(cur_k)
                    if per_chunk > best_per_chunk:
                        best_per_chunk = per_chunk
                        best_uid = uid
            if best_uid is None:
                break
            chunk_counts[best_uid] += 1
            total_tasks += 1

        # 2. Straggler protection: split disproportionately long units
        if len(units) >= target_workers:
            for u in units:
                uid = u["unit_id"]
                uf = u["unit_frames"]
                if chunk_counts[uid] == 1 and uf >= min_chunk_frames * 2 and uf > avg_frames * 1.30:
                    chunk_counts[uid] = 2

    tasks: list[dict[str, Any]] = []
    for u in units:
        uid = u["unit_id"]
        k = chunk_counts[uid]
        ranges = split_frame_range(u["unit_frames"], k, start_offset=u["base_start"])
        for chunk_idx, (f_start, f_end) in enumerate(ranges):
            is_subchunked = len(ranges) > 1
            use_frame_range = is_subchunked or u["is_scene_unit"]
            tasks.append(
                {
                    "unit_id": uid,
                    "job": u["job"],
                    "c_num": u["c_num"],
                    "scene_seg": u["scene_seg"],
                    "seg_idx": u["seg_idx"],
                    "total_frames": u["total_frames"],
                    "chunk_idx": chunk_idx,
                    "chunk_count": len(ranges),
                    "is_subchunked": is_subchunked,
                    "target_mp4": u["target_mp4"],
                    "frame_range": (f_start, f_end) if use_frame_range else None,
                    "task_frames": f_end - f_start + 1,
                }
            )

    # Longest-Processing-Time-First (LPT) ordering eliminates multi-worker tail imbalance
    tasks.sort(key=lambda t: (-t["task_frames"], t["c_num"], t["seg_idx"], t["chunk_idx"]))

    effective_workers = max(1, min(target_workers, len(tasks)))
    per_worker_c = _resolve_per_worker_concurrency(n_cpu, effective_workers, explicit_concurrency)
    return tasks, effective_workers, per_worker_c


def pack_tasks_for_workers(tasks: list[dict[str, Any]], num_workers: int) -> list[list[dict[str, Any]]]:
    """
    LPT bin-packing across `num_workers` persistent-browser workers.
    Balances total frames across workers while softly preferring chapter/props locality on ties
    to maximize `selectComposition()` cache hits inside each Node batch worker.
    """
    if not tasks:
        return []
    w = max(1, min(int(num_workers), len(tasks)))
    buckets: list[list[dict[str, Any]]] = [[] for _ in range(w)]
    loads: list[int] = [0] * w
    props_sets: list[set[str]] = [set() for _ in range(w)]

    for task in tasks:
        props_key = str(task["job"].get("props_file") or "")
        # Pick the lightest worker; break near-ties (within 90 frames / 3s) by props locality
        min_load = min(loads)
        best_idx = 0
        best_score: tuple[int, int, int] | None = None
        for idx in range(w):
            locality_bonus = 0 if (props_key and props_key in props_sets[idx] and loads[idx] <= min_load + 90) else 1
            score = (loads[idx] if locality_bonus else min_load, locality_bonus, idx)
            if best_score is None or score < best_score:
                best_score = score
                best_idx = idx
        buckets[best_idx].append(task)
        loads[best_idx] += int(task.get("task_frames") or 1)
        if props_key:
            props_sets[best_idx].add(props_key)

    return [b for b in buckets if b]


def _concat_escape(p: Path) -> str:
    return str(p).replace("'", "'\\''")


def _link_or_copy(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.unlink(missing_ok=True)
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def concat_video_chunks_lossless(
    chunk_mp4s: list[Path],
    out_mp4: Path,
    ffmpeg_bin: str,
    cache_dir: Path,
    keep_inputs: bool = False,
    codec: str = "h264",
) -> Path:
    """Losslessly concatenate muted H.264/H.265 chunks/scenes into `out_mp4` with atomic replace."""
    if not chunk_mp4s:
        raise ValueError("chunk_mp4s must be non-empty")
    if len(chunk_mp4s) == 1:
        if chunk_mp4s[0].resolve() == out_mp4.resolve():
            return out_mp4
        if keep_inputs:
            _link_or_copy(chunk_mp4s[0], out_mp4)
        else:
            chunk_mp4s[0].replace(out_mp4)
        return out_mp4

    list_file = cache_dir / f".chunks_{out_mp4.stem}_{os.getpid()}.txt"
    tmp_out = out_mp4.with_name(f".{out_mp4.stem}.{os.getpid()}.concat.mp4")
    codec_tag_args = ["-tag:v", "hvc1"] if str(codec).lower() == "h265" else []
    try:
        list_file.write_text(
            "\n".join(f"file '{_concat_escape(p.resolve())}'" for p in chunk_mp4s) + "\n",
            encoding="utf-8",
        )
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(list_file),
                "-c:v",
                "copy",
                *codec_tag_args,
                "-movflags",
                "+faststart",
                str(tmp_out),
            ],
            check=True,
        )
        tmp_out.replace(out_mp4)
        return out_mp4
    finally:
        list_file.unlink(missing_ok=True)
        tmp_out.unlink(missing_ok=True)
        if not keep_inputs:
            for cp in chunk_mp4s:
                cp.unlink(missing_ok=True)


def _prepare_task_outputs(
    render_tasks: list[dict[str, Any]],
    slug: str,
    cache_dir: Path,
) -> tuple[dict[str, list[tuple[int, Path]]], dict[str, Path], list[Path]]:
    """Assign each task's output path (direct target MP4 or temp sub-chunk MP4) for lossless stitching."""
    subchunks_by_unit: dict[str, list[tuple[int, Path]]] = {}
    unit_targets: dict[str, Path] = {}
    planned_tmp_chunks: list[Path] = []

    for task in render_tasks:
        job = task["job"]
        unit_id = str(task.get("unit_id") or f"ch{int(task['c_num']):02d}")
        target_mp4 = Path(task.get("target_mp4") or job["chap_mp4"])
        is_subchunked = bool(task.get("is_subchunked")) if "is_subchunked" in task else (task.get("frame_range") is not None and task.get("scene_seg") is None)
        if is_subchunked:
            cp = cache_dir / f".chunk_{os.getpid()}_{slug}_{job['spec_tag']}_{unit_id}_{int(task['chunk_idx']):02d}.mp4"
            task["chunk_out_path"] = cp
            task["resolved_out_path"] = cp
            planned_tmp_chunks.append(cp)
            subchunks_by_unit.setdefault(unit_id, []).append((int(task["chunk_idx"]), cp))
            unit_targets[unit_id] = target_mp4
        else:
            task["resolved_out_path"] = target_mp4
    return subchunks_by_unit, unit_targets, planned_tmp_chunks


def _stitch_units_and_chapters(
    jobs_to_render: list[dict[str, Any]],
    subchunks_by_unit: dict[str, list[tuple[int, Path]]],
    unit_targets: dict[str, Path],
    ffmpeg_bin: str,
    cache_dir: Path,
    codec: str = "h264",
) -> None:
    """Losslessly stitch any sub-chunked units, then stitch multi-scene chapters while preserving scene cache MP4s."""
    for uid, parts in subchunks_by_unit.items():
        if parts:
            parts.sort(key=lambda it: it[0])
            concat_video_chunks_lossless(
                [p for _, p in parts], unit_targets[uid], ffmpeg_bin, cache_dir, keep_inputs=False, codec=codec
            )

    for job in jobs_to_render:
        scene_segs = job.get("scene_segments") or []
        if scene_segs:
            seg_mp4s = [Path(seg["scene_mp4"]) for seg in scene_segs]
            concat_video_chunks_lossless(
                seg_mp4s, Path(job["chap_mp4"]), ffmpeg_bin, cache_dir, keep_inputs=True, codec=codec
            )


def execute_render_tasks(
    jobs_to_render: list[dict[str, Any]],
    render_tasks: list[dict[str, Any]],
    parallel_workers: int,
    slug: str,
    cache_dir: Path,
    ffmpeg_bin: str,
    run_task_fn: Callable[[dict[str, Any], Path], None],
    codec: str = "h264",
) -> None:
    """Execute planned tasks via per-task callback across a thread pool and losslessly stitch chunks/scenes."""
    subchunks_by_unit, unit_targets, planned_tmp_chunks = _prepare_task_outputs(render_tasks, slug, cache_dir)

    def _run_one(task: dict[str, Any]) -> None:
        run_task_fn(task, Path(task["resolved_out_path"]))

    try:
        if parallel_workers > 1 and len(render_tasks) >= 2:
            with ThreadPoolExecutor(max_workers=parallel_workers, thread_name_prefix="vstudio-render") as pool:
                for fut in [pool.submit(_run_one, task) for task in render_tasks]:
                    fut.result()
        else:
            for task in render_tasks:
                _run_one(task)

        _stitch_units_and_chapters(jobs_to_render, subchunks_by_unit, unit_targets, ffmpeg_bin, cache_dir, codec=codec)
    except Exception:
        for cp in planned_tmp_chunks:
            cp.unlink(missing_ok=True)
        raise


def execute_batch_render_tasks(
    jobs_to_render: list[dict[str, Any]],
    render_tasks: list[dict[str, Any]],
    parallel_workers: int,
    slug: str,
    cache_dir: Path,
    ffmpeg_bin: str,
    node_bin: str,
    batch_script: Path,
    runtime_dir: Path,
    serve_url: str,
    comp_id: str,
    browser_executable: str | None,
    browser_label: str,
    gl_renderer: str | None,
    render_scale: int,
    concurrency: str | None,
    crf: int,
    x264_preset: str | None,
    hardware_encoding: bool,
    muted: bool,
    verbose_render: bool,
    task_label_fn: Callable[[dict[str, Any]], str],
    codec: str = "h264",
    jpeg_quality: int = 95,
    color_space: str = "bt709",
) -> None:
    """
    Execute planned render tasks using persistent-browser `batch-render.mjs` workers (1 browser per worker).
    Eliminates per-chapter / per-scene Chrome cold boot overhead across the entire export.
    """
    subchunks_by_unit, unit_targets, planned_tmp_chunks = _prepare_task_outputs(render_tasks, slug, cache_dir)
    buckets = pack_tasks_for_workers(render_tasks, parallel_workers)
    manifest_paths: list[Path] = []

    def _run_worker(worker_idx: int, worker_tasks: list[dict[str, Any]]) -> None:
        manifest_path = cache_dir / f".batch_render_{os.getpid()}_w{worker_idx}.json"
        manifest_paths.append(manifest_path)
        manifest = {
            "serveUrl": str(serve_url),
            "compId": comp_id,
            "browserExecutable": browser_executable,
            "browserLabel": browser_label,
            "gl": gl_renderer,
            "scale": int(render_scale),
            "concurrency": concurrency,
            "codec": str(codec),
            "crf": int(crf),
            "x264Preset": x264_preset,
            "jpegQuality": int(jpeg_quality),
            "colorSpace": str(color_space),
            "ffmpegBin": str(ffmpeg_bin),
            "parallelWorkers": int(len(buckets)),
            "hardwareEncoding": bool(hardware_encoding),
            "videoBitrate": "16M" if int(render_scale) >= 2 else "8M",
            "muted": bool(muted),
            "verbose": bool(verbose_render),
            "tasks": [
                {
                    "id": str(t.get("unit_id") or f"task_{i}"),
                    "label": task_label_fn(t),
                    "propsFile": str(t["job"]["props_file"]),
                    "outputLocation": str(t["resolved_out_path"]),
                    "frameRange": list(t["frame_range"]) if t.get("frame_range") is not None else None,
                }
                for i, t in enumerate(worker_tasks)
            ],
        }
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
        subprocess.run(
            [str(node_bin), str(batch_script), f"--manifest={manifest_path}"],
            cwd=str(runtime_dir),
            check=True,
        )

    try:
        if len(buckets) > 1:
            with ThreadPoolExecutor(max_workers=len(buckets), thread_name_prefix="vstudio-batch") as pool:
                futs = [pool.submit(_run_worker, w_idx, b) for w_idx, b in enumerate(buckets)]
                for fut in futs:
                    fut.result()
        elif len(buckets) == 1:
            _run_worker(0, buckets[0])

        _stitch_units_and_chapters(jobs_to_render, subchunks_by_unit, unit_targets, ffmpeg_bin, cache_dir, codec=codec)
    except Exception:
        for cp in planned_tmp_chunks:
            cp.unlink(missing_ok=True)
        raise
    finally:
        for mp in manifest_paths:
            mp.unlink(missing_ok=True)


def format_render_task_label(
    task: dict[str, Any],
    total_ch: int,
    fps: int,
    render_scale: int,
    parallel_workers: int,
    effective_concurrency: str,
    browser_label: str,
    gl_renderer: str | None,
    hardware_encoding: bool,
    x264_preset: str | None,
    codec: str = "h264",
) -> str:
    """Format concise human-readable progress tag for a chapter or scene render task."""
    c_num = int(task["c_num"])
    f_range = task.get("frame_range")
    res_desc = "4K" if int(render_scale) >= 2 else "1080p"
    codec_tag = "H265" if str(codec).lower() == "h265" else "H264"
    enc_desc = f"{codec_tag} VideoToolbox HW" if hardware_encoding else f"{codec_tag}/{x264_preset or 'medium'}"
    gl_tag = f"/{gl_renderer}" if gl_renderer else ""
    seg = task.get("scene_seg")
    if seg is not None:
        sids = "+".join(seg.get("scene_ids") or [])
        dur_s = round(int(task["task_frames"]) / float(max(1, fps)), 1)
        part_tag = f" part {task['chunk_idx'] + 1}/{task['chunk_count']}" if task.get("is_subchunked") else ""
        range_tag = f" f{f_range[0]}-{f_range[1]}" if f_range else ""
        return (
            f"{res_desc}@{fps} | w={parallel_workers}xc={effective_concurrency} | {browser_label}{gl_tag} | {enc_desc} | "
            f"Ch {c_num:02d}/{total_ch:02d} · {sids} ({dur_s}s{part_tag}{range_tag})"
        )
    ch = task["job"]["ch"]
    chunk_tag = f" [part {task['chunk_idx'] + 1}/{task['chunk_count']} f{f_range[0]}-{f_range[1]}]" if f_range else ""
    return (
        f"{res_desc}@{fps} | w={parallel_workers}xc={effective_concurrency} | {browser_label}{gl_tag} | {enc_desc} | "
        f"Chapter {c_num}/{total_ch} ({ch['chapterDurationSec']}s){chunk_tag}"
    )

