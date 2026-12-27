import io
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import soundfile as sf

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import vstudio  # noqa: E402
from vstudio import audio_guards, capture_runner, exporter, tts_synth  # noqa: E402


def _make_wav_bytes(dur_sec: float = 1.6, sr: int = 32000, freq: float = 260.0, stereo: bool = False) -> bytes:
    t = np.linspace(0.0, dur_sec, int(round(dur_sec * sr)), endpoint=False, dtype=np.float32)
    wave = (0.28 * np.sin(2.0 * np.pi * freq * t) + 0.05).astype(np.float32)  # deliberate DC offset
    if stereo:
        wave = np.stack([wave, wave * 0.8], axis=1)
    buf = io.BytesIO()
    sf.write(buf, wave, sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


class _FakeAlignRes:
    def __init__(self, segments: list[dict]):
        self.segments = segments


class _FakeAsrRes:
    def __init__(self, text: str):
        self.text = text


class TestP0PerformancePipeline(unittest.TestCase):
    def test_capture_spec_resolution_fps_dpr_and_scene_sync(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            proj_dir = Path(td)
            base_spec = {
                "sceneId": "ch1_s2",
                "url": "https://example.com",
                "output": "./assets/demo.mp4",
                "durationSec": 4.5,
                "fps": 60,
            }

            # 1080p @ 30fps clamps 60fps -> 30fps, defaults DPR=1, extends durationSec from scene_dur_map
            spec_30, target_30 = capture_runner.resolve_capture_spec(
                base_spec, proj_dir, {"ch1_s2": 12.1}, project_fps=30, render_scale=1
            )
            self.assertEqual(target_30, (proj_dir / "assets" / "demo.mp4").resolve())
            self.assertEqual(spec_30["fps"], 30)
            self.assertEqual(spec_30["deviceScaleFactor"], 1)
            self.assertEqual(spec_30["durationSec"], 12.5)

            # 4K @ 60fps preserves 60fps and defaults DPR=1.5
            spec_4k, _ = capture_runner.resolve_capture_spec(
                base_spec, proj_dir, {"ch1_s2": 12.1}, project_fps=60, render_scale=2
            )
            self.assertEqual(spec_4k["fps"], 60)
            self.assertEqual(spec_4k["deviceScaleFactor"], 1.5)

            # preserveFps=True and explicit deviceScaleFactor are respected
            explicit_spec = dict(base_spec, preserveFps=True, deviceScaleFactor=2)
            spec_exp, _ = capture_runner.resolve_capture_spec(
                explicit_spec, proj_dir, {}, project_fps=30, render_scale=1
            )
            self.assertEqual(spec_exp["fps"], 60)
            self.assertEqual(spec_exp["deviceScaleFactor"], 2)

    def test_parallel_capture_scheduler_overlaps_unlinked_and_chapter_ready(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            proj_dir = Path(td)
            cache_dir = proj_dir / ".cache"
            cache_dir.mkdir()

            started_events = {
                "unlinked.mp4": threading.Event(),
                "ch1.mp4": threading.Event(),
                "ch2.mp4": threading.Event(),
            }
            active_lock = threading.Lock()
            active_now = 0
            peak_parallel = 0
            seen_durs: dict[str, float] = {}

            def fake_runner(resolved_spec: dict, target_mp4: Path, _cache: Path, _force: bool) -> bool:
                nonlocal active_now, peak_parallel
                name = target_mp4.name
                seen_durs[name] = float(resolved_spec.get("durationSec", 0.0))
                with active_lock:
                    active_now += 1
                    peak_parallel = max(peak_parallel, active_now)
                if name in started_events:
                    started_events[name].set()
                time.sleep(0.08)
                with active_lock:
                    active_now -= 1
                return True

            captures = [
                {"url": "file:///a", "output": "./assets/unlinked.mp4", "durationSec": 4.0, "fps": 60},
                {"sceneId": "c1_s1", "url": "file:///b", "output": "./assets/ch1.mp4", "durationSec": 4.0, "fps": 60},
                {"sceneId": "c2_s1", "url": "file:///c", "output": "./assets/ch2.mp4", "durationSec": 4.0, "fps": 60},
            ]
            sched = capture_runner.CaptureScheduler(
                captures=captures,
                proj_dir=proj_dir,
                cache_dir=cache_dir,
                known_scene_ids={"c1_s1", "c2_s1"},
                project_fps=30,
                render_scale=1,
                max_workers=3,
                runner=fake_runner,
            )
            sched.start_unlinked()
            self.assertTrue(started_events["unlinked.mp4"].wait(timeout=1.5), "Unlinked capture must start immediately at t=0")
            self.assertFalse(started_events["ch1.mp4"].is_set())

            # Chapter 1 finishes -> ch1 capture starts immediately while Chapter 2 hasn't finished yet!
            sched.on_chapter_ready({"scenes": [{"id": "c1_s1", "duration": 9.2}]})
            self.assertTrue(started_events["ch1.mp4"].wait(timeout=1.5), "Chapter 1 capture must start on chapter completion")
            self.assertFalse(started_events["ch2.mp4"].is_set())

            sched.on_chapter_ready({"scenes": [{"id": "c2_s1", "duration": 11.4}]})
            count = sched.finish_all({"c1_s1": 9.2, "c2_s1": 11.4})
            self.assertEqual(count, 3)
            self.assertGreaterEqual(peak_parallel, 2, "Captures should execute concurrently across workers")
            self.assertEqual(seen_durs["ch1.mp4"], 10.0)
            self.assertEqual(seen_durs["ch2.mp4"], 12.0)

    def test_remotion_concurrency_x264_preset_muted_and_cache_key_isolation(self) -> None:
        self.assertEqual(exporter.resolve_default_render_concurrency(None, cpu_count=18), "6")
        self.assertEqual(exporter.resolve_default_render_concurrency(None, cpu_count=10), "4")
        self.assertEqual(exporter.resolve_default_render_concurrency(None, cpu_count=4), "2")
        self.assertEqual(exporter.resolve_default_render_concurrency("8", cpu_count=18), "8")

        # Multi-chapter render plan scales via parallel Chrome workers x 6 tabs/browser
        self.assertEqual(exporter.resolve_chapter_render_plan(5, render_scale=1, cpu_count=18), (3, "6"))
        self.assertEqual(exporter.resolve_chapter_render_plan(2, render_scale=1, cpu_count=18), (2, "6"))
        self.assertEqual(exporter.resolve_chapter_render_plan(5, render_scale=2, cpu_count=18), (2, "6"))
        self.assertEqual(exporter.resolve_chapter_render_plan(1, render_scale=1, cpu_count=18), (1, "6"))
        self.assertEqual(exporter.resolve_chapter_render_plan(4, render_scale=1, cpu_count=8), (1, "4"))
        self.assertEqual(
            exporter.resolve_chapter_render_plan(4, render_scale=1, explicit_concurrency="5", explicit_parallel_chapters=2, cpu_count=18),
            (2, "5"),
        )

        cmd = exporter.build_remotion_render_cmd(
            remotion_bin=Path("/bin/remotion"),
            comp_id="Studio16x9",
            chap_mp4=Path("/tmp/ch01.mp4"),
            export_pub_root=Path("/tmp/pub"),
            props_file=Path("/tmp/props.json"),
            chrome_path="",
            render_scale=1,
            crf=17,
            hardware_encoding=False,
            concurrency="14",
            entry_point="/tmp/bundle",
            use_prebuilt_bundle=True,
            x264_preset="veryfast",
            muted=True,
            codec="h264",
        )
        self.assertIn("--muted", cmd)
        self.assertIn("--x264-preset=veryfast", cmd)
        self.assertIn("--concurrency=14", cmd)
        self.assertIn("--crf=17", cmd)

        cmd_hw = exporter.build_remotion_render_cmd(
            remotion_bin=Path("/bin/remotion"),
            comp_id="Studio16x9",
            chap_mp4=Path("/tmp/ch01.mp4"),
            export_pub_root=Path("/tmp/pub"),
            props_file=Path("/tmp/props.json"),
            chrome_path="",
            hardware_encoding=True,
            x264_preset="veryfast",
            muted=True,
        )
        self.assertIn("--muted", cmd_hw)
        self.assertFalse(any(a.startswith("--x264-preset=") for a in cmd_hw))

        payload = {"fps": 30, "chapterIndex": 1, "chapterDurationSec": 10.0, "scenes": [], "captions": []}
        k_med = exporter.build_chapter_render_cache_key(payload, "j", "j_1", "c1.wav", "h1", x264_preset="medium", muted=False)
        k_vf = exporter.build_chapter_render_cache_key(payload, "j", "j_1", "c1.wav", "h1", x264_preset="veryfast", muted=False)
        k_vf_muted = exporter.build_chapter_render_cache_key(payload, "j", "j_1", "c1.wav", "h1", x264_preset="veryfast", muted=True)
        self.assertNotEqual(k_med, k_vf)
        self.assertNotEqual(k_vf, k_vf_muted)

    def test_persistent_bundle_cache_and_hardlink_assembly_no_symlinks(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            cache_root = root / "bundle_cache"
            bundle_calls: list[list[str]] = []

            def fake_run(cmd, **kwargs):
                bundle_calls.append(list(cmd))
                self.assertEqual(kwargs.get("stdin"), subprocess.DEVNULL)
                self.assertEqual(kwargs.get("stdout"), subprocess.PIPE, "Must pipe stdout so Remotion CLI never triggers interactive TTY .gitignore prompt")
                out_arg = next(a for a in cmd if a.startswith("--out-dir="))
                out_dir = Path(out_arg.split("=", 1)[1])
                out_dir.mkdir(parents=True, exist_ok=True)
                (out_dir / "index.html").write_text("<html><script src='/bundle.js'></script></html>", encoding="utf-8")
                (out_dir / "bundle.js").write_text("console.log('bundle');", encoding="utf-8")
                (out_dir / "public").mkdir(exist_ok=True)
                return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

            with mock.patch.object(exporter.subprocess, "run", side_effect=fake_run):
                b1 = exporter.ensure_cached_remotion_bundle("hash_aaa", bundle_cache_root=cache_root, max_cached_bundles=2)
                b1_hit = exporter.ensure_cached_remotion_bundle("hash_aaa", bundle_cache_root=cache_root, max_cached_bundles=2)
                self.assertEqual(b1, b1_hit)
                self.assertEqual(len(bundle_calls), 1, "Second call with identical runtime_src_hash must hit bundle cache")

                # Assemble per-job bundle over pre-staged public media using hardlinks (never symlinks)
                job_dir = root / "job_bundle"
                staged_media = job_dir / "public" / "job_demo" / "chap_01.wav"
                staged_media.parent.mkdir(parents=True, exist_ok=True)
                staged_media.write_bytes(b"RIFFdemo")

                pub_dir = exporter.assemble_job_bundle_dir(b1, job_dir)
                self.assertEqual(pub_dir, job_dir / "public")
                self.assertTrue(staged_media.is_file(), "Pre-staged public media must stay intact")
                self.assertTrue((job_dir / "index.html").is_file())
                self.assertFalse((job_dir / "index.html").is_symlink(), "Remotion serve-handler rejects symlinks; must use hardlinks")
                self.assertEqual((job_dir / "bundle.js").stat().st_ino, (b1 / "bundle.js").stat().st_ino)

                # Building 2 more hashes prunes oldest beyond max_cached_bundles=2
                time.sleep(0.02)
                exporter.ensure_cached_remotion_bundle("hash_bbb", bundle_cache_root=cache_root, max_cached_bundles=2)
                time.sleep(0.02)
                exporter.ensure_cached_remotion_bundle("hash_ccc", bundle_cache_root=cache_root, max_cached_bundles=2)
                remaining = sorted(p.name for p in cache_root.iterdir() if p.is_dir() and p.name.startswith("bundle_"))
                self.assertEqual(remaining, ["bundle_hash_bbb", "bundle_hash_ccc"])

    def test_in_memory_wav_resample_zero_ffmpeg_and_16k_asr_language_hint(self) -> None:
        raw_32k = _make_wav_bytes(dur_sec=1.5, sr=32000, stereo=True)
        with mock.patch.object(tts_synth.subprocess, "run", side_effect=AssertionError("FFmpeg should not be spawned for WAV")):
            wav_48k, wav_16k = tts_synth.decode_and_resample_tts_wav(raw_32k, target_sr=48000, align_sr=16000)
        self.assertEqual(len(wav_48k), int(1.5 * 48000))
        self.assertEqual(len(wav_16k), int(1.5 * 16000))
        self.assertLess(abs(float(np.mean(wav_48k))), 1e-3, "DC offset must be removed")

        # Verify is_healthy_clause_audio writes 16kHz temp WAV and passes explicit language hint to Whisper
        seen_calls: list[tuple[int, str | None]] = []

        class _SpyAsr:
            def transcribe(self, audio_path, language=None):
                info = sf.info(str(audio_path))
                seen_calls.append((info.samplerate, language))
                return _FakeAsrRes("这是一段健康的测试中文语音")

        chars = [{"text": ch, "start": i * 0.1, "end": (i + 1) * 0.1} for i, ch in enumerate("这是一段健康的测试中文语音")]
        ok, reason = audio_guards.is_healthy_clause_audio(
            wav_48k, 48000, chars, n_units=12, asr_engine=_SpyAsr(), expected_text="这是一段健康的测试中文语音", asr_lang="zh"
        )
        self.assertTrue(ok, reason)
        self.assertEqual(seen_calls, [(16000, "zh")])

    def test_lazy_runtime_disables_redundant_whisper_vad_pretrim(self) -> None:
        init_kwargs: list[dict] = []

        class _FakeSTTEngine:
            def __init__(self, model_name, **kwargs):
                init_kwargs.append({"model_name": model_name, **kwargs})

            def load(self):
                pass

        fake_stt_mod = types.ModuleType("rapid_mlx.audio.stt")
        fake_stt_mod.STTEngine = _FakeSTTEngine
        fake_audio_mod = types.ModuleType("rapid_mlx.audio")
        fake_audio_mod.stt = fake_stt_mod
        fake_root_mod = types.ModuleType("rapid_mlx")
        fake_root_mod.audio = fake_audio_mod

        with mock.patch.dict(
            sys.modules,
            {"rapid_mlx": fake_root_mod, "rapid_mlx.audio": fake_audio_mod, "rapid_mlx.audio.stt": fake_stt_mod},
        ):
            rt = tts_synth._LazyTTSRuntime(enable_asr_guard=True, use_daemon=False)
            eng = rt.get_asr_guard()
        self.assertIsNotNone(eng)
        self.assertEqual(init_kwargs[0]["model_name"], "mlx-community/whisper-large-v3-turbo")
        self.assertFalse(init_kwargs[0]["enable_vad_pretrim"])

    def test_bilingual_en_mispronounced_fast_tracks_directly_to_mix_on_attempt_2(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            ref_chat = td_p / "ref_chat.wav"
            ref_mix = td_p / "ref_mix.wav"
            ref_chat.write_bytes(b"RIFF")
            ref_mix.write_bytes(b"RIFF")
            reg = {
                "default_voice": "host",
                "voices": {
                    "host": {
                        "gpt_weights": "g.ckpt",
                        "sovits_weights": "s.pth",
                        "default_preset": "chat",
                        "presets": {
                            "chat": {"ref_audio_path": str(ref_chat), "prompt_text": "你好", "prompt_lang": "zh"},
                            "mix": {
                                "ref_audio_path": str(ref_mix),
                                "prompt_text": "做海外 SaaS 产品的时候，我一般会先写好一个 Landing Page。",
                                "prompt_lang": "zh",
                            },
                        },
                    }
                },
            }

            wav_bytes = _make_wav_bytes(dur_sec=1.6, sr=32000)
            requested_refs: list[str] = []
            requested_texts: list[str] = []
            requested_prompts: list[str] = []

            class _FakeResp:
                def __enter__(self):
                    return self

                def __exit__(self, *_a):
                    return False

                def read(self):
                    return wav_bytes

            def fake_open(req, timeout=180):
                body = json.loads(req.data.decode("utf-8"))
                requested_refs.append(Path(body["ref_audio_path"]).name)
                requested_texts.append(body["text"])
                requested_prompts.append(body["prompt_text"])
                return _FakeResp()

            class _FakeAligner:
                def align(self, _path, _text, language="Chinese"):
                    tokens = ["用", "Claude", "跑", "完", "全", "部", "测", "试"]
                    return _FakeAlignRes(
                        [{"text": t, "start": 0.1 + i * 0.14, "end": 0.1 + (i + 1) * 0.14} for i, t in enumerate(tokens)]
                    )

            asr_turn = {"n": 0}
            seen_asr_langs: list[str | None] = []

            class _FakeAsr:
                def transcribe(self, _path, language=None):
                    asr_turn["n"] += 1
                    seen_asr_langs.append(language)
                    if asr_turn["n"] == 1:
                        return _FakeAsrRes("用他跑完全部测试")  # slurred Claude -> triggers en_mispronounced
                    return _FakeAsrRes("用 Claude 跑完全部测试")

            with mock.patch.object(tts_synth, "tts_server_lock", side_effect=lambda: mock.MagicMock()), mock.patch.object(
                tts_synth, "ensure_voice_weights_on_server"
            ), mock.patch.object(tts_synth.NO_PROXY_OPENER, "open", side_effect=fake_open):
                wp, dur, _chars, vid, preset = tts_synth.synth_and_align_clause(
                    "用 Claude 跑完全部测试，",
                    preset="chat",
                    speed=1.08,
                    cache_dir=td_p / "cache" if (td_p / "cache").mkdir() or True else td_p,
                    aligner=_FakeAligner(),
                    voice="host",
                    reg=reg,
                    asr_engine=_FakeAsr(),
                )
            self.assertTrue(wp.is_file())
            self.assertGreater(dur, 0.8)
            self.assertEqual(vid, "host")
            self.assertEqual(preset, "chat")
            # Attempt 1 used chat -> en_mispronounced -> Attempt 2 jumped IMMEDIATELY to mix (2 calls total, not 5!)
            self.assertEqual(requested_refs, ["ref_chat.wav", "ref_mix.wav"])
            # Attempt 2 ('mix') must preserve trailing continuation comma '，' and normalize 'SaaS' -> 'saas' in prompt_text!
            self.assertEqual(requested_texts, ["用 Claude 跑完全部测试，", "用 Claude 跑完全部测试，"])
            self.assertIn("做海外 saas 产品", requested_prompts[1])
            # Bilingual CJK+English clauses must leave Whisper on auto-detect (None), NOT forced 'zh'!
            self.assertEqual(seen_asr_langs, [None, None])

    def test_group_tts_single_whisper_pass_and_partial_salvage(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            cache_dir = td_p / "cache"
            cache_dir.mkdir()
            ref_chat = td_p / "ref_chat.wav"
            ref_chat.write_bytes(b"RIFF")
            reg = {
                "default_voice": "host",
                "voices": {
                    "host": {
                        "gpt_weights": "g.ckpt",
                        "sovits_weights": "s.pth",
                        "default_preset": "chat",
                        "presets": {
                            "chat": {"ref_audio_path": str(ref_chat), "prompt_text": "你好", "prompt_lang": "zh"},
                        },
                    }
                },
            }

            texts = ["第一句中文测试内容，", "第二句保持连贯语调，", "第三句平稳自然收尾。"]
            wav_bytes = _make_wav_bytes(dur_sec=4.8, sr=32000)

            class _FakeResp:
                def __enter__(self):
                    return self

                def __exit__(self, *_a):
                    return False

                def read(self):
                    return wav_bytes

            class _FakeAligner:
                def align(self, _path, text, language="Chinese"):
                    chars = [ch for ch in text if "\u4e00" <= ch <= "\u9fff"]
                    step = 4.4 / max(1, len(chars))
                    return _FakeAlignRes(
                        [{"text": ch, "start": 0.15 + i * step, "end": 0.15 + (i + 1) * step} for i, ch in enumerate(chars)]
                    )

            # Case A: Healthy 3-clause group -> Whisper called ONCE (not 3 times!) with language='zh'
            asr_calls_a: list[str | None] = []

            class _HealthyGroupAsr:
                def transcribe(self, _path, language=None):
                    asr_calls_a.append(language)
                    return _FakeAsrRes("第一句中文测试内容第二句保持连贯语调第三句平稳自然收尾")

            with mock.patch.object(tts_synth, "tts_server_lock", side_effect=lambda: mock.MagicMock()), mock.patch.object(
                tts_synth, "ensure_voice_weights_on_server"
            ), mock.patch.object(tts_synth.NO_PROXY_OPENER, "open", return_value=_FakeResp()), mock.patch.object(
                tts_synth.subprocess, "run", side_effect=AssertionError("Group synthesis should resample in memory without FFmpeg")
            ):
                res_a = tts_synth.synth_and_align_group(
                    texts, preset="chat", speed=1.08, cache_dir=cache_dir, aligner=_FakeAligner(), voice="host", reg=reg, asr_engine=_HealthyGroupAsr()
                )
            self.assertIsNotNone(res_a)
            self.assertEqual(len(res_a), 3)
            self.assertEqual(asr_calls_a, ["zh"], "Healthy 3-clause group must run Whisper exactly ONCE")

            # Case B: Localized failure on clause #2 -> partial-salvage preserves clauses #0 & #1 and repairs ONLY #2!
            cache_dir_b = td_p / "cache_b"
            cache_dir_b.mkdir()
            bisect_counter = {"n": 0}

            class _OneBadClauseAsr:
                def transcribe(self, _path, language=None):
                    bisect_counter["n"] += 1
                    idx = bisect_counter["n"]
                    if idx == 1:
                        return _FakeAsrRes("第一句中文测试内容第二句保持连贯语调")  # whole group drops clause #2
                    if idx == 2:
                        return _FakeAsrRes("第一句中文测试内容")  # clause 0 OK
                    if idx == 3:
                        return _FakeAsrRes("第二句保持连贯语调")  # clause 1 OK
                    return _FakeAsrRes("收")  # clause 2 bad!

            repaired_texts: list[str] = []
            repaired_wav = cache_dir_b / "clause_repaired_2.wav"
            sf.write(str(repaired_wav), np.full(int(1.2 * 48000), 0.15, dtype=np.float32), 48000, subtype="PCM_16")
            repaired_chars = [{"text": ch, "start": i * 0.1, "end": (i + 1) * 0.1} for i, ch in enumerate("第三句平稳自然收尾")]

            def fake_single_repair(t, *_a, **_kw):
                repaired_texts.append(t)
                return repaired_wav, 1.2, repaired_chars, "host", "chat"

            with mock.patch.object(tts_synth, "tts_server_lock", side_effect=lambda: mock.MagicMock()), mock.patch.object(
                tts_synth, "ensure_voice_weights_on_server"
            ), mock.patch.object(tts_synth.NO_PROXY_OPENER, "open", return_value=_FakeResp()), mock.patch.object(
                tts_synth, "synth_and_align_clause", side_effect=fake_single_repair
            ):
                res_b = tts_synth.synth_and_align_group(
                    texts, preset="chat", speed=1.08, cache_dir=cache_dir_b, aligner=_FakeAligner(), voice="host", reg=reg, asr_engine=_OneBadClauseAsr()
                )
            self.assertIsNotNone(res_b)
            self.assertEqual(len(res_b), 3)
            self.assertEqual(repaired_texts, ["第三句平稳自然收尾。"], "Only failing clause #2 should be re-synthesized")
            self.assertTrue(res_b[0][0].name.startswith("group_"))
            self.assertTrue(res_b[1][0].name.startswith("group_"))
            self.assertEqual(res_b[2][0], repaired_wav)

            # Subsequent call hits cached salvaged group without calling TTS again!
            with mock.patch.object(tts_synth.NO_PROXY_OPENER, "open", side_effect=AssertionError("Must hit group cache")):
                res_b_cached = tts_synth.synth_and_align_group(
                    texts, preset="chat", speed=1.08, cache_dir=cache_dir_b, aligner=_FakeAligner(), voice="host", reg=reg, asr_engine=None
                )
            self.assertIsNotNone(res_b_cached)
            self.assertEqual(len(res_b_cached), 3)

            # Case C: Bilingual group runs Whisper with language=None (auto-detect), normalizes prompt_text,
            # and partial-salvages ONLY the slurred English clause while keeping healthy coherent neighbors!
            cache_dir_c = td_p / "cache_c"
            cache_dir_c.mkdir()
            reg_mix = {
                "default_voice": "host",
                "voices": {
                    "host": {
                        "gpt_weights": "g.ckpt",
                        "sovits_weights": "s.pth",
                        "default_preset": "mix",
                        "presets": {
                            "mix": {
                                "ref_audio_path": str(ref_chat),
                                "prompt_text": "做海外 SaaS 产品的时候，先写好 Landing Page。",
                                "prompt_lang": "zh",
                            },
                        },
                    }
                },
            }
            bi_texts = ["录成数字 SOP 产品，", "再建同频社群聚人，", "用 Claude 跑通交付。"]
            bi_prompts: list[str] = []

            def fake_bi_open(req, timeout=180):
                bi_prompts.append(json.loads(req.data.decode("utf-8"))["prompt_text"])
                return _FakeResp()

            class _BiAligner:
                def align(self, _path, text, language="Chinese"):
                    toks = re.findall(r"[\u4e00-\u9fff]|[A-Za-z0-9]+", text)
                    step = 4.4 / max(1, len(toks))
                    return _FakeAlignRes(
                        [{"text": tok, "start": 0.15 + i * step, "end": 0.15 + (i + 1) * step} for i, tok in enumerate(toks)]
                    )

            bi_asr_langs: list[str | None] = []
            bi_turn = {"n": 0}

            class _BiGroupAsr:
                def transcribe(self, _path, language=None):
                    bi_asr_langs.append(language)
                    bi_turn["n"] += 1
                    if bi_turn["n"] == 1:
                        return _FakeAsrRes("录成数字 SOP 产品再建同频社群聚人用他跑通交付")  # Claude slurred!
                    if bi_turn["n"] == 2:
                        return _FakeAsrRes("录成数字 SOP 产品")
                    if bi_turn["n"] == 3:
                        return _FakeAsrRes("再建同频社群聚人")
                    return _FakeAsrRes("用他跑通交付")

            repaired_bi: list[str] = []
            repaired_bi_wav = cache_dir_c / "clause_repaired_bi.wav"
            sf.write(str(repaired_bi_wav), np.full(int(1.2 * 48000), 0.15, dtype=np.float32), 48000, subtype="PCM_16")
            repaired_bi_chars = [
                {"text": tok, "start": i * 0.12, "end": (i + 1) * 0.12}
                for i, tok in enumerate(["用", "Claude", "跑", "通", "交", "付"])
            ]

            def fake_bi_repair(t, *_a, **_kw):
                repaired_bi.append(t)
                return repaired_bi_wav, 1.2, repaired_bi_chars, "host", "mix"

            with mock.patch.object(tts_synth, "tts_server_lock", side_effect=lambda: mock.MagicMock()), mock.patch.object(
                tts_synth, "ensure_voice_weights_on_server"
            ), mock.patch.object(tts_synth.NO_PROXY_OPENER, "open", side_effect=fake_bi_open), mock.patch.object(
                tts_synth, "synth_and_align_clause", side_effect=fake_bi_repair
            ):
                res_c = tts_synth.synth_and_align_group(
                    bi_texts, preset="mix", speed=1.08, cache_dir=cache_dir_c, aligner=_BiAligner(), voice="host", reg=reg_mix, asr_engine=_BiGroupAsr()
                )
            self.assertIsNotNone(res_c)
            self.assertEqual(len(res_c), 3)
            self.assertIn("做海外 saas 产品", bi_prompts[0])
            # Whole-group bilingual check + bilingual clauses use None; pure-Chinese clause #1 uses 'zh'
            self.assertEqual(bi_asr_langs, [None, None, "zh", None])
            self.assertEqual(repaired_bi, ["用 Claude 跑通交付。"])
            self.assertTrue(res_c[0][0].name.startswith("group_"))
            self.assertTrue(res_c[1][0].name.startswith("group_"))
            self.assertEqual(res_c[2][0], repaired_bi_wav)

    def test_tail_token_truncation_guard_and_group_partial_salvage(self) -> None:
        sr = 48000
        t = np.linspace(0.0, 1.6, int(1.6 * sr), endpoint=False, dtype=np.float32)
        wav = (0.22 * np.sin(2.0 * np.pi * 240.0 * t)).astype(np.float32)

        # 1. Exact regression: zero-duration final spoken char ('纸': 1.52..1.52) is rejected
        clipped_chars = [
            {"text": "直", "start": 0.00, "end": 0.24},
            {"text": "接", "start": 0.24, "end": 0.48},
            {"text": "捅", "start": 0.48, "end": 0.64},
            {"text": "破", "start": 0.64, "end": 0.80},
            {"text": "了", "start": 0.80, "end": 0.96},
            {"text": "这", "start": 0.96, "end": 1.04},
            {"text": "层", "start": 1.04, "end": 1.20},
            {"text": "窗", "start": 1.20, "end": 1.44},
            {"text": "户", "start": 1.44, "end": 1.52},
            {"text": "纸", "start": 1.52, "end": 1.52},
        ]
        ok_clip, reason_clip = audio_guards.is_healthy_clause_audio(
            wav, sr, clipped_chars, n_units=10, expected_text="直接捅破了这层窗户纸。"
        )
        self.assertFalse(ok_clip)
        self.assertIn("tail_token_truncation", reason_clip)
        self.assertIn("'纸'", reason_clip)

        # Trailing punctuation token must not mask a clipped final spoken char
        ok_punct, reason_punct = audio_guards.is_healthy_clause_audio(
            wav,
            sr,
            clipped_chars + [{"text": "。", "start": 1.52, "end": 1.56}],
            n_units=10,
            expected_text="直接捅破了这层窗户纸。",
        )
        self.assertFalse(ok_punct)
        self.assertIn("tail_token_truncation", reason_punct)

        # 2. Healthy 80ms frame-quantized final char passes cleanly (zero false positives)
        healthy_chars = clipped_chars[:-1] + [{"text": "纸", "start": 1.44, "end": 1.52}]
        ok_good, reason_good = audio_guards.is_healthy_clause_audio(
            wav, sr, healthy_chars, n_units=10, expected_text="直接捅破了这层窗户纸。"
        )
        self.assertTrue(ok_good, reason_good)

        # 3. End-to-end group partial-salvage: Pass 1 rejects collapsed tail char in clause #0 without Whisper,
        # preserves healthy sibling clause #1, and re-synthesizes ONLY clause #0 via synth_and_align_clause
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            cache_dir = td_p / "cache"
            cache_dir.mkdir()
            ref_chat = td_p / "ref_chat.wav"
            ref_chat.write_bytes(b"RIFF")
            reg = {
                "default_voice": "host",
                "voices": {
                    "host": {
                        "gpt_weights": "g.ckpt",
                        "sovits_weights": "s.pth",
                        "default_preset": "chat",
                        "presets": {
                            "chat": {"ref_audio_path": str(ref_chat), "prompt_text": "你好", "prompt_lang": "zh"},
                        },
                    }
                },
            }
            texts = ["直接捅破了这层窗户纸。", "作者放了个狠判断，"]
            wav_bytes = _make_wav_bytes(dur_sec=3.6, sr=32000)

            class _FakeResp:
                def __enter__(self):
                    return self

                def __exit__(self, *_a):
                    return False

                def read(self):
                    return wav_bytes

            class _TailClippedGroupAligner:
                def align(self, _path, _text, language="Chinese"):
                    c0 = [
                        {"text": "直", "start": 0.10, "end": 0.28},
                        {"text": "接", "start": 0.28, "end": 0.46},
                        {"text": "捅", "start": 0.46, "end": 0.62},
                        {"text": "破", "start": 0.62, "end": 0.78},
                        {"text": "了", "start": 0.78, "end": 0.94},
                        {"text": "这", "start": 0.94, "end": 1.06},
                        {"text": "层", "start": 1.06, "end": 1.22},
                        {"text": "窗", "start": 1.22, "end": 1.40},
                        {"text": "户", "start": 1.40, "end": 1.52},
                        {"text": "纸", "start": 1.52, "end": 1.52},  # collapsed tail char!
                    ]
                    c1 = [
                        {"text": ch, "start": 1.80 + i * 0.18, "end": 1.80 + (i + 1) * 0.18}
                        for i, ch in enumerate("作者放了个狠判断")
                    ]
                    return _FakeAlignRes(c0 + c1)

            repaired_texts: list[str] = []
            repaired_wav = cache_dir / "clause_repaired_0.wav"
            sf.write(str(repaired_wav), wav, sr, subtype="PCM_16")
            repaired_chars = [
                {"text": ch, "start": i * 0.14, "end": (i + 1) * 0.14}
                for i, ch in enumerate("直接捅破了这层窗户纸")
            ]

            def fake_single_repair(raw_t, *_a, **_kw):
                repaired_texts.append(raw_t)
                return repaired_wav, 1.6, repaired_chars, "host", "chat"

            with mock.patch.object(tts_synth, "tts_server_lock", side_effect=lambda: mock.MagicMock()), mock.patch.object(
                tts_synth, "ensure_voice_weights_on_server"
            ), mock.patch.object(tts_synth.NO_PROXY_OPENER, "open", return_value=_FakeResp()), mock.patch.object(
                tts_synth, "synth_and_align_clause", side_effect=fake_single_repair
            ):
                res = tts_synth.synth_and_align_group(
                    texts,
                    preset="chat",
                    speed=1.08,
                    cache_dir=cache_dir,
                    aligner=_TailClippedGroupAligner(),
                    voice="host",
                    reg=reg,
                    asr_engine=None,
                )

            self.assertIsNotNone(res)
            self.assertEqual(len(res), 2)
            self.assertEqual(repaired_texts, ["直接捅破了这层窗户纸。"])
            self.assertEqual(res[0][0], repaired_wav)
            self.assertTrue(res[1][0].name.startswith("group_"))

            # 4. Stale cached group containing a collapsed tail char must be invalidated on reload
            g_meta_files = list(cache_dir.glob("group_*.json"))
            self.assertEqual(len(g_meta_files), 1)
            stale_meta = json.loads(g_meta_files[0].read_text(encoding="utf-8"))
            stale_meta["items"][0]["chars"][-1]["end"] = stale_meta["items"][0]["chars"][-1]["start"]
            g_meta_files[0].write_text(json.dumps(stale_meta, ensure_ascii=False), encoding="utf-8")

            repaired_texts.clear()
            with mock.patch.object(tts_synth, "tts_server_lock", side_effect=lambda: mock.MagicMock()), mock.patch.object(
                tts_synth, "ensure_voice_weights_on_server"
            ), mock.patch.object(tts_synth.NO_PROXY_OPENER, "open", return_value=_FakeResp()), mock.patch.object(
                tts_synth, "synth_and_align_clause", side_effect=fake_single_repair
            ):
                res_healed = tts_synth.synth_and_align_group(
                    texts,
                    preset="chat",
                    speed=1.08,
                    cache_dir=cache_dir,
                    aligner=_TailClippedGroupAligner(),
                    voice="host",
                    reg=reg,
                    asr_engine=None,
                )
            self.assertIsNotNone(res_healed)
            self.assertEqual(repaired_texts, ["直接捅破了这层窗户纸。"], "Stale tail-clipped group cache must self-heal")

    def test_real_capture_web_pipe_streaming_and_static_frame_reuse(self) -> None:
        if not vstudio.CHROME_PATH or not Path(vstudio.CHROME_PATH).is_file():
            self.skipTest("Local Chrome executable not found")
        if not Path(vstudio.FFMPEG).is_file():
            self.skipTest("Local FFmpeg executable not found")

        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            html_p = td_p / "demo.html"
            html_p.write_text(
                """<!doctype html><html><body style="margin:0;background:#262626;color:#f5f5f5;font-family:sans-serif;height:2400px;">
                <div style="padding:40px;"><h1 id="hdr">P0 Capture Verification</h1>
                <button id="btn" onclick="document.getElementById('hdr').textContent='Clicked!'">Click</button>
                <input id="rng" type="range" min="0" max="100" step="20" value="0"
                  oninput="document.getElementById('val').textContent=this.value"/>
                <span id="val">0</span></div></body></html>""",
                encoding="utf-8",
            )
            out_mp4 = td_p / "out_cap.mp4"
            spec_p = td_p / "spec.json"
            spec_p.write_text(
                json.dumps(
                    {
                        "url": html_p.as_uri(),
                        "output": str(out_mp4),
                        "durationSec": 2.5,
                        "fps": 30,
                        "deviceScaleFactor": 1,
                        "viewport": {"width": 1280, "height": 800},
                        "startScrollY": 0,
                        "endScrollY": 500,
                        "clickSelectors": [{"selector": "#btn", "atRatio": 0.25}],
                        "sliderActions": [{"selector": "#rng", "from": 0, "to": 100, "step": 20, "startRatio": 0.6, "endRatio": 0.85}],
                        "initialWaitMs": 100,
                        "networkIdleTimeoutMs": 500,
                    }
                ),
                encoding="utf-8",
            )
            res = subprocess.run(
                ["node", str(vstudio.CAPTURE_SCRIPT), "--spec", str(spec_p)],
                capture_output=True,
                text=True,
                check=True,
            )
            self.assertTrue(out_mp4.is_file())
            self.assertGreater(out_mp4.stat().st_size, 10000)
            self.assertIn("static reused", res.stdout)
            self.assertEqual(list(td_p.glob("*.part.*")), [], "Atomic temp MP4 must be cleaned up")

            ffprobe = str(Path(vstudio.FFMPEG).with_name("ffprobe"))
            if Path(ffprobe).is_file():
                probe = subprocess.run(
                    [
                        ffprobe, "-v", "error", "-select_streams", "v:0",
                        "-show_entries", "stream=width,height,r_frame_rate,nb_frames",
                        "-of", "csv=p=0", str(out_mp4),
                    ],
                    capture_output=True,
                    text=True,
                    check=True,
                ).stdout.strip()
                parts = [p for p in probe.split(",") if p]
                self.assertEqual(parts[0], "1280")
                self.assertEqual(parts[1], "800")
                self.assertEqual(parts[2], "30/1")
                self.assertEqual(int(parts[3]), 75)

    def test_real_capture_web_native_hidpi_4k_resolution_and_optional_downscale(self) -> None:
        if not vstudio.CHROME_PATH or not Path(vstudio.CHROME_PATH).is_file():
            self.skipTest("Local Chrome executable not found")
        if not Path(vstudio.FFMPEG).is_file():
            self.skipTest("Local FFmpeg executable not found")
        ffprobe = str(Path(vstudio.FFMPEG).with_name("ffprobe"))
        if not Path(ffprobe).is_file():
            self.skipTest("Local ffprobe executable not found")

        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            html_p = td_p / "hidpi.html"
            html_p.write_text(
                "<!doctype html><html><body style='margin:0;background:#262626;color:#f5f5f5;height:1600px;'><h1>HiDPI 4K</h1></body></html>",
                encoding="utf-8",
            )

            # 1. Default 4K HiDPI (dpr=1.5 on 1280x800 viewport) preserves native 1920x1200 @ 60fps
            hidpi_mp4 = td_p / "hidpi_1920x1200.mp4"
            hidpi_spec = td_p / "hidpi_spec.json"
            hidpi_spec.write_text(
                json.dumps(
                    {
                        "url": html_p.as_uri(),
                        "output": str(hidpi_mp4),
                        "durationSec": 1.0,
                        "fps": 60,
                        "deviceScaleFactor": 1.5,
                        "viewport": {"width": 1280, "height": 800},
                        "startScrollY": 0,
                        "endScrollY": 120,
                        "initialWaitMs": 50,
                        "networkIdleTimeoutMs": 300,
                    }
                ),
                encoding="utf-8",
            )
            res_hi = subprocess.run(
                ["node", str(vstudio.CAPTURE_SCRIPT), "--spec", str(hidpi_spec)],
                capture_output=True,
                text=True,
                check=True,
            )
            self.assertIn("1920x1200", res_hi.stdout)
            probe_hi = subprocess.run(
                [
                    ffprobe, "-v", "error", "-select_streams", "v:0",
                    "-show_entries", "stream=width,height,r_frame_rate",
                    "-of", "csv=p=0", str(hidpi_mp4),
                ],
                capture_output=True,
                text=True,
                check=True,
            ).stdout.strip().split(",")
            self.assertEqual(probe_hi[:3], ["1920", "1200", "60/1"])

            # 2. Explicit downscaleToViewport=True supersamples at 1.5x and downscales back to 1280x800
            down_mp4 = td_p / "downscaled_1280x800.mp4"
            down_spec = td_p / "down_spec.json"
            down_spec.write_text(
                json.dumps(
                    {
                        "url": html_p.as_uri(),
                        "output": str(down_mp4),
                        "durationSec": 1.0,
                        "fps": 30,
                        "deviceScaleFactor": 1.5,
                        "downscaleToViewport": True,
                        "viewport": {"width": 1280, "height": 800},
                        "startScrollY": 0,
                        "endScrollY": 0,
                        "initialWaitMs": 50,
                        "networkIdleTimeoutMs": 300,
                    }
                ),
                encoding="utf-8",
            )
            subprocess.run(
                ["node", str(vstudio.CAPTURE_SCRIPT), "--spec", str(down_spec)],
                capture_output=True,
                text=True,
                check=True,
            )
            probe_down = subprocess.run(
                [
                    ffprobe, "-v", "error", "-select_streams", "v:0",
                    "-show_entries", "stream=width,height,r_frame_rate",
                    "-of", "csv=p=0", str(down_mp4),
                ],
                capture_output=True,
                text=True,
                check=True,
            ).stdout.strip().split(",")
            self.assertEqual(probe_down[:3], ["1280", "800", "30/1"])

            # 3. Cache marker invalidation: legacy dpr=1.5 marker (without native_hidpi_v2 salt) misses once & upgrades
            cache_dir = td_p / "cache"
            cache_dir.mkdir()
            resolved_15 = {
                "url": html_p.as_uri(),
                "output": str(hidpi_mp4),
                "durationSec": 1.0,
                "fps": 60,
                "deviceScaleFactor": 1.5,
            }
            legacy_hash = vstudio.sha256_str(json.dumps(resolved_15, ensure_ascii=False, sort_keys=True, indent=2))
            (cache_dir / f"cap_{legacy_hash}.json").write_text("{}", encoding="utf-8")
            with mock.patch("vstudio.capture_runner.subprocess.run") as mock_sub:
                ran = capture_runner.run_capture_if_needed(resolved_15, hidpi_mp4, cache_dir, force_render=False)
                self.assertTrue(ran, "Legacy downscaled 1.5x cache must invalidate once for native HiDPI")
                self.assertEqual(mock_sub.call_count, 1)
                ran_again = capture_runner.run_capture_if_needed(resolved_15, hidpi_mp4, cache_dir, force_render=False)
                self.assertFalse(ran_again, "Upgraded native HiDPI marker must hit cache on subsequent runs")
                self.assertEqual(mock_sub.call_count, 1)

    def test_lpt_scheduler_straggler_and_single_chapter_frame_chunking(self) -> None:
        from vstudio import render_planner

        # Exact JS Math.round half-up parity with Root.tsx Studio16x9
        self.assertEqual(render_planner.compute_chapter_frame_count(10.0, 30), 300)
        self.assertEqual(render_planner.compute_chapter_frame_count(0.0, 30), 150)
        self.assertEqual(render_planner.split_frame_range(100, 2), [(0, 49), (50, 99)])
        self.assertEqual(render_planner.split_frame_range(101, 3), [(0, 33), (34, 67), (68, 100)])

        def _mk_jobs(durs: list[float]) -> list[dict]:
            return [
                {"c_num": i + 1, "spec_tag": "4k_60fps", "chap_mp4": Path(f"/tmp/ch{i+1:02d}.mp4"), "ch": {"chapterDurationSec": d}}
                for i, d in enumerate(durs)
            ]

        # 1. Multi-chapter with oversized straggler Ch05 (105.3s @ 60fps = 6318f) -> Ch05 splits into 2 chunks & LPT-sorted!
        jobs_multi = _mk_jobs([70.4, 65.3, 74.8, 57.7, 105.3, 54.7])
        tasks, workers, conc = render_planner.plan_render_tasks(
            jobs_multi, fps=60, render_scale=2, hardware_encoding=False, cpu_count=18
        )
        self.assertEqual(workers, 2)
        self.assertEqual(conc, "6")
        ch5_tasks = [t for t in tasks if t["c_num"] == 5]
        self.assertEqual(len(ch5_tasks), 2, "Disproportionately long Ch05 must split into 2 balanced chunks")
        self.assertEqual(ch5_tasks[0]["frame_range"][0], 0)
        self.assertEqual(ch5_tasks[0]["frame_range"][1] + 1, ch5_tasks[1]["frame_range"][0])
        self.assertEqual(ch5_tasks[1]["frame_range"][1], render_planner.compute_chapter_frame_count(105.3, 60) - 1)
        # Verify strictly non-increasing LPT frame order
        frame_counts = [t["task_frames"] for t in tasks]
        self.assertEqual(frame_counts, sorted(frame_counts, reverse=True))

        # 2. Single dirty long chapter -> automatically splits across 2 workers at 4K SW, or 3 workers with HW encoding!
        jobs_one = _mk_jobs([90.0])  # 5400 frames @ 60fps
        tasks_sw, workers_sw, _ = render_planner.plan_render_tasks(
            jobs_one, fps=60, render_scale=2, hardware_encoding=False, cpu_count=18
        )
        self.assertEqual(workers_sw, 2)
        self.assertEqual(len(tasks_sw), 2)

        tasks_hw, workers_hw, _ = render_planner.plan_render_tasks(
            jobs_one, fps=60, render_scale=2, hardware_encoding=True, cpu_count=18
        )
        self.assertEqual(workers_hw, 3)
        self.assertEqual(len(tasks_hw), 3)

        # 3. build_remotion_render_cmd emits --frames=start-end when frame_range is set
        cmd_chunk = exporter.build_remotion_render_cmd(
            remotion_bin=Path("/bin/remotion"),
            comp_id="Studio16x9",
            chap_mp4=Path("/tmp/chunk0.mp4"),
            export_pub_root=Path("/tmp/pub"),
            props_file=Path("/tmp/props.json"),
            chrome_path="",
            frame_range=(0, 1499),
            muted=True,
        )
        self.assertIn("--frames=0-1499", cmd_chunk)

        # 4. execute_render_tasks stitches split chunks via lossless concat & cleans chunk temps
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            out_mp4 = td_p / "ch01.mp4"
            job = {"c_num": 1, "spec_tag": "4k_60fps", "chap_mp4": out_mp4, "ch": {"chapterDurationSec": 90.0}}
            t_plan, w_plan, _ = render_planner.plan_render_tasks([job], fps=60, render_scale=2, cpu_count=18)

            seen_parts: list[Path] = []

            def _fake_render(_task: dict, out_p: Path) -> None:
                out_p.write_bytes(b"fake-h264-chunk")
                seen_parts.append(out_p)

            def _fake_ffmpeg(cmd, **_kw):
                Path(cmd[-1]).write_bytes(b"stitched-mp4")
                return subprocess.CompletedProcess(cmd, 0)

            with mock.patch.object(render_planner.subprocess, "run", side_effect=_fake_ffmpeg):
                render_planner.execute_render_tasks(
                    jobs_to_render=[job],
                    render_tasks=t_plan,
                    parallel_workers=w_plan,
                    slug="demo",
                    cache_dir=td_p,
                    ffmpeg_bin="ffmpeg",
                    run_task_fn=_fake_render,
                )
            self.assertEqual(len(seen_parts), 2)
            self.assertTrue(out_mp4.is_file())
            self.assertEqual(out_mp4.read_bytes(), b"stitched-mp4")
            for p in seen_parts:
                self.assertFalse(p.exists(), "Temporary chunk MP4 must be removed after lossless concat")

    def test_vectorized_waveform_and_sidecar_cache(self) -> None:
        from vstudio import chapter_builders as cb

        with tempfile.TemporaryDirectory() as td:
            cache_dir = Path(td) / ".vstudio_cache"
            cache_dir.mkdir(parents=True)
            wav_p = cache_dir / "chap_01_abc123.wav"
            sr = 48000
            t = np.linspace(0.0, 2.0, 2 * sr, endpoint=False, dtype=np.float32)
            tone = (0.25 * np.sin(2.0 * np.pi * 320.0 * t) + 0.12 * np.sin(2.0 * np.pi * 1100.0 * t)).astype(np.float32)
            sf.write(str(wav_p), tone, sr, subtype="PCM_16")

            wf = cb.compute_voice_waveform_frames(str(wav_p), fps=30, n_bars=16)
            self.assertEqual(len(wf), 60)
            self.assertEqual(len(wf[0]), 16)
            self.assertGreater(max(wf[30]), 0.3)
            self.assertTrue(all(0.0 <= v <= 1.0 for row in wf for v in row))

            # Second call hits sidecar cache without re-reading WAV
            with mock.patch.object(cb.sf, "read", side_effect=AssertionError("Must hit waveform sidecar cache")):
                wf_cached = cb.compute_voice_waveform_frames(str(wav_p), fps=30, n_bars=16)
            self.assertEqual(wf_cached, wf)


if __name__ == "__main__":
    unittest.main()
