"""Environment paths, voice preset constants, primitive registry, and runtime source hashing."""

import os
import hashlib
import re
import shutil
import urllib.request
from pathlib import Path

if "HF_ENDPOINT" not in os.environ and os.environ.get("VSTUDIO_USE_HF_MIRROR", "1") == "1":
    os.environ["HF_ENDPOINT"] = "https://hf-mirror.com"


SKILL_ROOT = Path(__file__).resolve().parent.parent.parent


RUNTIME_DIR = SKILL_ROOT / "runtime"


CAPTURE_SCRIPT = SKILL_ROOT / "scripts" / "capture_web.mjs"


REMOTION_BIN = RUNTIME_DIR / "node_modules" / ".bin" / "remotion"


CHROME_PATH = os.environ.get("VSTUDIO_CHROME_PATH", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")


FFMPEG = os.environ.get("VSTUDIO_FFMPEG") or shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"


LSOF_BIN = os.environ.get("VSTUDIO_LSOF") or shutil.which("lsof") or "/usr/sbin/lsof"


NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


TTS_SERVER_LOCK_PATH = Path(os.environ.get("VSTUDIO_TTS_LOCK_PATH", "/tmp/vstudio_gsv_9880.lock"))


TTS_SERVER_STATE_PATH = Path(os.environ.get("VSTUDIO_TTS_STATE_PATH", "/tmp/vstudio_gsv_9880_state.json"))


VOICE_CLONE_ROOT = Path(os.environ.get("VSTUDIO_VOICE_ROOT", "/Users/hahaxiong/Toos/VoiceClone")).expanduser()


VOICE_REGISTRY_PATH = VOICE_CLONE_ROOT / "voices" / "registry.json"


PROMPT_DIR = VOICE_CLONE_ROOT / "voices" / "hahaxiong" / "04_reference_prompt"


VOICE_PRESETS = {
    "chat": (
        str(PROMPT_DIR / "myvoice_v2_best_chat.wav"),
        "咱们不妨换个角度来算一笔账，看看那些真正赚到钱的超级个体，都是怎么分配精力的。",
        "zh",
    ),
    "mix": (
        str(PROMPT_DIR / "myvoice_v2_best_mix.wav"),
        "做海外 SaaS 产品的时候，我一般会先花一天时间写好一个清爽的 Landing Page。",
        "zh",
    ),
    "zh": (
        str(PROMPT_DIR / "myvoice_v2_best_zh.wav"),
        "真正聪明的创作者，懂得把重复枯燥的体力活全部交给自动化流程去处理。",
        "zh",
    ),
    "en": (
        str(PROMPT_DIR / "myvoice_v2_best_en.wav"),
        "Everything runs right on my MacBook, so your data stays safe and private.",
        "en",
    ),
}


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
