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

        # English brand phonetic respelling in tts_text (Beehiiv -> Beehive, LnkFlow -> Link Flow) must pass strict_sync
        respell_proj = copy.deepcopy(self.sample_proj)
        respell_proj["chapters"][0]["scenes"][0]["clauses"][0] = {
            "display_text": "像 Beehiiv 与 LnkFlow 分成达 60%",
            "tts_text": "像 Beehive 与 Link Flow 分成达百分之六十，",
        }
        self.assertEqual(bv.lint_project(respell_proj, strict_sync=True), [])

    def test_normalize_tts_text(self) -> None:
        self.assertEqual(bv.normalize_tts_text("$1,000万", lang="zh"), "1000 万美元")
        self.assertEqual(bv.normalize_tts_text("使用SwipeWipe和yt-dlp。", lang="zh"), "使用 Swipe Wipe 和 yt dlp。")
        self.assertEqual(bv.normalize_tts_text("macOS 和 iPhone", lang="zh"), "macOS 和 iPhone")
        self.assertEqual(
            bv.normalize_tts_text("用Next.js编辑SKILL.md提速3.2x，支持1920x1080。", lang="zh"),
            "用 nextjs 编辑 skill 点 M D 提速 3.2 倍，支持 1920 乘 1080。",
        )
        self.assertEqual(
            bv.normalize_tts_text("连接Supabase和FastAPI读取config.json和.env配置，兼容SaaS与LoRA与IDE", lang="zh"),
            "连接 supabase 和 fastapi 读取 config 点 json 和点 env 配置，兼容 saas 与 lora 与 IDE",
        )
        self.assertEqual(
            bv.normalize_tts_text("Edit SKILL.md and .env", lang="en"),
            "Edit skill dot M D and dot env",
        )
        self.assertEqual(
            bv.normalize_tts_text("PLAUD重28g厚3mm，50ms唤醒Wi-Fi，融完$22M，跑Qwen3-0.6B Q8常驻L1与20MB，打开sea.plaud.ai和llama.cpp", lang="zh"),
            "plaud 重 28 克厚 3 毫米，50 毫秒唤醒 wifi，融完 2200 万美元，跑 qwen 3 0.6 B Q 8 常驻 L 1 与 20 MB，打开 sea 点 plaud 点 AI 和 llama 点 CPP",
        )

    def test_coherent_scene_clause_grouping_and_join(self) -> None:
        joined = bv._join_group_clauses(
            ["大模型塞得下百万字，", "为什么还是会失忆？", "很多人以为变笨了。", "其实是缓存满了"],
            resolved_lang="zh",
        )
        self.assertEqual(joined, "大模型塞得下百万字，为什么还是会失忆？很多人以为变笨了。其实是缓存满了。")

        reg_mock = {
            "default_voice": "hahaxiong",
            "voices": {
                "hahaxiong": {"default_preset": "chat", "presets": {"chat": {}, "mix": {}, "zh": {}}},
                "female_01": {"default_preset": "mix", "presets": {"mix": {}}},
            },
        }
        pure_zh_5 = [
            {"display_text": "大模型明明塞得下百万字上下文，"},
            {"display_text": "为什么聊到一半还是会突然失忆？"},
            {"display_text": "很多人以为是模型变笨了。"},
            {"display_text": "但扒开底层的注意力矩阵就会发现，"},
            {"display_text": "真正吃空算力的罪魁祸首其实是键值缓存。"},
        ]
        groups_zh = bv._plan_scene_clause_groups(pure_zh_5, sc_voice="hahaxiong", preset=None, reg=reg_mock)
        self.assertEqual(len(groups_zh), 1)
        self.assertEqual(groups_zh[0][0], [0, 1, 2, 3, 4])
        self.assertEqual(groups_zh[0][3], "chat")

        # Smart Hybrid Clause Grouping: bilingual CJK+English clauses isolate while pure-Chinese neighbors stay grouped
        hybrid_5 = [
            {"display_text": "大模型明明塞得下百万字 Context，"},
            {"display_text": "为什么聊到一半还是会突然失忆？"},
            {"display_text": "很多人以为是模型变笨了。"},
            {"display_text": "但扒开底层的注意力矩阵就会发现，"},
            {"display_text": "真正吃空算力的罪魁祸首其实是 KV Cache。"},
        ]
        groups_hyb = bv._plan_scene_clause_groups(hybrid_5, sc_voice="hahaxiong", preset=None, reg=reg_mock)
        self.assertEqual([g[0] for g in groups_hyb], [[0], [1, 2, 3], [4]])
        self.assertTrue(all(g[3] == "chat" for g in groups_hyb))

        mixed_voice_clauses = [
            {"display_text": "第一句主讲，"},
            {"display_text": "第二句还是主讲。"},
            {"display_text": "第三句切换副播提问？", "voice": "female_01"},
        ]
        groups_mv = bv._plan_scene_clause_groups(mixed_voice_clauses, sc_voice="hahaxiong", preset=None, reg=reg_mock)
        self.assertEqual([g[0] for g in groups_mv], [[0, 1], [2]])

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

    def test_parse_remotion_studio_html_and_multi_agent_port_isolation(self) -> None:
        import tempfile

        double_encoded_html = (
            '<html><body><script>window.remotion_projectName = "runtime";</script>'
            '<script>window.remotion_inputProps = "{\\"slug\\":\\"appitstudio_mac_117k\\",'
            '\\"projectTitle\\":\\"Appit 拆解\\",\\"publicRoot\\":\\"/tmp/pub_a\\",'
            '\\"bundleVersion\\":\\"abc123def456\\",\\"mode\\":\\"preview\\"}";</script></body></html>'
        )
        parsed = bv.parse_remotion_studio_html(double_encoded_html, port=3310)
        self.assertEqual(parsed["status"], "remotion")
        self.assertEqual(parsed["slug"], "appitstudio_mac_117k")
        self.assertEqual(parsed["projectTitle"], "Appit 拆解")
        self.assertEqual(parsed["publicRoot"], "/tmp/pub_a")
        self.assertEqual(parsed["bundleVersion"], "abc123def456")

        non_remotion_html = "<html><body><h1>Vite App</h1></body></html>"
        self.assertEqual(bv.parse_remotion_studio_html(non_remotion_html, port=3310)["status"], "other")

        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            pub_dir = tmp_root / "public"
            ws_a = tmp_root / "ws_appit"
            ws_b = tmp_root / "ws_chatbox"
            ws_c = tmp_root / "ws_chatbox_clone"
            ws_a.mkdir()
            ws_b.mkdir()
            ws_c.mkdir()

            # Cross-workspace slug collision protection
            key_b = bv.resolve_preview_key("same_slug", ws_b, public_root=pub_dir)
            self.assertEqual(key_b, "preview_same_slug")
            (pub_dir / key_b).mkdir(parents=True)
            (pub_dir / key_b / "preview_bundle.json").write_text(
                json.dumps({"projectDir": str(ws_b.resolve())}),
                encoding="utf-8",
            )
            self.assertEqual(bv.resolve_preview_key("same_slug", ws_b, public_root=pub_dir), "preview_same_slug")
            key_c = bv.resolve_preview_key("same_slug", ws_c, public_root=pub_dir)
            self.assertNotEqual(key_c, key_b)
            self.assertTrue(key_c.startswith("preview_same_slug_"))

            # Multi-agent port selection: 3310 occupied by legacy appitstudio -> ws_b auto-picks 3311
            port_states = {
                3310: {
                    "status": "remotion",
                    "port": 3310,
                    "slug": "appitstudio_mac_117k",
                    "previewKey": "",
                    "projectDir": "",
                    "projectTitle": "Appit",
                },
                3311: {"status": "free", "port": 3311},
                3312: {"status": "free", "port": 3312},
            }
            p_auto, running_auto, conflict_auto = bv.choose_studio_port_from_states(
                proj_dir=ws_b,
                slug="chat_ai_teardown",
                preview_key="preview_chat_ai_teardown",
                requested_port=None,
                cached_port=None,
                inspector=lambda p: port_states.get(p, {"status": "free", "port": p}),
            )
            self.assertEqual((p_auto, running_auto, conflict_auto), (3311, False, None))

            # Explicit --preview-port 3310 when 3310 belongs to another project -> shifts to 3311 with conflict_info
            p_shift, running_shift, conflict_shift = bv.choose_studio_port_from_states(
                proj_dir=ws_b,
                slug="chat_ai_teardown",
                preview_key="preview_chat_ai_teardown",
                requested_port=3310,
                cached_port=None,
                inspector=lambda p: port_states.get(p, {"status": "free", "port": p}),
            )
            self.assertEqual(p_shift, 3311)
            self.assertFalse(running_shift)
            self.assertIsNotNone(conflict_shift)
            self.assertEqual(conflict_shift["slug"], "appitstudio_mac_117k")

            # Once ws_b is running on 3311, re-running --preview reuses 3311 instead of opening 3312
            port_states[3311] = {
                "status": "remotion",
                "port": 3311,
                "slug": "chat_ai_teardown",
                "previewKey": "preview_chat_ai_teardown",
                "projectDir": str(ws_b.resolve()),
                "projectTitle": "Chat AI 深度取证拆解",
            }
            p_reuse, running_reuse, conflict_reuse = bv.choose_studio_port_from_states(
                proj_dir=ws_b,
                slug="chat_ai_teardown",
                preview_key="preview_chat_ai_teardown",
                requested_port=None,
                cached_port=None,
                inspector=lambda p: port_states.get(p, {"status": "free", "port": p}),
            )
            self.assertEqual((p_reuse, running_reuse, conflict_reuse), (3311, True, None))

    def test_bilingual_asr_guard_and_coarticulation_audit(self) -> None:
        ok1, miss1 = bv._verify_english_tokens_in_asr("帮 AI 跑完 Claude Code 和 API，", "帮 ai 跑完 cloud code 和 a p i")
        self.assertTrue(ok1)
        self.assertEqual(miss1, [])

        ok_slur, miss_slur = bv._verify_english_tokens_in_asr("给 AI 配一套 Agent", "dipay 一套一整")
        self.assertFalse(ok_slur)
        self.assertIn("AI", miss_slur)
        self.assertIn("Agent", miss_slur)

        ok_x, miss_x = bv._verify_english_tokens_in_asr("在 X 上爆火", "在 exam 爆火")
        self.assertFalse(ok_x)
        self.assertEqual(miss_x, ["X"])

        coart_warns = bv.audit_bilingual_prosody("ch1_s1", "给 AI 配一套，跟 Claude 一起在 X 上发帖", "给 AI 配一套，跟 Claude 一起在 X 上发帖")
        self.assertEqual(len([w for w in coart_warns if "[Coarticulation Risk]" in w]), 3)

    def test_4k_render_cmd_defaults_to_compact_crf_not_videotoolbox_32m_bloat(self) -> None:
        cmd_4k = bv.build_remotion_render_cmd(
            remotion_bin=Path("/bin/remotion"),
            comp_id="Studio16x9",
            chap_mp4=Path("/tmp/ch01.mp4"),
            export_pub_root=Path("/tmp/pub"),
            props_file=Path("/tmp/props.json"),
            chrome_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            render_scale=2,
            crf=17,
            hardware_encoding=False,
            concurrency="10",
        )
        self.assertIn("--scale=2", cmd_4k)
        self.assertIn("--crf=17", cmd_4k)
        self.assertNotIn("--video-bitrate=32M", cmd_4k)
        self.assertNotIn("--hardware-acceleration=if-possible", cmd_4k)

        cmd_4k_hw = bv.build_remotion_render_cmd(
            remotion_bin=Path("/bin/remotion"),
            comp_id="Studio16x9",
            chap_mp4=Path("/tmp/ch01.mp4"),
            export_pub_root=Path("/tmp/pub"),
            props_file=Path("/tmp/props.json"),
            chrome_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            render_scale=2,
            hardware_encoding=True,
        )
        self.assertIn("--hardware-acceleration=if-possible", cmd_4k_hw)
        self.assertNotIn("--crf=17", cmd_4k_hw)


if __name__ == "__main__":
    unittest.main()
