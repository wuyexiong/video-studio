import copy
import json
import sys
import unittest
from pathlib import Path

import numpy as np

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import build_video as bv  # noqa: E402


class TestBuildVideoUnit(unittest.TestCase):
    def setUp(self) -> None:
        sample_path = REPO_ROOT / "examples" / "sample_project.json"
        self.sample_proj = json.loads(sample_path.read_text(encoding="utf-8"))

    def test_sample_project_strict_lint_zero_warnings(self) -> None:
        warns = bv.lint_project(copy.deepcopy(self.sample_proj), strict_sync=True)
        self.assertEqual(warns, [])

    def test_lint_rejects_empty_and_invalid_structures(self) -> None:
        with self.assertRaises(ValueError):
            bv.lint_project({"chapters": []})

        no_scenes = copy.deepcopy(self.sample_proj)
        no_scenes["chapters"][0]["scenes"] = []
        with self.assertRaises(ValueError):
            bv.lint_project(no_scenes)

        no_clauses = copy.deepcopy(self.sample_proj)
        no_clauses["chapters"][0]["scenes"][0]["clauses"] = []
        with self.assertRaises(ValueError):
            bv.lint_project(no_clauses)

        bad_prim = copy.deepcopy(self.sample_proj)
        bad_prim["chapters"][0]["scenes"][0]["primitive"] = "non_existent_primitive"
        with self.assertRaises(ValueError):
            bv.lint_project(bad_prim)

    def test_lint_emoji_and_subtitle_sync_guards(self) -> None:
        emoji_proj = copy.deepcopy(self.sample_proj)
        emoji_proj["chapters"][0]["scenes"][0]["data"]["pills"] = ["🔍 真实样本"]
        warns = bv.lint_project(emoji_proj, strict_sync=True)
        self.assertTrue(any("[No-Emoji Policy]" in w for w in warns))

        desync_proj = copy.deepcopy(self.sample_proj)
        desync_proj["chapters"][0]["scenes"][0]["clauses"][0]["display_text"] = "为什么 90% 工具活不过首周？"
        with self.assertRaises(ValueError):
            bv.lint_project(desync_proj, strict_sync=True)

    def test_normalize_tts_text(self) -> None:
        self.assertEqual(bv.normalize_tts_text("$1,000万", lang="zh"), "1000 万美元")
        self.assertEqual(bv.normalize_tts_text("使用SwipeWipe和yt-dlp。", lang="zh"), "使用 Swipe Wipe 和 yt dlp。")
        self.assertEqual(bv.normalize_tts_text("macOS 和 iPhone", lang="zh"), "macOS 和 iPhone")

    def test_compute_semantic_pause_ms_simplified_and_traditional(self) -> None:
        for q in ("为什么差这么多。", "这真的有用吗。", "怎么会这样", "為什麼差這麼多。"):
            self.assertGreaterEqual(bv.compute_semantic_pause_ms(q, None, False, False), 520)

        for c in ("不过事情没那么简单", "最关键的是这个", "反过来想", "不過事情沒那麼簡單"):
            self.assertGreaterEqual(bv.compute_semantic_pause_ms("这是第一句，", c, False, False), 240)

        plain = bv.compute_semantic_pause_ms("这是第一句，", "紧接着第二句。", False, False)
        self.assertLess(plain, 200)

    def test_compact_intra_clause_silences(self) -> None:
        sr = 48000
        t1 = np.linspace(0, 0.30, int(0.30 * sr), endpoint=False)
        seg1 = 0.20 * np.sin(2 * np.pi * 220.0 * t1).astype(np.float32)
        gap = np.zeros(int(0.90 * sr), dtype=np.float32)
        t2 = np.linspace(0, 0.30, int(0.30 * sr), endpoint=False)
        seg2 = 0.20 * np.sin(2 * np.pi * 330.0 * t2).astype(np.float32)
        wav = np.concatenate([seg1, gap, seg2])

        chars = [
            {"text": "前", "start": 0.02, "end": 0.28},
            {"text": "后", "start": 1.22, "end": 1.48},
        ]
        comp_wav, comp_chars = bv.compact_intra_clause_silences(wav, sr, chars, ref_text="前后")
        self.assertLess(len(comp_wav) / float(sr), 0.90)
        self.assertLess(comp_chars[1]["start"], 0.65)
        self.assertGreater(comp_chars[1]["end"], comp_chars[1]["start"])

    def test_partition_aligned_segments(self) -> None:
        texts = ["第一句有四个字", "第二句也有五个字啊", "最后一句收尾"]
        segs = [{"text": ch, "start": i * 0.1, "end": (i + 1) * 0.1} for i, ch in enumerate("".join(texts))]
        buckets = bv._partition_aligned_segments(segs, texts)
        self.assertEqual(len(buckets), 3)
        self.assertEqual(sum(len(b) for b in buckets), len(segs))
        self.assertTrue(all(len(b) > 0 for b in buckets))

        # Edge cases: empty texts / empty segments / fewer segments than texts
        self.assertEqual(bv._partition_aligned_segments(segs, []), [])
        self.assertEqual(bv._partition_aligned_segments([], ["a", "b"]), [[], []])
        short_buckets = bv._partition_aligned_segments([{"text": "x", "start": 0.0, "end": 0.1}], ["a", "b", "c"])
        self.assertEqual(sum(len(b) for b in short_buckets), 1)

    def test_runtime_hash_lazy_runtime_and_concat_escape(self) -> None:
        h = bv.compute_runtime_source_hash()
        self.assertEqual(len(h), 12)
        self.assertTrue(all(c in "0123456789abcdef" for c in h))

        rt = bv._LazyTTSRuntime(enable_asr_guard=True)
        self.assertFalse(rt._tts_ready)
        self.assertIsNone(rt._aligner)
        self.assertFalse(rt._asr_loaded)

        escaped = bv._ffmpeg_concat_escape(Path("/tmp/it's_a_test/ch01.mp4"))
        self.assertEqual(escaped, "/tmp/it'\\''s_a_test/ch01.mp4")


if __name__ == "__main__":
    unittest.main()
