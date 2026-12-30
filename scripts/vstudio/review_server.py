"""Lightweight zero-dependency HTTP server for the @remotion/player Two-Way Synced Review Studio.

Serves:
  - GET  /                    : HTML host page embedding `window.remotion_inputProps` (100% compatible with
                                `parse_remotion_studio_html`, `--list-studios`, and multi-agent port isolation)
  - GET  /app.js              : Prebuilt esbuild bundle of `runtime/src/review/reviewEntry.tsx`
  - GET  /api/version         : Live `bundleVersion` & `mode` poll endpoint for <200ms hot-reload
  - GET  /api/bundle          : Live `preview_bundle.json` payload + storyboard availability flags
  - GET  /api/storyboard.jpg  : Rendered all-scene storyboard contact sheet (`<out_dir>/<slug>_storyboard_sheet.jpg`)
  - GET  /api/notes           : Saved structured review notes from `<out_dir>/.vstudio_cache/review_notes_<slug>.json`
  - POST /api/notes           : Atomically persists review notes JSON + human/Agent `<out_dir>/<slug>_review_notes.md`
  - GET  /public/<rel>        : Path-contained static media under `public_root` with HTTP 206 byte-range seeking
"""

from __future__ import annotations

import argparse
import html as html_lib
import json
import mimetypes
import os
import re
import signal
import sys
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from .bgm_library import handle_bgm_http_get, handle_bgm_http_post
from .fs_sync import (
    atomic_write_text as _atomic_write_text,
    check_http_host_and_fetch_site,
    check_http_mutation_headers,
    safe_double_encoded_script_json,
)


_RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")
_MAX_NOTES_BODY_BYTES = 2 * 1024 * 1024


def _safe_review_slug(raw_slug: Any) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(raw_slug or "project"))
    cleaned = re.sub(r"\.{2,}", "_", cleaned).strip("._-")
    return cleaned or "project"


def _read_json_safe(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        obj = json.loads(path.read_text(encoding="utf-8"))
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {}


def build_review_index_html(meta: dict[str, Any], app_hash: str = "") -> str:
    """Build Review Studio index.html containing `window.remotion_inputProps` for studio_daemon discovery."""
    enriched = {
        **meta,
        "engine": "review-player",
    }
    # Double-encoded JSON string matches Remotion Studio's exact `window.remotion_inputProps` format
    encoded_props = safe_double_encoded_script_json(enriched)
    title = html_lib.escape(str(enriched.get("projectTitle") or enriched.get("slug") or "Video Studio Review"))
    ver_q = f"?v={urllib.parse.quote(app_hash)}" if app_hash else ""
    return (
        "<!doctype html>\n"
        '<html lang="zh-CN">\n'
        "<head>\n"
        '  <meta charset="utf-8" />\n'
        '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n'
        '  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 32 32\'%3E%3Crect width=\'32\' height=\'32\' rx=\'7\' fill=\'%23262626\'/%3E%3Crect x=\'7\' y=\'7\' width=\'5\' height=\'18\' rx=\'2\' fill=\'%23FE8A00\'/%3E%3Cpolygon points=\'16,9 26,16 16,23\' fill=\'%23F5F5F5\'/%3E%3C/svg%3E" />\n'
        f"  <title>{title} · Review Studio</title>\n"
        "  <script>window.remotion_projectName = \"vstudio-review\"; window.remotion_staticBase = \"/public\";</script>\n"
        f"  <script>window.remotion_inputProps = {encoded_props};</script>\n"
        "</head>\n"
        "<body>\n"
        '  <div id="root"></div>\n'
        f'  <script src="/app.js{ver_q}"></script>\n'
        "</body>\n"
        "</html>\n"
    )


def _guess_mime(path: Path) -> str:
    ext = path.suffix.lower()
    overrides = {
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".wav": "audio/wav",
        ".mp3": "audio/mpeg",
        ".m4a": "audio/mp4",
        ".ogg": "audio/ogg",
        ".flac": "audio/flac",
        ".mp4": "video/mp4",
        ".webm": "video/webm",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
    }
    if ext in overrides:
        return overrides[ext]
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


class ReviewServerState:
    def __init__(
        self,
        props_path: Path,
        public_root: Path,
        out_dir: Path,
        dist_dir: Path,
    ) -> None:
        self.props_path = props_path.resolve()
        self.public_root = public_root.resolve()
        self.out_dir = out_dir.resolve()
        self.dist_dir = dist_dir.resolve()

    def load_identity(self) -> dict[str, Any]:
        return _read_json_safe(self.props_path)

    def app_hash(self) -> str:
        hf = self.dist_dir / "build.hash"
        if hf.is_file():
            try:
                return hf.read_text(encoding="utf-8").strip()
            except OSError:
                return ""
        return ""

    def resolve_bundle_path(self, identity: dict[str, Any]) -> Path:
        preview_key = str(identity.get("previewKey") or "").strip("/")
        if preview_key and ".." not in Path(preview_key).parts:
            cand = (self.public_root / preview_key / "preview_bundle.json").resolve()
            if cand.is_relative_to(self.public_root) and cand.is_file():
                return cand
        raw_slug = identity.get("slug") or ""
        if raw_slug:
            safe_slug = _safe_review_slug(raw_slug)
            cand2 = (self.public_root / f"preview_{safe_slug}" / "preview_bundle.json").resolve()
            if cand2.is_relative_to(self.public_root) and cand2.is_file():
                return cand2
        return self.props_path

    def storyboard_path(self, identity: dict[str, Any]) -> Path | None:
        raw_slug = identity.get("slug") or ""
        if not raw_slug:
            return None
        safe_slug = _safe_review_slug(raw_slug)
        p = (self.out_dir / f"{safe_slug}_storyboard_sheet.jpg").resolve()
        return p if p.is_relative_to(self.out_dir) and p.is_file() else None

    def notes_paths(self, identity: dict[str, Any]) -> tuple[Path, Path]:
        safe_slug = _safe_review_slug(identity.get("slug") or "project")
        cache_json = self.out_dir / ".vstudio_cache" / f"review_notes_{safe_slug}.json"
        out_md = self.out_dir / f"{safe_slug}_review_notes.md"
        return cache_json, out_md

    def resolve_project_context(self, identity: dict[str, Any]) -> tuple[Path | None, Path | None]:
        raw_dir = str(identity.get("projectDir") or "").strip()
        proj_dir = Path(raw_dir).resolve() if raw_dir and Path(raw_dir).is_dir() else None
        if proj_dir is None and self.out_dir.parent.is_dir():
            cand_parent = self.out_dir.parent.resolve()
            if (cand_parent / "video_project.json").is_file() or (cand_parent / "video_project_en.json").is_file():
                proj_dir = cand_parent
        if proj_dir is None:
            return None, None
        if self.out_dir.name == "video_output_en" and (proj_dir / "video_project_en.json").is_file():
            return proj_dir, (proj_dir / "video_project_en.json").resolve()
        if (proj_dir / "video_project.json").is_file():
            return proj_dir, (proj_dir / "video_project.json").resolve()
        if (proj_dir / "video_project_en.json").is_file():
            return proj_dir, (proj_dir / "video_project_en.json").resolve()
        return proj_dir, None


class _ReviewHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, server_address: tuple[str, int], state: ReviewServerState) -> None:
        self.review_state = state
        super().__init__(server_address, ReviewRequestHandler)


class ReviewRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Keep daemon logs clean unless explicitly requested via VSTUDIO_REVIEW_VERBOSE=1
        if os.environ.get("VSTUDIO_REVIEW_VERBOSE") == "1":
            super().log_message(format, *args)

    @property
    def state(self) -> ReviewServerState:
        return self.server.review_state  # type: ignore[attr-defined]

    def _bound_host_port(self) -> tuple[str, int]:
        addr = self.server.server_address
        return str(addr[0]), int(addr[1])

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
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self._send_bytes(raw, "application/json; charset=utf-8", status=status, head_only=head_only)

    def _serve_file_with_range(
        self,
        file_path: Path,
        cache_control: str = "no-store",
        head_only: bool = False,
    ) -> None:
        if not file_path.is_file():
            self._send_bytes(b"Not Found", "text/plain; charset=utf-8", status=HTTPStatus.NOT_FOUND, head_only=head_only)
            return

        total_size = file_path.stat().st_size
        mime = _guess_mime(file_path)
        range_hdr = (self.headers.get("Range") or "").strip()

        start = 0
        end = total_size - 1
        status = HTTPStatus.OK

        if range_hdr and total_size > 0:
            m = _RANGE_RE.match(range_hdr)
            if not m:
                self._send_bytes(b"Invalid Range", "text/plain", status=HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                return
            raw_s, raw_e = m.group(1), m.group(2)
            if raw_s == "" and raw_e == "":
                self._send_bytes(b"Invalid Range", "text/plain", status=HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                return
            if raw_s == "":
                suffix_len = int(raw_e)
                start = max(0, total_size - suffix_len)
                end = total_size - 1
            else:
                start = int(raw_s)
                end = int(raw_e) if raw_e else total_size - 1
            if start >= total_size or start > end:
                try:
                    self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    self.send_header("Content-Range", f"bytes */{total_size}")
                    self.send_header("Content-Length", "0")
                    self.send_header("Connection", "close")
                    self.end_headers()
                except (BrokenPipeError, ConnectionResetError):
                    pass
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

    def _resolve_public_asset(self, rel_path: str) -> Path | None:
        clean = urllib.parse.unquote(rel_path).lstrip("/")
        if not clean or "\x00" in clean:
            return None
        cand = (self.state.public_root / clean).resolve()
        if not cand.is_relative_to(self.state.public_root):
            return None
        return cand

    def _handle_read(self, head_only: bool) -> None:
        b_host, b_port = self._bound_host_port()
        if not check_http_host_and_fetch_site(self.headers, b_host, b_port):
            self._send_json({"ok": False, "error": "Host or Sec-Fetch-Site not allowed"}, status=HTTPStatus.FORBIDDEN, head_only=head_only)
            return
        parsed = urllib.parse.urlsplit(self.path)
        req_path = parsed.path or "/"
        qs = urllib.parse.parse_qs(parsed.query)
        identity = self.state.load_identity()
        proj_dir, proj_file = self.state.resolve_project_context(identity)
        if handle_bgm_http_get(
            self, req_path, qs,
            active_proj_dir=proj_dir,
            active_proj_file=proj_file,
            is_allowed_project_dir_fn=lambda cand: bool(proj_dir and cand.resolve() == proj_dir.resolve()),
            head_only=head_only,
        ):
            return

        if req_path in ("/", "/index.html"):
            html_str = build_review_index_html(identity, app_hash=self.state.app_hash())
            self._send_bytes(
                html_str.encode("utf-8"),
                "text/html; charset=utf-8",
                head_only=head_only,
                extra_headers={"Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'"},
            )
            return

        if req_path == "/app.js":
            self._serve_file_with_range(
                self.state.dist_dir / "review_app.js",
                cache_control="no-cache",
                head_only=head_only,
            )
            return

        if req_path == "/api/version":
            bundle_p = self.state.resolve_bundle_path(identity)
            mtime = bundle_p.stat().st_mtime if bundle_p.is_file() else 0.0
            self._send_json(
                {
                    "slug": identity.get("slug", ""),
                    "bundleVersion": identity.get("bundleVersion", ""),
                    "mode": identity.get("mode", "preview"),
                    "engine": "review-player",
                    "updatedAt": round(mtime, 3),
                },
                head_only=head_only,
            )
            return

        if req_path == "/api/bundle":
            bundle_p = self.state.resolve_bundle_path(identity)
            bundle = _read_json_safe(bundle_p)
            sb_p = self.state.storyboard_path(identity)
            _, md_p = self.state.notes_paths(identity)
            bundle["hasStoryboard"] = sb_p is not None
            bundle["storyboardUrl"] = "/api/storyboard.jpg" if sb_p is not None else ""
            bundle["reviewNotesPath"] = str(md_p)
            self._send_json(bundle, head_only=head_only)
            return

        if req_path == "/api/storyboard.jpg":
            sb_p = self.state.storyboard_path(identity)
            if sb_p is None:
                self._send_bytes(b"Storyboard not rendered", "text/plain", status=HTTPStatus.NOT_FOUND, head_only=head_only)
                return
            self._serve_file_with_range(sb_p, cache_control="no-store", head_only=head_only)
            return

        if req_path == "/api/notes":
            cache_json, out_md = self.state.notes_paths(identity)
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

        if req_path.startswith("/public/"):
            target = self._resolve_public_asset(req_path[len("/public/"):])
            if target is None:
                self._send_bytes(b"Forbidden", "text/plain", status=HTTPStatus.FORBIDDEN, head_only=head_only)
                return
            cache_hdr = "no-store" if target.name == "preview_bundle.json" else "public, max-age=31536000, immutable"
            self._serve_file_with_range(target, cache_control=cache_hdr, head_only=head_only)
            return

        # Direct fallback `/<previewKey>/...` in case Remotion staticFile() omits `/public` prefix
        preview_key = str(identity.get("previewKey") or "")
        if preview_key and req_path.startswith(f"/{preview_key}/"):
            target = self._resolve_public_asset(req_path)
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

    def do_POST(self) -> None:  # noqa: N802
        b_host, b_port = self._bound_host_port()
        ok_hdrs, reason = check_http_mutation_headers(self.headers, b_host, b_port, require_json_content_type=True)
        if not ok_hdrs:
            self._send_json({"ok": False, "error": reason}, status=HTTPStatus.FORBIDDEN)
            return
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path not in (
            "/api/notes",
            "/api/bgm/import",
            "/api/bgm/ensure-dir",
            "/api/project/bgm",
            "/api/project/avatar",
            "/api/project/waveform",
        ):
            self._send_bytes(b"Not Found", "text/plain", status=HTTPStatus.NOT_FOUND)
            return

        max_bytes = 20 * 1024 * 1024 if parsed.path.startswith(("/api/bgm/", "/api/project/")) else _MAX_NOTES_BODY_BYTES
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            self._send_json({"ok": False, "error": "Invalid Content-Length"}, status=HTTPStatus.BAD_REQUEST)
            return

        if length < 0 or length > max_bytes:
            self._send_json({"ok": False, "error": "Payload too large"}, status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            return

        raw_body = self.rfile.read(length) if length > 0 else b"{}"
        try:
            payload = json.loads(raw_body.decode("utf-8"))
            if not isinstance(payload, dict):
                raise ValueError("JSON body must be an object")
        except Exception as exc:
            self._send_json({"ok": False, "error": f"Invalid JSON: {exc}"}, status=HTTPStatus.BAD_REQUEST)
            return

        if parsed.path != "/api/notes":
            identity = self.state.load_identity()
            proj_dir, proj_file = self.state.resolve_project_context(identity)
            if parsed.path in ("/api/project/avatar", "/api/project/waveform"):
                if not proj_file:
                    self._send_json({"ok": False, "error": "No active project JSON found"}, status=HTTPStatus.BAD_REQUEST)
                    return
                try:
                    from .project_editor import set_project_avatar_visibility, set_project_waveform_visibility

                    if parsed.path == "/api/project/avatar":
                        res = set_project_avatar_visibility(proj_file, self.state.out_dir, bool(payload.get("enabled", True)))
                    else:
                        res = set_project_waveform_visibility(proj_file, self.state.out_dir, bool(payload.get("enabled", True)), payload.get("style"))
                    self._send_json(res)
                except Exception as exc:
                    self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
                return
            if handle_bgm_http_post(
                self, parsed.path, payload,
                active_proj_dir=proj_dir,
                active_proj_file=proj_file,
                active_out_dir=self.state.out_dir,
            ):
                return
            self._send_json({"ok": False, "error": "Not Found"}, status=HTTPStatus.NOT_FOUND)
            return

        notes = payload.get("notes")
        if not isinstance(notes, dict):
            notes = {}
        approved = payload.get("approved")
        if not isinstance(approved, dict):
            approved = {}
        markdown = str(payload.get("markdown") or "").strip()

        identity = self.state.load_identity()
        cache_json, out_md = self.state.notes_paths(identity)
        _atomic_write_text(
            cache_json,
            json.dumps({"notes": notes, "approved": approved, "markdown": markdown}, ensure_ascii=False, indent=2),
        )
        if markdown:
            title = str(identity.get("projectTitle") or identity.get("slug") or "Video Studio")
            md_doc = f"# 审片修改意见单 · {title}\n\n{markdown}\n"
            _atomic_write_text(out_md, md_doc)
        else:
            out_md.unlink(missing_ok=True)

        self._send_json(
            {
                "ok": True,
                "count": len(notes),
                "approvedCount": sum(1 for v in approved.values() if v),
                "fileName": out_md.name,
                "path": str(out_md),
            }
        )


def create_review_server(
    host: str,
    port: int,
    props_path: Path,
    public_root: Path,
    out_dir: Path,
    dist_dir: Path,
) -> _ReviewHTTPServer:
    state = ReviewServerState(
        props_path=props_path,
        public_root=public_root,
        out_dir=out_dir,
        dist_dir=dist_dir,
    )
    return _ReviewHTTPServer((host, int(port)), state)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Video Studio @remotion/player Two-Way Review Server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--props", type=Path, required=True)
    parser.add_argument("--public-dir", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--dist-dir", type=Path, required=True)
    args = parser.parse_args(argv)

    server = create_review_server(
        host=args.host,
        port=args.port,
        props_path=args.props,
        public_root=args.public_dir,
        out_dir=args.out_dir,
        dist_dir=args.dist_dir,
    )

    def _handle_term(_signum: int, _frame: Any) -> None:
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, _handle_term)
    signal.signal(signal.SIGINT, _handle_term)

    print(f"[vstudio-review] Listening at http://{args.host}:{args.port} (public={args.public_dir})", flush=True)
    try:
        server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
