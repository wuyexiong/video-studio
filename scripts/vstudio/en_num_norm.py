"""Pure-Python English number, currency, symbol, ordinal, year, and acronym normalization for TTS."""

import re

_EN_ONES = (
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
)
_EN_TENS = ("", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety")
_EN_SCALES = ("", "thousand", "million", "billion", "trillion")
_EN_TENS_SET = set(_EN_TENS[2:])
_EN_UNIT_ORD_SET = {
    "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth",
}
_EN_ORDINAL_IRREG = {
    "one": "first", "two": "second", "three": "third", "five": "fifth",
    "eight": "eighth", "nine": "ninth", "twelve": "twelfth",
}
_EN_MAG_MAP = {"k": "thousand", "m": "million", "b": "billion", "t": "trillion"}
_EN_CURR_MAP = {
    "$": ("dollar", "dollars", "cent", "cents"),
    "€": ("euro", "euros", "cent", "cents"),
    "£": ("pound", "pounds", "penny", "pence"),
}
_EN_PER_UNIT_MAP = {
    "mo": "month", "month": "month", "yr": "year", "year": "year",
    "wk": "week", "week": "week", "day": "day", "hr": "hour", "hour": "hour",
    "user": "user", "seat": "seat",
}
# Initialisms spaced letter-by-letter under lang == "en" so English TTS articulates each letter crisply
_EN_SPELLED_ACRONYMS = {
    "MRR", "ARR", "NRR", "GRR", "CPA", "CPC", "CPM", "CPS", "CPL", "CTR", "LTV", "CAC", "ROI",
    "KPI", "NPS", "GEO", "SEO", "ASO", "PLG", "SLG", "PMF", "DAU", "MAU", "GMV", "IAP", "IAA",
    "KOL", "KOC", "UGC", "PGC", "AIGC", "CTA", "CRM", "ERP", "CMS", "SOP", "OKR", "FAQ", "MVP",
    "GTM", "CEO", "CTO", "CFO", "COO", "IPO", "LLM", "VLM", "AGI", "API", "SDK", "CLI", "IDE",
    "MCP", "GPT", "BPE", "GPU", "CPU", "TPU", "NPU", "TTS", "ASR", "OCR", "URL", "URI", "SSH",
    "SSL", "TLS", "DNS", "CDN", "TCP", "UDP", "HTTP", "HTTPS", "HTML", "CSS", "ORM", "JWT",
    "SVG", "PNG", "PDF", "CSV", "DLL", "FPS", "AWS", "GCP", "NPM", "PNPM", "MLX", "MPS", "VPN",
    "VPS", "USB", "SSD", "HDD", "SSO", "MIT", "ADHD", "GGUF", "RTK", "UTF", "MD", "RTX", "GTX", "RFC",
}

_EN_INT_RE = r"(?:\d{1,3}(?:,\d{3})+|\d+)"
_EN_NUM_RE = r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?"
_EN_RES_FOLLOW_RE = re.compile(
    r"^\s*(?:video|resolution|display|screen|render|export|monitor|tv|hdr|uhd|quality|fps|footage|stream)\b",
    re.IGNORECASE,
)


def _en_under_1000(n: int) -> str:
    parts: list[str] = []
    h, rem = divmod(n, 100)
    if h:
        parts.append(f"{_EN_ONES[h]} hundred")
    if rem:
        if rem < 20:
            parts.append(_EN_ONES[rem])
        else:
            tens, ones = divmod(rem, 10)
            parts.append(f"{_EN_TENS[tens]}-{_EN_ONES[ones]}" if ones else _EN_TENS[tens])
    return " ".join(parts)


def verbalize_en_cardinal(num_str: str) -> str:
    """Convert an Arabic integer or decimal string (with optional commas/sign) into natural spoken English words."""
    s = str(num_str).strip().replace(",", "")
    if not s:
        return s
    neg = ""
    if s.startswith("-"):
        neg = "minus "
        s = s[1:]
    if "." in s:
        int_part, dec_part = s.split(".", 1)
        int_en = verbalize_en_cardinal(int_part or "0")
        dec_en = " ".join(_EN_ONES[int(ch)] for ch in dec_part if ch.isdigit())
        return f"{neg}{int_en} point {dec_en}" if dec_en else f"{neg}{int_en}"
    if not s.isdigit():
        return str(num_str)
    val = int(s)
    if val == 0:
        return "zero"
    if val >= 10**15:
        return neg + " ".join(_EN_ONES[int(ch)] for ch in s)
    groups: list[str] = []
    scale_idx = 0
    while val > 0:
        val, chunk = divmod(val, 1000)
        if chunk:
            seg = _en_under_1000(chunk)
            scale = _EN_SCALES[scale_idx]
            groups.append(f"{seg} {scale}" if scale else seg)
        scale_idx += 1
    return neg + " ".join(reversed(groups))


def _verbalize_en_ordinal(num_str: str) -> str:
    card = verbalize_en_cardinal(num_str)
    m = re.search(r"([a-z]+)$", card)
    if not m:
        return card
    tail = m.group(1)
    if tail in _EN_ORDINAL_IRREG:
        rep = _EN_ORDINAL_IRREG[tail]
    elif tail.endswith("y"):
        rep = tail[:-1] + "ieth"
    else:
        rep = tail + "th"
    return card[: m.start(1)] + rep


def _verbalize_en_year(year_str: str) -> str:
    y = int(year_str)
    century, rem = divmod(y, 100)
    if century == 19:
        if rem == 0:
            return "nineteen hundred"
        return f"nineteen oh {_EN_ONES[rem]}" if rem < 10 else f"nineteen {verbalize_en_cardinal(str(rem))}"
    if century == 20:
        if rem == 0:
            return "two thousand"
        return f"two thousand {_EN_ONES[rem]}" if rem < 10 else f"twenty {verbalize_en_cardinal(str(rem))}"
    return verbalize_en_cardinal(year_str)


def _verbalize_en_currency(sym: str, num_raw: str, mag: str = "", plus: str = "", neg: str = "") -> str:
    sing, plur, c_sing, c_plur = _EN_CURR_MAP[sym]
    clean_num = num_raw.replace(",", "")
    neg_s = "minus " if neg else ""
    plus_s = " plus" if plus else ""
    if mag:
        return f"{neg_s}{verbalize_en_cardinal(clean_num)} {_EN_MAG_MAP[mag.lower()]}{plus_s} {plur}"
    if "." in clean_num:
        int_s, dec_s = clean_num.split(".", 1)
        if len(dec_s) == 2 and dec_s.isdigit() and (int_s == "" or int_s.isdigit()):
            d_val, c_val = int(int_s or "0"), int(dec_s)
            if d_val == 0 and c_val > 0:
                return f"{neg_s}{verbalize_en_cardinal(str(c_val))}{plus_s} {c_sing if c_val == 1 else c_plur}"
            if d_val > 0 and c_val == 0:
                return f"{neg_s}{verbalize_en_cardinal(str(d_val))}{plus_s} {sing if d_val == 1 else plur}"
            if d_val > 0 and c_val > 0:
                d_u = sing if d_val == 1 else plur
                c_u = c_sing if c_val == 1 else c_plur
                return f"{neg_s}{verbalize_en_cardinal(str(d_val))} {d_u} and {verbalize_en_cardinal(str(c_val))} {c_u}{plus_s}"
            return f"{neg_s}zero{plus_s} {plur}"
        return f"{neg_s}{verbalize_en_cardinal(clean_num)}{plus_s} {plur}"
    val = int(clean_num) if clean_num.isdigit() else 0
    return f"{neg_s}{verbalize_en_cardinal(clean_num)}{plus_s} {sing if (val == 1 and not plus) else plur}"


def _verbalize_en_number(t: str) -> str:
    """
    Expand English currencies, magnitudes, percentages, multipliers, hyphenated compounds, ordinals,
    colloquial years (1900-2099), and bare cardinals into pure spoken English words so English/bilingual
    TTS voices (e.g. Pure-ZH LoRA + X-Vector) never bleed Mandarin on Arabic digits or '$' symbols.
    """
    # 1. Currency ranges ($10-$20, $50K-$100K)
    def _rep_curr_range(m: re.Match) -> str:
        sym, n1, m1, n2, m2 = m.group(1), m.group(2), m.group(3) or "", m.group(4), m.group(5) or ""
        plur = _EN_CURR_MAP[sym][1]
        if not m1 and not m2 and "." not in n1 and "." not in n2:
            return f"{verbalize_en_cardinal(n1)} to {verbalize_en_cardinal(n2)} {plur}"
        if m1 and m2 and m1.lower() == m2.lower():
            return f"{verbalize_en_cardinal(n1)} to {verbalize_en_cardinal(n2)} {_EN_MAG_MAP[m1.lower()]} {plur}"
        return f"{_verbalize_en_currency(sym, n1, m1)} to {_verbalize_en_currency(sym, n2, m2)}"

    t = re.sub(
        rf"([$€£])\s*({_EN_NUM_RE})\s*([KkMmBbTt])?\s*[-–—~]\s*\1?\s*({_EN_NUM_RE})\s*([KkMmBbTt])?(?![A-Za-z0-9])",
        _rep_curr_range,
        t,
    )
    # 2. Currency + spelled magnitude ($50 million, $1.5 billion)
    t = re.sub(
        rf"([$€£])\s*({_EN_NUM_RE})\s+(thousand|million|billion|trillion)\b(\+?)",
        lambda m: f"{verbalize_en_cardinal(m.group(2))} {m.group(3).lower()}{' plus' if m.group(4) else ''} {_EN_CURR_MAP[m.group(1)][1]}",
        t,
        flags=re.IGNORECASE,
    )
    # 3. Currency + K/M/B/T ($120K, $63.5K, $1.5M, $2B, €50K, £10M, -$50K)
    t = re.sub(
        rf"(?<![A-Za-z0-9])(-?)([$€£])\s*({_EN_NUM_RE})\s*([KkMmBbTt])(?![A-Za-z0-9])(\+?)",
        lambda m: _verbalize_en_currency(m.group(2), m.group(3), m.group(4), m.group(5), m.group(1)),
        t,
    )
    # 4. Standard currency ($59.99, $0.67, $35, $1,100, $120,000, -$50)
    t = re.sub(
        rf"(?<![A-Za-z0-9])(-?)([$€£])\s*({_EN_NUM_RE})(?![A-Za-z0-9])(\+?)",
        lambda m: _verbalize_en_currency(m.group(2), m.group(3), "", m.group(4), m.group(1)),
        t,
    )
    # 5. Per-unit slashes (/mo, /yr, /month, /year, /day, /user) & bare currency symbols
    t = re.sub(
        r"(?<=[A-Za-z0-9])/(mo|month|yr|year|wk|week|day|hr|hour|user|seat)(?![A-Za-z0-9])",
        lambda m: f" per {_EN_PER_UNIT_MAP[m.group(1).lower()]}",
        t,
        flags=re.IGNORECASE,
    )
    t = t.replace("$", " dollars ").replace("€", " euros ").replace("£", " pounds ")

    # 6. Non-currency magnitudes (243K, 100K, 1.5M, 2B), protecting code identifiers & 4K/8K video
    def _rep_mag(m: re.Match) -> str:
        num_s, mag_ch, plus_s = m.group(1), m.group(2), m.group(3)
        if num_s in {"4", "8"} and mag_ch.upper() == "K" and _EN_RES_FOLLOW_RE.match(t[m.end():]):
            return f"{verbalize_en_cardinal(num_s)} K"
        return f"{verbalize_en_cardinal(num_s)} {_EN_MAG_MAP[mag_ch.lower()]}{' plus' if plus_s else ''}"

    t = re.sub(rf"(?<![A-Za-z0-9_.])({_EN_NUM_RE})(K|k|M|B)(?![A-Za-z0-9_])(\+?)", _rep_mag, t)

    # 7. Percentages & percentage ranges (10-20%, 0.75%, 50%, 1.8%, .75%)
    t = re.sub(r"(?<![A-Za-z0-9])\.(\d+)\s*%", r"0.\1%", t)
    t = re.sub(
        rf"(?<![A-Za-z0-9.])({_EN_NUM_RE})\s*%?\s*[-–—~]\s*({_EN_NUM_RE})\s*%",
        lambda m: f"{verbalize_en_cardinal(m.group(1))} to {verbalize_en_cardinal(m.group(2))} percent",
        t,
    )
    t = re.sub(
        rf"(?<![A-Za-z0-9.])(-?)({_EN_NUM_RE})\s*%(\+?)",
        lambda m: f"{verbalize_en_cardinal(m.group(1) + m.group(2))}{' plus' if m.group(3) else ''} percent",
        t,
    )

    # 8. Dimensions (1920x1080) & multipliers (10x, 5.1x, 2.0x)
    t = re.sub(
        r"(?<![A-Za-z0-9.])(?!0[xX])(\d+)\s*[xX×]\s*(\d+)(?![A-Za-z0-9.])",
        lambda m: f"{verbalize_en_cardinal(m.group(1))} by {verbalize_en_cardinal(m.group(2))}",
        t,
    )
    t = re.sub(
        rf"(?<![A-Za-z0-9.])({_EN_NUM_RE})\s*[xX×](?![A-Za-z0-9_])(\+?)",
        lambda m: f"{verbalize_en_cardinal(m.group(1))}{' plus' if m.group(2) else ''} times",
        t,
    )

    # 9. Common idioms, multi-dot versions, ratios/timestamps, metric units
    t = re.sub(r"(?<![A-Za-z0-9])24/7(?![A-Za-z0-9])", "twenty-four seven", t)
    t = re.sub(
        r"(?<![A-Za-z0-9.])\d+(?:\.\d+){2,}(?![A-Za-z0-9.])",
        lambda m: " point ".join(verbalize_en_cardinal(p) for p in m.group(0).split(".")),
        t,
    )

    def _rep_colon(m: re.Match) -> str:
        a, b = m.group(1), m.group(2)
        if len(b) == 2 and (a.startswith("0") or int(b) >= 10):
            iv_a, iv_b = int(a), int(b)
            b_w = f"oh {verbalize_en_cardinal(str(iv_b))}" if 0 < iv_b < 10 else verbalize_en_cardinal(str(iv_b))
            return f"{verbalize_en_cardinal(str(iv_a))} {b_w}"
        return f"{verbalize_en_cardinal(a)} to {verbalize_en_cardinal(b)}"

    t = re.sub(r"(?<![A-Za-z0-9:])(\d+):(\d+)(?![A-Za-z0-9:])", _rep_colon, t)
    t = re.sub(
        rf"(?<![A-Za-z0-9.])({_EN_NUM_RE})\s*ms(?![A-Za-z0-9])",
        lambda m: f"{verbalize_en_cardinal(m.group(1))} milliseconds",
        t,
        flags=re.IGNORECASE,
    )
    t = re.sub(
        rf"(?<![A-Za-z0-9.])({_EN_NUM_RE})\s*fps(?![A-Za-z0-9])",
        lambda m: f"{verbalize_en_cardinal(m.group(1))} F P S",
        t,
        flags=re.IGNORECASE,
    )

    # 10. Ordinals (1st/2nd/3rd/21st -> first/second/third/twenty-first)
    t = re.sub(
        rf"(?<![A-Za-z0-9.])({_EN_INT_RE})(?:st|nd|rd|th)(?![A-Za-z0-9])",
        lambda m: _verbalize_en_ordinal(m.group(1)),
        t,
        flags=re.IGNORECASE,
    )

    # 11. Numeric pairs/ranges (50-50 -> fifty fifty, 2024-2026 -> twenty twenty-four to twenty twenty-six, 3-5 -> three to five)
    def _en_num_or_year(s: str) -> str:
        return _verbalize_en_year(s) if ("," not in s and re.fullmatch(r"(?:19|20)\d{2}", s)) else verbalize_en_cardinal(s)

    def _rep_num_pair(m: re.Match) -> str:
        a, sep, b = m.group(1), m.group(2), m.group(3)
        va, vb = _en_num_or_year(a), _en_num_or_year(b)
        if sep == "-" and float(a.replace(",", "")) >= float(b.replace(",", "")):
            return f"{va} {vb}"
        return f"{va} to {vb}"

    t = re.sub(
        rf"(?<![A-Za-z0-9._:/])({_EN_NUM_RE})\s*([-–—~])\s*({_EN_NUM_RE})(?![A-Za-z0-9._:/])",
        _rep_num_pair,
        t,
    )

    # 12. Hyphenated compound numbers (30-day, 7-day, 19-year-old, 40-screen, 1-to-3, 2-to-1)
    t = re.sub(r"(?<=\d)-(?=[A-Za-z])", " ", t)
    t = re.sub(r"(?<=[A-Za-z])-(?=\d)", " ", t)

    # 13. Standalone colloquial years (1900-2099 without comma) & bare cardinals/decimals
    def _rep_bare(m: re.Match) -> str:
        sign, num_s, plus_s = m.group(1), m.group(2), m.group(3)
        if not sign and not plus_s and "," not in num_s and re.fullmatch(r"(?:19|20)\d{2}", num_s):
            return _verbalize_en_year(num_s)
        return f"{verbalize_en_cardinal(sign + num_s)}{' plus' if plus_s else ''}"

    t = re.sub(
        rf"(?<![A-Za-z0-9_.])(-?)({_EN_NUM_RE})(?![A-Za-z0-9_])(?!\.(?:js|ts|tsx|py|sh|md|json|jsonl|yaml|yml|toml|sql|css|html|com|ai|io|dev|app|co|org|net|art|pro)\b)(\+?)",
        _rep_bare,
        t,
    )
    # 14. Clean spoken English connectors ('vs.'/'vs' -> 'versus', '&' -> 'and')
    t = re.sub(r"(?<![A-Za-z])vs\.?(?![A-Za-z])", "versus", t, flags=re.IGNORECASE)
    t = re.sub(r"(?<=\s)&(?=\s)", "and", t)
    t = re.sub(r"(?<=[A-Za-z])&(?=[A-Za-z])", " and ", t)
    return t


def _split_en_hyphens_preserving_numbers(t: str) -> str:
    """Replace hyphens with spaces except inside English compound tens (e.g. 'sixty-three', 'twenty-six', 'twenty-first')."""
    t = re.sub(r"(?<=[A-Za-z0-9])[_/](?=[A-Za-z0-9])", " ", t)

    def _join_chain(m: re.Match) -> str:
        parts = m.group(0).split("-")
        out = [parts[0]]
        for p in parts[1:]:
            if out[-1].lower() in _EN_TENS_SET and p.lower() in _EN_UNIT_ORD_SET:
                out[-1] = f"{out[-1]}-{p}"
            else:
                out.append(p)
        return " ".join(out)

    return re.sub(r"[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+", _join_chain, t)
