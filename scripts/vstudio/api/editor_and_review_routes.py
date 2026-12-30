"""Active-project Review Bundle, Notes, Canvas Overlays & Micro-Editor HTTP routes."""

from __future__ import annotations

import base64
import copy
import json
import tempfile
from http import HTTPStatus
from pathlib import Path
from typing import Any

from ..fs_sync import project_edit_lock
from ..linter import lint_project
from ..project_editor import (
    EditHistoryStore,
    apply_project_patch,
    apply_undo_or_redo,
    build_primitive_specs,
    compute_dirty_tts_clauses,
    compute_file_sha256,
    import_project_asset,
    rebuild_dry_preview_bundle,
    safe_slug_name,
    set_project_avatar_visibility,
    set_project_waveform_visibility,
)
from ..review_server import _MAX_NOTES_BODY_BYTES, _atomic_write_text, _read_json_safe


def notes_paths(ctx: dict[str, Any]) -> tuple[Path, Path]:
    safe_slug = safe_slug_name(str(ctx["slug"]))
    out_dir = ctx["outDir"]
    return out_dir / ".vstudio_cache" / f"review_notes_{safe_slug}.json", out_dir / f"{safe_slug}_review_notes.md"


def handle_editor_and_review_get(
    handler: Any,
    req_path: str,
    ctx: dict[str, Any] | None,
    head_only: bool = False,
) -> bool:
    """Handle `/api/{version,bundle,storyboard.jpg,notes,editor/source}` GET/HEAD routes."""
    if req_path == "/api/version":
        if not ctx:
            handler._send_json(
                {
                    "slug": "",
                    "editionId": "",
                    "bundleVersion": "",
                    "sourceHash": "",
                    "externalChanged": False,
                    "mode": "none",
                    "engine": "workspace-desktop",
                    "updatedAt": 0.0,
                },
                head_only=head_only,
            )
            return True
        identity = _read_json_safe(ctx["studioPropsPath"])
        bundle_p: Path = ctx["bundlePath"]
        src_hash = compute_file_sha256(ctx["projFile"])
        hist_st = EditHistoryStore(ctx["outDir"], ctx["slug"]).status(current_hash=src_hash)
        handler._send_json(
            {
                "slug": ctx["slug"],
                "editionId": ctx["edition"]["editionId"],
                "projectDir": str(ctx["projDir"]),
                "bundleVersion": str(identity.get("bundleVersion") or ""),
                "sourceHash": src_hash,
                "externalChanged": bool(hist_st["externalChanged"]),
                "mode": str(identity.get("mode") or "none"),
                "engine": "workspace-desktop",
                "updatedAt": round(bundle_p.stat().st_mtime, 3) if bundle_p.is_file() else 0.0,
            },
            head_only=head_only,
        )
        return True

    if req_path == "/api/bundle":
        if not ctx:
            handler._send_json({"ok": False, "noActiveProject": True, "chapters": []}, head_only=head_only)
            return True
        bundle = _read_json_safe(ctx["bundlePath"])
        if not isinstance(bundle.get("chapters"), list) or not bundle.get("chapters"):
            try:
                rebuild_dry_preview_bundle(
                    json.loads(ctx["projFile"].read_text(encoding="utf-8")),
                    ctx["projDir"],
                    ctx["outDir"],
                )
                ctx = handler.state.active_paths() or ctx
                bundle = _read_json_safe(ctx["bundlePath"])
            except Exception as exc:
                handler._send_json(
                    {
                        "ok": False,
                        "missingPreviewBundle": True,
                        "error": f"预览缓存已清空且快速排版重建失败：{exc}",
                        "slug": ctx["slug"],
                        "projectTitle": ctx["edition"].get("title") or ctx["slug"],
                        "editionId": ctx["edition"]["editionId"],
                        "projectFile": str(ctx["projFile"]),
                        "outDir": str(ctx["outDir"]),
                        "chapters": [],
                    },
                    head_only=head_only,
                )
                return True
        sb_p = Path(ctx["edition"]["storyboardPath"]) if ctx["edition"].get("storyboardPath") else None
        _, md_p = notes_paths(ctx)
        bundle.update(
            {
                "hasStoryboard": bool(sb_p and sb_p.is_file()),
                "storyboardUrl": "/api/storyboard.jpg" if (sb_p and sb_p.is_file()) else "",
                "reviewNotesPath": str(md_p),
                "editionId": ctx["edition"]["editionId"],
                "projectFile": str(ctx["projFile"]),
                "outDir": str(ctx["outDir"]),
            }
        )
        handler._send_json(bundle, head_only=head_only)
        return True

    if req_path == "/api/storyboard.jpg":
        if not ctx or not ctx["edition"].get("storyboardPath"):
            handler._send_bytes(b"Storyboard not rendered", "text/plain", status=HTTPStatus.NOT_FOUND, head_only=head_only)
            return True
        handler._serve_file_with_range(Path(ctx["edition"]["storyboardPath"]), cache_control="no-store", head_only=head_only)
        return True

    if req_path == "/api/notes":
        if not ctx:
            handler._send_json({"notes": {}, "approved": {}, "markdown": "", "fileName": "", "path": ""}, head_only=head_only)
            return True
        cache_json, out_md = notes_paths(ctx)
        saved = _read_json_safe(cache_json)
        handler._send_json(
            {
                "notes": saved.get("notes") if isinstance(saved.get("notes"), dict) else {},
                "approved": saved.get("approved") if isinstance(saved.get("approved"), dict) else {},
                "markdown": str(saved.get("markdown") or ""),
                "fileName": out_md.name,
                "path": str(out_md),
            },
            head_only=head_only,
        )
        return True

    if req_path == "/api/editor/source":
        if not ctx:
            handler._send_json({"ok": False, "error": "No active project"}, status=HTTPStatus.NOT_FOUND, head_only=head_only)
            return True
        proj_file, proj_dir, out_dir, slug = ctx["projFile"], ctx["projDir"], ctx["outDir"], ctx["slug"]
        try:
            proj_obj = json.loads(proj_file.read_text(encoding="utf-8"))
            src_hash = compute_file_sha256(proj_file)
        except Exception as exc:
            handler._send_json(
                {"ok": False, "error": f"Failed to read project JSON: {exc}"},
                status=HTTPStatus.INTERNAL_SERVER_ERROR,
                head_only=head_only,
            )
            return True
        schema_error, lint_warnings = "", []
        try:
            lint_warnings = lint_project(copy.deepcopy(proj_obj), strict_sync=False, proj_dir=proj_dir)
        except Exception as exc:
            schema_error = str(exc)
        handler._send_json(
            {
                "ok": True,
                "projectDir": str(proj_dir),
                "projectFile": str(proj_file),
                "outDir": str(out_dir),
                "editionId": ctx["edition"]["editionId"],
                "lang": ctx["edition"]["lang"],
                "slug": slug,
                "sourceHash": src_hash,
                "source": proj_obj,
                "lintWarnings": lint_warnings,
                "schemaError": schema_error,
                "history": EditHistoryStore(out_dir, slug).status(current_hash=src_hash),
                "dirtyTts": compute_dirty_tts_clauses(proj_obj, _read_json_safe(ctx["bundlePath"])),
                "specs": build_primitive_specs(proj_obj, proj_dir=proj_dir),
            },
            head_only=head_only,
        )
        return True

    return False


def _handle_import_asset(handler: Any, ctx: dict[str, Any], payload: dict[str, Any]) -> None:
    src_path_str = str(payload.get("sourcePath") or "").strip()
    b64_data = str(payload.get("base64Data") or "").strip()
    file_name = str(payload.get("fileName") or "").strip()
    scene_id = str(payload.get("sceneId") or "").strip()
    field_name = str(payload.get("field") or "").strip()
    try:
        if src_path_str:
            imp = import_project_asset(ctx["projDir"], ctx["edition"]["lang"], Path(src_path_str), out_dir=ctx["outDir"], slug=ctx["slug"])
        elif b64_data and file_name:
            ext = Path(file_name).suffix.lower()
            with tempfile.NamedTemporaryFile(prefix="vstudio_drop_", suffix=ext, delete=False) as tf:
                tmp_asset = Path(tf.name)
                tf.write(base64.b64decode(b64_data))
            try:
                imp = import_project_asset(
                    ctx["projDir"],
                    ctx["edition"]["lang"],
                    tmp_asset,
                    out_dir=ctx["outDir"],
                    slug=ctx["slug"],
                    preferred_name=file_name,
                )
            finally:
                tmp_asset.unlink(missing_ok=True)
        else:
            handler._send_json({"ok": False, "error": "Provide 'sourcePath' or ('fileName' + 'base64Data')"}, status=HTTPStatus.BAD_REQUEST)
            return
        patch_res = None
        if scene_id and field_name:
            patch_res = apply_project_patch(
                ctx["projFile"],
                ctx["outDir"],
                [{"op": "update_scene_data", "sceneId": scene_id, "patch": {field_name: imp["relativePath"]}}],
                label=f"替换 {scene_id} 素材 ({imp['fileName']})",
                force=True,
            )
        handler._send_json({"ok": True, "asset": imp, "patch": patch_res})
    except Exception as exc:
        handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)


def handle_editor_and_review_post(
    handler: Any,
    req_path: str,
    ctx: dict[str, Any],
    payload: dict[str, Any],
) -> bool:
    """Handle active-project `/api/{project,workspace/switch-edition,notes,editor/*}` POST routes."""
    if req_path in ("/api/project/avatar", "/api/project/waveform"):
        try:
            if req_path == "/api/project/avatar":
                res = set_project_avatar_visibility(ctx["projFile"], ctx["outDir"], bool(payload.get("enabled", True)))
            else:
                res = set_project_waveform_visibility(
                    ctx["projFile"], ctx["outDir"], bool(payload.get("enabled", True)), payload.get("style")
                )
            handler._send_json(res)
        except Exception as exc:
            handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
        return True

    if req_path == "/api/workspace/switch-edition":
        ed_id = str(payload.get("editionId") or "").strip()
        if not ed_id:
            handler._send_json({"ok": False, "error": "Missing 'editionId'"}, status=HTTPStatus.BAD_REQUEST)
            return True
        try:
            handler._send_json(handler.state.open_project(ctx["projDir"], edition_id=ed_id, auto_dry_preview=True))
        except Exception as exc:
            handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
        return True

    if req_path == "/api/notes":
        if int(handler.headers.get("Content-Length") or "0") > _MAX_NOTES_BODY_BYTES:
            handler._send_json({"ok": False, "error": "Payload too large"}, status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            return True
        req_slug = str(payload.get("slug") or "").strip()
        req_ed = str(payload.get("editionId") or "").strip()
        if (req_slug and safe_slug_name(req_slug) != safe_slug_name(str(ctx["slug"]))) or (
            req_ed and req_ed != str(ctx["edition"].get("editionId") or "")
        ):
            handler._send_json(
                {"ok": False, "conflict": True, "error": "Active project/edition changed before notes save arrived"},
                status=HTTPStatus.CONFLICT,
            )
            return True
        notes = payload.get("notes") if isinstance(payload.get("notes"), dict) else {}
        approved = payload.get("approved") if isinstance(payload.get("approved"), dict) else {}
        markdown = str(payload.get("markdown") or "").strip()
        cache_json, out_md = notes_paths(ctx)
        with project_edit_lock(ctx["projDir"]):
            _atomic_write_text(cache_json, json.dumps({"notes": notes, "approved": approved, "markdown": markdown}, ensure_ascii=False, indent=2))
            if markdown:
                _atomic_write_text(out_md, f"# 审片修改意见单 · {ctx['edition'].get('title') or ctx['slug']}\n\n{markdown}\n")
            else:
                out_md.unlink(missing_ok=True)
        handler._send_json(
            {
                "ok": True,
                "count": len(notes),
                "approvedCount": sum(1 for v in approved.values() if v),
                "fileName": out_md.name,
                "path": str(out_md),
            }
        )
        return True

    if req_path == "/api/editor/patch":
        ops = payload.get("ops")
        if not isinstance(ops, list) or not ops:
            handler._send_json({"ok": False, "error": "'ops' must be a non-empty list"}, status=HTTPStatus.BAD_REQUEST)
            return True
        try:
            res = apply_project_patch(
                ctx["projFile"],
                ctx["outDir"],
                ops,
                label=str(payload.get("label") or ""),
                base_hash=str(payload.get("baseHash") or "") or None,
                force=bool(payload.get("force", False)),
            )
            handler._send_json(res, status=HTTPStatus.CONFLICT if res.get("conflict") else HTTPStatus.OK)
        except Exception as exc:
            handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
        return True

    if req_path in ("/api/editor/undo", "/api/editor/redo"):
        try:
            res = apply_undo_or_redo(ctx["projFile"], ctx["outDir"], direction="undo" if req_path.endswith("/undo") else "redo")
            handler._send_json(res, status=HTTPStatus.OK if res.get("ok") else HTTPStatus.BAD_REQUEST)
        except Exception as exc:
            handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
        return True

    if req_path == "/api/editor/reload-external":
        try:
            with project_edit_lock(ctx["projDir"]):
                raw_text = ctx["projFile"].read_text(encoding="utf-8")
                parsed_proj = json.loads(raw_text)
                if not isinstance(parsed_proj, dict) or not isinstance(parsed_proj.get("chapters"), list):
                    raise ValueError("外部修改后的 JSON 缺少有效的 chapters 数组")
                cur_hash = compute_file_sha256(ctx["projFile"])
                if str(_read_json_safe(ctx["studioPropsPath"]).get("mode") or "") == "dry-preview":
                    rebuild_dry_preview_bundle(parsed_proj, ctx["projDir"], ctx["outDir"])
                EditHistoryStore(ctx["outDir"], ctx["slug"]).set_known_hash(cur_hash)
            handler._send_json({"ok": True, "sourceHash": cur_hash})
        except Exception as exc:
            handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
        return True

    if req_path == "/api/editor/import-asset":
        _handle_import_asset(handler, ctx, payload)
        return True

    return False
