"""Unit tests for P1 performance optimizations (browser reuse, scene-level render cache, GPU thumbs, M4A preview audio, TTS memory)."""

from __future__ import annotations

from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
import struct
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock
import zlib

import numpy as np
import soundfile as sf

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

from vstudio import audio_fx, config, exporter, render_planner, scene_render_cache, thumb_cache, voice_registry, workspace_jobs


def _write_solid_png(path: Path, width: int, height: int) -> None:
    """Write a valid minimal RGB PNG without Pillow."""
    def _chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw_row = b"\x00" + (b"\x20\x40\x60" * width)
    compressed = zlib.compress(raw_row * height, level=1)
    png = b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", compressed) + _chunk(b"IEND", b"")
    path.write_bytes(png)


class TestP1BrowserAndBatchPlanner(unittest.TestCase):
    def test_resolve_render_browser_config_prefers_headless_shell_and_angle_on_macos(self):
        with tempfile.TemporaryDirectory() as td:
            repo_dir = Path(td) / "repo"
            rt = repo_dir / "runtime"
            hs = rt / "node_modules" / ".remotion" / "chrome-headless-shell" / "mac-arm64" / "chrome-headless-shell"
            hs.parent.mkdir(parents=True)
            hs.write_text("#!/bin/sh\n", encoding="utf-8")

            with mock.patch.dict(os.environ, {}, clear=False):
                os.environ.pop("VSTUDIO_RENDER_BROWSER", None)
                os.environ.pop("VSTUDIO_CHROME_PATH", None)
                os.environ.pop("VSTUDIO_RENDER_GL", None)
                with mock.patch.object(config, "LOCAL_CONFIG", {}):
                    b_exec, gl, label = config.resolve_render_browser_config(
                        runtime_dir=rt, skill_root=repo_dir, platform_name="darwin"
                    )
                    self.assertIsNone(b_exec)
                    self.assertEqual(gl, "angle")
                    self.assertEqual(label, "chrome-headless-shell")

                    # Explicit system chrome override on macOS resolves system Chrome & emits LaunchServices warning
                    fake_mac_chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
                    with (
                        mock.patch.object(config, "detect_system_chrome_executable", return_value=fake_mac_chrome),
                        mock.patch.object(config, "_warn_macos_stable_chrome") as warn_mock,
                    ):
                        b2, gl2, label2 = config.resolve_render_browser_config(
                            explicit_browser="chrome",
                            explicit_gl="default",
                            runtime_dir=rt,
                            skill_root=repo_dir,
                            platform_name="darwin",
                        )
                        self.assertEqual(label2, "chrome-system")
                        self.assertIsNone(gl2)
                        self.assertEqual(b2, fake_mac_chrome)
                        warn_mock.assert_called_once()

            # Fallback when headless-shell is absent:
            # - On macOS: keep `chrome-headless-shell` (None -> Remotion ensureBrowser()), NEVER silently fall back to Google Chrome.app
            # - On Linux: fall back to system chrome when available
            empty_repo = Path(td) / "empty_repo"
            empty_rt = empty_repo / "runtime"
            empty_rt.mkdir(parents=True)
            with mock.patch.dict(os.environ, {}, clear=False):
                os.environ.pop("VSTUDIO_RENDER_BROWSER", None)
                os.environ.pop("VSTUDIO_CHROME_PATH", None)
                os.environ.pop("VSTUDIO_RENDER_GL", None)
                with mock.patch.object(config, "LOCAL_CONFIG", {}):
                    b_mac, gl_mac, label_mac = config.resolve_render_browser_config(
                        runtime_dir=empty_rt, skill_root=empty_repo, platform_name="darwin"
                    )
                    self.assertIsNone(b_mac)
                    self.assertEqual(gl_mac, "angle")
                    self.assertEqual(label_mac, "chrome-headless-shell")

                    with mock.patch.object(config, "detect_system_chrome_executable", return_value="/usr/bin/chromium"):
                        b_lin, gl_lin, label_lin = config.resolve_render_browser_config(
                            runtime_dir=empty_rt, skill_root=empty_repo, platform_name="linux"
                        )
                        self.assertEqual(b_lin, "/usr/bin/chromium")
                        self.assertEqual(label_lin, "chrome-system")
                        self.assertIsNone(gl_lin)

    def test_detect_remotion_headless_shell_checks_repo_root_remotion_fallback(self):
        with tempfile.TemporaryDirectory() as td:
            repo_dir = Path(td) / "repo"
            rt = repo_dir / "runtime"
            rt.mkdir(parents=True)
            root_hs = repo_dir / ".remotion" / "chrome-headless-shell" / "mac-arm64" / "chrome-headless-shell"
            root_hs.parent.mkdir(parents=True)
            root_hs.write_text("#!/bin/sh\n", encoding="utf-8")

            found = config.detect_remotion_headless_shell(runtime_dir=rt, skill_root=repo_dir)
            self.assertEqual(Path(found).resolve(), root_hs.resolve())

            with mock.patch.dict(os.environ, {}, clear=False):
                os.environ.pop("VSTUDIO_RENDER_BROWSER", None)
                os.environ.pop("VSTUDIO_CHROME_PATH", None)
                os.environ.pop("VSTUDIO_RENDER_GL", None)
                with mock.patch.object(config, "LOCAL_CONFIG", {}):
                    b_exec, gl, label = config.resolve_render_browser_config(
                        runtime_dir=rt, skill_root=repo_dir, platform_name="darwin"
                    )
                    self.assertEqual(label, "chrome-headless-shell")
                    self.assertEqual(gl, "angle")
                    # Outside runtime/node_modules/.remotion -> pass exact binary path to reuse without re-downloading
                    self.assertEqual(Path(b_exec).resolve(), root_hs.resolve())

    def test_detect_chrome_executable_macos_isolates_stable_chrome_to_last_resort(self):
        with tempfile.TemporaryDirectory() as td:
            repo_dir = Path(td) / "repo"
            rt = repo_dir / "runtime"
            rt.mkdir(parents=True)
            pw_cache = Path(td) / "ms-playwright"
            pw_hs = pw_cache / "chromium_headless_shell-1255" / "chrome-headless-shell-mac-arm64" / "chrome-headless-shell"
            pw_hs.parent.mkdir(parents=True)
            pw_hs.write_text("#!/bin/sh\n", encoding="utf-8")

            with mock.patch.dict(os.environ, {}, clear=False):
                os.environ.pop("VSTUDIO_CHROME_PATH", None)
                with mock.patch.object(config, "LOCAL_CONFIG", {}):
                    # Playwright standalone headless-shell beats stable Google Chrome.app on macOS
                    picked_pw = config.detect_chrome_executable(
                        runtime_dir=rt,
                        skill_root=repo_dir,
                        platform_name="darwin",
                        playwright_cache_dir=pw_cache,
                    )
                    self.assertEqual(Path(picked_pw).resolve(), pw_hs.resolve())
                    self.assertFalse(config.is_macos_stable_chrome_path(picked_pw))

                    # Remotion chrome-headless-shell takes priority over Playwright and system apps
                    rem_hs = rt / "node_modules" / ".remotion" / "chrome-headless-shell" / "mac-arm64" / "chrome-headless-shell"
                    rem_hs.parent.mkdir(parents=True)
                    rem_hs.write_text("#!/bin/sh\n", encoding="utf-8")
                    picked_rem = config.detect_chrome_executable(
                        runtime_dir=rt,
                        skill_root=repo_dir,
                        platform_name="darwin",
                        playwright_cache_dir=pw_cache,
                    )
                    self.assertEqual(Path(picked_rem).resolve(), rem_hs.resolve())

        self.assertTrue(config.is_macos_stable_chrome_path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"))
        self.assertFalse(config.is_macos_stable_chrome_path("/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"))
        self.assertFalse(config.is_macos_stable_chrome_path("/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary"))
        self.assertFalse(config.is_macos_stable_chrome_path("/Applications/Chromium.app/Contents/MacOS/Chromium"))

    def test_pack_tasks_for_workers_balances_frames(self):
        tasks = [
            {"unit_id": f"t{i}", "task_frames": f, "job": {"props_file": Path(f"/tmp/p{i % 2}.json")}}
            for i, f in enumerate([600, 500, 450, 300, 200, 150])
        ]
        buckets = render_planner.pack_tasks_for_workers(tasks, num_workers=2)
        self.assertEqual(len(buckets), 2)
        loads = [sum(t["task_frames"] for t in b) for b in buckets]
        self.assertEqual(sum(loads), sum(t["task_frames"] for t in tasks))
        self.assertLessEqual(abs(loads[0] - loads[1]), 150)

    def test_execute_batch_render_tasks_runs_one_process_per_worker_and_preserves_scene_cache(self):
        with tempfile.TemporaryDirectory() as td:
            cache_dir = Path(td)
            s0 = cache_dir / "scene_0.mp4"
            s1 = cache_dir / "scene_1.mp4"
            s2 = cache_dir / "scene_2.mp4"
            s0.write_bytes(b"cached-scene-0")  # Pre-cached!
            chap_mp4 = cache_dir / "render_ch01.mp4"
            props_file = cache_dir / "props_ch01.json"
            props_file.write_text("{}", encoding="utf-8")

            job = {
                "c_num": 1,
                "spec_tag": "4k_30fps",
                "chap_mp4": chap_mp4,
                "props_file": props_file,
                "ch": {"chapterDurationSec": 30.0},
                "scene_segments": [
                    {"seg_idx": 0, "scene_ids": ["s01"], "start_frame": 0, "end_frame": 299, "frame_count": 300, "scene_mp4": s0, "needs_render": False},
                    {"seg_idx": 1, "scene_ids": ["s02"], "start_frame": 300, "end_frame": 599, "frame_count": 300, "scene_mp4": s1, "needs_render": True},
                    {"seg_idx": 2, "scene_ids": ["s03"], "start_frame": 600, "end_frame": 899, "frame_count": 300, "scene_mp4": s2, "needs_render": True},
                ],
            }
            tasks, workers, _ = render_planner.plan_render_tasks([job], fps=30, render_scale=2, explicit_parallel_chapters=1, cpu_count=18)
            self.assertEqual(len(tasks), 2)  # Only s02 and s03!
            self.assertEqual(workers, 1)

            seen_manifests: list[dict] = []

            def fake_subproc(cmd, **kwargs):
                if any("batch-render.mjs" in str(a) for a in cmd):
                    m_arg = next(str(a) for a in cmd if str(a).startswith("--manifest="))
                    m_path = Path(m_arg.split("=", 1)[1])
                    manifest = json.loads(m_path.read_text(encoding="utf-8"))
                    seen_manifests.append(manifest)
                    for t in manifest["tasks"]:
                        Path(t["outputLocation"]).write_bytes(f"rendered-{t['id']}".encode("utf-8"))
                    return subprocess.CompletedProcess(cmd, 0)
                # Fake ffmpeg concat
                out_p = Path(cmd[-1])
                out_p.write_bytes(b"stitched-chapter")
                return subprocess.CompletedProcess(cmd, 0)

            with mock.patch.object(render_planner.subprocess, "run", side_effect=fake_subproc):
                render_planner.execute_batch_render_tasks(
                    jobs_to_render=[job],
                    render_tasks=tasks,
                    parallel_workers=1,
                    slug="demo",
                    cache_dir=cache_dir,
                    ffmpeg_bin="ffmpeg",
                    node_bin="node",
                    batch_script=Path("runtime/scripts/batch-render.mjs"),
                    runtime_dir=REPO_ROOT / "runtime",
                    serve_url=str(cache_dir),
                    comp_id="Studio16x9",
                    browser_executable=None,
                    browser_label="chrome-headless-shell",
                    gl_renderer="angle",
                    render_scale=2,
                    concurrency="6",
                    crf=17,
                    x264_preset="veryfast",
                    hardware_encoding=False,
                    muted=True,
                    verbose_render=False,
                    task_label_fn=lambda t: t["unit_id"],
                )

            # Exactly 1 batch worker invoked for BOTH dirty scenes!
            self.assertEqual(len(seen_manifests), 1)
            self.assertEqual(len(seen_manifests[0]["tasks"]), 2)
            # Manifest temp files cleaned up
            self.assertEqual(list(cache_dir.glob(".batch_render_*.json")), [])
            # Chapter MP4 stitched AND all 3 scene cache MP4s preserved on disk!
            self.assertTrue(chap_mp4.is_file())
            self.assertTrue(s0.is_file() and s1.is_file() and s2.is_file())


class TestP1SceneRenderCache(unittest.TestCase):
    def _sample_payload(self) -> dict:
        fps = 30
        total_f = 300  # 10s
        wf = [[round((f % 10) / 10.0, 2)] * 4 for f in range(total_f)]
        return {
            "fps": fps,
            "chapterIndex": 1,
            "totalChapters": 2,
            "chapterTitle": "Opening",
            "chapterDurationSec": 10.0,
            "chapterFlexWeights": [12, 12],
            "showWaveform": True,
            "waveformStyle": "silk_prism",
            "showSubtitles": True,
            "subtitleFontSize": 56,
            "chapterHudFontSize": 40,
            "avatar": {"enabled": True, "hideOnChapterCards": True, "sprites": {"idle": "job_demo_1/idle.png"}},
            "waveform": wf,
            "scenes": [
                {"id": "s01", "primitive": "chapter_card", "start": 0.0, "end": 3.0, "data": {"title": "Intro", "imageFile": "job_demo_1/a.png"}},
                {"id": "s02", "primitive": "flow_3node", "start": 3.0, "end": 7.0, "data": {"title": "Flow"}},
                {"id": "s03", "primitive": "ranked_bars", "start": 7.0, "end": 10.0, "data": {"title": "Bars"}},
            ],
            "captions": [
                {"start": 0.2, "end": 2.5, "displayText": "Scene one"},
                {"start": 3.2, "end": 6.4, "displayText": "Scene two"},
                {"start": 7.3, "end": 9.6, "displayText": "Scene three"},
            ],
        }

    def test_partition_chapter_into_scene_segments_is_contiguous_and_exact(self):
        p = self._sample_payload()
        segs = scene_render_cache.partition_chapter_into_scene_segments(p["scenes"], total_frames=300, fps=30)
        self.assertEqual(len(segs), 3)
        self.assertEqual((segs[0]["start_frame"], segs[0]["end_frame"]), (0, 89))
        self.assertEqual((segs[1]["start_frame"], segs[1]["end_frame"]), (90, 209))
        self.assertEqual((segs[2]["start_frame"], segs[2]["end_frame"]), (210, 299))
        self.assertEqual(sum(s["frame_count"] for s in segs), 300)

    def test_scene_cache_key_isolates_edits_and_tracks_boundary_deps(self):
        p1 = self._sample_payload()
        segs = scene_render_cache.partition_chapter_into_scene_segments(p1["scenes"], total_frames=300, fps=30)

        def keys_for(payload, job_rel="job_demo_1"):
            return [
                scene_render_cache.build_scene_render_cache_key(
                    payload=payload, segment=s, total_frames=300, stable_job_rel="job_demo",
                    job_rel=job_rel, runtime_src_hash="rt_hash", render_scale=2, x264_preset="veryfast", muted=True,
                )
                for s in segs
            ]

        base_keys = keys_for(p1)

        # 1. Changing per-PID job_rel produces identical keys
        p_pid = json.loads(json.dumps(p1).replace("job_demo_1/", "job_demo_999/"))
        self.assertEqual(keys_for(p_pid, job_rel="job_demo_999"), base_keys)

        # 2. Editing Scene 2 visual data invalidates ONLY Scene 2 (Scenes 1 & 3 keep exact cache keys!)
        p_edit_s2 = json.loads(json.dumps(p1))
        p_edit_s2["scenes"][1]["data"]["title"] = "Updated Flow"
        k_edit_s2 = keys_for(p_edit_s2)
        self.assertEqual(k_edit_s2[0], base_keys[0])
        self.assertNotEqual(k_edit_s2[1], base_keys[1])
        self.assertEqual(k_edit_s2[2], base_keys[2])

        # 3. Changing Scene 1's avatar visibility invalidates Scene 2 (AvatarOverlay prevScene re-entry spring)
        p_prev_av = json.loads(json.dumps(p1))
        p_prev_av["scenes"][0]["avatar"] = True
        k_prev_av = keys_for(p_prev_av)
        self.assertNotEqual(k_prev_av[1], base_keys[1])
        self.assertEqual(k_prev_av[2], base_keys[2])

        # 4. Changing waveform right before Scene 2 (within 0.65s avatar hysteresis lookback) invalidates Scene 2
        p_wf = json.loads(json.dumps(p1))
        p_wf["waveform"][85] = [0.99, 0.99, 0.99, 0.99]
        k_wf = keys_for(p_wf)
        self.assertNotEqual(k_wf[1], base_keys[1])
        self.assertEqual(k_wf[2], base_keys[2])

    def test_per_scene_asset_mtime_invalidates_only_affected_scene(self):
        with tempfile.TemporaryDirectory() as td:
            cache_dir = Path(td)
            p = self._sample_payload()
            job = {"c_num": 1, "spec_tag": "4k_30fps", "chap_mp4": cache_dir / "ch01.mp4", "ch": {"chapterDurationSec": 10.0}}
            entries_1 = scene_render_cache.prepare_chapter_scene_plan(
                job=job, payload=p, per_scene_mtimes={"s01": 100.0, "s02": 100.0, "s03": 100.0}, avatar_mtime=50.0,
                stable_job_rel="job_demo", job_rel="job_demo_1", runtime_src_hash="rt1",
                cache_dir=cache_dir, slug="demo", fps=30, render_scale=2,
                hardware_encoding=False, crf=17, x264_preset="veryfast", muted=True, force_render=False,
            )
            self.assertEqual(len(entries_1), 3)
            # Simulate all 3 scenes cached at mtime=200
            for e in entries_1:
                e["scene_mp4"].write_bytes(b"mp4")
                os.utime(e["scene_mp4"], (200.0, 200.0))

            # Now ONLY s01's image asset is updated at mtime=300
            entries_2 = scene_render_cache.prepare_chapter_scene_plan(
                job=job, payload=p, per_scene_mtimes={"s01": 300.0, "s02": 100.0, "s03": 100.0}, avatar_mtime=50.0,
                stable_job_rel="job_demo", job_rel="job_demo_1", runtime_src_hash="rt1",
                cache_dir=cache_dir, slug="demo", fps=30, render_scale=2,
                hardware_encoding=False, crf=17, x264_preset="veryfast", muted=True, force_render=False,
            )
            self.assertEqual([e["needs_render"] for e in entries_2], [True, False, False])


class TestP1DesktopMemoryAndMedia(unittest.TestCase):
    def test_thumb_cache_downscales_4k_png_on_macos(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            src = root / "cover_4k.png"
            _write_solid_png(src, 1280, 720)
            cache_dir = root / ".vstudio_cache"

            out1 = thumb_cache.get_or_build_cached_thumb(src, cache_dir, max_width=640)
            if sys.platform == "darwin" and Path("/usr/bin/sips").is_file():
                self.assertNotEqual(out1, src)
                self.assertEqual(out1.suffix, ".jpg")
                self.assertTrue(out1.is_file())
                w = thumb_cache._probe_image_width_fast(out1)
                self.assertIsNotNone(w)
                self.assertLessEqual(w, 640)
                # Second call is instant cache hit
                out2 = thumb_cache.get_or_build_cached_thumb(src, cache_dir, max_width=640)
                self.assertEqual(out1, out2)
            else:
                self.assertEqual(out1, src)

    def test_build_preview_master_audio_creates_compact_m4a_and_falls_back_to_wav(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            sr = 48000
            t = np.linspace(0, 2.0, sr * 2, endpoint=False, dtype=np.float32)
            wav_arr = (0.15 * np.sin(2 * np.pi * 440.0 * t)).astype(np.float32)
            ch1 = root / "ch1.wav"
            ch2 = root / "ch2.wav"
            sf.write(str(ch1), wav_arr, sr, subtype="PCM_16")
            sf.write(str(ch2), wav_arr, sr, subtype="PCM_16")
            pub = root / "pub"
            pub.mkdir()

            inputs = [(ch1, 2.0, "ch1.wav"), (ch2, 2.0, "ch2.wav")]
            fname, rel = audio_fx.build_preview_master_audio(inputs, pub, "preview_demo", fps=30, prefer_m4a=True)
            self.assertTrue(fname.endswith(".m4a"))
            self.assertEqual(rel, f"preview_demo/{fname}")
            m4a_path = pub / fname
            self.assertTrue(m4a_path.is_file())
            raw_wav_bytes = ch1.stat().st_size + ch2.stat().st_size
            self.assertLess(m4a_path.stat().st_size, raw_wav_bytes * 0.45)

            # Fallback to WAV when ffmpeg_bin is empty
            fname_w, _ = audio_fx.build_preview_master_audio(inputs, pub, "preview_demo", fps=30, ffmpeg_bin="", prefer_m4a=True)
            self.assertTrue(fname_w.endswith(".wav"))

    def test_tts_server_status_and_unload_endpoints(self):
        state = {"loaded": True, "unload_calls": 0}

        class MockTTSHandler(BaseHTTPRequestHandler):
            def log_message(self, fmt, *args):
                pass

            def do_GET(self):
                body = json.dumps({"status": "ready" if state["loaded"] else "unloaded", "model_loaded": state["loaded"], "model": "mock-tts"}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                if self.path == "/unload":
                    state["loaded"] = False
                    state["unload_calls"] += 1
                    body = b'{"ok":true,"status":"unloaded"}'
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return
                self.send_response(404)
                self.end_headers()

        srv = HTTPServer(("127.0.0.1", 0), MockTTSHandler)
        port = srv.server_address[1]
        th = threading.Thread(target=srv.serve_forever, daemon=True)
        th.start()
        try:
            url = f"http://127.0.0.1:{port}"
            st1 = voice_registry.get_tts_server_status(api_url=url, timeout=1.0)
            self.assertIsNotNone(st1)
            self.assertTrue(st1["online"])
            self.assertTrue(st1["modelLoaded"])
            self.assertEqual(st1["modelName"], "mock-tts")

            res = voice_registry.unload_tts_server_models(api_url=url, timeout=2.0)
            self.assertTrue(res["ok"])
            self.assertEqual(res["action"], "unloaded")
            self.assertTrue(res["wasLoaded"])
            self.assertEqual(state["unload_calls"], 1)

            st2 = voice_registry.get_tts_server_status(api_url=url, timeout=1.0)
            self.assertIsNotNone(st2)
            self.assertFalse(st2["modelLoaded"])
        finally:
            srv.shutdown()
            srv.server_close()

    def test_parse_job_progress_recognizes_p1_markers(self):
        pct, stage = workspace_jobs.parse_job_progress("[SceneCache 4k_30fps] Chapter 1/4: 5/6 scenes cached", 55, "编译 Remotion 渲染包")
        self.assertGreaterEqual(pct, 62)
        self.assertIn("增量渲染", stage)
        pct2, stage2 = workspace_jobs.parse_job_progress("[Render 1/3] 4K@30 | Ch 01/04 · s02 -> 8.2s (14.6 fps)", pct, stage)
        self.assertGreater(pct2, pct)


if __name__ == "__main__":
    unittest.main()
