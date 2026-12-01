import concurrent.futures
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import soundfile as sf

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import vstudio  # noqa: E402
from vstudio import chapter_builders, mlx_audio_daemon as daemon, tts_synth  # noqa: E402


class _FakeResult:
    def __init__(self, text: str, segments: list[dict] | None = None, language: str | None = None):
        self.text = text
        self.segments = segments or []
        self.language = language
        self.duration = 1.0


class TestMLXAudioDaemon(unittest.TestCase):
    def _make_wav_file(self, directory: Path, name: str = "clip.wav") -> Path:
        p = directory / name
        sf.write(str(p), np.zeros(16000, dtype=np.float32), 16000, subtype="PCM_16")
        return p

    def test_model_pool_serializes_concurrent_gpu_calls_and_lazy_loads_once(self) -> None:
        loads: list[tuple[str, bool]] = []
        unloads: list[str] = []
        in_flight = {"cur": 0, "peak": 0}
        in_flight_lock = threading.Lock()

        class _FakeEngine:
            def __init__(self, model_name: str):
                self.model_name = model_name

            def _enter_gpu(self):
                with in_flight_lock:
                    in_flight["cur"] += 1
                    in_flight["peak"] = max(in_flight["peak"], in_flight["cur"])
                time.sleep(0.03)
                with in_flight_lock:
                    in_flight["cur"] -= 1

            def align(self, _audio_path, text, language="Chinese"):
                self._enter_gpu()
                return _FakeResult(text=text, segments=[{"text": text[:1], "start": 0.0, "end": 0.2}], language=language)

            def transcribe(self, _audio_path, language=None):
                self._enter_gpu()
                return _FakeResult(text="测试文本", language=language)

            def unload(self):
                unloads.append(self.model_name)

        def factory(model_name: str, disable_vad_pretrim: bool = False):
            loads.append((model_name, disable_vad_pretrim))
            return _FakeEngine(model_name)

        pool = daemon.MLXAudioModelPool(idle_ttl_sec=0.12, engine_factory=factory)
        self.assertEqual(pool.status_snapshot()["loaded_models"], [])

        with tempfile.TemporaryDirectory() as td:
            wav_p = self._make_wav_file(Path(td))
            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
                futs = [
                    ex.submit(pool.align, str(wav_p), f"句{i}", "Chinese")
                    if i % 2 == 0
                    else ex.submit(pool.transcribe, str(wav_p), "zh")
                    for i in range(6)
                ]
                results = [f.result() for f in futs]

        self.assertEqual(len(results), 6)
        self.assertEqual(in_flight["peak"], 1, "Metal GPU inference calls must be strictly serialized across threads")
        self.assertEqual(len(loads), 2, "Aligner and ASR models must each be loaded exactly once")
        self.assertIn((daemon.DEFAULT_ALIGNER_MODEL, False), loads)
        self.assertIn((daemon.DEFAULT_ASR_MODEL, True), loads)
        self.assertEqual(pool.status_snapshot()["requests_served"], 6)

        # Idle auto-unload after TTL releases models cleanly
        time.sleep(0.16)
        unloaded = pool.maybe_unload_if_idle()
        self.assertEqual(len(unloaded), 2)
        self.assertEqual(pool.status_snapshot()["loaded_models"], [])
        self.assertEqual(len(unloads), 2)

    def test_validate_audio_path_and_daemon_env_toggle(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            txt_p = td_p / "notes.txt"
            txt_p.write_text("not audio", encoding="utf-8")
            with self.assertRaises(ValueError):
                daemon._validate_local_audio_path(str(txt_p))
            with self.assertRaises(FileNotFoundError):
                daemon._validate_local_audio_path(str(td_p / "missing.wav"))
            wav_p = self._make_wav_file(td_p)
            self.assertEqual(daemon._validate_local_audio_path(str(wav_p)), wav_p.resolve())

        with mock.patch.dict(os.environ, {"VSTUDIO_MLX_DAEMON": "0"}):
            self.assertFalse(daemon.is_mlx_daemon_enabled())
        with mock.patch.dict(os.environ, {"VSTUDIO_MLX_DAEMON": "1"}):
            self.assertTrue(daemon.is_mlx_daemon_enabled())

        # Regression: Linux full TCP accept backlog causes create_connection to raise TimeoutError (an OSError subclass),
        # which must NEVER be misclassified as a free port.
        fake_sock = mock.MagicMock()
        fake_sock.__enter__.return_value = fake_sock
        with mock.patch("socket.socket", return_value=fake_sock), mock.patch(
            "socket.create_connection", side_effect=TimeoutError("SYN backlog full")
        ):
            self.assertFalse(daemon._is_port_free(9885))
        with mock.patch("socket.socket", return_value=fake_sock), mock.patch(
            "socket.create_connection", side_effect=ConnectionRefusedError("No listener")
        ):
            self.assertTrue(daemon._is_port_free(9885))

    def test_remote_client_transparent_local_fallback_and_lazy_runtime_wiring(self) -> None:
        # 1. _LazyTTSRuntime uses RemoteSTTEngineClient when daemon is available (no local model load!)
        with mock.patch.object(tts_synth, "ensure_mlx_audio_daemon", return_value="http://127.0.0.1:9885") as m_ens, mock.patch.object(
            tts_synth, "create_local_stt_engine", side_effect=AssertionError("Should not load local model when daemon is up")
        ):
            rt = tts_synth._LazyTTSRuntime(enable_asr_guard=True, use_daemon=True)
            al = rt.get_aligner()
            asr = rt.get_asr_guard()
        self.assertIsInstance(al, daemon.RemoteSTTEngineClient)
        self.assertIsInstance(asr, daemon.RemoteSTTEngineClient)
        self.assertEqual(al.base_url, "http://127.0.0.1:9885")
        self.assertTrue(asr.disable_vad_pretrim)
        self.assertEqual(m_ens.call_count, 1)

        # 2. RemoteSTTEngineClient falls back seamlessly to local engine if daemon is unreachable
        fallback_calls: list[str] = []

        class _LocalStub:
            def align(self, _p, text, language="Chinese"):
                fallback_calls.append(f"align:{language}")
                return _FakeResult(text=text, segments=[{"text": "好", "start": 0.0, "end": 0.1}])

            def transcribe(self, _p, language=None):
                fallback_calls.append(f"transcribe:{language}")
                return _FakeResult(text="本地回退")

        with tempfile.TemporaryDirectory() as td:
            wav_p = self._make_wav_file(Path(td))
            client = daemon.RemoteSTTEngineClient(
                daemon.DEFAULT_ASR_MODEL,
                base_url="http://127.0.0.1:1",
                disable_vad_pretrim=True,
            )
            with mock.patch.object(daemon, "ensure_mlx_audio_daemon", return_value=None), mock.patch.object(
                daemon.NO_PROXY_OPENER, "open", side_effect=ConnectionRefusedError("down")
            ), mock.patch.object(daemon, "create_local_stt_engine", return_value=_LocalStub()):
                r_al = client.align(wav_p, "你好", language="Chinese")
                r_tr = client.transcribe(wav_p, language="zh")

        self.assertEqual(r_al.text, "你好")
        self.assertEqual(r_tr.text, "本地回退")
        self.assertEqual(fallback_calls, ["align:Chinese", "transcribe:zh"])

    def test_http_server_roundtrip_nonblocking_health_and_idle_watchdog(self) -> None:
        gpu_entered = threading.Event()
        release_gpu = threading.Event()
        unloaded_event = threading.Event()

        class _SlowFakeEngine:
            def align(self, _p, text, language="Chinese"):
                gpu_entered.set()
                release_gpu.wait(timeout=2.0)
                return _FakeResult(text=text, segments=[{"text": "测", "start": 0.0, "end": 0.25}], language=language)

            def transcribe(self, _p, language=None):
                return _FakeResult(text="热服务转录成功", language=language)

            def unload(self):
                unloaded_event.set()

        pool = daemon.MLXAudioModelPool(idle_ttl_sec=0.25, engine_factory=lambda _m, disable_vad_pretrim=False: _SlowFakeEngine())
        try:
            server, _, stop_evt = daemon.create_mlx_http_server(host="127.0.0.1", port=0, pool=pool, idle_exit_sec=0)
        except PermissionError:
            self.skipTest("Localhost socket bind not permitted in sandboxed environment")

        port = server.server_address[1]
        base_url = f"http://127.0.0.1:{port}"
        srv_thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        srv_thread.start()
        try:
            with tempfile.TemporaryDirectory() as td:
                wav_p = self._make_wav_file(Path(td))
                # Probe health (also skips if sandbox blocks loopback connect)
                health0 = daemon._probe_daemon_health(base_url, timeout=0.5)
                if health0 is None:
                    self.skipTest("Loopback HTTP connect blocked in sandboxed environment")
                self.assertEqual(health0["service"], daemon.SERVICE_NAME)
                self.assertEqual(health0["loaded_models"], [])

                align_client = daemon.RemoteSTTEngineClient(
                    daemon.DEFAULT_ALIGNER_MODEL, base_url=base_url, allow_local_fallback=False
                )
                asr_client = daemon.RemoteSTTEngineClient(
                    daemon.DEFAULT_ASR_MODEL, base_url=base_url, disable_vad_pretrim=True, allow_local_fallback=False
                )

                # Launch slow /align in background and prove /health stays instant & non-blocking!
                with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
                    fut_align = ex.submit(align_client.align, wav_p, "测试", "Chinese")
                    self.assertTrue(gpu_entered.wait(timeout=2.0))
                    t0 = time.perf_counter()
                    health_busy = daemon._probe_daemon_health(base_url, timeout=0.5)
                    self.assertLess(time.perf_counter() - t0, 0.3)
                    self.assertIsNotNone(health_busy)
                    self.assertEqual(health_busy["active_requests"], 1)
                    release_gpu.set()
                    al_res = fut_align.result(timeout=3.0)

                self.assertEqual(al_res.segments[0]["text"], "测")
                tr_res = asr_client.transcribe(wav_p, language="zh")
                self.assertEqual(tr_res.text, "热服务转录成功")

                # Watchdog automatically unloads idle models after idle_ttl_sec=0.25s
                self.assertTrue(unloaded_event.wait(timeout=2.0), "Watchdog must auto-unload idle models")
                health_after = daemon._probe_daemon_health(base_url, timeout=0.5)
                self.assertEqual(health_after["loaded_models"], [])
        finally:
            stop_evt.set()
            server.shutdown()
            server.server_close()
            srv_thread.join(timeout=2.0)

    def test_cli_mlx_status_flag_works_without_project(self) -> None:
        res = subprocess.run(
            [sys.executable, str(vstudio.SKILL_ROOT / "scripts" / "build_video.py"), "--mlx-status"],
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertIn("Warm MLX Audio Daemon", res.stdout)

    def test_port_conflict_shift_and_cold_concurrent_singleton_spawn_race(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            state_p = td_p / "state.json"
            lock_p = td_p / "daemon.lock"
            log_p = td_p / "daemon.log"

            # Occupy a real ephemeral port with a non-vstudio TCP socket to force port shift
            blocker = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            blocker.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                blocker.bind(("127.0.0.1", 0))
                blocker.listen(4)
            except PermissionError:
                blocker.close()
                self.skipTest("Localhost socket bind not permitted in sandboxed environment")

            busy_port = blocker.getsockname()[1]
            spawned_url: list[str] = []
            try:
                try:
                    with socket.create_connection(("127.0.0.1", busy_port), timeout=0.2):
                        pass
                    accepted, _ = blocker.accept()
                    accepted.close()
                except PermissionError:
                    self.skipTest("Loopback connect probe blocked in sandboxed environment")
                self.assertFalse(daemon._is_port_free(busy_port))

                # 3 threads race from cold state simultaneously -> strictly 1 daemon spawned, shifted off busy_port!
                with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
                    futs = [
                        ex.submit(
                            daemon.ensure_mlx_audio_daemon,
                            base_port=busy_port,
                            idle_ttl_sec=60.0,
                            state_path=state_p,
                            lock_path=lock_p,
                            log_path=log_p,
                            startup_timeout_sec=10.0,
                        )
                        for _ in range(3)
                    ]
                    urls = [f.result() for f in futs]

                self.assertTrue(all(u is not None for u in urls), f"All callers must get daemon URL: {urls}")
                self.assertEqual(len(set(urls)), 1, f"All 3 concurrent cold callers must share ONE singleton daemon: {urls}")
                url = urls[0]
                assert url is not None
                spawned_url.append(url)
                assigned_port = int(url.rsplit(":", 1)[1])
                self.assertNotEqual(assigned_port, busy_port, "Must skip port occupied by unrelated service")
                self.assertGreater(assigned_port, busy_port)

                st = daemon.get_mlx_audio_daemon_status(base_port=busy_port, state_path=state_p)
                self.assertIsNotNone(st)
                self.assertEqual(st["url"], url)
            finally:
                blocker.close()
                if spawned_url:
                    self.assertTrue(
                        daemon.stop_mlx_audio_daemon(base_port=busy_port, state_path=state_p, lock_path=lock_p)
                    )
                    self.assertIsNone(daemon._probe_daemon_health(spawned_url[0], timeout=0.2))

    def test_remote_client_auto_reconnects_after_midflight_daemon_restart(self) -> None:
        pool_a = daemon.MLXAudioModelPool(
            idle_ttl_sec=60.0,
            engine_factory=lambda _m, disable_vad_pretrim=False: mock.Mock(
                transcribe=lambda _p, language=None: _FakeResult(text="来自重启后的新守护进程", language=language)
            ),
        )
        try:
            srv_a, _, stop_a = daemon.create_mlx_http_server(host="127.0.0.1", port=0, pool=pool_a, idle_exit_sec=0)
            srv_b, _, stop_b = daemon.create_mlx_http_server(host="127.0.0.1", port=0, pool=pool_a, idle_exit_sec=0)
        except PermissionError:
            self.skipTest("Localhost socket bind not permitted in sandboxed environment")

        port_a = srv_a.server_address[1]
        port_b = srv_b.server_address[1]
        url_a = f"http://127.0.0.1:{port_a}"
        url_b = f"http://127.0.0.1:{port_b}"
        tb = threading.Thread(target=srv_b.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        tb.start()
        # Immediately close srv_a to simulate mid-flight daemon crash/kill on url_a
        stop_a.set()
        srv_a.server_close()
        try:
            if daemon._probe_daemon_health(url_b, timeout=0.4) is None:
                self.skipTest("Loopback HTTP connect blocked in sandboxed environment")
            with tempfile.TemporaryDirectory() as td:
                wav_p = self._make_wav_file(Path(td))
                client = daemon.RemoteSTTEngineClient(
                    daemon.DEFAULT_ASR_MODEL,
                    base_url=url_a,
                    disable_vad_pretrim=True,
                    allow_local_fallback=False,
                )
                with mock.patch.object(daemon, "ensure_mlx_audio_daemon", return_value=url_b) as m_reconn:
                    res = client.transcribe(wav_p, language="zh")
            self.assertEqual(res.text, "来自重启后的新守护进程")
            self.assertEqual(client.base_url, url_b)
            self.assertEqual(m_reconn.call_count, 1)
        finally:
            stop_b.set()
            srv_b.shutdown()
            srv_b.server_close()
            tb.join(timeout=2.0)

    def test_passthrough_mode_routes_alignment_through_lazy_warm_runtime(self) -> None:
        if not Path(vstudio.FFMPEG).is_file():
            self.skipTest("Local FFmpeg not found")

        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            raw_wav = td_p / "human_raw.wav"
            t = np.linspace(0, 1.5, int(1.5 * 48000), endpoint=False, dtype=np.float32)
            sf.write(str(raw_wav), (0.22 * np.sin(2 * np.pi * 240 * t)).astype(np.float32), 48000, subtype="PCM_16")

            proj = {
                "slug": "pass_daemon_test",
                "default_preset": "chat",
                "chapters": [
                    {
                        "title": "直通测试",
                        "scenes": [
                            {
                                "id": "p1_s1",
                                "primitive": "chapter_card",
                                "clauses": ["真人录音直通对齐测试。"],
                                "data": {"headline": "直通测试"},
                            }
                        ],
                    }
                ],
            }
            fake_aligner = mock.Mock()
            fake_aligner.align.return_value = _FakeResult(
                text="真人录音直通对齐测试。",
                segments=[
                    {"text": ch, "start": 0.1 + i * 0.09, "end": 0.1 + (i + 1) * 0.09}
                    for i, ch in enumerate("真人录音直通对齐测试")
                ],
            )
            fake_rt = mock.Mock()
            fake_rt.get_aligner.return_value = fake_aligner

            cache_d = td_p / "cache"
            cache_d.mkdir()
            with mock.patch.object(chapter_builders, "_LazyTTSRuntime", return_value=fake_rt) as m_rt:
                chapters = chapter_builders.build_chapters_passthrough_mode(proj, raw_wav, cache_d, fps=30)

            m_rt.assert_called_once_with(enable_asr_guard=False)
            fake_rt.get_aligner.assert_called_once()
            fake_aligner.align.assert_called_once()
            self.assertEqual(len(chapters), 1)
            self.assertEqual(len(chapters[0]["captions"]), 1)
            self.assertTrue(Path(chapters[0]["audioAbsPath"]).is_file())


if __name__ == "__main__":
    unittest.main()
