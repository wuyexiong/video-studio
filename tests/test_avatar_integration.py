"""Unit tests for global & per-project PNGTuber IP avatar discovery, staging, linting, and cache isolation."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

SKILL_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = SKILL_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from vstudio.avatar import (
    discover_avatar_sprites,
    extract_clause_avatar_mood,
    extract_scene_avatar_fields,
    resolve_avatar_config,
    stage_avatar_pack,
)
from vstudio.chapter_builders import build_chapters_dry_preview_mode
from vstudio.exporter import build_chapter_render_cache_key
from vstudio.linter import lint_project
from vstudio.preview_review import compute_scene_content_hash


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


if __name__ == "__main__":
    unittest.main()
