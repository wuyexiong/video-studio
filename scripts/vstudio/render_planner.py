"""LPT multi-chapter scheduling, automatic `--frames` chunk splitting, and lossless H.264 chunk stitching."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import math
import os
import subprocess
from pathlib import Path
from typing import Any, Callable


def compute_chapter_frame_count(chapter_duration_sec: float, fps: int) -> int:
    """Match `Root.tsx` `Studio16x9` `Math.max(30, Math.round((dur || 5) * fps))` exactly (JS half-up rounding)."""
    safe_fps = max(1, int(fps or 30))
    raw_dur = float(chapter_duration_sec or 0.0)
    eff_dur = raw_dur if raw_dur > 0.0 else 5.0
    return max(30, int(math.floor(eff_dur * safe_fps + 0.5)))


def split_frame_range(total_frames: int, num_chunks: int) -> list[tuple[int, int]]:
    """Partition `[0, total_frames - 1]` into `num_chunks` contiguous inclusive `(start, end)` ranges."""
    n = max(1, int(total_frames))
    k = max(1, min(int(num_chunks), n))
    if k == 1:
        return [(0, n - 1)]
    base, rem = divmod(n, k)
    ranges: list[tuple[int, int]] = []
    cursor = 0
    for idx in range(k):
        size = base + (1 if idx < rem else 0)
        ranges.append((cursor, cursor + size - 1))
        cursor += size
    return ranges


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
    Build an LPT-ordered (Longest-Processing-Time-First) list of render tasks across chapters:
    - Sorts longest chapters/chunks first to eliminate worker idle straggler tails.
    - Automatically splits single/under-saturated dirty chapters or oversized straggler chapters
      (`frames >= 2 * min_chunk_frames`) into contiguous `--frames=start-end` chunks for parallel Chrome workers.
    - Allows 3 parallel 4K workers on >=18-core Apple Silicon when `--hardware-encoding` offloads H.264 off CPU.
    """
    if not jobs_to_render:
        return [], 1, str(explicit_concurrency or "4")

    n_cpu = max(1, int(cpu_count if cpu_count is not None else (os.cpu_count() or 4)))
    if explicit_parallel_chapters is not None:
        target_workers = max(1, int(explicit_parallel_chapters))
    elif n_cpu < 12:
        target_workers = 1
    else:
        max_auto = 3 if (int(render_scale) < 2 or hardware_encoding) else 2
        target_workers = max(1, min(max_auto, n_cpu // 6))

    # Attach exact frame counts so scheduling & chunk splitting match Studio16x9 durationInFrames
    enriched: list[tuple[dict[str, Any], int]] = []
    for job in jobs_to_render:
        dur = float(job["ch"].get("chapterDurationSec") or 0.0)
        enriched.append((job, compute_chapter_frame_count(dur, fps)))

    avg_frames = sum(f for _, f in enriched) / max(1, len(enriched))
    chunk_counts: dict[int, int] = {id(job): 1 for job, _ in enriched}

    if target_workers > 1 and explicit_parallel_chapters != 1:
        # 1. Under-saturated pool (e.g. 1-2 dirty chapters on 18 cores): split longest eligible chapters to fill workers
        total_tasks = len(enriched)
        while total_tasks < target_workers:
            best_job = None
            best_per_chunk = 0.0
            for job, total_f in enriched:
                cur_k = chunk_counts[id(job)]
                next_k = cur_k + 1
                if total_f // next_k >= min_chunk_frames:
                    per_chunk = total_f / float(cur_k)
                    if per_chunk > best_per_chunk:
                        best_per_chunk = per_chunk
                        best_job = job
            if best_job is None:
                break
            chunk_counts[id(best_job)] += 1
            total_tasks += 1

        # 2. Multi-chapter straggler protection: split disproportionately long chapters (e.g. Ch05=105s vs avg 65s)
        if len(enriched) >= target_workers:
            for job, total_f in enriched:
                if chunk_counts[id(job)] == 1 and total_f >= min_chunk_frames * 2 and total_f > avg_frames * 1.30:
                    chunk_counts[id(job)] = 2

    tasks: list[dict[str, Any]] = []
    for job, total_f in enriched:
        k = chunk_counts[id(job)]
        ranges = split_frame_range(total_f, k)
        for chunk_idx, (f_start, f_end) in enumerate(ranges):
            tasks.append(
                {
                    "job": job,
                    "c_num": int(job["c_num"]),
                    "total_frames": total_f,
                    "chunk_idx": chunk_idx,
                    "chunk_count": len(ranges),
                    "frame_range": (f_start, f_end) if len(ranges) > 1 else None,
                    "task_frames": f_end - f_start + 1,
                }
            )

    # Longest-Processing-Time-First (LPT) ordering eliminates multi-worker tail imbalance
    tasks.sort(key=lambda t: (-t["task_frames"], t["c_num"], t["chunk_idx"]))

    effective_workers = max(1, min(target_workers, len(tasks)))
    if explicit_concurrency is not None and str(explicit_concurrency).strip():
        per_worker_c = str(explicit_concurrency).strip()
    elif effective_workers > 1:
        per_worker_c = str(min(6, max(2, n_cpu // effective_workers)))
    else:
        if n_cpu >= 12:
            per_worker_c = "6"
        elif n_cpu >= 8:
            per_worker_c = "4"
        else:
            per_worker_c = str(max(1, n_cpu // 2))

    return tasks, effective_workers, per_worker_c


def _concat_escape(p: Path) -> str:
    return str(p).replace("'", "'\\''")


def concat_video_chunks_lossless(
    chunk_mp4s: list[Path],
    out_mp4: Path,
    ffmpeg_bin: str,
    cache_dir: Path,
) -> Path:
    """Losslessly concatenate muted H.264 chapter chunks into `out_mp4` with atomic replace and cleanup."""
    if not chunk_mp4s:
        raise ValueError("chunk_mp4s must be non-empty")
    if len(chunk_mp4s) == 1:
        chunk_mp4s[0].replace(out_mp4)
        return out_mp4

    list_file = cache_dir / f".chunks_{out_mp4.stem}_{os.getpid()}.txt"
    tmp_out = out_mp4.with_name(f".{out_mp4.stem}.{os.getpid()}.concat.mp4")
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
        for cp in chunk_mp4s:
            cp.unlink(missing_ok=True)


def execute_render_tasks(
    jobs_to_render: list[dict[str, Any]],
    render_tasks: list[dict[str, Any]],
    parallel_workers: int,
    slug: str,
    cache_dir: Path,
    ffmpeg_bin: str,
    run_task_fn: Callable[[dict[str, Any], Path], None],
) -> None:
    """Execute planned full/chunked render tasks across a thread pool and losslessly stitch any split chapters."""
    chunk_outputs_by_ch: dict[int, list[tuple[int, Path]]] = {int(job["c_num"]): [] for job in jobs_to_render}
    planned_chunk_paths: list[Path] = []
    for task in render_tasks:
        if task["frame_range"] is not None:
            job = task["job"]
            cp = cache_dir / f".chunk_{os.getpid()}_{slug}_{job['spec_tag']}_ch{task['c_num']:02d}_{task['chunk_idx']:02d}.mp4"
            task["chunk_out_path"] = cp
            planned_chunk_paths.append(cp)

    def _run_one(task: dict[str, Any]) -> None:
        out_p = task["chunk_out_path"] if task["frame_range"] is not None else task["job"]["chap_mp4"]
        run_task_fn(task, out_p)
        if task["frame_range"] is not None:
            chunk_outputs_by_ch[int(task["c_num"])].append((int(task["chunk_idx"]), out_p))

    try:
        if parallel_workers > 1 and len(render_tasks) >= 2:
            with ThreadPoolExecutor(max_workers=parallel_workers, thread_name_prefix="vstudio-render") as pool:
                for fut in [pool.submit(_run_one, task) for task in render_tasks]:
                    fut.result()
        else:
            for task in render_tasks:
                _run_one(task)

        for job in jobs_to_render:
            parts = chunk_outputs_by_ch.get(int(job["c_num"]))
            if parts:
                parts.sort(key=lambda it: it[0])
                concat_video_chunks_lossless([p for _, p in parts], job["chap_mp4"], ffmpeg_bin, cache_dir)
    except Exception:
        for cp in planned_chunk_paths:
            cp.unlink(missing_ok=True)
        raise
