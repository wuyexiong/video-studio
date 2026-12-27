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

    def test_p0_lazy_imports_fast_paths_compact_bundle_and_export_4k30_hw(self) -> None:
        import subprocess
        from unittest import mock
        from vstudio import workspace_jobs as wj

        # 1. Importing vstudio.workspace_server in a fresh interpreter must NOT eagerly load numpy or scipy
        probe = subprocess.run(
            [
                sys.executable,
                "-c",
                "import sys; sys.path.insert(0, 'scripts'); import vstudio.workspace_server; "
                "print(int('numpy' in sys.modules), int('scipy' in sys.modules))",
            ],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertEqual(probe.stdout.strip(), "0 0", "workspace_server must stay free of eager numpy/scipy imports")

        # 2. Dry-preview bundle is written compactly and studio_props persists totalDurationSec
        raw_zh = json.loads(self.zh_file.read_text(encoding="utf-8"))
        meta = pe.rebuild_dry_preview_bundle(raw_zh, self.proj_dir, self.zh_out)
        self.assertGreater(float(meta.get("totalDurationSec") or 0.0), 0.0)
        paths = pe.resolve_preview_paths(self.proj_dir, self.zh_out, raw_zh["slug"])
        bundle_txt = paths["bundlePath"].read_text(encoding="utf-8")
        self.assertNotIn("\n  ", bundle_txt, "preview_bundle.json should be compact JSON (no indent=2 bloat)")

        # inspect_edition must NOT parse preview_bundle.json when totalDurationSec is in studio_props
        orig_read_json = pd.read_json_dict

        def _forbid_bundle_parse(p: Path):
            if p.name == "preview_bundle.json":
                raise AssertionError("inspect_edition should not parse multi-MB preview_bundle.json")
            return orig_read_json(p)

        with mock.patch.object(pd, "read_json_dict", side_effect=_forbid_bundle_parse):
            ed = pd.inspect_edition(self.proj_dir, self.zh_file)
        self.assertGreater(ed["durationSec"], 0.0)

        # 3. WorkspaceState.active_fast_paths skips discover_project_dir and os.walk completely
        dist_dir = Path(self.tmp.name) / "dist_fast"
        dist_dir.mkdir(parents=True, exist_ok=True)
        st = ws.WorkspaceState(dist_dir=dist_dir, state_path=Path(self.tmp.name) / "state_fast.json")
        st.open_project(self.proj_dir, edition_id="zh", auto_dry_preview=True)
        with mock.patch.object(wj, "discover_project_dir", side_effect=AssertionError("fast path must not call discover_project_dir")):
            fast = st.active_fast_paths()
        self.assertIsNotNone(fast)
        assert fast is not None
        self.assertEqual(fast["slug"], raw_zh["slug"])

        # 4. build_job_command supports export-4k30 + --hardware-encoding + full export parameters (avatar/subtitles/crf/x264/1080p60)
        lbl_4k30, cmd_4k30, out_4k30 = wj.build_job_command(
            "export-4k30", self.zh_file, self.zh_out, raw_zh["slug"], {"hardwareEncoding": True}
        )
        self.assertIn("4K30", lbl_4k30)
        self.assertTrue(out_4k30.endswith("_4k_30fps_h265.mp4"))
        self.assertIn("--resolution", cmd_4k30)
        self.assertIn("4k", cmd_4k30)
        self.assertIn("30", cmd_4k30)
        self.assertIn("--hardware-encoding", cmd_4k30)

        lbl_en_override, cmd_en_override, out_en_override = wj.build_job_command(
            "export-1080p60",
            self.en_file,
            self.en_out,
            "sample_teardown_en",
            {"avatar": "default", "subtitles": True, "crf": 15, "x264Preset": "faster", "noSceneCache": True},
        )
        self.assertIn("1080p60", lbl_en_override)
        self.assertTrue(out_en_override.endswith("_16x9_60fps_h265.mp4"))
        self.assertIn("--avatar", cmd_en_override)
        self.assertIn("default", cmd_en_override)
        self.assertIn("--subtitles", cmd_en_override)
        self.assertIn("--crf", cmd_en_override)
        self.assertIn("15", cmd_en_override)
        self.assertIn("faster", cmd_en_override)
        self.assertIn("--no-scene-cache", cmd_en_override)

        _, cmd_zh_hide, _ = wj.build_job_command(
            "export-4k60", self.zh_file, self.zh_out, raw_zh["slug"], {"avatar": "none", "subtitles": False, "waveform": False}
        )
        self.assertIn("--no-avatar", cmd_zh_hide)
        self.assertIn("--no-subtitles", cmd_zh_hide)
        self.assertIn("--no-waveform", cmd_zh_hide)

        _, cmd_wf_on, _ = wj.build_job_command(
            "export-4k60", self.zh_file, self.zh_out, raw_zh["slug"], {"waveform": True}
        )
        self.assertIn("--waveform", cmd_wf_on)
        self.assertNotIn("--no-waveform", cmd_wf_on)

        # 5. BGM job command passthrough (--no-bgm, --bgm, --bgm-gain-db, --bgm-duck-db, and mutex check)
        _, cmd_no_bgm, _ = wj.build_job_command(
            "export-1080p", self.zh_file, self.zh_out, raw_zh["slug"], {"noBgm": True}
        )
        self.assertIn("--no-bgm", cmd_no_bgm)
        self.assertNotIn("--bgm", cmd_no_bgm)

        _, cmd_bgm_false, _ = wj.build_job_command(
            "export-1080p", self.zh_file, self.zh_out, raw_zh["slug"], {"bgm": False}
        )
        self.assertIn("--no-bgm", cmd_bgm_false)

        _, cmd_bgm_custom, _ = wj.build_job_command(
            "export-4k60",
            self.zh_file,
            self.zh_out,
            raw_zh["slug"],
            {"bgm": "mixkit_close_up_minimal.mp3", "bgmGainDb": -25.5, "bgmDuckDb": -8.0},
        )
        self.assertIn("--bgm", cmd_bgm_custom)
        self.assertIn("mixkit_close_up_minimal.mp3", cmd_bgm_custom)
        self.assertIn("--bgm-gain-db", cmd_bgm_custom)
        self.assertIn("-25.5", cmd_bgm_custom)
        self.assertIn("--bgm-duck-db", cmd_bgm_custom)
        self.assertIn("-8.0", cmd_bgm_custom)

        with self.assertRaises(ValueError):
            wj.build_job_command(
                "export-1080p", self.zh_file, self.zh_out, raw_zh["slug"], {"noBgm": True, "bgm": "track.mp3"}
            )

    def test_hyperframes_preview_detect_stop_start_and_http_api(self) -> None:
        from unittest import mock
        from vstudio import hyperframes_manager as hfm

        # 1. Command classification: match long-running preview servers only, exclude one-shot queries & children
        self.assertTrue(hfm.is_hyperframes_preview_server_command("/opt/node/bin/node /opt/node/bin/hyperframes preview --foreground --no-open --force-new"))
        self.assertTrue(hfm.is_hyperframes_preview_server_command("hyperframes preview hf_ch1_s1 --port 3340"))
        self.assertFalse(hfm.is_hyperframes_preview_server_command("/opt/node/bin/node /opt/node/bin/hyperframes preview --list --json"))
        self.assertFalse(hfm.is_hyperframes_preview_server_command("/opt/node/bin/node /opt/node/bin/hyperframes preview --stop"))
        self.assertFalse(hfm.is_hyperframes_preview_server_command("/opt/node/bin/node /opt/node/bin/hyperframes preview --kill-all"))
        self.assertFalse(hfm.is_hyperframes_preview_server_command("/opt/node/bin/node /opt/node/bin/hyperframes preview ./hf_intro --background --no-open --json"))
        self.assertFalse(hfm.is_hyperframes_preview_server_command("/opt/node/bin/node -e const held = new Map()"))
        self.assertFalse(hfm.is_hyperframes_preview_server_command("/cache/chrome-headless-shell --hyperframes-owned-browser"))

        # 2. Discover HyperFrames subdirs inside a Video Studio project (ignore assets/ & dotfiles)
        hf_en = self.proj_dir / "hf_ch1_s1_en"
        hf_zh = self.proj_dir / "hf_ch1_s1_zh"
        hf_other = Path(self.tmp.name) / "older_proj" / "hf_intro"
        for d in (hf_en, hf_zh, hf_other):
            d.mkdir(parents=True, exist_ok=True)
            (d / "hyperframes.json").write_text('{"name":"demo"}\n', encoding="utf-8")
        (self.proj_dir / "assets").mkdir(exist_ok=True)
        (self.proj_dir / ".hidden_hf").mkdir(exist_ok=True)
        (self.proj_dir / ".hidden_hf" / "hyperframes.json").write_text("{}\n", encoding="utf-8")

        proj_info = pe.discover_project_dir(self.proj_dir)
        hf_names = [d["projectName"] for d in proj_info["hyperframesDirs"]]
        self.assertEqual(hf_names, ["hf_ch1_s1_en", "hf_ch1_s1_zh"])

        # 3. Process-tree RSS aggregation (Node root + watchdog monitor + 4 Chrome headless descendants)
        previews_dir = Path(self.tmp.name) / "hf_previews"
        previews_dir.mkdir(parents=True, exist_ok=True)
        sess_file = hfm.preview_session_file_for_dir(hf_en, previews_dir=previews_dir)
        sess_file.write_text(json.dumps({"pid": 41000, "port": 3010, "projectDir": str(hf_en.resolve())}), encoding="utf-8")
        sess_file.with_suffix(".port").write_text("3010\n", encoding="utf-8")

        fake_procs = {
            41000: {"pid": 41000, "ppid": 1, "pgid": 41000, "rssBytes": 60 * 1024 * 1024, "uptime": "02:10:00", "command": "/bin/node /bin/hyperframes preview --foreground --no-open --force-new"},
            41001: {"pid": 41001, "ppid": 41000, "pgid": 41001, "rssBytes": 10 * 1024 * 1024, "uptime": "02:10:00", "command": "/bin/node -e const held = new Map()"},
            41002: {"pid": 41002, "ppid": 41000, "pgid": 41002, "rssBytes": 70 * 1024 * 1024, "uptime": "02:09:50", "command": "/cache/chrome-headless-shell --hyperframes-owned-browser"},
            41003: {"pid": 41003, "ppid": 41002, "pgid": 41002, "rssBytes": 50 * 1024 * 1024, "uptime": "02:09:50", "command": "/cache/chrome-headless-shell --type=gpu-process"},
            99999: {"pid": 99999, "ppid": 1, "pgid": 99999, "rssBytes": 20 * 1024 * 1024, "uptime": "01:00:00", "command": "/bin/node unrelated_app.js"},
        }
        status = hfm.build_hyperframes_status(
            recent_project_dirs=[str(self.proj_dir)],
            history_dirs=[str(hf_other)],
            previews_dir=previews_dir,
            procs=fake_procs,
            probe_fn=lambda port: {"isHyperframes": True, "projectName": "hf_ch1_s1_en", "projectDir": str(hf_en.resolve()), "version": "0.10.23"} if port == 3010 else None,
        )
        self.assertEqual(status["summary"]["runningCount"], 1)
        self.assertEqual(status["summary"]["totalProcessCount"], 4)
        self.assertEqual(status["summary"]["totalNodeProcessCount"], 2)
        self.assertEqual(status["summary"]["totalChromeProcessCount"], 2)
        self.assertEqual(status["summary"]["totalRssBytes"], 190 * 1024 * 1024)
        self.assertEqual(status["running"][0]["parentProjectName"], self.proj_dir.name)
        self.assertTrue(status["running"][0]["inRecentProjects"])
        stopped_dirs = [s["projectDir"] for s in status["stopped"]]
        self.assertEqual(stopped_dirs, [str(hf_zh.resolve()), str(hf_other.resolve())])

        # 4. Safe process-tree termination & stale session file cleanup
        running_dir = Path(self.tmp.name) / "hf_running"
        running_dir.mkdir(parents=True, exist_ok=True)
        (running_dir / "41000").write_text("1796923200000", encoding="utf-8")
        alive_pids = {41000, 41001, 41002, 41003}
        killed_signals: list[tuple[int, int]] = []

        def _fake_kill(p: int, sig: int) -> None:
            if sig == 0:
                if p not in alive_pids:
                    raise ProcessLookupError()
                return
            killed_signals.append((p, sig))
            if p == 41000:
                alive_pids.clear()

        with (
            mock.patch.object(hfm, "list_running_hyperframes_previews", return_value=[{**status["running"][0], "descendantPids": [41001, 41002, 41003]}]),
            mock.patch.object(hfm.os, "kill", side_effect=_fake_kill),
        ):
            stop_res = hfm.stop_hyperframes_previews(pid=41000, previews_dir=previews_dir, running_dir=running_dir, grace_timeout_sec=0.3)
        self.assertTrue(stop_res["ok"])
        self.assertEqual(len(stop_res["stopped"]), 1)
        self.assertEqual(stop_res["reclaimedBytes"], 190 * 1024 * 1024)
        self.assertEqual(killed_signals[0][0], 41000)
        self.assertFalse(sess_file.exists(), "Stale preview session JSON should be removed after stop")
        self.assertFalse((running_dir / "41000").exists(), "Stale running PID marker should be removed after stop")

        # 5. Stripped Finder PATH resolution for hyperframes executable next to NODE_BIN
        fake_bin_dir = Path(self.tmp.name) / "fake_fnm_bin"
        fake_bin_dir.mkdir(parents=True, exist_ok=True)
        fake_node = fake_bin_dir / "node"
        fake_hf = fake_bin_dir / "hyperframes"
        fake_node.write_text("#!/bin/sh\n", encoding="utf-8")
        fake_hf.write_text("#!/usr/bin/env node\n", encoding="utf-8")
        with (
            mock.patch.dict(os.environ, {"PATH": "/usr/bin:/bin", "VSTUDIO_HYPERFRAMES": "", "FNM_DIR": ""}, clear=False),
            mock.patch.object(hfm, "LOCAL_CONFIG", {}),
            mock.patch.object(hfm.shutil, "which", return_value=None),
        ):
            detected_hf = hfm.detect_hyperframes_executable(node_bin=str(fake_node))
        self.assertEqual(Path(detected_hf).resolve(), fake_hf.resolve())

        # 6. HTTP API integration: GET /api/workspace/hyperframes + POST /start, /stop, /open
        dist_dir = Path(self.tmp.name) / "dist_hf"
        dist_dir.mkdir(parents=True, exist_ok=True)
        (dist_dir / "review_app.js").write_text("console.log('hf');", encoding="utf-8")
        state_file = Path(self.tmp.name) / "desktop_state_hf.json"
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

            with (
                mock.patch.object(hfm, "_read_process_table", return_value={}),
                mock.patch.object(hfm, "detect_hyperframes_executable", return_value=str(fake_hf)),
            ):
                server.ws_state.open_project(self.proj_dir, auto_dry_preview=True)
                st_get, body_get = _req("GET", "/api/workspace/hyperframes")
                self.assertEqual(st_get, 200)
                get_obj = json.loads(body_get)
                self.assertTrue(get_obj["ok"])
                self.assertEqual(get_obj["summary"]["runningCount"], 0)
                self.assertEqual(get_obj["summary"]["stoppedCount"], 2)

                # Invalid dir (missing hyperframes.json) rejected with 400
                st_bad, _ = _req("POST", "/api/workspace/hyperframes/start", {"projectDir": str(self.proj_dir)})
                self.assertEqual(st_bad, 400)

                # Non-localhost Origin rejected with 403
                st_csrf, _ = _req("POST", "/api/workspace/hyperframes/stop", {"all": True}, headers={"Origin": "https://evil.example"})
                self.assertEqual(st_csrf, 403)

                # Valid start delegates to CLI & records history
                fake_run = mock.MagicMock(
                    returncode=0,
                    stdout=json.dumps({"ok": True, "result": {"state": "started", "port": 3022, "pid": 52000, "projectName": "hf_ch1_s1_en", "serverUrl": "http://127.0.0.1:3022", "studioUrl": "http://127.0.0.1:3022/#project/hf_ch1_s1_en"}}),
                    stderr="",
                )
                with mock.patch.object(hfm.subprocess, "run", return_value=fake_run):
                    st_start, body_start = _req("POST", "/api/workspace/hyperframes/start", {"projectDir": str(hf_en)})
                self.assertEqual(st_start, 200)
                start_obj = json.loads(body_start)
                self.assertTrue(start_obj["ok"])
                self.assertEqual(start_obj["started"]["port"], 3022)
                self.assertIn(str(hf_en.resolve()), server.ws_state.list_hyperframes_history())
        finally:
            server.shutdown()
            server.server_close()
            t.join(timeout=2)

    def test_bgm_library_range_stream_import_and_project_save_http_api(self) -> None:
        import base64
        import wave
        from unittest import mock

        shared_bgm_dir = Path(self.tmp.name) / "shared_bgm"
        shared_bgm_dir.mkdir(parents=True, exist_ok=True)
        proj_bgm_dir = self.proj_dir / "assets" / "bgm"
        proj_bgm_dir.mkdir(parents=True, exist_ok=True)

        def _make_pcm_wav(target: Path, duration_sec: float = 1.2, sr: int = 16000) -> bytes:
            n_frames = int(sr * duration_sec)
            with wave.open(str(target), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(sr)
                wf.writeframes(b"\x10\x02" * n_frames)
            return target.read_bytes()

        shared_wav_bytes = _make_pcm_wav(shared_bgm_dir / "doc_minimal_pulse.wav", duration_sec=1.5)
        (shared_bgm_dir / "doc_minimal_pulse.json").write_text(
            json.dumps({"title": "Doc Minimal Pulse", "source": "Mixkit", "license": "Royalty-Free"}),
            encoding="utf-8",
        )
        # Banned track in folder must be automatically excluded from library scan & blocked from streaming
        _make_pcm_wav(shared_bgm_dir / "harsh_glitch_static.wav", duration_sec=0.5)

        _make_pcm_wav(proj_bgm_dir / "proj_theme.wav", duration_sec=2.0)
        (proj_bgm_dir / "MANIFEST.md").write_text("| `proj_theme.wav` | Custom project intro bed |\n", encoding="utf-8")

        dist_dir = Path(self.tmp.name) / "dist_bgm"
        dist_dir.mkdir(parents=True, exist_ok=True)
        (dist_dir / "review_app.js").write_text("console.log('bgm');", encoding="utf-8")
        state_file = Path(self.tmp.name) / "desktop_state_bgm.json"

        with mock.patch.dict(os.environ, {"VSTUDIO_BGM_DIR": str(shared_bgm_dir)}, clear=False):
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
                    hdrs = {**(headers or {})}
                    raw = None
                    if body is not None:
                        hdrs["Content-Type"] = "application/json"
                        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
                    conn.request(method, path, body=raw, headers=hdrs)
                    resp = conn.getresponse()
                    data = resp.read()
                    resp_hdrs = {k.lower(): v for k, v in resp.getheaders()}
                    conn.close()
                    return resp.status, data, resp_hdrs

                st_open, _, _ = _req("POST", "/api/workspace/open", {"path": str(self.proj_dir), "editionId": "zh"})
                self.assertEqual(st_open, 200)

                # 1. GET /api/bgm/library scans shared & project tracks, sidecar notes, durations, and excludes banned files
                st_lib, body_lib, _ = _req("GET", "/api/bgm/library")
                self.assertEqual(st_lib, 200)
                lib_obj = json.loads(body_lib)
                self.assertTrue(lib_obj["ok"])
                file_names = {tr["fileName"] for tr in lib_obj["tracks"]}
                self.assertIn("doc_minimal_pulse.wav", file_names)
                self.assertIn("proj_theme.wav", file_names)
                self.assertNotIn("harsh_glitch_static.wav", file_names)

                shared_tr = next(tr for tr in lib_obj["tracks"] if tr["fileName"] == "doc_minimal_pulse.wav")
                proj_tr = next(tr for tr in lib_obj["tracks"] if tr["fileName"] == "proj_theme.wav")
                self.assertEqual(shared_tr["scope"], "shared")
                self.assertEqual(shared_tr["file"], "doc_minimal_pulse.wav")
                self.assertGreater(shared_tr["durationSec"], 1.0)
                self.assertIn("Mixkit", shared_tr["note"])
                self.assertEqual(proj_tr["scope"], "project")
                self.assertEqual(proj_tr["file"], "assets/bgm/proj_theme.wav")
                self.assertIn("Custom project intro bed", proj_tr["note"])

                # 2. GET /api/bgm/stream supports HTTP 206 Partial Content Range requests & blocks traversal/banned files
                st_rng, body_rng, hdr_rng = _req(
                    "GET", shared_tr["streamUrl"], headers={"Range": "bytes=0-31"}
                )
                self.assertEqual(st_rng, 206)
                self.assertEqual(len(body_rng), 32)
                self.assertEqual(body_rng, shared_wav_bytes[:32])
                self.assertEqual(hdr_rng.get("accept-ranges"), "bytes")
                self.assertTrue((hdr_rng.get("content-range") or "").startswith("bytes 0-31/"))

                st_trav, _, _ = _req("GET", "/api/bgm/stream?scope=project&file=../../video_project.json")
                self.assertEqual(st_trav, 404)
                st_ban_stream, _, _ = _req("GET", "/api/bgm/stream?scope=shared&file=harsh_glitch_static.wav")
                self.assertEqual(st_ban_stream, 404)

                # 3. POST /api/bgm/import imports base64 track into shared library & rejects banned filenames
                ext_wav = Path(self.tmp.name) / "fresh_import.wav"
                ext_bytes = _make_pcm_wav(ext_wav, duration_sec=0.8)
                st_imp, body_imp, _ = _req(
                    "POST",
                    "/api/bgm/import",
                    {
                        "scope": "shared",
                        "fileName": "fresh_import.wav",
                        "base64Data": base64.b64encode(ext_bytes).decode("ascii"),
                    },
                )
                self.assertEqual(st_imp, 200)
                imp_obj = json.loads(body_imp)
                self.assertTrue(imp_obj["ok"])
                self.assertEqual(imp_obj["imported"]["file"], "fresh_import.wav")
                self.assertTrue((shared_bgm_dir / "fresh_import.wav").is_file())

                st_imp_ban, _, _ = _req(
                    "POST",
                    "/api/bgm/import",
                    {
                        "scope": "shared",
                        "fileName": "white_noise_burst.mp3",
                        "base64Data": base64.b64encode(b"fake").decode("ascii"),
                    },
                )
                self.assertEqual(st_imp_ban, 400)

                # 4. POST /api/project/bgm atomically writes video_project.json + supports /api/editor/undo
                first_scene_id = self.sample_proj["chapters"][0]["scenes"][0]["id"]
                st_save, body_save, _ = _req(
                    "POST",
                    "/api/project/bgm",
                    {
                        "enabled": True,
                        "file": "doc_minimal_pulse.wav",
                        "gain_db": -28.0,
                        "duck_db": -7.0,
                        "mute_scenes": [first_scene_id],
                        "remixPreview": True,
                    },
                )
                self.assertEqual(st_save, 200)
                save_obj = json.loads(body_save)
                self.assertTrue(save_obj["ok"])
                self.assertTrue(save_obj["bgm"]["enabled"])
                self.assertTrue(save_obj["bgm"]["exists"])
                self.assertEqual(save_obj["bgm"]["mute_scenes"], [first_scene_id])

                disk_proj = json.loads(self.zh_file.read_text(encoding="utf-8"))
                self.assertEqual(
                    disk_proj["bgm"],
                    {
                        "enabled": True,
                        "file": "doc_minimal_pulse.wav",
                        "gain_db": -28.0,
                        "duck_db": -7.0,
                        "mute_scenes": [first_scene_id],
                    },
                )

                # Reject banned BGM save without corrupting disk JSON
                st_bad_save, _, _ = _req(
                    "POST",
                    "/api/project/bgm",
                    {"enabled": True, "file": "glitch_alarm.mp3", "gain_db": -28.0, "duck_db": -7.0},
                )
                self.assertEqual(st_bad_save, 400)
                self.assertEqual(json.loads(self.zh_file.read_text(encoding="utf-8"))["bgm"]["file"], "doc_minimal_pulse.wav")

                # Undo reverts BGM edit cleanly
                st_undo, body_undo, _ = _req("POST", "/api/editor/undo", {})
                self.assertEqual(st_undo, 200)
                self.assertTrue(json.loads(body_undo)["ok"])
                self.assertNotIn("bgm", json.loads(self.zh_file.read_text(encoding="utf-8")))

                # 5. Fast audio-only preview remix (`remixPreview: true`) updates chapter/master audio & bundleVersion with zero TTS
                from vstudio import chapter_builders as cb

                cache_dir = self.zh_out / ".vstudio_cache"
                cache_dir.mkdir(parents=True, exist_ok=True)
                seeded_clause = cache_dir / "clause_seeded_bgm_test.wav"
                _make_pcm_wav(seeded_clause, duration_sec=0.6, sr=48000)

                def _mock_group(grp_texts, *args, **kwargs):
                    return [
                        (seeded_clause, 0.6, [{"text": "测", "start": 0.05, "end": 0.5}], "default", "chat")
                        for _ in grp_texts
                    ]

                def _mock_single(*args, **kwargs):
                    return (seeded_clause, 0.6, [{"text": "测", "start": 0.05, "end": 0.5}], "default", "chat")

                _, ver_before_body, _ = _req("GET", "/api/version")
                ver_before = json.loads(ver_before_body)["bundleVersion"]
                with (
                    mock.patch.object(
                        cb,
                        "load_voice_registry",
                        return_value={"default_voice": "default", "voices": {"default": {"gpt_weights": "g.ckpt", "sovits_weights": "s.pth"}}},
                    ),
                    mock.patch.object(cb, "synth_and_align_group", side_effect=_mock_group),
                    mock.patch.object(cb, "synth_and_align_clause", side_effect=_mock_single),
                ):
                    st_rmx, body_rmx, _ = _req(
                        "POST",
                        "/api/project/bgm",
                        {
                            "enabled": True,
                            "file": "doc_minimal_pulse.wav",
                            "gain_db": -26.5,
                            "duck_db": -6.0,
                            "mute_scenes": [],
                            "remixPreview": True,
                        },
                    )
                self.assertEqual(st_rmx, 200)
                rmx_obj = json.loads(body_rmx)
                self.assertTrue(rmx_obj["ok"])
                self.assertTrue(rmx_obj["remixed"])
                self.assertEqual(rmx_obj["mode"], "preview")
                self.assertNotEqual(rmx_obj["bundleVersion"], ver_before)
                self.assertTrue(any(f.endswith(".wav") for f in rmx_obj.get("chapterAudioFiles", [])))

                st_prog, body_prog, _ = _req("GET", "/api/bgm/remix-progress")
                self.assertEqual(st_prog, 200)
                prog_obj = json.loads(body_prog)
                self.assertTrue(prog_obj["ok"])
                self.assertFalse(prog_obj["active"])
                self.assertEqual(prog_obj["phase"], "done")
                self.assertEqual(prog_obj["percent"], 100)
                self.assertGreaterEqual(prog_obj["chapterTotal"], 1)

                # 6. POST /api/project/avatar one-click toggle + legacy preview_bundle auto-heal on open_project
                fake_avatar_dir = Path(self.tmp.name) / "fake_bear_pack"
                fake_avatar_dir.mkdir(parents=True, exist_ok=True)
                # Minimal 1x1 transparent PNG
                min_png = base64.b64decode(
                    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
                )
                (fake_avatar_dir / "idle.png").write_bytes(min_png)
                (fake_avatar_dir / "talk.png").write_bytes(min_png)

                with mock.patch.dict(os.environ, {"VSTUDIO_DEFAULT_AVATAR": str(fake_avatar_dir)}, clear=False):
                    st_av_off, body_av_off, _ = _req("POST", "/api/project/avatar", {"enabled": False})
                    self.assertEqual(st_av_off, 200)
                    av_off_obj = json.loads(body_av_off)
                    self.assertTrue(av_off_obj["ok"])
                    self.assertFalse(av_off_obj["avatarEnabled"])
                    self.assertIs(json.loads(self.zh_file.read_text(encoding="utf-8"))["avatar"], False)
                    _, b_off_raw, _ = _req("GET", "/api/bundle")
                    self.assertNotIn("avatar", json.loads(b_off_raw)["chapters"][0])

                    st_av_on, body_av_on, _ = _req("POST", "/api/project/avatar", {"enabled": True})
                    self.assertEqual(st_av_on, 200)
                    av_on_obj = json.loads(body_av_on)
                    self.assertTrue(av_on_obj["ok"])
                    self.assertTrue(av_on_obj["avatarEnabled"])
                    self.assertEqual(json.loads(self.zh_file.read_text(encoding="utf-8"))["avatar"], "default")
                    _, b_on_raw, _ = _req("GET", "/api/bundle")
                    self.assertTrue(json.loads(b_on_raw)["chapters"][0]["avatar"]["enabled"])

                # 7. POST /api/project/waveform one-click toggle (syncs video_project*.json + hot-patches preview bundle)
                st_wf_off, body_wf_off, _ = _req("POST", "/api/project/waveform", {"enabled": False})
                self.assertEqual(st_wf_off, 200)
                wf_off_obj = json.loads(body_wf_off)
                self.assertTrue(wf_off_obj["ok"])
                self.assertFalse(wf_off_obj["showWaveform"])
                self.assertIs(json.loads(self.zh_file.read_text(encoding="utf-8"))["show_waveform"], False)
                _, b_wf_off_raw, _ = _req("GET", "/api/bundle")
                self.assertIs(json.loads(b_wf_off_raw)["chapters"][0]["showWaveform"], False)

                st_wf_on, body_wf_on, _ = _req("POST", "/api/project/waveform", {"enabled": True, "style": "silk_ribbon"})
                self.assertEqual(st_wf_on, 200)
                wf_on_obj = json.loads(body_wf_on)
                self.assertTrue(wf_on_obj["ok"])
                self.assertTrue(wf_on_obj["showWaveform"])
                self.assertEqual(wf_on_obj["waveformStyle"], "silk_ribbon")
                zh_saved = json.loads(self.zh_file.read_text(encoding="utf-8"))
                self.assertIs(zh_saved["show_waveform"], True)
                self.assertEqual(zh_saved["waveform_style"], "silk_ribbon")
                _, b_wf_on_raw, _ = _req("GET", "/api/bundle")
                b_wf_on_ch0 = json.loads(b_wf_on_raw)["chapters"][0]
                self.assertIs(b_wf_on_ch0["showWaveform"], True)
                self.assertEqual(b_wf_on_ch0["waveformStyle"], "silk_ribbon")
            finally:
                server.shutdown()
                server.server_close()
                t.join(timeout=2)


if __name__ == "__main__":
    unittest.main()
