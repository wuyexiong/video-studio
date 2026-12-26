import copy
import http.client
import http.server
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import build_video as bv  # noqa: E402
from vstudio import chapter_builders, voice_registry  # noqa: E402


def _parse_catalog_json_blocks() -> dict[str, dict]:
    md = (REPO_ROOT / "references" / "primitives-catalog.md").read_text(encoding="utf-8")
    blocks: dict[str, dict] = {}
    cur_prim: str | None = None
    in_json = False
    buf: list[str] = []
    for line in md.splitlines():
        m = re.match(r"^###\s+.*?`([a-z0-9_]+)`", line)
        if m:
            cur_prim = m.group(1)
            in_json = False
            buf = []
            continue
        if cur_prim and line.strip().startswith("```json"):
            in_json = True
            buf = []
            continue
        if cur_prim and in_json and line.strip().startswith("```"):
            in_json = False
            obj = json.loads("{\n" + "\n".join(buf) + "\n}")
            blocks[cur_prim] = obj.get("data", {})
            cur_prim = None
            continue
        if in_json:
            buf.append(line)
    return blocks


class TestContractsCacheAndGuards(unittest.TestCase):
    def test_ts_zod_and_python_schema_keys_1_to_1_parity(self) -> None:
        runner = REPO_ROOT / "runtime" / "scripts" / "run-tests.mjs"
        res = subprocess.run(
            ["node", str(runner), "--dump-schema-keys"],
            capture_output=True,
            text=True,
            check=True,
        )
        ts_keys_map: dict[str, list[str]] = json.loads(res.stdout)
        self.assertEqual(set(ts_keys_map.keys()), bv.VALID_PRIMITIVES)
        self.assertEqual(set(bv.PRIMITIVE_ALLOWED_KEYS.keys()), bv.VALID_PRIMITIVES)

        for prim in sorted(bv.VALID_PRIMITIVES):
            py_keys = sorted(bv.PRIMITIVE_ALLOWED_KEYS[prim])
            ts_keys = sorted(ts_keys_map[prim])
            self.assertEqual(
                py_keys,
                ts_keys,
                f"Schema key drift detected on primitive '{prim}':\n  py_only={set(py_keys)-set(ts_keys)}\n  ts_only={set(ts_keys)-set(py_keys)}",
            )

    def test_all_40_catalog_examples_pass_strict_python_schema(self) -> None:
        blocks = _parse_catalog_json_blocks()
        self.assertEqual(set(blocks.keys()), bv.VALID_PRIMITIVES)
        for prim, data in blocks.items():
            issues = bv.validate_scene_data_schema(f"cat_{prim}", prim, data, strict=True)
            self.assertEqual(issues, [])

    def test_remotion_tsx_40_primitive_ssr_and_regression_suite(self) -> None:
        runner = REPO_ROOT / "runtime" / "scripts" / "run-tests.mjs"
        res = subprocess.run(
            ["node", str(runner)],
            cwd=str(REPO_ROOT / "runtime"),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(
            res.returncode,
            0,
            f"Remotion TSX test runner failed:\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}",
        )

    def test_schema_validator_catches_typos_invalid_enums_and_voice_scopes(self) -> None:
        # 1. Misspelled statValue / statLabel on dot_matrix_stat suggests metricValue / metricLabel
        warns = bv.validate_scene_data_schema(
            "c1_s2",
            "dot_matrix_stat",
            {"totalDots": 100, "statValue": "60%", "statLabel": "佣金比例"},
            strict=False,
        )
        self.assertEqual(len(warns), 2)
        self.assertTrue(any("metricValue" in w for w in warns))
        self.assertTrue(any("metricLabel" in w for w in warns))

        with self.assertRaises(ValueError):
            bv.validate_scene_data_schema("c1_s2", "dot_matrix_stat", {"statValue": "60%"}, strict=True)

        # 2. Invalid tone, mode, numeric type, clauseFocus & itemFocus
        bad_issues = bv.validate_scene_data_schema(
            "s_bad",
            "matrix_compare",
            {
                "topAccentTone": "neon_pink",
                "clauseFocus": ["bad_target"],
                "itemFocus": ["bad_row"],
                "columns": "not_a_list",
            },
        )
        self.assertEqual(len(bad_issues), 4)

        bad_mode = bv.validate_scene_data_schema("s_m", "focus_hud_demo", {"mode": "non_existent_mode"})
        self.assertEqual(len(bad_mode), 1)
        self.assertIn("[Schema Invalid Mode]", bad_mode[0])

        # 3. Unknown voice in chapter.voice or clause.voice raises ValueError in lint_project
        sample = json.loads((REPO_ROOT / "examples" / "sample_project.json").read_text(encoding="utf-8"))
        bad_ch_voice = copy.deepcopy(sample)
        bad_ch_voice["chapters"][0]["voice"] = "non_existent_speaker_xyz"
        with self.assertRaises(ValueError):
            bv.lint_project(bad_ch_voice)

        bad_cl_voice = copy.deepcopy(sample)
        bad_cl_voice["chapters"][0]["scenes"][0]["clauses"] = [
            {"text": "测试未知副播音色。", "voice": "non_existent_speaker_xyz"}
        ]
        with self.assertRaises(ValueError):
            bv.lint_project(bad_cl_voice)

        # 4. CLI --lint-only works WITHOUT requiring --out-dir
        res = subprocess.run(
            [
                sys.executable,
                str(REPO_ROOT / "scripts" / "build_video.py"),
                "--project",
                str(REPO_ROOT / "examples" / "sample_project.json"),
                "--lint-only",
                "--strict-sync",
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertIn("Lint passed!", res.stdout)

    def test_multi_chapter_render_cache_isolation_and_token_hash_invalidation(self) -> None:
        # Editing Chapter 1 duration by +1.4s must NOT invalidate Chapter 2..5 render cache keys!
        durs_before = [48.0, 52.0, 50.0, 54.0, 49.0]
        durs_after = [49.4, 52.0, 50.0, 54.0, 49.0]
        weights_before = bv.quantize_chapter_flex_weights(durs_before)
        weights_after = bv.quantize_chapter_flex_weights(durs_after)
        self.assertEqual(weights_before, weights_after)

        ch2_payload_before = {
            "fps": 30,
            "chapterIndex": 2,
            "totalChapters": 5,
            "chapterTitle": "第二章",
            "chapterStartOffsetSec": 48.0,
            "chapterDurationSec": 52.0,
            "globalTotalDurationSec": sum(durs_before),
            "chapterDurationsSec": durs_before,
            "chapterFlexWeights": weights_before,
            "audioFile": "job_demo_111/chap_02.wav",
            "showWaveform": True,
            "subtitleFontSize": 56,
            "chapterHudFontSize": 40,
            "waveform": [[0.2] * 16],
            "scenes": [{"id": "c2_s1", "primitive": "chapter_card", "data": {"headline": "稳定缓存"}}],
            "captions": [],
        }
        ch2_payload_after = copy.deepcopy(ch2_payload_before)
        ch2_payload_after["chapterStartOffsetSec"] = 49.4
        ch2_payload_after["globalTotalDurationSec"] = sum(durs_after)
        ch2_payload_after["chapterDurationsSec"] = durs_after
        ch2_payload_after["chapterFlexWeights"] = weights_after
        ch2_payload_after["audioFile"] = "job_demo_999/chap_02.wav"

        key_before = bv.build_chapter_render_cache_key(
            ch2_payload_before, "job_demo", "job_demo_111", "chap_02_abc.wav", "rthash01"
        )
        key_after = bv.build_chapter_render_cache_key(
            ch2_payload_after, "job_demo", "job_demo_999", "chap_02_abc.wav", "rthash01"
        )
        self.assertEqual(key_before, key_after, "Unaffected Chapter 2 cache key must stay identical when Chapter 1 changes!")

        # Changing runtime_src_hash, subtitleFontSize, or chapterHudFontSize MUST invalidate Chapter 2
        key_token_changed = bv.build_chapter_render_cache_key(
            ch2_payload_after, "job_demo", "job_demo_999", "chap_02_abc.wav", "rthash02"
        )
        self.assertNotEqual(key_before, key_token_changed)

        ch2_payload_hud_changed = copy.deepcopy(ch2_payload_after)
        ch2_payload_hud_changed["chapterHudFontSize"] = 48
        key_hud_changed = bv.build_chapter_render_cache_key(
            ch2_payload_hud_changed, "job_demo", "job_demo_999", "chap_02_abc.wav", "rthash01"
        )
        self.assertNotEqual(key_before, key_hud_changed)

        # Verify compute_runtime_source_hash incorporates resources/design_tokens.json
        base_hash = bv.compute_runtime_source_hash()
        orig_read_bytes = Path.read_bytes

        def fake_read_bytes(self_path: Path) -> bytes:
            if self_path.name == "design_tokens.json":
                return orig_read_bytes(self_path) + b"\n"
            return orig_read_bytes(self_path)

        with mock.patch.object(Path, "read_bytes", fake_read_bytes):
            mutated_hash = bv.compute_runtime_source_hash()
        self.assertNotEqual(base_hash, mutated_hash, "design_tokens.json edits must invalidate runtime_src_hash")

    def test_stage_scene_media_path_containment_missing_asset_and_audio_frame_padding(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            proj_dir = root / "proj"
            dst_dir = root / "pub"
            proj_dir.mkdir()
            dst_dir.mkdir()
            outside_secret = root / "outside_secret.png"
            outside_secret.write_bytes(b"secret")

            # 1. Path traversal outside proj_dir must raise ValueError
            traversal_scenes = [{"id": "s_trav", "data": {"imageFile": "../outside_secret.png"}}]
            with self.assertRaises(ValueError):
                bv.stage_scene_media_files(traversal_scenes, proj_dir, dst_dir, "job_x")

            # 2. Missing local asset gracefully clears field + sets placeholderLabel instead of hanging Remotion
            missing_scenes = [{"id": "s_miss", "data": {"videoFile": "./assets/not_built_yet.mp4"}}]
            bv.stage_scene_media_files(missing_scenes, proj_dir, dst_dir, "job_x")
            self.assertEqual(missing_scenes[0]["data"]["videoFile"], "")
            self.assertIn("not_built_yet.mp4", missing_scenes[0]["data"]["placeholderLabel"])

            # 3. Valid in-workspace asset copies with content-size hash
            assets_dir = proj_dir / "assets"
            assets_dir.mkdir()
            real_img = assets_dir / "demo.png"
            real_img.write_bytes(b"\x89PNG\r\n\x1a\n")
            ok_scenes = [{"id": "s_ok", "data": {"imageFile": "./assets/demo.png"}}]
            mtime = bv.stage_scene_media_files(ok_scenes, proj_dir, dst_dir, "job_x")
            self.assertGreater(mtime, 0.0)
            self.assertTrue(ok_scenes[0]["data"]["imageFile"].startswith("job_x/demo_"))

        # 4. Audio frame padding guarantees >= 30 frames (1.0s @ 30fps) and exact samples_per_frame divisibility
        short_arr = np.zeros(500, dtype=np.float32)
        for fps in (24, 30, 60):
            spf = 48000 // fps
            padded = chapter_builders._pad_audio_to_video_frames(short_arr, sr=48000, fps=fps, min_frames=30)
            self.assertGreaterEqual(len(padded), 30 * spf)
            self.assertEqual(len(padded) % spf, 0)

    def test_no_proxy_opener_cross_process_weight_state_and_legacy_preview_cleanup(self) -> None:
        # 1. NO_PROXY_OPENER connects directly to 127.0.0.1 even when HTTP_PROXY / http_proxy are set
        connected_targets: list[tuple[str, int]] = []

        class _FakeHTTPResp:
            status = 200
            code = 200
            reason = "OK"
            msg = http.server.BaseHTTPRequestHandler.MessageClass()

            def info(self):
                return self.msg

            def read(self, *_args):
                return b'{"ok": true}'

            def close(self):
                pass

            def isclosed(self):
                return False

        class _FakeHTTPConn(http.client.HTTPConnection):
            def __init__(self, host, port=None, **kwargs):
                super().__init__(host, port=port, **kwargs)
                connected_targets.append((self.host, int(self.port)))

            def connect(self):
                pass

            def set_tunnel(self, *_args, **_kwargs):
                raise AssertionError("NO_PROXY_OPENER must not tunnel through an HTTP proxy")

            def request(self, *_args, **_kwargs):
                pass

            def getresponse(self):
                return _FakeHTTPResp()

        with mock.patch.dict(
            os.environ,
            {"HTTP_PROXY": "http://proxy.invalid:8888", "http_proxy": "http://proxy.invalid:8888"},
        ), mock.patch("http.client.HTTPConnection", _FakeHTTPConn):
            resp = bv._NO_PROXY_OPENER.open("http://127.0.0.1:9880/set_gpt_weights?weights_path=demo", timeout=2)
            self.assertEqual(json.loads(resp.read().decode("utf-8")), {"ok": True})
        self.assertEqual(connected_targets, [("127.0.0.1", 9880)])

        # 2. Cross-process weight state persistence & lock round-trip
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            lock_p = td_p / "tts.lock"
            state_p = td_p / "tts_state.json"
            with mock.patch.object(voice_registry, "TTS_SERVER_LOCK_PATH", lock_p), mock.patch.object(
                voice_registry, "TTS_SERVER_STATE_PATH", state_p
            ):
                with voice_registry.tts_server_lock():
                    voice_registry._write_persisted_server_weights(("gpt_a.ckpt", "sov_a.pth"))
                self.assertEqual(voice_registry._read_persisted_server_weights(), ("gpt_a.ckpt", "sov_a.pth"))

            # 3. stop_project_studio cleans up legacy preview dir owned by the stopped project
            fake_runtime = td_p / "runtime"
            fake_pub = fake_runtime / "public" / "preview_demo_cleanup"
            fake_pub.mkdir(parents=True)
            proj_ws = td_p / "ws_demo"
            out_ws = td_p / "out_demo"
            proj_ws.mkdir()
            out_ws.mkdir()
            (fake_pub / "preview_bundle.json").write_text(
                json.dumps({"projectDir": str(proj_ws.resolve())}),
                encoding="utf-8",
            )
            from vstudio import studio_daemon

            with mock.patch.object(studio_daemon, "RUNTIME_DIR", fake_runtime), mock.patch.object(
                studio_daemon, "PREVIEW_LOCK_PATH", fake_runtime / ".lock"
            ), mock.patch.object(studio_daemon, "PREVIEW_REGISTRY_PATH", fake_runtime / ".reg.json"), mock.patch.object(
                studio_daemon, "inspect_studio_port", return_value={"status": "free", "port": 3310}
            ):
                studio_daemon.stop_project_studio(proj_ws, out_ws, "demo_cleanup")
            self.assertFalse(fake_pub.exists(), "stop_project_studio must remove owned legacy preview directory")

    def test_open_source_portability_no_hardcoded_personal_paths_and_metadata_present(self) -> None:
        # 1. Required open-source repository metadata & templates exist
        for rel in ("README.md", "LICENSE", "pyproject.toml", "examples/local_config.example.json", ".github/workflows/ci.yml"):
            p = REPO_ROOT / rel
            self.assertTrue(p.is_file(), f"Missing required open-source file: {rel}")
            self.assertGreater(p.stat().st_size, 100, f"Open-source file unexpectedly tiny: {rel}")
        self.assertIn("MIT License", (REPO_ROOT / "LICENSE").read_text(encoding="utf-8"))
        self.assertIn('vstudio = "vstudio.exporter:main"', (REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8"))

        # 2. Zero hardcoded macOS personal home paths across all tracked source, docs, examples & tests
        home_pat = re.compile("/" + "Users/" + r"[A-Za-z0-9_.-]+")
        scan_globs = [
            "SKILL.md",
            "README.md",
            "pyproject.toml",
            "references/*.md",
            "examples/*.json",
            "scripts/*.py",
            "scripts/*.mjs",
            "scripts/vstudio/*.py",
            "runtime/scripts/*.mjs",
            "runtime/src/**/*.ts",
            "runtime/src/**/*.tsx",
            "tests/*.py",
        ]
        leaked: list[str] = []
        for pat in scan_globs:
            for fpath in sorted(REPO_ROOT.glob(pat)):
                if fpath.is_file():
                    txt = fpath.read_text(encoding="utf-8")
                    m = home_pat.search(txt)
                    if m:
                        leaked.append(f"{fpath.relative_to(REPO_ROOT)}: {m.group(0)}")
        self.assertEqual(leaked, [], f"Hardcoded personal user path leaked in repository: {leaked}")

        # 3. Clean open-source fallback registry works without registry.json or .vstudio.local.json
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            cfg_file = td_p / "custom_cfg.json"
            cfg_file.write_text(
                json.dumps({"default_voice": "studio_host", "voice_clone_root": str(td_p / "vc")}),
                encoding="utf-8",
            )
            with mock.patch.dict(os.environ, {"VSTUDIO_CONFIG": str(cfg_file)}):
                loaded_cfg = bv.load_local_config(skill_root=td_p)
            self.assertEqual(loaded_cfg["default_voice"], "studio_host")

            with mock.patch.object(voice_registry, "VOICE_REGISTRY_PATH", td_p / "missing_reg.json"), mock.patch.object(
                voice_registry, "LOCAL_CONFIG", {}
            ), mock.patch.object(voice_registry, "DEFAULT_VOICE_ID", "default"):
                clean_reg = voice_registry.load_voice_registry()
                self.assertEqual(clean_reg["default_voice"], "default")
                vid, vcfg = voice_registry.resolve_voice_entry("default", clean_reg)
                self.assertEqual(vid, "default")
                self.assertIn("narrator", vcfg["aliases"])

    def test_review_server_endpoints_range_requests_and_notes_persistence(self) -> None:
        import threading
        from vstudio import review_server

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            pub_root = root / "public"
            out_dir = root / "out"
            dist_dir = root / "dist"
            preview_dir = pub_root / "preview_demo"
            preview_dir.mkdir(parents=True)
            out_dir.mkdir(parents=True)
            dist_dir.mkdir(parents=True)

            (dist_dir / "review_app.js").write_text("console.log('ok');", encoding="utf-8")
            (dist_dir / "build.hash").write_text("deadbeef1234", encoding="utf-8")
            wav_bytes = b"RIFF" + bytes(range(64))
            (preview_dir / "chap_01_abcd.wav").write_bytes(wav_bytes)
            (out_dir / "demo_storyboard_sheet.jpg").write_bytes(b"\xff\xd8\xff\xd9")

            identity = {
                "slug": "demo",
                "previewKey": "preview_demo",
                "projectDir": str(root.resolve()),
                "projectTitle": "Demo Video",
                "publicRoot": str(pub_root.resolve()),
                "bundleVersion": "v001",
                "mode": "preview",
            }
            props_path = out_dir / "preview_demo_studio_props.json"
            props_path.write_text(json.dumps(identity), encoding="utf-8")
            (preview_dir / "preview_bundle.json").write_text(
                json.dumps({**identity, "chapters": []}),
                encoding="utf-8",
            )

            srv = review_server.create_review_server(
                host="127.0.0.1",
                port=0,
                props_path=props_path,
                public_root=pub_root,
                out_dir=out_dir,
                dist_dir=dist_dir,
            )
            port = srv.server_address[1]
            t = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
            t.start()
            try:
                # 1. Index HTML embeds studio_daemon-compatible window.remotion_inputProps with engine='review-player'
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
                conn.request("GET", "/")
                resp = conn.getresponse()
                html_text = resp.read().decode("utf-8")
                self.assertEqual(resp.status, 200)
                parsed = bv.parse_remotion_studio_html(html_text, port=port)
                self.assertEqual(parsed["status"], "remotion")
                self.assertEqual(parsed["slug"], "demo")
                self.assertEqual(parsed["engine"], "review-player")
                conn.close()

                # 2. /api/bundle & /api/version return live state
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
                conn.request("GET", "/api/bundle")
                b_resp = conn.getresponse()
                b_data = json.loads(b_resp.read().decode("utf-8"))
                self.assertEqual(b_resp.status, 200)
                self.assertTrue(b_data["hasStoryboard"])
                self.assertEqual(b_data["bundleVersion"], "v001")
                conn.close()

                # 3. Byte-range request on /public/ WAV returns 206 Partial Content
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
                conn.request("GET", "/public/preview_demo/chap_01_abcd.wav", headers={"Range": "bytes=4-19"})
                r_resp = conn.getresponse()
                r_body = r_resp.read()
                self.assertEqual(r_resp.status, 206)
                self.assertEqual(r_resp.getheader("Content-Range"), f"bytes 4-19/{len(wav_bytes)}")
                self.assertEqual(r_body, wav_bytes[4:20])
                conn.close()

                # 4. Path traversal outside public_root is blocked with 403
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
                conn.request("GET", "/public/..%2Fout%2Fpreview_demo_studio_props.json")
                trav_resp = conn.getresponse()
                trav_resp.read()
                self.assertEqual(trav_resp.status, 403)
                conn.close()

                # 5. POST /api/notes writes workspace <slug>_review_notes.md and GET /api/notes restores notes & approved
                post_payload = json.dumps(
                    {
                        "notes": {"ch1_s1_c1": {"sceneId": "ch1_s1", "clauseIdx": 1, "note": "慢一点"}},
                        "approved": {"ch1_s2": True},
                        "markdown": "1. ch1_s1 句#1：慢一点",
                    }
                ).encode("utf-8")
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
                conn.request(
                    "POST",
                    "/api/notes",
                    body=post_payload,
                    headers={"Content-Type": "application/json", "Content-Length": str(len(post_payload))},
                )
                p_resp = conn.getresponse()
                p_json = json.loads(p_resp.read().decode("utf-8"))
                self.assertEqual(p_resp.status, 200)
                self.assertTrue(p_json["ok"])
                self.assertEqual(p_json["approvedCount"], 1)
                conn.close()

                md_file = out_dir / "demo_review_notes.md"
                self.assertTrue(md_file.is_file())
                self.assertIn("ch1_s1 句#1：慢一点", md_file.read_text(encoding="utf-8"))

                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
                conn.request("GET", "/api/notes")
                g_resp = conn.getresponse()
                g_json = json.loads(g_resp.read().decode("utf-8"))
                self.assertEqual(g_resp.status, 200)
                self.assertEqual(g_json["notes"]["ch1_s1_c1"]["note"], "慢一点")
                self.assertEqual(g_json["approved"], {"ch1_s2": True})
                conn.close()
            finally:
                srv.shutdown()
                srv.server_close()

    def test_low_token_codemap_schema_sync_and_contract_guard(self) -> None:
        repo_root = Path(__file__).resolve().parents[1]
        # 1. check_contracts.py --ci verifies CODE_MAP.md freshness, Zod->JSON schema sync, line budgets & UI guardrails
        guard = subprocess.run(
            [sys.executable, str(repo_root / "scripts/check_contracts.py"), "--ci"],
            cwd=str(repo_root),
            capture_output=True,
            text=True,
        )
        self.assertEqual(guard.returncode, 0, f"check_contracts.py --ci failed:\n{guard.stdout}\n{guard.stderr}")
        self.assertIn("OK ·", guard.stdout)

        # 2. Targeted quiet frontend suite returns 1-line OK summary
        nle_quiet = subprocess.run(
            ["node", str(repo_root / "runtime/scripts/run-tests.mjs"), "--suite=nle", "--quiet"],
            cwd=str(repo_root),
            capture_output=True,
            text=True,
        )
        self.assertEqual(nle_quiet.returncode, 0, nle_quiet.stderr)
        self.assertEqual(len(nle_quiet.stdout.strip().splitlines()), 1)
        self.assertTrue(nle_quiet.stdout.strip().startswith("OK ·"))


if __name__ == "__main__":
    unittest.main()
