"""Unit and integration tests for English TTS normalization, homomorphic ASR verification, and en_cjk_bleed guards."""

import copy
import io
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import soundfile as sf

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import build_video as bv  # noqa: E402
from vstudio import audio_guards, chapter_builders, text_norm, tts_synth  # noqa: E402


def _make_wav_bytes(dur_sec: float = 1.6, sr: int = 32000, freq: float = 250.0) -> bytes:
    t = np.linspace(0.0, dur_sec, int(round(dur_sec * sr)), endpoint=False, dtype=np.float32)
    wave = (0.20 * np.sin(2.0 * np.pi * freq * t) + 0.14 * np.sin(2.0 * np.pi * (freq * 2.7) * t)).astype(np.float32)
    buf = io.BytesIO()
    sf.write(buf, wave, sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


class _FakeAlignRes:
    def __init__(self, segments: list[dict]):
        self.segments = segments


class _FakeAsrRes:
    def __init__(self, text: str):
        self.text = text


class TestEnglishNormalizationAndGuards(unittest.TestCase):
    def test_en_currency_and_magnitude_expansion(self) -> None:
        self.assertEqual(bv.normalize_tts_text("$120K", lang="en"), "one hundred twenty thousand dollars")
        self.assertEqual(bv.normalize_tts_text("$63.5K", lang="en"), "sixty-three point five thousand dollars")
        self.assertEqual(bv.normalize_tts_text("$1.5M", lang="en"), "one point five million dollars")
        self.assertEqual(bv.normalize_tts_text("$2B", lang="en"), "two billion dollars")
        self.assertEqual(bv.normalize_tts_text("$1M+", lang="en"), "one million plus dollars")
        self.assertEqual(bv.normalize_tts_text("$50 million", lang="en"), "fifty million dollars")
        self.assertEqual(bv.normalize_tts_text("€50K", lang="en"), "fifty thousand euros")
        self.assertEqual(bv.normalize_tts_text("£2.5M", lang="en"), "two point five million pounds")

        self.assertEqual(bv.normalize_tts_text("$59.99", lang="en"), "fifty-nine dollars and ninety-nine cents")
        self.assertEqual(bv.normalize_tts_text("$0.67", lang="en"), "sixty-seven cents")
        self.assertEqual(bv.normalize_tts_text("$0.01", lang="en"), "one cent")
        self.assertEqual(bv.normalize_tts_text("$35", lang="en"), "thirty-five dollars")
        self.assertEqual(bv.normalize_tts_text("$1", lang="en"), "one dollar")
        self.assertEqual(bv.normalize_tts_text("$1,100", lang="en"), "one thousand one hundred dollars")
        self.assertEqual(bv.normalize_tts_text("$120,000", lang="en"), "one hundred twenty thousand dollars")
        self.assertEqual(bv.normalize_tts_text("$1,234.56", lang="en"), "one thousand two hundred thirty-four dollars and fifty-six cents")
        self.assertEqual(bv.normalize_tts_text("-$50", lang="en"), "minus fifty dollars")
        self.assertEqual(bv.normalize_tts_text("$59.99/yr", lang="en"), "fifty-nine dollars and ninety-nine cents per year")
        self.assertEqual(bv.normalize_tts_text("$120K/mo", lang="en"), "one hundred twenty thousand dollars per month")
        self.assertEqual(bv.normalize_tts_text("$10-$20", lang="en"), "ten to twenty dollars")
        self.assertEqual(bv.normalize_tts_text("$50K-$100K", lang="en"), "fifty to one hundred thousand dollars")

        # Bare currency symbols never slip through to TTS
        bare_out = bv.normalize_tts_text("Save $ and € and £ daily", lang="en")
        self.assertNotIn("$", bare_out)
        self.assertNotIn("€", bare_out)
        self.assertNotIn("£", bare_out)

        # Non-currency magnitudes expand while protecting code identifiers and 4K/8K resolution
        self.assertEqual(bv.normalize_tts_text("243K", lang="en"), "two hundred forty-three thousand")
        self.assertEqual(bv.normalize_tts_text("100K", lang="en"), "one hundred thousand")
        self.assertEqual(bv.normalize_tts_text("1.5M", lang="en"), "one point five million")
        self.assertEqual(bv.normalize_tts_text("4K video", lang="en"), "four K video")
        self.assertNotIn("thousand", bv.normalize_tts_text("foo_100k var100K", lang="en"))

    def test_en_percents_multipliers_hyphens_years_cardinals_and_ordinals(self) -> None:
        self.assertEqual(bv.normalize_tts_text("0.75%", lang="en"), "zero point seven five percent")
        self.assertEqual(bv.normalize_tts_text("50%", lang="en"), "fifty percent")
        self.assertEqual(bv.normalize_tts_text("1.8%", lang="en"), "one point eight percent")
        self.assertEqual(bv.normalize_tts_text("10-20%", lang="en"), "ten to twenty percent")

        self.assertEqual(bv.normalize_tts_text("10x", lang="en"), "ten times")
        self.assertEqual(bv.normalize_tts_text("5.1x", lang="en"), "five point one times")
        self.assertEqual(bv.normalize_tts_text("2.0x", lang="en"), "two point zero times")

        self.assertEqual(bv.normalize_tts_text("30-day", lang="en"), "thirty day")
        self.assertEqual(bv.normalize_tts_text("7-day", lang="en"), "seven day")
        self.assertEqual(bv.normalize_tts_text("19-year-old", lang="en"), "nineteen year old")
        self.assertEqual(bv.normalize_tts_text("40-screen", lang="en"), "forty screen")
        self.assertEqual(bv.normalize_tts_text("1-to-3", lang="en"), "one to three")
        self.assertEqual(bv.normalize_tts_text("2-to-1", lang="en"), "two to one")
        self.assertEqual(bv.normalize_tts_text("50-50", lang="en"), "fifty fifty")
        self.assertEqual(bv.normalize_tts_text("21-day", lang="en"), "twenty-one day")

        # Years (1900-2099 colloquial) vs comma-formatted cardinals & standalone numbers
        self.assertEqual(bv.normalize_tts_text("2026", lang="en"), "twenty twenty-six")
        self.assertEqual(bv.normalize_tts_text("1999", lang="en"), "nineteen ninety-nine")
        self.assertEqual(bv.normalize_tts_text("2008", lang="en"), "two thousand eight")
        self.assertEqual(bv.normalize_tts_text("2000", lang="en"), "two thousand")
        self.assertEqual(bv.normalize_tts_text("2,026 users", lang="en"), "two thousand twenty-six users")
        self.assertEqual(bv.normalize_tts_text("185", lang="en"), "one hundred eighty-five")
        self.assertEqual(bv.normalize_tts_text("7200", lang="en"), "seven thousand two hundred")
        self.assertEqual(bv.normalize_tts_text("10000", lang="en"), "ten thousand")
        self.assertEqual(bv.normalize_tts_text("100", lang="en"), "one hundred")
        self.assertEqual(bv.normalize_tts_text("1 and 99", lang="en"), "one and ninety-nine")
        self.assertEqual(bv.normalize_tts_text("1st, 2nd, 3rd, 21st", lang="en"), "first, second, third, twenty-first")

        # Full realistic teardown sentence leaves zero Arabic digits and zero currency/percent symbols
        sentence = (
            "In 2026, a 19-year-old built TrustMRR to $63.5K MRR with $59.99/yr plans, "
            "0.75% CTR, 10x ROI, and a 30-day 50-50 split across 243K users — $1,100 in 1st week vs $0.67 CPA."
        )
        out = bv.normalize_tts_text(sentence, lang="en")
        self.assertIsNone(re.search(r"[\d$€£%]", out), f"Unexpected digit or symbol in English TTS output: {out!r}")

    def test_en_acronyms_and_display_text_immutability(self) -> None:
        self.assertEqual(bv.normalize_tts_text("TrustMRR", lang="en"), "Trust M R R")
        self.assertEqual(bv.normalize_tts_text("TrustMRR's", lang="en"), "Trust M R R's")
        self.assertEqual(
            bv.normalize_tts_text("MRR, ARR, CPA, CTR, LTV, CAC, ROI, GEO, LLM, LLMs", lang="en"),
            "M R R, A R R, C P A, C T R, L T V, C A C, R O I, G E O, L L M, L L M's",
        )
        self.assertEqual(bv.normalize_tts_text("WrestleAI vs OpenAI", lang="en"), "Wrestle AI versus Open AI")
        self.assertEqual(bv.normalize_tts_text("Edit SKILL.md and .env", lang="en"), "Edit skill dot M D and dot env")

        # Chinese lang="zh" path must remain 100% untouched
        self.assertEqual(bv.normalize_tts_text("$120K 月收入，转化率 50%，提速 10x", lang="zh"), "十二万美元月收入，转化率百分之五十，提速十倍")

        # display_text and exported .srt MUST preserve compact tokens ($120K / 50% / 10x / 30-day / TrustMRR) verbatim
        raw_line = "TrustMRR hit $120K at 50% margin, 10x ROI in a 30-day sprint."
        proj = {
            "slug": "en_disp_immutable",
            "title": "English Display Immutability",
            "default_preset": "en",
            "chapters": [
                {
                    "title": "Ch1",
                    "scenes": [
                        {
                            "id": "s1",
                            "primitive": "chapter_card",
                            "clauses": [raw_line],
                            "data": {"headline": "TrustMRR"},
                        }
                    ],
                }
            ],
        }
        chaps = bv.build_chapters_dry_preview_mode(copy.deepcopy(proj), fps=30)
        cap = chaps[0]["captions"][0]
        self.assertEqual(cap["displayText"], raw_line)
        with tempfile.TemporaryDirectory() as td:
            srt_p = Path(td) / "out.srt"
            bv.export_srt(chaps, srt_p)
            srt_txt = srt_p.read_text(encoding="utf-8")
            self.assertIn(raw_line, srt_txt)
            self.assertNotIn("one hundred twenty thousand dollars", srt_txt)

    def test_audio_guards_homomorphic_en_verification_and_ai_compound_fix(self) -> None:
        # Bidirectional numeric/currency/percent/multiplier/connector equivalences
        passing_pairs = [
            ("$120,000", "one hundred twenty thousand dollars"),
            ("one hundred twenty thousand dollars", "$120,000"),
            ("$120K", "$120,000"),
            ("$120,000", "120K"),
            ("one hundred twenty thousand dollars", "120K"),
            ("120K", "$120,000"),
            ("$63.5K MRR", "$63,500 mrr"),
            ("sixty-three point five thousand dollars M R R", "$63,500 MRR"),
            ("one point two five million dollars", "$1,250,000"),
            ("50% conversion", "fifty percent conversion"),
            ("fifty percent conversion", "50% conversion"),
            ("zero point seven five percent", ".75%"),
            ("10x faster", "ten times faster"),
            ("ten times faster", "10x faster"),
            ("React vs Vue", "React versus Vue"),
            ("React versus Vue", "React vs Vue"),
            ("a hundred dollars", "one hundred dollars"),
            ("one hundred dollars", "a hundred dollars"),
            ("$1,100 total", "eleven hundred dollars total"),
            ("fifty-nine dollars and ninety-nine cents", "$59.99"),
            ("fifty-nine dollars and ninety-nine cents", "fifty-nine ninety-nine"),
            ("Trust M R R", "TrustMRR"),
            ("Trust M R R", "Trust M.R.R."),
            ("Trust M R R", "trust mrr"),
            ("30-day free trial", "thirty day free trial"),
            ("fifty fifty split", "50/50 split"),
            # Line 382 'ai' compound fix: Whisper merging 'Wrestle AI' / 'Open AI' -> 'wrestleai' / 'openai'
            ("Wrestle AI", "WrestleAI"),
            ("Wrestle AI", "wrestleai"),
            ("Open AI", "OpenAI"),
            ("Open AI", "openai"),
            ("Using Wrestle AI and Open AI daily", "Using wrestleai and openai daily"),
        ]
        for exp, heard in passing_pairs:
            ok, miss = audio_guards._verify_english_tokens_in_asr(exp, heard)
            self.assertTrue(ok, f"Expected pass for exp={exp!r} vs heard={heard!r}, got miss={miss}")

        # Real mispronunciations / drops MUST still fail
        failing_pairs = [
            ("Wrestle AI", "Wrestle"),
            ("Open AI", "Open"),
            ("Build AI tools", "Build dai tools"),
            ("Trust M R R", "Trust mirror"),
            ("Save your dollars today", "Save your time today"),
            ("The C P A dropped", "The spa dropped"),
            ("给 AI 配一套 Agent", "dipay 一套一整"),
            ("在 X 上爆火", "在 exam 爆火"),
        ]
        for exp, heard in failing_pairs:
            ok, miss = audio_guards._verify_english_tokens_in_asr(exp, heard)
            self.assertFalse(ok, f"Expected failure for exp={exp!r} vs heard={heard!r}")
            self.assertTrue(len(miss) > 0)

    def test_en_cjk_bleed_guard_single_clause_and_group_and_auto_detect(self) -> None:
        sr = 48000
        t = np.linspace(0.0, 2.2, int(2.2 * sr), endpoint=False, dtype=np.float32)
        wav = (0.22 * np.sin(2.0 * np.pi * 240.0 * t)).astype(np.float32)
        exp_clause = bv.normalize_tts_text("It makes $120K with 50% margin.", lang="en")
        words = re.findall(r"[A-Za-z]+", exp_clause)
        step = 1.9 / max(1, len(words))
        chars = [{"text": w, "start": 0.1 + i * step, "end": 0.1 + (i + 1) * step} for i, w in enumerate(words)]

        # 1. Single-clause: CJK bleed ("12万美元") must be intercepted with en_cjk_bleed AND Whisper must NOT lock language="en"
        seen_langs_bleed: list[str | None] = []

        class _BleedAsr:
            def transcribe(self, _path, language=None):
                seen_langs_bleed.append(language)
                return _FakeAsrRes("It makes 12万美元 with 50% margin.")

        ok_bleed, reason_bleed = audio_guards.is_healthy_clause_audio(
            wav, sr, chars, n_units=len(words), asr_engine=_BleedAsr(), expected_text=exp_clause, asr_lang="en"
        )
        self.assertFalse(ok_bleed)
        self.assertIn("en_cjk_bleed(cjk='万美元'", reason_bleed)
        self.assertEqual(seen_langs_bleed, [None], "Pure-English ASR guard must use language=None auto-detect to catch Chinese bleed")

        # 2. Single-clause: Whisper formatting as "$120,000" & "50%" passes cleanly with zero false retries!
        seen_langs_clean: list[str | None] = []

        class _CleanFormatAsr:
            def transcribe(self, _path, language=None):
                seen_langs_clean.append(language)
                return _FakeAsrRes("It makes $120,000 with 50% margin.")

        ok_clean, reason_clean = audio_guards.is_healthy_clause_audio(
            wav, sr, chars, n_units=len(words), asr_engine=_CleanFormatAsr(), expected_text=exp_clause, asr_lang="en"
        )
        self.assertTrue(ok_clean, reason_clean)
        self.assertEqual(seen_langs_clean, [None])

        # 3. GroupProsody verify_group_audio_asr: catches CJK bleed with language=None and passes formatted clean English
        grp_texts = [
            bv.normalize_tts_text("TrustMRR makes $120K monthly.", lang="en"),
            bv.normalize_tts_text("That is a 30-day 10x sprint.", lang="en"),
        ]
        grp_langs: list[str | None] = []

        class _GrpBleedAsr:
            def transcribe(self, _path, language=None):
                grp_langs.append(language)
                return _FakeAsrRes("TrustMRR makes 12万美元 monthly. That is a 三十 day 10x sprint.")

        ok_gb, reason_gb = audio_guards.verify_group_audio_asr(wav, sr, grp_texts, _GrpBleedAsr(), asr_lang="en")
        self.assertFalse(ok_gb)
        self.assertIn("en_cjk_bleed(cjk=", reason_gb)
        self.assertEqual(grp_langs, [None])

        class _GrpCleanAsr:
            def transcribe(self, _path, language=None):
                return _FakeAsrRes("TrustMRR makes $120,000 monthly. That is a 30-day 10x sprint.")

        ok_gc, reason_gc = audio_guards.verify_group_audio_asr(wav, sr, grp_texts, _GrpCleanAsr(), asr_lang="en")
        self.assertTrue(ok_gc, reason_gc)

    def test_prompt_lang_en_voice_routing_and_cjk_bleed_retry(self) -> None:
        """
        Verify voices like 'hahaxiong_en' where prompt_lang == 'en' on 'hook'/'chat' presets pass lang='en'
        to normalize_tts_text, align in English, and retry when en_cjk_bleed triggers on Attempt #1.
        """
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            cache_dir = td_p / "cache"
            cache_dir.mkdir()
            ref_hook = td_p / "ref_hook.wav"
            ref_hook.write_bytes(b"RIFF")
            reg = {
                "default_voice": "hahaxiong_en",
                "voices": {
                    "hahaxiong_en": {
                        "gpt_weights": "g_en.json",
                        "sovits_weights": "s_en.json",
                        "default_preset": "en",
                        "presets": {
                            "en": {"ref_audio_path": str(ref_hook), "prompt_text": "", "prompt_lang": "en"},
                            "hook": {"ref_audio_path": str(ref_hook), "prompt_text": "", "prompt_lang": "en"},
                            "chat": {"ref_audio_path": str(ref_hook), "prompt_text": "", "prompt_lang": "en"},
                        },
                    }
                },
            }

            # Planning groups on hahaxiong_en with preset="hook" must NOT fragment English clauses as bilingual Chinese!
            en_clauses = [
                {"display_text": "TrustMRR hit $120K in 2026."},
                {"display_text": "Wrestle AI grew 10x in a 30-day sprint."},
            ]
            groups = tts_synth._plan_scene_clause_groups(en_clauses, sc_voice="hahaxiong_en", preset="hook", reg=reg)
            self.assertEqual([g[0] for g in groups], [[0, 1]])

            wav_bytes = _make_wav_bytes(dur_sec=2.0, sr=32000)
            sent_payloads: list[dict] = []
            align_langs: list[str] = []
            asr_langs: list[str | None] = []
            asr_turn = {"n": 0}

            class _FakeResp:
                def __enter__(self):
                    return self

                def __exit__(self, *_a):
                    return False

                def read(self):
                    return wav_bytes

            def fake_open(req, timeout=180):
                sent_payloads.append(json.loads(req.data.decode("utf-8")))
                return _FakeResp()

            class _FakeEnAligner:
                def align(self, _path, text, language="Chinese"):
                    align_langs.append(language)
                    toks = re.findall(r"[A-Za-z0-9]+", text)
                    step = 1.7 / max(1, len(toks))
                    return _FakeAlignRes(
                        [{"text": tk, "start": 0.1 + i * step, "end": 0.1 + (i + 1) * step} for i, tk in enumerate(toks)]
                    )

            class _RetryOnBleedAsr:
                def transcribe(self, _path, language=None):
                    asr_langs.append(language)
                    asr_turn["n"] += 1
                    if asr_turn["n"] == 1:
                        return _FakeAsrRes("TrustMRR hit 12万美元 in 2026.")
                    return _FakeAsrRes("TrustMRR hit $120,000 in 2026.")

            with mock.patch.object(tts_synth, "tts_server_lock", side_effect=lambda: mock.MagicMock()), mock.patch.object(
                tts_synth, "ensure_voice_weights_on_server"
            ), mock.patch.object(tts_synth.NO_PROXY_OPENER, "open", side_effect=fake_open):
                wp, _dur, _chars, vid, eff_p = tts_synth.synth_and_align_clause(
                    "TrustMRR hit $120K in 2026.",
                    preset="hook",
                    speed=1.05,
                    cache_dir=cache_dir,
                    aligner=_FakeEnAligner(),
                    voice="hahaxiong_en",
                    reg=reg,
                    asr_engine=_RetryOnBleedAsr(),
                )

            self.assertTrue(wp.is_file())
            self.assertEqual(vid, "hahaxiong_en")
            self.assertEqual(eff_p, "hook")
            self.assertEqual(len(sent_payloads), 2, "Attempt #1 CJK bleed should trigger retry and pass on Attempt #2")
            self.assertEqual(sent_payloads[0]["text_lang"], "en")
            self.assertEqual(sent_payloads[0]["prompt_lang"], "en")
            self.assertEqual(
                sent_payloads[0]["text"],
                "Trust M R R hit one hundred twenty thousand dollars in twenty twenty-six.",
            )
            self.assertEqual(align_langs, ["English", "English"])
            self.assertEqual(asr_langs, [None, None])

    def test_group_synth_prompt_lang_en_and_cjk_bleed_partial_salvage(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            cache_dir = td_p / "cache"
            cache_dir.mkdir()
            ref_chat = td_p / "ref_chat.wav"
            ref_chat.write_bytes(b"RIFF")
            reg = {
                "default_voice": "hahaxiong_en",
                "voices": {
                    "hahaxiong_en": {
                        "gpt_weights": "g_en.json",
                        "sovits_weights": "s_en.json",
                        "default_preset": "en",
                        "presets": {
                            "chat": {"ref_audio_path": str(ref_chat), "prompt_text": "", "prompt_lang": "en"},
                        },
                    }
                },
            }
            raw_texts = ["TrustMRR hit $120K.", "Wrestle AI grew 10x in a 30-day sprint."]
            wav_bytes = _make_wav_bytes(dur_sec=4.0, sr=32000)
            sent_group_payloads: list[dict] = []
            seen_group_align_langs: list[str] = []
            seen_asr_langs: list[str | None] = []
            turn = {"n": 0}

            class _FakeResp:
                def __enter__(self):
                    return self

                def __exit__(self, *_a):
                    return False

                def read(self):
                    return wav_bytes

            def fake_open(req, timeout=180):
                sent_group_payloads.append(json.loads(req.data.decode("utf-8")))
                return _FakeResp()

            class _FakeGrpAligner:
                def align(self, _path, text, language="Chinese"):
                    seen_group_align_langs.append(language)
                    toks = re.findall(r"[A-Za-z0-9]+", text)
                    step = 3.6 / max(1, len(toks))
                    return _FakeAlignRes(
                        [{"text": tk, "start": 0.15 + i * step, "end": 0.15 + (i + 1) * step} for i, tk in enumerate(toks)]
                    )

            class _GrpBleedBisectAsr:
                def transcribe(self, _path, language=None):
                    seen_asr_langs.append(language)
                    turn["n"] += 1
                    if turn["n"] == 1:
                        return _FakeAsrRes("TrustMRR hit $120,000. WrestleAI grew 10x in a 三十 day sprint.")
                    if turn["n"] == 2:
                        return _FakeAsrRes("TrustMRR hit $120,000.")
                    return _FakeAsrRes("WrestleAI grew 10x in a 三十 day sprint.")

            repaired_raw: list[str] = []
            rep_wav = cache_dir / "repaired_en.wav"
            sf.write(str(rep_wav), np.full(int(1.6 * 48000), 0.15, dtype=np.float32), 48000, subtype="PCM_16")
            rep_chars = [{"text": "w", "start": 0.1, "end": 1.2}]

            def fake_repair(t, *_a, **_kw):
                repaired_raw.append(t)
                return rep_wav, 1.6, rep_chars, "hahaxiong_en", "chat"

            with mock.patch.object(tts_synth, "tts_server_lock", side_effect=lambda: mock.MagicMock()), mock.patch.object(
                tts_synth, "ensure_voice_weights_on_server"
            ), mock.patch.object(tts_synth.NO_PROXY_OPENER, "open", side_effect=fake_open), mock.patch.object(
                tts_synth, "synth_and_align_clause", side_effect=fake_repair
            ):
                res = tts_synth.synth_and_align_group(
                    raw_texts,
                    preset="chat",
                    speed=1.05,
                    cache_dir=cache_dir,
                    aligner=_FakeGrpAligner(),
                    voice="hahaxiong_en",
                    reg=reg,
                    asr_engine=_GrpBleedBisectAsr(),
                )

            self.assertIsNotNone(res)
            self.assertEqual(len(res), 2)
            self.assertEqual(sent_group_payloads[0]["text_lang"], "en")
            self.assertIn("one hundred twenty thousand dollars", sent_group_payloads[0]["text"])
            self.assertIn("thirty day", sent_group_payloads[0]["text"])
            self.assertEqual(seen_group_align_langs, ["English"])
            self.assertEqual(seen_asr_langs, [None, None, None])
            self.assertEqual(repaired_raw, ["Wrestle AI grew 10x in a 30-day sprint."])
            self.assertTrue(res[0][0].name.startswith("group_"))
            self.assertEqual(res[1][0], rep_wav)

    def test_chapter_builders_partition_uses_en_normalization(self) -> None:
        texts = ["$120K MRR", "ok"]
        # Under lang="en", "$120K MRR" expands to "one hundred twenty thousand dollars M R R" (much heavier than "ok")
        segs = [{"text": f"w{i}", "start": i * 0.1, "end": (i + 1) * 0.1} for i in range(10)]
        buckets = chapter_builders._partition_aligned_segments(segs, texts, lang="en")
        self.assertEqual(len(buckets), 2)
        self.assertGreaterEqual(len(buckets[0]), 8)
        self.assertGreaterEqual(len(buckets[1]), 1)

    def test_en_canvas_copy_diet_and_clause_length_linter(self) -> None:
        # 1. Crisp English canvas passes with zero warnings (metadata keys like icon/tone/filePath ignored)
        clean_data = {
            "badge": "UNIT ECONOMICS",
            "title": "Why Annual Paywalls Bleed Cash",
            "subtitle": "Apple takes 30% past $1M while Meta bills T+1.",
            "pills": ["$59.99/yr Plan", "14% Refund Drag", "33-Day Float"],
            "icon": "shield",
            "tone": "amber",
            "filePath": "scripts/vstudio/very_long_internal_metadata_path_name_for_testing.py",
        }
        self.assertEqual(bv.audit_scene_canvas_copy("ch1_s1", "chapter_card", clean_data), [])

        # 2. Bloated English pills, titles, subtitles, pill lists, and overall canvas word count trigger warnings
        bloated_data = {
            "badge": "THIS BADGE HAS FAR TOO MANY WORDS",
            "title": "This Card Title Reads Like An Entire Academic Research Paper Paragraph",
            "subtitle": (
                "Here is a sprawling multi-clause prose explanation that belongs in spoken narration "
                "rather than being crammed onto a minimalist editorial Remotion slide card."
            ),
            "pills": [
                "Step one analyze every single user review in full detail",
                "Short Pill",
            ],
            "nodes": [
                {"title": "Node One", "detail": "Extra filler copy to push total canvas English words well beyond sixty five words total."},
                {"title": "Node Two", "detail": "Another long block of verbose text describing every operational step in exhaustive prose."},
                {"title": "Node Three", "detail": "Final redundant paragraph explaining the exact same conclusion again in twenty extra words."},
            ],
        }
        warns = bv.audit_scene_canvas_copy("ch1_s2", "flow_3node", bloated_data)
        self.assertTrue(any("data.badge" in w and "Canvas Copy Diet" in w for w in warns), warns)
        self.assertTrue(any("data.title" in w and "Canvas Copy Diet" in w for w in warns), warns)
        self.assertTrue(any("data.subtitle" in w and "Canvas Copy Diet" in w for w in warns), warns)
        self.assertTrue(any("data.pills[0]" in w and "Canvas Copy Diet" in w for w in warns), warns)
        self.assertTrue(any("Canvas Overload" in w and "EN words" in w for w in warns), warns)

        # 3. Evidence/code primitives still skip total canvas word overload
        ev_warns = bv.audit_scene_canvas_copy(
            "ch1_s3",
            "evidence_clip",
            {
                "docTitle": "App Store Reviews",
                "excerpts": [{"text": " ".join(["word"] * 80)}],
            },
        )
        self.assertFalse(any("Canvas Overload" in w for w in ev_warns), ev_warns)

        # 4. Mixed CJK+EN scene keeps CJK semantics without false EN total overload
        mixed_data = {
            "badge": "AI 拆解",
            "title": "SaaS 增长飞轮",
            "subtitle": "月入 $50K 的真实净利账本",
        }
        self.assertEqual(bv.audit_scene_canvas_copy("ch1_s4", "chapter_card", mixed_data), [])

        # 5. Pure-English spoken clause length guard (>16 words or >90 chars)
        en_proj = {
            "slug": "en_lint_demo",
            "default_preset": "en",
            "chapters": [
                {
                    "title": "Hook",
                    "scenes": [
                        {
                            "id": "ch1_s1",
                            "primitive": "chapter_card",
                            "clauses": [
                                {"text": "Apple doubles its cut from 15% to 30% past $1M.", "zh_text": "过百万美金后苹果抽成翻倍。"},
                                {
                                    "text": (
                                        "Wait, why did this aggressively marketed annual subscription paywall trigger "
                                        "such a massive wave of refunds and chargebacks across iOS users?"
                                    ),
                                    "zh_text": "为什么这个激进年付墙引发了大规模退款？",
                                },
                            ],
                            "data": {"headline": "The $1M Apple Cliff", "subheadline": "15% jumps straight to 30%."},
                        }
                    ],
                }
            ],
        }
        proj_warns = bv.lint_project(copy.deepcopy(en_proj), strict_sync=False, warn_missing_oov_dict=False)
        cap_warns = [w for w in proj_warns if "[Caption Length]" in w]
        self.assertEqual(len(cap_warns), 1, cap_warns)
        self.assertIn("EN display_text", cap_warns[0])


if __name__ == "__main__":
    unittest.main()
