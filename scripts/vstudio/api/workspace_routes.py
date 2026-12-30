"""Workspace Hub, Live Studios, HyperFrames, Thumbnail, Cache & Model Unload HTTP routes."""

from __future__ import annotations

from http import HTTPStatus
from pathlib import Path
from typing import Any

from ..hyperframes_manager import build_hyperframes_status, handle_hyperframes_post
from ..mlx_audio_daemon import unload_mlx_audio_daemon_models
from ..project_editor import clean_project_cache, discover_project_dir
from ..studio_daemon import (
    _kill_port_listeners,
    _load_preview_registry,
    _save_preview_registry,
    list_active_studios,
)
from ..thumb_cache import get_or_build_cached_thumb
from ..voice_registry import unload_tts_server_models


def handle_workspace_get(handler: Any, req_path: str, qs: dict[str, list[str]], head_only: bool = False) -> bool:
    """Handle `/api/workspace/*` GET/HEAD routes. Returns True if handled."""
    state = handler.state

    if req_path == "/api/workspace/status":
        info, chosen = state.get_active_context()
        handler._send_json(
            {
                "ok": True,
                "workspaceMode": True,
                "activeProject": info,
                "activeEdition": chosen,
                "recentProjects": state.list_recent_projects(),
                "jobs": state.jobs.list_jobs(),
                "environment": state.environment_info(),
            },
            head_only=head_only,
        )
        return True

    if req_path == "/api/workspace/live-studios":
        try:
            studios = list_active_studios()
        except Exception:
            studios = []
        handler._send_json({"ok": True, "studios": studios}, head_only=head_only)
        return True

    if req_path == "/api/workspace/hyperframes":
        handler._send_json(
            build_hyperframes_status(
                recent_project_dirs=state.list_recent_project_dirs(),
                history_dirs=state.list_hyperframes_history(),
            ),
            head_only=head_only,
        )
        return True

    if req_path == "/api/workspace/thumb":
        dir_str = (qs.get("dir") or [""])[0]
        ed_id = (qs.get("edition") or [""])[0]
        if not dir_str:
            handler._send_bytes(b"Missing dir", "text/plain", status=HTTPStatus.BAD_REQUEST, head_only=head_only)
            return True
        cand_dir = Path(dir_str).expanduser().resolve()
        if not state.is_known_project_dir(cand_dir):
            handler._send_bytes(b"Forbidden", "text/plain", status=HTTPStatus.FORBIDDEN, head_only=head_only)
            return True
        try:
            info = discover_project_dir(cand_dir)
            eds = info["editions"]
            target_ed = next((e for e in eds if ed_id and e["editionId"] == ed_id), None)
            if target_ed is None:
                target_ed = next((e for e in eds if e.get("hasCover")), None) or next(
                    (e for e in eds if e.get("coverPath")), eds[0]
                )
            thumb_str = target_ed.get("coverPath") or target_ed.get("storyboardPath") or ""
            thumb_p = Path(thumb_str) if thumb_str else None
            if thumb_p and thumb_p.is_file():
                out_dir_str = str(target_ed.get("outDir") or "")
                cache_root = (
                    (Path(out_dir_str) / ".vstudio_cache")
                    if out_dir_str
                    else (cand_dir / "video_output" / ".vstudio_cache")
                )
                served_thumb = get_or_build_cached_thumb(thumb_p, cache_root, max_width=640)
                handler._serve_file_with_range(served_thumb, cache_control="public, max-age=3600", head_only=head_only)
                return True
        except Exception:
            pass
        handler._send_bytes(b"No thumbnail", "text/plain", status=HTTPStatus.NOT_FOUND, head_only=head_only)
        return True

    return False


def handle_workspace_post(handler: Any, req_path: str, payload: dict[str, Any]) -> bool:
    """Handle project-independent `/api/workspace/*` POST routes. Returns True if handled."""
    state = handler.state

    if req_path == "/api/workspace/open":
        target = str(payload.get("path") or "").strip()
        if not target:
            handler._send_json({"ok": False, "error": "Missing 'path'"}, status=HTTPStatus.BAD_REQUEST)
            return True
        try:
            handler._send_json(
                state.open_project(
                    target,
                    edition_id=str(payload.get("editionId") or "").strip() or None,
                    auto_dry_preview=bool(payload.get("autoDryPreview", True)),
                )
            )
        except FileNotFoundError as exc:
            handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.NOT_FOUND)
        except Exception as exc:
            handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
        return True

    if req_path == "/api/workspace/close":
        state.close_project()
        handler._send_json({"ok": True})
        return True

    if req_path == "/api/workspace/recent/remove":
        p_str = str(payload.get("projectDir") or "").strip()
        if not p_str:
            handler._send_json({"ok": False, "error": "Missing 'projectDir'"}, status=HTTPStatus.BAD_REQUEST)
            return True
        state.remove_recent(p_str)
        handler._send_json({"ok": True})
        return True

    if req_path == "/api/workspace/live-studios/stop":
        stop_all = bool(payload.get("all", False))
        raw_port = payload.get("port")
        target_port: int | None = None
        if raw_port is not None:
            try:
                target_port = int(raw_port)
            except (TypeError, ValueError):
                handler._send_json({"ok": False, "error": "Invalid 'port' integer"}, status=HTTPStatus.BAD_REQUEST)
                return True
        active = list_active_studios()
        stopped_ports: list[int] = []
        for st in active:
            p = int(st.get("port") or 0)
            if not p:
                continue
            if stop_all or (target_port is not None and target_port == p):
                if _kill_port_listeners(p):
                    stopped_ports.append(p)
        try:
            if stop_all:
                _save_preview_registry({})
            elif stopped_ports:
                reg = _load_preview_registry()
                cleaned_reg = {k: v for k, v in reg.items() if int((v or {}).get("port") or 0) not in stopped_ports}
                _save_preview_registry(cleaned_reg)
        except Exception:
            pass
        handler._send_json({"ok": True, "stoppedPorts": stopped_ports, "remaining": list_active_studios()})
        return True

    if req_path.startswith("/api/workspace/hyperframes/"):
        status_code, body = handle_hyperframes_post(req_path, payload, state)
        handler._send_json(body, status=status_code)
        return True

    if req_path == "/api/workspace/cache/clean":
        p_str = str(payload.get("projectDir") or "").strip()
        if not p_str:
            handler._send_json({"ok": False, "error": "Missing 'projectDir'"}, status=HTTPStatus.BAD_REQUEST)
            return True
        cand = Path(p_str).expanduser().resolve()
        if not state.is_known_project_dir(cand):
            handler._send_json(
                {"ok": False, "error": "Project directory is not in workspace list"},
                status=HTTPStatus.FORBIDDEN,
            )
            return True
        running_job = state.jobs.find_running_job_for(str(cand), edition_id=None)
        if running_job is not None:
            handler._send_json(
                {"ok": False, "error": f"该工程正在执行后台任务「{running_job.label}」，请等待完成或先停止后再清理缓存。"},
                status=HTTPStatus.CONFLICT,
            )
            return True
        clean_mode = str(payload.get("mode") or "all").strip().lower()
        res = clean_project_cache(cand, mode=clean_mode)
        closed_active = state.close_if_active(cand) if res.get("mode") == "all" else False
        res["closedActiveProject"] = closed_active
        handler._send_json(res)
        return True

    if req_path == "/api/workspace/mlx/unload":
        unloaded = unload_mlx_audio_daemon_models()
        handler._send_json({"ok": True, "unloaded": unloaded, "environment": state.environment_info()})
        return True

    if req_path == "/api/workspace/tts/unload":
        res = unload_tts_server_models(stop_if_no_unload=True)
        handler._send_json({**res, "environment": state.environment_info()})
        return True

    return False
