"""Unified multi-project Workspace & Micro-Editing HTTP/SSE server for Video Studio.app (macOS Desktop)."""

from __future__ import annotations

import argparse
import base64
import copy
import html as html_lib
import json
import os
import signal
import sys
import threading
import time
import urllib.parse
import uuid
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from .bgm_library import handle_bgm_http_get, handle_bgm_http_post
from .config import RUNTIME_DIR, SKILL_ROOT
from .hyperframes_manager import build_hyperframes_status, handle_hyperframes_post
from .linter import lint_project
from .mlx_audio_daemon import unload_mlx_audio_daemon_models
from .thumb_cache import get_or_build_cached_thumb
from .voice_registry import unload_tts_server_models
from .project_editor import (
    EditHistoryStore,
    apply_project_patch,
    apply_undo_or_redo,
    build_primitive_specs,
    clean_project_cache,
    compute_dirty_tts_clauses,
    compute_file_sha256,
    discover_project_dir,
    import_project_asset,
    rebuild_dry_preview_bundle,
    safe_slug_name,
    set_project_avatar_visibility,
    set_project_waveform_visibility,
)
from .review_server import _MAX_NOTES_BODY_BYTES, _RANGE_RE, _atomic_write_text, _guess_mime, _read_json_safe
from .studio_daemon import (
    _kill_port_listeners,
    _load_preview_registry,
    _save_preview_registry,
    ensure_review_app_built,
    list_active_studios,
)
from .workspace_jobs import JobManager, JobRecord, WorkspaceState, build_job_command  # noqa: F401


_MAX_API_BODY_BYTES = 20 * 1024 * 1024
_PROJECT_STATIC_ALLOWED_EXTS = {
    ".html", ".htm", ".css", ".js", ".png", ".jpg", ".jpeg", ".webp",
    ".svg", ".gif", ".ico", ".woff2", ".woff", ".mp4", ".webm", ".md", ".txt",
}


def build_workspace_index_html(app_hash: str = "", active_title: str = "Video Studio") -> str:
    """Build Workspace Workbench host HTML (runs identically inside Electron or local Chrome)."""
    title = html_lib.escape(active_title or "Video Studio")
    ver_q = f"?v={urllib.parse.quote(app_hash)}" if app_hash else ""
    initial_props = json.dumps(json.dumps({"engine": "workspace-desktop", "workspaceMode": True}, ensure_ascii=False))
    return (
        "<!doctype html>\n"
        '<html lang="zh-CN">\n'
        "<head>\n"
        '  <meta charset="utf-8" />\n'
        '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n'
        '  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 32 32\'%3E%3Crect width=\'32\' height=\'32\' rx=\'7\' fill=\'%23262626\'/%3E%3Crect x=\'7\' y=\'7\' width=\'5\' height=\'18\' rx=\'2\' fill=\'%23FE8A00\'/%3E%3Cpolygon points=\'16,9 26,16 16,23\' fill=\'%23F5F5F5\'/%3E%3C/svg%3E" />\n'
        f"  <title>{title}</title>\n"
        '  <script>window.remotion_projectName = "vstudio-desktop"; window.remotion_staticBase = "/public"; window.vstudio_workspace = true;</script>\n'
        f"  <script>window.remotion_inputProps = {initial_props};</script>\n"
        "</head>\n"
        "<body>\n"
        '  <div id="root"></div>\n'
        f'  <script src="/app.js{ver_q}"></script>\n'
        "</body>\n"
        "</html>\n"
    )


class _WorkspaceHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, server_address: tuple[str, int], state: WorkspaceState) -> None:
        self.ws_state = state
        super().__init__(server_address, WorkspaceRequestHandler)


class WorkspaceRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        if os.environ.get("VSTUDIO_WORKSPACE_VERBOSE") == "1":
            super().log_message(format, *args)

    @property
    def state(self) -> WorkspaceState:
        return self.server.ws_state  # type: ignore[attr-defined]

    def _check_localhost_origin(self) -> bool:
        origin = (self.headers.get("Origin") or "").strip()
        if not origin:
            return True
        return (
            origin.startswith("http://127.0.0.1:")
            or origin.startswith("http://localhost:")
            or origin in {"http://127.0.0.1", "http://localhost"}
            or origin.startswith("file://")
        )

    def _send_bytes(
        self,
        body: bytes,
        content_type: str,
        status: int = HTTPStatus.OK,
        cache_control: str = "no-store",
        head_only: bool = False,
    ) -> None:
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache_control)
            self.send_header("Connection", "close")
            self.end_headers()
            if not head_only and body:
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send_json(self, obj: Any, status: int = HTTPStatus.OK, head_only: bool = False) -> None:
        self._send_bytes(json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8", status=status, head_only=head_only)

    def _read_json_body(self) -> tuple[dict[str, Any] | None, str | None]:
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            return None, "Invalid Content-Length"
        if length < 0 or length > _MAX_API_BODY_BYTES:
            return None, "Payload too large"
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            obj = json.loads(raw.decode("utf-8"))
            return (obj, None) if isinstance(obj, dict) else (None, "JSON body must be an object")
        except Exception as exc:
            return None, f"Invalid JSON: {exc}"

    def _serve_file_with_range(self, file_path: Path, cache_control: str = "no-store", head_only: bool = False) -> None:
        if not file_path.is_file():
            self._send_bytes(b"Not Found", "text/plain; charset=utf-8", status=HTTPStatus.NOT_FOUND, head_only=head_only)
            return
        total_size = file_path.stat().st_size
        mime = _guess_mime(file_path)
        range_hdr = (self.headers.get("Range") or "").strip()
        start, end, status = 0, total_size - 1, HTTPStatus.OK

        if range_hdr and total_size > 0:
            m = _RANGE_RE.match(range_hdr)
            if not m or (m.group(1) == "" and m.group(2) == ""):
                self._send_bytes(b"Invalid Range", "text/plain", status=HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                return
            if m.group(1) == "":
                start, end = max(0, total_size - int(m.group(2))), total_size - 1
            else:
                start = int(m.group(1))
                end = int(m.group(2)) if m.group(2) else total_size - 1
            if start >= total_size or start > end:
                self._send_bytes(b"", "text/plain", status=HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                return
            end = min(end, total_size - 1)
            status = HTTPStatus.PARTIAL_CONTENT

        content_len = max(0, end - start + 1) if total_size > 0 else 0
        try:
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(content_len))
            self.send_header("Cache-Control", cache_control)
            if status == HTTPStatus.PARTIAL_CONTENT:
                self.send_header("Content-Range", f"bytes {start}-{end}/{total_size}")
            self.send_header("Connection", "close")
            self.end_headers()
            if head_only or content_len == 0:
                return
            with file_path.open("rb") as rf:
                rf.seek(start)
                remaining = content_len
                while remaining > 0:
                    chunk = rf.read(min(65536, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _serve_sse_job(self, job_id: str) -> None:
        rec = self.state.jobs.get_job(job_id)
        if rec is None:
            self._send_json({"ok": False, "error": "Job not found"}, status=HTTPStatus.NOT_FOUND)
            return
        try:
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "close")
            self.end_headers()
            sent_idx = 0
            while True:
                with rec.cond:
                    new_logs = rec.logs[sent_idx:]
                    sent_idx = len(rec.logs)
                    snap = rec.to_dict(include_logs=False)
                    snap["newLogs"] = new_logs
                    done = rec.status in {"done", "error", "cancelled"}
                self.wfile.write(f"data: {json.dumps(snap, ensure_ascii=False)}\n\n".encode("utf-8"))
                self.wfile.flush()
                if done:
                    break
                with rec.cond:
                    if len(rec.logs) == sent_idx and rec.status == "running":
                        rec.cond.wait(timeout=1.0)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _resolve_active_public_file(self, rel_path: str) -> Path | None:
        ctx = self.state.active_fast_paths()
        if not ctx:
            return None
        public_root: Path = ctx["publicRoot"]
        clean = urllib.parse.unquote(rel_path).lstrip("/")
        if not clean or "\x00" in clean:
            return None
        cand = (public_root / clean).resolve()
        return cand if cand.is_relative_to(public_root) else None

    def _resolve_active_project_file(self, rel_path: str) -> Path | None:
        ctx = self.state.active_fast_paths()
        if not ctx:
            return None
        proj_dir: Path = ctx["projDir"].resolve()
        clean = urllib.parse.unquote(rel_path).lstrip("/")
        if not clean or "\x00" in clean:
            return None
        parts = Path(clean).parts
        if any(p in {"", ".", ".."} or p.startswith(".") for p in parts):
            return None
        cand = (proj_dir / clean).resolve()
        if not cand.is_relative_to(proj_dir) or not cand.is_file():
            return None
        if cand.suffix.lower() not in _PROJECT_STATIC_ALLOWED_EXTS:
            return None
        return cand

    def _notes_paths(self, ctx: dict[str, Any]) -> tuple[Path, Path]:
        slug, out_dir = str(ctx["slug"]), ctx["outDir"]
        return out_dir / ".vstudio_cache" / f"review_notes_{safe_slug_name(slug)}.json", out_dir / f"{slug}_review_notes.md"

    def _handle_read(self, head_only: bool) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        req_path, qs = parsed.path or "/", urllib.parse.parse_qs(parsed.query)

        if req_path in ("/", "/index.html"):
            ctx = self.state.active_fast_paths()
            title = f"{ctx['edition']['title']} · Video Studio" if ctx else "Video Studio"
            self._send_bytes(build_workspace_index_html(self.state.app_hash(), title).encode("utf-8"), "text/html; charset=utf-8", head_only=head_only)
            return

        if req_path == "/app.js":
            self._serve_file_with_range(self.state.dist_dir / "review_app.js", cache_control="no-cache", head_only=head_only)
            return

        if req_path == "/api/workspace/status":
            info, chosen = self.state.get_active_context()
            self._send_json(
                {
                    "ok": True,
                    "workspaceMode": True,
                    "activeProject": info,
                    "activeEdition": chosen,
                    "recentProjects": self.state.list_recent_projects(),
                    "jobs": self.state.jobs.list_jobs(),
                    "environment": self.state.environment_info(),
                },
                head_only=head_only,
            )
            return

        if req_path == "/api/workspace/live-studios":
            try:
                studios = list_active_studios()
            except Exception:
                studios = []
            self._send_json({"ok": True, "studios": studios}, head_only=head_only)
            return

        if req_path == "/api/workspace/hyperframes":
            self._send_json(build_hyperframes_status(recent_project_dirs=self.state.list_recent_project_dirs(), history_dirs=self.state.list_hyperframes_history()), head_only=head_only)
            return

        if req_path == "/api/workspace/thumb":
            dir_str = (qs.get("dir") or [""])[0]
            ed_id = (qs.get("edition") or [""])[0]
            if not dir_str:
                self._send_bytes(b"Missing dir", "text/plain", status=HTTPStatus.BAD_REQUEST, head_only=head_only)
                return
            cand_dir = Path(dir_str).expanduser().resolve()
            if not self.state.is_known_project_dir(cand_dir):
                self._send_bytes(b"Forbidden", "text/plain", status=HTTPStatus.FORBIDDEN, head_only=head_only)
                return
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
                    cache_root = (Path(out_dir_str) / ".vstudio_cache") if out_dir_str else (cand_dir / "video_output" / ".vstudio_cache")
                    served_thumb = get_or_build_cached_thumb(thumb_p, cache_root, max_width=640)
                    self._serve_file_with_range(served_thumb, cache_control="public, max-age=3600", head_only=head_only)
                    return
            except Exception:
                pass
            self._send_bytes(b"No thumbnail", "text/plain", status=HTTPStatus.NOT_FOUND, head_only=head_only)
            return

        if req_path == "/api/jobs":
            self._send_json({"ok": True, "jobs": self.state.jobs.list_jobs()}, head_only=head_only)
            return
        if req_path.startswith("/api/jobs/") and req_path.endswith("/events"):
            self._serve_sse_job(req_path[len("/api/jobs/") : -len("/events")].strip("/"))
            return
        if req_path.startswith("/api/jobs/"):
            rec = self.state.jobs.get_job(req_path[len("/api/jobs/") :].strip("/"))
            if not rec:
                self._send_json({"ok": False, "error": "Job not found"}, status=HTTPStatus.NOT_FOUND, head_only=head_only)
                return
            self._send_json({"ok": True, "job": rec.to_dict(include_logs=True)}, head_only=head_only)
            return

        ctx = self.state.active_fast_paths()
        if handle_bgm_http_get(
            self, req_path, qs,
            active_proj_dir=ctx["projDir"] if ctx else None,
            active_proj_file=ctx["projFile"] if ctx else None,
            is_allowed_project_dir_fn=self.state.is_known_project_dir,
            head_only=head_only,
        ):
            return

        if req_path == "/api/version":
            if not ctx:
                self._send_json({"slug": "", "editionId": "", "bundleVersion": "", "sourceHash": "", "externalChanged": False, "mode": "none", "engine": "workspace-desktop", "updatedAt": 0.0}, head_only=head_only)
                return
            identity = _read_json_safe(ctx["studioPropsPath"])
            bundle_p: Path = ctx["bundlePath"]
            src_hash = compute_file_sha256(ctx["projFile"])
            hist_st = EditHistoryStore(ctx["outDir"], ctx["slug"]).status(current_hash=src_hash)
            self._send_json(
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
            return

        if req_path == "/api/bundle":
            if not ctx:
                self._send_json({"ok": False, "noActiveProject": True, "chapters": []}, head_only=head_only)
                return
            bundle = _read_json_safe(ctx["bundlePath"])
            if not isinstance(bundle.get("chapters"), list) or not bundle.get("chapters"):
                # Self-heal if `.vstudio_cache/studio_public` was removed externally while project stayed open
                try:
                    rebuild_dry_preview_bundle(json.loads(ctx["projFile"].read_text(encoding="utf-8")), ctx["projDir"], ctx["outDir"])
                    ctx = self.state.active_paths() or ctx
                    bundle = _read_json_safe(ctx["bundlePath"])
                except Exception as exc:
                    self._send_json(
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
                    return
            sb_p = Path(ctx["edition"]["storyboardPath"]) if ctx["edition"].get("storyboardPath") else None
            _, md_p = self._notes_paths(ctx)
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
            self._send_json(bundle, head_only=head_only)
            return

        if req_path == "/api/storyboard.jpg":
            if not ctx or not ctx["edition"].get("storyboardPath"):
                self._send_bytes(b"Storyboard not rendered", "text/plain", status=HTTPStatus.NOT_FOUND, head_only=head_only)
                return
            self._serve_file_with_range(Path(ctx["edition"]["storyboardPath"]), cache_control="no-store", head_only=head_only)
            return

        if req_path == "/api/notes":
            if not ctx:
                self._send_json({"notes": {}, "approved": {}, "markdown": "", "fileName": "", "path": ""}, head_only=head_only)
                return
            cache_json, out_md = self._notes_paths(ctx)
            saved = _read_json_safe(cache_json)
            self._send_json(
                {
                    "notes": saved.get("notes") if isinstance(saved.get("notes"), dict) else {},
                    "approved": saved.get("approved") if isinstance(saved.get("approved"), dict) else {},
                    "markdown": str(saved.get("markdown") or ""),
                    "fileName": out_md.name,
                    "path": str(out_md),
                },
                head_only=head_only,
            )
            return

        if req_path == "/api/editor/source":
            if not ctx:
                self._send_json({"ok": False, "error": "No active project"}, status=HTTPStatus.NOT_FOUND, head_only=head_only)
                return
            proj_file, proj_dir, out_dir, slug = ctx["projFile"], ctx["projDir"], ctx["outDir"], ctx["slug"]
            try:
                proj_obj = json.loads(proj_file.read_text(encoding="utf-8"))
                src_hash = compute_file_sha256(proj_file)
            except Exception as exc:
                self._send_json({"ok": False, "error": f"Failed to read project JSON: {exc}"}, status=HTTPStatus.INTERNAL_SERVER_ERROR, head_only=head_only)
                return
            schema_error, lint_warnings = "", []
            try:
                lint_warnings = lint_project(copy.deepcopy(proj_obj), strict_sync=False, proj_dir=proj_dir)
            except Exception as exc:
                schema_error = str(exc)
            self._send_json(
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
            return

        if req_path.startswith("/api/workspace/project-files/"):
            if not ctx:
                self._send_bytes(b"No active project", "text/plain", status=HTTPStatus.NOT_FOUND, head_only=head_only)
                return
            rel = req_path[len("/api/workspace/project-files/") :]
            target = self._resolve_active_project_file(rel)
            if target is None:
                self._send_bytes(b"Not Found", "text/plain", status=HTTPStatus.NOT_FOUND, head_only=head_only)
                return
            self._serve_file_with_range(target, cache_control="no-store", head_only=head_only)
            return

        if req_path.startswith("/public/") or (ctx and req_path.startswith(f"/{ctx['previewKey']}/")):
            rel = req_path[len("/public/") :] if req_path.startswith("/public/") else req_path
            target = self._resolve_active_public_file(rel)
            if target is None:
                self._send_bytes(b"Forbidden", "text/plain", status=HTTPStatus.FORBIDDEN, head_only=head_only)
                return
            cache_hdr = "no-store" if target.name == "preview_bundle.json" else "public, max-age=31536000, immutable"
            self._serve_file_with_range(target, cache_control=cache_hdr, head_only=head_only)
            return

        self._send_bytes(b"Not Found", "text/plain", status=HTTPStatus.NOT_FOUND, head_only=head_only)

    def do_GET(self) -> None:  # noqa: N802
        self._handle_read(head_only=False)

    def do_HEAD(self) -> None:  # noqa: N802
        self._handle_read(head_only=True)

    def do_DELETE(self) -> None:  # noqa: N802
        if not self._check_localhost_origin():
            self._send_json({"ok": False, "error": "Origin not allowed"}, status=HTTPStatus.FORBIDDEN)
            return
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path.startswith("/api/jobs/"):
            job_id = parsed.path[len("/api/jobs/") :].strip("/")
            cancelled = self.state.jobs.cancel_job(job_id)
            self._send_json({"ok": cancelled, "jobId": job_id}, status=HTTPStatus.OK if cancelled else HTTPStatus.NOT_FOUND)
            return
        self._send_json({"ok": False, "error": "Not Found"}, status=HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:  # noqa: N802
        if not self._check_localhost_origin():
            self._send_json({"ok": False, "error": "Origin not allowed"}, status=HTTPStatus.FORBIDDEN)
            return
        req_path = urllib.parse.urlsplit(self.path).path
        payload, err = self._read_json_body()
        if err is not None or payload is None:
            self._send_json({"ok": False, "error": err or "Bad Request"}, status=HTTPStatus.BAD_REQUEST)
            return

        if req_path == "/api/workspace/open":
            target = str(payload.get("path") or "").strip()
            if not target:
                self._send_json({"ok": False, "error": "Missing 'path'"}, status=HTTPStatus.BAD_REQUEST)
                return
            try:
                self._send_json(self.state.open_project(target, edition_id=str(payload.get("editionId") or "").strip() or None, auto_dry_preview=bool(payload.get("autoDryPreview", True))))
            except FileNotFoundError as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.NOT_FOUND)
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if req_path == "/api/workspace/close":
            self.state.close_project()
            self._send_json({"ok": True})
            return

        if req_path == "/api/workspace/recent/remove":
            p_str = str(payload.get("projectDir") or "").strip()
            if not p_str:
                self._send_json({"ok": False, "error": "Missing 'projectDir'"}, status=HTTPStatus.BAD_REQUEST)
                return
            self.state.remove_recent(p_str)
            self._send_json({"ok": True})
            return

        if req_path == "/api/workspace/live-studios/stop":
            stop_all = bool(payload.get("all", False))
            target_port = payload.get("port")
            active = list_active_studios()
            stopped_ports: list[int] = []
            for st in active:
                p = int(st.get("port") or 0)
                if not p:
                    continue
                if stop_all or (target_port is not None and int(target_port) == p):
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
            self._send_json({"ok": True, "stoppedPorts": stopped_ports, "remaining": list_active_studios()})
            return

        if req_path.startswith("/api/workspace/hyperframes/"):
            status_code, body = handle_hyperframes_post(req_path, payload, self.state)
            self._send_json(body, status=status_code)
            return

        if req_path == "/api/workspace/cache/clean":
            p_str = str(payload.get("projectDir") or "").strip()
            if not p_str:
                self._send_json({"ok": False, "error": "Missing 'projectDir'"}, status=HTTPStatus.BAD_REQUEST)
                return
            cand = Path(p_str).expanduser().resolve()
            if not self.state.is_known_project_dir(cand):
                self._send_json({"ok": False, "error": "Project directory is not in workspace list"}, status=HTTPStatus.FORBIDDEN)
                return
            clean_mode = str(payload.get("mode") or "all").strip().lower()
            res = clean_project_cache(cand, mode=clean_mode)
            closed_active = False
            if res.get("mode") == "all" and self.state.active_project_dir and self.state.active_project_dir.resolve() == cand:
                self.state.close_project()
                closed_active = True
            res["closedActiveProject"] = closed_active
            self._send_json(res)
            return

        if req_path == "/api/workspace/mlx/unload":
            unloaded = unload_mlx_audio_daemon_models()
            self._send_json({"ok": True, "unloaded": unloaded, "environment": self.state.environment_info()})
            return

        if req_path == "/api/workspace/tts/unload":
            res = unload_tts_server_models(stop_if_no_unload=True)
            self._send_json({**res, "environment": self.state.environment_info()})
            return

        ctx = self.state.active_fast_paths()
        if handle_bgm_http_post(
            self, req_path, payload,
            active_proj_dir=ctx["projDir"] if ctx else None,
            active_proj_file=ctx["projFile"] if ctx else None,
            active_out_dir=ctx["outDir"] if ctx else None,
        ):
            return
        if not ctx:
            self._send_json({"ok": False, "error": "No active project open"}, status=HTTPStatus.BAD_REQUEST)
            return

        if req_path in ("/api/project/avatar", "/api/project/waveform"):
            try:
                if req_path == "/api/project/avatar":
                    res = set_project_avatar_visibility(ctx["projFile"], ctx["outDir"], bool(payload.get("enabled", True)))
                else:
                    res = set_project_waveform_visibility(ctx["projFile"], ctx["outDir"], bool(payload.get("enabled", True)), payload.get("style"))
                self._send_json(res)
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if req_path == "/api/workspace/switch-edition":
            ed_id = str(payload.get("editionId") or "").strip()
            if not ed_id:
                self._send_json({"ok": False, "error": "Missing 'editionId'"}, status=HTTPStatus.BAD_REQUEST)
                return
            try:
                self._send_json(self.state.open_project(ctx["projDir"], edition_id=ed_id, auto_dry_preview=True))
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if req_path == "/api/notes":
            if int(self.headers.get("Content-Length") or "0") > _MAX_NOTES_BODY_BYTES:
                self._send_json({"ok": False, "error": "Payload too large"}, status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
                return
            notes = payload.get("notes") if isinstance(payload.get("notes"), dict) else {}
            approved = payload.get("approved") if isinstance(payload.get("approved"), dict) else {}
            markdown = str(payload.get("markdown") or "").strip()
            cache_json, out_md = self._notes_paths(ctx)
            _atomic_write_text(cache_json, json.dumps({"notes": notes, "approved": approved, "markdown": markdown}, ensure_ascii=False, indent=2))
            if markdown:
                _atomic_write_text(out_md, f"# 审片修改意见单 · {ctx['edition'].get('title') or ctx['slug']}\n\n{markdown}\n")
            else:
                out_md.unlink(missing_ok=True)
            self._send_json({"ok": True, "count": len(notes), "approvedCount": sum(1 for v in approved.values() if v), "fileName": out_md.name, "path": str(out_md)})
            return

        if req_path == "/api/editor/patch":
            ops = payload.get("ops")
            if not isinstance(ops, list) or not ops:
                self._send_json({"ok": False, "error": "'ops' must be a non-empty list"}, status=HTTPStatus.BAD_REQUEST)
                return
            try:
                res = apply_project_patch(ctx["projFile"], ctx["outDir"], ops, label=str(payload.get("label") or ""), base_hash=str(payload.get("baseHash") or "") or None, force=bool(payload.get("force", False)))
                self._send_json(res, status=HTTPStatus.CONFLICT if res.get("conflict") else HTTPStatus.OK)
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if req_path in ("/api/editor/undo", "/api/editor/redo"):
            try:
                res = apply_undo_or_redo(ctx["projFile"], ctx["outDir"], direction="undo" if req_path.endswith("/undo") else "redo")
                self._send_json(res, status=HTTPStatus.OK if res.get("ok") else HTTPStatus.BAD_REQUEST)
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if req_path == "/api/editor/reload-external":
            cur_hash = compute_file_sha256(ctx["projFile"])
            EditHistoryStore(ctx["outDir"], ctx["slug"]).set_known_hash(cur_hash)
            if str(_read_json_safe(ctx["studioPropsPath"]).get("mode") or "") == "dry-preview":
                try:
                    rebuild_dry_preview_bundle(json.loads(ctx["projFile"].read_text(encoding="utf-8")), ctx["projDir"], ctx["outDir"])
                except Exception:
                    pass
            self._send_json({"ok": True, "sourceHash": cur_hash})
            return

        if req_path == "/api/editor/import-asset":
            self._handle_import_asset(ctx, payload)
            return

        if req_path == "/api/jobs":
            self._handle_start_job(ctx, payload)
            return

        self._send_json({"ok": False, "error": "Not Found"}, status=HTTPStatus.NOT_FOUND)

    def _handle_import_asset(self, ctx: dict[str, Any], payload: dict[str, Any]) -> None:
        src_path_str = str(payload.get("sourcePath") or "").strip()
        b64_data = str(payload.get("base64Data") or "").strip()
        file_name = str(payload.get("fileName") or "").strip()
        scene_id = str(payload.get("sceneId") or "").strip()
        field_name = str(payload.get("field") or "").strip()
        try:
            if src_path_str:
                imp = import_project_asset(ctx["projDir"], ctx["edition"]["lang"], Path(src_path_str), out_dir=ctx["outDir"], slug=ctx["slug"])
            elif b64_data and file_name:
                tmp_asset = ctx["outDir"] / ".vstudio_cache" / f"drop_{uuid.uuid4().hex[:8]}{Path(file_name).suffix.lower()}"
                tmp_asset.parent.mkdir(parents=True, exist_ok=True)
                tmp_asset.write_bytes(base64.b64decode(b64_data))
                try:
                    imp = import_project_asset(ctx["projDir"], ctx["edition"]["lang"], tmp_asset, out_dir=ctx["outDir"], slug=ctx["slug"])
                finally:
                    tmp_asset.unlink(missing_ok=True)
            else:
                self._send_json({"ok": False, "error": "Provide 'sourcePath' or ('fileName' + 'base64Data')"}, status=HTTPStatus.BAD_REQUEST)
                return
            patch_res = None
            if scene_id and field_name:
                patch_res = apply_project_patch(ctx["projFile"], ctx["outDir"], [{"op": "update_scene_data", "sceneId": scene_id, "patch": {field_name: imp["relativePath"]}}], label=f"替换 {scene_id} 素材 ({imp['fileName']})", force=True)
            self._send_json({"ok": True, "asset": imp, "patch": patch_res})
        except Exception as exc:
            self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)

    def _handle_start_job(self, ctx: dict[str, Any], payload: dict[str, Any]) -> None:
        kind = str(payload.get("kind") or "").strip()
        proj_file, out_dir, proj_dir, slug = ctx["projFile"], ctx["outDir"], ctx["projDir"], ctx["slug"]
        edition_id = ctx["edition"]["editionId"]

        if kind == "export-srt":
            from .chapter_builders import export_review_srt, export_srt

            chapters = _read_json_safe(ctx["bundlePath"]).get("chapters") or []
            if not chapters:
                self._send_json({"ok": False, "error": "No staged timeline available to export SRT"}, status=HTTPStatus.BAD_REQUEST)
                return
            out_dir.mkdir(parents=True, exist_ok=True)
            srt_p = out_dir / f"{slug}.srt"
            export_srt(chapters, srt_p)
            rev_p = export_review_srt(chapters, out_dir / f"{slug}.zh.srt")
            self._send_json({"ok": True, "instant": True, "srtPath": str(srt_p), "zhSrtPath": str(rev_p) if rev_p else ""})
            return

        try:
            label, cmd, expected_out = build_job_command(kind, proj_file, out_dir, slug, payload)
        except ValueError as exc:
            self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        running_same = self.state.jobs.find_running_job_for(str(proj_dir), edition_id)
        if running_same is not None:
            self._send_json(
                {"ok": False, "error": f"当前版本已有后台任务「{running_same.label}」正在运行，请等待完成或先点击停止。"},
                status=HTTPStatus.CONFLICT,
            )
            return

        rec = self.state.jobs.start_subprocess_job(kind, label, str(proj_dir), edition_id, slug, str(out_dir), cmd, cwd=proj_dir, expected_output=expected_out)
        self._send_json({"ok": True, "job": rec.to_dict(include_logs=False)})


def create_workspace_server(host: str = "127.0.0.1", port: int = 0, dist_dir: Path | None = None, state_path: Path | None = None) -> _WorkspaceHTTPServer:
    resolved_dist = (dist_dir or (RUNTIME_DIR / ".vstudio_review_dist")).resolve()
    return _WorkspaceHTTPServer((host, int(port)), WorkspaceState(dist_dir=resolved_dist, state_path=state_path))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Video Studio Desktop Multi-Project Workspace & Micro-Edit Daemon")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--dist-dir", type=Path, default=None)
    parser.add_argument("--open", type=str, default=None)
    parser.add_argument("--edition", type=str, default=None)
    parser.add_argument("--no-build", action="store_true")
    parser.add_argument("--parent-pid", type=int, default=0)
    args = parser.parse_args(argv)

    dist_dir = args.dist_dir.resolve() if args.dist_dir else ((RUNTIME_DIR / ".vstudio_review_dist").resolve() if args.no_build else ensure_review_app_built(RUNTIME_DIR))
    server = create_workspace_server(host=args.host, port=args.port, dist_dir=dist_dir)
    actual_port = int(server.server_address[1])

    if args.open:
        try:
            server.ws_state.open_project(args.open, edition_id=args.edition, auto_dry_preview=True)
        except Exception as exc:
            print(f"[vstudio-workspace] Warning: failed to open initial project '{args.open}': {exc}", file=sys.stderr, flush=True)

    if int(args.parent_pid or 0) > 1:
        parent_pid = int(args.parent_pid)

        def _watch_parent() -> None:
            while True:
                time.sleep(2.0)
                parent_gone = os.getppid() == 1
                if not parent_gone:
                    try:
                        os.kill(parent_pid, 0)
                    except ProcessLookupError:
                        parent_gone = True
                    except PermissionError:
                        parent_gone = False
                if parent_gone:
                    server.ws_state.jobs.shutdown_all()
                    server.shutdown()
                    return

        threading.Thread(target=_watch_parent, name="vstudio-parent-watch", daemon=True).start()

    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    signal.signal(signal.SIGINT, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    print(f"VSTUDIO_WORKSPACE_READY {json.dumps({'host': args.host, 'port': actual_port, 'url': f'http://{args.host}:{actual_port}'}, ensure_ascii=False)}", flush=True)
    try:
        server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        pass
    finally:
        server.ws_state.jobs.shutdown_all()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
