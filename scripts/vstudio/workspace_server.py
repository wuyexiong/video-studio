"""Unified multi-project Workspace & Micro-Editing HTTP/SSE server for Video Studio.app (macOS Desktop).

Route handlers are modularized in `vstudio.api.{workspace_routes,editor_and_review_routes,jobs_routes}`
and `vstudio.bgm_library` to mirror `runtime/src/review/api/*` 1:1.
"""

from __future__ import annotations

import argparse
import hmac
import html as html_lib
import json
import os
import signal
import sys
import threading
import time
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from .api.editor_and_review_routes import handle_editor_and_review_get, handle_editor_and_review_post
from .api.jobs_routes import handle_jobs_delete, handle_jobs_get, handle_jobs_post
from .api.workspace_routes import handle_workspace_get, handle_workspace_post
from .bgm_library import handle_bgm_http_get, handle_bgm_http_post
from .config import RUNTIME_DIR, SKILL_ROOT  # noqa: F401
from .fs_sync import (
    check_http_host_and_fetch_site,
    check_http_mutation_headers,
    safe_double_encoded_script_json,
    verify_request_auth_token,
)
from .review_server import _RANGE_RE, _guess_mime
from .studio_daemon import ensure_review_app_built
from .workspace_jobs import JobManager, JobRecord, WorkspaceState, build_job_command  # noqa: F401


_MAX_API_BODY_BYTES = 20 * 1024 * 1024
_PROJECT_STATIC_ALLOWED_EXTS = {
    ".html", ".htm", ".css", ".js", ".png", ".jpg", ".jpeg", ".webp",
    ".svg", ".gif", ".ico", ".woff2", ".woff", ".mp4", ".webm", ".md", ".txt",
}
_SANDBOXED_PROJECT_DOC_EXTS = {".html", ".htm", ".svg"}


def build_workspace_index_html(app_hash: str = "", active_title: str = "Video Studio") -> str:
    """Build Workspace Workbench host HTML (runs identically inside Electron or local Chrome)."""
    title = html_lib.escape(active_title or "Video Studio")
    ver_q = f"?v={urllib.parse.quote(app_hash)}" if app_hash else ""
    initial_props = safe_double_encoded_script_json({"engine": "workspace-desktop", "workspaceMode": True})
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

    def __init__(self, server_address: tuple[str, int], state: WorkspaceState, auth_token: str = "") -> None:
        self.ws_state = state
        self.auth_token = str(auth_token or "")
        super().__init__(server_address, WorkspaceRequestHandler)


class WorkspaceRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        if os.environ.get("VSTUDIO_WORKSPACE_VERBOSE") == "1":
            super().log_message(format, *args)

    @property
    def state(self) -> WorkspaceState:
        return self.server.ws_state  # type: ignore[attr-defined]

    def _bound_host_port(self) -> tuple[str, int]:
        addr = self.server.server_address
        return str(addr[0]), int(addr[1])

    def _cookie_name(self) -> str:
        _, port = self._bound_host_port()
        return f"vstudio_sess_{port}"

    def _expected_token(self) -> str:
        return str(getattr(self.server, "auth_token", "") or "")

    def _check_read_guards(self, head_only: bool = False) -> bool:
        b_host, b_port = self._bound_host_port()
        if not check_http_host_and_fetch_site(self.headers, b_host, b_port):
            self._send_json({"ok": False, "error": "Host or Sec-Fetch-Site not allowed"}, status=HTTPStatus.FORBIDDEN, head_only=head_only)
            return False
        if not verify_request_auth_token(self.headers, self._expected_token(), self._cookie_name()):
            self._send_json({"ok": False, "error": "Unauthorized"}, status=HTTPStatus.UNAUTHORIZED, head_only=head_only)
            return False
        return True

    def _check_write_guards(self, *, require_json_ct: bool) -> bool:
        b_host, b_port = self._bound_host_port()
        ok, reason = check_http_mutation_headers(self.headers, b_host, b_port, require_json_content_type=require_json_ct)
        if not ok:
            self._send_json({"ok": False, "error": reason}, status=HTTPStatus.FORBIDDEN)
            return False
        if not verify_request_auth_token(self.headers, self._expected_token(), self._cookie_name()):
            self._send_json({"ok": False, "error": "Unauthorized"}, status=HTTPStatus.UNAUTHORIZED)
            return False
        return True

    def _send_bytes(
        self,
        body: bytes,
        content_type: str,
        status: int = HTTPStatus.OK,
        cache_control: str = "no-store",
        head_only: bool = False,
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache_control)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            if extra_headers:
                for hk, hv in extra_headers.items():
                    self.send_header(hk, hv)
            self.send_header("Connection", "close")
            self.end_headers()
            if not head_only and body:
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send_json(self, obj: Any, status: int = HTTPStatus.OK, head_only: bool = False) -> None:
        self._send_bytes(
            json.dumps(obj, ensure_ascii=False).encode("utf-8"),
            "application/json; charset=utf-8",
            status=status,
            head_only=head_only,
        )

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

    def _serve_file_with_range(
        self,
        file_path: Path,
        cache_control: str = "no-store",
        head_only: bool = False,
        extra_headers: dict[str, str] | None = None,
    ) -> None:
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
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            if extra_headers:
                for hk, hv in extra_headers.items():
                    self.send_header(hk, hv)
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

    def _handle_read(self, head_only: bool) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        req_path, qs = parsed.path or "/", urllib.parse.parse_qs(parsed.query)

        if req_path == "/__vstudio_auth":
            b_host, b_port = self._bound_host_port()
            if not check_http_host_and_fetch_site(self.headers, b_host, b_port):
                self._send_json({"ok": False, "error": "Host not allowed"}, status=HTTPStatus.FORBIDDEN, head_only=head_only)
                return
            expected = self._expected_token()
            provided = (qs.get("token") or [""])[0].strip()
            if not expected or (provided and hmac.compare_digest(provided, expected)):
                extra = {"Location": "/"}
                if expected:
                    extra["Set-Cookie"] = f"{self._cookie_name()}={expected}; HttpOnly; SameSite=Strict; Path=/"
                self._send_bytes(b"", "text/plain; charset=utf-8", status=HTTPStatus.FOUND, head_only=head_only, extra_headers=extra)
            else:
                self._send_json({"ok": False, "error": "Invalid bootstrap token"}, status=HTTPStatus.UNAUTHORIZED, head_only=head_only)
            return

        if not self._check_read_guards(head_only=head_only):
            return

        if req_path in ("/", "/index.html"):
            ctx = self.state.active_fast_paths()
            title = f"{ctx['edition']['title']} · Video Studio" if ctx else "Video Studio"
            self._send_bytes(
                build_workspace_index_html(self.state.app_hash(), title).encode("utf-8"),
                "text/html; charset=utf-8",
                head_only=head_only,
                extra_headers={"Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'"},
            )
            return

        if req_path == "/app.js":
            self._serve_file_with_range(self.state.dist_dir / "review_app.js", cache_control="no-cache", head_only=head_only)
            return

        if handle_workspace_get(self, req_path, qs, head_only=head_only):
            return

        if handle_jobs_get(self, req_path, head_only=head_only):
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

        if handle_editor_and_review_get(self, req_path, ctx, head_only=head_only):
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
            pf_headers = (
                {"Content-Security-Policy": "sandbox allow-scripts"}
                if target.suffix.lower() in _SANDBOXED_PROJECT_DOC_EXTS
                else None
            )
            self._serve_file_with_range(target, cache_control="no-store", head_only=head_only, extra_headers=pf_headers)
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
        if not self._check_write_guards(require_json_ct=False):
            return
        req_path = urllib.parse.urlsplit(self.path).path
        if handle_jobs_delete(self, req_path):
            return
        self._send_json({"ok": False, "error": "Not Found"}, status=HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:  # noqa: N802
        if not self._check_write_guards(require_json_ct=True):
            return
        req_path = urllib.parse.urlsplit(self.path).path
        payload, err = self._read_json_body()
        if err is not None or payload is None:
            self._send_json({"ok": False, "error": err or "Bad Request"}, status=HTTPStatus.BAD_REQUEST)
            return

        if handle_workspace_post(self, req_path, payload):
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

        if handle_editor_and_review_post(self, req_path, ctx, payload):
            return

        if handle_jobs_post(self, req_path, ctx, payload):
            return

        self._send_json({"ok": False, "error": "Not Found"}, status=HTTPStatus.NOT_FOUND)


def create_workspace_server(
    host: str = "127.0.0.1",
    port: int = 0,
    dist_dir: Path | None = None,
    state_path: Path | None = None,
    auth_token: str = "",
) -> _WorkspaceHTTPServer:
    resolved_dist = (dist_dir or (RUNTIME_DIR / ".vstudio_review_dist")).resolve()
    return _WorkspaceHTTPServer(
        (host, int(port)),
        WorkspaceState(dist_dir=resolved_dist, state_path=state_path),
        auth_token=auth_token,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Video Studio Desktop Multi-Project Workspace & Micro-Edit Daemon")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--dist-dir", type=Path, default=None)
    parser.add_argument("--open", type=str, default=None)
    parser.add_argument("--edition", type=str, default=None)
    parser.add_argument("--no-build", action="store_true")
    parser.add_argument("--parent-pid", type=int, default=0)
    parser.add_argument("--auth-token", type=str, default=None)
    args = parser.parse_args(argv)

    auth_token = args.auth_token if args.auth_token is not None else os.environ.get("VSTUDIO_AUTH_TOKEN", "")
    dist_dir = (
        args.dist_dir.resolve()
        if args.dist_dir
        else ((RUNTIME_DIR / ".vstudio_review_dist").resolve() if args.no_build else ensure_review_app_built(RUNTIME_DIR))
    )
    server = create_workspace_server(host=args.host, port=args.port, dist_dir=dist_dir, auth_token=auth_token)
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
    print(
        f"VSTUDIO_WORKSPACE_READY {json.dumps({'host': args.host, 'port': actual_port, 'url': f'http://{args.host}:{actual_port}'}, ensure_ascii=False)}",
        flush=True,
    )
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
