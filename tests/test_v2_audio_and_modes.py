"""Regression tests for video-studio v2.0 capabilities:
- Independent pause_scale (keeping speed_factor=1.0 for English shadow-learning)
- English contrast-pivot pauses
- Named SFX resolution, cue parsing, and riser end-alignment
- Continuous voice-ducked BGM with twist mute_scenes drops
- New Remotion modes: chapter_card (flash_stamp), spotlight_window_tour (full_bleed_evidence, dual_phone_compare)
- secondaryImageFile asset discovery & staging
"""

import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import build_video as bv  # noqa: E402
from vstudio import audio_fx  # noqa: E402
from vstudio.project_discovery import MEDIA_FIELD_KEYS  # noqa: E402
from vstudio.schema_validator import validate_scene_data_schema  # noqa: E402
from vstudio.tts_synth import compute_semantic_pause_ms  # noqa: E402


class TestV2AudioAndModes(unittest.TestCase):
    def test_pause_scale_and_english_contrast_pivots(self) -> None:
        p_norm = compute_semantic_pause_ms(
            tts_txt="Revenue reached seventy-eight thousand dollars.",
            next_tts_txt="Most people assumed it was pure recurring software.",
            is_scene_end=False,
            is_chapter_end=False,
            speed_factor=1.0,
            pause_scale=1.0,
        )
        p_tight = compute_semantic_pause_ms(
            tts_txt="Revenue reached seventy-eight thousand dollars.",
            next_tts_txt="Most people assumed it was pure recurring software.",
            is_scene_end=False,
            is_chapter_end=False,
            speed_factor=1.0,
            pause_scale=0.55,
        )
        self.assertLess(p_tight, p_norm)
        self.assertAlmostEqual(p_tight / float(p_norm), 0.55, delta=0.05)

        # English contrast pivot should expand pause vs ordinary comma continuation
        p_comma = compute_semantic_pause_ms(
            tts_txt="On the surface, everything looks great,",
            next_tts_txt="and the dashboard charts climb steadily.",
            is_scene_end=False,
            is_chapter_end=False,
            speed_factor=1.0,
            pause_scale=1.0,
        )
        p_pivot = compute_semantic_pause_ms(
            tts_txt="On the surface, everything looks great,",
            next_tts_txt="Yet monthly recurring revenue is only five thousand.",
            is_scene_end=False,
            is_chapter_end=False,
            speed_factor=1.0,
            pause_scale=1.0,
        )
        self.assertGreater(p_pivot, p_comma)

        # Cascade precedence: scene > chapter > project, clamped to 0.25..2.0
        self.assertEqual(audio_fx.resolve_pause_scale({"pause_scale": 0.6}), 0.6)
        self.assertEqual(audio_fx.resolve_pause_scale({"pause_scale": 0.6}, {"pause_scale": 0.8}), 0.8)
        self.assertEqual(
            audio_fx.resolve_pause_scale({"pause_scale": 0.6}, {"pause_scale": 0.8}, {"pause_scale": 0.45}),
            0.45,
        )
        self.assertEqual(audio_fx.resolve_pause_scale({"pause_scale": 0.05}), 0.25)
        self.assertEqual(audio_fx.resolve_pause_scale({"pause_scale": 9.9}), 2.0)

    def test_dry_preview_honors_pause_scale(self) -> None:
        base_proj = {
            "slug": "pause_scale_test",
            "title": "Pause Scale Test",
            "fps": 30,
            "speed_factor": 1.0,
            "chapters": [
                {
                    "title": "Ch 1",
                    "scenes": [
                        {
                            "id": "s1",
                            "primitive": "chapter_card",
                            "clauses": [
                                {"text": "First spoken clause here."},
                                {"text": "Second spoken clause right after."},
                                {"text": "Third clause to wrap the scene."},
                            ],
                            "data": {"mode": "flash_stamp", "eyebrow": "CHAPTER 01", "headline": "The Hook"},
                        },
                        {
                            "id": "s2",
                            "primitive": "spotlight_window_tour",
                            "clauses": [
                                {"text": "Now look closely at the real revenue screen."},
                                {"text": "Notice the huge gap right in the middle."},
                            ],
                            "data": {"mode": "full_bleed_evidence", "heroText": "Evidence"},
                        },
                    ],
                }
            ],
        }
        p_norm = copy.deepcopy(base_proj)
        p_norm["pause_scale"] = 1.0
        p_tight = copy.deepcopy(base_proj)
        p_tight["pause_scale"] = 0.45

        ch_norm = bv.build_chapters_dry_preview_mode(p_norm, speed_default=1.0, fps=30)
        ch_tight = bv.build_chapters_dry_preview_mode(p_tight, speed_default=1.0, fps=30)
        self.assertLess(ch_tight[0]["chapterDurationSec"], ch_norm[0]["chapterDurationSec"])

    def test_sfx_cue_parsing_and_file_resolution(self) -> None:
        # Disable cues
        self.assertIsNone(audio_fx.parse_sfx_cue(False, "warm_pop"))
        self.assertIsNone(audio_fx.parse_sfx_cue("none", "warm_pop"))
        self.assertIsNone(audio_fx.parse_sfx_cue("off", "warm_pop"))

        # String riser defaults to align="end"
        kind, gain, off, align = audio_fx.parse_sfx_cue("riser", "soft_transition", -14.0)
        self.assertEqual(kind, "riser")
        self.assertEqual(gain, -14.0)
        self.assertEqual(align, "end")
        self.assertEqual(off, 0.0)

        # Dict cue preserves overrides
        kind2, gain2, off2, align2 = audio_fx.parse_sfx_cue(
            {"name": "impact-bass-1", "gain_db": -10.5, "offset_sec": 0.12, "align": "start"},
            "soft_transition",
        )
        self.assertEqual((kind2, gain2, off2, align2), ("impact-bass-1", -10.5, 0.12, "start"))

        # Local project custom SFX file resolution + audio synthesis
        sr = 48000
        with tempfile.TemporaryDirectory() as td:
            proj_dir = Path(td)
            sfx_dir = proj_dir / "assets" / "sfx"
            sfx_dir.mkdir(parents=True)
            t = np.linspace(0, 0.18, int(sr * 0.18), endpoint=False, dtype=np.float32)
            tone = 0.25 * np.sin(2 * np.pi * 440.0 * t).astype(np.float32)
            sf.write(str(sfx_dir / "custom_ping.wav"), tone, sr, subtype="PCM_16")

            resolved = audio_fx.resolve_sfx_file("custom_ping", proj_dir=proj_dir)
            self.assertIsNotNone(resolved)
            self.assertEqual(resolved.name, "custom_ping.wav")

            loaded = audio_fx.make_warm_sfx("custom_ping", sr=sr, proj_dir=proj_dir, gain_db=-12.0)
            self.assertGreater(len(loaded), int(0.1 * sr))
            self.assertGreater(float(np.sqrt(np.mean(loaded * loaded))), 0.01)

        # Synthetic fallback still works for legacy built-in names
        pop = audio_fx.make_warm_sfx("warm_pop", sr=sr)
        self.assertGreater(len(pop), 1000)

    def test_ducked_bgm_sidechain_and_mute_scenes(self) -> None:
        sr = 48000
        total_sec = 6.0
        n_total = int(total_sec * sr)
        t = np.arange(n_total, dtype=np.float32) / sr

        # Speech active in [0.5s..2.0s], silent gap in [2.3s..3.7s], muted scene in [4.0s..6.0s]
        voice = np.zeros(n_total, dtype=np.float32)
        voice[int(0.5 * sr) : int(2.0 * sr)] = 0.25 * np.sin(2 * np.pi * 220.0 * t[int(0.5 * sr) : int(2.0 * sr)])

        scenes_payload = [
            {"id": "s_intro", "start": 0.0, "end": 4.0},
            {"id": "s_twist", "start": 4.0, "end": 6.0},
        ]

        with tempfile.TemporaryDirectory() as td:
            proj_dir = Path(td)
            bgm_wav = proj_dir / "assets" / "bgm" / "bed.wav"
            bgm_wav.parent.mkdir(parents=True)
            # 2-second loopable synth bed so looping + offset is exercised
            t_b = np.arange(int(2.0 * sr), dtype=np.float32) / sr
            bed = (0.3 * np.sin(2 * np.pi * 180.0 * t_b)).astype(np.float32)
            sf.write(str(bgm_wav), bed, sr, subtype="PCM_16")

            bgm_cfg = {
                "file": "assets/bgm/bed.wav",
                "gain_db": -18.0,
                "duck_db": -9.0,
                "mute_scenes": ["s_twist"],
                "mute_lead_sec": 0.05,
                "fade_in_sec": 0.1,
                "fade_out_sec": 0.1,
            }
            bgm_out = audio_fx.render_ducked_bgm_track(
                voice_mono=voice,
                bgm_cfg=bgm_cfg,
                chapter_start_sec=1.5,
                scenes_payload=scenes_payload,
                sr=sr,
                proj_dir=proj_dir,
                is_first_chapter=True,
                is_last_chapter=True,
            )
            self.assertIsNotNone(bgm_out)
            assert bgm_out is not None
            self.assertEqual(len(bgm_out), n_total)

            rms_speech = float(np.sqrt(np.mean(bgm_out[int(0.9 * sr) : int(1.8 * sr)] ** 2)))
            rms_gap = float(np.sqrt(np.mean(bgm_out[int(2.7 * sr) : int(3.5 * sr)] ** 2)))
            rms_muted = float(np.sqrt(np.mean(bgm_out[int(4.2 * sr) : int(5.8 * sr)] ** 2)))

            self.assertGreater(rms_gap, rms_speech * 1.8)
            self.assertLess(rms_muted, 1e-6)

            # Fingerprint changes when mute_scenes changes
            fp1 = audio_fx.bgm_cache_fingerprint(bgm_cfg, proj_dir)
            bgm_cfg2 = dict(bgm_cfg, mute_scenes=[])
            fp2 = audio_fx.bgm_cache_fingerprint(bgm_cfg2, proj_dir)
            self.assertIsNotNone(fp1)
            self.assertNotEqual(fp1, fp2)

            # Long narrative scene (e.g. 26s twist scene) must cap BGM drop at 3.5s by default — never a 26s blackout!
            long_total_sec = 26.0
            long_n = int(long_total_sec * sr)
            long_voice = np.zeros(long_n, dtype=np.float32)
            long_scenes = [{"id": "ch3_s1", "start": 0.0, "end": 26.0}]
            bgm_long = audio_fx.render_ducked_bgm_track(
                voice_mono=long_voice,
                bgm_cfg=dict(bgm_cfg, mute_scenes=["ch3_s1"], mute_lead_sec=0.85),
                chapter_start_sec=0.0,
                scenes_payload=long_scenes,
                sr=sr,
                proj_dir=proj_dir,
                is_first_chapter=False,
                is_last_chapter=False,
            )
            assert bgm_long is not None
            rms_opening_drop = float(np.sqrt(np.mean(bgm_long[int(0.2 * sr) : int(3.2 * sr)] ** 2)))
            rms_restored_body = float(np.sqrt(np.mean(bgm_long[int(5.5 * sr) : int(24.0 * sr)] ** 2)))
            self.assertLess(rms_opening_drop, 1e-6)
            self.assertGreater(rms_restored_body, 0.01)

            # Explicit mute_max_sec=0 still honors intentional full-scene silence
            bgm_full_mute = audio_fx.render_ducked_bgm_track(
                voice_mono=long_voice,
                bgm_cfg=dict(bgm_cfg, mute_scenes=["ch3_s1"], mute_max_sec=0),
                chapter_start_sec=0.0,
                scenes_payload=long_scenes,
                sr=sr,
                proj_dir=proj_dir,
                is_first_chapter=False,
                is_last_chapter=False,
            )
            assert bgm_full_mute is not None
            self.assertLess(float(np.sqrt(np.mean(bgm_full_mute[int(5.5 * sr) : int(24.0 * sr)] ** 2))), 1e-6)

            # Linter warns when mute_scenes targets a multi-clause narrative scene
            lint_proj = {
                "slug": "bgm_long_mute_test",
                "title": "Test",
                "bgm": {"file": "assets/bgm/bed.wav", "mute_scenes": ["ch3_s1"]},
                "chapters": [
                    {
                        "title": "Twist",
                        "scenes": [
                            {
                                "id": "ch3_s1",
                                "primitive": "live_web_showcase",
                                "clauses": ["First beat,", "Second beat,", "Third beat."],
                                "data": {"videoFile": "assets/bgm/bed.wav"},
                            }
                        ],
                    }
                ],
            }
            from vstudio import linter
            lint_warns = linter.lint_project(lint_proj, proj_dir=proj_dir)
            self.assertTrue(any("[BGM Long-Scene Mute]" in w for w in lint_warns), lint_warns)

    def test_v2_scene_schemas_and_secondary_media_discovery(self) -> None:
        # 1. chapter_card flash_stamp
        self.assertEqual(
            validate_scene_data_schema(
                "ch1_stamp",
                "chapter_card",
                {"mode": "flash_stamp", "eyebrow": "CHAPTER 02", "headline": "The Scissors Gap", "subheadline": "$17.4k vs $5.2k"},
            ),
            [],
        )
        bad_cc = validate_scene_data_schema("ch1_bad", "chapter_card", {"mode": "nonexistent_mode", "headline": "Bad"})
        self.assertTrue(len(bad_cc) > 0)

        # 2. spotlight_window_tour full_bleed_evidence
        self.assertEqual(
            validate_scene_data_schema(
                "fb1",
                "spotlight_window_tour",
                {
                    "mode": "full_bleed_evidence",
                    "fullBleed": True,
                    "objectFit": "contain",
                    "imageFile": "assets/shared/trustmrr.png",
                    "focusBox": {"xPct": 10, "yPct": 20, "wPct": 40, "hPct": 25},
                    "callout": {"badge": "VERIFIED", "title": "30-Day Revenue", "bigMetric": "$17,380", "tone": "amber"},
                },
            ),
            [],
        )

        # 3. spotlight_window_tour dual_phone_compare
        self.assertEqual(
            validate_scene_data_schema(
                "dp1",
                "spotlight_window_tour",
                {
                    "mode": "dual_phone_compare",
                    "imageFile": "assets/shared/tp_ui.png",
                    "secondaryImageFile": "assets/shared/tb_ui.png",
                    "leftLabel": "TonePerfect",
                    "rightLabel": "Tonebird",
                    "leftTag": "Cloud API",
                    "rightTag": "On-Device",
                    "leftTone": "coral",
                    "rightTone": "emerald",
                    "vsLabel": "VS",
                    "clauseFocus": [0, 1],
                },
            ),
            [],
        )
        bad_sw = validate_scene_data_schema("sw_bad", "spotlight_window_tour", {"mode": "bad_mode"})
        self.assertTrue(len(bad_sw) > 0)

        # 4. secondaryImageFile is registered in media discovery
        self.assertIn("secondaryImageFile", MEDIA_FIELD_KEYS)

        # 5. chapter FX hash changes when pause_scale or sfx changes
        base_kwargs = dict(
            proj={"pause_scale": 1.0},
            ch={},
            scenes_in=[{"id": "s1", "primitive": "chapter_card", "sfx": "whoosh-short", "clauses": [{"text": "Hi"}]}],
            scenes_payload=[{"id": "s1", "clauses": [{"ttsText": "Hi", "start": 0.0, "end": 0.5}]}],
            reg={"voices": {}},
            default_voice="english",
            fps=30,
            speed_default=1.0,
            enable_ambient_bed=False,
            enable_group_tts=True,
            bgm_fp=None,
            ch_start_sec_est=0.0,
            default_sfx_gain_db=None,
            proj_dir=None,
            resolve_clause_pause_fn=lambda _: None,
        )
        h1 = json.dumps(audio_fx.build_chapter_fx_hash_payload(**base_kwargs), sort_keys=True)
        kw2 = copy.deepcopy(base_kwargs)
        kw2["proj"]["pause_scale"] = 0.55
        h2 = json.dumps(audio_fx.build_chapter_fx_hash_payload(**kw2), sort_keys=True)
        self.assertNotEqual(h1, h2)

    def test_banned_sfx_hard_blocked_in_linter_and_mixer(self) -> None:
        # Clean whitelisted cues and safe basenames (even inside directories mentioning 'error' or 'static') pass
        for ok_cue in (
            None,
            False,
            True,
            "none",
            "off",
            "whoosh-short",
            "whoosh",
            "whoosh-cinematic",
            "impact-bass-1",
            "impact-bass-2",
            "riser",
            "click-soft",
            "click",
            "pop",
            "ping",
            "chime",
            "sparkle",
            "notification",
            "key-press",
            "typing",
            "warm_pop",
            "soft_transition",
            {"name": "click-soft", "gain_db": -18},
            "/tmp/error_handling_static_site/assets/sfx/custom_ping.wav",
        ):
            self.assertIsNone(audio_fx.find_banned_sfx_reason(ok_cue), f"Unexpected ban for {ok_cue!r}")

        # Harsh static / glitch / white-noise / error-buzzer cues are blocked
        for bad_cue in (
            "glitch-1",
            "glitch-2",
            "glitch-3",
            "glitch",
            "error",
            "error.mp3",
            "electric-static",
            "white_noise_burst.wav",
            "assets/sfx/retro_buzzer.mp3",
            {"name": "glitch-2", "gain_db": -16},
            {"file": "assets/sfx/harsh_static.wav"},
            "alarm",
            "siren",
            "screech",
            "zap",
        ):
            self.assertIsNotNone(audio_fx.find_banned_sfx_reason(bad_cue), f"Expected ban for {bad_cue!r}")

        # Runtime mixer defense-in-depth rejects banned cues directly
        with self.assertRaises(ValueError) as ctx_mix:
            audio_fx.make_warm_sfx("glitch-1", sr=48000)
        self.assertIn("Banned SFX", str(ctx_mix.exception))

        with self.assertRaises(ValueError) as ctx_err:
            audio_fx.make_warm_sfx("error", sr=48000)
        self.assertIn("Banned SFX", str(ctx_err.exception))

        # lint_project hard-fails and aggregates both scene-level and clause-level banned SFX violations
        bad_proj = {
            "slug": "sfx_hygiene_test",
            "title": "SFX Hygiene Test",
            "fps": 30,
            "chapters": [
                {
                    "title": "Ch 1",
                    "scenes": [
                        {
                            "id": "ch1_s1",
                            "primitive": "chapter_card",
                            "sfx": "glitch-1",
                            "clauses": [
                                {"text": "First clause.", "sfx": {"name": "error", "gain_db": -16}},
                                {"text": "Second clause.", "sfx": "click-soft"},
                            ],
                            "data": {"mode": "flash_stamp", "eyebrow": "CH 01", "headline": "Test"},
                        }
                    ],
                }
            ],
        }
        with self.assertRaises(ValueError) as ctx_lint:
            bv.lint_project(bad_proj)
        msg = str(ctx_lint.exception)
        self.assertIn("ch1_s1", msg)
        self.assertIn("glitch-1", msg)
        self.assertIn("clause #1", msg)
        self.assertIn("error", msg)

        # Fixing to whitelisted cues passes lint cleanly
        bad_proj["chapters"][0]["scenes"][0]["sfx"] = "whoosh-short"
        bad_proj["chapters"][0]["scenes"][0]["clauses"][0]["sfx"] = "click-soft"
        warnings = bv.lint_project(bad_proj)
        self.assertIsInstance(warnings, list)

    def test_multimode_spotlight_adjacent_and_evidence_ratio_audit(self) -> None:
        # Adjacent spotlight_window_tour with distinct modes (full_bleed_evidence -> dual_phone_compare)
        # and distinct media files must NOT emit [Anti-Fatigue] warning.
        proj_ok = {
            "slug": "ev_ratio_ok",
            "title": "Evidence Ratio OK",
            "fps": 30,
            "chapters": [
                {
                    "title": "Ch 1",
                    "scenes": [
                        {
                            "id": "ch1_s1",
                            "primitive": "spotlight_window_tour",
                            "clauses": [{"text": "Look at this full bleed screenshot evidence right now."}],
                            "data": {"mode": "full_bleed_evidence", "imageFile": "./assets/shared/hero.png"},
                        },
                        {
                            "id": "ch1_s2",
                            "primitive": "spotlight_window_tour",
                            "clauses": [{"text": "Now compare both iOS apps side by side on screen."}],
                            "data": {
                                "mode": "dual_phone_compare",
                                "imageFile": "./assets/shared/app_a.jpg",
                                "secondaryImageFile": "./assets/shared/app_b.jpg",
                            },
                        },
                        {
                            "id": "ch1_s3",
                            "primitive": "live_web_showcase",
                            "clauses": [{"text": "Watch the live pricing page scroll at sixty frames."}],
                            "data": {"mode": "full_bleed", "videoFile": "./assets/en/cap_pricing.mp4"},
                        },
                        {
                            "id": "ch1_s4",
                            "primitive": "flow_3node",
                            "clauses": [{"text": "Three steps turn free traffic into annual buyers."}],
                            "data": {"nodes": [{"title": "Traffic"}, {"title": "Trial"}, {"title": "Annual"}]},
                        },
                    ],
                }
            ],
        }
        warns_ok = bv.lint_project(copy.deepcopy(proj_ok))
        self.assertFalse(any("[Anti-Fatigue]" in w for w in warns_ok), f"Unexpected Anti-Fatigue: {warns_ok}")
        self.assertFalse(any("[Evidence Ratio]" in w for w in warns_ok), f"Unexpected Evidence Ratio: {warns_ok}")
        self.assertFalse(any("[Abstract Fatigue]" in w for w in warns_ok), f"Unexpected Abstract Fatigue: {warns_ok}")

        rep = bv.audit_evidence_ratio(proj_ok)
        self.assertGreater(rep["overall_ratio"], 0.70)
        self.assertEqual(rep["consecutive_abstract_runs"], [])

        # Repeating the SAME mode on adjacent spotlight_window_tour MUST still warn
        proj_same_mode = copy.deepcopy(proj_ok)
        proj_same_mode["chapters"][0]["scenes"][1]["data"] = {
            "mode": "full_bleed_evidence",
            "imageFile": "./assets/shared/other.png",
        }
        warns_same = bv.lint_project(proj_same_mode)
        self.assertTrue(any("[Anti-Fatigue]" in w and "ch1_s2" in w for w in warns_same), f"Expected Anti-Fatigue: {warns_same}")

        # Consecutive abstract cards & low evidence ratio MUST trigger [Abstract Fatigue] & [Evidence Ratio]
        proj_ppt = {
            "slug": "ev_ratio_ppt",
            "title": "Too Much PPT",
            "fps": 30,
            "chapters": [
                {
                    "title": "Ch 1",
                    "scenes": [
                        {
                            "id": "ch1_s1",
                            "primitive": "spotlight_window_tour",
                            "clauses": [{"text": "Quick screenshot."}],
                            "data": {"mode": "full_bleed_evidence", "imageFile": "./assets/shared/a.png"},
                        },
                        {
                            "id": "ch1_s2",
                            "primitive": "matrix_compare",
                            "clauses": [{"text": "Long abstract comparison text explaining ten points without real screenshots at all."}],
                            "data": {"leftTitle": "Old", "rightTitle": "New", "rows": [{"left": "Slow", "right": "Fast"}]},
                        },
                        {
                            "id": "ch1_s3",
                            "primitive": "binary_decision_tree",
                            "clauses": [{"text": "Another long abstract card right after the first card causing pure slide fatigue."}],
                            "data": {"question": "Build?", "yesLabel": "Yes", "noLabel": "No"},
                        },
                        {
                            "id": "ch1_s4",
                            "primitive": "flow_3node",
                            "clauses": [{"text": "Third consecutive abstract slide with zero real visual evidence."}],
                            "data": {"nodes": [{"title": "A"}, {"title": "B"}, {"title": "C"}]},
                        },
                    ],
                }
            ],
        }
        warns_ppt = bv.lint_project(copy.deepcopy(proj_ppt))
        self.assertTrue(any("[Evidence Ratio]" in w for w in warns_ppt), f"Expected Evidence Ratio warn: {warns_ppt}")
        self.assertTrue(any("[Abstract Fatigue]" in w and "ch1_s2 -> ch1_s3 -> ch1_s4" in w for w in warns_ppt), f"Expected Abstract Fatigue: {warns_ppt}")

    def test_deterministic_stage2_handoff_generator(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            out_en = root / "video_output_en"
            out_en.mkdir(parents=True)
            shared = root / "assets" / "shared"
            shared.mkdir(parents=True)

            (shared / "MANIFEST.md").write_text(
                "| file | note |\n| `hero_cover.png` | 推荐封面底图 |\n| `dual_a.jpg` | cover candidate |\n",
                encoding="utf-8",
            )
            (out_en / "demo_en_script_review.md").write_text(
                "# 分镜与双轨台词核对单 · Demo\n"
                "- **总计**: `2` 章 · `3` 幕 · 总时长 `01:12` (`72.4s`)\n\n"
                "## Ch01 · 01 · Hook (`30.0s`)\n"
                "### #01 · `ch1_s1` · `spotlight_window_tour` (`18.0s` · 00:00–00:18)\n"
                "### #02 · `ch1_s2` · `live_web_showcase` (`12.0s` · 00:18–00:30)\n\n"
                "## Ch02 · 02 · Payoff (`42.4s`)\n"
                "### #03 · `ch2_s1` · `spotlight_window_tour` (`42.4s` · 00:30–01:12)\n",
                encoding="utf-8",
            )
            proj = {
                "slug": "demo_en",
                "title": "Demo Product Teardown",
                "default_voice": "english",
                "speed_factor": 1.0,
                "pause_scale": 0.55,
                "show_subtitles": False,
                "sfx_gain_db": -16,
                "chapters": [
                    {
                        "title": "01 · Hook",
                        "scenes": [
                            {
                                "id": "ch1_s1",
                                "primitive": "spotlight_window_tour",
                                "sfx": "impact-bass-1",
                                "clauses": [
                                    {
                                        "display_text": "FinchCare beats VC giants.",
                                        "tts_text": "Finch Care beats V C giants.",
                                        "zh_text": "FinchCare 打赢了风投巨头。",
                                    }
                                ],
                                "data": {"mode": "full_bleed_evidence", "videoFile": "./assets/en/hf_ch1_s1_cold_open.mp4"},
                            },
                            {
                                "id": "ch1_s2",
                                "primitive": "live_web_showcase",
                                "clauses": [{"text": "Watch the live pricing page.", "zh_text": "看实时定价页。"}],
                                "data": {"mode": "full_bleed", "videoFile": "./assets/en/cap_pricing.mp4"},
                            },
                        ],
                    },
                    {
                        "title": "02 · Payoff",
                        "scenes": [
                            {
                                "id": "ch2_s1",
                                "primitive": "spotlight_window_tour",
                                "sfx": "whoosh-short",
                                "clauses": [
                                    {"text": "Would you build calm or chase hype?", "zh_text": "你会做克制产品还是追风口？"}
                                ],
                                "data": {"mode": "full_bleed_evidence", "imageFile": "./assets/shared/hero_cover.png"},
                            }
                        ],
                    },
                ],
            }
            proj_path = root / "video_project_en.json"
            proj_path.write_text(json.dumps(proj, ensure_ascii=False, indent=2), encoding="utf-8")

            ho_path = bv.write_stage2_handoff(proj_path=proj_path, out_dir=out_en)
            self.assertTrue(ho_path.is_file())
            md = ho_path.read_text(encoding="utf-8")
            self.assertIn("`01:12`", md)
            self.assertIn("`00:00`", md)
            self.assertIn("`00:30`", md)
            self.assertIn("./assets/en/cap_pricing.mp4", md)
            self.assertIn("./assets/en/hf_ch1_s1_cold_open.mp4", md)
            self.assertIn("FinchCare beats VC giants.", md)
            self.assertIn("Finch Care beats V C giants.", md)
            self.assertIn("./assets/shared/hero_cover.png", md)
            self.assertIn("Would you build calm or chase hype?", md)
            self.assertIn("./sources/", md)

    def test_handoff_extracts_ranked_cover_section_without_per_row_keyword(self) -> None:
        from vstudio.handoff import _extract_manifest_cover_candidates

        with tempfile.TemporaryDirectory() as td:
            manifest = Path(td) / "MANIFEST.md"
            manifest.write_text(
                "# Assets\n"
                "> Contact sheet `/tmp/demo_contact_sheet_01.jpg` inspected.\n\n"
                "## 一、 首选封面底图候选（3~5 张）\n"
                "| 优先级 | 文件路径 | 用法 |\n"
                "| :---: | :--- | :--- |\n"
                "| #1 | `./assets/shared/a.png` | 主锚点 |\n"
                "| #2 | `./assets/shared/b.png` | 冲突对照（无关键词行） |\n"
                "| #3 | `./assets/shared/c.png` | 配合 `./assets/shared/secondary.png` 拼图 |\n"
                "| #4 | `d.jpg` | 人物实景 |\n\n"
                "---\n\n"
                "## 二、 其他截图\n"
                "| `other.png` | 普通实证 |\n",
                encoding="utf-8",
            )
            cands = _extract_manifest_cover_candidates(manifest, limit=5)
            self.assertEqual(
                cands,
                [
                    "./assets/shared/a.png",
                    "./assets/shared/b.png",
                    "./assets/shared/c.png",
                    "./assets/shared/d.jpg",
                ],
            )

    def test_bgm_cli_flags_mutual_exclusion_hygiene_and_summary(self) -> None:
        from vstudio import bgm_library, exporter

        parser = exporter.build_exporter_arg_parser()
        parsed = parser.parse_args(
            [
                "--project", "demo.json",
                "--out-dir", "video_output",
                "--bgm", "mixkit_close_up_minimal.mp3",
                "--bgm-gain-db", "-25.5",
                "--bgm-duck-db", "-8.5",
            ]
        )
        self.assertEqual(parsed.bgm, "mixkit_close_up_minimal.mp3")
        self.assertFalse(parsed.no_bgm)
        self.assertEqual(parsed.bgm_gain_db, -25.5)
        self.assertEqual(parsed.bgm_duck_db, -8.5)

        # Mutual exclusion: --bgm and --no-bgm together must raise ValueError
        proj = {"bgm": {"enabled": True, "file": "orig.mp3", "mute_scenes": ["ch1_s1"]}}
        with self.assertRaises(ValueError) as ctx_mutex:
            bgm_library.apply_cli_bgm_overrides(proj, bgm="other.mp3", no_bgm=True)
        self.assertIn("--bgm", str(ctx_mutex.exception))
        self.assertIn("--no-bgm", str(ctx_mutex.exception))

        # --no-bgm clears bgm in-memory
        p_off = copy.deepcopy(proj)
        bgm_library.apply_cli_bgm_overrides(p_off, no_bgm=True)
        self.assertIsNone(p_off["bgm"])

        # --bgm + clamped --bgm-gain-db (-48..-12) + clamped --bgm-duck-db (-24..0) preserves mute_scenes
        p_ovr = copy.deepcopy(proj)
        bgm_library.apply_cli_bgm_overrides(
            p_ovr, bgm="new_track.flac", bgm_gain_db=-2.0, bgm_duck_db=-40.0
        )
        self.assertEqual(p_ovr["bgm"]["file"], "new_track.flac")
        self.assertTrue(p_ovr["bgm"]["enabled"])
        self.assertEqual(p_ovr["bgm"]["gain_db"], -12.0)
        self.assertEqual(p_ovr["bgm"]["duck_db"], -24.0)
        self.assertEqual(p_ovr["bgm"]["mute_scenes"], ["ch1_s1"])

        # Audio hygiene: banned BGM filenames & ambient_bed=true are hard-blocked in lint_project & mixer
        base_valid_proj = {
            "slug": "bgm_lint_demo",
            "title": "BGM Lint Demo",
            "fps": 30,
            "chapters": [
                {
                    "title": "Ch 1",
                    "scenes": [
                        {
                            "id": "ch1_s1",
                            "primitive": "chapter_card",
                            "clauses": [{"text": "Clean opening statement."}],
                            "data": {"mode": "flash_stamp", "eyebrow": "CH 01", "headline": "Intro"},
                        }
                    ],
                }
            ],
        }
        for bad_bgm in ("glitch_beat.mp3", {"enabled": True, "file": "white-noise-bed.wav"}, {"file": "retro_buzzer.ogg"}):
            p_bad = copy.deepcopy(base_valid_proj)
            p_bad["bgm"] = bad_bgm
            with self.assertRaises(ValueError) as ctx_ban:
                bv.lint_project(p_bad)
            self.assertIn("Banned BGM", str(ctx_ban.exception))
            with self.assertRaises(ValueError):
                audio_fx.render_ducked_bgm_track(
                    voice_mono=np.zeros(4800, dtype=np.float32),
                    bgm_cfg=bad_bgm,
                    chapter_start_sec=0.0,
                    scenes_payload=[],
                    sr=48000,
                )

        p_amb = copy.deepcopy(base_valid_proj)
        p_amb["ambient_bed"] = True
        with self.assertRaises(ValueError) as ctx_amb:
            bv.lint_project(p_amb)
        self.assertIn("ambient_bed", str(ctx_amb.exception))

        # Missing BGM file emits clear [BGM Missing] warning in lint_project & degrades to None at runtime
        with tempfile.TemporaryDirectory() as td:
            proj_dir = Path(td)
            p_missing = copy.deepcopy(base_valid_proj)
            p_missing["bgm"] = {"enabled": True, "file": "nonexistent_music_track_xyz.mp3", "gain_db": -28.0}
            warns = bv.lint_project(copy.deepcopy(p_missing), proj_dir=proj_dir)
            self.assertTrue(any("[BGM Missing]" in w for w in warns), f"Expected [BGM Missing] warn, got {warns}")
            degraded = audio_fx.render_ducked_bgm_track(
                voice_mono=np.ones(4800, dtype=np.float32) * 0.05,
                bgm_cfg=p_missing["bgm"],
                chapter_start_sec=0.0,
                scenes_payload=[],
                sr=48000,
                proj_dir=proj_dir,
            )
            self.assertIsNone(degraded)
            self.assertIsNone(bgm_library.format_active_bgm_summary(p_missing["bgm"], proj_dir=proj_dir))

            # Existing clean BGM file resolves (.flac / .wav) and formats post-export summary
            bgm_dir = proj_dir / "assets" / "bgm"
            bgm_dir.mkdir(parents=True)
            sr = 48000
            tone = (0.2 * np.sin(2 * np.pi * 220.0 * (np.arange(sr, dtype=np.float32) / sr))).astype(np.float32)
            sf.write(str(bgm_dir / "calm_doc_bed.wav"), tone, sr, subtype="PCM_16")
            active_cfg = {"enabled": True, "file": "calm_doc_bed", "gain_db": -28.0, "duck_db": -7.0, "mute_scenes": ["ch1_s1"]}
            summary = bgm_library.format_active_bgm_summary(active_cfg, proj_dir=proj_dir)
            self.assertIsNotNone(summary)
            assert summary is not None
            self.assertIn("calm_doc_bed.wav", summary)
            self.assertIn("-28.0 dB", summary)
            self.assertIn("-7.0 dB", summary)
            self.assertIn("ch1_s1", summary)

    def test_bgm_switch_preserves_tts_clause_and_group_cache_zero_resynth(self) -> None:
        from unittest import mock
        from vstudio import chapter_builders as cb

        sr = 48000
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            proj_dir = root / "proj"
            cache_dir = root / "out" / ".vstudio_cache"
            bgm_dir = proj_dir / "assets" / "bgm"
            bgm_dir.mkdir(parents=True)
            cache_dir.mkdir(parents=True)

            t_1s = np.arange(sr, dtype=np.float32) / sr
            sf.write(str(bgm_dir / "bed_alpha.wav"), (0.25 * np.sin(2 * np.pi * 165.0 * t_1s)).astype(np.float32), sr, subtype="PCM_16")
            sf.write(str(bgm_dir / "bed_beta.wav"), (0.25 * np.sin(2 * np.pi * 247.0 * t_1s)).astype(np.float32), sr, subtype="PCM_16")

            # Pre-seed fake clause & group WAVs in cache_dir and track how many times TTS synth is invoked
            clause_wav_a = cache_dir / "group_seeded_00.wav"
            clause_wav_b = cache_dir / "group_seeded_01.wav"
            v_samples = (0.18 * np.sin(2 * np.pi * 190.0 * t_1s)).astype(np.float32)
            sf.write(str(clause_wav_a), v_samples, sr, subtype="PCM_16")
            sf.write(str(clause_wav_b), v_samples, sr, subtype="PCM_16")
            orig_group_mtime = clause_wav_a.stat().st_mtime_ns

            synth_calls = {"group": 0, "single": 0}

            def _fake_synth_group(grp_texts, preset, speed, c_dir, tts_rt, **kwargs):
                # Ensure tts_rt is _CacheOnlyTTSRuntime on forbid_tts_synth=True and is NEVER called on cache hits!
                synth_calls["group"] += 1
                return [
                    (clause_wav_a, 1.0, [{"text": "First", "start": 0.05, "end": 0.9}], "english", "en"),
                    (clause_wav_b, 1.0, [{"text": "Second", "start": 0.05, "end": 0.9}], "english", "en"),
                ]

            def _forbid_single(*args, **kwargs):
                synth_calls["single"] += 1
                raise AssertionError("Single-clause fallback must not trigger")

            base_proj = {
                "slug": "bgm_cache_iso",
                "title": "BGM Cache Isolation",
                "default_preset": "en",
                "default_voice": "english",
                "fps": 30,
                "speed_factor": 1.0,
                "bgm": {"enabled": True, "file": "assets/bgm/bed_alpha.wav", "gain_db": -26.0, "duck_db": -7.0},
                "chapters": [
                    {
                        "title": "Ch 1",
                        "scenes": [
                            {
                                "id": "s1",
                                "primitive": "chapter_card",
                                "sfx": False,
                                "clauses": [
                                    {"display_text": "First clause.", "tts_text": "First clause."},
                                    {"display_text": "Second clause.", "tts_text": "Second clause."},
                                ],
                                "data": {"mode": "flash_stamp", "eyebrow": "CH 01", "headline": "Hook"},
                            }
                        ],
                    }
                ],
            }

            fake_reg = {"default_voice": "english", "voices": {"english": {"gpt_weights": "g.ckpt", "sovits_weights": "s.pth"}}}
            with (
                mock.patch.object(cb, "load_voice_registry", return_value=fake_reg),
                mock.patch.object(cb, "synth_and_align_group", side_effect=_fake_synth_group),
                mock.patch.object(cb, "synth_and_align_clause", side_effect=_forbid_single),
            ):
                ch_alpha = cb.build_chapters_clone_mode(
                    copy.deepcopy(base_proj), cache_dir, speed_default=1.0, fps=30, proj_dir=proj_dir, forbid_tts_synth=True
                )
                wav_alpha = Path(ch_alpha[0]["audioAbsPath"])
                self.assertTrue(wav_alpha.is_file())

                # Switch BGM track & gain -> only chapter WAV hash changes; voice_master is reused; group WAV untouched!
                proj_beta = copy.deepcopy(base_proj)
                proj_beta["bgm"] = {"enabled": True, "file": "assets/bgm/bed_beta.wav", "gain_db": -22.0, "duck_db": -9.0}
                ch_beta = cb.build_chapters_clone_mode(
                    proj_beta, cache_dir, speed_default=1.0, fps=30, proj_dir=proj_dir, forbid_tts_synth=True
                )
                wav_beta = Path(ch_beta[0]["audioAbsPath"])
                self.assertNotEqual(wav_alpha.name, wav_beta.name)

                # Disable BGM -> produces distinct voice-only chapter WAV; group WAV untouched
                proj_off = copy.deepcopy(base_proj)
                proj_off["bgm"] = {"enabled": False, "file": "assets/bgm/bed_beta.wav"}
                ch_off = cb.build_chapters_clone_mode(
                    proj_off, cache_dir, speed_default=1.0, fps=30, proj_dir=proj_dir, forbid_tts_synth=True
                )
                wav_off = Path(ch_off[0]["audioAbsPath"])
                self.assertNotEqual(wav_off.name, wav_alpha.name)
                self.assertNotEqual(wav_off.name, wav_beta.name)

                # Switch back to bed_alpha -> exact chapter WAV cache hit!
                ch_alpha_again = cb.build_chapters_clone_mode(
                    copy.deepcopy(base_proj), cache_dir, speed_default=1.0, fps=30, proj_dir=proj_dir, forbid_tts_synth=True
                )
                self.assertEqual(Path(ch_alpha_again[0]["audioAbsPath"]).name, wav_alpha.name)

            # Verify group WAV was never rewritten/polluted and single voice_master stem was shared across all 4 builds
            self.assertEqual(clause_wav_a.stat().st_mtime_ns, orig_group_mtime)
            voice_masters = list(cache_dir.glob("voice_master_01_*.wav"))
            self.assertEqual(len(voice_masters), 1)

    def test_multi_segment_bgm_relay_hygiene_lint_save_and_chapter_cache_isolation(self) -> None:
        from unittest import mock
        import soundfile as sf
        from vstudio import audio_fx, bgm_library, bgm_segments, chapter_builders as cb, linter

        with tempfile.TemporaryDirectory() as td:
            proj_dir = Path(td) / "proj"
            out_dir = Path(td) / "out"
            cache_dir = out_dir / ".vstudio_cache"
            bgm_dir = proj_dir / "assets" / "bgm"
            bgm_dir.mkdir(parents=True)
            cache_dir.mkdir(parents=True)

            sr = 48000
            t_2s = np.arange(int(2.0 * sr), dtype=np.float32) / sr
            # Track A: 220 Hz tone; Track B: 660 Hz tone; Track C: 440 Hz tone
            sf.write(str(bgm_dir / "track_a.wav"), (0.28 * np.sin(2 * np.pi * 220.0 * t_2s)).astype(np.float32), sr, subtype="PCM_16")
            sf.write(str(bgm_dir / "track_b.wav"), (0.28 * np.sin(2 * np.pi * 660.0 * t_2s)).astype(np.float32), sr, subtype="PCM_16")
            sf.write(str(bgm_dir / "track_c.wav"), (0.28 * np.sin(2 * np.pi * 440.0 * t_2s)).astype(np.float32), sr, subtype="PCM_16")

            # 1. Default auto-partitioning for 2 tracks across 5 chapters
            self.assertEqual(bgm_segments.compute_default_chapter_ranges(2, 5), [(1, 3), (4, 5)])
            self.assertEqual(bgm_segments.compute_default_chapter_ranges(2, 6), [(1, 4), (5, 6)])
            self.assertEqual(bgm_segments.compute_default_chapter_ranges(2, 1), [(1, 1), (1, 1)])

            # 2. Banned filename inside segments[] is hard-blocked in lint_project & save_project_bgm_config
            base_proj = {
                "slug": "bgm_multi_demo",
                "title": "Multi-Track BGM Demo",
                "default_voice": "english",
                "fps": 30,
                "speed_factor": 1.0,
                "bgm": {
                    "enabled": True,
                    "gain_db": -28.0,
                    "duck_db": -7.0,
                    "crossfade_sec": 1.6,
                    "mute_scenes": ["ch2_s1"],
                    "segments": [
                        {"file": "assets/bgm/track_a.wav", "from_chapter": 1, "to_chapter": 2, "gain_db": -26.0},
                        {"file": "assets/bgm/track_b.wav", "from_chapter": 3, "to_chapter": 3, "gain_db": -29.5},
                    ],
                },
                "chapters": [
                    {"title": "Act 1", "scenes": [{"id": "ch1_s1", "primitive": "chapter_card", "sfx": False, "clauses": ["First act."], "data": {"mode": "flash_stamp", "eyebrow": "CH 01", "headline": "Act 1"}}]},
                    {"title": "Act 2", "scenes": [{"id": "ch2_s1", "primitive": "chapter_card", "sfx": False, "clauses": ["Second act."], "data": {"mode": "flash_stamp", "eyebrow": "CH 02", "headline": "Act 2"}}]},
                    {"title": "Act 3", "scenes": [{"id": "ch3_s1", "primitive": "chapter_card", "sfx": False, "clauses": ["Third act."], "data": {"mode": "flash_stamp", "eyebrow": "CH 03", "headline": "Act 3"}}]},
                ],
            }
            proj_banned = copy.deepcopy(base_proj)
            proj_banned["bgm"]["segments"][1]["file"] = "glitch_bad_track.mp3"
            with self.assertRaises(ValueError) as ctx_ban:
                linter.lint_project(proj_banned, strict_sync=False, proj_dir=proj_dir)
            self.assertIn("Banned BGM", str(ctx_ban.exception))

            # 3. Overlap & missing track warnings in lint_project
            proj_overlap = copy.deepcopy(base_proj)
            proj_overlap["bgm"]["segments"][1]["from_chapter"] = 2
            proj_overlap["bgm"]["segments"][1]["file"] = "missing_seg_track.mp3"
            warns = linter.lint_project(proj_overlap, strict_sync=False, proj_dir=proj_dir)
            self.assertTrue(any("[BGM Segment]" in w for w in warns), f"Expected overlap warning, got {warns}")
            self.assertTrue(any("[BGM Missing]" in w for w in warns), f"Expected missing warning, got {warns}")

            # 4. Summary & library API scan + save_project_bgm_config round-trip (segments -> single -> segments)
            summary = bgm_library.format_active_bgm_summary(base_proj["bgm"], proj_dir=proj_dir, total_chapters=3)
            self.assertIsNotNone(summary)
            self.assertIn("2 segments", summary or "")
            self.assertIn("[Ch1-2] track_a.wav (-26.0dB)", summary or "")
            self.assertIn("[Ch3] track_b.wav (-29.5dB)", summary or "")

            lib = bgm_library.scan_bgm_library(proj_dir=proj_dir, proj=base_proj)
            self.assertEqual(len(lib["chapters"]), 3)
            self.assertEqual(lib["currentBgm"]["mode"], "segments")
            self.assertEqual(len(lib["currentBgm"]["segments"]), 2)

            proj_file = proj_dir / "video_project.json"
            proj_file.write_text(json.dumps(base_proj, ensure_ascii=False, indent=2), encoding="utf-8")
            saved_seg = bgm_library.save_project_bgm_config(
                proj_file,
                out_dir,
                {
                    "enabled": True,
                    "mode": "segments",
                    "gain_db": -28.0,
                    "duck_db": -7.0,
                    "crossfade_sec": 2.0,
                    "mute_scenes": ["ch2_s1"],
                    "segments": [
                        {"file": "assets/bgm/track_a.wav", "from_chapter": 1, "to_chapter": 2, "gain_db": -27.0},
                        {"file": "assets/bgm/track_b.wav", "from_chapter": 3, "to_chapter": 3, "gain_db": -30.0},
                    ],
                },
            )
            self.assertEqual(saved_seg["bgm"]["mode"], "segments")
            self.assertEqual(len(saved_seg["bgm"]["segments"]), 2)
            self.assertEqual(saved_seg["bgm"]["crossfade_sec"], 2.0)

            saved_single = bgm_library.save_project_bgm_config(
                proj_file, out_dir, {"enabled": True, "mode": "single", "file": "assets/bgm/track_b.wav", "gain_db": -29.0, "duck_db": -7.0, "mute_scenes": []}
            )
            self.assertEqual(saved_single["bgm"]["mode"], "single")
            self.assertEqual(saved_single["bgm"]["segments"], [])
            self.assertNotIn("segments", saved_single["rawBgm"])

            # 5. CLI --bgm override clears segments; --bgm-gain-db propagates into segments
            p_cli = copy.deepcopy(base_proj)
            bgm_library.apply_cli_bgm_overrides(p_cli, bgm_gain_db=-24.0)
            self.assertEqual(p_cli["bgm"]["segments"][0]["gain_db"], -24.0)
            self.assertEqual(p_cli["bgm"]["segments"][1]["gain_db"], -24.0)
            bgm_library.apply_cli_bgm_overrides(p_cli, bgm="assets/bgm/track_c.wav")
            self.assertNotIn("segments", p_cli["bgm"])
            self.assertEqual(p_cli["bgm"]["file"], "assets/bgm/track_c.wav")

            # 6. Multi-chapter clone build: Track A on Ch1-2, Track B on Ch3; replacing Track A leaves Ch3 cached!
            clause_wav = cache_dir / "clause_stub.wav"
            sf.write(str(clause_wav), np.zeros(int(1.2 * sr), dtype=np.float32), sr, subtype="PCM_16")

            def _fake_single(text, preset, speed, cdir, rt, voice=None, reg=None, asr_engine=None):
                return (clause_wav, 1.2, [{"text": text, "start": 0.0, "end": 1.2}], voice or "english", preset or "en")

            fake_reg = {"default_voice": "english", "voices": {"english": {"gpt_weights": "g.ckpt", "sovits_weights": "s.pth"}}}
            with (
                mock.patch.object(cb, "load_voice_registry", return_value=fake_reg),
                mock.patch.object(cb, "synth_and_align_clause", side_effect=_fake_single),
            ):
                ch_first = cb.build_chapters_clone_mode(
                    copy.deepcopy(base_proj), cache_dir, speed_default=1.0, fps=30, proj_dir=proj_dir, forbid_tts_synth=True
                )
                wav_ch1_a = Path(ch_first[0]["audioAbsPath"])
                wav_ch3_a = Path(ch_first[2]["audioAbsPath"])
                ch3_mtime_before = wav_ch3_a.stat().st_mtime_ns

                # Verify spectral peak: Ch1 carries 220 Hz (track_a) and Ch3 carries 660 Hz (track_b)
                sig1, _ = sf.read(str(wav_ch1_a), dtype="float32")
                sig3, _ = sf.read(str(wav_ch3_a), dtype="float32")
                f1 = float(np.fft.rfftfreq(len(sig1), 1.0 / sr)[int(np.argmax(np.abs(np.fft.rfft(sig1))))])
                f3 = float(np.fft.rfftfreq(len(sig3), 1.0 / sr)[int(np.argmax(np.abs(np.fft.rfft(sig3))))])
                self.assertAlmostEqual(f1, 220.0, delta=8.0)
                self.assertAlmostEqual(f3, 660.0, delta=8.0)

                # Replace Track A (Ch1-2) with Track C -> Ch1 changes hash, Ch3 hits exact cache untouched!
                proj_swap = copy.deepcopy(base_proj)
                proj_swap["bgm"]["segments"][0]["file"] = "assets/bgm/track_c.wav"
                ch_second = cb.build_chapters_clone_mode(
                    proj_swap, cache_dir, speed_default=1.0, fps=30, proj_dir=proj_dir, forbid_tts_synth=True
                )
                self.assertNotEqual(Path(ch_second[0]["audioAbsPath"]).name, wav_ch1_a.name)
                self.assertEqual(Path(ch_second[2]["audioAbsPath"]).name, wav_ch3_a.name)
                self.assertEqual(wav_ch3_a.stat().st_mtime_ns, ch3_mtime_before)

            # 7. Single-chapter intra-split mode mixes Track A (first half) -> Track B (second half)
            silent_v = np.zeros(int(4.0 * sr), dtype=np.float32)
            split_bgm = audio_fx.render_ducked_bgm_track(
                voice_mono=silent_v,
                bgm_cfg={
                    "enabled": True,
                    "crossfade_sec": 0.4,
                    "segments": [
                        {"file": "assets/bgm/track_a.wav", "gain_db": -24.0},
                        {"file": "assets/bgm/track_b.wav", "gain_db": -24.0},
                    ],
                },
                chapter_start_sec=0.0,
                scenes_payload=[],
                sr=sr,
                proj_dir=proj_dir,
                is_first_chapter=True,
                is_last_chapter=True,
                chapter_number=1,
                total_chapters=1,
            )
            self.assertIsNotNone(split_bgm)
            assert split_bgm is not None
            first_q = split_bgm[int(0.5 * sr) : int(1.5 * sr)]
            last_q = split_bgm[int(2.5 * sr) : int(3.5 * sr)]
            fq1 = float(np.fft.rfftfreq(len(first_q), 1.0 / sr)[int(np.argmax(np.abs(np.fft.rfft(first_q))))])
            fq2 = float(np.fft.rfftfreq(len(last_q), 1.0 / sr)[int(np.argmax(np.abs(np.fft.rfft(last_q))))])
            self.assertAlmostEqual(fq1, 220.0, delta=8.0)
            self.assertAlmostEqual(fq2, 660.0, delta=8.0)

    def test_bgm_remix_falls_back_from_uncached_group_to_cached_clauses_and_preserves_best_of_n_cache(self) -> None:
        from unittest import mock
        import soundfile as sf
        from vstudio import chapter_builders as cb, config, text_norm, tts_synth

        with tempfile.TemporaryDirectory() as td:
            proj_dir = Path(td) / "proj"
            cache_dir = Path(td) / "cache"
            bgm_dir = proj_dir / "assets" / "bgm"
            bgm_dir.mkdir(parents=True)
            cache_dir.mkdir(parents=True)
            ref_wav = Path(td) / "ref_en.wav"
            sr = 48000
            t = np.arange(int(1.0 * sr), dtype=np.float32) / sr
            sf.write(str(ref_wav), (0.15 * np.sin(2 * np.pi * 200.0 * t)).astype(np.float32), sr, subtype="PCM_16")
            sf.write(str(bgm_dir / "bed.wav"), (0.22 * np.sin(2 * np.pi * 330.0 * t)).astype(np.float32), sr, subtype="PCM_16")

            fake_reg = {
                "default_voice": "english",
                "voices": {
                    "english": {
                        "gpt_weights": "g.ckpt",
                        "sovits_weights": "s.pth",
                        "presets": {"en": {"ref_audio_path": str(ref_wav), "prompt_text": "Reference English line.", "prompt_lang": "en"}},
                    }
                },
            }

            # Pre-populate ONLY individual clause cache files (no group_*.json) — mimicking a group that fell back during --preview!
            # Clause 2 intentionally has ultra-low energy (simulating a best-of-N fallback candidate that must NOT be purged in cache_only mode!)
            clauses_txt = ["First clause cached.", "Second best of N clause."]
            created_files: list[Path] = []
            for idx, txt in enumerate(clauses_txt):
                clean_tts = text_norm.normalize_tts_text(txt, lang="en")
                weight_sig = f"english|g.ckpt|s.pth|{ref_wav.name}|"
                key = config.sha256_str(f"v8_seeded_clause|{weight_sig}|en|1.000|{clean_tts}")
                wp = cache_dir / f"clause_{key}.wav"
                jp = cache_dir / f"clause_{key}.json"
                sig = (0.12 * np.sin(2 * np.pi * 260.0 * t)).astype(np.float32) if idx == 0 else (0.0005 * np.sin(2 * np.pi * 260.0 * t)).astype(np.float32)
                sf.write(str(wp), sig, sr, subtype="PCM_16")
                jp.write_text(
                    json.dumps({"duration": 1.0, "chars": [{"text": clean_tts, "start": 0.0, "end": 1.0}], "voice": "english", "preset": "en"}),
                    encoding="utf-8",
                )
                created_files.extend([wp, jp])

            proj = {
                "slug": "bgm_group_fallback_demo",
                "title": "BGM Group Fallback",
                "default_voice": "english",
                "default_preset": "en",
                "fps": 30,
                "speed_factor": 1.0,
                "bgm": {"enabled": True, "file": "assets/bgm/bed.wav", "gain_db": -28.0, "duck_db": -7.0},
                "chapters": [
                    {
                        "title": "Ch 1",
                        "scenes": [
                            {
                                "id": "ch1_s1",
                                "primitive": "chapter_card",
                                "sfx": False,
                                "clauses": clauses_txt,
                                "data": {"mode": "flash_stamp", "eyebrow": "CH 01", "headline": "Fallback"},
                            }
                        ],
                    }
                ],
            }

            with mock.patch.object(cb, "load_voice_registry", return_value=fake_reg):
                chapters = cb.build_chapters_clone_mode(
                    proj, cache_dir, speed_default=1.0, fps=30, proj_dir=proj_dir, forbid_tts_synth=True
                )
            self.assertEqual(len(chapters), 1)
            self.assertTrue(Path(chapters[0]["audioAbsPath"]).is_file())
            for f in created_files:
                self.assertTrue(f.is_file(), f"Cache-only remix must never delete cached file {f.name}")

    def test_bilingual_outro_two_beat_hook_linter_and_handoff(self) -> None:
        # 1. Valid Chinese two-beat outro (concrete question hook + exact '点个关注吧，下个视频见。')
        zh_proj = {
            "slug": "outro_zh_demo",
            "title": "结尾双拍测试",
            "default_preset": "mix_crisp",
            "fps": 30,
            "chapters": [
                {
                    "title": "第一章",
                    "scenes": [
                        {
                            "id": "ch1_s1",
                            "primitive": "chapter_card",
                            "clauses": ["为什么独立开发者总在买量上踩坑？"],
                            "data": {"headline": "买量陷阱"},
                        },
                        {
                            "id": "ch1_s2",
                            "primitive": "flow_3node",
                            "clauses": [
                                "真正长青的产品靠数据沉淀留住用户。",
                                "换作是你，你会先做网页定金验真还是直接写原生应用？",
                                "点个关注吧，下个视频见。",
                            ],
                            "data": {"nodes": [{"title": "切口"}, {"title": "验真"}, {"title": "复利"}]},
                        },
                    ],
                }
            ],
        }
        warns_zh_ok = bv.lint_project(copy.deepcopy(zh_proj))
        self.assertFalse(any("[Outro Hook Policy]" in w for w in warns_zh_ok), warns_zh_ok)

        # Missing or paraphrased ZH sign-off + missing question hook both flag [Outro Hook Policy]
        zh_bad = copy.deepcopy(zh_proj)
        zh_bad["chapters"][0]["scenes"][1]["clauses"] = [
            "真正长青的产品靠数据沉淀留住用户。",
            "记得点赞收藏我们下期再见。",
        ]
        warns_zh_bad = bv.lint_project(zh_bad)
        outro_warns_zh = [w for w in warns_zh_bad if "[Outro Hook Policy]" in w]
        self.assertEqual(len(outro_warns_zh), 2, outro_warns_zh)

        # Generic hollow question ('大家怎么看？') is rejected
        zh_hollow = copy.deepcopy(zh_proj)
        zh_hollow["chapters"][0]["scenes"][1]["clauses"] = [
            "真正长青的产品靠数据沉淀留住用户。",
            "大家怎么看？",
            "点个关注吧，下个视频见。",
        ]
        warns_zh_hollow = bv.lint_project(zh_hollow)
        self.assertTrue(any("generic hollow question" in w for w in warns_zh_hollow), warns_zh_hollow)

        # 2. Valid English two-beat outro (concrete question + fixed sign-off + zh_text) & handoff extraction
        en_proj = {
            "slug": "outro_en_demo",
            "title": "Outro EN Demo",
            "default_voice": "english",
            "default_preset": "en",
            "fps": 30,
            "chapters": [
                {
                    "title": "Ch 1",
                    "scenes": [
                        {
                            "id": "ch1_s1",
                            "primitive": "spotlight_window_tour",
                            "clauses": [{"text": "Look at the live storefront metrics.", "zh_text": "看实时商店指标。"}],
                            "data": {"mode": "full_bleed_evidence", "imageFile": "./assets/shared/a.png"},
                        },
                        {
                            "id": "ch1_s2",
                            "primitive": "live_web_showcase",
                            "clauses": [
                                {"text": "Shell studios burn float to harvest anxiety once.", "zh_text": "买量壳公司把焦虑一次性收割。"},
                                {"text": "Solo founders compound daily baseline trust.", "zh_text": "独立开发者靠每日基线沉淀信任。"},
                                {
                                    "text": "Would you validate on the web in seven days or build iOS first?",
                                    "zh_text": "你会先花七天做网页验真，还是直接开发 iOS 版？",
                                },
                                {
                                    "text": "Subscribe, and see you in the next video.",
                                    "zh_text": "点个关注吧，下个视频见。",
                                },
                            ],
                            "data": {"mode": "full_bleed", "videoFile": "./assets/en/cap_01.mp4"},
                        },
                    ],
                }
            ],
        }
        warns_en_ok = bv.lint_project(copy.deepcopy(en_proj), warn_missing_oov_dict=False)
        self.assertFalse(any("[Outro Hook Policy]" in w for w in warns_en_ok), warns_en_ok)

        # Mismatched zh_text on EN sign-off triggers warning
        en_bad_zh = copy.deepcopy(en_proj)
        en_bad_zh["chapters"][0]["scenes"][1]["clauses"][-1]["zh_text"] = "欢迎订阅下期见。"
        warns_en_zh = bv.lint_project(en_bad_zh, warn_missing_oov_dict=False)
        self.assertTrue(any("sign-off clause zh_text" in w for w in warns_en_zh), warns_en_zh)

        # Opt-out flag outro_hook=False suppresses check cleanly
        zh_optout = copy.deepcopy(zh_proj)
        zh_optout["outro_hook"] = False
        zh_optout["chapters"][0]["scenes"][1]["clauses"] = ["纯陈述句收尾。"]
        self.assertFalse(any("[Outro Hook Policy]" in w for w in bv.lint_project(zh_optout)))

        # Handoff generator keeps all 3 discussion + question clauses without sign-off displacing clause #1
        with tempfile.TemporaryDirectory() as td:
            p_en = Path(td) / "video_project_en.json"
            p_en.write_text(json.dumps(en_proj, ensure_ascii=False, indent=2), encoding="utf-8")
            md = bv.generate_handoff_markdown(proj_path=p_en)
            self.assertIn("Shell studios burn float to harvest anxiety once.", md)
            self.assertIn("Would you validate on the web in seven days or build iOS first?", md)
            self.assertIn("固定收尾口播（已内建）", md)


if __name__ == "__main__":
    unittest.main()
