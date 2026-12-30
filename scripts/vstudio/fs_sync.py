"""Thread-safe atomic file persistence, per-project edit locks, and local HTTP security guards.

Stdlib-only module (zero numpy/scipy imports) shared across `workspace_server.py`,
`review_server.py`, `project_editor.py`, `studio_daemon.py`, `bgm_library.py`, and `thumb_cache.py`.
"""

from __future__ import annotations

import hmac
import http.cookies
import json
import os
import threading
import urllib.parse
import uuid
from pathlib import Path
from typing import Any

_REGISTRY_GUARD = threading.Lock()
_PROJECT_EDIT_LOCKS: dict[str, threading.RLock] = {}
_BGM_REMIX_LOCKS: dict[str, threading.Lock] = {}


def make_unique_tmp_path(target: Path, suffix_hint: str = "") -> Path:
    """Return a thread- and process-unique sibling temp file path that never collides across worker threads."""
    ext = suffix_hint or target.suffix or ".tmp"
    if not ext.startswith("."):
        ext = f".{ext}"
    token = f"{os.getpid()}.{threading.get_ident()}.{uuid.uuid4().hex[:8]}"
    return target.parent / f".{target.name}.{token}{ext}"


def atomic_write_bytes(target: Path, data: bytes) -> None:
    """Atomically write bytes to `target` using a thread-unique sibling temp file with guaranteed cleanup."""
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = make_unique_tmp_path(target, ".tmp")
    try:
        tmp.write_bytes(data)
        tmp.replace(target)
    finally:
        if tmp.exists():
            tmp.unlink(missing_ok=True)


def atomic_write_text(target: Path, content: str, encoding: str = "utf-8") -> None:
    """Atomically write UTF-8 text to `target` without cross-thread temp-file races."""
    atomic_write_bytes(target, content.encode(encoding))


def atomic_write_json(target: Path, payload: Any, *, compact: bool = False) -> None:
    """Atomically serialize JSON to `target`."""
    if compact:
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    atomic_write_text(target, text)


def project_edit_lock(proj_dir_or_file: Path) -> threading.RLock:
    """Return a re-entrant lock serializing all mutations & history operations for a project directory."""
    resolved = proj_dir_or_file.resolve()
    key_dir = resolved.parent if resolved.suffix.lower() == ".json" else resolved
    key = str(key_dir)
    with _REGISTRY_GUARD:
        lock = _PROJECT_EDIT_LOCKS.get(key)
        if lock is None:
            lock = threading.RLock()
            _PROJECT_EDIT_LOCKS[key] = lock
        return lock


def bgm_remix_lock(out_dir: Path) -> threading.Lock:
    """Return a mutex serializing heavy BGM audio remixes per edition output directory."""
    key = str(out_dir.resolve())
    with _REGISTRY_GUARD:
        lock = _BGM_REMIX_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _BGM_REMIX_LOCKS[key] = lock
        return lock


def safe_double_encoded_script_json(payload: Any) -> str:
    """Double-encode JSON for inline HTML `<script>` embedding while escaping `</script>` and line terminators."""
    raw = json.dumps(json.dumps(payload, ensure_ascii=False))
    return (
        raw.replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("&", "\\u0026")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def _allowed_loopback_hosts(bound_host: str) -> set[str]:
    hosts = {"127.0.0.1", "localhost", "::1", "[::1]"}
    bh = (bound_host or "").strip().lower()
    if bh and bh not in {"0.0.0.0", "::"}:
        hosts.add(bh)
    return hosts


def check_http_host_and_fetch_site(headers: Any, bound_host: str, bound_port: int) -> bool:
    """Block DNS-rebinding (`Host` mismatch) and cross-site / cross-port (`Sec-Fetch-Site`) browser requests."""
    host_hdr = (headers.get("Host") or "").strip().lower()
    if host_hdr:
        try:
            parsed = urllib.parse.urlsplit(f"http://{host_hdr}")
            hostname = (parsed.hostname or "").lower()
            port = parsed.port
        except ValueError:
            return False
        if hostname not in _allowed_loopback_hosts(bound_host):
            return False
        if port is not None and int(port) != int(bound_port):
            return False

    sec_site = (headers.get("Sec-Fetch-Site") or "").strip().lower()
    if sec_site and sec_site not in {"same-origin", "none"}:
        return False
    return True


def check_http_mutation_headers(
    headers: Any,
    bound_host: str,
    bound_port: int,
    *,
    require_json_content_type: bool = True,
) -> tuple[bool, str]:
    """Enforce exact-port Origin, Sec-Fetch-Site, Host, and `Content-Type: application/json` on POST/DELETE."""
    if not check_http_host_and_fetch_site(headers, bound_host, bound_port):
        return False, "Host or Sec-Fetch-Site not allowed"

    origin = (headers.get("Origin") or "").strip().lower()
    if origin:
        allowed_origins = {
            f"http://{h}:{int(bound_port)}"
            for h in ("127.0.0.1", "localhost", "[::1]", (bound_host or "127.0.0.1").strip().lower())
        }
        if origin not in allowed_origins:
            return False, "Origin not allowed"

    if require_json_content_type:
        ct = (headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
        if ct != "application/json":
            return False, "Content-Type must be application/json"

    return True, ""


def verify_request_auth_token(headers: Any, expected_token: str, cookie_name: str) -> bool:
    """Constant-time session check via `X-VStudio-Token` header or `HttpOnly; SameSite=Strict` session cookie."""
    if not expected_token:
        return True
    hdr_tok = (headers.get("X-VStudio-Token") or "").strip()
    if hdr_tok and hmac.compare_digest(hdr_tok, expected_token):
        return True
    raw_cookie = headers.get("Cookie") or ""
    if raw_cookie:
        jar = http.cookies.SimpleCookie()
        try:
            jar.load(raw_cookie)
            morsel = jar.get(cookie_name)
            if morsel and hmac.compare_digest(morsel.value, expected_token):
                return True
        except http.cookies.CookieError:
            pass
    return False
