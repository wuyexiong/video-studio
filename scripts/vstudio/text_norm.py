"""Compact clause shorthand expansion and bilingual CJK + tech English G2P text normalization."""

import re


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
