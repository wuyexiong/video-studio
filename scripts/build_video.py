#!/usr/bin/env python3
"""
AGY Global `video-studio` Master Production Engine (Short & 3-15+ Min Long-Form).

Key Architecture for 15s Shorts up to 15-Minute Deep-Dive Videos:
1. Storyboard Linter: Enforces zero adjacent primitive repetition, max 19 spoken units/caption,
   and macro chapter breathing resets every 45-75s on long videos.
2. Content-Hashed Clause Cache (SHA-256): Synthesizes via local GPT-SoVITS (127.0.0.1:9880/tts)
   with -58 dBFS onset-safe consonant preservation + Qwen3-ForcedAligner-0.6B-8bit millisecond timings.
   Editing 1 line in a 10-minute script only re-synthesizes that 1 clause!
3. Human Voice Passthrough Mode: Accepts raw .wav/.m4a, auto-trims hesitations (>550ms -> 280ms),
   normalizes to -16.5 LUFS, force-aligns the entire script, and slices per chapter automatically!
4. Chapter-Chunked Remotion Rendering + Zero-Reencode FFmpeg Concat:
   Each chapter (30-60s) renders independently with flat RAM usage and global progress-bar continuity,
   then stitches in <0.5s via `ffmpeg -f concat -c copy` + auto-exports `.srt` captions!
"""

import argparse
import difflib
import fcntl
import hashlib
import json
import os
import pickle
import re
import shutil
import signal as py_signal
import socket
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")

SKILL_ROOT = Path(__file__).resolve().parent.parent
RUNTIME_DIR = SKILL_ROOT / "runtime"
CAPTURE_SCRIPT = SKILL_ROOT / "scripts" / "capture_web.mjs"
REMOTION_BIN = RUNTIME_DIR / "node_modules" / ".bin" / "remotion"
CHROME_PATH = os.environ.get("VSTUDIO_CHROME_PATH", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
FFMPEG = os.environ.get("VSTUDIO_FFMPEG", "/opt/homebrew/bin/ffmpeg")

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
_ACTIVE_SERVER_WEIGHTS: tuple[str, str] | None = None


def resolve_voice_aux_refs(vcfg: dict) -> list[str]:
    """Resolve auxiliary reference audio paths from voices/registry.json for multi-ref tone locking."""
    resolved = []
    for raw_p in vcfg.get("aux_ref_audio_paths", []) or []:
        if not raw_p:
            continue
        abs_p = Path(raw_p) if os.path.isabs(raw_p) else (VOICE_CLONE_ROOT / raw_p).resolve()
        if abs_p.is_file():
            resolved.append(str(abs_p))
    return resolved


def load_voice_registry() -> dict:
    if VOICE_REGISTRY_PATH.is_file():
        return json.loads(VOICE_REGISTRY_PATH.read_text(encoding="utf-8"))
    return {
        "default_voice": "hahaxiong",
        "voices": {
            "hahaxiong": {
                "name": "哈哈熊（主力男声）",
                "gender": "male",
                "status": "ready",
                "aliases": ["hahaxiong", "my_voice", "my_voice_v2", "male", "default", "我", "我的声音", "男声", "默认"],
                "gpt_weights": "GPT_weights_v2ProPlus/my_voice_v2-e15.ckpt",
                "sovits_weights": "SoVITS_weights_v2ProPlus/my_voice_v2_e12_s120.pth",
                "default_preset": "chat",
                "aux_ref_audio_paths": [
                    str(PROMPT_DIR / "myvoice_v2_aux_01.wav"),
                    str(PROMPT_DIR / "myvoice_v2_aux_02.wav"),
                    str(PROMPT_DIR / "myvoice_v2_aux_03.wav"),
                ],
                "presets": {
                    k: {"ref_audio_path": v[0], "prompt_text": v[1], "prompt_lang": v[2]}
                    for k, v in VOICE_PRESETS.items()
                },
            }
        },
    }


def resolve_voice_entry(query: str | None = None, reg: dict | None = None) -> tuple[str, dict]:
    reg = reg or load_voice_registry()
    voices = reg.get("voices", {})
    target = (query or reg.get("default_voice") or "hahaxiong").strip()
    if target in voices:
        return target, voices[target]
    t_low = target.lower()
    for vid, vcfg in voices.items():
        if vid.lower() == t_low or t_low in [a.lower() for a in vcfg.get("aliases", [])]:
            return vid, vcfg
    avail = ", ".join(f"{k} ({'/'.join(v.get('aliases', [])[:3])})" for k, v in voices.items())
    raise ValueError(f"Unknown voice '{target}'. Registered voices in {VOICE_REGISTRY_PATH}: {avail}")


def resolve_voice_preset(
    voice_query: str | None,
    preset_query: str | None,
    reg: dict | None = None,
) -> tuple[str, dict, str, str, str, str]:
    """
    Resolve (voice_id, voice_cfg, effective_preset_key, ref_wav_abs, prompt_text, prompt_lang)
    with automatic preset fallback if a secondary voice only configured 'mix'.
    """
    vid, vcfg = resolve_voice_entry(voice_query, reg)
    presets = vcfg.get("presets", {})
    req_p = (preset_query or vcfg.get("default_preset") or "chat").strip()

    order = [req_p]
    for fb_p in ("chat", "mix"):
        if fb_p not in order:
            order.append(fb_p)
    for k in presets.keys():
        if k not in order:
            order.append(k)

    for cand in order:
        if cand not in presets:
            continue
        p_obj = presets[cand]
        raw_p = p_obj.get("ref_audio_path", "")
        abs_p = Path(raw_p) if os.path.isabs(raw_p) else (VOICE_CLONE_ROOT / raw_p).resolve()
        if abs_p.is_file():
            if cand != req_p:
                print(f"[VoiceClone] Preset '{req_p}' not configured for voice '{vid}'; falling back to '{cand}'.")
            return vid, vcfg, cand, str(abs_p), p_obj.get("prompt_text", ""), p_obj.get("prompt_lang", "zh")

    # If no preset file exists on disk yet
    p_obj = presets.get(req_p) or next(iter(presets.values()))
    raw_p = p_obj.get("ref_audio_path", "")
    abs_p = Path(raw_p) if os.path.isabs(raw_p) else (VOICE_CLONE_ROOT / raw_p).resolve()
    return vid, vcfg, req_p, str(abs_p), p_obj.get("prompt_text", ""), p_obj.get("prompt_lang", "zh")


def ensure_voice_weights_on_server(vid: str, vcfg: dict) -> None:
    global _ACTIVE_SERVER_WEIGHTS
    gpt_rel = vcfg.get("gpt_weights", "")
    sov_rel = vcfg.get("sovits_weights", "")
    pair = (gpt_rel, sov_rel)
    if _ACTIVE_SERVER_WEIGHTS == pair:
        return

    gpt_abs = (VOICE_CLONE_ROOT / gpt_rel).resolve()
    sov_abs = (VOICE_CLONE_ROOT / sov_rel).resolve()
    if not gpt_abs.is_file() or not sov_abs.is_file():
        raise FileNotFoundError(
            f"Voice '{vid}' ({vcfg.get('name')}) weights not found on disk yet:\n"
            f"  GPT   : {gpt_abs} ({'OK' if gpt_abs.is_file() else 'MISSING'})\n"
            f"  SoVITS: {sov_abs} ({'OK' if sov_abs.is_file() else 'MISSING'})\n"
            f"Train '{vid}' in WebUI first, then run: {VOICE_CLONE_ROOT / '3_test_tts.py'} --bind-voice {vid}"
        )

    for ep, w_rel, label in [
        ("/set_gpt_weights", gpt_rel, "GPT"),
        ("/set_sovits_weights", sov_rel, "SoVITS"),
    ]:
        url = f"http://127.0.0.1:9880{ep}?weights_path={urllib.parse.quote(w_rel)}"
        with urllib.request.urlopen(urllib.request.Request(url, method="GET"), timeout=60) as resp:
            body = json.loads(resp.read().decode("utf-8", errors="replace"))
            if not body.get("skipped", False):
                print(f"[VoiceClone] Hot-swapped {label} weights for '{vid}' -> {w_rel}")
    _ACTIVE_SERVER_WEIGHTS = pair


def normalize_clause_rms(wav_arr: np.ndarray, target_rms: float = 0.085) -> np.ndarray:
    """Balance per-clause active-speech RMS across different speaker models (e.g. male + female dialogue)."""
    if len(wav_arr) == 0:
        return wav_arr
    active = wav_arr[np.abs(wav_arr) > 0.008]
    cur_rms = float(np.sqrt(np.mean(active ** 2))) if len(active) > 64 else float(np.sqrt(np.mean(wav_arr ** 2)))
    if cur_rms < 1e-4:
        return wav_arr
    gain = np.clip(target_rms / cur_rms, 0.45, 2.40)
    scaled = wav_arr * float(gain)
    peak = float(np.max(np.abs(scaled)))
    if peak > 0.90:
        scaled = scaled * (0.90 / peak)
    return scaled.astype(np.float32)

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


def count_units(s: str) -> int:
    return len(re.findall(r"[\u4e00-\u9fff]", s)) + len(re.findall(r"[A-Za-z0-9]+", s))


def count_cjk(s: str) -> int:
    return len(re.findall(r"[\u4e00-\u9fff]", str(s or "")))


def derive_display_text_from_tts(raw_text: str) -> str:
    """
    Derive clean broadcast on-screen subtitle text from spoken clause text:
    Strips trailing comma / period / semicolon / enumeration marks ('，,。；;、')
    while keeping expressive trailing '？?！!…' and closing quotes/brackets intact.
    """
    s = str(raw_text or "").strip()
    if not s:
        return ""
    return re.sub(r"[，,。；;、]+$", "", s).strip() or s


def normalize_clause_entry(cl: str | dict) -> dict:
    """
    Normalize compact clause shorthand into canonical {'tts_text': ..., 'display_text': ...}:
    - Plain string: "挂三个终端跑 Claude Code，"
      -> {"tts_text": "挂三个终端跑 Claude Code，", "display_text": "挂三个终端跑 Claude Code"}
    - Single-field dict: {"text": "挂三个终端跑 Claude Code，", "voice": "female_01"}
      -> {"tts_text": "...", "display_text": "...", "voice": "female_01"}
    - Partial dict with only 'tts_text' or only 'display_text'
    - Explicit {'tts_text': ..., 'display_text': ...} (e.g. brand phonetic respelling): preserved verbatim!
    """
    if isinstance(cl, str):
        tts = cl.strip()
        return {
            "tts_text": tts,
            "display_text": derive_display_text_from_tts(tts),
        }
    if not isinstance(cl, dict):
        raise ValueError(f"Clause entry must be a string or dict, got {type(cl).__name__}: {cl!r}")
    out = dict(cl)
    has_disp = bool(str(out.get("display_text") or "").strip())
    has_tts = bool(str(out.get("tts_text") or "").strip())
    has_text = bool(str(out.get("text") or "").strip())
    if not has_disp and not has_tts and has_text:
        raw_t = str(out["text"]).strip()
        out["tts_text"] = raw_t
        out["display_text"] = derive_display_text_from_tts(raw_t)
    elif has_tts and not has_disp:
        out["tts_text"] = str(out["tts_text"]).strip()
        out["display_text"] = derive_display_text_from_tts(out["tts_text"])
    elif has_disp and not has_tts:
        out["display_text"] = str(out["display_text"]).strip()
        out["tts_text"] = out["display_text"]
    else:
        out["display_text"] = str(out.get("display_text") or "").strip()
        out["tts_text"] = str(out.get("tts_text") or "").strip()
    return out


def normalize_project_clauses(proj: dict) -> dict:
    """Normalize all scene clauses across chapters in-place into canonical dicts."""
    if not isinstance(proj, dict):
        return proj
    for ch in proj.get("chapters", []) or []:
        if not isinstance(ch, dict):
            continue
        for sc in ch.get("scenes", []) or []:
            if not isinstance(sc, dict) or not isinstance(sc.get("clauses"), list):
                continue
            sc["clauses"] = [normalize_clause_entry(cl) for cl in sc["clauses"]]
    return proj


def describe_primitives(query_csv: str, catalog_path: Path | None = None) -> str:
    """
    Extract exact markdown & JSON schema blocks for only the requested primitives from
    references/primitives-catalog.md (falling back to primitives-and-schema.md), plus any
    matching Extended Sub-Modes note so agents never need to load all 40 primitive schemas at once.
    """
    tokens = [t.strip() for t in re.split(r"[,\s]+", str(query_csv or "")) if t.strip()]
    if not tokens:
        raise ValueError("Pass comma-separated primitive names (e.g. 'chapter_card,flow_3node') or 'all'.")

    ref_dir = SKILL_ROOT / "references"
    src_file = catalog_path or (ref_dir / "primitives-catalog.md")
    if not src_file.is_file():
        src_file = ref_dir / "primitives-and-schema.md"
    raw_md = src_file.read_text(encoding="utf-8")

    # Parse `### ... \`<primitive_name>\` ...` blocks
    blocks: dict[str, str] = {}
    ext_notes: dict[str, str] = {}
    cur_prim: str | None = None
    cur_lines: list[str] = []
    in_ext = False

    def _flush() -> None:
        nonlocal cur_prim, cur_lines
        if cur_prim and cur_lines:
            blocks[cur_prim] = "\n".join(cur_lines).strip()
        cur_prim = None
        cur_lines = []

    for line in raw_md.splitlines():
        if line.startswith("## ") or line.startswith("---"):
            _flush()
            in_ext = False
            continue
        if line.startswith("### Extended Sub-Modes"):
            _flush()
            in_ext = True
            continue
        m_hdr = re.match(r"^###\s+.*?`([a-z0-9_]+)`", line)
        if m_hdr:
            _flush()
            in_ext = False
            p_name = m_hdr.group(1)
            if p_name in VALID_PRIMITIVES:
                cur_prim = p_name
                cur_lines = [line]
            continue
        if in_ext:
            m_ext = re.match(r"^-\s+\*\*`([a-z0-9_]+)`\*\*:\s*(.+)$", line.strip())
            if m_ext:
                ext_notes[m_ext.group(1)] = m_ext.group(2).strip()
            continue
        if cur_prim is not None:
            cur_lines.append(line)
    _flush()

    if len(tokens) == 1 and tokens[0].lower() == "all":
        requested = [p for p in blocks.keys()]
    else:
        unknown = [t for t in tokens if t not in VALID_PRIMITIVES]
        if unknown:
            raise ValueError(f"Unknown primitive(s): {unknown}. Valid primitives: {sorted(VALID_PRIMITIVES)}")
        seen: set[str] = set()
        requested = []
        for t in tokens:
            if t not in seen:
                seen.add(t)
                requested.append(t)

    out_sections: list[str] = []
    for p in requested:
        sec = blocks.get(p, f"### `{p}`\n(No catalog entry found)")
        if p in ext_notes:
            sec = f"{sec}\n\n> **Extended Sub-Modes (`{p}`)**: {ext_notes[p]}"
        out_sections.append(sec)
    return "\n\n".join(out_sections)


# True letter-by-letter initialisms that SHOULD be spelled out as individual letters (e.g. IDE -> I D E, API -> A P I)
_LETTER_ACRONYMS = {
    "AI", "AGI", "API", "SDK", "CLI", "GUI", "IDE", "MCP", "LLM", "VLM", "GPT", "BPE",
    "GPU", "CPU", "TPU", "NPU", "UI", "UX", "QA", "PR", "MR", "DR", "CI", "CD", "KV",
    "KB", "MB", "GB", "TB", "PB", "TTS", "ASR", "OCR", "URL", "URI", "SSH", "SSL", "TLS",
    "DNS", "CDN", "TCP", "UDP", "HTTP", "HTTPS", "HTML", "CSS", "SQL", "ORM", "JWT",
    "SVG", "PNG", "JPG", "GIF", "PDF", "CSV", "ZIP", "EXE", "DLL", "ASM", "CPP", "VLC",
    "MPV", "VGA", "RGB", "FPS", "YMM", "AVX", "RTK", "AWS", "GCP", "NPM", "PNPM", "MLX",
    "MPS", "FP", "BF", "INT", "GGUF", "SEO", "ASO", "PLG", "SLG", "PMF", "DAU", "MAU",
    "GMV", "IAP", "IAA", "CPA", "CPS", "CPL", "KOL", "KOC", "UGC", "PGC", "AIGC", "CTA",
    "CRM", "ERP", "CMS", "SKU", "SOP", "OKR", "FAQ", "ROI", "ARR", "MRR", "LTV", "CAC",
    "CPC", "CPM", "CTR", "MVP", "GTM", "AFF", "CJ", "WP", "YC", "CEO", "CTO", "CFO",
    "COO", "ADHD", "MIT", "VPN", "VPS", "NAS", "USB", "SSD", "HDD", "OS", "IO", "IP", "ID",
}

# Mixed-case / uppercase product & tech terms stored as whole-word entries in engdict-hot.rep
# (must be lowercased so GPT-SoVITS expend.py does NOT tear internal capitals into single letters!)
_HOT_WHOLE_WORDS = {
    "json", "jsonl", "yaml", "toml", "cuda", "onnx", "saas", "paas", "iaas", "rag", "lora", "qlora",
    "arxiv", "latex", "sovits", "vllm", "nextjs", "nodejs", "vuejs", "threejs", "sveltekit", "fastapi",
    "pytorch", "numpy", "scipy", "typescript", "javascript", "postgresql", "sqlite", "mongodb",
    "tailwind", "shadcn", "aceternity", "cloudflare", "supabase", "playwright", "producthunt",
    "llamaindex", "huggingface", "deepseek", "chatgpt", "openai", "macbook", "github", "youtube",
    "tiktok", "bilibili", "windsurf", "neovim", "vscode", "swiftui", "winui", "comfyui", "nspanel",
    "webgl", "webrtc", "websocket", "webm", "passkey", "vinext", "ffmpeg", "ffprobe", "kubectl",
    "readme", "tmux", "matmul", "futex", "simd", "epyc", "apic", "opencv", "qimgv", "proxmox",
    "wifi", "plaud", "notta", "clova", "langogo", "nicebuild", "izyrec", "slidebox", "chatbox",
    "codeway", "agensi", "vsub", "crayo", "submagic", "vocallab", "nanom", "learna", "appit",
    "dockflow", "extradock", "lnkflow", "spaceplanner", "roomsketcher", "homestyler", "opengame",
    "tidebreaker", "sceneai", "bloopai", "identifai", "shopify", "lemonsqueezy", "squeezy",
    "gumroad", "appsumo", "revenuecat", "adsense", "awin", "partnerstack", "hubspot", "mailerlite",
    "mailchimp", "activecampaign", "convertkit", "klaviyo", "beehiiv", "substack", "typefully",
    "webflow", "framer", "elementor", "fiverr", "upwork", "envato", "semrush", "ahrefs",
    "similarweb", "dataforseo", "datafast", "plausible", "posthog", "mixpanel", "amplitude",
    "hotjar", "intercom", "zendesk", "zapier", "airtable", "clickup", "trustmrr", "linkedin",
    "ebay", "capcut", "digitalocean", "namecheap", "racknerd", "kinsta", "tailscale", "coolify",
    "dokploy", "elevenlabs", "inworld", "soniox", "deepgram", "cartesia", "deepinfra", "fal",
    "openrouter", "runpod", "heygen", "suno", "udio", "dify", "coze", "manus", "trae", "whisperkit",
    "photokit", "arpu", "roas", "qwen",
}

_PRESERVE_EXACT_CASE = {"macOS", "iCloud", "iPhone", "iPad", "iOS"}


def _fmt_num_str(val: float) -> str:
    return str(int(round(val))) if abs(val - round(val)) < 1e-6 else f"{val:g}"


def normalize_tts_text(raw: str, lang: str = "zh") -> str:
    """
    Clean bilingual CJK + English product/tech text & numeric symbols for GPT-SoVITS without altering display_text:
    1. Strip thousand-separator commas inside digits ('1,000' -> '1000') so TTS never pauses mid-number.
    2. Expand '$5M'/'$1.5B'/'$50K', '$N', 'Nx' multipliers, 'WxH' dimensions ('1920x1080' -> '1920乘1080'),
       and physical/time units ('50ms' -> '50毫秒', '3mm' -> '3毫米', '28g' -> '28克', '30s' -> '30秒', '16px' -> '16像素').
    3. Normalize Wi-Fi, B2B/B2C, dotted JS frameworks ('Next.js' -> 'nextjs'), code filenames ('SKILL.md', 'llama.cpp'),
       and SaaS domains ('sea.plaud.ai' -> 'sea 点 plaud 点 AI', 'usehub.dev' -> 'usehub 点 dev').
    4. Lowercase whole-word product/tech brands ('JSON', 'SaaS', 'PLAUD', 'README') while preserving true acronyms
       ('IDE', 'API', 'MCP', 'MB', 'KB') for crisp letter-by-letter reading.
    5. Separate letter-digit boundaries ('L1' -> 'L 1', 'Q8' -> 'Q 8', '20MB' -> '20 MB', 'Qwen3' -> 'qwen 3')
       so GPT-SoVITS expend.py never glues digits onto letters ('L1' != 'Lone', 'Q8' != 'Qeight').
    6. Insert clean space boundaries between CJK characters and ASCII words/digits.
    """
    t = raw.strip()
    if not t:
        return t
    # 1. Remove thousand commas inside numbers: 1,000,000 -> 1000000
    while re.search(r"(\d),(\d{3})(?!\d)", t):
        t = re.sub(r"(\d),(\d{3})(?!\d)", r"\1\2", t)

    # Pre-normalize Wi-Fi & B2B/B2C/C2C/D2C/O2O before hyphen or digit rules
    t = re.sub(r"(?<![A-Za-z])Wi-?Fi(?![A-Za-z])", "wifi", t, flags=re.IGNORECASE)
    t = re.sub(r"(?<![A-Za-z])([BCD]2[BC]|O2O)(?![A-Za-z0-9])", lambda m: f"{m.group(1)[0].upper()} to {m.group(1)[2].upper()}", t, flags=re.IGNORECASE)

    # 2. Currency, financial magnitudes ($22M, $1.5B, $50K), dimensions (1920x1080), multipliers (3.2x), & units
    if lang != "en":
        t = re.sub(r"\$(\d+(?:\.\d+)?)\s*[Bb](?![A-Za-z])", lambda m: f"{_fmt_num_str(float(m.group(1)) * 10)}亿美元", t)
        t = re.sub(r"\$(\d+(?:\.\d+)?)\s*[Mm](?![A-Za-z])", lambda m: f"{_fmt_num_str(float(m.group(1)) * 100)}万美元", t)
        t = re.sub(
            r"\$(\d+(?:\.\d+)?)\s*[Kk](?![A-Za-z])",
            lambda m: f"{_fmt_num_str(float(m.group(1)) / 10)}万美元" if float(m.group(1)) >= 10 else f"{_fmt_num_str(float(m.group(1)) * 1000)}美元",
            t,
        )
        t = re.sub(r"\$(\d+(?:\.\d+)?)\s*([万亿千百十多余]*)", r"\1\2美元", t)
        t = re.sub(r"€(\d+(?:\.\d+)?)\s*([万亿千百十多余]*)", r"\1\2欧元", t)
        t = re.sub(r"£(\d+(?:\.\d+)?)\s*([万亿千百十多余]*)", r"\1\2英镑", t)

        # WxH dimensions / matrix blocks (1920x1080, 6x16, 140x36), excluding hex 0x...
        t = re.sub(r"(?<![A-Za-z0-9])(?!0[xX])(\d+)\s*[xX×]\s*(\d+)(?![A-Za-z0-9])", r"\1乘\2", t)
        # Multipliers: 3x, 3.2x -> 3.2倍
        t = re.sub(r"(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)\s*[xX](?![A-Za-z0-9])", r"\1倍", t)

        # Physical / time / UI units attached to numbers (keep uppercase G/K/M/B intact as data units!)
        t = re.sub(r"(?<![A-Za-z])(\d+(?:\.\d+)?)\s*ms(?![A-Za-z0-9])", r"\1毫秒", t, flags=re.IGNORECASE)
        t = re.sub(r"(?<![A-Za-z])(\d+(?:\.\d+)?)\s*mm(?![A-Za-z0-9])", r"\1毫米", t)
        t = re.sub(r"(?<![A-Za-z])(\d+(?:\.\d+)?)\s*cm(?![A-Za-z0-9])", r"\1厘米", t)
        t = re.sub(r"(?<![A-Za-z])(\d+(?:\.\d+)?)\s*km(?![A-Za-z0-9])", r"\1公里", t, flags=re.IGNORECASE)
        t = re.sub(r"(?<![A-Za-z])(\d+(?:\.\d+)?)\s*kg(?![A-Za-z0-9])", r"\1公斤", t, flags=re.IGNORECASE)
        t = re.sub(r"(?<![A-Za-z])(\d+(?:\.\d+)?)\s*g(?![A-Za-z0-9])", r"\1克", t)
        t = re.sub(r"(?<![A-Za-z])(\d+(?:\.\d+)?)\s*px(?![A-Za-z0-9])", r"\1像素", t, flags=re.IGNORECASE)
        t = re.sub(r"(?<![A-Za-z])(\d+(?:\.\d+)?)\s*fps(?![A-Za-z0-9])", r"\1帧", t, flags=re.IGNORECASE)
        t = re.sub(r"(?<![A-Za-z.])(\d+)\s*s(?![A-Za-z0-9])", r"\1秒", t)

    # 3. Dotted JS frameworks, code/binary files, & SaaS product domains
    t = re.sub(r"(?<![A-Za-z0-9])(Next|Node|Vue|Three)\.js(?![A-Za-z0-9])", lambda m: f"{m.group(1).lower()}js", t, flags=re.IGNORECASE)

    dot_word = "dot" if lang == "en" else "点"
    _WORD_EXTS = {"json", "jsonl", "yaml", "toml", "html", "com", "dev", "app", "co", "org", "net", "art", "pro"}

    def _norm_stem(stem: str) -> str:
        if stem.upper() in _LETTER_ACRONYMS:
            return stem.upper()
        if stem.lower() in _HOT_WHOLE_WORDS or stem.isupper():
            return stem.lower()
        return stem

    def _expand_dotted_chain(m: re.Match) -> str:
        parts = m.group(0).split(".")
        spoken_parts = [_norm_stem(parts[0])]
        for seg in parts[1:-1]:
            spoken_parts.append(_norm_stem(seg))
        ext = parts[-1]
        el = ext.lower()
        if el in _WORD_EXTS:
            spoken_parts.append(el)
        elif el.upper() in _LETTER_ACRONYMS:
            spoken_parts.append(el.upper())
        else:
            spoken_parts.append(" ".join(ext.upper()))
        return f" {dot_word} ".join(spoken_parts)

    t = re.sub(
        r"(?<![A-Za-z0-9])([A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z][A-Za-z0-9-]*)*)\.(js|ts|tsx|mjs|cjs|py|sh|md|json|jsonl|yaml|yml|toml|sql|css|html|cpp|hpp|c|h|rs|go|asm|dll|exe|dmg|apk|svg|png|pdf|com|ai|io|dev|app|co|org|net|art|pro)(?![A-Za-z0-9])",
        _expand_dotted_chain,
        t,
        flags=re.IGNORECASE,
    )
    t = re.sub(
        r"(?<![A-Za-z0-9])\.(env|net|sh|md|py|ts|js)(?![A-Za-z0-9])",
        lambda m: f"{dot_word} {m.group(1).lower()}" if m.group(1).lower() in {"env", "net"} else f"{dot_word} " + " ".join(m.group(1).upper()),
        t,
        flags=re.IGNORECASE,
    )

    # 4. Split unknown CamelCase English compound words while keeping hot-dict whole words & Apple casing intact
    def _split_camel(m: re.Match) -> str:
        full = m.group(0)
        if full in _PRESERVE_EXACT_CASE:
            return full
        if full.lower() in _HOT_WHOLE_WORDS:
            return full.lower()
        return f"{m.group(1)} {m.group(2)}"

    t = re.sub(r"([A-Za-z][a-z]{1,})([A-Z][A-Za-z0-9]+)", _split_camel, t)

    # Convert remaining ALL-CAPS pronounceable words / hot-dict brands (e.g. JSON, SAAS, PLAUD, README) to lowercase
    # while preserving true initialisms (_LETTER_ACRONYMS like IDE, API, CLI, MCP, KV, MB, GB)
    def _norm_ascii_token(m: re.Match) -> str:
        w = m.group(0)
        if w in _PRESERVE_EXACT_CASE or len(w) <= 1:
            return w
        if w.lower() in _HOT_WHOLE_WORDS:
            return w.lower()
        if w.isupper() and w not in _LETTER_ACRONYMS and len(w) >= 4:
            return w.lower()
        return w

    t = re.sub(r"(?<![A-Za-z])[A-Za-z][A-Za-z0-9]*(?![A-Za-z])", _norm_ascii_token, t)

    # 5. Hyphenated / underscored / slashed ASCII tech identifiers -> space
    t = re.sub(r"([A-Za-z0-9])[-_/]([A-Za-z0-9])", r"\1 \2", t)

    # Separate letter-digit & digit-letter boundaries (e.g. L1 -> L 1, Q8 -> Q 8, 20MB -> 20 MB, Qwen3 -> qwen 3)
    # while keeping English ordinals (1st, 2nd, 3rd, 21st) intact!
    t = re.sub(r"([A-Za-z]+)(\d)", lambda m: f"{m.group(1).upper() if len(m.group(1)) == 1 else m.group(1)} {m.group(2)}", t)
    t = re.sub(
        r"(\d)([A-Za-z]+)",
        lambda m: m.group(0) if m.group(2).lower() in {"st", "nd", "rd", "th"} else f"{m.group(1)} {m.group(2)}",
        t,
    )

    # Re-normalize any newly separated stem tokens (e.g. 'Qwen 3' -> 'qwen 3')
    t = re.sub(r"(?<![A-Za-z])[A-Za-z]{2,}(?![A-Za-z])", _norm_ascii_token, t)

    # 6. Space CJK <-> ASCII boundaries for cleaner bilingual phoneme transitions
    t = re.sub(r"([\u4e00-\u9fff])([A-Za-z0-9])", r"\1 \2", t)
    t = re.sub(r"([A-Za-z0-9])([\u4e00-\u9fff])", r"\1 \2", t)
    t = re.sub(r"\s{2,}", " ", t)
    return t.strip()


def audit_scene_canvas_copy(sc_id: str, prim: str, sc_data: dict) -> list[str]:
    """
    Enforce the '6-8-12 Minimal Visual Copy Diet' on Remotion scene.data:
    - Badges / Pills / Rooms / Stepper items: <= 7 CJK chars (target <= 6)
    - Card Titles / Headers: <= 9 CJK chars (target <= 8)
    - Subtitles / Details / Notes: <= 14 CJK chars (target <= 12)
    - Total visible CJK chars per scene canvas (excluding code/evidence quotes): <= 45 CJK chars
    """
    warns: list[str] = []
    if not isinstance(sc_data, dict):
        return warns

    PILL_KEYS = {"badge", "leftPill", "rightPill", "topPillTag", "clickedLabel", "primaryAction", "secondaryAction"}
    PILL_LIST_KEYS = {"pills", "badges", "syncPills", "rooms", "spokes", "leafNodes"}
    TITLE_KEYS = {"title", "header", "leftTitle", "rightTitle", "arch1Title", "arch2Title", "baseTitle", "hubTitle", "centerTitle", "role"}
    DETAIL_KEYS = {"subtitle", "detail", "note", "leftSub", "rightSub", "leftDetail", "rightDetail", "arch1Desc", "arch2Desc", "bottomCaption", "failBanner", "footerWarning"}
    SKIP_TOTAL_PRIMS = {"evidence_clip", "terminal_code_live", "skill_editor_spotlight"}
    IGNORE_KEYS = {"videoFile", "imageFile", "avatarFile", "mode", "tone", "topAccentTone", "topAccentWord", "color", "icon", "stepperStyle"}

    total_cjk = 0

    def _walk(obj, path: str = "data"):
        nonlocal total_cjk
        if isinstance(obj, dict):
            for k, v in obj.items():
                if k in IGNORE_KEYS:
                    continue
                sub_p = f"{path}.{k}"
                if isinstance(v, str):
                    n_cjk = count_cjk(v)
                    if k != "code":
                        total_cjk += n_cjk
                    if k in PILL_KEYS and n_cjk > 7:
                        warns.append(f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p} has {n_cjk} CJK chars (>7): {v!r}")
                    elif k in TITLE_KEYS and n_cjk > 9:
                        warns.append(f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p} has {n_cjk} CJK chars (>9): {v!r}")
                    elif k in DETAIL_KEYS and n_cjk > 14:
                        warns.append(f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p} has {n_cjk} CJK chars (>14): {v!r}")
                elif isinstance(v, list) and k in PILL_LIST_KEYS:
                    for idx_item, item in enumerate(v):
                        s_val = item if isinstance(item, str) else (item.get("title", "") + item.get("sub", "") if isinstance(item, dict) else "")
                        n_cjk = count_cjk(s_val)
                        total_cjk += n_cjk
                        if n_cjk > 8:
                            warns.append(f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p}[{idx_item}] has {n_cjk} CJK chars (>8): {s_val!r}")
                else:
                    _walk(v, sub_p)
        elif isinstance(obj, list):
            for idx_item, item in enumerate(obj):
                if isinstance(item, str):
                    total_cjk += count_cjk(item)
                else:
                    _walk(item, f"{path}[{idx_item}]")

    _walk(sc_data)
    if prim not in SKIP_TOTAL_PRIMS and total_cjk > 45:
        warns.append(
            f"[Canvas Overload] Scene '{sc_id}' ({prim}) packs {total_cjk} CJK chars on screen (>45 limit). Distill into short keywords!"
        )
    return warns


def sha256_str(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()[:16]


def compute_runtime_source_hash() -> str:
    """Hash Remotion runtime source files so TSX/theme edits automatically invalidate stale chapter renders."""
    src_dir = RUNTIME_DIR / "src"
    h = hashlib.sha256()
    if src_dir.is_dir():
        for p in sorted(src_dir.rglob("*")):
            if p.is_file() and p.suffix in {".ts", ".tsx", ".css", ".json"}:
                h.update(p.relative_to(src_dir).as_posix().encode("utf-8"))
                h.update(b"\0")
                h.update(p.read_bytes())
                h.update(b"\0")
    return h.hexdigest()[:12]


NUMBER_CHARS = set(
    "零一二三四五六七八九十百千万亿两点半负正百分之美元金块角分倍年月周天日时秒毫约超近多左右上下第号级版代人民币英镑欧元日元港币刀万亿千百十个位"
)

_KNOWN_EN_VOCAB_CACHE: set[str] | None = None

_WHISPER_EN_EQUIVALENTS: dict[str, tuple[str, ...]] = {
    "claude": ("claude", "cloud", "claw", "claud"),
    "anthropic": ("anthropic", "antropic", "entropic"),
    "google": ("google", "谷歌"),
    "apple": ("apple", "苹果"),
    "saas": ("saas", "sas"),
    "paas": ("paas", "pas"),
    "iaas": ("iaas", "ias"),
    "nextjs": ("nextjs", "next"),
    "nodejs": ("nodejs", "node"),
    "vuejs": ("vuejs", "vue"),
}


def _get_known_english_vocab() -> set[str]:
    """Lazily load CMUdict + engdict-hot.rep + namedict + built-in tech vocab for OOV pronunciation linting."""
    global _KNOWN_EN_VOCAB_CACHE
    if _KNOWN_EN_VOCAB_CACHE is not None:
        return _KNOWN_EN_VOCAB_CACHE

    gsv_text_dir = VOICE_CLONE_ROOT / "GPT_SoVITS" / "text"
    pkl_p = gsv_text_dir / "engdict_cache.pickle"
    loaded_cmudict = False
    vocab: set[str] = set()
    if pkl_p.is_file():
        try:
            with open(pkl_p, "rb") as pf:
                data = pickle.load(pf)
            if isinstance(data, dict) and data:
                vocab.update(str(k).lower() for k in data.keys())
                loaded_cmudict = True
        except Exception:
            pass
    if not loaded_cmudict:
        _KNOWN_EN_VOCAB_CACHE = set()
        return _KNOWN_EN_VOCAB_CACHE

    vocab.update(w.lower() for w in _LETTER_ACRONYMS)
    vocab.update(_HOT_WHOLE_WORDS)
    vocab.update(w.lower() for w in _PRESERVE_EXACT_CASE)
    hot_p = gsv_text_dir / "engdict-hot.rep"
    if hot_p.is_file():
        try:
            for line in hot_p.read_text(encoding="utf-8", errors="ignore").splitlines():
                parts = line.strip().split()
                if parts:
                    vocab.add(parts[0].lower())
        except Exception:
            pass

    _KNOWN_EN_VOCAB_CACHE = vocab
    return vocab


def _is_known_english_word(word: str, vocab: set[str]) -> bool:
    w = word.lower()
    if not vocab:
        return True
    if w in vocab or (len(word) <= 4 and word.isupper()):
        return True
    if re.match(r"^\d+(?:st|nd|rd|th)$", w):
        return True
    for suf in ("s", "es", "ed", "ing", "er", "ers", "ly", "tion"):
        if len(w) > len(suf) + 2 and w.endswith(suf):
            stem = w[: -len(suf)]
            if stem in vocab or (stem + "e") in vocab:
                return True
            if len(stem) >= 3 and stem[-1] == stem[-2] and stem[:-1] in vocab:
                return True
    return False


def audit_bilingual_prosody(sc_id: str, tts_text: str, disp_text: str) -> list[str]:
    """
    Pre-flight source guard for English OOV words & high-risk CJK-English coarticulation boundaries:
    1. Flags out-of-dictionary foreign names / coined SaaS brands in tts_text before synthesis starts.
    2. Flags CJK-English boundary collisions proven to cause GPT-SoVITS phoneme slurs.
    """
    warns: list[str] = []
    raw = (tts_text or "").strip()
    if not raw or not re.search(r"[A-Za-z]", raw):
        return warns

    vocab = _get_known_english_vocab()
    norm = normalize_tts_text(raw, lang="zh")
    for tok in re.findall(r"[A-Za-z]{3,}", norm):
        if not _is_known_english_word(tok, vocab):
            warns.append(
                f"[OOV English Pronunciation] Scene '{sc_id}' tts_text has out-of-dict word {tok!r} ({raw!r}). "
                f"Write syllable-spaced phonetic English in tts_text (keeping {tok!r} in display_text) or add to engdict-hot.rep."
            )

    # Proven CJK <-> English coarticulation clash checks
    if re.search(r"(?:^|[，,：:；;])\s*[给被]\s*AI(?![A-Za-z])|[给被]\s*AI\s*[配得]", raw, flags=re.IGNORECASE):
        warns.append(
            f"[Coarticulation Risk] Scene '{sc_id}' ({raw!r}): '-ei' character before 'AI' risks slurring into 'DiPay/被I'; "
            f"prefer '帮/让/用/靠 AI' or insert a comma."
        )
    if re.search(r"[连跟按看但]\s*(?:Claude|Cloud|Cursor|Chrome|Prisma|Stripe|Framer|Playwright)\b", raw, flags=re.IGNORECASE):
        warns.append(
            f"[Coarticulation Risk] Scene '{sc_id}' ({raw!r}): alveolar nasal '-n' directly before consonant cluster risks dropping initial cluster; "
            f"prefer open-vowel bridge (e.g. '这支 Claude' / '这套 Cursor')."
        )
    if re.search(r"(?<![A-Za-z])[XS]\s*[上是时事]", raw):
        warns.append(
            f"[Coarticulation Risk] Scene '{sc_id}' ({raw!r}): 'X/S + 上/是/时' risks sibilant assimilation (e.g. 'Exam'); "
            f"prefer 'X 平台 / X 社区'."
        )
    if re.match(r"^(?:Claude|Addy)\s*[\u4e00-\u9fff]", raw):
        warns.append(
            f"[Coarticulation Risk] Scene '{sc_id}' ({raw!r}): bare utterance-initial '{raw.split()[0]}' before CJK risks onset drop; "
            f"add a CJK lead-in word or use 'Anthropic'."
        )
    return warns


def lint_project(proj: dict, strict_sync: bool = False, voice_override: str | None = None) -> list[str]:
    warnings = []
    normalize_project_clauses(proj)
    chapters = proj.get("chapters", [])
    if not chapters:
        raise ValueError("Project JSON must contain non-empty 'chapters' array.")

    reg = load_voice_registry()
    top_voice = voice_override or proj.get("default_voice") or proj.get("voice")
    if top_voice:
        vid, vcfg = resolve_voice_entry(top_voice, reg)
        if not (VOICE_CLONE_ROOT / vcfg.get("gpt_weights", "")).is_file():
            warnings.append(f"[Voice Pending] Default voice '{vid}' weights are not trained yet ({vcfg.get('gpt_weights')}).")

    prev_prim = None
    for c_idx, ch in enumerate(chapters, 1):
        scenes = ch.get("scenes", [])
        if not scenes:
            raise ValueError(f"[Chapter {c_idx}] Must contain non-empty 'scenes' array.")
        if len(scenes) > 12:
            warnings.append(
                f"[Chapter {c_idx}] Has {len(scenes)} scenes (>12). Split into 45-60s chapters for faster incremental rendering."
            )
        for sc in scenes:
            if not sc.get("clauses"):
                raise ValueError(f"Scene '{sc.get('id')}' in Chapter {c_idx} must contain non-empty 'clauses' array.")
            if sc.get("voice"):
                svid, svcfg = resolve_voice_entry(sc.get("voice"), reg)
                if not (VOICE_CLONE_ROOT / svcfg.get("gpt_weights", "")).is_file():
                    warnings.append(f"[Voice Pending] Scene '{sc.get('id')}' uses untrained voice '{svid}'.")
            prim = sc.get("primitive")
            if prim not in VALID_PRIMITIVES:
                raise ValueError(f"Scene '{sc.get('id')}' uses unknown primitive '{prim}'. Valid: {sorted(VALID_PRIMITIVES)}")
            sc_data = sc.get("data") or {}
            sc_mode = sc_data.get("mode")
            deprecated_modes = {
                ("org_tree_radiate", "hierarchy_compare"): "hierarchy_compare mode was removed; use radial org_tree_radiate or convergent_hub_bus.",
                ("pipeline_timeline_flow", "race_timeline"): "race_timeline mode was removed; use domino pipeline_timeline_flow or matrix_compare.",
                ("metaphor_canvas", "no_door_house"): "no_door_house mode was removed; use deep_module_box or vignette_metaphor_stage.",
            }
            if (prim, sc_mode) in deprecated_modes:
                raise ValueError(f"Scene '{sc.get('id')}' uses deleted sub-mode '{sc_mode}' on '{prim}': {deprecated_modes[(prim, sc_mode)]}")
            data_str = json.dumps(sc_data, ensure_ascii=False)
            if EMOJI_RE.search(data_str):
                warnings.append(
                    f"[No-Emoji Policy] Scene '{sc.get('id')}' ({prim}) contains emoji in scene.data. Prefer pure text + code-drawn vector icon keys (e.g. 'bot', 'lock', 'zap', 'scale', 'cog', 'trash', 'alert')."
                )
            if prim == prev_prim:
                warnings.append(f"[Anti-Fatigue] Scene '{sc.get('id')}' repeats adjacent primitive '{prim}'. Consider alternating!")
            prev_prim = prim
            warnings.extend(audit_scene_canvas_copy(str(sc.get("id")), str(prim), sc_data))

            for cl in sc.get("clauses", []):
                disp = cl.get("display_text", "")
                tts = cl.get("tts_text") or disp
                u = count_units(disp)
                if u > 21:
                    warnings.append(f"[Caption Length] Scene '{sc.get('id')}' display_text has {u} units (>21): {disp}")
                if re.search(r"(第\s*3\s*方|(?<!\d)1\s*(?:个|遍|起|人公司|套|次性))", disp):
                    warnings.append(
                        f"[Robotic Numeral] Scene '{sc.get('id')}' display_text uses Arabic digit in Chinese idiom ({disp!r}); prefer 第三方/一个/一遍/一人公司."
                    )
                # Verbatim Sync Guard: check unspoken CJK words in display_text
                disp_cjk = set(re.findall(r"[\u4e00-\u9fff]", disp)) - NUMBER_CHARS
                tts_cjk = set(re.findall(r"[\u4e00-\u9fff]", tts)) - NUMBER_CHARS
                extra_cjk = disp_cjk - tts_cjk
                if extra_cjk:
                    msg = (
                        f"[Subtitle Sync] Scene '{sc.get('id')}' display_text ({disp!r}) contains CJK chars "
                        f"{sorted(extra_cjk)} not in tts_text ({tts!r})."
                    )
                    if strict_sync:
                        raise ValueError(msg)
                    warnings.append(msg)
                warnings.extend(audit_bilingual_prosody(str(sc.get("id")), tts, disp))
    return warnings


def ensure_tts_server() -> None:
    def is_up() -> bool:
        try:
            urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:9880/", method="GET"), timeout=2)
            return True
        except urllib.error.HTTPError:
            return True
        except Exception:
            return False

    if is_up():
        return
    print("[VoiceClone] Starting background GPT-SoVITS service on 127.0.0.1:9880...")
    with open("/tmp/gsv_api.log", "ab") as log_f:
        subprocess.Popen(
            ["/bin/bash", str(VOICE_CLONE_ROOT / "2_start_api.sh")],
            stdout=log_f,
            stderr=log_f,
            start_new_session=True,
        )
    for _ in range(45):
        time.sleep(1.0)
        if is_up():
            print("[VoiceClone] API online!")
            return
    raise RuntimeError("VoiceClone API failed to start on 127.0.0.1:9880. Check /tmp/gsv_api.log")


def onset_safe_trim_48k(raw_wav: Path, out_wav: Path, sr_target: int = 48000) -> float:
    """Preserve 100% of initial unvoiced consonants (-58 dBFS envelope + >=65ms pre-roll + 8ms silent-edge fade)."""
    tmp = out_wav.with_suffix(".tmp48.wav")
    subprocess.run([
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(raw_wav), "-ac", "1", "-ar", str(sr_target), "-c:a", "pcm_s16le", str(tmp)
    ], check=True)
    wav, sr = sf.read(str(tmp), dtype="float32")
    tmp.unlink(missing_ok=True)
    if len(wav) == 0:
        sf.write(str(out_wav), np.zeros(int(0.1 * sr_target), dtype=np.float32), sr_target, subtype="PCM_16")
        return 0.1

    wav = wav - float(np.mean(wav))
    win = max(1, int(0.005 * sr))
    padded = np.pad(np.abs(wav), (0, (-len(wav)) % win))
    active = np.where(padded.reshape(-1, win).max(axis=1) > 0.0012)[0]

    if len(active) > 0:
        on = int(active[0] * win)
        off = min(len(wav), int((active[-1] + 1) * win))
        idx0 = max(0, on - int(0.085 * sr))
        idx1 = min(len(wav), off + int(0.095 * sr))
        clipped = wav[idx0:idx1].copy()
        lead = on - idx0
        if lead < int(0.065 * sr):
            clipped = np.concatenate([np.zeros(int(0.065 * sr) - lead, dtype=np.float32), clipped])
    else:
        clipped = wav.copy()

    fade_n = min(int(0.008 * sr), len(clipped) // 8)
    if fade_n > 1:
        f_curve = 0.5 * (1.0 - np.cos(np.pi * np.arange(fade_n, dtype=np.float32) / fade_n))
        clipped[:fade_n] *= f_curve
        clipped[-fade_n:] *= f_curve[::-1]

    sf.write(str(out_wav), clipped, sr, subtype="PCM_16")
    return len(clipped) / float(sr)


def _has_punct_between_tokens(ref_text: str, chars: list[dict]) -> list[bool]:
    """Return bool flags indicating whether pause punctuation exists in ref_text between chars[i] and chars[i+1]."""
    n = len(chars)
    if n < 2 or not ref_text:
        return [False] * max(0, n - 1)
    low_ref = ref_text.lower()
    spans: list[tuple[int, int]] = []
    pos = 0
    for c in chars:
        tok = str(c.get("text", "")).strip().lower()
        if not tok:
            spans.append((pos, pos))
            continue
        idx = low_ref.find(tok, pos)
        if idx == -1 and len(tok) > 0:
            idx = low_ref.find(tok[0], pos)
            if idx != -1:
                spans.append((idx, idx + 1))
                pos = idx + 1
                continue
        if idx == -1:
            spans.append((pos, pos))
        else:
            spans.append((idx, idx + len(tok)))
            pos = idx + len(tok)
    flags: list[bool] = []
    for i in range(n - 1):
        mid = ref_text[spans[i][1] : spans[i + 1][0]] if spans[i + 1][0] >= spans[i][1] else ""
        flags.append(bool(re.search(r"[，,、：:；;—…]", mid)))
    return flags


def compact_intra_clause_silences(
    wav: np.ndarray,
    sr: int,
    chars: list[dict],
    ref_text: str = "",
) -> tuple[np.ndarray, list[dict]]:
    """
    Surgically compact unnatural GPT-SoVITS dead-silence stalls inside a clause
    (especially at CJK <-> English boundaries like '第一波 [2.08s] AI' or '两年 [1.04s] AI')
    while preserving 100% of unaligned active speech (e.g. '%' spoken as '百分之'), vowel tails,
    and consonant pre-rolls via 5ms envelope scanning + 10ms cosine crossfade.
    """
    if len(wav) == 0 or len(chars) < 2:
        return wav, chars

    punct_flags = _has_punct_between_tokens(ref_text, chars)
    win = max(1, int(0.005 * sr))
    xfade_n = max(4, int(0.010 * sr))

    cur_wav = wav.copy()
    cur_chars = [dict(c) for c in chars]

    for i in range(len(cur_chars) - 1):
        t0 = float(cur_chars[i]["end"])
        t1 = float(cur_chars[i + 1]["start"])
        gap = t1 - t0
        has_punct = punct_flags[i] if i < len(punct_flags) else False
        max_allowed_gap = 0.28 if has_punct else 0.14
        target_keep_sil = 0.14 if has_punct else 0.025
        if gap <= max_allowed_gap:
            continue

        scan_lo = max(0.0, max(float(cur_chars[i]["start"]) + 0.040, t0 - 0.020))
        scan_hi = min(len(cur_wav) / float(sr), min(float(cur_chars[i + 1]["end"]) - 0.040, t1 + 0.020))
        if scan_hi <= scan_lo:
            scan_lo, scan_hi = max(0.0, t0), min(len(cur_wav) / float(sr), t1)
        s_lo = int(round(scan_lo * sr))
        s_hi = int(round(scan_hi * sr))
        if s_hi - s_lo < win * 8:
            continue

        seg = np.abs(cur_wav[s_lo:s_hi])
        n_w = len(seg) // win
        if n_w < 6:
            continue
        w_peaks = seg[: n_w * win].reshape(n_w, win).max(axis=1)
        is_sil = w_peaks < 0.0065  # ~ -43.7 dBFS: true dead silence only

        best_a = best_b = cur_a = 0
        in_run = False
        for w_i, val in enumerate(is_sil):
            if val and not in_run:
                cur_a = w_i
                in_run = True
            elif not val and in_run:
                if (w_i - cur_a) > (best_b - best_a):
                    best_a, best_b = cur_a, w_i
                in_run = False
        if in_run and (n_w - cur_a) > (best_b - best_a):
            best_a, best_b = cur_a, n_w

        sil_start_sec = scan_lo + (best_a * win) / float(sr) + 0.028
        sil_end_sec = scan_lo + (best_b * win) / float(sr) - 0.024
        pure_sil_sec = sil_end_sec - sil_start_sec
        if pure_sil_sec <= target_keep_sil + 0.035:
            continue

        half_keep = 0.5 * target_keep_sil
        ia = int(round((sil_start_sec + half_keep) * sr))
        ib = int(round((sil_end_sec - half_keep) * sr))
        if ib - ia <= xfade_n * 2 or ia < xfade_n or ib + xfade_n >= len(cur_wav):
            continue

        alpha = 0.5 * (1.0 - np.cos(np.pi * np.linspace(0.0, 1.0, xfade_n, dtype=np.float32)))
        blended = cur_wav[ia - xfade_n : ia] * (1.0 - alpha) + cur_wav[ib - xfade_n : ib] * alpha
        new_wav = np.concatenate([cur_wav[: ia - xfade_n], blended, cur_wav[ib:]])
        removed_sec = (len(cur_wav) - len(new_wav)) / float(sr)
        cur_wav = new_wav
        new_dur = len(cur_wav) / float(sr)

        for k in range(i + 1, len(cur_chars)):
            cur_chars[k]["start"] = round(max(0.0, min(new_dur, float(cur_chars[k]["start"]) - removed_sec)), 3)
            cur_chars[k]["end"] = round(max(cur_chars[k]["start"], min(new_dur, float(cur_chars[k]["end"]) - removed_sec)), 3)

    return cur_wav, cur_chars


def _max_silent_mid_gap(wav_arr: np.ndarray, sr: int, chars: list[dict], expected_text: str = "") -> tuple[float, str]:
    """Measure the largest true silent (RMS < 0.012) non-punctuation gap inside a clause."""
    if len(wav_arr) == 0 or len(chars) < 2:
        return 0.0, ""
    punct_flags = _has_punct_between_tokens(expected_text, chars)
    worst_gap = 0.0
    worst_tok = ""
    for m_i in range(len(chars) - 1):
        if m_i < len(punct_flags) and punct_flags[m_i]:
            continue
        tok_cur = str(chars[m_i].get("text", "")).strip()
        if tok_cur in {"", "，", ",", "、", "：", ":", "；", ";"}:
            continue
        t0 = float(chars[m_i]["end"])
        t1 = float(chars[m_i + 1]["start"])
        gap = t1 - t0
        if gap <= 0.16:
            continue
        seg = wav_arr[max(0, int(t0 * sr)) : min(len(wav_arr), int(t1 * sr))]
        seg_rms = float(np.sqrt(np.mean(seg ** 2))) if len(seg) > 32 else 0.0
        if seg_rms < 0.012 and gap > worst_gap:
            worst_gap = gap
            worst_tok = tok_cur
    return worst_gap, worst_tok


def _verify_english_tokens_in_asr(expected_text: str, heard_text: str) -> tuple[bool, list[str]]:
    """
    Verify that English words in expected_text were genuinely articulated and recognized by Whisper ASR
    (preventing 'Claude' -> '他', '给 AI 配' -> 'DiPay', 'Agent' -> '一整', '在 X 上' -> 'Exam' from slipping past unit-count checks).
    """
    if not expected_text or not re.search(r"[A-Za-z]", expected_text):
        return True, []

    # Skip intentional multi-syllable phonetic respelling runs (3+ consecutive short 1-4 char non-acronym syllables, e.g. 'Add dee Oz mah ni')
    masked_expected = re.sub(
        r"(?<![A-Za-z])(?:[A-Z]?[a-z]{1,3}\s+){2,}[A-Z]?[a-z]{1,3}(?![A-Za-z])",
        " ",
        expected_text,
    )
    raw_en_tokens = re.findall(r"[A-Za-z]+", masked_expected)
    if not raw_en_tokens:
        return True, []

    heard_low = (heard_text or "").lower()
    heard_words = re.findall(r"[a-z0-9]+", heard_low)
    heard_joined = "".join(heard_words)
    bigram_words = [heard_words[i] + heard_words[i + 1] for i in range(len(heard_words) - 1)]

    missing: list[str] = []
    for tok in raw_en_tokens:
        tl = tok.lower()
        if tl in {"st", "nd", "rd", "th", "dot"}:
            continue
        # 1. Special exact/prefix guard for 'AI' (allow 'ai'/'aii'/'ait', reject 'dipay'/'i'/empty)
        if tl == "ai":
            if any((w in {"ai", "aii", "ais"} or (w.startswith("ai") and len(w) <= 4)) for w in heard_words):
                continue
            missing.append(tok)
            continue
        # 2. Single-letter tokens like 'X' (must appear as standalone 1-2 char token, rejecting 'exam')
        if len(tl) == 1:
            if any((w == tl or (w.startswith(tl) and len(w) <= 2)) for w in heard_words):
                continue
            missing.append(tok)
            continue
        # 3. Known bilingual Whisper homophones / Chinese equivalents
        aliases = _WHISPER_EN_EQUIVALENTS.get(tl, (tl,))
        if any((al in heard_low or al in heard_joined) for al in aliases):
            continue
        # 4. Short 2-3 letter acronyms (API, SDK, CLI, MCP, PR, UI)
        if len(tl) <= 3:
            if tl in heard_joined:
                continue
            missing.append(tok)
            continue
        # 5. Multi-letter English words: fuzzy match against ASR tokens & bigrams to tolerate minor Whisper spelling variance
        best_sim = max(
            (difflib.SequenceMatcher(None, tl, cand).ratio() for cand in (heard_words + bigram_words)),
            default=0.0,
        )
        if best_sim >= 0.72:
            continue
        missing.append(tok)

    return len(missing) == 0, missing


def _num_str_to_zh_approx(num_str: str) -> str:
    """Convert Arabic number string (e.g. '62', '3.2', '1000') to spoken Chinese syllables for fair ASR unit comparison."""
    digs = "零一二三四五六七八九"
    if "." in num_str:
        a, b = num_str.split(".", 1)
        return _num_str_to_zh_approx(a) + "点" + "".join(digs[int(ch)] for ch in b if ch.isdigit())
    if not num_str.isdigit():
        return num_str
    v = int(num_str)
    if v < 10:
        return digs[v]
    if v < 100:
        tens, ones = divmod(v, 10)
        t_part = "十" if tens == 1 else f"{digs[tens]}十"
        return t_part + (digs[ones] if ones else "")
    if v < 1000:
        h, rem = divmod(v, 100)
        if rem == 0:
            return f"{digs[h]}百"
        if rem < 10:
            return f"{digs[h]}百零{digs[rem]}"
        return f"{digs[h]}百{_num_str_to_zh_approx(str(rem))}"
    if v < 10000:
        th, rem = divmod(v, 1000)
        if rem == 0:
            return f"{digs[th]}千"
        if rem < 100:
            return f"{digs[th]}千零{_num_str_to_zh_approx(str(rem))}"
        return f"{digs[th]}千{_num_str_to_zh_approx(str(rem))}"
    return "".join(digs[int(ch)] for ch in num_str)


def _count_asr_spoken_units(s: str) -> int:
    """Count spoken syllables fairly when Whisper formats '百分之六十二' as '62%' or '一千美元' as '$1,000'."""
    t = re.sub(r"(\d+(?:\.\d+)?)\s*%", lambda m: f"百分之{_num_str_to_zh_approx(m.group(1))}", str(s or ""))
    t = normalize_tts_text(t, lang="zh")
    t = re.sub(r"(?<![A-Za-z])\d+(?:\.\d+)?(?![A-Za-z])", lambda m: _num_str_to_zh_approx(m.group(0)), t)
    return count_units(t)


def is_healthy_clause_audio(
    wav_arr: np.ndarray,
    sr: int,
    chars: list,
    n_units: int,
    asr_engine=None,
    expected_text: str = "",
) -> tuple[bool, str]:
    """
    Detect stochastic GPT-SoVITS attention collapse / silent output / early EOS truncation / mid-word stalls / skipped words / English slurs.
    """
    if len(wav_arr) == 0:
        return False, "empty_waveform"
    dur = len(wav_arr) / float(sr)
    rms = float(np.sqrt(np.mean(wav_arr ** 2)))
    peak = float(np.max(np.abs(wav_arr)))
    min_expected_dur = max(0.50, n_units * 0.088)
    if rms < 0.018 or peak < 0.12:
        return False, f"silent_collapse(rms={rms:.4f},peak={peak:.4f})"
    if dur < min_expected_dur:
        return False, f"early_eos_truncation(dur={dur:.3f}s<min={min_expected_dur:.3f}s,units={n_units})"
    if len(chars) >= 4:
        nonzero = sum(1 for c in chars if (float(c["end"]) - float(c["start"])) > 0.005)
        if len(chars) >= 6 and nonzero < len(chars) * 0.35:
            return False, f"aligner_timestamp_collapse(nonzero={nonzero}/{len(chars)})"
        worst_gap, worst_tok = _max_silent_mid_gap(wav_arr, sr, chars, expected_text=expected_text)
        if worst_gap > 0.24:
            return False, f"mid_clause_stall(gap={worst_gap:.2f}s after {worst_tok!r})"

    has_en = bool(expected_text and re.search(r"[A-Za-z]", expected_text))
    if asr_engine is not None and expected_text and (n_units >= 5 or has_en):
        tmp_chk = Path(f"/tmp/vstudio_asr_chk_{os.getpid()}.wav")
        try:
            sf.write(str(tmp_chk), wav_arr, sr, subtype="PCM_16")
            asr_res = asr_engine.transcribe(str(tmp_chk))
            heard_str = asr_res.text or ""
            exp_spoken_u = max(n_units, _count_asr_spoken_units(expected_text))
            heard_spoken_u = max(count_units(heard_str), _count_asr_spoken_units(heard_str))
            asr_reasons: list[str] = []
            if exp_spoken_u >= 5 and heard_spoken_u < max(3, int(round(exp_spoken_u * 0.78))):
                asr_reasons.append(f"asr_word_drop(heard={heard_spoken_u}/{exp_spoken_u}: {heard_str!r})")
            if has_en:
                en_ok, missed_en = _verify_english_tokens_in_asr(expected_text, heard_str)
                if not en_ok:
                    asr_reasons.append(f"en_mispronounced(missed={missed_en}, heard={heard_str.strip()!r})")
            if asr_reasons:
                return False, "+".join(asr_reasons)
        except Exception:
            pass
        finally:
            tmp_chk.unlink(missing_ok=True)
    return True, "ok"


PODCAST_MASTER_AF = (
    "highpass=f=75,"
    "equalizer=f=175:t=q:w=1.1:g=1.3,"
    "equalizer=f=6400:t=q:w=2.0:g=-2.2,"
    "acompressor=threshold=-20dB:ratio=2.6:attack=12:release=140:makeup=1.8,"
    "loudnorm=I=-16.5:TP=-1.0:LRA=3.5"
)

KINETIC_SFX_PRIMITIVES = {
    "chapter_card",
    "synergy_puzzle_pair",
    "before_after_transformer",
    "focus_hud_demo",
    "spotlight_window_tour",
}


def compute_semantic_pause_ms(
    tts_txt: str,
    next_tts_txt: str | None,
    is_scene_end: bool,
    is_chapter_end: bool,
    scene_pause_override: int | None = None,
    chapter_tail_override: int | None = None,
    multi_chapter: bool = True,
) -> int:
    """
    Forensic 3-Tier Semantic Breath & Suspense Pause Engine:
    - Accounts for ~55ms trailing safety margin inside each sliced clause WAV:
      * L1 Intra-thought continuation (comma / enjambment): ~150ms silence -> ~205ms true acoustic breath
      * L2 Full statement / scene transition (period / exclamation): ~475ms silence -> ~530ms true reset
      * L3 Rhetorical question or contrast pivot ('但'/'不過'/'最關鍵'): ~690-820ms silence -> ~750-875ms suspense!
    """
    s = tts_txt.strip()
    jitter = (int(sha256_str(s)[:4], 16) % 31) - 15  # deterministic +-15ms human micro-variance

    if is_chapter_end:
        if chapter_tail_override is not None:
            return int(chapter_tail_override)
        return max(340, (620 if multi_chapter else 380) + jitter)

    is_question = bool(
        re.search(r"[？?]|[吗嗎][。！]?$|呢[。！]?$|[为為][什甚][么麼]|怎[么麼]|到底|什[么麼]", s)
    )
    next_is_contrast = bool(
        next_tts_txt
        and re.match(
            r"^\s*(但|不[过過]|然而|[结結]果|偏偏|[关關][键鍵]是|最[关關][键鍵]|[问問][题題]是|反[过過][来來])",
            next_tts_txt,
        )
    )
    ends_full_stop = s.endswith(("。", "！", "；", ".", "!", ";"))

    if is_scene_end:
        if scene_pause_override is not None:
            return int(scene_pause_override)
        if is_question:
            return max(520, 760 + jitter)
        if next_is_contrast:
            return max(460, 620 + jitter)
        return max(380, 485 + jitter)

    # Intra-scene boundary between clauses
    if is_question:
        return max(520, 690 + jitter)
    if ends_full_stop:
        return max(380, 465 + jitter)
    if next_is_contrast:
        return max(240, 310 + jitter)
    # Continuation comma / short breath
    return max(120, 152 + (jitter // 2))


def _bilingual_preset_guard(preset: str | None, text: str, vcfg: dict | None = None) -> str | None:
    """When pure-Chinese 'zh' preset encounters ASCII terms, route to 'chat' (if configured) or 'mix'."""
    p = (preset or "").strip()
    if p == "zh" and re.search(r"[A-Za-z]", text):
        presets = (vcfg or {}).get("presets", {})
        return "chat" if "chat" in presets else "mix"
    return p or None


def _join_group_clauses(norm_list: list[str], resolved_lang: str = "zh") -> str:
    """Join multi-clause scene text while preserving internal '？'/'。'/'！' contours for RoBERTa + AR GPT."""
    sep = ", " if resolved_lang == "en" else "，"
    eos = "." if resolved_lang == "en" else "。"
    pieces: list[str] = []
    for raw_s in norm_list:
        s = raw_s.strip()
        if not s:
            continue
        if s.endswith(("，", "。", "？", "！", "；", "：", ",", ".", "?", "!", ";", ":")):
            pieces.append(s + (" " if resolved_lang == "en" else ""))
        else:
            pieces.append(s + sep)
    joined = "".join(pieces).strip()
    if not joined:
        return eos
    if not joined.endswith(("。", "！", "？", ".", "!", "?")):
        joined = joined.rstrip("，,、；;：: ") + eos
    return joined


def _clause_has_bilingual_en(text: str, resolved_p: str | None) -> bool:
    """True when a Chinese-base clause contains English words that benefit from isolated AR attention & token-level ASR guard."""
    if (resolved_p or "") == "en":
        return False
    return bool(re.search(r"[A-Za-z]", normalize_tts_text(text, lang="zh")))


def _plan_scene_clause_groups(
    clauses_in: list[dict],
    sc_voice: str,
    preset: str | None,
    reg: dict | None = None,
    voice_override: str | None = None,
    enable_group_tts: bool = True,
    max_group_clauses: int = 5,
    max_group_units: int = 88,
) -> list[tuple[list[int], list[str], str, str | None]]:
    """
    Smart Hybrid Clause Grouping:
    - Pure-Chinese contiguous clauses sharing (voice, effective_preset) group into coherent scene-level AR passes
      (up to max_group_clauses / max_group_units) for smooth podcast prosody.
    - Bilingual CJK+English clauses automatically isolate into single-clause passes (`synth_and_align_clause`)
      while keeping trailing comma contours intact, preventing multi-switch AR attention drift, boundary word clipping,
      and enabling per-clause token-level English Whisper verification + multi-seed retry!
    """
    clauses_in = [normalize_clause_entry(c) for c in clauses_in]
    out: list[tuple[list[int], list[str], str, str | None]] = []
    n = len(clauses_in)
    idx_c = 0
    while idx_c < n:
        cl0 = clauses_in[idx_c]
        v0 = voice_override or cl0.get("voice") or sc_voice
        _, vcfg0 = resolve_voice_entry(v0, reg)
        t0 = (cl0.get("tts_text") or cl0["display_text"]).strip()
        raw_p0 = cl0.get("preset") or preset or vcfg0.get("default_preset") or "chat"
        p0 = _bilingual_preset_guard(raw_p0, t0, vcfg0)
        u0 = count_units(t0)

        if not enable_group_tts or idx_c + 1 >= n or u0 > max_group_units or _clause_has_bilingual_en(t0, p0):
            out.append(([idx_c], [t0], v0, p0))
            idx_c += 1
            continue

        grp_indices = [idx_c]
        grp_texts = [t0]
        grp_units = u0
        j = idx_c + 1
        while j < n and len(grp_indices) < max_group_clauses:
            clj = clauses_in[j]
            vj = voice_override or clj.get("voice") or sc_voice
            _, vcfgj = resolve_voice_entry(vj, reg)
            tj = (clj.get("tts_text") or clj["display_text"]).strip()
            raw_pj = clj.get("preset") or preset or vcfgj.get("default_preset") or "chat"
            pj = _bilingual_preset_guard(raw_pj, tj, vcfgj)
            uj = count_units(tj)
            if vj != v0 or pj != p0 or (grp_units + uj) > max_group_units or _clause_has_bilingual_en(tj, pj):
                break
            grp_indices.append(j)
            grp_texts.append(tj)
            grp_units += uj
            j += 1
            # On very long 6-8 clause scenes, prefer splitting cleanly right after a full sentence once >= 52 units
            if grp_units >= 52 and (n - j) >= 2 and tj.endswith(("。", "！", "？", ".", "!", "?")):
                break

        out.append((grp_indices, grp_texts, v0, p0))
        idx_c = grp_indices[-1] + 1
    return out


def synth_and_align_clause(
    tts_text: str,
    preset: str | None,
    speed: float,
    cache_dir: Path,
    aligner,
    voice: str | None = None,
    reg: dict | None = None,
    asr_engine=None,
) -> tuple[Path, float, list, str, str]:
    """
    Aligner-Guided + Acoustic-Bounded Exact Trim & Timestamping (v8 Seeded + Tail-Safe + ASR Guard):
    """
    _, vcfg_pre = resolve_voice_entry(voice, reg)
    req_preset = _bilingual_preset_guard(preset, tts_text, vcfg_pre)
    vid, vcfg, eff_preset, ref_wav_init, _, _ = resolve_voice_preset(voice, req_preset, reg)
    resolved_lang_init = "en" if eff_preset == "en" else "zh"
    clean_tts = normalize_tts_text(tts_text, lang=resolved_lang_init)
    aux_refs = resolve_voice_aux_refs(vcfg)
    aux_sig = ",".join(Path(p).name for p in aux_refs)
    weight_sig = f"{vid}|{vcfg.get('gpt_weights', '')}|{vcfg.get('sovits_weights', '')}|{Path(ref_wav_init).name}|{aux_sig}"
    key = sha256_str(f"v8_seeded_clause|{weight_sig}|{eff_preset}|{speed:.3f}|{clean_tts}")
    wav_cache = cache_dir / f"clause_{key}.wav"
    json_cache = cache_dir / f"clause_{key}.json"
    n_units = max(1, count_units(clean_tts))
    sr = 48000

    if wav_cache.exists() and json_cache.exists():
        try:
            meta = json.loads(json_cache.read_text(encoding="utf-8"))
            cached_wav, cached_sr = sf.read(str(wav_cache), dtype="float32")
            ok, reason = is_healthy_clause_audio(cached_wav, cached_sr, meta.get("chars", []), n_units, expected_text=clean_tts)
            if ok:
                return wav_cache, float(meta["duration"]), meta["chars"], vid, eff_preset
            print(f"[VoiceClone Guard] Purging unhealthy cached clause ({reason}): {clean_tts}")
        except Exception:
            pass
        wav_cache.unlink(missing_ok=True)
        json_cache.unlink(missing_ok=True)

    if hasattr(aligner, "ensure_ready"):
        aligner.ensure_ready()
    aligner_obj = aligner.get_aligner() if hasattr(aligner, "get_aligner") else aligner
    asr_obj = asr_engine.get_asr_guard() if hasattr(asr_engine, "get_asr_guard") else asr_engine

    ensure_voice_weights_on_server(vid, vcfg)

    eos_punct = "." if eff_preset == "en" else "。"
    punct_text = clean_tts.rstrip("，,；; ") + ("" if clean_tts.rstrip().endswith(("。", "！", "？", ".", "!", "?")) else eos_punct)
    retry_configs = [
        {"preset": eff_preset, "temp": 0.72, "top_p": 0.86, "top_k": 14, "split": "cut0", "parallel": False, "text": clean_tts},
        {"preset": eff_preset, "temp": 0.68, "top_p": 0.84, "top_k": 12, "split": "cut0", "parallel": False, "text": punct_text},
        {"preset": eff_preset, "temp": 0.76, "top_p": 0.88, "top_k": 16, "split": "cut0", "parallel": False, "text": punct_text},
        {"preset": eff_preset, "temp": 0.64, "top_p": 0.82, "top_k": 12, "split": "cut5", "parallel": False, "text": punct_text},
    ]
    # Layer 4 Fallback: if a bilingual CJK+English clause still slurs English under pure-Mandarin 'chat' ref,
    # automatically try bilingual 'mix' reference prompt on that single clause before accepting best-of-N!
    if resolved_lang_init == "zh" and eff_preset != "mix" and "mix" in (vcfg.get("presets") or {}) and re.search(r"[A-Za-z]", clean_tts):
        retry_configs.append(
            {"preset": "mix", "temp": 0.68, "top_p": 0.85, "top_k": 14, "split": "cut0", "parallel": False, "text": punct_text}
        )

    clipped = np.zeros(int(0.5 * sr), dtype=np.float32)
    chars = []
    best_candidate: tuple[float, np.ndarray, list[dict]] | None = None

    for attempt_idx, cfg in enumerate(retry_configs, 1):
        _, _, cur_preset, ref_wav, ref_txt, ref_lang = resolve_voice_preset(vid, cfg["preset"], reg)
        if not os.path.isfile(ref_wav):
            raise FileNotFoundError(
                f"Reference audio for voice '{vid}' preset '{cur_preset}' does not exist: {ref_wav}"
            )
        resolved_lang = "en" if cur_preset == "en" else "zh"
        payload = {
            "text": cfg["text"],
            "text_lang": resolved_lang,
            "ref_audio_path": ref_wav,
            "aux_ref_audio_paths": aux_refs,
            "prompt_text": ref_txt,
            "prompt_lang": ref_lang,
            "top_k": cfg["top_k"],
            "top_p": cfg["top_p"],
            "temperature": cfg["temp"],
            "text_split_method": cfg["split"],
            "batch_size": 1,
            "speed_factor": speed,
            "fragment_interval": 0.07,
            "seed": 42 + attempt_idx - 1,
            "parallel_infer": cfg["parallel"],
            "repetition_penalty": 1.35,
            "media_type": "wav",
            "streaming_mode": False,
        }
        raw_tmp = cache_dir / f"raw_{key}.wav"
        pcm48_tmp = cache_dir / f"pcm48_{key}.wav"
        req = urllib.request.Request(
            "http://127.0.0.1:9880/tts",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=180) as resp:
            raw_tmp.write_bytes(resp.read())

        subprocess.run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(raw_tmp), "-ac", "1", "-ar", str(sr), "-c:a", "pcm_s16le", str(pcm48_tmp)
        ], check=True)
        raw_tmp.unlink(missing_ok=True)

        wav, _ = sf.read(str(pcm48_tmp), dtype="float32")
        wav = wav - float(np.mean(wav)) if len(wav) else np.zeros(int(0.1 * sr), dtype=np.float32)

        align_lang = "English" if cur_preset == "en" else "Chinese"
        res = aligner_obj.align(pcm48_tmp, clean_tts, language=align_lang)
        pcm48_tmp.unlink(missing_ok=True)
        raw_segs = res.segments or []

        win = max(1, int(0.005 * sr))
        padded = np.pad(np.abs(wav), (0, (-len(wav)) % win))
        # -53 dBFS (0.0022) preserves soft falling-tone sentence-ending vowels/nasals (e.g. '穿', '计', '阅')
        active_wins = np.where(padded.reshape(-1, win).max(axis=1) > 0.0022)[0]
        ac_on_sec = float(active_wins[0] * win) / sr if len(active_wins) > 0 else 0.0
        ac_off_sec = float(min(len(wav), (active_wins[-1] + 1) * win)) / sr if len(active_wins) > 0 else (len(wav) / float(sr))

        if raw_segs:
            first_st = float(raw_segs[0]["start"])
            last_ed = float(raw_segs[-1]["end"])
            eff_start = min(first_st, ac_on_sec) if len(active_wins) > 0 else first_st
            eff_end = max(last_ed, ac_off_sec) if len(active_wins) > 0 else last_ed
            cut_start_sec = max(0.0, eff_start - 0.055)
            cut_end_sec = min(len(wav) / float(sr), eff_end + 0.095)
            i0 = int(round(cut_start_sec * sr))
            i1 = max(i0 + 1, int(round(cut_end_sec * sr)))
            clipped = wav[i0:i1].copy()
            extra_pre_sec = 0.0
            if (eff_start - cut_start_sec) < 0.045:
                extra_pre_sec = 0.045 - (eff_start - cut_start_sec)
                clipped = np.concatenate([np.zeros(int(round(extra_pre_sec * sr)), dtype=np.float32), clipped])

            fade_in_n = min(int(0.008 * sr), len(clipped) // 8)
            fade_out_n = min(int(0.016 * sr), len(clipped) // 6)
            if fade_in_n > 1:
                clipped[:fade_in_n] *= 0.5 * (1.0 - np.cos(np.pi * np.arange(fade_in_n, dtype=np.float32) / fade_in_n))
            if fade_out_n > 1:
                clipped[-fade_out_n:] *= (0.5 * (1.0 - np.cos(np.pi * np.arange(fade_out_n, dtype=np.float32) / fade_out_n)))[::-1]

            clip_dur = round(len(clipped) / float(sr), 3)
            chars = [
                {
                    "text": s["text"],
                    "start": round(max(0.0, min(clip_dur, float(s["start"]) - cut_start_sec + extra_pre_sec)), 3),
                    "end": round(max(0.0, min(clip_dur, float(s["end"]) - cut_start_sec + extra_pre_sec)), 3),
                }
                for s in raw_segs
            ]
            if chars and chars[-1]["end"] < clip_dur - 0.22:
                chars[-1]["end"] = round(max(chars[-1]["start"] + 0.08, clip_dur - 0.06), 3)
            clipped, chars = compact_intra_clause_silences(clipped, sr, chars, ref_text=clean_tts)
        else:
            clipped = wav.copy()
            chars = []

        ok, reason = is_healthy_clause_audio(clipped, sr, chars, n_units, asr_engine=asr_obj, expected_text=clean_tts)
        worst_gap, _ = _max_silent_mid_gap(clipped, sr, chars, expected_text=clean_tts)
        reason_pen = 0.0
        if not ok:
            if "word_drop" in reason or "collapse" in reason or "truncation" in reason:
                reason_pen += 5.0
            if "en_mispronounced" in reason:
                reason_pen += 3.5
            if reason_pen == 0.0:
                reason_pen = 1.0
        penalty = worst_gap + reason_pen
        if best_candidate is None or penalty < best_candidate[0]:
            best_candidate = (penalty, clipped.copy(), [dict(c) for c in chars])
        if ok:
            if attempt_idx > 1:
                print(f"[VoiceClone Guard] Retry #{attempt_idx} succeeded for: {clean_tts} (dur={len(clipped)/sr:.2f}s)")
            break
        print(f"[VoiceClone Guard] Attempt #{attempt_idx} unhealthy ({reason}) for '{clean_tts}' -> retrying...")
    else:
        if best_candidate is not None:
            clipped, chars = best_candidate[1], best_candidate[2]
            print(f"[VoiceClone Guard] Selected best-of-N candidate (penalty={best_candidate[0]:.2f}) for '{clean_tts}'")

    clipped = normalize_clause_rms(clipped, target_rms=0.085)
    sf.write(str(wav_cache), clipped, sr, subtype="PCM_16")
    dur = round(len(clipped) / float(sr), 3)
    json_cache.write_text(
        json.dumps({"duration": dur, "chars": chars, "voice": vid, "preset": eff_preset}, ensure_ascii=False),
        encoding="utf-8",
    )
    return wav_cache, dur, chars, vid, eff_preset


def synth_and_align_group(
    raw_texts: list[str],
    preset: str | None,
    speed: float,
    cache_dir: Path,
    aligner,
    voice: str | None = None,
    reg: dict | None = None,
    asr_engine=None,
) -> list[tuple[Path, float, list, str, str]] | None:
    """
    Scene-Level Coherent Prosody Synthesis ('cut0' Single-Pass AR Trajectory):
    Synthesizes 2-5 contiguous scene clauses (preserving '，', '？', '。' contours) in ONE seeded GPT-SoVITS
    pass so RoBERTa + AR GPT keep a continuous, natural vocal trajectory across sentences without abrupt pitch
    steps, then slices clean per-clause WAVs via Qwen3-ForcedAligner + 5ms minimum-RMS valley detection.
    """
    if len(raw_texts) < 2:
        return None
    _, vcfg_pre = resolve_voice_entry(voice, reg)
    req_preset = _bilingual_preset_guard(preset, " ".join(raw_texts), vcfg_pre)
    vid, vcfg, eff_preset, ref_wav, ref_txt, ref_lang = resolve_voice_preset(voice, req_preset, reg)
    if not os.path.isfile(ref_wav):
        return None
    resolved_lang = "en" if eff_preset == "en" else "zh"
    norm_list = [normalize_tts_text(t, lang=resolved_lang) for t in raw_texts]
    stripped = [t.rstrip("，,、；; ") for t in norm_list]
    joined = _join_group_clauses(norm_list, resolved_lang=resolved_lang)

    aux_refs = resolve_voice_aux_refs(vcfg)
    aux_sig = ",".join(Path(p).name for p in aux_refs)
    weight_sig = f"{vid}|{vcfg.get('gpt_weights', '')}|{vcfg.get('sovits_weights', '')}|{Path(ref_wav).name}|{aux_sig}"
    g_key = sha256_str(f"v8_coherent_scene_group|{weight_sig}|{eff_preset}|{speed:.3f}|{'||'.join(norm_list)}")
    g_meta_path = cache_dir / f"group_{g_key}.json"
    sr = 48000

    if g_meta_path.exists():
        try:
            g_meta = json.loads(g_meta_path.read_text(encoding="utf-8"))
            out_cached = []
            for idx, item in enumerate(g_meta["items"]):
                wp = cache_dir / item["wav_name"]
                if not wp.exists():
                    out_cached = []
                    break
                cw, csr = sf.read(str(wp), dtype="float32")
                ok_g, _ = is_healthy_clause_audio(cw, csr, item["chars"], max(1, count_units(norm_list[idx])), expected_text=norm_list[idx])
                if not ok_g:
                    out_cached = []
                    break
                out_cached.append((wp, float(item["duration"]), item["chars"], vid, eff_preset))
            if len(out_cached) == len(raw_texts):
                return out_cached
        except Exception:
            pass

    if hasattr(aligner, "ensure_ready"):
        aligner.ensure_ready()
    aligner_obj = aligner.get_aligner() if hasattr(aligner, "get_aligner") else aligner
    asr_obj = asr_engine.get_asr_guard() if hasattr(asr_engine, "get_asr_guard") else asr_engine

    ensure_voice_weights_on_server(vid, vcfg)
    payload = {
        "text": joined,
        "text_lang": resolved_lang,
        "ref_audio_path": ref_wav,
        "aux_ref_audio_paths": aux_refs,
        "prompt_text": ref_txt,
        "prompt_lang": ref_lang,
        "top_k": 14,
        "top_p": 0.86,
        "temperature": 0.68,
        "text_split_method": "cut0",
        "batch_size": 1,
        "speed_factor": speed,
        "fragment_interval": 0.07,
        "seed": 42,
        "parallel_infer": False,
        "repetition_penalty": 1.35,
        "media_type": "wav",
        "streaming_mode": False,
    }
    raw_tmp = cache_dir / f"raw_grp_{g_key}.wav"
    pcm48_tmp = cache_dir / f"pcm48_grp_{g_key}.wav"
    try:
        req = urllib.request.Request(
            "http://127.0.0.1:9880/tts",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=180) as resp:
            raw_tmp.write_bytes(resp.read())
        subprocess.run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(raw_tmp), "-ac", "1", "-ar", str(sr), "-c:a", "pcm_s16le", str(pcm48_tmp)
        ], check=True)
        raw_tmp.unlink(missing_ok=True)
        wav, _ = sf.read(str(pcm48_tmp), dtype="float32")
        if len(wav) < int(0.6 * sr):
            pcm48_tmp.unlink(missing_ok=True)
            return None
        wav = normalize_clause_rms(wav - float(np.mean(wav)), target_rms=0.085)

        align_lang = "English" if eff_preset == "en" else "Chinese"
        res = aligner_obj.align(pcm48_tmp, joined, language=align_lang)
        pcm48_tmp.unlink(missing_ok=True)
        raw_segs = res.segments or []
        if len(raw_segs) < len(norm_list) * 2:
            return None

        # Partition aligned segments across norm_list proportionally by spoken char count
        target_counts = [max(1, len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", s))) for s in stripped]
        seg_weights = [max(1, len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", str(sg.get("text", ""))))) for sg in raw_segs]
        if abs(sum(seg_weights) - sum(target_counts)) > max(4, int(0.25 * sum(target_counts))):
            return None

        buckets: list[list[dict]] = []
        seg_idx = 0
        for b_i, want in enumerate(target_counts):
            if b_i == len(target_counts) - 1:
                buckets.append(raw_segs[seg_idx:])
                break
            acc = 0
            b_segs = []
            while seg_idx < len(raw_segs) - (len(target_counts) - 1 - b_i):
                b_segs.append(raw_segs[seg_idx])
                acc += seg_weights[seg_idx]
                seg_idx += 1
                if acc >= want:
                    break
            if not b_segs:
                return None
            buckets.append(b_segs)

        if any(len(b) == 0 for b in buckets):
            return None

        # Locate clean 5ms minimum-RMS valleys between adjacent clauses + protect final acoustic tail (-53 dBFS)
        total_sec = len(wav) / float(sr)
        win_5ms = max(1, int(0.005 * sr))
        padded_g = np.pad(np.abs(wav), (0, (-len(wav)) % win_5ms))
        active_g = np.where(padded_g.reshape(-1, win_5ms).max(axis=1) > 0.0022)[0]
        ac_on_g = float(active_g[0] * win_5ms) / sr if len(active_g) > 0 else 0.0
        ac_off_g = float(min(len(wav), (active_g[-1] + 1) * win_5ms)) / sr if len(active_g) > 0 else total_sec

        boundaries = [max(0.0, min(float(buckets[0][0]["start"]), ac_on_g) - 0.050)]
        for k in range(len(buckets) - 1):
            prev_ed = float(buckets[k][-1]["end"])
            next_st = float(buckets[k + 1][0]["start"])
            lo_s = max(0.0, prev_ed - 0.012)
            hi_s = min(total_sec, max(prev_ed + 0.025, next_st + 0.012))
            i_lo = int(lo_s * sr)
            i_hi = max(i_lo + win_5ms, int(hi_s * sr))
            region = wav[i_lo:i_hi]
            n_w = len(region) // win_5ms
            if n_w < 1:
                best_s = max(0.0, min(total_sec, 0.5 * (prev_ed + next_st)))
            else:
                rms_w = np.sqrt(np.mean(region[:n_w * win_5ms].reshape(n_w, win_5ms) ** 2, axis=1) + 1e-12)
                best_s = lo_s + (int(np.argmin(rms_w)) + 0.5) * 0.005
            boundaries.append(best_s)
        boundaries.append(min(total_sec, max(float(buckets[-1][-1]["end"]), ac_off_g) + 0.095))

        staged_outputs = []
        for k, b_segs in enumerate(buckets):
            c0 = boundaries[k]
            c1 = max(c0 + 0.25, boundaries[k + 1])
            s0 = int(round(c0 * sr))
            s1 = min(len(wav), max(s0 + 1, int(round(c1 * sr))))
            sub_wav = wav[s0:s1].copy()
            fade_in_n = min(int(0.006 * sr), len(sub_wav) // 8)
            fade_out_n = min(int(0.014 * sr), len(sub_wav) // 6) if k == len(buckets) - 1 else min(int(0.006 * sr), len(sub_wav) // 8)
            if fade_in_n > 1:
                sub_wav[:fade_in_n] *= 0.5 * (1.0 - np.cos(np.pi * np.arange(fade_in_n, dtype=np.float32) / fade_in_n))
            if fade_out_n > 1:
                sub_wav[-fade_out_n:] *= (0.5 * (1.0 - np.cos(np.pi * np.arange(fade_out_n, dtype=np.float32) / fade_out_n)))[::-1]
            sub_dur = round(len(sub_wav) / float(sr), 3)
            sub_chars = [
                {
                    "text": sg["text"],
                    "start": round(max(0.0, min(sub_dur, float(sg["start"]) - c0)), 3),
                    "end": round(max(0.0, min(sub_dur, float(sg["end"]) - c0)), 3),
                }
                for sg in b_segs
            ]
            sub_wav, sub_chars = compact_intra_clause_silences(sub_wav, sr, sub_chars, ref_text=norm_list[k])
            sub_dur = round(len(sub_wav) / float(sr), 3)
            n_u = max(1, count_units(norm_list[k]))
            ok, _ = is_healthy_clause_audio(sub_wav, sr, sub_chars, n_u, asr_engine=asr_obj, expected_text=norm_list[k])
            if not ok:
                return None
            staged_outputs.append((k, sub_wav, sub_dur, sub_chars))

        results = []
        meta_items = []
        for k, sub_wav, sub_dur, sub_chars in staged_outputs:
            wav_name = f"group_{g_key}_{k:02d}.wav"
            wp = cache_dir / wav_name
            sf.write(str(wp), sub_wav, sr, subtype="PCM_16")
            results.append((wp, sub_dur, sub_chars, vid, eff_preset))
            meta_items.append({"wav_name": wav_name, "duration": sub_dur, "chars": sub_chars})

        g_meta_path.write_text(json.dumps({"items": meta_items}, ensure_ascii=False), encoding="utf-8")
        return results
    except Exception as exc:
        raw_tmp.unlink(missing_ok=True)
        pcm48_tmp.unlink(missing_ok=True)
        print(f"[GroupProsody Fallback] Group synthesis fell back to single-clause ({exc})")
        return None


def make_warm_sfx(kind: str, sr: int = 48000) -> np.ndarray:
    if kind == "warm_pop":
        dur = 0.050
        t = np.linspace(0, dur, int(sr * dur), endpoint=False)
        freq = np.linspace(290, 135, len(t))
        env = np.exp(-t * 72.0) * np.sin(np.pi * np.minimum(1.0, t / 0.006) * 0.5)
        return (np.sin(2 * np.pi * np.cumsum(freq) / sr) * env * 0.032).astype(np.float32)
    else:
        dur = 0.12
        t = np.linspace(0, dur, int(sr * dur), endpoint=False)
        noise = np.random.default_rng(42).normal(0, 1, len(t))
        sos = signal.butter(3, [220, 980], btype="bandpass", fs=sr, output="sos")
        return (signal.sosfilt(sos, noise) * (np.sin(np.pi * (t / dur)) ** 1.8) * 0.016).astype(np.float32)


class _LazyTTSRuntime:
    """Defer TTS server check, ForcedAligner, and Whisper ASR loading until an actual cache miss occurs."""

    def __init__(self, enable_asr_guard: bool = True):
        self.enable_asr_guard = enable_asr_guard
        self._tts_ready = False
        self._aligner = None
        self._asr_loaded = False
        self._asr_guard = None

    def ensure_ready(self) -> None:
        if not self._tts_ready:
            ensure_tts_server()
            self._tts_ready = True

    def get_aligner(self):
        if self._aligner is None:
            from rapid_mlx.audio.stt import STTEngine

            self._aligner = STTEngine("mlx-community/Qwen3-ForcedAligner-0.6B-8bit")
            self._aligner.load()
        return self._aligner

    def get_asr_guard(self):
        if not self._asr_loaded:
            self._asr_loaded = True
            if self.enable_asr_guard:
                try:
                    from rapid_mlx.audio.stt import STTEngine

                    eng = STTEngine("mlx-community/whisper-large-v3-turbo")
                    eng.load()
                    self._asr_guard = eng
                    print("[ASR Guard] Loaded local whisper-large-v3-turbo for zero-word-drop verification.")
                except Exception as exc:
                    print(f"[ASR Guard] Whisper local check unavailable ({exc}); relying on aligner & acoustic guard.")
                    self._asr_guard = None
        return self._asr_guard


def build_chapters_clone_mode(
    proj: dict,
    cache_dir: Path,
    speed_default: float,
    fps: int = 30,
    voice_override: str | None = None,
) -> list[dict]:
    normalize_project_clauses(proj)
    reg = load_voice_registry()
    default_voice = voice_override or proj.get("default_voice") or proj.get("voice") or reg.get("default_voice", "hahaxiong")
    tts_rt = _LazyTTSRuntime(enable_asr_guard=bool(proj.get("asr_guard", True)))

    sr = 48000
    chapters_out = []
    global_offset = 0.0
    chapters_in = proj["chapters"]
    enable_group_tts = bool(proj.get("coherent_group_tts", True))
    enable_ambient_bed = bool(proj.get("ambient_bed", False))

    for ch_idx, ch in enumerate(chapters_in):
        chunks = [np.zeros(int(0.10 * sr), dtype=np.float32)]
        cur = 0.10
        scenes_payload = []
        captions_payload = []
        sfx_list = []

        scenes_in = ch.get("scenes", [])
        for s_idx, sc in enumerate(scenes_in):
            sc_start = cur
            # Surgical Micro-SFX Law (~1.5-2.5/min max, zero per-clause pop spam!):
            # Only trigger at chapter gateway or high-kinetic structural primitives / explicit sc["sfx"]
            if sc.get("sfx") is True or (sc.get("sfx") is not False and (s_idx == 0 or sc.get("primitive") in KINETIC_SFX_PRIMITIVES)):
                sfx_list.append((max(0.01, sc_start - 0.045), "warm_pop" if s_idx == 0 else "soft_transition"))

            sc_voice = voice_override or sc.get("voice") or ch.get("voice") or default_voice
            preset = sc.get("preset") or proj.get("default_preset")
            speed = float(sc.get("speed") or speed_default)
            clauses_in = sc.get("clauses", [])
            clauses_out = []

            # Pre-synthesize scene clauses using Scene-Level Coherent AR grouping (up to 5 clauses / 88 units across punctuation)
            synthed_clauses: list[tuple[Path, float, list, str, str] | None] = [None] * len(clauses_in)
            planned_groups = _plan_scene_clause_groups(
                clauses_in=clauses_in,
                sc_voice=sc_voice,
                preset=preset,
                reg=reg,
                voice_override=voice_override,
                enable_group_tts=enable_group_tts,
            )
            for grp_indices, grp_texts, v0, p0 in planned_groups:
                if len(grp_indices) >= 2:
                    grp_res = synth_and_align_group(
                        grp_texts, p0, speed, cache_dir, tts_rt, voice=v0, reg=reg, asr_engine=tts_rt
                    )
                    if grp_res and len(grp_res) == len(grp_indices):
                        for k_pos, orig_i in enumerate(grp_indices):
                            synthed_clauses[orig_i] = grp_res[k_pos]
                        continue
                for orig_i, single_t in zip(grp_indices, grp_texts):
                    synthed_clauses[orig_i] = synth_and_align_clause(
                        single_t, p0, speed, cache_dir, tts_rt, voice=v0, reg=reg, asr_engine=tts_rt
                    )

            for c_idx, cl in enumerate(clauses_in):
                tts_txt = cl.get("tts_text") or cl["display_text"]
                disp_txt = cl["display_text"]
                res_tuple = synthed_clauses[c_idx]
                assert res_tuple is not None
                wav_p, c_dur, rel_chars, used_vid, used_preset = res_tuple
                samples, _ = sf.read(str(wav_p), dtype="float32")
                chunks.append(samples)

                abs_chars = [
                    {"text": it["text"], "start": round(cur + it["start"], 3), "end": round(cur + it["end"], 3)}
                    for it in rel_chars
                ]
                c_start = abs_chars[0]["start"] if abs_chars else round(cur, 3)
                c_end = abs_chars[-1]["end"] if abs_chars else round(cur + c_dur, 3)
                c_obj = {
                    "sceneId": sc["id"],
                    "clauseIndex": c_idx,
                    "voice": used_vid,
                    "preset": used_preset,
                    "displayText": disp_txt,
                    "ttsText": tts_txt,
                    "start": c_start,
                    "end": c_end,
                    "chars": abs_chars,
                }
                clauses_out.append(c_obj)
                captions_payload.append(c_obj)

                cur += c_dur
                # Determine next spoken clause text (for contrast-pivot pause expansion)
                next_tts: str | None = None
                if c_idx + 1 < len(clauses_in):
                    next_cl = clauses_in[c_idx + 1]
                    next_tts = next_cl.get("tts_text") or next_cl["display_text"]
                elif s_idx + 1 < len(scenes_in) and scenes_in[s_idx + 1].get("clauses"):
                    next_cl = scenes_in[s_idx + 1]["clauses"][0]
                    next_tts = next_cl.get("tts_text") or next_cl["display_text"]

                is_sc_end = c_idx == len(clauses_in) - 1
                is_ch_end = is_sc_end and (s_idx == len(scenes_in) - 1)
                if cl.get("pause_after_ms") is not None:
                    gap_ms = int(cl["pause_after_ms"])
                else:
                    gap_ms = compute_semantic_pause_ms(
                        tts_txt=tts_txt,
                        next_tts_txt=next_tts,
                        is_scene_end=is_sc_end,
                        is_chapter_end=is_ch_end,
                        scene_pause_override=sc.get("pause_after_ms"),
                        chapter_tail_override=ch.get("chapter_tail_pause_ms"),
                        multi_chapter=len(chapters_in) > 1,
                    )

                chunks.append(np.zeros(int((gap_ms / 1000.0) * sr), dtype=np.float32))
                cur += gap_ms / 1000.0

            sc_end = round(cur, 3)
            scenes_payload.append({
                "id": sc["id"],
                "primitive": sc["primitive"],
                "start": round(sc_start if s_idx > 0 else 0.0, 3),
                "end": sc_end,
                "duration": round(sc_end - (sc_start if s_idx > 0 else 0.0), 3),
                "clauses": clauses_out,
                "data": sc.get("data", {}),
            })

        dry_arr = np.concatenate(chunks) if chunks else np.zeros(int(0.5 * sr), dtype=np.float32)
        samples_per_frame = max(1, sr // max(1, fps))
        rem = len(dry_arr) % samples_per_frame
        if rem != 0:
            dry_arr = np.concatenate([dry_arr, np.zeros(samples_per_frame - rem, dtype=np.float32)])

        ch_hash_payload = {
            "v": "v8_coherent_chat_master_lra35",
            "fps": fps,
            "speed_default": speed_default,
            "ambient_bed": enable_ambient_bed,
            "group_tts": enable_group_tts,
            "chapter_tail_pause_ms": ch.get("chapter_tail_pause_ms"),
            "scenes": [
                {
                    "id": s_out["id"],
                    "primitive": s_in.get("primitive"),
                    "sfx": s_in.get("sfx"),
                    "preset": s_in.get("preset") or proj.get("default_preset") or "chat",
                    "speed": float(s_in.get("speed") or speed_default),
                    "pause_after_ms": s_in.get("pause_after_ms"),
                    "clauses": [
                        (
                            c.get("voice", default_voice),
                            reg.get("voices", {}).get(c.get("voice", default_voice), {}).get("gpt_weights", ""),
                            reg.get("voices", {}).get(c.get("voice", default_voice), {}).get("sovits_weights", ""),
                            tuple(reg.get("voices", {}).get(c.get("voice", default_voice), {}).get("aux_ref_audio_paths", [])),
                            c.get("preset", "chat"),
                            c["ttsText"],
                            c["start"],
                            c["end"],
                        )
                        for c in s_out["clauses"]
                    ],
                }
                for s_out, s_in in zip(scenes_payload, scenes_in)
            ],
        }
        ch_hash = sha256_str(json.dumps(ch_hash_payload, ensure_ascii=False, sort_keys=True))
        ch_wav = cache_dir / f"chap_{ch_idx + 1:02d}_{ch_hash}.wav"
        if not ch_wav.exists():
            tmp_dry = cache_dir / f"tmp_dry_{ch_idx}.wav"
            tmp_norm = cache_dir / f"tmp_norm_{ch_idx}.wav"
            sf.write(str(tmp_dry), dry_arr, sr, subtype="PCM_16")
            subprocess.run([
                FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(tmp_dry), "-af", PODCAST_MASTER_AF,
                "-ar", str(sr), "-ac", "1", "-c:a", "pcm_s16le", str(tmp_norm)
            ], check=True)
            norm_v, _ = sf.read(str(tmp_norm), dtype="float32")
            tmp_dry.unlink(missing_ok=True)
            tmp_norm.unlink(missing_ok=True)

            n_len = len(norm_v)
            mix = norm_v.copy()
            if enable_ambient_bed:
                t_ax = np.arange(n_len, dtype=np.float32) / sr
                bed = 0.002 * np.sin(2 * np.pi * 110.0 * t_ax)
                fn = min(int(0.45 * sr), n_len // 4)
                bed[:fn] *= np.linspace(0, 1, fn)
                bed[-fn:] *= np.linspace(1, 0, fn)
                mix = mix + bed
            for st, sk in sfx_list:
                sfx = make_warm_sfx(sk, sr=sr)
                i0 = int(st * sr)
                i1 = min(n_len, i0 + len(sfx))
                if i1 > i0:
                    mix[i0:i1] += sfx[: i1 - i0]
            sf.write(str(ch_wav), np.clip(mix, -0.92, 0.92), sr, subtype="PCM_16")

        real_info = sf.info(str(ch_wav))
        ch_dur = round(real_info.frames / float(real_info.samplerate), 3)
        if scenes_payload:
            scenes_payload[-1]["end"] = ch_dur
            scenes_payload[-1]["duration"] = round(ch_dur - scenes_payload[-1]["start"], 3)

        chapters_out.append({
            "chapterIndex": ch_idx + 1,
            "chapterTitle": ch.get("title", f"Chapter {ch_idx + 1}"),
            "chapterStartOffsetSec": round(global_offset, 3),
            "chapterDurationSec": ch_dur,
            "audioAbsPath": str(ch_wav),
            "scenes": scenes_payload,
            "captions": captions_payload,
        })
        global_offset += ch_dur

    for ch_o in chapters_out:
        ch_o["globalTotalDurationSec"] = round(global_offset, 3)
    return chapters_out


def _ffmpeg_concat_escape(p: Path) -> str:
    return str(p).replace("'", "'\\''")


def _partition_aligned_segments(raw_segs: list[dict], texts: list[str]) -> list[list[dict]]:
    """Partition ForcedAligner segments across clauses by cumulative spoken-character weight to prevent drift."""
    if not texts:
        return []
    if not raw_segs:
        return [[] for _ in texts]

    target_weights = [
        max(1, len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", normalize_tts_text(t))))
        for t in texts
    ]
    seg_weights = [
        max(1, len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", str(sg.get("text", "")))))
        for sg in raw_segs
    ]
    total_target_w = max(1, sum(target_weights))
    total_seg_w = max(1, sum(seg_weights))

    buckets: list[list[dict]] = []
    seg_idx = 0
    cum_target_w = 0
    cum_seg_w = 0
    n_texts = len(texts)
    n_segs = len(raw_segs)

    for b_i, tw in enumerate(target_weights):
        if b_i == n_texts - 1:
            buckets.append(raw_segs[seg_idx:])
            break
        cum_target_w += tw
        goal_seg_w = total_seg_w * (cum_target_w / float(total_target_w))
        remaining_clauses = n_texts - 1 - b_i
        b_segs: list[dict] = []
        while seg_idx < n_segs:
            if len(b_segs) >= 1 and (n_segs - seg_idx) <= remaining_clauses:
                break
            if len(b_segs) >= 1 and cum_seg_w >= goal_seg_w:
                break
            b_segs.append(raw_segs[seg_idx])
            cum_seg_w += seg_weights[seg_idx]
            seg_idx += 1
        buckets.append(b_segs)

    return buckets


def build_chapters_passthrough_mode(
    proj: dict,
    raw_voice_path: Path,
    cache_dir: Path,
    fps: int = 30,
) -> list[dict]:
    """
    Mode 2: Human Raw Recording Passthrough (.wav/.m4a/.mp3).
    Auto-trims stutters/dead-air (>550ms -> 280ms breath), masters to -16.5 LUFS (LRA 3.5 LU),
    force-aligns full script with Qwen3-ForcedAligner, and slices into chapter chunks.
    """
    from rapid_mlx.audio.stt import STTEngine

    sr = 48000
    clean_full = cache_dir / f"human_clean_v2_{sha256_str(str(raw_voice_path) + str(raw_voice_path.stat().st_mtime))}.wav"
    if not clean_full.exists():
        subprocess.run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(raw_voice_path),
            "-af", (
                "silenceremove=start_periods=1:start_duration=0.05:start_threshold=-40dB:start_silence=0.08:"
                "stop_periods=-1:stop_duration=0.55:stop_threshold=-40dB:leave_silence=0.28,"
                + PODCAST_MASTER_AF
            ),
            "-ac", "1", "-ar", str(sr), "-c:a", "pcm_s16le", str(clean_full)
        ], check=True)

    full_audio, _ = sf.read(str(clean_full), dtype="float32")
    total_audio_sec = len(full_audio) / float(sr)

    normalize_project_clauses(proj)
    # Flatten all clauses to align against the full recording
    flat_clauses = []
    for ch_i, ch in enumerate(proj["chapters"]):
        for sc_i, sc in enumerate(ch.get("scenes", [])):
            for cl_i, cl in enumerate(sc.get("clauses", [])):
                txt = cl.get("tts_text") or cl["display_text"]
                flat_clauses.append((ch_i, sc_i, cl_i, txt, cl["display_text"], sc))

    full_script = " ".join(item[3] for item in flat_clauses)
    align_lang = "English" if proj.get("default_preset") == "en" else "Chinese"
    aligner = STTEngine("mlx-community/Qwen3-ForcedAligner-0.6B-8bit")
    aligner.load()
    aligned = aligner.align(clean_full, full_script, language=align_lang)
    items = aligned.segments or []

    # Map aligned tokens back onto clauses by proportional cumulative character weight
    buckets = _partition_aligned_segments(items, [item[3] for item in flat_clauses])
    clause_spans = {}
    prev_ed = 0.0
    for (ch_i, sc_i, cl_i, tts_txt, disp_txt, _), sub in zip(flat_clauses, buckets):
        if sub:
            st = float(sub[0]["start"])
            ed = max(st, float(sub[-1]["end"]))
            chars = [{"text": x["text"], "start": float(x["start"]), "end": float(x["end"])} for x in sub]
            prev_ed = ed
        else:
            st = ed = prev_ed
            chars = []
        clause_spans[(ch_i, sc_i, cl_i)] = (st, ed, tts_txt, disp_txt, chars)

    def _chapter_first_start(ch_idx_lookup: int) -> float | None:
        ch_obj = chapters_in[ch_idx_lookup]
        for s_i, sc_obj in enumerate(ch_obj.get("scenes", [])):
            for c_i in range(len(sc_obj.get("clauses", []))):
                span = clause_spans.get((ch_idx_lookup, s_i, c_i))
                if span is not None:
                    return span[0]
        return None

    chapters_out = []
    chapters_in = proj["chapters"]
    global_offset = 0.0
    samples_per_frame = max(1, sr // max(1, fps))

    for ch_i, ch in enumerate(chapters_in):
        sc_list = ch.get("scenes", [])
        first_st = _chapter_first_start(ch_i)
        ch_start_abs = 0.0 if ch_i == 0 else max(0.0, (first_st if first_st is not None else global_offset) - 0.12)
        if ch_i < len(chapters_in) - 1:
            next_st = _chapter_first_start(ch_i + 1)
            ch_end_abs = max(ch_start_abs + 0.5, (next_st - 0.12) if next_st is not None else (ch_start_abs + 0.5))
        else:
            ch_end_abs = max(ch_start_abs + 0.5, total_audio_sec)

        s0 = max(0, min(len(full_audio), int(ch_start_abs * sr)))
        s1 = max(s0, min(len(full_audio), int(ch_end_abs * sr)))
        ch_arr = full_audio[s0:s1].copy()
        if len(ch_arr) == 0:
            ch_arr = np.zeros(samples_per_frame, dtype=np.float32)
        rem = len(ch_arr) % samples_per_frame
        if rem != 0:
            ch_arr = np.concatenate([ch_arr, np.zeros(samples_per_frame - rem, dtype=np.float32)])

        ch_wav = cache_dir / f"human_chap_{ch_i + 1:02d}_{sha256_str(f'{clean_full.name}|{s0}|{s1}|{fps}')}.wav"
        if not ch_wav.exists():
            sf.write(str(ch_wav), ch_arr, sr, subtype="PCM_16")
        ch_dur = round(len(ch_arr) / float(sr), 3)

        scenes_payload = []
        captions_payload = []
        for sc_i, sc in enumerate(sc_list):
            clauses_out = []
            for cl_i, cl in enumerate(sc.get("clauses", [])):
                span = clause_spans.get((ch_i, sc_i, cl_i))
                if span is None:
                    continue
                st, ed, tts_t, disp_t, chs = span
                rel_st = round(max(0.0, st - ch_start_abs), 3)
                rel_ed = round(min(ch_dur, max(rel_st, ed - ch_start_abs)), 3)
                rel_chs = [
                    {"text": x["text"], "start": round(max(0.0, x["start"] - ch_start_abs), 3), "end": round(min(ch_dur, x["end"] - ch_start_abs), 3)}
                    for x in chs
                ]
                c_obj = {
                    "sceneId": sc["id"],
                    "clauseIndex": cl_i,
                    "displayText": disp_t,
                    "ttsText": tts_t,
                    "start": rel_st,
                    "end": rel_ed,
                    "chars": rel_chs,
                }
                clauses_out.append(c_obj)
                captions_payload.append(c_obj)

            sc_rel_start = 0.0 if sc_i == 0 else (clauses_out[0]["start"] if clauses_out else 0.0)
            if sc_i < len(sc_list) - 1:
                next_span = clause_spans.get((ch_i, sc_i + 1, 0))
                next_cl_st = max(sc_rel_start, next_span[0] - ch_start_abs) if next_span else sc_rel_start
                sc_rel_end = round(next_cl_st, 3)
            else:
                sc_rel_end = ch_dur
            scenes_payload.append({
                "id": sc["id"],
                "primitive": sc["primitive"],
                "start": round(sc_rel_start, 3),
                "end": round(max(sc_rel_start + 0.2, sc_rel_end), 3),
                "duration": round(max(0.2, sc_rel_end - sc_rel_start), 3),
                "clauses": clauses_out,
                "data": sc.get("data", {}),
            })

        chapters_out.append({
            "chapterIndex": ch_i + 1,
            "chapterTitle": ch.get("title", f"Chapter {ch_i + 1}"),
            "chapterStartOffsetSec": round(global_offset, 3),
            "chapterDurationSec": ch_dur,
            "audioAbsPath": str(ch_wav),
            "scenes": scenes_payload,
            "captions": captions_payload,
        })
        global_offset += ch_dur

    total_global_sec = round(global_offset, 3)
    for ch_o in chapters_out:
        ch_o["globalTotalDurationSec"] = total_global_sec
    return chapters_out


def export_srt(chapters: list[dict], out_srt: Path) -> None:
    def fmt_ts(sec: float) -> str:
        ms = int(round(sec * 1000))
        hh, rem = divmod(ms, 3600000)
        mm, rem = divmod(rem, 60000)
        ss, mmm = divmod(rem, 1000)
        return f"{hh:02d}:{mm:02d}:{ss:02d},{mmm:03d}"

    lines = []
    idx = 1
    for ch in chapters:
        off = ch["chapterStartOffsetSec"]
        for cap in ch["captions"]:
            lines.append(f"{idx}\n{fmt_ts(off + cap['start'])} --> {fmt_ts(off + cap['end'])}\n{cap['displayText']}\n")
            idx += 1
    out_srt.write_text("\n".join(lines), encoding="utf-8")


def build_qa_sheet_ffmpeg_cmd(video_path: Path, out_jpg: Path, total_dur_sec: float) -> list[str]:
    """
    Build a fast O(1) keyframe-seeking FFmpeg command that samples 6 evenly spaced timestamps
    (8%, 24%, 41%, 58%, 75%, 92%) into a single 1920x1620 (2x3 grid of 960x540 16:9 tiles) JPEG
    so post-render visual QA takes 1 image read (~1.1k Vision tokens) instead of 6 separate 1080p reads.
    """
    dur = max(0.6, float(total_dur_sec))
    ratios = (0.08, 0.24, 0.41, 0.58, 0.75, 0.92)
    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error"]
    for r in ratios:
        ts = max(0.0, min(dur - 0.15, dur * r))
        cmd.extend(["-ss", f"{ts:.3f}", "-i", str(video_path)])
    scale_parts = [f"[{i}:v]scale=960:540:flags=lanczos[v{i}]" for i in range(6)]
    inputs_join = "".join(f"[v{i}]" for i in range(6))
    layout = "0_0|960_0|0_540|960_540|0_1080|960_1080"
    f_complex = ";".join(scale_parts) + f";{inputs_join}xstack=inputs=6:layout={layout}[out]"
    cmd.extend(["-filter_complex", f_complex, "-map", "[out]", "-frames:v", "1", "-q:v", "3", str(out_jpg)])
    return cmd


def generate_qa_contact_sheet(video_path: Path, out_jpg: Path, total_dur_sec: float) -> Path | None:
    try:
        subprocess.run(build_qa_sheet_ffmpeg_cmd(video_path, out_jpg, total_dur_sec), check=True)
        return out_jpg if out_jpg.is_file() else None
    except Exception as exc:
        print(f"[QA Sheet Warn] Could not generate QA contact sheet: {exc}")
        return None


def compute_voice_waveform_frames(wav_path: str, fps: int = 30, n_bars: int = 16) -> list[list[float]]:
    """Compute per-frame multi-band vocal waveform bars (0.0..1.0) synchronized to actual voice pitch & RMS."""
    audio, sr = sf.read(wav_path, dtype="float32")
    if audio.ndim > 1:
        audio = audio[:, 0]
    total_samples = len(audio)
    if total_samples == 0:
        return []

    total_frames = max(1, int(np.ceil((total_samples / float(sr)) * fps)))
    win_half = max(256, int(sr * 0.024))  # ~48ms Hann window around each frame

    # Center-symmetric vocal frequency band edges (Hz): center bars = core F0/F1 voice energy, outer = harmonics
    band_edges_hz = np.geomspace(95.0, 4200.0, (n_bars // 2) + 1)
    mirror_order = list(range((n_bars // 2) - 1, -1, -1)) + list(range(n_bars // 2))

    raw_frames = np.zeros((total_frames, n_bars), dtype=np.float32)
    rms_track = np.zeros(total_frames, dtype=np.float32)

    for f_idx in range(total_frames):
        center = int(((f_idx + 0.5) / float(fps)) * sr)
        s0 = max(0, center - win_half)
        s1 = min(total_samples, center + win_half)
        seg = audio[s0:s1]
        if len(seg) < 64:
            continue
        rms = float(np.sqrt(np.mean(seg * seg)))
        rms_track[f_idx] = rms
        if rms < 0.004:
            continue

        windowed = seg * np.hanning(len(seg))
        spec = np.abs(np.fft.rfft(windowed))
        freqs = np.fft.rfftfreq(len(seg), d=1.0 / sr)

        half_bars = np.zeros(n_bars // 2, dtype=np.float32)
        for b_i in range(n_bars // 2):
            f_lo, f_hi = band_edges_hz[b_i], band_edges_hz[b_i + 1]
            mask = (freqs >= f_lo) & (freqs < f_hi)
            if np.any(mask):
                half_bars[b_i] = float(np.sqrt(np.mean(spec[mask] ** 2)))
            else:
                idx_near = int(np.argmin(np.abs(freqs - 0.5 * (f_lo + f_hi))))
                half_bars[b_i] = float(spec[idx_near])

        raw_frames[f_idx, :] = half_bars[mirror_order]

    # Normalize against 96th percentile of active speech frames so syllables pop dynamically
    active_rms = rms_track[rms_track > 0.006]
    rms_ref = float(np.percentile(active_rms, 95)) if len(active_rms) > 0 else 0.05
    rms_norm = np.clip(rms_track / max(1e-4, rms_ref), 0.0, 1.0)

    for col in range(n_bars):
        col_vals = raw_frames[:, col]
        active_col = col_vals[rms_track > 0.006]
        col_ref = float(np.percentile(active_col, 95)) if len(active_col) > 0 else 1.0
        band_norm = np.clip(col_vals / max(1e-4, col_ref), 0.0, 1.0)
        # Blend overall vocal envelope with per-band formant modulation
        raw_frames[:, col] = np.where(
            rms_track > 0.0045,
            np.clip(0.38 * rms_norm + 0.62 * band_norm, 0.0, 1.0),
            0.0,
        )

    # Temporal attack/release smoothing across frames for organic fluid motion
    smoothed = np.zeros_like(raw_frames)
    for f_idx in range(total_frames):
        if f_idx == 0:
            smoothed[f_idx] = raw_frames[f_idx]
        else:
            cur = raw_frames[f_idx]
            prev = smoothed[f_idx - 1]
            # Fast attack (0.72), smooth decay (0.42)
            alpha = np.where(cur >= prev, 0.72, 0.42)
            smoothed[f_idx] = alpha * cur + (1.0 - alpha) * prev

    return [[round(float(v), 3) for v in row] for row in smoothed]


def compute_synthetic_waveform_frames(
    captions: list[dict],
    chapter_dur: float,
    fps: int = 30,
    n_bars: int = 16,
) -> list[list[float]]:
    """Generate natural rhythmic waveform bars during active caption spans for instant --dry-preview."""
    total_frames = max(1, int(np.ceil(max(0.2, chapter_dur) * fps)))
    out: list[list[float]] = []
    center_idx = (n_bars - 1) / 2.0
    spatial_env = [
        round(float(0.35 + 0.65 * np.exp(-(((b - center_idx) / max(1.0, n_bars * 0.34)) ** 2))), 3)
        for b in range(n_bars)
    ]
    for f_i in range(total_frames):
        t = (f_i + 0.5) / float(fps)
        speaking = any((cap["start"] <= t <= cap["end"]) for cap in captions)
        if not speaking:
            out.append([0.0] * n_bars)
            continue
        pulse = 0.55 + 0.32 * float(np.sin(t * 17.5)) + 0.13 * float(np.cos(t * 29.0))
        out.append([round(float(np.clip(w * pulse, 0.08, 0.96)), 3) for w in spatial_env])
    return out


def build_chapters_dry_preview_mode(
    proj: dict,
    speed_default: float = 1.06,
    fps: int = 30,
) -> list[dict]:
    """
    Gate 1 (--dry-preview): Instant (<1s) zero-TTS, zero-GPU silent layout & pacing preview.
    Estimates spoken clause durations at ~345 CPM scaled by speed_factor plus exact 3-tier semantic pauses.
    """
    normalize_project_clauses(proj)
    chapters_in = proj.get("chapters", [])
    default_voice = (proj.get("default_voice") or proj.get("voice") or "hahaxiong").strip()
    chapters_out = []
    global_offset = 0.0

    for ch_idx, ch in enumerate(chapters_in):
        cur = 0.0
        scenes_payload = []
        captions_payload = []
        scenes_in = ch.get("scenes", [])

        for s_idx, sc in enumerate(scenes_in):
            sc_start = cur if s_idx > 0 else 0.0
            sc_voice = sc.get("voice") or ch.get("voice") or default_voice
            preset = sc.get("preset") or proj.get("default_preset", "mix")
            speed = float(sc.get("speed") or speed_default)
            est_cpm = max(180.0, 345.0 * (speed / 1.08))
            clauses_in = sc.get("clauses", [])
            clauses_out = []

            for c_idx, cl in enumerate(clauses_in):
                tts_txt = (cl.get("tts_text") or cl["display_text"]).strip()
                disp_txt = cl["display_text"]
                n_u = max(1, count_units(tts_txt))
                c_dur = round(max(0.85, (n_u / est_cpm) * 60.0), 3)

                tokens = re.findall(r"[\u4e00-\u9fff]|[A-Za-z0-9]+", disp_txt) or [disp_txt]
                step_t = c_dur / float(max(1, len(tokens)))
                abs_chars = [
                    {
                        "text": tok,
                        "start": round(cur + t_i * step_t, 3),
                        "end": round(cur + (t_i + 1) * step_t, 3),
                    }
                    for t_i, tok in enumerate(tokens)
                ]
                c_start = round(cur, 3)
                c_end = round(cur + c_dur, 3)
                c_obj = {
                    "sceneId": sc["id"],
                    "clauseIndex": c_idx,
                    "voice": sc_voice,
                    "preset": preset,
                    "displayText": disp_txt,
                    "ttsText": tts_txt,
                    "start": c_start,
                    "end": c_end,
                    "chars": abs_chars,
                }
                clauses_out.append(c_obj)
                captions_payload.append(c_obj)
                cur += c_dur

                next_tts: str | None = None
                if c_idx + 1 < len(clauses_in):
                    next_cl = clauses_in[c_idx + 1]
                    next_tts = next_cl.get("tts_text") or next_cl["display_text"]
                elif s_idx + 1 < len(scenes_in) and scenes_in[s_idx + 1].get("clauses"):
                    next_cl = scenes_in[s_idx + 1]["clauses"][0]
                    next_tts = next_cl.get("tts_text") or next_cl["display_text"]

                is_sc_end = c_idx == len(clauses_in) - 1
                is_ch_end = is_sc_end and (s_idx == len(scenes_in) - 1)
                if cl.get("pause_after_ms") is not None:
                    gap_ms = int(cl["pause_after_ms"])
                else:
                    gap_ms = compute_semantic_pause_ms(
                        tts_txt=tts_txt,
                        next_tts_txt=next_tts,
                        is_scene_end=is_sc_end,
                        is_chapter_end=is_ch_end,
                        scene_pause_override=sc.get("pause_after_ms"),
                        chapter_tail_override=ch.get("chapter_tail_pause_ms"),
                        multi_chapter=len(chapters_in) > 1,
                    )
                cur += gap_ms / 1000.0

            sc_end = round(max(sc_start + 0.5, cur), 3)
            scenes_payload.append({
                "id": sc["id"],
                "primitive": sc["primitive"],
                "start": round(sc_start, 3),
                "end": sc_end,
                "duration": round(sc_end - sc_start, 3),
                "clauses": clauses_out,
                "data": sc.get("data", {}),
            })

        ch_dur = round(max(1.0, cur), 3)
        if scenes_payload:
            scenes_payload[-1]["end"] = ch_dur
            scenes_payload[-1]["duration"] = round(ch_dur - scenes_payload[-1]["start"], 3)

        chapters_out.append({
            "chapterIndex": ch_idx + 1,
            "chapterTitle": ch.get("title", f"Chapter {ch_idx + 1}"),
            "chapterStartOffsetSec": round(global_offset, 3),
            "chapterDurationSec": ch_dur,
            "audioAbsPath": "",
            "scenes": scenes_payload,
            "captions": captions_payload,
        })
        global_offset += ch_dur

    for ch_o in chapters_out:
        ch_o["globalTotalDurationSec"] = round(global_offset, 3)
    return chapters_out


PREVIEW_BASE_PORT = 3310
PREVIEW_MAX_SCAN = 50
PREVIEW_LOCK_PATH = RUNTIME_DIR / ".preview_ports.lock"
PREVIEW_REGISTRY_PATH = RUNTIME_DIR / ".preview_servers.json"
_REMOTION_INPUT_PROPS_RE = re.compile(r"window\.remotion_inputProps\s*=\s*(.+?);</script>", re.DOTALL)
_NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def is_port_listening(port: int, host: str = "127.0.0.1") -> bool:
    try:
        with socket.create_connection((host, int(port)), timeout=0.08):
            return True
    except OSError:
        return False


def atomic_write_json(target_path: Path, data: dict) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_p = target_path.with_suffix(f".{os.getpid()}.tmp.json")
    tmp_p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_p.replace(target_path)


def parse_remotion_studio_html(html_text: str, port: int = 0) -> dict:
    """Extract active project metadata from Remotion Studio's index.html payload."""
    m = _REMOTION_INPUT_PROPS_RE.search(html_text or "")
    if m:
        raw_expr = m.group(1).strip()
        try:
            decoded = json.loads(raw_expr)
            if isinstance(decoded, str):
                decoded = json.loads(decoded)
            if isinstance(decoded, dict):
                return {
                    "status": "remotion",
                    "port": int(port),
                    "slug": str(decoded.get("slug") or ""),
                    "previewKey": str(decoded.get("previewKey") or ""),
                    "projectDir": str(decoded.get("projectDir") or ""),
                    "projectTitle": str(decoded.get("projectTitle") or ""),
                    "publicRoot": str(decoded.get("publicRoot") or ""),
                    "bundleVersion": str(decoded.get("bundleVersion") or ""),
                }
        except Exception:
            pass
    if "window.remotion_" in (html_text or ""):
        return {
            "status": "remotion",
            "port": int(port),
            "slug": "",
            "previewKey": "",
            "projectDir": "",
            "projectTitle": "",
            "publicRoot": "",
            "bundleVersion": "",
        }
    return {"status": "other", "port": int(port)}


def inspect_studio_port(port: int, host: str = "127.0.0.1") -> dict:
    """Probe a local port (bypassing any system HTTP proxy) to check if it serves a Remotion project."""
    if not is_port_listening(port, host=host):
        return {"status": "free", "port": int(port)}
    try:
        req = urllib.request.Request(f"http://{host}:{int(port)}/", method="GET")
        with _NO_PROXY_OPENER.open(req, timeout=0.8) as resp:
            html_text = resp.read().decode("utf-8", errors="ignore")
        return parse_remotion_studio_html(html_text, port=int(port))
    except Exception:
        return {"status": "other", "port": int(port)}


def _port_matches_project(port_info: dict, proj_dir: Path, slug: str, preview_key: str) -> bool:
    if port_info.get("status") != "remotion":
        return False
    p_dir = port_info.get("projectDir", "")
    if p_dir:
        try:
            same_dir = Path(p_dir).resolve() == proj_dir.resolve()
        except Exception:
            same_dir = p_dir == str(proj_dir.resolve())
        if not same_dir:
            return False
        p_key = port_info.get("previewKey", "")
        return (not p_key) or (p_key == preview_key)
    # Backward-compatible match for pre-upgrade Studio processes that only embedded 'slug'
    return bool(slug and port_info.get("slug") == slug)


def resolve_preview_key(slug: str, proj_dir: Path, public_root: Path | None = None) -> str:
    """
    Generate an isolated `public/preview_<key>` folder name for a project.
    Uses clean `preview_<slug>` by default, and automatically appends a 6-char path hash
    if another workspace directory already claimed the same slug.
    """
    pub_dir = public_root or (RUNTIME_DIR / "public")
    safe_slug = re.sub(r"[^A-Za-z0-9_-]+", "_", slug or "project").strip("_") or "project"
    base_key = f"preview_{safe_slug}"
    resolved_dir = str(proj_dir.resolve())
    existing_bundle = pub_dir / base_key / "preview_bundle.json"
    if existing_bundle.is_file():
        try:
            meta = json.loads(existing_bundle.read_text(encoding="utf-8"))
            owner_dir = str(meta.get("projectDir") or "")
            if owner_dir and Path(owner_dir).resolve() != Path(resolved_dir):
                return f"{base_key}_{sha256_str(resolved_dir)[:6]}"
        except Exception:
            pass
    return base_key


def _load_preview_registry() -> dict:
    if PREVIEW_REGISTRY_PATH.is_file():
        try:
            data = json.loads(PREVIEW_REGISTRY_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {}


def _save_preview_registry(reg: dict) -> None:
    atomic_write_json(PREVIEW_REGISTRY_PATH, reg)


def choose_studio_port_from_states(
    proj_dir: Path,
    slug: str,
    preview_key: str,
    requested_port: int | None,
    cached_port: int | None,
    inspector,
    base_port: int = PREVIEW_BASE_PORT,
    max_scan: int = PREVIEW_MAX_SCAN,
) -> tuple[int, bool, dict | None]:
    """
    Pure port-selection policy (unit-testable via custom `inspector(port)`):
    Returns `(selected_port, already_running_this_project, conflict_info_if_shifted)`.
    """
    # 1. Fast-path: check cached port for this exact project
    if cached_port is not None and (requested_port is None or requested_port == cached_port):
        c_info = inspector(int(cached_port))
        if _port_matches_project(c_info, proj_dir, slug, preview_key):
            return int(cached_port), True, None

    conflict_info: dict | None = None
    if requested_port is not None:
        r_info = inspector(int(requested_port))
        if _port_matches_project(r_info, proj_dir, slug, preview_key):
            return int(requested_port), True, None
        if r_info.get("status") == "free":
            return int(requested_port), False, None
        conflict_info = r_info

    # 2. Scan port pool to either reuse an existing Studio serving this project or pick the lowest free port
    first_free: int | None = None
    for p in range(int(base_port), int(base_port) + int(max_scan)):
        if requested_port is not None and p == int(requested_port) and conflict_info is not None:
            continue
        info = inspector(p)
        if _port_matches_project(info, proj_dir, slug, preview_key):
            return p, True, conflict_info
        if first_free is None and info.get("status") == "free":
            first_free = p

    if first_free is not None:
        return first_free, False, conflict_info
    raise RuntimeError(f"No free preview ports available in range {base_port}..{base_port + max_scan - 1}.")


def list_active_studios(base_port: int = PREVIEW_BASE_PORT, max_scan: int = PREVIEW_MAX_SCAN) -> list[dict]:
    active = []
    for p in range(int(base_port), int(base_port) + int(max_scan)):
        info = inspect_studio_port(p)
        if info.get("status") == "remotion":
            active.append(info)
    return active


def print_chapter_timeline_summary(chapters: list[dict], mode_label: str) -> None:
    if not chapters:
        return
    tot = chapters[0].get("globalTotalDurationSec", 0.0)
    tot_mm, tot_ss = divmod(int(round(tot)), 60)
    print(f"\n==> [{mode_label}] Timeline Ready — Total: {tot_mm:02d}:{tot_ss:02d} ({tot:.2f}s, {len(chapters)} chapters)")
    for ch in chapters:
        st = float(ch["chapterStartOffsetSec"])
        dur = float(ch["chapterDurationSec"])
        mm, ss = divmod(int(st), 60)
        n_sc = len(ch.get("scenes", []))
        print(f"    Ch {ch['chapterIndex']:02d} | {mm:02d}:{ss:02d} ({st:6.2f}s – {st + dur:6.2f}s) | {n_sc:2d} scenes | {ch['chapterTitle']}")


def resolve_project_public_root(proj_dir: Path, out_dir: Path, slug: str) -> Path:
    """
    Determine the isolated `--public-dir` root for this project's Remotion Studio.
    - New Studio servers stage inside `<out_dir>/.vstudio_cache/studio_public` so concurrent projects
      never bloat shared `runtime/public/` or trigger cross-agent filesystem watcher storms.
    - If a legacy Studio server for this project is already running without `publicRoot`, keep staging
      into `runtime/public` so its open tab continues hot-reloading seamlessly without restart.
    """
    default_isolated = (out_dir / ".vstudio_cache" / "studio_public").resolve()
    candidate_ports: list[int] = []
    local_srv = out_dir / "preview_server.json"
    if local_srv.is_file():
        try:
            p = int(json.loads(local_srv.read_text(encoding="utf-8")).get("port"))
            candidate_ports.append(p)
        except Exception:
            pass
    reg = _load_preview_registry()
    dir_key = str(proj_dir.resolve())
    if dir_key in reg:
        try:
            p = int(reg[dir_key].get("port"))
            if p not in candidate_ports:
                candidate_ports.append(p)
        except Exception:
            pass
    for p in range(PREVIEW_BASE_PORT, PREVIEW_BASE_PORT + PREVIEW_MAX_SCAN):
        if p not in candidate_ports:
            candidate_ports.append(p)

    for p in candidate_ports:
        info = inspect_studio_port(p)
        if _port_matches_project(info, proj_dir, slug, info.get("previewKey") or f"preview_{slug}"):
            pub_r = info.get("publicRoot") or ""
            return Path(pub_r).resolve() if pub_r else (RUNTIME_DIR / "public").resolve()
    return default_isolated


def stage_preview_bundle(
    proj: dict,
    proj_dir: Path,
    out_dir: Path,
    chapters: list[dict],
    slug: str,
    fps: int,
    mode_name: str,
) -> tuple[Path, Path, str, Path]:
    """
    Persistently stage chapter WAVs & visual media into isolated `<public_root>/<preview_key>/`
    with mtime+size content-hashed asset filenames (preventing stale browser `<audio>`/`<video>` caching)
    and atomically write:
      1. `<public_root>/<preview_key>/preview_bundle.json` (per-project preview payload)
      2. `<out_dir>/preview_<slug>_studio_props.json` (lightweight startup & `bundleVersion` hot-reload trigger)
      3. `<out_dir>/preview_<slug>_props.json` (full chapter+waveform bundle for tooling & inspection)
    """
    public_root = resolve_project_public_root(proj_dir, out_dir, slug)
    preview_rel = resolve_preview_key(slug, proj_dir, public_root=public_root)
    preview_pub_dir = public_root / preview_rel
    preview_pub_dir.mkdir(parents=True, exist_ok=True)

    total_ch = len(chapters)
    all_ch_durs = [c_item["chapterDurationSec"] for c_item in chapters]
    chapter_payloads: list[dict] = []
    keep_files: set[str] = {"preview_bundle.json"}

    for ch in chapters:
        c_num = ch["chapterIndex"]
        audio_abs = ch.get("audioAbsPath", "")
        audio_rel_path = ""
        if audio_abs and Path(audio_abs).is_file():
            a_path = Path(audio_abs)
            a_st = a_path.stat()
            a_sig = sha256_str(f"{a_path}|{a_st.st_size}|{a_st.st_mtime_ns}")[:8]
            audio_name = f"chap_{c_num:02d}_{a_sig}.wav"
            dst_wav = preview_pub_dir / audio_name
            if not dst_wav.is_file():
                shutil.copy2(audio_abs, dst_wav)
            keep_files.add(audio_name)
            audio_rel_path = f"{preview_rel}/{audio_name}"
            waveform_frames = compute_voice_waveform_frames(audio_abs, fps=fps, n_bars=16)
        else:
            waveform_frames = compute_synthetic_waveform_frames(
                ch.get("captions", []), ch["chapterDurationSec"], fps=fps, n_bars=16
            )

        staged_scenes = json.loads(json.dumps(ch["scenes"]))
        for sc in staged_scenes:
            d = sc.get("data", {})
            for field in ("videoFile", "avatarFile", "imageFile"):
                raw_ref = d.get(field)
                if not raw_ref:
                    continue
                src_f = (proj_dir / raw_ref).resolve()
                if src_f.is_file():
                    f_st = src_f.stat()
                    f_sig = sha256_str(f"{src_f}|{f_st.st_size}|{f_st.st_mtime_ns}")[:8]
                    dst_name = f"{src_f.stem}_{f_sig}{src_f.suffix}"
                    dst_f = preview_pub_dir / dst_name
                    if not dst_f.is_file():
                        shutil.copy2(src_f, dst_f)
                    keep_files.add(dst_name)
                    d[field] = f"{preview_rel}/{dst_name}"
                else:
                    # Graceful placeholder during --dry-preview before Chrome captures run
                    d[field] = ""
                    if field == "videoFile" and not d.get("placeholderLabel"):
                        d["placeholderLabel"] = f"Preview Pending Capture · {Path(raw_ref).name}"

        chapter_payloads.append({
            "fps": fps,
            "chapterIndex": c_num,
            "totalChapters": total_ch,
            "chapterTitle": ch["chapterTitle"],
            "chapterStartOffsetSec": ch["chapterStartOffsetSec"],
            "chapterDurationSec": ch["chapterDurationSec"],
            "globalTotalDurationSec": ch["globalTotalDurationSec"],
            "chapterDurationsSec": all_ch_durs,
            "audioFile": audio_rel_path,
            "showWaveform": bool(proj.get("show_waveform", True)),
            "subtitleFontSize": int(proj.get("subtitle_font_size", 56)),
            "waveform": waveform_frames,
            "scenes": staged_scenes,
            "captions": ch["captions"],
        })

    # Prune superseded hashed WAV/MP4 copies inside this project's isolated preview folder
    for existing_f in preview_pub_dir.iterdir():
        if existing_f.is_file() and existing_f.name not in keep_files:
            existing_f.unlink(missing_ok=True)

    resolved_proj_dir = str(proj_dir.resolve())
    project_title = proj.get("title", slug)
    bundle_version = sha256_str(
        json.dumps({"mode": mode_name, "title": project_title, "chapters": chapter_payloads}, ensure_ascii=False, sort_keys=True)
    )[:12]
    identity_meta = {
        "slug": slug,
        "previewKey": preview_rel,
        "projectDir": resolved_proj_dir,
        "projectTitle": project_title,
        "publicRoot": str(public_root),
        "bundleVersion": bundle_version,
        "mode": mode_name,
    }
    full_bundle = {
        **identity_meta,
        "chapters": chapter_payloads,
        "payload": chapter_payloads[0] if chapter_payloads else {},
    }

    preview_props_path = out_dir / f"preview_{slug}_props.json"
    studio_props_path = out_dir / f"preview_{slug}_studio_props.json"
    per_project_pub_json = preview_pub_dir / "preview_bundle.json"

    # Write preview_bundle.json BEFORE bumping studio_props_path (bundleVersion) so 100ms watchFile sees ready bundle!
    atomic_write_json(per_project_pub_json, full_bundle)
    atomic_write_json(preview_props_path, full_bundle)
    atomic_write_json(studio_props_path, identity_meta)
    return preview_props_path, studio_props_path, preview_rel, public_root


def _kill_port_listeners(port: int) -> bool:
    killed = False
    try:
        res = subprocess.run(
            ["/usr/sbin/lsof", "-ti", f"TCP:{int(port)}", "-sTCP:LISTEN"],
            capture_output=True,
            text=True,
            check=False,
        )
        for line in (res.stdout or "").splitlines():
            line = line.strip()
            if line.isdigit():
                try:
                    os.kill(int(line), py_signal.SIGTERM)
                    killed = True
                except Exception:
                    pass
    except Exception:
        pass
    return killed


def stop_project_studio(proj_dir: Path, out_dir: Path, slug: str) -> bool:
    """Stop only the Remotion Studio instance belonging to this project, leaving other agents' ports untouched."""
    stopped = False
    PREVIEW_LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(PREVIEW_LOCK_PATH, "a+", encoding="utf-8") as lock_f:
        fcntl.flock(lock_f.fileno(), fcntl.LOCK_EX)
        reg = _load_preview_registry()
        dir_key = str(proj_dir.resolve())
        entry = reg.get(dir_key) or {}
        pid = entry.get("pid")
        cand_ports: list[int] = []
        if entry.get("port"):
            cand_ports.append(int(entry["port"]))
        for p in range(PREVIEW_BASE_PORT, PREVIEW_BASE_PORT + PREVIEW_MAX_SCAN):
            if p not in cand_ports:
                cand_ports.append(p)

        for port in cand_ports:
            info = inspect_studio_port(int(port))
            if _port_matches_project(info, proj_dir, slug, info.get("previewKey") or f"preview_{slug}"):
                if pid:
                    try:
                        os.killpg(os.getpgid(int(pid)), py_signal.SIGTERM)
                        stopped = True
                    except Exception:
                        try:
                            os.kill(int(pid), py_signal.SIGTERM)
                            stopped = True
                        except Exception:
                            pass
                if _kill_port_listeners(int(port)):
                    stopped = True
        reg.pop(dir_key, None)
        _save_preview_registry(reg)
    for fn in ("preview_server.json", "preview_url.txt"):
        (out_dir / fn).unlink(missing_ok=True)
    return stopped


def launch_or_refresh_studio(
    preview_props_path: Path,
    studio_props_path: Path,
    proj_dir: Path,
    out_dir: Path,
    slug: str,
    preview_key: str,
    public_root: Path,
    project_title: str,
    requested_port: int | None = None,
    no_studio: bool = False,
    no_open: bool = False,
    foreground: bool = False,
) -> int | None:
    use_custom_pub = public_root.resolve() != (RUNTIME_DIR / "public").resolve()
    pub_flag_str = f" --public-dir={public_root}" if use_custom_pub else ""
    if no_studio:
        hint_port = requested_port or PREVIEW_BASE_PORT
        print(f"==> [Preview Staged] Bundle written to: {public_root / preview_key / 'preview_bundle.json'}")
        print(f"    Props written to: {preview_props_path}")
        print(
            f"    To launch Studio manually: (cd {RUNTIME_DIR} && {REMOTION_BIN} studio src/index.ts "
            f"--port={hint_port}{pub_flag_str} --props={studio_props_path})"
        )
        return None

    PREVIEW_LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(PREVIEW_LOCK_PATH, "a+", encoding="utf-8") as lock_f:
        fcntl.flock(lock_f.fileno(), fcntl.LOCK_EX)

        reg = _load_preview_registry()
        dir_key = str(proj_dir.resolve())
        cached_port = None
        local_srv_file = out_dir / "preview_server.json"
        local_url_file = out_dir / "preview_url.txt"
        if local_srv_file.is_file():
            try:
                cached_port = int(json.loads(local_srv_file.read_text(encoding="utf-8")).get("port"))
            except Exception:
                cached_port = None
        if cached_port is None and dir_key in reg:
            try:
                cached_port = int(reg[dir_key].get("port"))
            except Exception:
                cached_port = None

        port, already_running, conflict_info = choose_studio_port_from_states(
            proj_dir=proj_dir,
            slug=slug,
            preview_key=preview_key,
            requested_port=requested_port,
            cached_port=cached_port,
            inspector=inspect_studio_port,
        )
        url = f"http://localhost:{port}"

        if conflict_info is not None:
            other_owner = conflict_info.get("projectTitle") or conflict_info.get("slug") or "another service"
            print(
                f"==> [Port Conflict Avoided] Port {requested_port} is busy serving '{other_owner}'; "
                f"isolated '{slug}' onto port {port} ({url})."
            )
        elif requested_port is None and port != PREVIEW_BASE_PORT and not already_running:
            print(
                f"==> [Multi-Agent Isolation] Port {PREVIEW_BASE_PORT} is occupied by another project; "
                f"auto-assigned isolated port {port} ({url}) for '{slug}'."
            )

        if already_running:
            srv_meta = {
                "port": port,
                "url": url,
                "slug": slug,
                "previewKey": preview_key,
                "publicRoot": str(public_root),
                "projectDir": dir_key,
                "projectTitle": project_title,
                "propsPath": str(studio_props_path),
                "updatedAt": round(time.time(), 2),
                "pid": reg.get(dir_key, {}).get("pid"),
            }
            reg[dir_key] = srv_meta
            _save_preview_registry(reg)
            atomic_write_json(local_srv_file, srv_meta)
            local_url_file.write_text(f"{url}\n", encoding="utf-8")
            print(f"==> [Live Reload] Remotion Studio for '{slug}' is already running at {url}!")
            print(f"    Updated {preview_key}/preview_bundle.json — open tab hot-reloaded in <200ms with zero impact on other ports.")
            return port

        cmd = [
            str(REMOTION_BIN),
            "studio",
            "src/index.ts",
            f"--port={port}",
            f"--props={studio_props_path}",
        ]
        if use_custom_pub:
            cmd.append(f"--public-dir={public_root}")
        if no_open:
            cmd.append("--no-open")

        if foreground:
            # Release lock right before blocking in interactive foreground mode
            fcntl.flock(lock_f.fileno(), fcntl.LOCK_UN)
            local_url_file.write_text(f"{url}\n", encoding="utf-8")
            print(f"==> Starting Remotion Studio foreground preview for '{slug}' at {url} (Ctrl+C to stop)...")
            subprocess.run(cmd, cwd=str(RUNTIME_DIR), check=True)
            return port

        log_dir = out_dir / ".vstudio_cache"
        log_dir.mkdir(parents=True, exist_ok=True)
        log_path = log_dir / f"remotion_studio_{port}.log"
        log_f = open(log_path, "ab")
        try:
            proc = subprocess.Popen(
                cmd,
                cwd=str(RUNTIME_DIR),
                stdin=subprocess.DEVNULL,
                stdout=log_f,
                stderr=log_f,
                start_new_session=True,
                close_fds=True,
            )
        finally:
            log_f.close()

        # Hold the port lock briefly until the new Studio binds TCP so simultaneous agents never race on the same port
        ready = False
        for _ in range(80):
            if proc.poll() is not None:
                tail = log_path.read_text(encoding="utf-8", errors="ignore")[-1200:] if log_path.is_file() else ""
                raise RuntimeError(f"Remotion Studio failed to start on port {port} (exit {proc.returncode}):\n{tail}")
            if is_port_listening(port):
                ready = True
                break
            time.sleep(0.15)

        if not ready:
            raise RuntimeError(f"Timed out waiting for Remotion Studio to listen on {url}. Check {log_path}")

        srv_meta = {
            "port": port,
            "url": url,
            "pid": proc.pid,
            "slug": slug,
            "previewKey": preview_key,
            "publicRoot": str(public_root),
            "projectDir": dir_key,
            "projectTitle": project_title,
            "propsPath": str(studio_props_path),
            "logPath": str(log_path),
            "updatedAt": round(time.time(), 2),
        }
        reg[dir_key] = srv_meta
        _save_preview_registry(reg)
        atomic_write_json(local_srv_file, srv_meta)
        local_url_file.write_text(f"{url}\n", encoding="utf-8")
        print(f"==> [Studio Ready] Dedicated Remotion Studio for '{slug}' ({project_title}) live at: {url} (PID {proc.pid})")
        return port


def build_remotion_render_cmd(
    remotion_bin: Path,
    comp_id: str,
    chap_mp4: Path,
    export_pub_root: Path,
    props_file: Path,
    chrome_path: str,
    render_scale: int = 1,
    crf: int = 17,
    hardware_encoding: bool = False,
    concurrency: str | None = None,
    verbose_render: bool = False,
    entry_point: str = "src/index.ts",
    use_prebuilt_bundle: bool = False,
) -> list[str]:
    """
    Build Remotion chapter render CLI arguments.
    Defaults to software `libx264 --crf=17` (with B-frames + static macroblock skip) across both 1080p and 4K,
    keeping 6-7 min 4K60 editorial videos around ~80-110 MB instead of 600-720 MB VideoToolbox CBR bloat.
    """
    cmd = [
        str(remotion_bin),
        "render",
        entry_point,
        comp_id,
        str(chap_mp4),
    ]
    if not use_prebuilt_bundle:
        cmd.append(f"--public-dir={export_pub_root}")
    cmd.extend([
        f"--props={props_file}",
        f"--browser-executable={chrome_path}",
        "--codec=h264",
        "--pixel-format=yuv420p",
    ])
    if not verbose_render:
        cmd.extend(["--quiet", "--log=error"])
    if render_scale == 2:
        cmd.append("--scale=2")
    if hardware_encoding:
        cmd.extend([
            "--hardware-acceleration=if-possible",
            "--video-bitrate=16M" if render_scale == 2 else "--video-bitrate=8M",
        ])
    else:
        cmd.append(f"--crf={int(crf)}")
    if concurrency:
        cmd.append(f"--concurrency={concurrency}")
    return cmd


def main():
    parser = argparse.ArgumentParser(description="AGY video-studio Master Builder (16:9 Widescreen + Isolated Multi-Project Studio Preview)")
    parser.add_argument("--project", required=False, help="Path to video_project.json")
    parser.add_argument("--out-dir", required=False, help="Output directory for MP4, SRT, and preview props")
    parser.add_argument("--aspects", default="16x9", help="Deprecated/compatibility flag; always renders 16x9 (1920x1080)")
    parser.add_argument("--voice", type=str, default=None, help="Override voice ID or alias from voices/registry.json (e.g. hahaxiong, female_01, 女声)")
    parser.add_argument("--speed", type=float, default=None, help="Override TTS speed_factor")
    parser.add_argument("--fps", type=int, default=None, help="Override video frame rate (e.g. 30 or 60)")
    parser.add_argument("--resolution", choices=["1080p", "4k"], default=None, help="Output resolution preset: 1080p (1920x1080, scale=1) or 4k (3840x2160, scale=2)")
    parser.add_argument("--crf", type=int, default=17, help="libx264 Constant Rate Factor quality (default: 17; keeps 4K60 sharp & compact at ~80-110MB)")
    parser.add_argument("--hardware-encoding", action="store_true", help="Opt-in to VideoToolbox hardware encoding instead of default compact libx264 CRF")
    parser.add_argument("--concurrency", type=str, default=None, help="Remotion render concurrency (e.g. '12' or '75%%')")
    parser.add_argument("--voice-file", type=str, default=None, help="Optional raw human .wav/.m4a for passthrough mode")
    parser.add_argument("--lint-only", action="store_true")
    parser.add_argument("--strict-sync", action="store_true", help="Raise error on any CJK mismatch between display_text and tts_text")
    parser.add_argument("--dry-preview", action="store_true", help="Gate 1 (<2s): Silent layout & pacing preview in Remotion Studio (skips TTS, captures & MP4 render)")
    parser.add_argument("--preview", action="store_true", help="Gate 2 (~1m): Synthesize voice + align + capture web streams, then preview full video in isolated Remotion Studio without MP4 encoding")
    parser.add_argument("--export", action="store_true", help="Gate 3: Render & losslessly stitch final 16:9 MP4 master (default when --dry-preview/--preview are omitted)")
    parser.add_argument("--preview-port", type=int, default=None, help="Optional preferred port for Remotion Studio; auto-assigns an isolated port starting from 3310 if omitted or occupied by another project")
    parser.add_argument("--foreground-studio", action="store_true", help="Run Remotion Studio in foreground blocking mode instead of detached background daemon")
    parser.add_argument("--list-studios", action="store_true", help="List all active Remotion Studio preview servers across ports 3310..3359 and exit")
    parser.add_argument("--describe-primitives", type=str, default=None, help="Print exact JSON schema & sub-mode notes for comma-separated primitives (e.g. 'chapter_card,flow_3node') and exit")
    parser.add_argument("--stop-studio", action="store_true", help="Stop the background Remotion Studio server belonging to --project and exit")
    parser.add_argument("--no-studio", action="store_true", help="In --dry-preview/--preview mode, stage preview bundle & exit immediately without starting Remotion Studio process")
    parser.add_argument("--no-open", action="store_true", help="Start Remotion Studio server without auto-opening a browser window")
    parser.add_argument("--verbose-render", action="store_true", help="Show verbose per-frame Remotion render logs instead of clean --log=error output")
    parser.add_argument("--no-qa-sheet", action="store_true", help="Skip generating the post-export 2x3 QA contact sheet image")
    parser.add_argument("--force-render", action="store_true")
    args = parser.parse_args()

    if args.describe_primitives:
        print(describe_primitives(args.describe_primitives))
        return

    if args.list_studios:
        studios = list_active_studios()
        if not studios:
            print("No active Remotion Studio preview servers found on ports 3310..3359.")
        else:
            print(f"Active Remotion Studio Preview Servers ({len(studios)}):")
            for s in studios:
                print(
                    f"  http://localhost:{s['port']} | slug={s.get('slug') or '?'} | "
                    f"title={s.get('projectTitle') or '-'} | dir={s.get('projectDir') or '(legacy)'}"
                )
        return

    if not args.project or not args.out_dir:
        parser.error("the following arguments are required: --project, --out-dir")

    if args.dry_preview and args.preview:
        raise ValueError("Choose either --dry-preview (silent fast layout check) or --preview (full voice+capture preview), not both.")

    proj_path = Path(args.project).resolve()
    proj_dir = proj_path.parent
    proj = json.loads(proj_path.read_text(encoding="utf-8"))
    slug = proj.get("slug", proj_path.stem)

    if args.stop_studio:
        out_dir_stop = Path(args.out_dir).resolve()
        was_stopped = stop_project_studio(proj_dir, out_dir_stop, slug)
        print(f"==> [{'Stopped' if was_stopped else 'No Running Studio Found'}] Project '{slug}' ({proj_dir})")
        return

    warnings = lint_project(proj, strict_sync=args.strict_sync, voice_override=args.voice)
    for w in warnings:
        print("LINT WARN:", w)
    if args.lint_only:
        print("Lint passed!")
        return

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    cache_dir = out_dir / ".vstudio_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    project_title = proj.get("title", slug)
    speed = args.speed or float(proj.get("speed_factor", 1.06))
    fps = int(args.fps or proj.get("fps", 30))
    resolution = (args.resolution or proj.get("resolution") or "1080p").lower()
    render_scale = 2 if resolution == "4k" else 1

    # Gate 1: Instant Silent Layout & Pacing Preview (--dry-preview)
    if args.dry_preview:
        chapters = build_chapters_dry_preview_mode(proj, speed_default=speed, fps=fps)
        print_chapter_timeline_summary(chapters, "DRY-PREVIEW (Silent Layout Check)")
        preview_props_path, studio_props_path, preview_key, public_root = stage_preview_bundle(
            proj=proj,
            proj_dir=proj_dir,
            out_dir=out_dir,
            chapters=chapters,
            slug=slug,
            fps=fps,
            mode_name="dry-preview",
        )
        launch_or_refresh_studio(
            preview_props_path=preview_props_path,
            studio_props_path=studio_props_path,
            proj_dir=proj_dir,
            out_dir=out_dir,
            slug=slug,
            preview_key=preview_key,
            public_root=public_root,
            project_title=project_title,
            requested_port=args.preview_port,
            no_studio=args.no_studio,
            no_open=args.no_open,
            foreground=args.foreground_studio,
        )
        return

    # 1. Synthesize & align chapters FIRST so dynamic web captures can match exact spoken scene durations!
    voice_file = args.voice_file or proj.get("raw_voice_path")
    if voice_file or proj.get("voice_mode") == "passthrough":
        if not voice_file:
            raise ValueError("Passthrough mode requires --voice-file or 'raw_voice_path' in project JSON.")
        chapters = build_chapters_passthrough_mode(proj, (proj_dir / voice_file).resolve(), cache_dir, fps=fps)
    else:
        chapters = build_chapters_clone_mode(proj, cache_dir, speed_default=speed, fps=fps, voice_override=args.voice)

    scene_dur_map = {
        sc_o["id"]: sc_o["duration"]
        for ch_o in chapters
        for sc_o in ch_o.get("scenes", [])
    }

    # 2. Execute automated Chrome 60fps captures (auto-extending durationSec to match scene voiceover if sceneId linked!)
    for cap_spec in proj.get("captures", []):
        target_mp4 = (proj_dir / cap_spec["output"]).resolve()
        resolved_spec = dict(cap_spec)
        resolved_spec["output"] = str(target_mp4)
        linked_sc = cap_spec.get("sceneId")
        if linked_sc and linked_sc in scene_dur_map:
            synced_dur = np.ceil((scene_dur_map[linked_sc] + 0.35) * 2.0) / 2.0
            resolved_spec["durationSec"] = float(max(float(cap_spec.get("durationSec", 4.5)), synced_dur))
        spec_json = json.dumps(resolved_spec, ensure_ascii=False, sort_keys=True, indent=2)
        spec_hash = sha256_str(spec_json)
        spec_marker = cache_dir / f"cap_{spec_hash}.json"
        if args.force_render or not target_mp4.exists() or not spec_marker.exists():
            spec_pending = cache_dir / f"cap_{spec_hash}.{os.getpid()}.pending.json"
            try:
                spec_pending.write_text(spec_json, encoding="utf-8")
                subprocess.run(["node", str(CAPTURE_SCRIPT), "--spec", str(spec_pending)], check=True)
                spec_pending.replace(spec_marker)
            finally:
                spec_pending.unlink(missing_ok=True)

    export_srt(chapters, out_dir / f"{slug}.srt")

    # Gate 2: Full Audio + Captures Real-Time Browser Preview (--preview, zero MP4 encoding wait!)
    if args.preview and not args.export:
        print_chapter_timeline_summary(chapters, "FULL PREVIEW (Real Voice + 60fps Captures)")
        preview_props_path, studio_props_path, preview_key, public_root = stage_preview_bundle(
            proj=proj,
            proj_dir=proj_dir,
            out_dir=out_dir,
            chapters=chapters,
            slug=slug,
            fps=fps,
            mode_name="preview",
        )
        launch_or_refresh_studio(
            preview_props_path=preview_props_path,
            studio_props_path=studio_props_path,
            proj_dir=proj_dir,
            out_dir=out_dir,
            slug=slug,
            preview_key=preview_key,
            public_root=public_root,
            project_title=project_title,
            requested_port=args.preview_port,
            no_studio=args.no_studio,
            no_open=args.no_open,
            foreground=args.foreground_studio,
        )
        return

    # 3. Stage media into per-process isolated `--public-dir` (zero shared runtime/public bloat!) & render in 16:9
    stable_job_rel = f"job_{slug}"
    job_rel = f"job_{slug}_{os.getpid()}"
    export_pub_root = cache_dir / f"export_public_{os.getpid()}"
    export_bundle_dir = cache_dir / f"export_bundle_{os.getpid()}"
    job_pub_dir = export_pub_root / job_rel
    runtime_src_hash = compute_runtime_source_hash()
    remotion_quiet_flags = ["--log=info"] if args.verbose_render else ["--quiet", "--log=error"]

    total_ch = len(chapters)
    comp_id = "Studio16x9"
    chap_mp4s = []

    try:
        job_pub_dir.mkdir(parents=True, exist_ok=True)
        chapter_jobs: list[dict] = []

        for ch in chapters:
            c_num = ch["chapterIndex"]
            audio_name = f"chap_{c_num:02d}.wav"
            shutil.copy2(ch["audioAbsPath"], job_pub_dir / audio_name)

            # Stage any scene videoFile / avatarFile paths relative to project dir
            staged_scenes = json.loads(json.dumps(ch["scenes"]))
            latest_asset_mtime = 0.0
            for sc in staged_scenes:
                d = sc.get("data", {})
                for field in ("videoFile", "avatarFile", "imageFile"):
                    if d.get(field):
                        src_f = (proj_dir / d[field]).resolve()
                        if src_f.exists():
                            latest_asset_mtime = max(latest_asset_mtime, src_f.stat().st_mtime)
                            dst_name = f"{src_f.stem}_{sha256_str(str(src_f))[:6]}{src_f.suffix}"
                            shutil.copy2(src_f, job_pub_dir / dst_name)
                            d[field] = f"{job_rel}/{dst_name}"

            waveform_frames = compute_voice_waveform_frames(ch["audioAbsPath"], fps=fps, n_bars=16)

            payload = {
                "fps": fps,
                "chapterIndex": c_num,
                "totalChapters": total_ch,
                "chapterTitle": ch["chapterTitle"],
                "chapterStartOffsetSec": ch["chapterStartOffsetSec"],
                "chapterDurationSec": ch["chapterDurationSec"],
                "globalTotalDurationSec": ch["globalTotalDurationSec"],
                "chapterDurationsSec": [c_item["chapterDurationSec"] for c_item in chapters],
                "audioFile": f"{job_rel}/{audio_name}",
                "showWaveform": bool(proj.get("show_waveform", True)),
                "subtitleFontSize": int(proj.get("subtitle_font_size", 56)),
                "waveform": waveform_frames,
                "scenes": staged_scenes,
                "captions": ch["captions"],
            }
            props_json = json.dumps({"payload": payload}, ensure_ascii=False, sort_keys=True)
            stable_props_for_hash = props_json.replace(f"{job_rel}/", f"{stable_job_rel}/")
            scale_sig = "" if render_scale == 1 else f"|scale={render_scale}"
            enc_sig = "|hw" if args.hardware_encoding else ("" if int(args.crf) == 17 else f"|crf={int(args.crf)}")
            render_key = sha256_str(
                stable_props_for_hash + "|" + Path(ch["audioAbsPath"]).name + "|" + runtime_src_hash + scale_sig + enc_sig
            )
            spec_tag = "16x9" if (render_scale == 1 and fps == 30) else f"{resolution}_{fps}fps"
            chap_mp4 = cache_dir / f"render_{slug}_{spec_tag}_ch{c_num:02d}_{render_key}.mp4"
            props_file = cache_dir / f"props_{slug}_{spec_tag}_ch{c_num:02d}.json"
            props_file.write_text(props_json, encoding="utf-8")
            asset_updated = chap_mp4.exists() and (latest_asset_mtime > chap_mp4.stat().st_mtime)
            needs_render = bool(args.force_render or not chap_mp4.exists() or asset_updated)
            chapter_jobs.append(
                {
                    "c_num": c_num,
                    "ch": ch,
                    "spec_tag": spec_tag,
                    "chap_mp4": chap_mp4,
                    "props_file": props_file,
                    "needs_render": needs_render,
                }
            )

        num_to_render = sum(1 for item in chapter_jobs if item["needs_render"])
        render_entry = "src/index.ts"
        use_prebuilt_bundle = False
        if num_to_render >= 2:
            print(f"[Bundle] Compiling shared Remotion bundle once for {num_to_render} chapters...")
            subprocess.run([
                str(REMOTION_BIN), "bundle", "src/index.ts",
                f"--public-dir={export_pub_root}",
                f"--out-dir={export_bundle_dir}",
                *remotion_quiet_flags,
            ], cwd=str(RUNTIME_DIR), check=True)
            render_entry = str(export_bundle_dir)
            use_prebuilt_bundle = True

        for job in chapter_jobs:
            c_num = job["c_num"]
            ch = job["ch"]
            spec_tag = job["spec_tag"]
            chap_mp4 = job["chap_mp4"]
            props_file = job["props_file"]

            if job["needs_render"]:
                res_desc = "3840x2160 4K" if render_scale == 2 else "1920x1080"
                print(f"[Render {res_desc} @ {fps}fps] Chapter {c_num}/{total_ch} ({ch['chapterDurationSec']}s)...")
                render_cmd = build_remotion_render_cmd(
                    remotion_bin=REMOTION_BIN,
                    comp_id=comp_id,
                    chap_mp4=chap_mp4,
                    export_pub_root=export_pub_root,
                    props_file=props_file,
                    chrome_path=CHROME_PATH,
                    render_scale=render_scale,
                    crf=args.crf,
                    hardware_encoding=args.hardware_encoding,
                    concurrency=args.concurrency,
                    verbose_render=args.verbose_render,
                    entry_point=render_entry,
                    use_prebuilt_bundle=use_prebuilt_bundle,
                )
                subprocess.run(render_cmd, cwd=str(RUNTIME_DIR), check=True)
            else:
                print(f"[Cache Hit {spec_tag}] Chapter {c_num}/{total_ch} unchanged -> skipping render!")

            chap_mp4s.append(chap_mp4)

        if render_scale == 2:
            out_suffix = "4k60" if fps == 60 else f"4k_{fps}fps"
        elif fps != 30:
            out_suffix = f"16x9_{fps}fps"
        else:
            out_suffix = "16x9"
        final_mp4 = out_dir / f"{slug}_{out_suffix}.mp4"
        if len(chap_mp4s) == 1:
            shutil.copy2(chap_mp4s[0], final_mp4)
        else:
            # Concatenate lossless PCM chapter WAVs directly & mux onto concatenated H.264 video
            # to eliminate any per-chapter AAC encoder priming sample drift across 10-minute videos!
            concat_txt = cache_dir / f"concat_{slug}_{out_suffix}.txt"
            concat_txt.write_text("\n".join(f"file '{_ffmpeg_concat_escape(p)}'" for p in chap_mp4s) + "\n", encoding="utf-8")
            master_pcm = np.concatenate([sf.read(ch["audioAbsPath"], dtype="float32")[0] for ch in chapters])
            master_wav_all = cache_dir / f"master_{slug}_full.wav"
            sf.write(str(master_wav_all), master_pcm, 48000, subtype="PCM_16")
            subprocess.run([
                FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
                "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-i", str(master_wav_all),
                "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-movflags", "+faststart", str(final_mp4)
            ], check=True)

        total_dur_sec = float(chapters[0]["globalTotalDurationSec"])
        print(f"==> Finished {out_suffix} Master Video ({total_dur_sec}s): {final_mp4}")
        if not args.no_qa_sheet:
            qa_sheet_path = out_dir / f"{slug}_qa_sheet.jpg"
            if generate_qa_contact_sheet(final_mp4, qa_sheet_path, total_dur_sec):
                print(f"==> QA Contact Sheet (6-frame 2x3 grid): {qa_sheet_path}")
    finally:
        # Clean temporary per-process export public root & bundle dir
        shutil.rmtree(export_pub_root, ignore_errors=True)
        shutil.rmtree(export_bundle_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
