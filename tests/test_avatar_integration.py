"""Unit tests for global & per-project PNGTuber IP avatar discovery, staging, linting, and cache isolation."""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SKILL_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = SKILL_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from vstudio import avatar as avatar_mod
from vstudio.avatar import (
    discover_avatar_sprites,
    extract_clause_avatar_mood,
    extract_scene_avatar_fields,
    is_chinese_video_project,
    resolve_avatar_config,
    stage_avatar_pack,
)
from vstudio.chapter_builders import build_chapters_dry_preview_mode
from vstudio.exporter import build_chapter_render_cache_key
from vstudio.linter import lint_project
from vstudio.preview_review import compute_scene_content_hash
from vstudio.studio_daemon import stage_preview_bundle


def _make_dummy_pack(pack_dir: Path, extra_moods: tuple[str, ...] = ("hello", "idea", "inspect", "approve")) -> Path:
    pack_dir.mkdir(parents=True, exist_ok=True)
    # Minimal valid 1x1 PNG bytes
    png_bytes = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01"
        b"\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    for name in ("idle", "blink", "talk", "talk_blink", *extra_moods):
        (pack_dir / f"{name}.png").write_bytes(png_bytes)
    (pack_dir / "avatar.json").write_text(
        json.dumps(
            {
                "name": "test_bear",
                "defaults": {"sizePx": 200, "shape": "sticker", "glowMode": "amber"},
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    return pack_dir


class TestAvatarIntegration(unittest.TestCase):
    def test_dynamic_discovery_and_zero_code_mood_extension(self):
        with tempfile.TemporaryDirectory() as td:
            pack = _make_dummy_pack(Path(td) / "pack", extra_moods=("hello", "inspect", "custom_celebrate"))
            sprites, manifest = discover_avatar_sprites(pack)
            self.assertEqual(manifest["name"], "test_bear")
            self.assertIn("idle", sprites)
            self.assertIn("talk_blink", sprites)
            self.assertIn("custom_celebrate", sprites)

    def test_resolve_default_avatar_and_defaults_precedence(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            pack = _make_dummy_pack(root / "global_bear")
            local_cfg = {
                "default_avatar": str(pack),
                "avatar_defaults": {"size_px": 200, "shape": "sticker", "glow_mode": "amber"},
            }
            # Disabled when omitted
            self.assertIsNone(resolve_avatar_config({}, proj_dir=root, local_config=local_cfg))
            # Enabled via "default"
            cfg = resolve_avatar_config({"avatar": "default"}, proj_dir=root, local_config=local_cfg)
            assert cfg is not None
            self.assertEqual(cfg["sizePx"], 200)
            self.assertEqual(cfg["shape"], "sticker")
            self.assertEqual(cfg["glowMode"], "amber")
            self.assertIn("inspect", cfg["availableMoods"])
            # CLI --no-avatar disables even if project enables it
            self.assertIsNone(
                resolve_avatar_config({"avatar": "default"}, proj_dir=root, avatar_override="none", local_config=local_cfg)
            )
            # Reject green/invalid glow_mode
            with self.assertRaises(ValueError):
                resolve_avatar_config(
                    {"avatar": {"pack": "default", "glow_mode": "green"}},
                    proj_dir=root,
                    local_config=local_cfg,
                )

    def test_relative_pack_path_containment(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            proj_dir = root / "proj"
            proj_dir.mkdir()
            _make_dummy_pack(root / "outside_pack")
            with self.assertRaises(ValueError):
                resolve_avatar_config({"avatar": "../outside_pack"}, proj_dir=proj_dir, local_config={})

    def test_stage_avatar_pack_and_cache_key_stability(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            pack = _make_dummy_pack(root / "bear")
            cfg = resolve_avatar_config({"avatar": str(pack)}, proj_dir=root, local_config={})
            dst1 = root / "pub1" / "job_demo_101"
            dst2 = root / "pub2" / "job_demo_202"
            p1, keep1, mtime1 = stage_avatar_pack(cfg, dst1, "job_demo_101", use_hardlink=True)
            p2, keep2, _ = stage_avatar_pack(cfg, dst2, "job_demo_202", use_hardlink=True)
            assert p1 is not None and p2 is not None
            self.assertGreater(mtime1, 0.0)
            self.assertEqual(keep1, keep2)
            self.assertEqual(p1["sizePx"], 200)
            for rel in p1["sprites"].values():
                self.assertTrue((root / "pub1" / rel).is_file())

            # Cache key must be PID-invariant across job_demo_101 vs job_demo_202
            base = {"chapterDurationSec": 5.0, "scenes": [], "captions": []}
            k1 = build_chapter_render_cache_key({**base, "avatar": p1}, "job_demo", "job_demo_101", "a.wav", "hash1")
            k2 = build_chapter_render_cache_key({**base, "avatar": p2}, "job_demo", "job_demo_202", "a.wav", "hash1")
            self.assertEqual(k1, k2)

            # Changing sizePx must invalidate MP4 render cache key
            p3 = {**p1, "sizePx": 240}
            k3 = build_chapter_render_cache_key({**base, "avatar": p3}, "job_demo", "job_demo_101", "a.wav", "hash1")
            self.assertNotEqual(k1, k3)

    def test_builders_linter_and_diff_hash_propagate_avatar_moods(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            pack = _make_dummy_pack(root / "bear", extra_moods=("inspect", "question"))
            proj = {
                "slug": "av_test",
                "avatar": str(pack),
                "chapters": [
                    {
                        "title": "第一章",
                        "scenes": [
                            {
                                "id": "s1",
                                "primitive": "chapter_card",
                                "avatarMood": "inspect",
                                "avatarMoodDurationSec": "scene",
                                "clauses": [
                                    {"text": "先翻源码看看，", "avatarMood": "question"},
                                    {"text": "再看未知表情。", "avatarMood": "nonexistent_mood"},
                                ],
                                "data": {"headline": "测试"},
                            }
                        ],
                    }
                ],
            }
            warns = lint_project(proj, proj_dir=root)
            self.assertTrue(any("nonexistent_mood" in w for w in warns), f"Expected unknown mood warning, got {warns}")

            chapters = build_chapters_dry_preview_mode(proj)
            sc = chapters[0]["scenes"][0]
            self.assertEqual(sc["avatarMood"], "inspect")
            self.assertEqual(sc["avatarMoodDurationSec"], 0.0)
            self.assertEqual(sc["clauses"][0]["avatarMood"], "question")

            # Scene diff hash must change when avatarMood changes
            h1 = compute_scene_content_hash(sc, root)
            sc2 = {**sc, "avatarMood": "question"}
            h2 = compute_scene_content_hash(sc2, root)
            self.assertNotEqual(h1, h2)

    def test_oversized_avatar_sprites_are_pre_downscaled_on_stage(self):
        from PIL import Image

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            pack = root / "hi_res_bear"
            pack.mkdir()
            for name in ("idle", "talk"):
                Image.new("RGBA", (1024, 1024), (180, 120, 70, 255)).save(pack / f"{name}.png")
            cfg = resolve_avatar_config({"avatar": str(pack)}, proj_dir=root, local_config={})
            dst = root / "pub" / "job_hi"
            payload, _, _ = stage_avatar_pack(cfg, dst, "job_hi", use_hardlink=True)
            assert payload is not None
            staged_idle = root / "pub" / payload["sprites"]["idle"]
            with Image.open(staged_idle) as im:
                self.assertEqual(im.size, (512, 512))

    def test_is_chinese_video_project_language_detection(self):
        self.assertFalse(is_chinese_video_project({}))
        self.assertTrue(
            is_chinese_video_project(
                {
                    "slug": "zh_tech",
                    "default_preset": "chat",
                    "chapters": [
                        {
                            "title": "第一章",
                            "scenes": [
                                {
                                    "id": "s1",
                                    "clauses": [
                                        "挂三个终端跑 Claude Code，",
                                        {"display_text": "像 Beehiiv 分成达 60%", "tts_text": "像 Beehive 分成达百分之六十。"},
                                    ],
                                }
                            ],
                        }
                    ],
                }
            )
        )
        # English project with Chinese review glosses (`zh_text` / `translation`) must NOT be treated as Chinese
        self.assertFalse(
            is_chinese_video_project(
                {
                    "slug": "en_bilingual_demo",
                    "title": "English Demo",
                    "chapters": [
                        {
                            "title": "Hook",
                            "scenes": [
                                {
                                    "id": "s1",
                                    "clauses": [
                                        {"text": "Only 141 US ratings total.", "zh_text": "美区一共只有 141 条评分。"},
                                        {"display_text": "It pulls $1M+ a year.", "translation": "却悄悄年入百万美金。"},
                                    ],
                                }
                            ],
                        }
                    ],
                }
            )
        )
        # Explicit English voice / preset always marks non-Chinese
        self.assertFalse(
            is_chinese_video_project(
                {
                    "slug": "en_voice_demo",
                    "default_voice": "english",
                    "default_preset": "en",
                    "chapters": [{"scenes": [{"id": "s1", "clauses": ["Hello world."]}]}],
                }
            )
        )
        # Japanese & Korean scripts must NOT trigger Chinese default
        self.assertFalse(
            is_chinese_video_project(
                {"chapters": [{"scenes": [{"id": "s1", "clauses": ["これは日本語のテスト動画です。"]}]}]}
            )
        )
        self.assertFalse(
            is_chinese_video_project(
                {"chapters": [{"scenes": [{"id": "s1", "clauses": ["한국어 테스트 영상입니다."]}]}]}
            )
        )
        # Explicit language field overrides heuristics
        self.assertTrue(is_chinese_video_project({"language": "zh-CN", "chapters": [{"scenes": [{"clauses": ["Hi"]}]}]}))
        self.assertFalse(is_chinese_video_project({"lang": "en", "chapters": [{"scenes": [{"clauses": ["中文测试。"]}]}]}))

    def test_chinese_videos_default_to_global_avatar_and_respect_opt_outs(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            pack = _make_dummy_pack(root / "brown_bear_default", extra_moods=("hello", "idea", "inspect"))
            local_cfg = {
                "default_avatar": str(pack),
                "avatar_defaults": {"size_px": 200, "shape": "sticker", "glow_mode": "mood"},
            }
            zh_proj = {
                "slug": "zh_demo",
                "title": "中文深度拆解",
                "default_preset": "chat",
                "chapters": [
                    {
                        "title": "开场",
                        "scenes": [
                            {
                                "id": "s1",
                                "primitive": "chapter_card",
                                "avatarMood": "idea",
                                "clauses": ["今天咱们拆解一款年入百万美金的独立产品。"],
                                "data": {"headline": "中文拆解"},
                            }
                        ],
                    }
                ],
            }
            en_proj = {
                "slug": "en_demo",
                "title": "English Teardown",
                "default_voice": "english",
                "default_preset": "en",
                "chapters": [
                    {
                        "title": "Hook",
                        "scenes": [
                            {
                                "id": "s1",
                                "primitive": "chapter_card",
                                "clauses": [{"text": "Today we tear down a $1M indie app.", "zh_text": "今天拆解百万独立产品。"}],
                                "data": {"headline": "Indie App"},
                            }
                        ],
                    }
                ],
            }

            with mock.patch.dict(os.environ, {}, clear=False):
                os.environ.pop("VSTUDIO_DEFAULT_AVATAR", None)
                os.environ.pop("VSTUDIO_AVATAR_AUTO_ZH", None)

                # 1. Chinese project omitting `avatar` automatically uses configured default_avatar (Little Bear IP)
                cfg_zh = resolve_avatar_config(zh_proj, proj_dir=root, local_config=local_cfg)
                assert cfg_zh is not None
                self.assertEqual(cfg_zh["packName"], "test_bear")
                self.assertEqual(cfg_zh["glowMode"], "mood")
                self.assertIn("idea", cfg_zh["availableMoods"])

                # 2. English project omitting `avatar` stays off by default, unless explicitly opted in
                self.assertIsNone(resolve_avatar_config(en_proj, proj_dir=root, local_config=local_cfg))
                cfg_en_opt_in = resolve_avatar_config(
                    {**en_proj, "avatar": "default"}, proj_dir=root, local_config=local_cfg
                )
                assert cfg_en_opt_in is not None
                self.assertEqual(cfg_en_opt_in["packName"], "test_bear")

                # 3. All explicit opt-outs disable avatar on Chinese projects
                for opt_out in (False, "none", "off", "false", "", {"enabled": False}):
                    self.assertIsNone(
                        resolve_avatar_config({**zh_proj, "avatar": opt_out}, proj_dir=root, local_config=local_cfg),
                        f"Expected avatar={opt_out!r} to disable avatar on Chinese video",
                    )
                self.assertIsNone(
                    resolve_avatar_config(zh_proj, proj_dir=root, avatar_override="none", local_config=local_cfg)
                )
                # Global local_config / env opt-out still allows explicit `"avatar": "default"`
                self.assertIsNone(
                    resolve_avatar_config(zh_proj, proj_dir=root, local_config={**local_cfg, "avatar_auto_zh": False})
                )
                self.assertIsNotNone(
                    resolve_avatar_config(
                        {**zh_proj, "avatar": "default"},
                        proj_dir=root,
                        local_config={**local_cfg, "avatar_auto_zh": False},
                    )
                )

                # 4. OSS/CI graceful fallback: missing default_avatar returns None for implicit Chinese default
                #    but still raises ValueError when `"avatar": "default"` is explicitly requested
                with mock.patch("vstudio.avatar.Path.home", return_value=root / "empty_home"):
                    self.assertIsNone(resolve_avatar_config(zh_proj, proj_dir=root, local_config={}))
                    self.assertIsNone(
                        resolve_avatar_config(
                            zh_proj, proj_dir=root, local_config={"default_avatar": str(root / "missing_pack")}
                        )
                    )
                    with self.assertRaises(ValueError):
                        resolve_avatar_config({**zh_proj, "avatar": "default"}, proj_dir=root, local_config={})

                # 5. End-to-end stage_preview_bundle + lint_project honor Chinese default vs English off
                with mock.patch.object(avatar_mod, "LOCAL_CONFIG", local_cfg):
                    zh_bad_mood = json.loads(json.dumps(zh_proj))
                    zh_bad_mood["chapters"][0]["scenes"][0]["avatarMood"] = "nonexistent_bear_mood"
                    warns = lint_project(zh_bad_mood, proj_dir=root)
                    self.assertTrue(any("nonexistent_bear_mood" in w for w in warns), f"Expected mood warn: {warns}")

                    out_zh = root / "out_zh"
                    zh_chapters = build_chapters_dry_preview_mode(json.loads(json.dumps(zh_proj)))
                    zh_props_p, _, _, _ = stage_preview_bundle(
                        proj=zh_proj, proj_dir=root, out_dir=out_zh, chapters=zh_chapters, slug="zh_demo", fps=30, mode_name="dry-preview"
                    )
                    zh_bundle = json.loads(zh_props_p.read_text(encoding="utf-8"))
                    self.assertIn("avatar", zh_bundle["chapters"][0])
                    self.assertEqual(zh_bundle["chapters"][0]["avatar"]["packName"], "test_bear")
                    self.assertTrue(zh_bundle["chapters"][0]["showSubtitles"])

                    out_en = root / "out_en"
                    en_chapters = build_chapters_dry_preview_mode(json.loads(json.dumps(en_proj)))
                    en_props_p, _, _, _ = stage_preview_bundle(
                        proj=en_proj, proj_dir=root, out_dir=out_en, chapters=en_chapters, slug="en_demo", fps=30, mode_name="dry-preview"
                    )
                    en_bundle = json.loads(en_props_p.read_text(encoding="utf-8"))
                    self.assertNotIn("avatar", en_bundle["chapters"][0])
                    self.assertFalse(en_bundle["chapters"][0]["showSubtitles"])

                    # Explicit show_subtitles overrides still take precedence on both EN and ZH
                    self.assertTrue(avatar_mod.resolve_default_show_subtitles({**en_proj, "show_subtitles": True}))
                    self.assertFalse(avatar_mod.resolve_default_show_subtitles({**zh_proj, "show_subtitles": False}))


if __name__ == "__main__":
    unittest.main()
