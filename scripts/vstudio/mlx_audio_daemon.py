"""Singleton warm MLX Audio Daemon (Qwen3-ForcedAligner + Whisper ASR) with idle auto-unload and client proxy."""

from __future__ import annotations

import argparse
from contextlib import contextmanager
from dataclasses import dataclass
import gc
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import signal
import socket
import socketserver
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

try:
    import fcntl
except ImportError:  # pragma: no cover - Windows fallback
    fcntl = None

from .config import (
    MLX_AUDIO_BASE_PORT,
    MLX_AUDIO_DAEMON_ENABLED,
    MLX_AUDIO_IDLE_TTL_SEC,
    MLX_AUDIO_LOCK_PATH,
    MLX_AUDIO_LOG_PATH,
    MLX_AUDIO_STATE_PATH,
    NO_PROXY_OPENER,
    SKILL_ROOT,
)

SERVICE_NAME = "vstudio-mlx-audio-daemon"
SERVICE_VERSION = 1
DEFAULT_ALIGNER_MODEL = "mlx-community/Qwen3-ForcedAligner-0.6B-8bit"
DEFAULT_ASR_MODEL = "mlx-community/whisper-large-v3-turbo"
MLX_PORT_SCAN_RANGE = 10
ALLOWED_AUDIO_SUFFIXES = {".wav", ".mp3", ".m4a", ".flac", ".ogg", ".aac", ".opus", ".mp4"}


@dataclass
class RemoteSTTResult:
    """Lightweight result matching rapid_mlx.audio.stt.TranscriptionResult fields used by video-studio."""

    text: str
    segments: list[dict]
    language: str | None = None
    duration: float | None = None


def create_local_stt_engine(model_name: str, disable_vad_pretrim: bool = False):
    """Instantiate and load a local rapid_mlx STTEngine (shared by in-process fallback and warm daemon)."""
    from rapid_mlx.audio.stt import STTEngine

    if disable_vad_pretrim:
        try:
            eng = STTEngine(model_name, enable_vad_pretrim=False)
        except TypeError:
            eng = STTEngine(model_name)
    else:
        eng = STTEngine(model_name)
    eng.load()
    return eng


def _clear_mlx_memory_cache() -> None:
    gc.collect()
    try:
        import mlx.core as mx

        if hasattr(mx, "clear_cache"):
            mx.clear_cache()
        elif hasattr(mx, "metal") and hasattr(mx.metal, "clear_cache"):
            mx.metal.clear_cache()
    except Exception:
        pass


class MLXAudioModelPool:
    """
    Thread-safe singleton model pool for the warm daemon:
    - Lazy-loads ForcedAligner and Whisper on first actual request.
    - Serializes Metal GPU calls via `_gpu_lock` so concurrent multi-agent requests queue safely.
    - Automatically unloads models & clears MLX Metal cache after `idle_ttl_sec` of inactivity.
    """

    def __init__(
        self,
        aligner_model: str = DEFAULT_ALIGNER_MODEL,
        asr_model: str = DEFAULT_ASR_MODEL,
        idle_ttl_sec: float = MLX_AUDIO_IDLE_TTL_SEC,
        engine_factory=None,
    ):
        self.aligner_model = aligner_model
        self.asr_model = asr_model
        self.idle_ttl_sec = max(0.0, float(idle_ttl_sec))
        self._engine_factory = engine_factory or create_local_stt_engine

        self._gpu_lock = threading.Lock()
        self._meta_lock = threading.Lock()
        self._models: dict[str, object] = {}
        self._active_requests = 0
        self._requests_served = 0
        self._last_activity = time.monotonic()
        self._started_at = time.time()

    def _begin_request(self) -> None:
        with self._meta_lock:
            self._active_requests += 1
            self._last_activity = time.monotonic()

    def _end_request(self, counted: bool = True) -> None:
        with self._meta_lock:
            self._active_requests = max(0, self._active_requests - 1)
            if counted:
                self._requests_served += 1
            self._last_activity = time.monotonic()

    def _get_or_load(self, slot: str, model_name: str, disable_vad_pretrim: bool = False):
        key = f"{slot}:{model_name}"
        with self._meta_lock:
            eng = self._models.get(key)
        if eng is None:
            eng = self._engine_factory(model_name, disable_vad_pretrim=disable_vad_pretrim)
            with self._meta_lock:
                self._models[key] = eng
        return eng

    def align(self, audio_path: str, text: str, language: str = "Chinese", model_name: str | None = None) -> dict:
        self._begin_request()
        counted = False
        try:
            with self._gpu_lock:
                eng = self._get_or_load("aligner", model_name or self.aligner_model, disable_vad_pretrim=False)
                res = eng.align(audio_path, text, language=language)
                counted = True
                return {
                    "text": str(getattr(res, "text", text) or text),
                    "language": getattr(res, "language", language),
                    "duration": getattr(res, "duration", None),
                    "segments": list(getattr(res, "segments", None) or []),
                }
        finally:
            self._end_request(counted=counted)

    def transcribe(self, audio_path: str, language: str | None = None, model_name: str | None = None) -> dict:
        self._begin_request()
        counted = False
        try:
            with self._gpu_lock:
                eng = self._get_or_load("asr", model_name or self.asr_model, disable_vad_pretrim=True)
                if language:
                    try:
                        res = eng.transcribe(audio_path, language=language)
                    except TypeError:
                        res = eng.transcribe(audio_path)
                else:
                    res = eng.transcribe(audio_path)
                counted = True
                return {
                    "text": str(getattr(res, "text", "") or ""),
                    "language": getattr(res, "language", language),
                    "duration": getattr(res, "duration", None),
                    "segments": list(getattr(res, "segments", None) or []),
                }
        finally:
            self._end_request(counted=counted)

    def unload_all(self, force: bool = False) -> list[str]:
        """Unload all loaded models and release MLX Metal cache. Non-blocking unless force=True."""
        acquired = self._gpu_lock.acquire(blocking=force)
        if not acquired:
            return []
        unloaded: list[str] = []
        try:
            with self._meta_lock:
                if not force and self._active_requests > 0:
                    return []
                popped = [(k, self._models.pop(k, None)) for k in list(self._models.keys())]
            for k, eng in popped:
                if eng is not None and hasattr(eng, "unload"):
                    try:
                        eng.unload()
                    except Exception:
                        pass
                unloaded.append(k)
            if unloaded:
                _clear_mlx_memory_cache()
        finally:
            self._gpu_lock.release()
        return unloaded

    def maybe_unload_if_idle(self) -> list[str]:
        if self.idle_ttl_sec <= 0:
            return []
        with self._meta_lock:
            if self._active_requests > 0 or not self._models:
                return []
            idle_for = time.monotonic() - self._last_activity
        if idle_for < self.idle_ttl_sec:
            return []
        return self.unload_all(force=False)

    def status_snapshot(self) -> dict:
        with self._meta_lock:
            return {
                "service": SERVICE_NAME,
                "version": SERVICE_VERSION,
                "pid": os.getpid(),
                "uptime_sec": round(max(0.0, time.time() - self._started_at), 2),
                "idle_sec": round(max(0.0, time.monotonic() - self._last_activity), 2),
                "idle_ttl_sec": self.idle_ttl_sec,
                "active_requests": self._active_requests,
                "requests_served": self._requests_served,
                "loaded_models": sorted(self._models.keys()),
            }


def _validate_local_audio_path(raw_path: str) -> Path:
    if not raw_path or not isinstance(raw_path, str):
        raise ValueError("Missing required 'audio_path'.")
    p = Path(raw_path).expanduser().resolve()
    if not p.is_file():
        raise FileNotFoundError(f"Audio file does not exist: {p}")
    if p.suffix.lower() not in ALLOWED_AUDIO_SUFFIXES:
        raise ValueError(f"Unsupported audio file extension: {p.suffix!r}")
    return p


def create_mlx_http_server(
    host: str = "127.0.0.1",
    port: int = MLX_AUDIO_BASE_PORT,
    pool: MLXAudioModelPool | None = None,
    idle_exit_sec: float = 3600.0,
) -> tuple[ThreadingHTTPServer, MLXAudioModelPool, threading.Event]:
    """Create a local-only ThreadingHTTPServer exposing /health, /align, /transcribe, /unload, /shutdown."""
    model_pool = pool or MLXAudioModelPool()
    stop_event = threading.Event()

    class _Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, _format, *_args):
            # Quiet by default; errors are returned in JSON responses
            return

        def _send_json(self, code: int, obj: dict) -> None:
            raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(raw)

        def _read_json_body(self) -> dict:
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length <= 0:
                return {}
            body = self.rfile.read(length)
            return json.loads(body.decode("utf-8"))

        def do_GET(self):
            if self.path == "/health":
                self._send_json(200, model_pool.status_snapshot())
                return
            self._send_json(404, {"error": f"Unknown endpoint: {self.path}"})

        def do_POST(self):
            try:
                body = self._read_json_body()
                if self.path == "/align":
                    audio_p = _validate_local_audio_path(body.get("audio_path", ""))
                    text = str(body.get("text") or "")
                    if not text.strip():
                        raise ValueError("Missing non-empty 'text' for /align.")
                    lang = str(body.get("language") or "Chinese")
                    model_name = body.get("model") or None
                    out = model_pool.align(str(audio_p), text, language=lang, model_name=model_name)
                    self._send_json(200, out)
                    return

                if self.path == "/transcribe":
                    audio_p = _validate_local_audio_path(body.get("audio_path", ""))
                    lang = body.get("language") or None
                    model_name = body.get("model") or None
                    out = model_pool.transcribe(str(audio_p), language=lang, model_name=model_name)
                    self._send_json(200, out)
                    return

                if self.path == "/unload":
                    unloaded = model_pool.unload_all(force=bool(body.get("force", False)))
                    self._send_json(200, {"ok": True, "unloaded": unloaded})
                    return

                if self.path == "/shutdown":
                    self._send_json(200, {"ok": True, "shutting_down": True})
                    stop_event.set()
                    threading.Thread(target=self.server.shutdown, daemon=True).start()
                    return

                self._send_json(404, {"error": f"Unknown endpoint: {self.path}"})
            except FileNotFoundError as exc:
                self._send_json(404, {"error": str(exc)})
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"error": str(exc)})

    class _ReusableThreadingServer(ThreadingHTTPServer):
        allow_reuse_address = True
        daemon_threads = True

        def server_bind(self):
            # Skip HTTPServer's blocking socket.getfqdn() reverse-DNS lookup on macOS/VPN hosts
            socketserver.TCPServer.server_bind(self)
            addr, bound_port = self.server_address[:2]
            self.server_name = str(addr)
            self.server_port = int(bound_port)

    server = _ReusableThreadingServer((host, int(port)), _Handler)

    def _watchdog_loop() -> None:
        poll_interval = 30.0
        if model_pool.idle_ttl_sec > 0:
            poll_interval = min(poll_interval, max(0.05, model_pool.idle_ttl_sec / 4.0))
        if idle_exit_sec > 0:
            poll_interval = min(poll_interval, max(0.05, idle_exit_sec / 4.0))

        while not stop_event.wait(poll_interval):
            unloaded = model_pool.maybe_unload_if_idle()
            if unloaded:
                print(f"[MLX Daemon] Idle >= {model_pool.idle_ttl_sec:.0f}s -> unloaded {unloaded}", flush=True)
            if idle_exit_sec > 0:
                snap = model_pool.status_snapshot()
                if snap["active_requests"] == 0 and snap["idle_sec"] >= idle_exit_sec:
                    print(f"[MLX Daemon] Idle >= {idle_exit_sec:.0f}s -> shutting down cleanly.", flush=True)
                    stop_event.set()
                    threading.Thread(target=server.shutdown, daemon=True).start()
                    return

    threading.Thread(target=_watchdog_loop, name="vstudio-mlx-watchdog", daemon=True).start()
    return server, model_pool, stop_event


@contextmanager
def _daemon_file_lock(lock_path: Path = MLX_AUDIO_LOCK_PATH):
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with open(lock_path, "a+", encoding="utf-8") as lock_f:
        if fcntl is not None:
            fcntl.flock(lock_f.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            if fcntl is not None:
                fcntl.flock(lock_f.fileno(), fcntl.LOCK_UN)


def _read_daemon_state(state_path: Path = MLX_AUDIO_STATE_PATH) -> dict | None:
    if state_path.is_file():
        try:
            obj = json.loads(state_path.read_text(encoding="utf-8"))
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    return None


def _write_daemon_state(data: dict, state_path: Path = MLX_AUDIO_STATE_PATH) -> None:
    state_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_p = state_path.with_suffix(f".{os.getpid()}.tmp.json")
    tmp_p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_p.replace(state_path)


def _probe_daemon_health(base_url: str, timeout: float = 0.4) -> dict | None:
    try:
        req = urllib.request.Request(f"{base_url.rstrip('/')}/health", method="GET")
        with NO_PROXY_OPENER.open(req, timeout=timeout) as resp:
            if resp.status != 200:
                return None
            obj = json.loads(resp.read().decode("utf-8", errors="replace"))
            if isinstance(obj, dict) and obj.get("service") == SERVICE_NAME:
                return obj
    except Exception:
        return None
    return None


def _is_port_free(port: int, host: str = "127.0.0.1") -> bool:
    p = int(port)
    if p <= 0 or p > 65535:
        return False
    # 1. Non-intrusive bind check: fails immediately with EADDRINUSE on active listeners without polluting their accept queue
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.bind((host, p))
    except OSError:
        return False
    # 2. Guard against wildcard (0.0.0.0) listeners on BSD/macOS; TimeoutError means full accept backlog (NOT free)
    try:
        with socket.create_connection((host, p), timeout=0.06):
            return False
    except TimeoutError:
        return False
    except OSError:
        return True


def get_mlx_audio_daemon_status(
    base_port: int = MLX_AUDIO_BASE_PORT,
    state_path: Path = MLX_AUDIO_STATE_PATH,
) -> dict | None:
    """Inspect whether a warm vstudio MLX audio daemon is currently running and return its health payload + url."""
    candidates: list[str] = []
    explicit_url = os.environ.get("VSTUDIO_MLX_AUDIO_URL", "").strip()
    if explicit_url:
        candidates.append(explicit_url.rstrip("/"))
    st = _read_daemon_state(state_path)
    if st and st.get("url"):
        u = str(st["url"]).rstrip("/")
        if u not in candidates:
            candidates.append(u)
    upper_port = min(65536, int(base_port) + MLX_PORT_SCAN_RANGE)
    for p in range(int(base_port), upper_port):
        u = f"http://127.0.0.1:{p}"
        if u not in candidates:
            candidates.append(u)

    for url in candidates:
        info = _probe_daemon_health(url, timeout=0.35)
        if info is not None:
            return {**info, "url": url}
    return None


def unload_mlx_audio_daemon_models(
    base_port: int = MLX_AUDIO_BASE_PORT,
    state_path: Path = MLX_AUDIO_STATE_PATH,
    timeout: float = 3.0,
) -> list[str]:
    """Ask a running warm MLX audio daemon to unload idle models & clear Metal GPU cache without killing the daemon."""
    status = get_mlx_audio_daemon_status(base_port=base_port, state_path=state_path)
    if status is None:
        return []
    loaded = list(status.get("loaded_models") or [])
    if not loaded or int(status.get("active_requests") or 0) > 0:
        return []
    url = str(status["url"]).rstrip("/")
    try:
        req = urllib.request.Request(
            f"{url}/unload",
            data=b"{}",
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with NO_PROXY_OPENER.open(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
            unloaded = data.get("unloaded")
            return list(unloaded) if isinstance(unloaded, list) else []
    except Exception:
        return []


def stop_mlx_audio_daemon(
    base_port: int = MLX_AUDIO_BASE_PORT,
    state_path: Path = MLX_AUDIO_STATE_PATH,
    lock_path: Path = MLX_AUDIO_LOCK_PATH,
) -> bool:
    """Cleanly stop the running warm MLX audio daemon (if any) and release GPU memory."""
    with _daemon_file_lock(lock_path):
        status = get_mlx_audio_daemon_status(base_port=base_port, state_path=state_path)
        if status is None:
            state_path.unlink(missing_ok=True)
            return False
        url = status["url"]
        pid = status.get("pid")
        try:
            req = urllib.request.Request(
                f"{url}/shutdown",
                data=b"{}",
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with NO_PROXY_OPENER.open(req, timeout=3.0):
                pass
        except Exception:
            if pid:
                try:
                    os.kill(int(pid), signal.SIGTERM)
                except Exception:
                    pass
        for _ in range(25):
            if _probe_daemon_health(url, timeout=0.15) is None:
                break
            time.sleep(0.1)
        state_path.unlink(missing_ok=True)
        return True


def ensure_mlx_audio_daemon(
    base_port: int = MLX_AUDIO_BASE_PORT,
    idle_ttl_sec: float = MLX_AUDIO_IDLE_TTL_SEC,
    state_path: Path = MLX_AUDIO_STATE_PATH,
    lock_path: Path = MLX_AUDIO_LOCK_PATH,
    log_path: Path = MLX_AUDIO_LOG_PATH,
    startup_timeout_sec: float = 12.0,
) -> str | None:
    """
    Ensure a single warm MLX audio daemon is listening on 127.0.0.1 and return its base URL.
    Uses a cross-process file lock so simultaneous multi-agent builds spawn at most ONE daemon.
    Returns None if daemon mode is disabled or startup fails (caller falls back to in-process STTEngine).
    """
    explicit_url = os.environ.get("VSTUDIO_MLX_AUDIO_URL", "").strip().rstrip("/")
    if explicit_url:
        if _probe_daemon_health(explicit_url, timeout=0.5) is not None:
            return explicit_url
        return None

    # Fast lock-free probe of persisted or default daemon
    existing = get_mlx_audio_daemon_status(base_port=base_port, state_path=state_path)
    if existing is not None:
        return str(existing["url"])

    with _daemon_file_lock(lock_path):
        existing = get_mlx_audio_daemon_status(base_port=base_port, state_path=state_path)
        if existing is not None:
            return str(existing["url"])

        upper_port = min(65536, int(base_port) + MLX_PORT_SCAN_RANGE)
        free_ports = [p for p in range(int(base_port), upper_port) if _is_port_free(p)]
        if not free_ports:
            return None

        # Fast-fail if OS sandbox blocks loopback client connections (avoids spawning unreachable background server)
        try:
            with socket.create_connection(("127.0.0.1", free_ports[0]), timeout=0.05):
                pass
        except PermissionError:
            return None
        except OSError:
            pass

        scripts_dir = str(SKILL_ROOT / "scripts")
        env = dict(os.environ)
        prev_pp = env.get("PYTHONPATH", "")
        env["PYTHONPATH"] = f"{scripts_dir}{os.pathsep}{prev_pp}" if prev_pp else scripts_dir
        log_path.parent.mkdir(parents=True, exist_ok=True)

        for chosen_port in free_ports:
            cmd = [
                sys.executable,
                "-c",
                "from vstudio.mlx_audio_daemon import _main; _main()",
                "--host",
                "127.0.0.1",
                "--port",
                str(chosen_port),
                "--idle-ttl",
                str(idle_ttl_sec),
            ]
            with open(log_path, "ab") as log_f:
                proc = subprocess.Popen(
                    cmd,
                    stdin=subprocess.DEVNULL,
                    stdout=log_f,
                    stderr=log_f,
                    env=env,
                    start_new_session=True,
                    close_fds=True,
                )

            url = f"http://127.0.0.1:{chosen_port}"
            deadline = time.monotonic() + float(startup_timeout_sec)
            while time.monotonic() < deadline:
                if proc.poll() is not None:
                    break
                health = _probe_daemon_health(url, timeout=0.25)
                if health is not None:
                    _write_daemon_state(
                        {
                            "service": SERVICE_NAME,
                            "url": url,
                            "port": chosen_port,
                            "pid": proc.pid,
                            "idle_ttl_sec": idle_ttl_sec,
                            "started_at": round(time.time(), 2),
                        },
                        state_path=state_path,
                    )
                    print(
                        f"[MLX Daemon] Warm Align/ASR service online at {url} (PID {proc.pid}, idle unload={int(idle_ttl_sec)}s)"
                    )
                    return url
                time.sleep(0.1)
            if proc.poll() is None:
                try:
                    proc.terminate()
                except Exception:
                    pass
                return None
        return None


class RemoteSTTEngineClient:
    """
    Drop-in proxy for rapid_mlx.audio.stt.STTEngine backed by the warm MLX HTTP daemon.
    Automatically retries daemon reconnect once and falls back transparently to in-process STTEngine if unavailable.
    """

    def __init__(
        self,
        model_name: str,
        base_url: str,
        disable_vad_pretrim: bool = False,
        timeout_sec: float = 300.0,
        allow_local_fallback: bool = True,
    ):
        self.model_name = model_name
        self.base_url = base_url.rstrip("/")
        self.disable_vad_pretrim = disable_vad_pretrim
        self.timeout_sec = float(timeout_sec)
        self.allow_local_fallback = allow_local_fallback
        self._local_fallback = None

    def _post_json(self, endpoint: str, payload: dict) -> dict:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        last_exc: Exception | None = None
        for attempt in range(2):
            req = urllib.request.Request(
                f"{self.base_url}{endpoint}",
                data=raw,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            try:
                with NO_PROXY_OPENER.open(req, timeout=self.timeout_sec) as resp:
                    return json.loads(resp.read().decode("utf-8"))
            except (urllib.error.URLError, ConnectionError, OSError) as exc:
                last_exc = exc
                if attempt == 0:
                    reconnected = ensure_mlx_audio_daemon()
                    if reconnected:
                        self.base_url = reconnected.rstrip("/")
                        continue
                break
        assert last_exc is not None
        raise last_exc

    def _get_local_fallback(self):
        if self._local_fallback is None:
            self._local_fallback = create_local_stt_engine(
                self.model_name, disable_vad_pretrim=self.disable_vad_pretrim
            )
        return self._local_fallback

    def align(self, audio_path: str | Path, text: str, language: str = "Chinese") -> RemoteSTTResult:
        abs_path = str(Path(audio_path).resolve())
        try:
            data = self._post_json(
                "/align",
                {"audio_path": abs_path, "text": text, "language": language, "model": self.model_name},
            )
            return RemoteSTTResult(
                text=str(data.get("text") or text),
                segments=list(data.get("segments") or []),
                language=data.get("language"),
                duration=data.get("duration"),
            )
        except Exception as exc:
            if not self.allow_local_fallback:
                raise
            print(f"[MLX Daemon Warn] /align fallback to in-process STTEngine ({exc})")
            return self._get_local_fallback().align(abs_path, text, language=language)

    def transcribe(self, audio_path: str | Path, language: str | None = None) -> RemoteSTTResult:
        abs_path = str(Path(audio_path).resolve())
        try:
            payload: dict = {"audio_path": abs_path, "model": self.model_name}
            if language:
                payload["language"] = language
            data = self._post_json("/transcribe", payload)
            return RemoteSTTResult(
                text=str(data.get("text") or ""),
                segments=list(data.get("segments") or []),
                language=data.get("language"),
                duration=data.get("duration"),
            )
        except Exception as exc:
            if not self.allow_local_fallback:
                raise
            print(f"[MLX Daemon Warn] /transcribe fallback to in-process STTEngine ({exc})")
            eng = self._get_local_fallback()
            if language:
                try:
                    return eng.transcribe(abs_path, language=language)
                except TypeError:
                    pass
            return eng.transcribe(abs_path)


def is_mlx_daemon_enabled() -> bool:
    env_override = os.environ.get("VSTUDIO_MLX_DAEMON")
    if env_override is not None:
        return env_override.strip().lower() not in {"0", "false", "no", "off"}
    return MLX_AUDIO_DAEMON_ENABLED


def _main() -> None:
    parser = argparse.ArgumentParser(description="video-studio singleton warm MLX Audio Daemon")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=MLX_AUDIO_BASE_PORT)
    parser.add_argument("--idle-ttl", type=float, default=MLX_AUDIO_IDLE_TTL_SEC)
    parser.add_argument("--idle-exit", type=float, default=3600.0)
    args = parser.parse_args()

    pool = MLXAudioModelPool(idle_ttl_sec=args.idle_ttl)
    server, _, stop_event = create_mlx_http_server(
        host=args.host, port=args.port, pool=pool, idle_exit_sec=args.idle_exit
    )

    def _handle_sig(_signum, _frame):
        stop_event.set()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _handle_sig)
    signal.signal(signal.SIGINT, _handle_sig)
    print(f"[MLX Daemon] Listening on http://{args.host}:{args.port} (PID {os.getpid()})", flush=True)
    try:
        server.serve_forever(poll_interval=0.25)
    finally:
        pool.unload_all(force=True)
        server.server_close()


if __name__ == "__main__":
    _main()
