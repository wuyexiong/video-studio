import copy
import json
import subprocess
import sys
import tempfile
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
        self.assertEqual(bv.normalize_tts_text("$1,000万", lang="zh"), "一千万美元")
        self.assertEqual(bv.normalize_tts_text("使用SwipeWipe和yt-dlp。", lang="zh"), "使用 Swipe Wipe 和 yt dlp。")
        self.assertEqual(bv.normalize_tts_text("macOS 和 iPhone", lang="zh"), "macOS 和 iPhone")
        self.assertEqual(
            bv.normalize_tts_text("用Next.js编辑SKILL.md提速3.2x，支持1920x1080。", lang="zh"),
            "用 nextjs 编辑 skill 点 M D 提速三点二倍，支持一千九百二十乘一千零八十。",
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
            "plaud 重二十八克厚三毫米，五十毫秒唤醒 wifi，融完两千两百万美元，跑 qwen 3 0.6 B Q 8 常驻 L 1 与 20 MB，打开 sea 点 plaud 点 AI 和 llama 点 CPP",
        )
        # Regression: 3+ digit Chinese quantified cardinals ('200 次', '7,000 篇', '110 万', '前 2 秒')
        # must NEVER fall through to GPT-SoVITS digit-by-digit RE_DEFAULT_NUM ('二零零次') or stiff '前二秒'
        self.assertEqual(bv.normalize_tts_text("结果发出去只有 200 次播放。", lang="zh"), "结果发出去只有两百次播放。")
        self.assertEqual(
            bv.normalize_tts_text("第一条冲到 180 万播放，第二条突破 200 万，单条拿下 110 万。", lang="zh"),
            "第一条冲到一百八十万播放，第二条突破两百万，单条拿下一百一十万。",
        )
        self.assertEqual(
            bv.normalize_tts_text("前 2 秒立悬念，0.5s 刹停，分析 7,000 篇报道，转化率 84.5%。", lang="zh"),
            "前两秒立悬念，零点五秒刹停，分析七千篇报道，转化率百分之八十四点五。",
        )
        self.assertEqual(
            bv.normalize_tts_text("200~300 次播放，3-5 分钟看完，200+ 款工具，第 2 条铁律，2 两茶叶。", lang="zh"),
            "两百到三百次播放，三到五分钟看完，两百多款工具，第二条铁律，二两茶叶。",
        )
        # Calendar years, alphanumeric model/layer tags, HTTP status pages, and port numbers must NOT become cardinals
        self.assertEqual(
            bv.normalize_tts_text("2026 年发布 v2 版，常驻 L1 层，报错 404 页面与 3310 端口。", lang="zh"),
            "二零二六年发布 V 2 版，常驻 L 1 层，报错 404 页面与 3310 端口。",
        )
        # Universal default-cardinal + code/version blacklist: arbitrary nouns without commas or quantifiers,
        # bare numeric ranges, decimals, and year prepositions vs exempt ports/HTTP/versions/IDs/hotlines/ratios
        self.assertEqual(
            bv.normalize_tts_text("31,000 多粉丝全靠极少数爆款带来。", lang="zh"),
            "三万一千多粉丝全靠极少数爆款带来。",
        )
        self.assertEqual(
            bv.normalize_tts_text("31,000 粉丝加上 500+ 订阅，月活涨到 12,500，总曝光破 30,000+。", lang="zh"),
            "三万一千粉丝加上五百多订阅，月活涨到一万两千五百，总曝光破三万多。",
        )
        self.assertEqual(
            bv.normalize_tts_text("涨到 31000 粉丝，一共 500 订阅，卖了 300 份，涨到 2000 左右。", lang="zh"),
            "涨到三万一千粉丝，一共五百订阅，卖了三百份，涨到两千左右。",
        )
        self.assertEqual(
            bv.normalize_tts_text("200~500 粉丝，从 1000 到 3000 读者，得分 9.8，1 比 2 变成 200。", lang="zh"),
            "两百到五百粉丝，从一千到三千读者，得分九点八，一比二变成两百。",
        )
        self.assertEqual(
            bv.normalize_tts_text("从 2022 到 2026 年，模型在 2025 实现突破，早在 2022 还未普及。", lang="zh"),
            "从二零二二到二零二六年，模型在二零二五实现突破，早在二零二二还未普及。",
        )
        self.assertEqual(
            bv.normalize_tts_text("今年 Claude Opus 4.6 和 Python 3.12 跑在 RTX 4090 上。", lang="zh"),
            "今年 Claude Opus 4.6 和 Python 3.12 跑在 RTX 4090 上。",
        )
        self.assertEqual(
            bv.normalize_tts_text("接口直接 502 了，返回 503，验证码 007921，拨打 12345，打 110，手机 13800138000。", lang="zh"),
            "接口直接 502 了，返回 503，验证码 007921，拨打 12345，打 110，手机 13800138000。",
        )
        self.assertEqual(
            bv.normalize_tts_text("比例 16:9，时间戳 04:38，地址 127.0.0.1，版本 3.11.2。", lang="zh"),
            "比例 16:9，时间戳 04:38，地址 127.0.0.1，版本 3.11.2。",
        )
        # Honorific expansion ('Mr Beast'/'Mr. Beast'/'MrBeast' -> 'Mister Beast', 'Dr. Smith' -> 'Doctor Smith')
        # must NEVER clobber all-caps tech initialisms ('MR', 'DR')
        self.assertEqual(
            bv.normalize_tts_text("像 5 亿粉的 Mr Beast 和 Mr.Beast 一样，请教 Dr. Karpathy 和 Dr Smith。", lang="zh"),
            "像五亿粉的 Mister Beast 和 Mister Beast 一样，请教 Doctor Karpathy 和 Doctor Smith。",
        )
        self.assertEqual(
            bv.normalize_tts_text("MrBeast 聊到 Mr. 李，同时合并一个 MR 与 PR，网站 DR 达到 70。", lang="zh"),
            "Mister Beast 聊到 Mister 李，同时合并一个 MR 与 PR，网站 DR 达到七十。",
        )
        self.assertEqual(
            bv.normalize_tts_text("做海外 SaaS 产品的时候，我一般会先花一天时间写好一个清爽的 Landing Page。", lang="zh"),
            "做海外 saas 产品的时候，我一般会先花一天时间写好一个清爽的 Landing Page。",
        )

    def test_coherent_scene_clause_grouping_and_join(self) -> None:
        joined = bv._join_group_clauses(
            ["大模型塞得下百万字，", "为什么还是会失忆？", "很多人以为变笨了。", "其实是缓存满了"],
            resolved_lang="zh",
        )
        self.assertEqual(joined, "大模型塞得下百万字，为什么还是会失忆？很多人以为变笨了。其实是缓存满了。")

        reg_mock = {
            "default_voice": "narrator",
            "voices": {
                "narrator": {"default_preset": "chat", "presets": {"chat": {}, "mix": {}, "zh": {}}},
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
        groups_zh = bv._plan_scene_clause_groups(pure_zh_5, sc_voice="narrator", preset=None, reg=reg_mock)
        self.assertEqual(len(groups_zh), 1)
        self.assertEqual(groups_zh[0][0], [0, 1, 2, 3, 4])
        self.assertEqual(groups_zh[0][3], "chat")

        # Coherent Bilingual Grouping: everyday bilingual CJK+English clauses stay grouped in cut0 for smooth flow
        hybrid_5 = [
            {"display_text": "大模型明明塞得下百万字 Context，"},
            {"display_text": "为什么聊到一半还是会突然失忆？"},
            {"display_text": "很多人以为是模型变笨了。"},
            {"display_text": "但扒开底层的注意力矩阵就会发现，"},
            {"display_text": "真正吃空算力的罪魁祸首其实是 KV Cache。"},
        ]
        groups_hyb = bv._plan_scene_clause_groups(hybrid_5, sc_voice="narrator", preset=None, reg=reg_mock)
        self.assertEqual([g[0] for g in groups_hyb], [[0, 1, 2, 3, 4]])
        self.assertTrue(all(g[3] == "chat" for g in groups_hyb))

        # Everyday AI/SOP interspersed with Chinese stays ONE smooth group instead of fragmenting neighbors
        bilingual_flow = [
            {"display_text": "录成数字 SOP 产品，零成本无限卖。"},
            {"display_text": "再建一个同频社群把人聚在一起。"},
            {"display_text": "世界越靠 AI 提效，真人连接越稀缺，"},
            {"display_text": "作者坦言没进社群早就放弃了。"},
        ]
        groups_bf = bv._plan_scene_clause_groups(bilingual_flow, sc_voice="narrator", preset=None, reg=reg_mock)
        self.assertEqual([g[0] for g in groups_bf], [[0, 1, 2, 3]])

        # Ultra-dense English clause (>= 5 English tokens) still isolates cleanly while normal neighbors stay grouped
        dense_en_scene = [
            {"display_text": "先看第一句正常中文说明，"},
            {"display_text": "用 Claude Code 配 Playwright MCP 跑 E2E CI CD，"},
            {"display_text": "再看最后两句正常中文收尾，"},
            {"display_text": "这里只带一个 AI 词也能连读。"},
        ]
        groups_dense = bv._plan_scene_clause_groups(dense_en_scene, sc_voice="narrator", preset=None, reg=reg_mock)
        self.assertEqual([g[0] for g in groups_dense], [[0], [1], [2, 3]])

        mixed_voice_clauses = [
            {"display_text": "第一句主讲，"},
            {"display_text": "第二句还是主讲。"},
            {"display_text": "第三句切换副播提问？", "voice": "female_01"},
        ]
        groups_mv = bv._plan_scene_clause_groups(mixed_voice_clauses, sc_voice="narrator", preset=None, reg=reg_mock)
        self.assertEqual([g[0] for g in groups_mv], [[0, 1], [2]])

    def test_compute_semantic_pause_ms_simplified_and_traditional(self) -> None:
        for q in ("为什么差这么多。", "这真的有用吗。", "怎么会这样", "為什麼差這麼多。"):
            base_q = bv.compute_semantic_pause_ms(q, None, False, False)
            fast_q = bv.compute_semantic_pause_ms(q, None, False, False, speed_factor=1.18)
            self.assertGreaterEqual(base_q, 520)
            self.assertLess(fast_q, base_q)

        for c in ("不过事情没那么简单", "最关键的是这个", "反过来想", "不過事情沒那麼簡單"):
            self.assertGreaterEqual(bv.compute_semantic_pause_ms("这是第一句，", c, False, False), 240)

        plain = bv.compute_semantic_pause_ms("这是第一句，", "紧接着第二句。", False, False)
        self.assertLess(plain, 200)

        # Default keeps single-speaker preset consistency across avatarMoods; opt-in auto_mood_presets routes hook/alert
        reg_emo = {
            "default_voice": "narrator",
            "voices": {
                "narrator": {"default_preset": "chat", "presets": {"chat": {}, "mix": {}, "hook": {}, "alert": {}}},
            },
        }
        emo_clauses = [
            {"display_text": "最崩溃的瞬间是什么？", "avatarMood": "question"},
            {"display_text": "编辑器一重开全军覆没。", "avatarMood": "alert"},
            {"display_text": "我们看底层实现细节。"},
        ]
        default_groups = bv._plan_scene_clause_groups(emo_clauses, sc_voice="narrator", preset=None, reg=reg_emo)
        self.assertEqual([g[0] for g in default_groups], [[0, 1, 2]])
        self.assertEqual([g[3] for g in default_groups], ["chat"])
        emo_groups = bv._plan_scene_clause_groups(
            emo_clauses, sc_voice="narrator", preset=None, reg=reg_emo, auto_mood_presets=True
        )
        self.assertEqual([g[3] for g in emo_groups], ["hook", "alert", "chat"])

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

        # Short natural breath valley (40ms quiet dip) at internal comma gets gently extended;
        # continuous co-articulated voiced speech (no valley) and numeric '41,786' must NEVER be chopped!
        from vstudio.audio_guards import ensure_comma_pauses
        short_breath = np.zeros(int(sr * 0.045), dtype=np.float32)
        breathed = np.concatenate([seg1, short_breath, seg2])
        breathed_chars = [
            {"text": "桌", "start": 0.02, "end": 0.30},
            {"text": "人", "start": 0.345, "end": 0.625},
        ]
        fixed_wav, fixed_chars = ensure_comma_pauses(breathed, sr, breathed_chars, ref_text="桌，人")
        gap_after = fixed_chars[1]["start"] - fixed_chars[0]["end"]
        self.assertGreaterEqual(gap_after, 0.14)
        self.assertAlmostEqual(len(fixed_wav) / float(sr), len(breathed) / float(sr) + (gap_after - 0.045), delta=0.02)
        # Idempotency check: second call leaves an already-healthy comma untouched
        fixed_wav2, fixed_chars2 = ensure_comma_pauses(fixed_wav, sr, fixed_chars, ref_text="桌，人")
        self.assertEqual(len(fixed_wav2), len(fixed_wav))
        self.assertEqual(fixed_chars2, fixed_chars)
        # Acoustic valley guard: continuous loud co-articulated speech (0ms dip) must NOT be harshly chopped
        glued = np.concatenate([seg1, seg2])
        glued_chars = [
            {"text": "桌", "start": 0.02, "end": 0.30},
            {"text": "人", "start": 0.30, "end": 0.58},
        ]
        untouched_wav, untouched_chars = ensure_comma_pauses(glued, sr, glued_chars, ref_text="桌，人")
        self.assertEqual(len(untouched_wav), len(glued))
        self.assertEqual(untouched_chars, glued_chars)
        # Numeric thousand separator must never trigger comma breath
        num_chars = [
            {"text": "四", "start": 0.02, "end": 0.15},
            {"text": "万", "start": 0.15, "end": 0.30},
            {"text": "一", "start": 0.30, "end": 0.45},
        ]
        num_wav, num_chars2 = ensure_comma_pauses(breathed, sr, num_chars, ref_text="41,786")
        self.assertEqual(len(num_wav), len(breathed))
        self.assertEqual(num_chars2, num_chars)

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

        # Honorific Whisper equivalents: 'Mister Beast' matches 'Mr. Beast' / 'MrBeast' but rejects 'MRR'
        ok_mr1, miss_mr1 = bv._verify_english_tokens_in_asr("像五亿粉的 Mister Beast 一样", "像五亿粉的 Mr. Beast 一样")
        self.assertTrue(ok_mr1)
        self.assertEqual(miss_mr1, [])
        ok_mr2, miss_mr2 = bv._verify_english_tokens_in_asr("像五亿粉的 Mister Beast 一样", "像五亿粉的 MrBeast 一样")
        self.assertTrue(ok_mr2)
        ok_mrr, miss_mrr = bv._verify_english_tokens_in_asr("像五亿粉的 Mister Beast 一样", "像五亿粉的 MRR 一样")
        self.assertFalse(ok_mrr)
        self.assertIn("Mister", miss_mrr)
        ok_dr, _ = bv._verify_english_tokens_in_asr("Doctor Smith 提出", "Dr. Smith 提出")
        self.assertTrue(ok_dr)

        # OOV dictionary unavailable emits explicit [OOV Audit Skipped] on bilingual projects when warn_missing_oov_dict=True
        from unittest import mock
        from vstudio import linter as v_linter

        bi_proj = copy.deepcopy(self.sample_proj)
        bi_proj["chapters"][0]["scenes"][0]["clauses"] = ["用 OpenClaw 跑完整套测试，"]
        with tempfile.TemporaryDirectory() as missing_dir:
            with mock.patch.object(v_linter, "VOICE_CLONE_ROOT", Path(missing_dir)), mock.patch.object(
                v_linter, "_KNOWN_EN_VOCAB_CACHE", None
            ), mock.patch.object(v_linter, "_KNOWN_EN_VOCAB_REASON", ""):
                warns_oov = v_linter.lint_project(copy.deepcopy(bi_proj), strict_sync=True, warn_missing_oov_dict=True)
                self.assertTrue(any("[OOV Audit Skipped]" in w for w in warns_oov), warns_oov)
                warns_quiet = v_linter.lint_project(copy.deepcopy(bi_proj), strict_sync=True, warn_missing_oov_dict=False)
                self.assertFalse(any("[OOV Audit Skipped]" in w for w in warns_quiet), warns_quiet)
                # Pure-Chinese project has no English clauses -> no OOV-skipped noise
                warns_zh = v_linter.lint_project(copy.deepcopy(self.sample_proj), strict_sync=True, warn_missing_oov_dict=True)
                self.assertFalse(any("[OOV Audit Skipped]" in w for w in warns_zh), warns_zh)

    def test_4k_render_cmd_defaults_to_compact_crf_not_videotoolbox_32m_bloat(self) -> None:
        cmd_4k = bv.build_remotion_render_cmd(
            remotion_bin=Path("/bin/remotion"),
            comp_id="Studio16x9",
            chap_mp4=Path("/tmp/ch01.mp4"),
            export_pub_root=Path("/tmp/pub"),
            props_file=Path("/tmp/props.json"),
            chrome_path="/usr/bin/chromium",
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
            chrome_path="/usr/bin/chromium",
            render_scale=2,
            hardware_encoding=True,
        )
        self.assertIn("--hardware-acceleration=if-possible", cmd_4k_hw)
        self.assertNotIn("--crf=17", cmd_4k_hw)

        cmd_bundled = bv.build_remotion_render_cmd(
            remotion_bin=Path("/bin/remotion"),
            comp_id="Studio16x9",
            chap_mp4=Path("/tmp/ch02.mp4"),
            export_pub_root=Path("/tmp/pub"),
            props_file=Path("/tmp/props2.json"),
            chrome_path="",
            entry_point="/tmp/prebuilt_bundle",
            use_prebuilt_bundle=True,
        )
        self.assertEqual(cmd_bundled[2], "/tmp/prebuilt_bundle")
        self.assertNotIn("--public-dir=/tmp/pub", cmd_bundled)
        self.assertFalse(any(a.startswith("--browser-executable=") for a in cmd_bundled))
        self.assertIn("--quiet", cmd_bundled)
        self.assertIn("--log=error", cmd_bundled)

        # Whisper numeric/percent equivalence: '62%' matches spoken '百分之六十二' (11 units total)
        self.assertEqual(bv._count_asr_spoken_units("像Beehive节省达62%"), 11)
        self.assertEqual(bv._count_asr_spoken_units("像 Beehive 节省达百分之六十二。"), 11)

    def test_compact_clause_shorthand_and_dry_preview(self) -> None:
        compact_proj = copy.deepcopy(self.sample_proj)
        compact_proj["chapters"][0]["scenes"][0]["clauses"] = [
            "挂三个终端跑 Claude Code，",
            {"text": "最烦来回切窗口点 Allow？", "pause_after_ms": 420},
            {"display_text": "像 Beehiiv 分成高达 60%", "tts_text": "像 Beehive 分成高达百分之六十。"},
        ]
        self.assertEqual(bv.lint_project(compact_proj, strict_sync=True), [])
        clauses_norm = compact_proj["chapters"][0]["scenes"][0]["clauses"]
        self.assertEqual(clauses_norm[0]["tts_text"], "挂三个终端跑 Claude Code，")
        self.assertEqual(clauses_norm[0]["display_text"], "挂三个终端跑 Claude Code")
        self.assertEqual(clauses_norm[1]["display_text"], "最烦来回切窗口点 Allow？")
        self.assertEqual(clauses_norm[1]["pause_after_ms"], 420)
        self.assertEqual(clauses_norm[2]["display_text"], "像 Beehiiv 分成高达 60%")
        self.assertEqual(clauses_norm[2]["tts_text"], "像 Beehive 分成高达百分之六十。")

        dry_chaps = bv.build_chapters_dry_preview_mode(compact_proj, speed_default=1.08, fps=30)
        self.assertEqual(len(dry_chaps[0]["captions"]), 3)
        self.assertEqual(dry_chaps[0]["captions"][0]["displayText"], "挂三个终端跑 Claude Code")

    def test_describe_primitives_and_token_budget_hygiene(self) -> None:
        desc = bv.describe_primitives("focus_hud_demo, arc_gauge_audit")
        self.assertIn("`focus_hud_demo`", desc)
        self.assertIn("`arc_gauge_audit`", desc)
        self.assertIn("blur_handoff", desc)
        self.assertIn("threshold_tripwire", desc)
        self.assertNotIn("`dual_track_pipeline_race`", desc)

        with self.assertRaises(ValueError):
            bv.describe_primitives("non_existent_primitive")

        # Verify all 40 primitives exist in both index and catalog, and token budgets stay compact
        schema_index_path = bv.SKILL_ROOT / "references" / "primitives-and-schema.md"
        catalog_path = bv.SKILL_ROOT / "references" / "primitives-catalog.md"
        skill_md_path = bv.SKILL_ROOT / "SKILL.md"
        self.assertLess(schema_index_path.stat().st_size, 20000)
        index_txt = schema_index_path.read_text(encoding="utf-8")
        catalog_txt = catalog_path.read_text(encoding="utf-8")
        for p in bv.VALID_PRIMITIVES:
            self.assertIn(f"`{p}`", index_txt)
            self.assertIn(f"`{p}`", catalog_txt)

        skill_txt = skill_md_path.read_text(encoding="utf-8")
        frontmatter = skill_txt.split("---", 2)[1]
        self.assertLess(len(frontmatter), 650)
        self.assertNotIn("Cellar/rapid-mlx/", skill_txt)

        arch_txt = (bv.SKILL_ROOT / "references" / "archetypes-and-longform.md").read_text(encoding="utf-8")
        self.assertNotIn("Dual Voice-Anchor Modulation", arch_txt)
        self.assertIn('"chat"', arch_txt)

        qa_cmd = bv.build_qa_sheet_ffmpeg_cmd(Path("/tmp/out.mp4"), Path("/tmp/qa.jpg"), 120.0)
        self.assertEqual(qa_cmd.count("-ss"), 6)
        self.assertIn("xstack=inputs=6:layout=0_0|960_0|0_540|960_540|0_1080|960_1080", " ".join(qa_cmd))

    def test_cli_subprocess_integration_and_real_qa_sheet_generation(self) -> None:
        script_path = str(bv.SKILL_ROOT / "scripts" / "build_video.py")
        py_bin = sys.executable

        # 1. Subprocess CLI: --describe-primitives
        res_desc = subprocess.run(
            [py_bin, script_path, "--describe-primitives", "chapter_card,skill_editor_spotlight"],
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertIn("`chapter_card`", res_desc.stdout)
        self.assertIn("`skill_editor_spotlight`", res_desc.stdout)
        self.assertIn("lint_cleanup", res_desc.stdout)

        with tempfile.TemporaryDirectory() as td:
            td_path = Path(td)
            proj_file = td_path / "compact_e2e.json"
            out_dir = td_path / "out"
            proj_data = {
                "slug": "compact_e2e",
                "title": "极简分句集成验收",
                "archetype": "teardown",
                "default_preset": "chat",
                "chapters": [
                    {
                        "title": "第一章",
                        "scenes": [
                            {
                                "id": "c1_s1",
                                "primitive": "chapter_card",
                                "clauses": [
                                    "挂三个终端跑 Claude Code，",
                                    {"text": "最烦来回切窗口点 Allow？"},
                                ],
                                "data": {
                                    "eyebrow": "CHAPTER 01",
                                    "headline": "零双写冗余",
                                    "subheadline": "保持平缓科普声线",
                                    "pills": ["省 Token", "零冲突"],
                                },
                            },
                            {
                                "id": "c1_s2",
                                "primitive": "dot_matrix_stat",
                                "clauses": [
                                    {"display_text": "像 Beehiiv 分成达 60%", "tts_text": "像 Beehive 分成达百分之六十。"}
                                ],
                                "data": {
                                    "totalDots": 100,
                                    "highlightDots": 60,
                                    "metricValue": "60%",
                                    "metricLabel": "佣金比例",
                                },
                            },
                        ],
                    }
                ],
            }
            proj_file.write_text(json.dumps(proj_data, ensure_ascii=False, indent=2), encoding="utf-8")

            # 2. Subprocess CLI: --lint-only --strict-sync
            res_lint = subprocess.run(
                [py_bin, script_path, "--project", str(proj_file), "--out-dir", str(out_dir), "--lint-only", "--strict-sync"],
                capture_output=True,
                text=True,
                check=True,
            )
            self.assertIn("Lint passed!", res_lint.stdout)

            # 3. Subprocess CLI: --dry-preview --no-studio --no-storyboard stages full bundle + review sheet cleanly
            res_dry = subprocess.run(
                [py_bin, script_path, "--project", str(proj_file), "--out-dir", str(out_dir), "--dry-preview", "--no-studio", "--no-storyboard"],
                capture_output=True,
                text=True,
                check=True,
            )
            self.assertIn("DRY-PREVIEW", res_dry.stdout)
            bundle_json = out_dir / ".vstudio_cache" / "studio_public" / "preview_compact_e2e" / "preview_bundle.json"
            self.assertTrue(bundle_json.is_file())
            bundle_obj = json.loads(bundle_json.read_text(encoding="utf-8"))
            caps = bundle_obj["chapters"][0]["captions"]
            self.assertEqual([c["displayText"] for c in caps], ["挂三个终端跑 Claude Code", "最烦来回切窗口点 Allow？", "像 Beehiiv 分成达 60%"])
            review_md = out_dir / "compact_e2e_script_review.md"
            self.assertTrue(review_md.is_file())
            md_txt = review_md.read_text(encoding="utf-8")
            self.assertIn("`c1_s2`", md_txt)
            self.assertIn("`TTS`: `像 Beehive 分成达百分之六十。`", md_txt)

            # 4. Real FFmpeg execution: generate_qa_contact_sheet produces valid 1920x1620 2x3 JPEG
            if Path(bv.FFMPEG).is_file():
                synth_mp4 = td_path / "synth_src.mp4"
                qa_jpg = td_path / "synth_qa_sheet.jpg"
                subprocess.run(
                    [
                        bv.FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
                        "-f", "lavfi", "-i", "color=c=#262626:s=1920x1080:r=10:d=3.0",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", str(synth_mp4),
                    ],
                    check=True,
                )
                out_qa = bv.generate_qa_contact_sheet(synth_mp4, qa_jpg, 3.0)
                self.assertEqual(out_qa, qa_jpg)
                self.assertTrue(qa_jpg.is_file())
                self.assertGreater(qa_jpg.stat().st_size, 5000)

                # 5. Real FFmpeg execution: passthrough silenceremove + PODCAST_MASTER_AF filter compatibility
                pass_wav = td_path / "pass_clean.wav"
                subprocess.run(
                    [
                        bv.FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
                        "-f", "lavfi", "-i", "sine=frequency=220:duration=1.2",
                        "-af", (
                            "silenceremove=start_periods=1:start_duration=0.05:start_threshold=-40dB:start_silence=0.08:"
                            "stop_periods=-1:stop_duration=0.55:stop_threshold=-40dB:stop_silence=0.28,"
                            + bv.PODCAST_MASTER_AF
                        ),
                        "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", str(pass_wav),
                    ],
                    check=True,
                )
                self.assertTrue(pass_wav.is_file())

    def test_modular_refactor_symbol_and_size_invariants(self) -> None:
        import vstudio

        required_symbols = [
            "SKILL_ROOT", "RUNTIME_DIR", "CAPTURE_SCRIPT", "REMOTION_BIN", "CHROME_PATH", "FFMPEG",
            "VOICE_CLONE_ROOT", "VOICE_REGISTRY_PATH", "PROMPT_DIR", "VOICE_PRESETS",
            "_ACTIVE_SERVER_WEIGHTS", "resolve_voice_aux_refs", "load_voice_registry",
            "resolve_voice_entry", "resolve_voice_preset", "ensure_voice_weights_on_server",
            "normalize_clause_rms", "VALID_PRIMITIVES", "EMOJI_RE", "count_units", "count_cjk",
            "derive_display_text_from_tts", "normalize_clause_entry", "normalize_project_clauses",
            "describe_primitives", "_LETTER_ACRONYMS", "_HOT_WHOLE_WORDS", "_PRESERVE_EXACT_CASE",
            "_fmt_num_str", "normalize_tts_text", "audit_scene_canvas_copy", "sha256_str",
            "compute_runtime_source_hash", "NUMBER_CHARS", "_KNOWN_EN_VOCAB_CACHE",
            "_WHISPER_EN_EQUIVALENTS", "_get_known_english_vocab", "_is_known_english_word",
            "audit_bilingual_prosody", "lint_project", "ensure_tts_server", "onset_safe_trim_48k",
            "_has_punct_between_tokens", "compact_intra_clause_silences", "_max_silent_mid_gap",
            "_verify_english_tokens_in_asr", "_num_str_to_zh_approx", "_count_asr_spoken_units",
            "is_healthy_clause_audio", "PODCAST_MASTER_AF", "KINETIC_SFX_PRIMITIVES",
            "compute_semantic_pause_ms", "_bilingual_preset_guard", "_join_group_clauses",
            "_clause_has_bilingual_en", "_plan_scene_clause_groups", "synth_and_align_clause",
            "synth_and_align_group", "make_warm_sfx", "_LazyTTSRuntime", "build_chapters_clone_mode",
            "_ffmpeg_concat_escape", "_partition_aligned_segments", "build_chapters_passthrough_mode",
            "export_srt", "build_qa_sheet_ffmpeg_cmd", "generate_qa_contact_sheet",
            "compute_voice_waveform_frames", "compute_synthetic_waveform_frames",
            "build_chapters_dry_preview_mode", "PREVIEW_BASE_PORT", "PREVIEW_MAX_SCAN",
            "PREVIEW_LOCK_PATH", "PREVIEW_REGISTRY_PATH", "_REMOTION_INPUT_PROPS_RE",
            "_NO_PROXY_OPENER", "is_port_listening", "atomic_write_json", "parse_remotion_studio_html",
            "inspect_studio_port", "_port_matches_project", "resolve_preview_key",
            "_load_preview_registry", "_save_preview_registry", "choose_studio_port_from_states",
            "list_active_studios", "print_chapter_timeline_summary", "resolve_project_public_root",
            "stage_preview_bundle", "_kill_port_listeners", "stop_project_studio",
            "launch_or_refresh_studio", "build_remotion_render_cmd", "main",
        ]
        for sym in required_symbols:
            self.assertTrue(hasattr(bv, sym), f"Missing symbol on build_video facade: {sym}")
            self.assertTrue(hasattr(vstudio, sym), f"Missing symbol on vstudio package: {sym}")

        # Enforce anti-monolith line caps across Python & Remotion TSX modules
        facade_lines = len((bv.SKILL_ROOT / "scripts" / "build_video.py").read_text("utf-8").splitlines())
        self.assertLess(facade_lines, 300)
        for py_mod in sorted((bv.SKILL_ROOT / "scripts" / "vstudio").glob("*.py")):
            self.assertLess(len(py_mod.read_text("utf-8").splitlines()), 850, f"{py_mod.name} exceeded 850 lines")

        studio_video_tsx = bv.SKILL_ROOT / "runtime" / "src" / "StudioVideo.tsx"
        self.assertLess(len(studio_video_tsx.read_text("utf-8").splitlines()), 500)
        self.assertFalse((bv.SKILL_ROOT / "runtime" / "src" / "CicdGeneralizedPrimitives.tsx").exists())
        for ts_mod in sorted((bv.SKILL_ROOT / "runtime" / "src").rglob("*.ts*")):
            self.assertLess(len(ts_mod.read_text("utf-8").splitlines()), 1650, f"{ts_mod.name} exceeded 1650 lines")

    def test_preview_review_diff_coalescing_anti_clobber_and_storyboard_cmd(self) -> None:
        import tempfile

        # 1. Phonetic TTS detector ignores trailing punctuation & case-only changes
        self.assertFalse(bv.has_distinct_phonetic_tts("为什么 90% 独立开发活不过首周？", "为什么 90% 独立开发活不过首周。"))
        self.assertFalse(bv.has_distinct_phonetic_tts("SaaS 增长模型", "saas 增长模型，"))
        self.assertTrue(bv.has_distinct_phonetic_tts("像 Beehiiv 与 LnkFlow 分成达 60%", "像 Beehive 与 Link Flow 分成达百分之六十，"))

        # 2. Multi-round preview diff state machine (Round 1 -> Round 2 -> unchanged re-run anti-clobber)
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            proj_dir = root / "proj"
            out_dir = root / "out"
            proj_dir.mkdir()
            out_dir.mkdir()

            proj_r1 = {
                "slug": "diff_demo",
                "title": "多轮增量审片验证",
                "chapters": [
                    {
                        "title": "第一章",
                        "scenes": [
                            {"id": "ch1_s1", "primitive": "chapter_card", "clauses": ["开场第一幕保持不变。"], "data": {"headline": "开场"}},
                            {"id": "ch1_s2", "primitive": "ranked_bars", "clauses": ["第二幕即将修改文案。"], "data": {"items": [{"label": "A", "value": "10"}]}},
                            {"id": "ch1_s3", "primitive": "flow_3node", "clauses": ["紧邻第三幕也会一起修改。"], "data": {"nodes": ["1", "2", "3"]}},
                            {"id": "ch1_s4", "primitive": "persona_quote", "clauses": ["中间隔开很远的第四幕保持不变，用来拉出时间间隔。"], "data": {"quote": "不变"}},
                            {"id": "ch1_s5", "primitive": "dot_matrix_stat", "clauses": ["这一幕稍后会被删除。"], "data": {"metricValue": "50%"}},
                        ],
                    }
                ],
            }

            ch_r1 = bv.build_chapters_dry_preview_mode(copy.deepcopy(proj_r1), fps=30)
            props_r1, _, _, _ = bv.stage_preview_bundle(proj_r1, proj_dir, out_dir, ch_r1, "diff_demo", 30, "dry-preview")
            b_r1 = json.loads(props_r1.read_text(encoding="utf-8"))
            self.assertEqual(b_r1["diffSummary"]["round"], 1)
            self.assertEqual(b_r1["diffSummary"]["changedCount"], 0)
            self.assertEqual(b_r1["diffWindows"], [])

            # Round 2: modify ch1_s2 + ch1_s3, keep ch1_s4, delete ch1_s5, add ch1_s6
            proj_r2 = copy.deepcopy(proj_r1)
            proj_r2["chapters"][0]["scenes"][1]["clauses"] = [
                {"display_text": "Beehiiv 佣金高达 60%", "tts_text": "Beehive 佣金高达百分之六十。"}
            ]
            proj_r2["chapters"][0]["scenes"][2]["data"]["nodes"] = ["获客", "激活", "留存"]
            proj_r2["chapters"][0]["scenes"].pop(4)  # remove ch1_s5
            proj_r2["chapters"][0]["scenes"].append(
                {"id": "ch1_s6", "primitive": "matrix_compare", "clauses": ["末尾新增第六幕对比结论。"], "data": {}}
            )

            ch_r2 = bv.build_chapters_dry_preview_mode(copy.deepcopy(proj_r2), fps=30)
            props_r2, _, _, _ = bv.stage_preview_bundle(proj_r2, proj_dir, out_dir, ch_r2, "diff_demo", 30, "dry-preview")
            b_r2 = json.loads(props_r2.read_text(encoding="utf-8"))
            self.assertEqual(b_r2["diffSummary"]["round"], 2)
            self.assertEqual(b_r2["diffSummary"]["modifiedCount"], 2)
            self.assertEqual(b_r2["diffSummary"]["addedCount"], 1)
            self.assertEqual(b_r2["diffSummary"]["removedSceneKeys"], ["ch1:ch1_s5"])

            # Adjacent ch1_s2 & ch1_s3 coalesce into window 0; distant ch1_s6 forms window 1
            wins_r2 = b_r2["diffWindows"]
            self.assertEqual(len(wins_r2), 2)
            self.assertEqual(wins_r2[0]["sceneIds"], ["ch1_s2", "ch1_s3"])
            self.assertEqual(wins_r2[1]["sceneIds"], ["ch1_s6"])

            # Re-running with identical content (e.g. --dry-preview -> --preview promotion) MUST preserve Round 2 diff markers!
            ch_r2_rerun = bv.build_chapters_dry_preview_mode(copy.deepcopy(proj_r2), fps=60)
            props_r2_re, _, _, _ = bv.stage_preview_bundle(proj_r2, proj_dir, out_dir, ch_r2_rerun, "diff_demo", 60, "preview")
            b_r2_re = json.loads(props_r2_re.read_text(encoding="utf-8"))
            self.assertEqual(b_r2_re["diffSummary"]["round"], 2)
            self.assertEqual(b_r2_re["diffSummary"]["changedCount"], 3)
            self.assertEqual(len(b_r2_re["diffWindows"]), 2)

            # Verify markdown review sheet reflects Round 2 DIFF/NEW tags & phonetic TTS line
            md_content = (out_dir / "diff_demo_script_review.md").read_text(encoding="utf-8")
            self.assertIn("`R02`", md_content)
            self.assertIn("`[DIFF]`", md_content)
            self.assertIn("`[NEW]`", md_content)
            self.assertIn("`TTS`: `Beehive 佣金高达百分之六十。`", md_content)

            # Verify storyboard still CLI command construction
            still_cmd = bv.build_storyboard_still_cmd(
                remotion_bin=Path("/bin/remotion"),
                bundle_entry=Path("/tmp/bundle_dir"),
                out_jpg=out_dir / "diff_demo_storyboard_sheet.jpg",
                props_file=props_r2,
                chrome_path="/bin/chrome",
            )
            self.assertIn("still", still_cmd)
            self.assertIn("StudioStoryboardSheet", still_cmd)
            self.assertIn("--image-format=jpeg", still_cmd)

    def test_review_text_bilingual_preview_and_srt_isolation(self) -> None:
        import tempfile

        proj = {
            "slug": "en_bilingual_demo",
            "title": "English Demo",
            "chapters": [
                {
                    "title": "Hook",
                    "scenes": [
                        {
                            "id": "ch1_s1",
                            "primitive": "chapter_card",
                            "clauses": [
                                {"text": "Only 141 US ratings total.", "zh_text": "美区一共只有 141 条评分。"},
                                {"display_text": "It pulls $1M+ a year.", "tts_text": "It pulls one million dollars a year.", "translation": "却悄悄年入百万美金。"},
                            ],
                            "data": {"headline": "Hook"},
                        }
                    ],
                }
            ],
        }
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            proj_dir, out_dir = root / "proj", root / "out"
            proj_dir.mkdir()
            out_dir.mkdir()

            ch_payloads = bv.build_chapters_dry_preview_mode(copy.deepcopy(proj), fps=30)
            clauses = ch_payloads[0]["scenes"][0]["clauses"]
            self.assertEqual(clauses[0]["reviewText"], "美区一共只有 141 条评分。")
            self.assertEqual(clauses[1]["reviewText"], "却悄悄年入百万美金。")

            # SRT export must NEVER include preview-only Chinese reviewText
            srt_path = out_dir / "en_bilingual_demo.srt"
            bv.export_srt(ch_payloads, srt_path)
            srt_txt = srt_path.read_text(encoding="utf-8")
            self.assertIn("Only 141 US ratings total", srt_txt)
            self.assertNotIn("美区一共只有", srt_txt)
            self.assertNotIn("悄悄年入百万", srt_txt)

            # Companion review SRT (.zh.srt) exports aligned Chinese reference track when reviewText is present
            zh_srt_path = out_dir / "en_bilingual_demo.zh.srt"
            written_zh = bv.export_review_srt(ch_payloads, zh_srt_path)
            self.assertEqual(written_zh, zh_srt_path)
            zh_srt_txt = zh_srt_path.read_text(encoding="utf-8")
            self.assertIn("美区一共只有 141 条评分。", zh_srt_txt)
            self.assertIn("却悄悄年入百万美金。", zh_srt_txt)
            self.assertNotIn("Only 141 US ratings total", zh_srt_txt)

            # Projects without reviewText must NOT emit a stray .zh.srt file
            plain_proj = {
                "slug": "plain_zh",
                "chapters": [{"title": "C1", "scenes": [{"id": "s1", "primitive": "chapter_card", "clauses": ["纯中文测试。"], "data": {}}]}],
            }
            plain_ch = bv.build_chapters_dry_preview_mode(plain_proj, fps=30)
            self.assertIsNone(bv.export_review_srt(plain_ch, out_dir / "plain_zh.zh.srt"))
            self.assertFalse((out_dir / "plain_zh.zh.srt").exists())

            # Script review markdown sheet MUST include Chinese reference glosses
            bv.stage_preview_bundle(proj, proj_dir, out_dir, ch_payloads, "en_bilingual_demo", 30, "dry-preview")
            md_txt = (out_dir / "en_bilingual_demo_script_review.md").read_text(encoding="utf-8")
            self.assertIn("`中译`: 美区一共只有 141 条评分。", md_txt)
            self.assertIn("`中译`: 却悄悄年入百万美金。", md_txt)


if __name__ == "__main__":
    unittest.main()
