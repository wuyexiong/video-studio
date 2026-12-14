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


if __name__ == "__main__":
    unittest.main()
