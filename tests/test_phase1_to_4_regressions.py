"""End-to-end regression tests for Phase 1 -> Phase 4 deep code review fixes."""

from __future__ import annotations

import base64
import copy
import http.client
import json
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import soundfile as sf

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import build_video as bv  # noqa: E402
from vstudio import audio_fx, audio_guards, bgm_library, chapter_builders, project_discovery, project_editor, review_server, workspace_server  # noqa: E402


class TestPhase1To4Regressions(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.proj_dir = self.root / "demo_proj"
        self.proj_dir.mkdir(parents=True, exist_ok=True)
        self.sample_proj = json.loads((REPO_ROOT / "examples" / "sample_project.json").read_text(encoding="utf-8"))
        self.proj_file = self.proj_dir / "video_project.json"
        self.proj_file.write_text(json.dumps(self.sample_proj, ensure_ascii=False, indent=2), encoding="utf-8")
        self.out_dir = self.proj_dir / "video_output"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_phase1_http_auth_host_origin_simple_post_and_xss_guards(self) -> None:
        # 1. Stored XSS escaping in build_review_index_html
        xss_html = review_server.build_review_index_html({"projectTitle": "</script><script>alert(1)</script>", "slug": "demo"})
        self.assertNotIn("</script><script>alert(1)", xss_html)
        self.assertIn("\\u003c/script\\u003e", xss_html)

        dist_dir = self.root / "dist"
        dist_dir.mkdir(parents=True, exist_ok=True)
        (dist_dir / "review_app.js").write_text("console.log('ok');", encoding="utf-8")
        state_file = self.root / "state.json"

        try:
            srv = workspace_server.create_workspace_server(
                host="127.0.0.1", port=0, dist_dir=dist_dir, state_path=state_file, auth_token="secret_tok_123"
            )
        except PermissionError as exc:
            self.skipTest(f"Socket bind blocked in sandbox: {exc}")
            return

        port = int(srv.server_address[1])
        th = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        th.start()
        try:
            def raw_req(method: str, path: str, body: bytes | None = None, headers: dict[str, str] | None = None):
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=4)
                conn.request(method, path, body=body, headers=headers or {})
                resp = conn.getresponse()
                data = resp.read()
                hdrs = {k.lower(): v for k, v in resp.getheaders()}
                conn.close()
                return resp.status, data, hdrs

            # Unauthenticated GET is blocked with 401
            st_unauth, _, _ = raw_req("GET", "/api/workspace/status")
            self.assertEqual(st_unauth, 401)

            # Bootstrap handshake sets HttpOnly; SameSite=Strict cookie and redirects to /
            st_boot, _, boot_hdrs = raw_req("GET", "/__vstudio_auth?token=secret_tok_123")
            self.assertEqual(st_boot, 302)
            cookie_hdr = boot_hdrs.get("set-cookie", "")
            self.assertIn(f"vstudio_sess_{port}=secret_tok_123", cookie_hdr)
            self.assertIn("HttpOnly", cookie_hdr)
            self.assertIn("SameSite=Strict", cookie_hdr)
            cookie_pair = cookie_hdr.split(";", 1)[0]

            # Authenticated GET succeeds
            st_ok, _, _ = raw_req("GET", "/api/workspace/status", headers={"Cookie": cookie_pair})
            self.assertEqual(st_ok, 200)

            # DNS Rebinding Host mismatch is blocked with 403 even with valid token
            st_dns, _, _ = raw_req(
                "GET", "/api/workspace/status", headers={"Host": f"evil.rebind.test:{port}", "X-VStudio-Token": "secret_tok_123"}
            )
            self.assertEqual(st_dns, 403)

            # Cross-port Origin, file:// Origin, Sec-Fetch-Site: same-site, and text/plain Simple-POST are all blocked with 403
            for bad_headers in (
                {"Origin": "http://127.0.0.1:9999", "Content-Type": "application/json", "Cookie": cookie_pair},
                {"Origin": "file://", "Content-Type": "application/json", "Cookie": cookie_pair},
                {"Sec-Fetch-Site": "same-site", "Content-Type": "application/json", "Cookie": cookie_pair},
                {"Content-Type": "text/plain", "Cookie": cookie_pair},
            ):
                st_bad, _, _ = raw_req("POST", "/api/workspace/close", body=b"{}", headers=bad_headers)
                self.assertEqual(st_bad, 403, f"Expected 403 for headers {bad_headers}")

            # Exact-port Origin + application/json + auth token succeeds
            st_good, _, _ = raw_req(
                "POST",
                "/api/workspace/open",
                body=json.dumps({"path": str(self.proj_dir)}).encode("utf-8"),
                headers={
                    "Origin": f"http://127.0.0.1:{port}",
                    "Sec-Fetch-Site": "same-origin",
                    "Content-Type": "application/json",
                    "Cookie": cookie_pair,
                },
            )
            self.assertEqual(st_good, 200)

            # Project HTML is isolated with Content-Security-Policy: sandbox allow-scripts
            (self.proj_dir / "guide.html").write_text("<html>Guide</html>", encoding="utf-8")
            st_html, _, html_hdrs = raw_req(
                "GET", "/api/workspace/project-files/guide.html", headers={"Cookie": cookie_pair}
            )
            self.assertEqual(st_html, 200)
            self.assertEqual(html_hdrs.get("content-security-policy"), "sandbox allow-scripts")
        finally:
            srv.shutdown()
            srv.server_close()

    def test_phase1_path_slug_and_symlink_containment(self) -> None:
        # 1. safe_slug_name blocks "..", ".", and traversal segments
        self.assertEqual(project_discovery.safe_slug_name(".."), "project")
        self.assertEqual(project_discovery.safe_slug_name("."), "project")
        self.assertNotIn("..", project_discovery.safe_slug_name("../../etc/passwd"))
        self.assertNotIn("/", project_discovery.safe_slug_name("/opt/secret/pwn"))

        # 2. stage_single_media_ref rejects absolute paths and ../ escapes outside proj_dir
        outside_img = self.root / "outside_secret.png"
        outside_img.write_bytes(b"\x89PNG\r\n\x1a\nsecret")
        pub_dir = self.out_dir / ".vstudio_cache" / "studio_public" / "preview_demo"
        self.assertEqual(project_discovery.stage_single_media_ref(self.proj_dir, str(outside_img), pub_dir, "preview_demo"), "")
        self.assertEqual(project_discovery.stage_single_media_ref(self.proj_dir, "../outside_secret.png", pub_dir, "preview_demo"), "")

        # 3. resolve_preview_paths rejects poisoned publicRoot="/" in preview_<slug>_studio_props.json
        self.out_dir.mkdir(parents=True, exist_ok=True)
        (self.out_dir / "preview_demo_studio_props.json").write_text(
            json.dumps({"publicRoot": "/", "previewKey": "../../etc"}), encoding="utf-8"
        )
        paths = project_discovery.resolve_preview_paths(self.proj_dir, self.out_dir, "demo")
        self.assertTrue(paths["publicRoot"].is_relative_to(self.out_dir.resolve()))
        self.assertTrue(paths["previewPubDir"].is_relative_to(paths["publicRoot"]))

        # 4. find_edition_cover rejects symlink pointing outside proj_dir
        covers_dir = self.proj_dir / "covers"
        covers_dir.mkdir(parents=True, exist_ok=True)
        (covers_dir / "cover_16x9.png").symlink_to(outside_img)
        cov_p, _ = project_discovery.find_edition_cover(self.proj_dir, "zh", self.out_dir, "demo")
        self.assertIsNone(cov_p)

    def test_phase2_base64_import_sse_ring_buffer_and_concurrent_editor_locks(self) -> None:
        # 1. CRIT-01: Base64 asset import persists inside assets/<lang>/ and survives temp cleanup
        project_editor.rebuild_dry_preview_bundle(copy.deepcopy(self.sample_proj), self.proj_dir, self.out_dir)
        dist_dir = self.root / "dist2"
        dist_dir.mkdir(parents=True, exist_ok=True)
        (dist_dir / "review_app.js").write_text("", encoding="utf-8")
        try:
            srv = workspace_server.create_workspace_server("127.0.0.1", 0, dist_dir=dist_dir, state_path=self.root / "st2.json")
        except PermissionError as exc:
            self.skipTest(f"Socket bind blocked in sandbox: {exc}")
            return

        port = int(srv.server_address[1])
        th = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        th.start()
        try:
            srv.ws_state.open_project(self.proj_dir, edition_id="zh", auto_dry_preview=True)
            first_sc_id = self.sample_proj["chapters"][0]["scenes"][0]["id"]
            png_bytes = b"\x89PNG\r\n\x1a\ndrop-test-content"
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            body = json.dumps({
                "fileName": "hero_capture.png",
                "base64Data": base64.b64encode(png_bytes).decode("ascii"),
                "sceneId": first_sc_id,
                "field": "imageFile",
            }).encode("utf-8")
            conn.request("POST", "/api/editor/import-asset", body=body, headers={"Content-Type": "application/json"})
            resp = conn.getresponse()
            res_obj = json.loads(resp.read().decode("utf-8"))
            conn.close()
            self.assertEqual(resp.status, 200, res_obj)
            self.assertTrue(res_obj["ok"])
            rel_p = res_obj["asset"]["relativePath"]
            self.assertTrue(rel_p.startswith("assets/zh/hero_capture_"), rel_p)
            self.assertTrue((self.proj_dir / rel_p).is_file(), "Imported Base64 asset must NOT be deleted after request!")
            saved_proj = json.loads(self.proj_file.read_text(encoding="utf-8"))
            self.assertEqual(saved_proj["chapters"][0]["scenes"][0]["data"]["imageFile"], rel_p)

            # 2. HIGH-02: SSE stream delivers all lines past the 400-line ring-buffer cap
            rec = srv.ws_state.jobs.start_subprocess_job(
                kind="preview",
                label="450-line SSE test",
                project_dir=str(self.proj_dir),
                edition_id="zh",
                slug="demo",
                out_dir=str(self.out_dir),
                cmd=[sys.executable, "-c", "for i in range(455): print(f'LINE_{i}', flush=True)"],
                cwd=self.proj_dir,
            )
            sse_conn = http.client.HTTPConnection("127.0.0.1", port, timeout=8)
            sse_conn.request("GET", f"/api/jobs/{rec.id}/events")
            sse_resp = sse_conn.getresponse()
            raw_sse = sse_resp.read().decode("utf-8")
            sse_conn.close()
            received_logs: list[str] = []
            last_count = 0
            for chunk in raw_sse.split("\n\n"):
                if chunk.startswith("data: "):
                    ev = json.loads(chunk[len("data: ") :])
                    received_logs.extend(ev.get("newLogs") or [])
                    last_count = ev.get("logCount", last_count)
            self.assertEqual(last_count, 455)
            self.assertIn("LINE_454", received_logs)
        finally:
            srv.shutdown()
            srv.server_close()

        # 3. HIGH-03/04: Multi-threaded concurrent edits + corrupted undo snapshot safety
        errors: list[Exception] = []
        sc_id = self.sample_proj["chapters"][0]["scenes"][0]["id"]

        def _worker(idx: int) -> None:
            try:
                for step in range(4):
                    project_editor.apply_project_patch(
                        self.proj_file,
                        self.out_dir,
                        [{"op": "update_scene_data", "sceneId": sc_id, "patch": {"topTitle": f"T{idx}_{step}"}}],
                        force=True,
                    )
            except Exception as exc:
                errors.append(exc)

        threads = [threading.Thread(target=_worker, args=(i,)) for i in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(errors, [])
        valid_after = json.loads(self.proj_file.read_text(encoding="utf-8"))
        self.assertIsInstance(valid_after, dict)

        # MED-01: Cross-project BGM remix progress isolation
        bgm_library._set_remix_progress(self.proj_dir, active=True, phase="mixing_chapter", percent=50, step_label="Ch01")
        other_proj = self.root / "other_proj"
        other_proj.mkdir(parents=True, exist_ok=True)
        snap_other = bgm_library.get_bgm_remix_progress(other_proj)
        self.assertFalse(snap_other["active"])
        self.assertEqual(snap_other["phase"], "idle")

    def test_phase4_recursive_schema_text_norm_bgm_rms_and_passthrough(self) -> None:
        # 1. HIGH-11: Recursive schema parity catches nested typos & wrong element types
        bad_focus = bv.validate_scene_data_schema("s1", "spotlight_window_tour", {"focusBox": {"x": 10, "y": 20}})
        self.assertTrue(any("data.focusBox.x" in msg for msg in bad_focus), bad_focus)

        bad_rows = bv.validate_scene_data_schema("s2", "row_permission_table", {"rows": [{"role": "Admin", "allowed": "not_a_list"}]})
        self.assertTrue(any("allowed" in msg for msg in bad_rows), bad_rows)

        bad_dots = bv.validate_scene_data_schema("s3", "dot_matrix_stat", {"totalDots": 100000})
        self.assertTrue(any("totalDots" in msg for msg in bad_dots), bad_dots)

        # 2. MED-04: Alphanumeric initialisms keep uppercase acronym pronunciation
        self.assertEqual(bv.normalize_tts_text("GPT4 vs HTML5", lang="zh"), "GPT 4 vs HTML 5")
        self.assertEqual(bv.normalize_tts_text("GPT4", lang="en"), "G P T four")
        self.assertEqual(bv.normalize_tts_text("UTF8 and HTTP3", lang="en"), "U T F eight and H T T P three")

        # 3. LOW-03: NaN waveform rejected cleanly
        nan_wav = np.array([0.1, np.nan, -0.1], dtype=np.float32)
        ok_nan, reason_nan = audio_guards.is_healthy_clause_audio(nan_wav, 48000, [], 4)
        self.assertFalse(ok_nan)
        self.assertEqual(reason_nan, "non_finite_waveform")

        # 4. HIGH-13: Whole-track active RMS prevents quiet-tail noise explosion & chapter-boundary jumps
        sr = 48000
        soft_intro = (0.012 * np.sin(2 * np.pi * 220 * np.arange(sr * 2) / sr)).astype(np.float32)
        main_body = (0.12 * np.sin(2 * np.pi * 220 * np.arange(sr * 4) / sr)).astype(np.float32)
        quiet_tail = (1e-5 * np.sin(2 * np.pi * 220 * np.arange(sr * 2) / sr)).astype(np.float32)
        bgm_wav = self.root / "dynamic_bgm.wav"
        sf.write(str(bgm_wav), np.concatenate([soft_intro, main_body, quiet_tail]), sr, subtype="PCM_16")

        sl_intro = audio_fx._render_normalized_bgm_slice(str(bgm_wav), start_sec=0.0, n_len=sr, gain_db=-24.0, sr=sr, proj_dir=self.root)
        sl_main = audio_fx._render_normalized_bgm_slice(str(bgm_wav), start_sec=2.5, n_len=sr, gain_db=-24.0, sr=sr, proj_dir=self.root)
        sl_tail = audio_fx._render_normalized_bgm_slice(str(bgm_wav), start_sec=6.2, n_len=sr, gain_db=-24.0, sr=sr, proj_dir=self.root)
        assert sl_intro is not None and sl_main is not None and sl_tail is not None
        # Intro remains softer than main body (~10x natural musical dynamics preserved!), and quiet tail is NOT boosted to 0.35 clipping!
        self.assertLess(float(np.sqrt(np.mean(sl_intro ** 2))) * 4.0, float(np.sqrt(np.mean(sl_main ** 2))))
        self.assertLess(float(np.max(np.abs(sl_tail))), 0.01)
        self.assertIsNone(
            audio_fx.render_ducked_bgm_track(
                np.zeros(sr, dtype=np.float32), {"_mode": "intra_chapter_split", "segments": []}, 0.0, [], sr=sr
            )
        )

        # 5. HIGH-13: Passthrough short Chapter 1 (<1.0s) does NOT bleed into Chapter 2's speech & detects language="en"
        raw_rec = self.root / "raw_en.wav"
        rec_pcm = np.zeros(sr * 3, dtype=np.float32)
        # Put a distinct 880Hz tone burst ONLY in [0.80s, 1.50s] (Chapter 2's speech region!)
        t_ch2 = np.arange(int(0.70 * sr)) / float(sr)
        rec_pcm[int(0.80 * sr) : int(1.50 * sr)] = (0.4 * np.sin(2 * np.pi * 880 * t_ch2)).astype(np.float32)
        sf.write(str(raw_rec), rec_pcm, sr, subtype="PCM_16")

        pt_proj = {
            "slug": "pt_en",
            "language": "en",
            "chapters": [
                {"title": "Ch1", "scenes": [{"id": "c1_s1", "primitive": "chapter_card", "clauses": [{"text": "Hi"}]}]},
                {"title": "Ch2", "scenes": [{"id": "c2_s1", "primitive": "flow_3node", "clauses": [{"text": "World now"}]}]},
            ],
        }
        seen_align_langs: list[str] = []

        class _StubAlignRes:
            segments = [
                {"text": "Hi", "start": 0.10, "end": 0.45},
                {"text": "World", "start": 0.82, "end": 1.15},
                {"text": "now", "start": 1.16, "end": 1.48},
            ]

        class _StubAligner:
            def align(self, _wav, _script, language="Chinese"):
                seen_align_langs.append(language)
                return _StubAlignRes()

        class _StubRt:
            def __init__(self, **_kw):
                pass

            def get_aligner(self):
                return _StubAligner()

        pt_cache = self.root / "pt_cache"
        pt_cache.mkdir(parents=True, exist_ok=True)
        with mock.patch.object(chapter_builders, "_LazyTTSRuntime", _StubRt), mock.patch.object(
            subprocess, "run", side_effect=lambda cmd, **kw: sf.write(cmd[-1], rec_pcm, sr, subtype="PCM_16")
        ):
            ch_out = chapter_builders.build_chapters_passthrough_mode(pt_proj, raw_rec, pt_cache, fps=30, proj_dir=self.proj_dir)

        self.assertEqual(seen_align_langs, ["English"])
        ch1_pcm, _ = sf.read(ch_out[0]["audioAbsPath"], dtype="float32")
        # [0.82s..1.00s] belongs to Chapter 2 ("World"); Chapter 1's padded tail past 0.70s must NOT contain Chapter 2's 0.4 amplitude speech!
        tail_peak = float(np.max(np.abs(ch1_pcm[int(0.75 * sr) :])))
        self.assertLess(tail_peak, 0.05, "Short Chapter 1 must pad silence rather than duplicating Chapter 2's speech!")


if __name__ == "__main__":
    unittest.main()
