"""Environment paths, local config resolution, cross-platform binary discovery, and runtime source hashing."""

import hashlib
import json
import os
import re
import shutil
import sys
import urllib.request
from pathlib import Path

if "HF_ENDPOINT" not in os.environ and os.environ.get("VSTUDIO_USE_HF_MIRROR", "1") == "1":
    os.environ["HF_ENDPOINT"] = "https://hf-mirror.com"


SKILL_ROOT = Path(__file__).resolve().parent.parent.parent


RUNTIME_DIR = SKILL_ROOT / "runtime"


CAPTURE_SCRIPT = SKILL_ROOT / "scripts" / "capture_web.mjs"


REMOTION_BIN = RUNTIME_DIR / "node_modules" / ".bin" / "remotion"


BATCH_RENDER_SCRIPT = RUNTIME_DIR / "scripts" / "batch-render.mjs"


def load_local_config(skill_root: Path = SKILL_ROOT) -> dict:
    """Load optional user/machine config from $VSTUDIO_CONFIG, .vstudio.local.json, or ~/.config/video-studio/config.json."""
    candidates: list[Path] = []
    env_cfg = os.environ.get("VSTUDIO_CONFIG")
    if env_cfg:
        candidates.append(Path(env_cfg).expanduser())
    candidates.append(skill_root / ".vstudio.local.json")
    try:
        candidates.append(Path.home() / ".config" / "video-studio" / "config.json")
    except Exception:
        pass

    for cfg_path in candidates:
        try:
            if cfg_path.is_file():
                obj = json.loads(cfg_path.read_text(encoding="utf-8"))
                if isinstance(obj, dict):
                    return obj
        except (OSError, ValueError):
            continue
    return {}


LOCAL_CONFIG = load_local_config()


def detect_binary(name: str, fallback_paths: tuple[str, ...] = (), explicit: str | None = None) -> str:
    """Resolve an executable via explicit override, PATH lookup, or standard platform install paths."""
    if explicit:
        return explicit
    found = shutil.which(name)
    if found:
        return found
    for cand in fallback_paths:
        try:
            if Path(cand).is_file():
                return cand
        except OSError:
            continue
    return name


def detect_chrome_executable(explicit: str | None = None) -> str:
    """Auto-detect a local Chrome/Chromium executable across macOS, Linux, and Windows."""
    override = explicit or os.environ.get("VSTUDIO_CHROME_PATH") or LOCAL_CONFIG.get("chrome_path")
    if override:
        return str(override)

    for cmd_name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "msedge"):
        found = shutil.which(cmd_name)
        if found:
            return found

    platform_candidates = (
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    )
    for cand in platform_candidates:
        try:
            if Path(cand).is_file():
                return cand
        except OSError:
            continue
    return ""


CHROME_PATH = detect_chrome_executable()


def detect_remotion_headless_shell(runtime_dir: Path = RUNTIME_DIR) -> str:
    """Locate Remotion's locally installed `chrome-headless-shell` binary (zero network download)."""
    base = runtime_dir / "node_modules" / ".remotion" / "chrome-headless-shell"
    if not base.is_dir():
        return ""
    target_names = ("chrome-headless-shell", "chrome-headless-shell.exe")
    for name in target_names:
        try:
            for cand in base.rglob(name):
                if cand.is_file():
                    return str(cand)
        except OSError:
            continue
    return ""


def resolve_render_browser_config(
    explicit_browser: str | None = None,
    explicit_gl: str | None = None,
    runtime_dir: Path = RUNTIME_DIR,
    platform_name: str | None = None,
) -> tuple[str | None, str | None, str]:
    """
    Resolve `(browser_executable, gl_renderer, label)` for Remotion MP4 rendering.
    Benchmarked on Apple Silicon 4K: Remotion's bundled `chrome-headless-shell` + `gl="angle"`
    renders 1.87x faster than full Google Chrome (14.7 vs 7.8 fps, SSIM 0.9966, identical file size).
    """
    plat = platform_name or sys.platform
    raw_gl = explicit_gl
    if raw_gl is None:
        raw_gl = os.environ.get("VSTUDIO_RENDER_GL") or LOCAL_CONFIG.get("render_gl")
    if raw_gl is not None:
        gl_norm = str(raw_gl).strip().lower()
        gl_val: str | None = None if gl_norm in {"", "default", "none", "auto"} else gl_norm
    else:
        gl_val = "angle" if plat == "darwin" else None

    raw_browser = (
        explicit_browser
        or os.environ.get("VSTUDIO_RENDER_BROWSER")
        or os.environ.get("VSTUDIO_CHROME_PATH")
        or LOCAL_CONFIG.get("chrome_path")
    )
    if raw_browser:
        b_norm = str(raw_browser).strip()
        low = b_norm.lower()
        if low in {"chrome", "system", "google-chrome"}:
            return (CHROME_PATH or None), gl_val, "chrome-system"
        if low not in {"auto", "headless-shell", "headless"}:
            return b_norm, gl_val, "chrome-custom"

    if detect_remotion_headless_shell(runtime_dir):
        return None, gl_val, "chrome-headless-shell"
    return (CHROME_PATH or None), gl_val, "chrome-system"


FFMPEG = detect_binary(
    "ffmpeg",
    fallback_paths=("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"),
    explicit=os.environ.get("VSTUDIO_FFMPEG") or LOCAL_CONFIG.get("ffmpeg_path"),
)


def _version_sort_key(name: str) -> tuple[tuple[int, int | str], ...]:
    """Natural numeric version sort key so e.g. 'v24.22.1' sorts newer than 'v9.11.2'."""
    return tuple((0, int(tok)) if tok.isdigit() else (1, tok.lower()) for tok in re.split(r"(\d+)", name))


def detect_node_executable(explicit: str | None = None) -> str:
    """Resolve a working `node` executable even under minimal Finder/launchd PATH (fnm/nvm/volta/mise/nix/homebrew)."""
    override = explicit or os.environ.get("VSTUDIO_NODE") or LOCAL_CONFIG.get("node_bin")
    if override and Path(str(override)).expanduser().is_file():
        return str(Path(str(override)).expanduser())
    found = shutil.which("node")
    if found:
        return found
    home = Path.home()
    candidates: list[Path] = []
    fnm_dir = os.environ.get("FNM_DIR")
    if fnm_dir:
        candidates.append(Path(fnm_dir).expanduser() / "aliases" / "default" / "bin" / "node")
    candidates.extend([
        home / ".local" / "share" / "fnm" / "aliases" / "default" / "bin" / "node",
        home / "Library" / "Application Support" / "fnm" / "aliases" / "default" / "bin" / "node",
        home / ".fnm" / "aliases" / "default" / "bin" / "node",
        home / ".volta" / "bin" / "node",
        home / ".local" / "share" / "mise" / "shims" / "node",
        home / ".asdf" / "shims" / "node",
        home / ".nodenv" / "shims" / "node",
        home / "n" / "bin" / "node",
        home / ".nix-profile" / "bin" / "node",
        Path("/nix/var/nix/profiles/default/bin/node"),
        Path("/opt/homebrew/bin/node"),
        Path("/usr/local/bin/node"),
        Path("/usr/bin/node"),
    ])
    for cand in candidates:
        try:
            if cand.is_file():
                return str(cand)
        except OSError:
            continue
    for base, rel_parts in (
        (home / ".local" / "share" / "fnm" / "node-versions", ("installation", "bin", "node")),
        (home / "Library" / "Application Support" / "fnm" / "node-versions", ("installation", "bin", "node")),
        (home / ".nvm" / "versions" / "node", ("bin", "node")),
    ):
        try:
            if base.is_dir():
                vers = sorted((d for d in base.iterdir() if d.is_dir()), key=lambda p: _version_sort_key(p.name), reverse=True)
                for vd in vers:
                    cand = vd.joinpath(*rel_parts)
                    if cand.is_file():
                        return str(cand)
        except OSError:
            continue
    return "node"


NODE_BIN = detect_node_executable()

if shutil.which("node") is None and NODE_BIN != "node" and Path(NODE_BIN).is_file():
    _node_dir = str(Path(NODE_BIN).parent)
    _cur_path = os.environ.get("PATH", "")
    os.environ["PATH"] = f"{_node_dir}{os.pathsep}{_cur_path}" if _cur_path else _node_dir


LSOF_BIN = detect_binary(
    "lsof",
    fallback_paths=("/usr/sbin/lsof", "/usr/bin/lsof"),
    explicit=os.environ.get("VSTUDIO_LSOF") or LOCAL_CONFIG.get("lsof_path"),
)


NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


TTS_API_URL = str(os.environ.get("VSTUDIO_TTS_URL") or LOCAL_CONFIG.get("tts_api_url") or "http://127.0.0.1:9880").rstrip("/")


TTS_SERVER_LOCK_PATH = Path(os.environ.get("VSTUDIO_TTS_LOCK_PATH", "/tmp/vstudio_gsv_9880.lock"))


TTS_SERVER_STATE_PATH = Path(os.environ.get("VSTUDIO_TTS_STATE_PATH", "/tmp/vstudio_gsv_9880_state.json"))


MLX_AUDIO_DAEMON_ENABLED = str(
    os.environ.get("VSTUDIO_MLX_DAEMON")
    if os.environ.get("VSTUDIO_MLX_DAEMON") is not None
    else LOCAL_CONFIG.get("mlx_audio_daemon", "1")
).strip().lower() not in {"0", "false", "no", "off"}


MLX_AUDIO_BASE_PORT = int(os.environ.get("VSTUDIO_MLX_AUDIO_PORT") or LOCAL_CONFIG.get("mlx_audio_port") or 9885)


MLX_AUDIO_IDLE_TTL_SEC = float(
    os.environ.get("VSTUDIO_MLX_IDLE_TTL_SEC") or LOCAL_CONFIG.get("mlx_audio_idle_ttl_sec") or 900.0
)


MLX_AUDIO_LOCK_PATH = Path(os.environ.get("VSTUDIO_MLX_LOCK_PATH", "/tmp/vstudio_mlx_audio.lock"))


MLX_AUDIO_STATE_PATH = Path(os.environ.get("VSTUDIO_MLX_STATE_PATH", "/tmp/vstudio_mlx_audio_state.json"))


MLX_AUDIO_LOG_PATH = Path(os.environ.get("VSTUDIO_MLX_LOG_PATH", "/tmp/vstudio_mlx_audio_daemon.log"))


DEFAULT_VOICE_ID = str(os.environ.get("VSTUDIO_DEFAULT_VOICE") or LOCAL_CONFIG.get("default_voice") or "default").strip()


DEFAULT_AVATAR_DIR = (
    Path(str(os.environ.get("VSTUDIO_DEFAULT_AVATAR") or LOCAL_CONFIG.get("default_avatar"))).expanduser()
    if (os.environ.get("VSTUDIO_DEFAULT_AVATAR") or LOCAL_CONFIG.get("default_avatar"))
    else None
)


AVATAR_DEFAULTS = dict(LOCAL_CONFIG.get("avatar_defaults") or {}) if isinstance(LOCAL_CONFIG.get("avatar_defaults"), dict) else {}


VOICE_CLONE_ROOT = Path(
    os.environ.get("VSTUDIO_VOICE_ROOT") or LOCAL_CONFIG.get("voice_clone_root") or "~/VoiceClone"
).expanduser()


VOICE_REGISTRY_PATH = Path(
    os.environ.get("VSTUDIO_VOICE_REGISTRY")
    or LOCAL_CONFIG.get("voice_registry_path")
    or (VOICE_CLONE_ROOT / "voices" / "registry.json")
).expanduser()


PROMPT_DIR = Path(
    LOCAL_CONFIG.get("prompt_dir") or (VOICE_CLONE_ROOT / "voices" / DEFAULT_VOICE_ID / "04_reference_prompt")
).expanduser()


def _build_voice_presets() -> dict[str, tuple[str, str, str]]:
    raw = LOCAL_CONFIG.get("voice_presets")
    if isinstance(raw, dict) and raw:
        parsed: dict[str, tuple[str, str, str]] = {}
        for k, v in raw.items():
            if isinstance(v, (list, tuple)) and len(v) == 3:
                parsed[str(k)] = (str(v[0]), str(v[1]), str(v[2]))
        if parsed:
            return parsed
    return {
        "chat": (
            str(PROMPT_DIR / "ref_chat.wav"),
            "咱们不妨换个角度来算一笔账，看看那些真正跑通闭环的独立产品，都是怎么分配精力的。",
            "zh",
        ),
        "mix": (
            str(PROMPT_DIR / "ref_mix.wav"),
            "做海外 SaaS 产品的时候，我一般会先花一天时间写好一个清爽的 Landing Page。",
            "zh",
        ),
        "zh": (
            str(PROMPT_DIR / "ref_zh.wav"),
            "真正聪明的创作者，懂得把重复枯燥的体力活全部交给自动化流程去处理。",
            "zh",
        ),
        "en": (
            str(PROMPT_DIR / "ref_en.wav"),
            "Everything runs locally on your machine, so your data stays fast and private.",
            "en",
        ),
    }


VOICE_PRESETS = _build_voice_presets()


VALID_PRIMITIVES = {
    "chapter_card",
    "persona_quote",
    "dot_matrix_stat",
    "flow_3node",
    "matrix_compare",
    "focus_hud_demo",
    "live_web_showcase",
    "terminal_code_live",
    "ranked_bars",
    "evidence_clip",
    "skill_editor_spotlight",
    "stack_slice_builder",
    "traffic_gate_box",
    "deep_module_box",
    "split_tree_chat_dispatch",
    "annotated_ui_tour",
    "org_tree_radiate",
    "pipeline_timeline_flow",
    "defense_boundary_flow",
    "row_permission_table",
    "acronym_token_slot",
    "metaphor_canvas",
    "before_after_transformer",
    "synergy_puzzle_pair",
    "multi_perspective_ring",
    "convergent_hub_bus",
    "arc_gauge_audit",
    "idle_waste_vs_event_wake",
    "binary_decision_tree",
    "spotlight_window_tour",
    "vignette_metaphor_stage",
    "surface_vs_background_iceberg",
    "git_branch_merge_graph",
    "pr_checks_gate_card",
    "slot_validation_and_stopwatch",
    "autonomous_bot_ui_tester",
    "env_isolation_compare",
    "swiss_cheese_defense_layers",
    "regression_loop_stage",
    "dual_track_pipeline_race",
}


EMOJI_RE = re.compile(
    "[\U0001F300-\U0001FAFF\U00002600-\U000026FF\U00002700-\U000027BF]"
)


NUMBER_CHARS = set(
    "零一二三四五六七八九十百千万亿两点半负正百分之美元金块角分倍年月周天日时秒毫约超近多左右上下第号级版代人民币英镑欧元日元港币刀万亿千百十个位"
)


def sha256_str(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()[:16]


def compute_runtime_source_hash() -> str:
    """Hash Remotion runtime source files + design_tokens.json + package.json so theme/TSX edits invalidate stale chapter renders."""
    src_dir = RUNTIME_DIR / "src"
    h = hashlib.sha256()
    if src_dir.is_dir():
        for p in sorted(src_dir.rglob("*")):
            if p.is_file() and p.suffix in {".ts", ".tsx", ".css", ".json"}:
                h.update(p.relative_to(src_dir).as_posix().encode("utf-8"))
                h.update(b"\0")
                h.update(p.read_bytes())
                h.update(b"\0")
    for extra in (SKILL_ROOT / "resources" / "design_tokens.json", RUNTIME_DIR / "package.json"):
        if extra.is_file():
            h.update(extra.relative_to(SKILL_ROOT).as_posix().encode("utf-8"))
            h.update(b"\0")
            h.update(extra.read_bytes())
            h.update(b"\0")
    return h.hexdigest()[:12]
