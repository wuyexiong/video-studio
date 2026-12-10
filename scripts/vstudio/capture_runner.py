"""Parallel headless-Chrome web capture spec resolution, caching, and TTS-overlapped scheduling."""

from concurrent.futures import Future, ThreadPoolExecutor
import json
import os
import subprocess
import threading
from pathlib import Path
import numpy as np

from .config import CAPTURE_SCRIPT, NODE_BIN, sha256_str


def resolve_capture_spec(
    cap_spec: dict,
    proj_dir: Path,
    scene_dur_map: dict[str, float],
    project_fps: int = 30,
    render_scale: int = 1,
) -> tuple[dict, Path]:
    """
    Resolve a project capture entry into a concrete capture_web.mjs spec:
    - Auto-extends durationSec to cover linked scene voiceover duration (+0.35s safety margin).
    - Aligns capture fps to min(spec.fps, project_fps) unless preserveFps=True (cuts 60->30fps work in half!).
    - Sets deviceScaleFactor=1 for 1080p (1.5 for 4K) unless explicitly overridden, preserving native HiDPI
      pixel resolution (e.g. 1920x1200 for a 1280x800 viewport on 4K) unless downscaleToViewport=True.
    """
    target_mp4 = (proj_dir / cap_spec["output"]).resolve()
    resolved_spec = dict(cap_spec)
    resolved_spec["output"] = str(target_mp4)
    linked_sc = cap_spec.get("sceneId")
    if linked_sc and linked_sc in scene_dur_map:
        synced_dur = np.ceil((scene_dur_map[linked_sc] + 0.35) * 2.0) / 2.0
        resolved_spec["durationSec"] = float(max(float(cap_spec.get("durationSec", 4.5)), synced_dur))

    raw_fps = int(cap_spec.get("fps", project_fps) or project_fps)
    if cap_spec.get("preserveFps") is True:
        resolved_spec["fps"] = max(1, raw_fps)
    else:
        resolved_spec["fps"] = max(1, min(raw_fps, max(1, int(project_fps))))

    if "deviceScaleFactor" not in cap_spec or cap_spec["deviceScaleFactor"] is None:
        resolved_spec["deviceScaleFactor"] = 1.5 if int(render_scale) >= 2 else 1

    return resolved_spec, target_mp4


def run_capture_if_needed(
    resolved_spec: dict,
    target_mp4: Path,
    cache_dir: Path,
    force_render: bool = False,
) -> bool:
    """Execute capture_web.mjs on cache miss with atomic marker commit; returns True if newly captured."""
    spec_json = json.dumps(resolved_spec, ensure_ascii=False, sort_keys=True, indent=2)
    dpr_val = float(resolved_spec.get("deviceScaleFactor", 1) or 1)
    hash_salt = "|native_hidpi_v2" if (dpr_val > 1.0 and not resolved_spec.get("downscaleToViewport")) else ""
    spec_hash = sha256_str(spec_json + hash_salt)
    spec_marker = cache_dir / f"cap_{spec_hash}.json"
    if not force_render and target_mp4.is_file() and spec_marker.is_file():
        return False

    spec_pending = cache_dir / f"cap_{spec_hash}.{os.getpid()}.{threading.get_ident()}.pending.json"
    try:
        spec_pending.write_text(spec_json, encoding="utf-8")
        subprocess.run([NODE_BIN, str(CAPTURE_SCRIPT), "--spec", str(spec_pending)], check=True)
        spec_pending.replace(spec_marker)
        return True
    finally:
        spec_pending.unlink(missing_ok=True)


class CaptureScheduler:
    """
    Parallel capture executor that overlaps headless Chrome captures with chapter TTS synthesis:
    - Unlinked captures start immediately at t=0.
    - Scene-linked captures launch in the background the moment their chapter finishes TTS.
    - Up to `max_workers` captures execute concurrently with per-output-path locking.
    """

    def __init__(
        self,
        captures: list[dict],
        proj_dir: Path,
        cache_dir: Path,
        known_scene_ids: set[str],
        project_fps: int = 30,
        render_scale: int = 1,
        force_render: bool = False,
        max_workers: int = 4,
        runner=None,
    ):
        self.captures = list(captures or [])
        self.proj_dir = proj_dir
        self.cache_dir = cache_dir
        self.known_scene_ids = set(known_scene_ids)
        self.project_fps = int(project_fps)
        self.render_scale = int(render_scale)
        self.force_render = bool(force_render)
        self.runner = runner or run_capture_if_needed
        self._max_workers = max(1, min(int(max_workers), max(1, len(self.captures))))
        self._executor: ThreadPoolExecutor | None = (
            ThreadPoolExecutor(max_workers=self._max_workers, thread_name_prefix="vstudio-cap")
            if self.captures
            else None
        )
        self._lock = threading.Lock()
        self._output_locks: dict[str, threading.Lock] = {}
        self._submitted: set[int] = set()
        self._futures: list[Future] = []
        self._scene_dur_map: dict[str, float] = {}

    def _run_serialized_for_output(self, resolved_spec: dict, target_mp4: Path) -> bool:
        out_key = str(target_mp4)
        with self._lock:
            out_lock = self._output_locks.setdefault(out_key, threading.Lock())
        with out_lock:
            return self.runner(resolved_spec, target_mp4, self.cache_dir, self.force_render)

    def _submit_index(self, idx: int, dur_snapshot: dict[str, float]) -> None:
        if self._executor is None or idx in self._submitted:
            return
        self._submitted.add(idx)
        resolved_spec, target_mp4 = resolve_capture_spec(
            self.captures[idx],
            self.proj_dir,
            dur_snapshot,
            project_fps=self.project_fps,
            render_scale=self.render_scale,
        )
        fut = self._executor.submit(self._run_serialized_for_output, resolved_spec, target_mp4)
        self._futures.append(fut)

    def start_unlinked(self) -> None:
        """Launch all captures that do not wait on a known chapter sceneId right away at t=0."""
        if not self.captures:
            return
        with self._lock:
            for idx, cap in enumerate(self.captures):
                linked = cap.get("sceneId")
                if not linked or linked not in self.known_scene_ids:
                    self._submit_index(idx, {})

    def on_chapter_ready(self, ch_obj: dict) -> None:
        """Called as soon as each chapter finishes TTS; immediately launches captures linked to its scenes."""
        if not self.captures:
            return
        with self._lock:
            for sc in ch_obj.get("scenes", []):
                if sc.get("id") is not None and sc.get("duration") is not None:
                    self._scene_dur_map[str(sc["id"])] = float(sc["duration"])
            dur_snapshot = dict(self._scene_dur_map)
            for idx, cap in enumerate(self.captures):
                if idx in self._submitted:
                    continue
                linked = cap.get("sceneId")
                if linked and linked in dur_snapshot:
                    self._submit_index(idx, dur_snapshot)

    def finish_all(self, scene_dur_map: dict[str, float]) -> int:
        """Submit any remaining captures, await all workers, and return count of newly captured streams."""
        if not self.captures or self._executor is None:
            return 0
        try:
            with self._lock:
                self._scene_dur_map.update(scene_dur_map)
                dur_snapshot = dict(self._scene_dur_map)
                for idx in range(len(self.captures)):
                    if idx not in self._submitted:
                        self._submit_index(idx, dur_snapshot)
                futures_snapshot = list(self._futures)
            captured_count = 0
            for fut in futures_snapshot:
                if fut.result():
                    captured_count += 1
            return captured_count
        finally:
            self.shutdown()

    def shutdown(self) -> None:
        if self._executor is not None:
            self._executor.shutdown(wait=True)
            self._executor = None
