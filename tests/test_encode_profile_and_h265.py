"""Unit tests for Tier A default H.264 profile (JPEG 95 + BT.709 + CRF 19 + medium) and H.265 option."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "scripts"))

from vstudio import encode_profile, exporter, project_discovery, render_planner, scene_render_cache, workspace_jobs


class TestEncodeProfileAndH265(unittest.TestCase):
    def test_tier_a_h264_and_h265_defaults_and_suffixes(self) -> None:
        default_prof = encode_profile.resolve_encode_profile()
        self.assertEqual(default_prof["codec"], "h265")
        self.assertEqual(default_prof["crf"], 20)
        self.assertEqual(default_prof["preset"], "fast")
        self.assertEqual(default_prof["jpeg_quality"], 95)
        self.assertEqual(default_prof["color_space"], "bt709")

        h264 = encode_profile.resolve_encode_profile(codec="h264")
        self.assertEqual(h264["codec"], "h264")
        self.assertEqual(h264["crf"], 19)
        self.assertEqual(h264["preset"], "medium")
        self.assertEqual(h264["jpeg_quality"], 95)
        self.assertEqual(h264["color_space"], "bt709")

        h265 = encode_profile.resolve_encode_profile(codec="hevc")
        self.assertEqual(h265["codec"], "h265")
        self.assertEqual(h265["crf"], 20)
        self.assertEqual(h265["preset"], "fast")
        self.assertEqual(h265["jpeg_quality"], 95)
        self.assertEqual(h265["color_space"], "bt709")

        self.assertEqual(encode_profile.resolve_master_output_suffix(2, 60, "h264"), "4k60")
        self.assertEqual(encode_profile.resolve_master_output_suffix(2, 60, "h265"), "4k60_h265")
        self.assertEqual(encode_profile.resolve_master_output_suffix(2, 30, "h265"), "4k_30fps_h265")
        self.assertEqual(encode_profile.resolve_master_output_suffix(1, 30, "h265"), "16x9_h265")

        with self.assertRaises(ValueError):
            encode_profile.normalize_codec("av1")

    def test_remotion_cli_builder_and_arg_parser_h264_vs_h265(self) -> None:
        parser = exporter.build_exporter_arg_parser()
        args_default = parser.parse_args(["--project", "p.json", "--out-dir", "out"])
        self.assertEqual(args_default.codec, "h265")
        self.assertIsNone(args_default.crf)
        self.assertIsNone(args_default.x264_preset)
        self.assertEqual(args_default.jpeg_quality, 95)

        args_h264 = parser.parse_args(["--project", "p.json", "--out-dir", "out", "--codec", "h264", "--crf", "18"])
        self.assertEqual(args_h264.codec, "h264")
        self.assertEqual(args_h264.crf, 18)

        cmd_h264 = exporter.build_remotion_render_cmd(
            remotion_bin=Path("/bin/remotion"),
            comp_id="Studio16x9",
            chap_mp4=Path("/tmp/ch01.mp4"),
            export_pub_root=Path("/tmp/pub"),
            props_file=Path("/tmp/props.json"),
            chrome_path="",
            render_scale=2,
            codec="h264",
        )
        self.assertIn("--codec=h264", cmd_h264)
        self.assertIn("--image-format=jpeg", cmd_h264)
        self.assertIn("--jpeg-quality=95", cmd_h264)
        self.assertIn("--crf=19", cmd_h264)
        self.assertIn("--x264-preset=medium", cmd_h264)

        cmd_h265 = exporter.build_remotion_render_cmd(
            remotion_bin=Path("/bin/remotion"),
            comp_id="Studio16x9",
            chap_mp4=Path("/tmp/ch01_h265.mp4"),
            export_pub_root=Path("/tmp/pub"),
            props_file=Path("/tmp/props.json"),
            chrome_path="",
            render_scale=2,
        )
        self.assertIn("--codec=h265", cmd_h265)
        self.assertIn("--jpeg-quality=95", cmd_h265)
        self.assertIn("--crf=20", cmd_h265)
        # Remotion throws TypeError if --x264-preset is passed when --codec=h265
        self.assertFalse(any(a.startswith("--x264-preset=") for a in cmd_h265))

    def test_cache_keys_isolate_codec_jpeg_quality_and_color_space(self) -> None:
        payload = {"fps": 60, "chapterIndex": 1, "chapterDurationSec": 10.0, "scenes": [], "captions": []}
        k_h264 = scene_render_cache.build_chapter_render_cache_key(
            payload, "j", "j_1", "c1.wav", "h1", render_scale=2, crf=19, x264_preset="medium", codec="h264", jpeg_quality=95
        )
        k_h265 = scene_render_cache.build_chapter_render_cache_key(
            payload, "j", "j_1", "c1.wav", "h1", render_scale=2, crf=19, x264_preset="medium", codec="h265", jpeg_quality=95
        )
        k_jq80 = scene_render_cache.build_chapter_render_cache_key(
            payload, "j", "j_1", "c1.wav", "h1", render_scale=2, crf=19, x264_preset="medium", codec="h264", jpeg_quality=80
        )
        self.assertEqual(len({k_h264, k_h265, k_jq80}), 3)

    def test_workspace_job_command_tier_a_and_h265(self) -> None:
        proj = Path("/tmp/demo/video_project_zh.json")
        out_dir = Path("/tmp/demo/video_output_zh")

        lbl_def, cmd_def, out_def = workspace_jobs.build_job_command("export-4k60", proj, out_dir, "demo_zh", {})
        self.assertIn("(H.265)", lbl_def)
        self.assertTrue(out_def.endswith("demo_zh_4k60_h265.mp4"))
        self.assertEqual(cmd_def[cmd_def.index("--codec") + 1], "h265")
        self.assertEqual(cmd_def[cmd_def.index("--crf") + 1], "20")
        self.assertEqual(cmd_def[cmd_def.index("--x264-preset") + 1], "fast")

        lbl_264, cmd_264, out_264 = workspace_jobs.build_job_command(
            "export-4k60", proj, out_dir, "demo_zh", {"codec": "h264", "jpegQuality": 96}
        )
        self.assertNotIn("H.265", lbl_264)
        self.assertTrue(out_264.endswith("demo_zh_4k60.mp4"))
        self.assertEqual(cmd_264[cmd_264.index("--codec") + 1], "h264")
        self.assertEqual(cmd_264[cmd_264.index("--crf") + 1], "19")
        self.assertEqual(cmd_264[cmd_264.index("--x264-preset") + 1], "medium")
        self.assertEqual(cmd_264[cmd_264.index("--jpeg-quality") + 1], "96")

    def test_batch_manifest_and_h265_concat_hvc1_tag(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            cache_dir = Path(td)
            p1, p2, chap_mp4 = cache_dir / "s1.mp4", cache_dir / "s2.mp4", cache_dir / "chap.mp4"
            props_f = cache_dir / "props.json"
            props_f.write_text("{}", encoding="utf-8")
            job = {
                "c_num": 1,
                "spec_tag": "4k_60fps_h265",
                "chap_mp4": chap_mp4,
                "props_file": props_f,
                "ch": {"chapterDurationSec": 10.0},
                "scene_segments": [
                    {"seg_idx": 0, "scene_ids": ["s1"], "start_frame": 0, "end_frame": 299, "scene_mp4": p1, "needs_render": True},
                    {"seg_idx": 1, "scene_ids": ["s2"], "start_frame": 300, "end_frame": 599, "scene_mp4": p2, "needs_render": True},
                ],
            }
            tasks, workers, conc = render_planner.plan_render_tasks([job], fps=60, render_scale=2, cpu_count=8)
            seen_manifests: list[dict] = []
            seen_ffmpeg_cmds: list[list[str]] = []

            def fake_subproc(cmd, **kwargs):
                if str(cmd[0]) == "node":
                    mp = Path(next(a for a in cmd if a.startswith("--manifest=")).split("=", 1)[1])
                    m = json.loads(mp.read_text(encoding="utf-8"))
                    seen_manifests.append(m)
                    for t in m["tasks"]:
                        Path(t["outputLocation"]).write_bytes(b"hevc-seg")
                else:
                    seen_ffmpeg_cmds.append(list(cmd))
                    Path(cmd[-1]).write_bytes(b"hevc-chap")
                return subprocess.CompletedProcess(cmd, 0)

            with mock.patch.object(render_planner.subprocess, "run", side_effect=fake_subproc):
                render_planner.execute_batch_render_tasks(
                    jobs_to_render=[job], render_tasks=tasks, parallel_workers=workers, slug="demo",
                    cache_dir=cache_dir, ffmpeg_bin="ffmpeg", node_bin="node",
                    batch_script=Path("runtime/scripts/batch-render.mjs"), runtime_dir=REPO_ROOT / "runtime",
                    serve_url=str(cache_dir), comp_id="Studio16x9", browser_executable=None,
                    browser_label="chrome-headless-shell", gl_renderer="angle", render_scale=2,
                    concurrency=conc, crf=20, x264_preset="fast", hardware_encoding=False,
                    muted=True, verbose_render=False, task_label_fn=lambda t: t["unit_id"],
                    codec="h265", jpeg_quality=95, color_space="bt709",
                )

            self.assertEqual(len(seen_manifests), 1)
            self.assertEqual(seen_manifests[0]["codec"], "h265")
            self.assertEqual(seen_manifests[0]["jpegQuality"], 95)
            self.assertEqual(seen_manifests[0]["colorSpace"], "bt709")
            self.assertEqual(seen_manifests[0]["ffmpegBin"], "ffmpeg")
            self.assertEqual(seen_manifests[0]["parallelWorkers"], 1)
            self.assertEqual(len(seen_ffmpeg_cmds), 1)
            self.assertIn("-tag:v", seen_ffmpeg_cmds[0])
            self.assertIn("hvc1", seen_ffmpeg_cmds[0])

    def test_project_discovery_detects_h265_master(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            proj_dir = Path(td)
            out_dir = proj_dir / "video_output_zh"
            out_dir.mkdir(parents=True)
            proj_file = proj_dir / "video_project_zh.json"
            proj_file.write_text(json.dumps({"slug": "demo_zh", "title": "Demo", "chapters": []}), encoding="utf-8")
            h265_mp4 = out_dir / "demo_zh_4k60_h265.mp4"
            h265_mp4.write_bytes(b"fake-hevc")
            ed = project_discovery.inspect_edition(proj_dir, proj_file)
            self.assertEqual(Path(ed["mp4Path"]).name, "demo_zh_4k60_h265.mp4")


if __name__ == "__main__":
    unittest.main()
