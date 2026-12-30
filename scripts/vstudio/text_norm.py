"""Compact clause shorthand expansion and bilingual CJK + tech English G2P text normalization."""

from __future__ import annotations

import re

from .en_num_norm import (
    _EN_ONES,
    _EN_SCALES,
    _EN_SPELLED_ACRONYMS,
    _EN_TENS,
    _split_en_hyphens_preserving_numbers,
    _verbalize_en_number,
    verbalize_en_cardinal,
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


_REVIEW_TEXT_KEYS = (
    "review_text",
    "reviewText",
    "zh_text",
    "zhText",
    "review_zh",
    "reviewZh",
    "translation",
    "zh",
)


def extract_clause_review_text(cl: object) -> str:
    """Extract optional preview-only reference translation (e.g. Chinese gloss for English scripts)."""
    if not isinstance(cl, dict):
        return ""
    for key in _REVIEW_TEXT_KEYS:
        val = cl.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return ""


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
    rev_txt = extract_clause_review_text(out)
    if rev_txt:
        out["review_text"] = rev_txt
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
    "CRM", "ERP", "CMS", "SKU", "SOP", "OKR", "FAQ", "ROI", "ARR", "MRR", "NRR", "GRR", "LTV", "CAC",
    "CPC", "CPM", "CTR", "KPI", "NPS", "GEO", "MVP", "GTM", "AFF", "CJ", "WP", "YC", "CEO", "CTO", "CFO",
    "COO", "IPO", "SSO", "ADHD", "MIT", "VPN", "VPS", "NAS", "USB", "SSD", "HDD", "OS", "IO", "IP", "ID",
    "UTF", "RTX", "GTX", "RFC",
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


_ZH_DIGITS = "零一二三四五六七八九"

_ZH_QUANTIFIER_PATTERN = (
    r"(?:"
    r"万亿|千亿|百亿|十亿|千万|百万|十万|"
    r"万美元|亿美元|万欧元|万英镑|万人民币|"
    r"人民币|美元|美金|欧元|英镑|日元|港币|块钱|毛钱|"
    r"毫秒|微秒|分钟|小时|星期|个月|摄氏度|"
    r"平方厘米|平方米|平方公里|立方米|"
    r"毫克|千克|公斤|公里|千米|厘米|毫米|微米|毫升|像素|分贝|百分点|"
    r"亿|万|千|百|"
    r"次|遍|回|趟|番|倍|折|成|"
    r"个|位|名|人|家|户|店|所|座|"
    r"条|篇|章|节|幕|集|期|季|部|本|页(?!面)|行|列|字|词|句|段|封|则|道|项|例|起|笔|单|款|种|类|样|套|批|组|群|队|轮|波|步|招|关|层|级|档|代|届|场|首|幅|帧|份|堂|门|顿|宗|"
    r"张|片|块|颗|粒|只|支|根|把|件|台|架|辆|艘|枚|顶|双|对|杯|碗|盘|盒|瓶|罐|包|袋|栋|间|"
    r"秒|天|周|岁|克|斤|两|吨|米|升|度|元|角|毛|"
    r"点(?!\d)|分(?!辨|析|布|支)|年"
    r")"
)


def _zh_section_under_10k(n: int, leading_liang: bool = False, has_higher: bool = False) -> str:
    if n == 0:
        return ""
    parts: list[str] = []
    th, rem = divmod(n, 1000)
    h, rem = divmod(rem, 100)
    t, o = divmod(rem, 10)

    need_zero = has_higher and th == 0
    if th:
        parts.append("两千" if (th == 2 and leading_liang) else f"{_ZH_DIGITS[th]}千")
    if h:
        if need_zero:
            parts.append("零")
            need_zero = False
        parts.append("两百" if (h == 2 and leading_liang) else f"{_ZH_DIGITS[h]}百")
    elif th and (t or o):
        need_zero = True

    if t:
        if need_zero:
            parts.append("零")
            need_zero = False
        if t == 1 and th == 0 and h == 0 and not has_higher:
            parts.append("十")
        else:
            parts.append(f"{_ZH_DIGITS[t]}十")
    elif h and o:
        need_zero = True

    if o:
        if need_zero:
            parts.append("零")
        parts.append(_ZH_DIGITS[o])

    return "".join(parts)


def verbalize_zh_cardinal(num_str: str, colloquial_liang: bool = True) -> str:
    """
    Convert an Arabic integer or decimal string into natural broadcast Mandarin:
    - Applies colloquial '两' before quantifiers/magnitudes ('2' -> '两', '200' -> '两百', '2000' -> '两千', '20000' -> '两万')
      while keeping '二' in tens/ones ('12' -> '十二', '20' -> '二十', '22' -> '二十二', '102' -> '一百零二'),
      decimals ('0.5' -> '零点五', '2.5' -> '二点五'), ordinals, percentages, and the '两' weight unit.
    """
    s = str(num_str).strip()
    if not s:
        return s
    neg = ""
    if s.startswith("-"):
        neg = "负"
        s = s[1:]
    if "." in s:
        int_part, dec_part = s.split(".", 1)
        int_zh = verbalize_zh_cardinal(int_part or "0", colloquial_liang=False)
        dec_zh = "".join(_ZH_DIGITS[int(ch)] for ch in dec_part if ch.isdigit())
        return f"{neg}{int_zh}点{dec_zh}" if dec_zh else f"{neg}{int_zh}"

    if not s.isdigit():
        return num_str
    val = int(s)
    if val == 0:
        return "零"
    if val == 2:
        return f"{neg}{'两' if colloquial_liang else '二'}"
    if val < 10:
        return f"{neg}{_ZH_DIGITS[val]}"
    if val >= 10**12:
        return neg + "".join(_ZH_DIGITS[int(ch)] for ch in s)

    yi, rem_yi = divmod(val, 10**8)
    wan, rem_wan = divmod(rem_yi, 10**4)

    out: list[str] = []
    if yi:
        out.append("两亿" if (yi == 2 and colloquial_liang) else _zh_section_under_10k(yi, leading_liang=colloquial_liang) + "亿")
    if wan:
        if yi and wan < 1000:
            out.append("零")
        out.append("两万" if (wan == 2 and colloquial_liang) else _zh_section_under_10k(wan, leading_liang=colloquial_liang) + "万")
    if rem_wan:
        out.append(_zh_section_under_10k(rem_wan, leading_liang=colloquial_liang, has_higher=bool(yi or wan)))

    return neg + "".join(out)


_ZH_CODE_BEFORE_RE = re.compile(
    r"(?:报错|错误码|错误|状态码|返回码|响应码|返回|端口号|端口|编号|代码|型号|代号|尾号|区号|邮编|房间号|房号|"
    r"工号|学号|密码|验证码|口令|热线|专线|拨打|致电|股票|基金|航班|车次|"
    r"[京沪粤浙苏川渝鲁鄂湘皖闽黑吉辽晋冀豫赣陕甘青琼贵云桂蒙宁新藏津])\s*$"
)

_ZH_CODE_AFTER_RE = re.compile(
    r"^\s*(?:端口号|端口|页面|错误码|错误|报错|异常|状态码|响应码|返回码|编号|"
    r"号楼|号门|号口|号位|号线|号院|号|房间|房号|室|路公交|区号|邮编|热线|专线|"
    r"尾号|工号|学号|单号|货号|型号|版本|版|代号|代码|通道|频道|进制)"
)

_ZH_YEAR_PREP_RE = re.compile(r"(?:早在|直到|截至|回到|进入|到了|于|(?<![存留剩攒])在)\s*$")

_TECH_CODE_PREFIX_WORDS = {
    "HTTP", "HTTPS", "ERR", "ERROR", "PORT", "CODE", "RFC", "ISO", "IEEE",
    "UTF", "SHA", "MD", "RTX", "GTX", "RX", "NO", "NUM", "ID", "TCP", "UDP",
}

_HOTLINE_NUMS = {"110", "119", "120", "122", "12345", "12315"}
_HTTP_STATUS_CODES = {"400", "401", "403", "404", "429", "500", "502", "503", "504"}


def _is_exempt_code_number(text: str, start: int, end: int, num_s: str) -> bool:
    """True when a bare Arabic number in Chinese prose should stay digit-by-digit (port, HTTP code, version, ID)."""
    # Zero-padded identifiers (007, 010, 007921) — decimals like 0.5 are NOT exempt
    if len(num_s) >= 2 and num_s.startswith("0") and "." not in num_s:
        return True
    # 11-digit Chinese mobile phone numbers or 12+ digit long IDs
    if "." not in num_s and (len(num_s) >= 12 or (len(num_s) == 11 and num_s[0] == "1" and num_s[1] in "3456789")):
        return True

    left_ctx = text[:start]
    right_ctx = text[end:]

    # Explicit identifier / port / HTTP status / hotline context before or after
    if _ZH_CODE_BEFORE_RE.search(left_ctx) or _ZH_CODE_AFTER_RE.search(right_ctx):
        return True
    if num_s in _HOTLINE_NUMS and re.search(r"(?:打|拨|叫|报)\s*$", left_ctx):
        return True
    if num_s in _HTTP_STATUS_CODES and re.match(r"^\s*(?:了|的(?=[页报错状]))", right_ctx):
        return True

    # Preceded by an English model/software/tech word + space ('Claude Opus 4.6', 'Python 3.12', 'iOS 18', 'RTX 4090')
    m_en = re.search(r"([A-Za-z][A-Za-z0-9]*)\s+$", left_ctx)
    if m_en:
        prev_word = m_en.group(1)
        if prev_word.upper() in _TECH_CODE_PREFIX_WORDS:
            return True
        if "." in num_s:
            return True
        if num_s.isdigit() and int(num_s) < 100:
            return True

    return False


def _verbalize_zh_quantified_numbers(t: str) -> str:
    """
    Universal Mandarin number verbalizer (default-cardinal + code/version blacklist):
    Pre-verbalizes calendar years, percentages, ordinals, quantified & bare ranges, approximate counts,
    and standalone Chinese cardinals BEFORE GPT-SoVITS's LangSegmenter / RE_DEFAULT_NUM can misread
    3+ digit numbers digit-by-digit ('31000 粉丝' -> '三一零零零粉丝', '500 订阅' -> '五零零订阅'),
    while explicitly exempting ports, HTTP status codes, IDs, model versions, ratios, and timestamps.
    """
    # 1. Calendar year ranges & calendar years ('2022~2026 年' -> '二零二二到二零二六年', '2026 年' -> '二零二六年')
    t = re.sub(
        r"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9._:/\-])((?:19|20)\d{2})\s*[~～\-—至到]\s*((?:19|20)\d{2})\s*年(?:\s+(?=[\u4e00-\u9fff]))?",
        lambda m: (
            "".join(_ZH_DIGITS[int(c)] for c in m.group(1))
            + "到"
            + "".join(_ZH_DIGITS[int(c)] for c in m.group(2))
            + "年"
        ),
        t,
    )
    t = re.sub(
        r"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9.])((?:19|20)\d{2})\s*年(?:\s+(?=[\u4e00-\u9fff]))?",
        lambda m: "".join(_ZH_DIGITS[int(c)] for c in m.group(1)) + "年",
        t,
    )
    # 2. Percentage ranges & percentages ('10~20%' -> '百分之十到二十', '84.5%' -> '百分之八十四点五')
    t = re.sub(
        r"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)\s*[~～\-—至到]\s*(\d+(?:\.\d+)?)\s*%(?:\s+(?=[\u4e00-\u9fff]))?",
        lambda m: f"百分之{verbalize_zh_cardinal(m.group(1), False)}到{verbalize_zh_cardinal(m.group(2), False)}",
        t,
    )
    t = re.sub(
        r"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9.])(-?)(\d+(?:\.\d+)?)\s*%(?:\s+(?=[\u4e00-\u9fff]))?",
        lambda m: f"{'负' if m.group(1) else ''}百分之{verbalize_zh_cardinal(m.group(2), False)}",
        t,
    )
    # 3. Ordinals ('第 1~3' -> '第一到三', '第 2' -> '第二')
    t = re.sub(
        r"第\s*(\d+)\s*[~～\-—至到]\s*(\d+)(?![A-Za-z0-9.])(?:\s+(?=[\u4e00-\u9fff]))?",
        lambda m: f"第{verbalize_zh_cardinal(m.group(1), False)}到{verbalize_zh_cardinal(m.group(2), False)}",
        t,
    )
    t = re.sub(
        r"第\s*(\d+)(?![A-Za-z0-9.])(?:\s+(?=[\u4e00-\u9fff]))?",
        lambda m: f"第{verbalize_zh_cardinal(m.group(1), False)}",
        t,
    )
    # 4. Quantified ranges ('200~300 次' -> '两百到三百次', '3-5 分钟' -> '三到五分钟')
    t = re.sub(
        rf"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)\s*[~～\-—至到]\s*(\d+(?:\.\d+)?)\s*(\+?)\s*({_ZH_QUANTIFIER_PATTERN})(?:\s+(?=[\u4e00-\u9fff]))?",
        lambda m: (
            f"{verbalize_zh_cardinal(m.group(1), colloquial_liang=(m.group(4) != '两'))}"
            f"到{verbalize_zh_cardinal(m.group(2), colloquial_liang=(m.group(4) != '两'))}"
            f"{'多' if m.group(3) else ''}{m.group(4)}"
        ),
        t,
    )

    # 5. Quantified cardinals ('200 次' -> '两百次', '180 万' -> '一百八十万', '200+ 款' -> '两百多款', '前 2 秒' -> '前两秒')
    def _rep_quant(m: re.Match) -> str:
        num_s, approx_mid, plus_sym, unit = m.group(1), m.group(2), m.group(3), m.group(4)
        use_liang = unit != "两"
        extra = approx_mid or ("多" if plus_sym else "")
        return f"{verbalize_zh_cardinal(num_s, colloquial_liang=use_liang)}{extra}{unit}"

    t = re.sub(
        rf"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)\s*([多余]?)\s*(\+?)\s*({_ZH_QUANTIFIER_PATTERN})(?:\s+(?=[\u4e00-\u9fff]))?",
        _rep_quant,
        t,
    )
    # 6. Approximate counts before any CJK noun ('31000 多粉丝' -> '三万一千多粉丝', '500+ 订阅' -> '五百多订阅')
    t = re.sub(
        r"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9.-])(\d+(?:\.\d+)?)\s*(?:([多余])|\+)\s*(?=[\u4e00-\u9fff])",
        lambda m: f"{verbalize_zh_cardinal(m.group(1), colloquial_liang=True)}{m.group(2) or '多'}",
        t,
    )
    # 7. Trailing '+' approximate counts ('涨到 30000+' -> '涨到三万多')
    t = re.sub(
        r"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9.-])(\d+(?:\.\d+)?)\s*\+(?=\s*(?:[，,。！？；：]|$))",
        lambda m: f"{verbalize_zh_cardinal(m.group(1), colloquial_liang=True)}多",
        t,
    )
    # 8. Bare numeric ranges without explicit quantifiers ('200~500 粉丝' -> '两百到五百粉丝', '2022 到 2026' -> '二零二二到二零二六')
    def _rep_bare_range(m: re.Match) -> str:
        a, b = m.group(1), m.group(2)
        if _is_exempt_code_number(t, m.start(1), m.end(1), a) or _is_exempt_code_number(t, m.start(2), m.end(2), b):
            return m.group(0)
        if re.fullmatch(r"(?:19|20)\d{2}", a) and re.fullmatch(r"(?:19|20)\d{2}", b):
            return "".join(_ZH_DIGITS[int(c)] for c in a) + "到" + "".join(_ZH_DIGITS[int(c)] for c in b)
        return (
            f"{verbalize_zh_cardinal(a, colloquial_liang=(float(a) >= 100))}"
            f"到{verbalize_zh_cardinal(b, colloquial_liang=(float(b) >= 100))}"
        )

    t = re.sub(
        r"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9._:/\-])(\d+(?:\.\d+)?)\s*[~～\-—至到]\s*(\d+(?:\.\d+)?)(?![A-Za-z0-9._:/\-])(?:\s+(?=[\u4e00-\u9fff]))?",
        _rep_bare_range,
        t,
    )
    # 9. Universal default-cardinal fallback for any remaining standalone Chinese-context number
    #    ('31000 粉丝' -> '三万一千粉丝', '一共 500 订阅' -> '一共五百订阅', '涨到 12500' -> '涨到一万两千五百'),
    #    skipping blacklisted code/port/HTTP/version/ID contexts.
    def _rep_bare_num(m: re.Match) -> str:
        num_s = m.group(1)
        if _is_exempt_code_number(t, m.start(1), m.end(1), num_s):
            return m.group(0)
        # Bare calendar year right after temporal preposition ('在 2025 实现突破' -> '在二零二五实现突破')
        if re.fullmatch(r"(?:19|20)\d{2}", num_s) and _ZH_YEAR_PREP_RE.search(t[: m.start(1)]):
            return "".join(_ZH_DIGITS[int(c)] for c in num_s)
        return verbalize_zh_cardinal(num_s, colloquial_liang=(float(num_s) >= 100))

    t = re.sub(
        r"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9._:/\-])(\d+(?:\.\d+)?)(?![A-Za-z0-9._:/\-])(?:\s+(?=[\u4e00-\u9fff]))?",
        _rep_bare_num,
        t,
    )
    return t


def _fmt_num_str(val: float) -> str:
    return str(int(round(val))) if abs(val - round(val)) < 1e-6 else f"{val:g}"


def normalize_tts_text(raw: str, lang: str = "zh") -> str:
    """
    Clean bilingual CJK + English product/tech text & numeric symbols for GPT-SoVITS without altering display_text:
    1. Strip thousand-separator commas inside digits ('1,000' -> '1000') so TTS never pauses mid-number.
    2. Expand '$5M'/'$1.5B'/'$50K', '$N', 'Nx' multipliers, 'WxH' dimensions ('1920x1080' -> '一千九百二十乘一千零八十'),
       physical/time units ('50ms' -> '五十毫秒', '28g' -> '二十八克', '0.5s' -> '零点五秒'), and Chinese quantified
       cardinals ('200 次' -> '两百次', '前 2 秒' -> '前两秒') so GPT-SoVITS never misreads 3+ digits as room codes ('二零零').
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
    # 1. Strip thousand commas inside numbers for Chinese path (English path preserves comma vs year distinction)
    if lang != "en":
        while re.search(r"(\d),(\d{3})(?!\d)", t):
            t = re.sub(r"(\d),(\d{3})(?!\d)", r"\1\2", t)

    # Pre-normalize Wi-Fi & B2B/B2C/C2C/D2C/O2O before hyphen or digit rules
    t = re.sub(r"(?<![A-Za-z])Wi-?Fi(?![A-Za-z])", "wifi", t, flags=re.IGNORECASE)
    t = re.sub(r"(?<![A-Za-z])([BCD]2[BC]|O2O)(?![A-Za-z0-9])", lambda m: f"{m.group(1)[0].upper()} to {m.group(1)[2].upper()}", t, flags=re.IGNORECASE)

    # 2. Currency, financial magnitudes ($22M, $1.5B, $50K), dimensions (1920x1080), multipliers (3.2x), units, & cardinals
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
        t = re.sub(
            r"(?:(?<=[\u4e00-\u9fff])\s+)?(?<![A-Za-z0-9.])(?!0[xX])(\d+)\s*[xX×]\s*(\d+)(?![A-Za-z0-9.])",
            lambda m: f"{verbalize_zh_cardinal(m.group(1), False)}乘{verbalize_zh_cardinal(m.group(2), False)}",
            t,
        )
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
        t = re.sub(r"(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)\s*s(?![A-Za-z0-9])", r"\1秒", t)

        # Product/brand '360' rules: 'Xbox 360' -> 'Xbox 三六零', '360 主机/浏览器/卫士' -> '三六零...'
        # (kept before _verbalize_zh_quantified_numbers so '360 度 / 360 天 / 360 万' stay '三百六十...')
        t = re.sub(r"(?<![A-Za-z])Xbox\s*360(?![0-9.])", "Xbox 三六零", t, flags=re.IGNORECASE)
        t = re.sub(
            r"(?<![A-Za-z0-9.])360\s*(?=主机|手柄|游戏机|安全|卫士|杀毒|浏览器|搜索|集团|云盘|借条|手机|摄像头)",
            "三六零",
            t,
        )

        # Verbalize quantified Chinese numbers so GPT-SoVITS never falls back to digit-by-digit RE_DEFAULT_NUM ('二零零')
        t = _verbalize_zh_quantified_numbers(t)
    else:
        t = _verbalize_en_number(t)

    # 3. Title-case honorifics (Mr./Dr. -> Mister/Doctor, keeping all-caps MR/DR acronyms intact),
    #    dotted JS frameworks, code/binary files, & SaaS product domains
    t = re.sub(r"(?<![A-Za-z])Mr\.(?=\s*[\u4e00-\u9fffA-Za-z])", "Mister ", t)
    t = re.sub(r"(?<![A-Za-z])Dr\.(?=\s*[\u4e00-\u9fffA-Za-z])", "Doctor ", t)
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
    if lang == "en":
        # Detach glued trailing acronyms (e.g. TrustMRR -> Trust MRR, OpenAI -> Open AI, DataForSEO -> DataFor SEO)
        t = re.sub(
            r"([A-Za-z][a-z]+)([A-Z]{2,5})(?![A-Za-z])",
            lambda m: m.group(0) if (m.group(0) in _PRESERVE_EXACT_CASE or m.group(2) not in _LETTER_ACRONYMS) else f"{m.group(1)} {m.group(2)}",
            t,
        )

    def _split_camel(m: re.Match) -> str:
        full = m.group(0)
        if full in _PRESERVE_EXACT_CASE:
            return full
        if full.lower() in _HOT_WHOLE_WORDS:
            return full.lower()
        return f"{m.group(1)} {m.group(2)}"

    t = re.sub(r"([A-Za-z][a-z]{1,})([A-Z][A-Za-z0-9]+)", _split_camel, t)
    # Expand bare title-case honorifics after CamelCase split ('MrBeast' / 'Mr Beast' -> 'Mister Beast',
    # 'Dr Smith' -> 'Doctor Smith') without touching all-caps initialisms ('MR', 'DR')
    t = re.sub(r"(?<![A-Za-z])Mr(?=\s+(?:[A-Z][A-Za-z0-9]*|[\u4e00-\u9fff]))", "Mister", t)
    t = re.sub(r"(?<![A-Za-z])Dr(?=\s+(?:[A-Z][A-Za-z0-9]*|[\u4e00-\u9fff]))", "Doctor", t)

    # 5. Hyphenated / underscored / slashed ASCII tech identifiers -> space
    if lang == "en":
        t = _split_en_hyphens_preserving_numbers(t)
    else:
        t = re.sub(r"([A-Za-z0-9])[-_/]([A-Za-z0-9])", r"\1 \2", t)

    # Separate letter-digit & digit-letter boundaries BEFORE `_norm_ascii_token` so alphanumeric initialisms
    # (e.g. GPT4 -> GPT 4, HTML5 -> HTML 5, HTTP3 -> HTTP 3, UTF8 -> UTF 8, FP16 -> FP 16, Qwen3 -> qwen 3)
    # preserve uppercase acronyms in `_LETTER_ACRONYMS` / `_EN_SPELLED_ACRONYMS`, while keeping ordinals (1st..21st)!
    t = re.sub(r"([A-Za-z]+)(\d)", lambda m: f"{m.group(1).upper() if len(m.group(1)) == 1 else m.group(1)} {m.group(2)}", t)
    t = re.sub(
        r"(\d)([A-Za-z]+)",
        lambda m: m.group(0) if m.group(2).lower() in {"st", "nd", "rd", "th"} else f"{m.group(1)} {m.group(2)}",
        t,
    )

    # Convert remaining ALL-CAPS pronounceable words / hot-dict brands (e.g. JSON, SAAS, PLAUD, README) to lowercase
    # while preserving true initialisms (_LETTER_ACRONYMS like IDE, API, CLI, MCP, GPT, HTML, HTTP, UTF, KV, MB, GB)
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

    if lang == "en":
        # Verbalize any residual digits exposed by letter-digit splitting (e.g. 'qwen 3' -> 'qwen three', '20 MB' -> 'twenty MB')
        t = re.sub(r"(?<![A-Za-z0-9.])\d+(?:\.\d+)?(?![A-Za-z0-9.])", lambda m: verbalize_en_cardinal(m.group(0)), t)
        # Space out common English initialisms (MRR -> M R R, ARR -> A R R, LLM -> L L M, LLMs -> L L M's)
        t = re.sub(
            r"(?<![A-Za-z])([A-Z]{2,5})(s)?(?![A-Za-z])",
            lambda m: (f"{' '.join(m.group(1))}'s" if m.group(2) else " ".join(m.group(1))) if m.group(1) in _EN_SPELLED_ACRONYMS else m.group(0),
            t,
        )

    # 6. Space CJK <-> ASCII boundaries for cleaner bilingual phoneme transitions
    t = re.sub(r"([\u4e00-\u9fff])([A-Za-z0-9])", r"\1 \2", t)
    t = re.sub(r"([A-Za-z0-9])([\u4e00-\u9fff])", r"\1 \2", t)
    t = re.sub(r"\s{2,}", " ", t)
    return t.strip()
