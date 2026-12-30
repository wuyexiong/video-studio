"""Background Export/Preview Jobs & SSE streaming HTTP routes (`/api/jobs*`)."""

from __future__ import annotations

import json
from http import HTTPStatus
from typing import Any

from ..review_server import _read_json_safe
from ..workspace_jobs import build_job_command


def serve_sse_job(handler: Any, job_id: str, head_only: bool = False) -> None:
    rec = handler.state.jobs.get_job(job_id)
    if rec is None:
        handler._send_json({"ok": False, "error": "Job not found"}, status=HTTPStatus.NOT_FOUND, head_only=head_only)
        return
    try:
        handler.send_response(HTTPStatus.OK)
        handler.send_header("Content-Type", "text/event-stream; charset=utf-8")
        handler.send_header("Cache-Control", "no-cache")
        handler.send_header("X-Content-Type-Options", "nosniff")
        handler.send_header("Cross-Origin-Resource-Policy", "same-origin")
        handler.send_header("Connection", "close")
        handler.end_headers()
        if head_only:
            return
        sent_seq = 0
        while True:
            with rec.cond:
                cur_seq = rec.log_seq
                unread = max(0, cur_seq - sent_seq)
                new_logs = list(rec.logs[-min(unread, len(rec.logs)) :]) if (unread > 0 and rec.logs) else []
                sent_seq = cur_seq
                snap = rec.to_dict(include_logs=False)
                snap["newLogs"] = new_logs
                done = rec.status in {"done", "error", "cancelled"}
            handler.wfile.write(f"data: {json.dumps(snap, ensure_ascii=False)}\n\n".encode("utf-8"))
            handler.wfile.flush()
            if done:
                break
            with rec.cond:
                if rec.log_seq == sent_seq and rec.status == "running":
                    rec.cond.wait(timeout=1.0)
    except (BrokenPipeError, ConnectionResetError):
        pass


def handle_jobs_get(handler: Any, req_path: str, head_only: bool = False) -> bool:
    if req_path == "/api/jobs":
        handler._send_json({"ok": True, "jobs": handler.state.jobs.list_jobs()}, head_only=head_only)
        return True
    if req_path.startswith("/api/jobs/") and req_path.endswith("/events"):
        serve_sse_job(handler, req_path[len("/api/jobs/") : -len("/events")].strip("/"), head_only=head_only)
        return True
    if req_path.startswith("/api/jobs/"):
        rec = handler.state.jobs.get_job(req_path[len("/api/jobs/") :].strip("/"))
        if not rec:
            handler._send_json({"ok": False, "error": "Job not found"}, status=HTTPStatus.NOT_FOUND, head_only=head_only)
            return True
        handler._send_json({"ok": True, "job": rec.to_dict(include_logs=True)}, head_only=head_only)
        return True
    return False


def handle_jobs_delete(handler: Any, req_path: str) -> bool:
    if req_path.startswith("/api/jobs/"):
        job_id = req_path[len("/api/jobs/") :].strip("/")
        cancelled = handler.state.jobs.cancel_job(job_id)
        handler._send_json({"ok": cancelled, "jobId": job_id}, status=HTTPStatus.OK if cancelled else HTTPStatus.NOT_FOUND)
        return True
    return False


def handle_jobs_post(handler: Any, req_path: str, ctx: dict[str, Any], payload: dict[str, Any]) -> bool:
    if req_path != "/api/jobs":
        return False

    kind = str(payload.get("kind") or "").strip()
    proj_file, out_dir, proj_dir = ctx["projFile"], ctx["outDir"], ctx["projDir"]
    from ..project_discovery import safe_slug_name

    slug = safe_slug_name(str(ctx["slug"]))
    edition_id = ctx["edition"]["editionId"]

    if kind == "export-srt":
        # Lazy import preserves zero eager numpy/scipy startup in workspace_server
        from ..chapter_builders import export_review_srt, export_srt

        chapters = _read_json_safe(ctx["bundlePath"]).get("chapters") or []
        if not chapters:
            handler._send_json({"ok": False, "error": "No staged timeline available to export SRT"}, status=HTTPStatus.BAD_REQUEST)
            return True
        out_dir.mkdir(parents=True, exist_ok=True)
        srt_p = out_dir / f"{slug}.srt"
        export_srt(chapters, srt_p)
        rev_p = export_review_srt(chapters, out_dir / f"{slug}.zh.srt")
        handler._send_json({"ok": True, "instant": True, "srtPath": str(srt_p), "zhSrtPath": str(rev_p) if rev_p else ""})
        return True

    try:
        label, cmd, expected_out = build_job_command(kind, proj_file, out_dir, slug, payload)
    except ValueError as exc:
        handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
        return True

    try:
        rec = handler.state.jobs.start_subprocess_job(
            kind,
            label,
            str(proj_dir),
            edition_id,
            slug,
            str(out_dir),
            cmd,
            cwd=proj_dir,
            expected_output=expected_out,
            prevent_duplicate_edition=True,
        )
    except RuntimeError as exc:
        handler._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.CONFLICT)
        return True
    handler._send_json({"ok": True, "job": rec.to_dict(include_logs=False)})
    return True
