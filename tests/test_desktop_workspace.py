"""Unit & HTTP integration tests for macOS Desktop Workspace, optional schema fields, Fast-Path micro-editing, undo/redo, and asset import."""

import copy
import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import build_video as bv  # noqa: E402
from vstudio import config as vcfg  # noqa: E402
from vstudio import project_discovery as pd  # noqa: E402
from vstudio import project_editor as pe  # noqa: E402
from vstudio import workspace_server as ws  # noqa: E402


class TestDesktopSchemaAndProjectEditor(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.proj_dir = Path(self.tmp.name) / "demo_proj"
        self.proj_dir.mkdir(parents=True, exist_ok=True)
        sample_path = REPO_ROOT / "examples" / "sample_project.json"
        self.sample_proj = json.loads(sample_path.read_text(encoding="utf-8"))

        # Write both ZH and EN editions to test bilingual discovery & isolation
        self.zh_file = self.proj_dir / "video_project.json"
        self.zh_file.write_text(json.dumps(self.sample_proj, ensure_ascii=False, indent=2), encoding="utf-8")

        en_proj = copy.deepcopy(self.sample_proj)
        en_proj["slug"] = f"{self.sample_proj['slug']}_en"
        en_proj["title"] = "English Edition Demo"
        en_proj["default_preset"] = "en"
        en_proj["default_voice"] = "english"
        for ch in en_proj["chapters"]:
            for sc in ch["scenes"]:
                sc["clauses"] = [
                    {"display_text": "Hello world from Video Studio.", "tts_text": "Hello world from Video Studio.", "zh_text": "你好世界。"}
                ]
        self.en_file = self.proj_dir / "video_project_en.json"
        self.en_file.write_text(json.dumps(en_proj, ensure_ascii=False, indent=2), encoding="utf-8")
        self.zh_out = self.proj_dir / "video_output"
        self.en_out = self.proj_dir / "video_output_en"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_optional_disabled_scene_and_pause_ms_schema(self) -> None:
        proj = copy.deepcopy(self.sample_proj)
        first_scene = proj["chapters"][0]["scenes"][0]
        second_scene = {
            "id": "s_pause_test",
            "primitive": "flow_3node" if first_scene["primitive"] != "flow_3node" else "chapter_card",
            "data": {"topTitle": "节奏测试"},
            "clauses": [
                {
                    "display_text": "测试停顿控制",
                    "tts_text": "测试停顿控制，",
                    "pause_ms": 650,
                }
            ],
        }
        proj["chapters"][0]["scenes"].append(second_scene)
        first_scene["disabled"] = True

        warns = bv.lint_project(copy.deepcopy(proj), strict_sync=False)
        self.assertIsInstance(warns, list)

        chapters = bv.build_chapters_dry_preview_mode(copy.deepcopy(proj), speed_default=1.06, fps=30)
        scene_ids = [sc["id"] for ch in chapters for sc in ch["scenes"]]
        self.assertNotIn(first_scene["id"], scene_ids)
        self.assertIn(second_scene["id"], scene_ids)

        # Verify disabling EVERY scene fails cleanly
        all_off = copy.deepcopy(self.sample_proj)
        for ch in all_off["chapters"]:
            for sc in ch["scenes"]:
                sc["disabled"] = True
        with self.assertRaises(ValueError):
            bv.lint_project(copy.deepcopy(all_off))
        with self.assertRaises(ValueError):
            bv.build_chapters_dry_preview_mode(copy.deepcopy(all_off))

    def test_workspace_state_external_agent_change_detection(self) -> None:
        dist_dir = Path(self.tmp.name) / "dist"
        dist_dir.mkdir(parents=True, exist_ok=True)
        state_file = Path(self.tmp.name) / "desktop_state.json"
        st = ws.WorkspaceState(dist_dir=dist_dir, state_path=state_file)
        opened = st.open_project(self.proj_dir, auto_dry_preview=True)
        self.assertEqual(opened["activeEdition"]["editionId"], "en")
        self.assertEqual(len(st.list_recent_projects()), 1)

        # Simulate external Agent editing video_project_en.json
        ctx = st.active_paths()
        assert ctx is not None
        en_raw = json.loads(ctx["projFile"].read_text(encoding="utf-8"))
        en_raw["title"] = "Updated By External Agent"
        ctx["projFile"].write_text(json.dumps(en_raw, ensure_ascii=False, indent=2), encoding="utf-8")

        hist = pe.EditHistoryStore(ctx["outDir"], ctx["slug"])
        new_h = pe.compute_file_sha256(ctx["projFile"])
        self.assertTrue(hist.status(current_hash=new_h)["externalChanged"])

        # Accepting external reload clears externalChanged flag
        hist.set_known_hash(new_h)
        self.assertFalse(hist.status(current_hash=new_h)["externalChanged"])

    def test_discover_bilingual_editions(self) -> None:
        # Place both 3:4 portrait and 16:9 YouTube covers to verify 16:9 cover priority!
        covers_en = self.proj_dir / "covers_en"
        covers_en.mkdir(parents=True, exist_ok=True)
        (covers_en / "xhs_3x4_cover.png").write_bytes(b"\x89PNG\r\n\x1a\nportrait")
        (covers_en / "youtube_16x9_cover_a.png").write_bytes(b"\x89PNG\r\n\x1a\nlandscape")

        info = pe.discover_project_dir(self.proj_dir)
        self.assertEqual(info["defaultEditionId"], "en")
        ed_ids = [e["editionId"] for e in info["editions"]]
        self.assertEqual(ed_ids, ["en", "zh"])
        en_ed = info["editions"][0]
        self.assertTrue(en_ed["hasCover"])
        self.assertEqual(en_ed["thumbKind"], "cover")
        self.assertTrue(en_ed["coverPath"].endswith("youtube_16x9_cover_a.png"))

        info_zh = pe.discover_project_dir(self.zh_file)
        self.assertEqual(info_zh["defaultEditionId"], "zh")

        # Verify 4K60 master MP4 is detected by hasMasterMp4 & mp4Path
        self.zh_out.mkdir(parents=True, exist_ok=True)
        mp4_4k = self.zh_out / f"{self.sample_proj['slug']}_4k60.mp4"
        mp4_4k.write_bytes(b"ftypmp42")
        info_4k = pe.discover_project_dir(self.zh_file)
        zh_ed = next(e for e in info_4k["editions"] if e["editionId"] == "zh")
        self.assertTrue(zh_ed["hasMasterMp4"])
        self.assertTrue(zh_ed["mp4Path"].endswith("_4k60.mp4"))

        # Verify malformed JSON raises a clear error instead of returning an empty project
        bad_dir = Path(self.tmp.name) / "bad_json"
        bad_dir.mkdir(parents=True, exist_ok=True)
        (bad_dir / "video_project.json").write_text("{ broken json", encoding="utf-8")
        with self.assertRaises(ValueError):
            pe.discover_project_dir(bad_dir)

    def test_publish_guide_html_discovery_bilingual_and_fallback(self) -> None:
        # Non-publish HTMLs must NOT be falsely detected as publish guide HTML
        (self.proj_dir / "covers_en_compare.html").write_text("<html>compare</html>", encoding="utf-8")
        (self.proj_dir / "review_board.html").write_text("<html>board</html>", encoding="utf-8")
        info0 = pe.discover_project_dir(self.proj_dir)
        for ed in info0["editions"]:
            self.assertFalse(ed["hasPublishGuideHtml"])
            self.assertEqual(ed["publishGuideHtmlPath"], "")

        # Only ZH publish_kit_and_covers.html exists -> ZH matches, EN falls back to it
        zh_html = self.proj_dir / "publish_kit_and_covers.html"
        zh_html.write_text("<html>zh publish</html>", encoding="utf-8")
        info1 = pe.discover_project_dir(self.proj_dir)
        en1 = next(e for e in info1["editions"] if e["editionId"] == "en")
        zh1 = next(e for e in info1["editions"] if e["editionId"] == "zh")
        self.assertTrue(zh1["hasPublishGuideHtml"])
        self.assertEqual(zh1["publishGuideHtmlName"], "publish_kit_and_covers.html")
        self.assertEqual(zh1["publishGuideHtmlRelPath"], "publish_kit_and_covers.html")
        self.assertTrue(en1["hasPublishGuideHtml"])
        self.assertEqual(en1["publishGuideHtmlName"], "publish_kit_and_covers.html")

        # Add EN YouTube publish HTML -> EN switches to publish_kit_youtube_en.html, ZH stays on ZH file
        yt_en_html = self.proj_dir / "publish_kit_youtube_en.html"
        yt_en_html.write_text("<html>en yt publish</html>", encoding="utf-8")
        info2 = pe.discover_project_dir(self.proj_dir)
        en2 = next(e for e in info2["editions"] if e["editionId"] == "en")
        zh2 = next(e for e in info2["editions"] if e["editionId"] == "zh")
        self.assertEqual(en2["publishGuideHtmlName"], "publish_kit_youtube_en.html")
        self.assertEqual(zh2["publishGuideHtmlName"], "publish_kit_and_covers.html")

        # Add canonical publish_kit_en.html -> EN prefers it over publish_kit_youtube_en.html
        en_html = self.proj_dir / "publish_kit_en.html"
        en_html.write_text("<html>en canonical publish</html>", encoding="utf-8")
        info3 = pe.discover_project_dir(self.proj_dir)
        en3 = next(e for e in info3["editions"] if e["editionId"] == "en")
        self.assertEqual(en3["publishGuideHtmlName"], "publish_kit_en.html")

        # Fallback inside video_output/ when project root has no publish HTML
        zh_html.unlink()
        yt_en_html.unlink()
        en_html.unlink()
        self.zh_out.mkdir(parents=True, exist_ok=True)
        out_html = self.zh_out / "publish_kit_and_covers.html"
        out_html.write_text("<html>out dir publish</html>", encoding="utf-8")
        info4 = pe.discover_project_dir(self.proj_dir)
        zh4 = next(e for e in info4["editions"] if e["editionId"] == "zh")
        self.assertTrue(zh4["hasPublishGuideHtml"])
        self.assertEqual(zh4["publishGuideHtmlRelPath"], "video_output/publish_kit_and_covers.html")

    def test_fast_patch_instant_edit_undo_redo_and_conflict_guard(self) -> None:
        # Stage initial dry-preview bundle
        raw_zh = json.loads(self.zh_file.read_text(encoding="utf-8"))
        init_meta = pe.rebuild_dry_preview_bundle(raw_zh, self.proj_dir, self.zh_out)
        v0 = init_meta["bundleVersion"]
        self.assertTrue(v0)

        target_sc = raw_zh["chapters"][0]["scenes"][0]
        target_id = target_sc["id"]
        h0 = pe.compute_file_sha256(self.zh_file)

        # Tier 1 instant patch: scene data + display_text (preserving original tts_text!)
        res1 = pe.apply_project_patch(
            proj_file=self.zh_file,
            out_dir=self.zh_out,
            ops=[
                {"op": "update_scene_data", "sceneId": target_id, "patch": {"topTitle": "微剪测试标题"}},
                {"op": "update_clause", "sceneId": target_id, "clauseIndex": 0, "display_text": "字幕显示微调"},
            ],
            label="测试微剪",
            base_hash=h0,
        )
        self.assertTrue(res1["ok"])
        self.assertEqual(res1["tier"], "instant")
        self.assertNotEqual(res1["bundleVersion"], v0)
        self.assertTrue(res1["history"]["canUndo"])

        # Verify preview_bundle.json was hot-patched in-place
        paths = pe.resolve_preview_paths(self.proj_dir, self.zh_out, raw_zh["slug"])
        bundle_after = json.loads(paths["bundlePath"].read_text(encoding="utf-8"))
        patched_sc = bundle_after["chapters"][0]["scenes"][0]
        self.assertEqual(patched_sc["data"]["topTitle"], "微剪测试标题")
        self.assertEqual(patched_sc["clauses"][0]["displayText"], "字幕显示微调")

        # Verify conflict guard rejects stale base_hash
        conflict_res = pe.apply_project_patch(
            proj_file=self.zh_file,
            out_dir=self.zh_out,
            ops=[{"op": "update_project_meta", "title": "Should Conflict"}],
            base_hash=h0,
        )
        self.assertFalse(conflict_res["ok"])
        self.assertTrue(conflict_res["conflict"])

        # Undo restores previous disk state & hot-patches bundle
        undo_res = pe.apply_undo_or_redo(self.zh_file, self.zh_out, direction="undo")
        self.assertTrue(undo_res["ok"])
        self.assertTrue(undo_res["history"]["canRedo"])
        restored_json = json.loads(self.zh_file.read_text(encoding="utf-8"))
        self.assertNotEqual(restored_json["chapters"][0]["scenes"][0].get("data", {}).get("topTitle"), "微剪测试标题")

        # Redo re-applies cleanly
        redo_res = pe.apply_undo_or_redo(self.zh_file, self.zh_out, direction="redo")
        self.assertTrue(redo_res["ok"])
        reapplied_json = json.loads(self.zh_file.read_text(encoding="utf-8"))
        self.assertEqual(reapplied_json["chapters"][0]["scenes"][0]["data"]["topTitle"], "微剪测试标题")

    def test_import_local_asset_and_clean_cache(self) -> None:
        raw_zh = json.loads(self.zh_file.read_text(encoding="utf-8"))
        pe.rebuild_dry_preview_bundle(raw_zh, self.proj_dir, self.zh_out)

        ext_png = Path(self.tmp.name) / "my shot.png"
        ext_png.write_bytes(b"\x89PNG\r\n\x1a\nfake-png-bytes")
        imp = pe.import_project_asset(self.proj_dir, "zh", ext_png, out_dir=self.zh_out, slug=raw_zh["slug"])
        self.assertTrue(imp["ok"])
        self.assertTrue(imp["relativePath"].startswith("assets/zh/"))
        self.assertTrue((self.proj_dir / imp["relativePath"]).is_file())
        self.assertTrue(imp["stagedPath"])

        # Simulate heavy render cache + stale/latest chapter WAVs + capture markers + TTS + protected notes
        cache_dir = self.zh_out / ".vstudio_cache"
        cache_dir.mkdir(parents=True, exist_ok=True)
        render_mp4 = cache_dir / "render_demo_ch01_abc.mp4"
        render_mp4.write_bytes(b"0" * 4096)
        master_wav = cache_dir / "master_demo_full.wav"
        master_wav.write_bytes(b"m" * 3072)
        old_chap_wav = cache_dir / "chap_01_aaaa1111.wav"
        old_chap_wav.write_bytes(b"o" * 5000)
        new_chap_wav = cache_dir / "chap_01_bbbb2222.wav"
        new_chap_wav.write_bytes(b"n" * 5500)
        os.utime(old_chap_wav, (1_700_000_000, 1_700_000_000))
        os.utime(new_chap_wav, (1_700_000_100, 1_700_000_100))
        ch2_wav = cache_dir / "chap_02_cccc3333.wav"
        ch2_wav.write_bytes(b"2" * 2500)
        cap_marker = cache_dir / "cap_deadbeef12345678.json"
        cap_marker.write_text('{"url": "https://example.com"}', encoding="utf-8")
        cap_pending = cache_dir / "cap_deadbeef12345678.999.888.pending.json"
        cap_pending.write_text('{"url": "https://example.com"}', encoding="utf-8")
        tts_wav = cache_dir / "clause_abc123.wav"
        tts_wav.write_bytes(b"1" * 2048)
        notes_json = cache_dir / f"review_notes_{pe.safe_slug_name(raw_zh['slug'])}.json"
        notes_json.write_text(json.dumps({"notes": {"k1": {"note": "keep me"}}, "approved": {"s1": True}}), encoding="utf-8")

        bd_before = pd.inspect_cache_breakdown(cache_dir)
        self.assertGreaterEqual(bd_before["renderBytes"], 4096 + 3072 + 5000)
        self.assertGreaterEqual(bd_before["ttsBytes"], 5500 + 2500 + 2048 + cap_marker.stat().st_size)

        # Mode "render": deletes heavy render/master/pending/stale chapter WAVs, preserving latest chapter WAV,
        # capture marker, preview bundle, TTS cache, and review notes!
        cleaned_render = pe.clean_project_cache(self.proj_dir, mode="render")
        self.assertTrue(cleaned_render["ok"])
        self.assertEqual(cleaned_render["mode"], "render")
        self.assertGreaterEqual(cleaned_render["reclaimedBytes"], 4096 + 3072 + 5000)
        self.assertFalse(render_mp4.exists())
        self.assertFalse(master_wav.exists())
        self.assertFalse(old_chap_wav.exists())
        self.assertFalse(cap_pending.exists())
        self.assertTrue(new_chap_wav.is_file())
        self.assertTrue(ch2_wav.is_file())
        self.assertTrue(cap_marker.is_file())
        self.assertTrue(tts_wav.is_file())
        self.assertTrue(notes_json.is_file())
        self.assertTrue(pe.resolve_preview_paths(self.proj_dir, self.zh_out, raw_zh["slug"])["bundlePath"].is_file())

        # Mode "all": removes TTS + capture markers + staged preview + stale studio_props while STILL preserving review notes & project JSON!
        cleaned = pe.clean_project_cache(self.proj_dir, mode="all")
        self.assertTrue(cleaned["ok"])
        self.assertEqual(cleaned["mode"], "all")
        self.assertGreater(cleaned["reclaimedBytes"], 0)
        self.assertFalse(tts_wav.exists())
        self.assertFalse(new_chap_wav.exists())
        self.assertFalse(ch2_wav.exists())
        self.assertFalse(cap_marker.exists())
        self.assertFalse(pe.resolve_preview_paths(self.proj_dir, self.zh_out, raw_zh["slug"])["bundlePath"].is_file())
        self.assertFalse(pe.resolve_preview_paths(self.proj_dir, self.zh_out, raw_zh["slug"])["studioPropsPath"].is_file())
        self.assertTrue(notes_json.is_file())
        self.assertTrue(self.zh_file.is_file())
        info_after = pe.discover_project_dir(self.proj_dir)
        self.assertEqual(info_after["totalCacheBytes"], 0)

    def test_node_version_natural_sort_prefers_v24_over_v9(self) -> None:
        from unittest import mock

        self.assertGreater(vcfg._version_sort_key("v24.22.1"), vcfg._version_sort_key("v9.11.2"))
        self.assertGreater(vcfg._version_sort_key("v10.0.0"), vcfg._version_sort_key("v9.9.9"))

        fake_home = Path(self.tmp.name) / "fake_home"
        v9_node = fake_home / ".nvm" / "versions" / "node" / "v9.11.2" / "bin" / "node"
        v24_node = fake_home / ".nvm" / "versions" / "node" / "v24.22.1" / "bin" / "node"
        for p in (v9_node, v24_node):
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("#!/bin/sh\n", encoding="utf-8")

        with mock.patch.dict(os.environ, {"PATH": "/nonexistent", "VSTUDIO_NODE": "", "FNM_DIR": ""}, clear=False), \
             mock.patch.object(vcfg, "LOCAL_CONFIG", {}), \
             mock.patch.object(vcfg.shutil, "which", return_value=None), \
             mock.patch.object(vcfg.Path, "home", return_value=fake_home):
            orig_is_file = Path.is_file

            def _guarded_is_file(self_p: Path) -> bool:
                if str(self_p).startswith(("/opt/homebrew/", "/usr/local/", "/usr/bin/", "/nix/")):
                    return False
                return orig_is_file(self_p)

            with mock.patch.object(Path, "is_file", _guarded_is_file):
                detected = vcfg.detect_node_executable()
        self.assertEqual(Path(detected).resolve(), v24_node.resolve())

    def test_workspace_http_api_open_switch_edit_and_srt_export(self) -> None:
        dist_dir = Path(self.tmp.name) / "dist"
        dist_dir.mkdir(parents=True, exist_ok=True)
        (dist_dir / "review_app.js").write_text("console.log('ok');", encoding="utf-8")
        (dist_dir / "build.hash").write_text("testhash123", encoding="utf-8")
        state_file = Path(self.tmp.name) / "desktop_state.json"

        try:
            server = ws.create_workspace_server(host="127.0.0.1", port=0, dist_dir=dist_dir, state_path=state_file)
        except PermissionError as exc:
            self.skipTest(f"Local socket bind blocked by sandbox: {exc}")
            return

        port = int(server.server_address[1])
        t = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        t.start()
        try:
            def _req(method: str, path: str, body: dict | None = None, headers: dict | None = None):
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
                hdrs = {"Content-Type": "application/json", **(headers or {})}
                raw = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
                conn.request(method, path, body=raw, headers=hdrs)
                resp = conn.getresponse()
                data = resp.read()
                conn.close()
                return resp.status, data

            # 1. Open project (defaults to EN + auto dry-preview)
            st, data = _req("POST", "/api/workspace/open", {"path": str(self.proj_dir)})
            self.assertEqual(st, 200)
            opened = json.loads(data)
            self.assertEqual(opened["activeEdition"]["editionId"], "en")
            self.assertTrue(opened["activeEdition"]["hasPreviewBundle"])

            # 2. CSRF Origin guard rejects non-localhost Origin
            st_forbid, _ = _req("POST", "/api/workspace/close", {}, headers={"Origin": "https://evil.example"})
            self.assertEqual(st_forbid, 403)

            # 3. Switch edition EN -> ZH
            (self.proj_dir / "publish_kit_en.html").write_text("<html>EN Guide</html>", encoding="utf-8")
            (self.proj_dir / "publish_kit_and_covers.html").write_text("<html>ZH Guide</html>", encoding="utf-8")
            (self.proj_dir / ".env").write_text("SECRET=1", encoding="utf-8")

            st_pf, data_pf = _req("GET", "/api/workspace/project-files/publish_kit_en.html")
            self.assertEqual(st_pf, 200)
            self.assertIn(b"EN Guide", data_pf)

            # Dotfiles, traversal, and non-whitelisted files must be rejected
            st_dot, _ = _req("GET", "/api/workspace/project-files/.env")
            self.assertEqual(st_dot, 404)
            st_trav, _ = _req("GET", "/api/workspace/project-files/../desktop_state.json")
            self.assertEqual(st_trav, 404)
            st_json, _ = _req("GET", "/api/workspace/project-files/video_project.json")
            self.assertEqual(st_json, 404)

            st_sw, data_sw = _req("POST", "/api/workspace/switch-edition", {"editionId": "zh"})
            self.assertEqual(st_sw, 200)
            sw_obj = json.loads(data_sw)
            self.assertEqual(sw_obj["activeEdition"]["editionId"], "zh")
            self.assertEqual(sw_obj["activeEdition"]["publishGuideHtmlName"], "publish_kit_and_covers.html")

            # 4. Editor source + micro-edit patch + undo
            st_src, data_src = _req("GET", "/api/editor/source")
            self.assertEqual(st_src, 200)
            src_obj = json.loads(data_src)
            self.assertTrue(src_obj["ok"])
            first_id = src_obj["source"]["chapters"][0]["scenes"][0]["id"]

            st_p, data_p = _req(
                "POST",
                "/api/editor/patch",
                {
                    "ops": [{"op": "update_scene_meta", "sceneId": first_id, "avatarMood": "idea"}],
                    "baseHash": src_obj["sourceHash"],
                },
            )
            self.assertEqual(st_p, 200)
            self.assertTrue(json.loads(data_p)["ok"])

            st_u, data_u = _req("POST", "/api/editor/undo", {})
            self.assertEqual(st_u, 200)
            self.assertTrue(json.loads(data_u)["ok"])

            # 5. Instant SRT export job
            st_srt, data_srt = _req("POST", "/api/jobs", {"kind": "export-srt"})
            self.assertEqual(st_srt, 200)
            srt_res = json.loads(data_srt)
            self.assertTrue(srt_res["instant"])
            self.assertTrue(Path(srt_res["srtPath"]).is_file())

            # 6. Cache clean (mode=all) closes active session, then reopen & /api/bundle self-heal cleanly
            st_cl, data_cl = _req("POST", "/api/workspace/cache/clean", {"projectDir": str(self.proj_dir), "mode": "all"})
            self.assertEqual(st_cl, 200)
            cl_res = json.loads(data_cl)
            self.assertTrue(cl_res["ok"])
            self.assertTrue(cl_res["closedActiveProject"])

            st_reopen, data_reopen = _req("POST", "/api/workspace/open", {"path": str(self.proj_dir), "editionId": "zh"})
            self.assertEqual(st_reopen, 200)
            self.assertTrue(json.loads(data_reopen)["activeEdition"]["hasPreviewBundle"])

            # Simulate external deletion of studio_public while open -> GET /api/bundle must self-heal
            zh_paths = pe.resolve_preview_paths(self.proj_dir, self.zh_out, self.sample_proj["slug"])
            if zh_paths["bundlePath"].is_file():
                zh_paths["bundlePath"].unlink()
            st_b, data_b = _req("GET", "/api/bundle")
            self.assertEqual(st_b, 200)
            b_obj = json.loads(data_b)
            self.assertTrue(isinstance(b_obj.get("chapters"), list) and len(b_obj["chapters"]) > 0)
        finally:
            server.shutdown()
            server.server_close()
            t.join(timeout=2)

    def test_prefer_desktop_app_zero_port_handoff(self) -> None:
        from unittest import mock
        from vstudio import studio_daemon as sd

        fake_app = Path(self.tmp.name) / "Video Studio.app"
        fake_app.mkdir(parents=True, exist_ok=True)
        self.en_out.mkdir(parents=True, exist_ok=True)
        spawned_cmds: list[list[str]] = []

        def _fake_popen(cmd, **kwargs):
            spawned_cmds.append(list(cmd))
            return mock.MagicMock()

        with (
            mock.patch.object(sd, "LOCAL_CONFIG", {"prefer_desktop_app": True}),
            mock.patch.dict(os.environ, {"VSTUDIO_DESKTOP_APP_PATH": str(fake_app)}),
            mock.patch.object(sd.sys, "platform", "darwin"),
            mock.patch.object(sd.subprocess, "Popen", side_effect=_fake_popen),
        ):
            port = sd.launch_or_refresh_studio(
                preview_props_path=self.en_out / "preview_demo_en_props.json",
                studio_props_path=self.en_out / "preview_demo_en_studio_props.json",
                proj_dir=self.proj_dir,
                out_dir=self.en_out,
                slug="demo_en",
                preview_key="preview_demo_en",
                public_root=self.en_out / ".vstudio_cache" / "studio_public",
                project_title="English Demo",
                no_open=True,
            )
        self.assertEqual(port, 0)
        self.assertEqual(len(spawned_cmds), 1)
        self.assertEqual(spawned_cmds[0][:2], ["open", "-g"])
        self.assertIn("vstudio://open?", spawned_cmds[0][2])
        self.assertIn("edition=en", spawned_cmds[0][2])
        url_txt = (self.en_out / "preview_url.txt").read_text(encoding="utf-8").strip()
        self.assertTrue(url_txt.startswith("vstudio://open?"))


if __name__ == "__main__":
    unittest.main()
