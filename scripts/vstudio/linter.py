"""On-demand primitive catalog lookup, 6-8-12 canvas copy diet, OOV/coarticulation audit, and storyboard linter."""

from __future__ import annotations

import json
import pickle
import re
from pathlib import Path

from .bgm_library import MAX_BGM_DUCK_DB, MAX_BGM_GAIN_DB, MIN_BGM_DUCK_DB, MIN_BGM_GAIN_DB, resolve_bgm_file_light
from .bgm_segments import extract_project_chapters_for_bgm, validate_bgm_config_for_lint
from .config import EMOJI_RE, NUMBER_CHARS, SKILL_ROOT, VALID_PRIMITIVES, VOICE_CLONE_ROOT, find_banned_bgm_reason, find_banned_sfx_reason
from .avatar import extract_clause_avatar_mood, extract_scene_avatar_fields, is_chinese_video_project, resolve_avatar_config
from .schema_validator import PRIMITIVE_ALLOWED_KEYS, validate_scene_data_schema
from .voice_registry import load_voice_registry, resolve_voice_entry
from .text_norm import _HOT_WHOLE_WORDS, _LETTER_ACRONYMS, _PRESERVE_EXACT_CASE, count_cjk, count_units, normalize_project_clauses, normalize_tts_text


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


def _count_en_words(s: str) -> int:
    """Count whitespace-delimited tokens containing at least one ASCII letter/digit (keeps '$59.99/yr' & '30-day' as 1 word)."""
    return sum(1 for tok in re.split(r"\s+", str(s or "").strip()) if tok and re.search(r"[A-Za-z0-9]", tok))


def audit_scene_canvas_copy(sc_id: str, prim: str, sc_data: dict) -> list[str]:
    """
    Enforce the '6-8-12 Minimal Visual Copy Diet' on Remotion scene.data (CJK & English parity):
    - Badges / Pills / Rooms / Stepper items: <= 7 CJK chars (target <= 6) | <= 4 EN words & <= 28 chars (list items: <= 5 words & <= 34 chars)
    - Card Titles / Headers: <= 9 CJK chars (target <= 8) | <= 8 EN words & <= 54 chars
    - Subtitles / Details / Notes: <= 14 CJK chars (target <= 12) | <= 14 EN words & <= 95 chars
    - Total visible canvas budget (excluding code/evidence quotes): <= 45 CJK chars | <= 65 EN words (pure-English scenes)
    """
    warns: list[str] = []
    if not isinstance(sc_data, dict):
        return warns

    PILL_KEYS = {"badge", "leftPill", "rightPill", "topPillTag", "clickedLabel", "primaryAction", "secondaryAction"}
    PILL_LIST_KEYS = {"pills", "badges", "syncPills", "rooms", "spokes", "leafNodes", "stepper", "subStepper", "metaPills", "gateChecks"}
    TITLE_KEYS = {
        "title", "headline", "header", "leftTitle", "rightTitle", "arch1Title", "arch2Title",
        "baseTitle", "hubTitle", "centerTitle", "role", "hudTitle", "cardTitle", "lockTitle",
        "specTitle", "appTitle", "prodTitle", "cleanVmTitle", "manifestTitle",
    }
    DETAIL_KEYS = {
        "subtitle", "subheadline", "detail", "note", "metricLabel", "hudSubtext", "leftSub",
        "rightSub", "leftDetail", "rightDetail", "arch1Desc", "arch2Desc", "bottomCaption",
        "failBanner", "footerWarning",
    }
    SKIP_TOTAL_PRIMS = {"evidence_clip", "terminal_code_live", "skill_editor_spotlight"}
    IGNORE_KEYS = {
        "videoFile", "imageFile", "secondaryImageFile", "avatarFile", "placeholderLabel",
        "filePath", "mode", "objectFit", "tone", "topAccentTone", "topAccentWord", "color",
        "icon", "stepperStyle", "taskIcon", "cursorIcon", "criteriaIcon", "leftIcon", "rightIcon",
        "gaugeIcon", "sourceIcon", "targetIcon", "avatarMonogram", "id", "status", "kind",
        "align", "url", "codeLines",
    }

    def _is_ignored_key(key: str) -> bool:
        return key in IGNORE_KEYS or key.endswith(("Icon", "Tone", "Color"))

    total_cjk = 0
    total_en_words = 0

    def _walk(obj, path: str = "data"):
        nonlocal total_cjk, total_en_words
        if isinstance(obj, dict):
            for k, v in obj.items():
                if _is_ignored_key(k):
                    continue
                sub_p = f"{path}.{k}"
                if isinstance(v, str):
                    s_clean = v.strip()
                    n_cjk = count_cjk(s_clean)
                    n_en = _count_en_words(s_clean) if n_cjk == 0 else 0
                    if k != "code":
                        total_cjk += n_cjk
                        total_en_words += n_en
                    if n_cjk > 0:
                        if k in PILL_KEYS and n_cjk > 7:
                            warns.append(f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p} has {n_cjk} CJK chars (>7): {v!r}")
                        elif k in TITLE_KEYS and n_cjk > 9:
                            warns.append(f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p} has {n_cjk} CJK chars (>9): {v!r}")
                        elif k in DETAIL_KEYS and n_cjk > 14:
                            warns.append(f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p} has {n_cjk} CJK chars (>14): {v!r}")
                    elif n_en > 0:
                        if k in PILL_KEYS and (n_en > 4 or len(s_clean) > 28):
                            warns.append(
                                f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p} has {n_en} EN words / {len(s_clean)} chars (>4 words or >28 chars): {v!r}"
                            )
                        elif k in TITLE_KEYS and (n_en > 8 or len(s_clean) > 54):
                            warns.append(
                                f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p} has {n_en} EN words / {len(s_clean)} chars (>8 words or >54 chars): {v!r}"
                            )
                        elif k in DETAIL_KEYS and (n_en > 14 or len(s_clean) > 95):
                            warns.append(
                                f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p} has {n_en} EN words / {len(s_clean)} chars (>14 words or >95 chars): {v!r}"
                            )
                elif isinstance(v, list) and k in PILL_LIST_KEYS:
                    for idx_item, item in enumerate(v):
                        s_val = (
                            item
                            if isinstance(item, str)
                            else (
                                item.get("label", "")
                                or " ".join(p for p in (str(item.get("title", "") or ""), str(item.get("sub", "") or "")) if p)
                                if isinstance(item, dict)
                                else ""
                            )
                        )
                        s_clean = s_val.strip()
                        n_cjk = count_cjk(s_clean)
                        n_en = _count_en_words(s_clean) if n_cjk == 0 else 0
                        total_cjk += n_cjk
                        total_en_words += n_en
                        if n_cjk > 8:
                            warns.append(f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p}[{idx_item}] has {n_cjk} CJK chars (>8): {s_val!r}")
                        elif n_cjk == 0 and n_en > 0 and (n_en > 5 or len(s_clean) > 34):
                            warns.append(
                                f"[Canvas Copy Diet] Scene '{sc_id}' {sub_p}[{idx_item}] has {n_en} EN words / {len(s_clean)} chars (>5 words or >34 chars): {s_val!r}"
                            )
                else:
                    _walk(v, sub_p)
        elif isinstance(obj, list):
            for idx_item, item in enumerate(obj):
                if isinstance(item, str):
                    n_cjk = count_cjk(item)
                    total_cjk += n_cjk
                    if n_cjk == 0:
                        total_en_words += _count_en_words(item)
                else:
                    _walk(item, f"{path}[{idx_item}]")

    _walk(sc_data)
    if prim not in SKIP_TOTAL_PRIMS:
        if total_cjk > 45:
            warns.append(
                f"[Canvas Overload] Scene '{sc_id}' ({prim}) packs {total_cjk} CJK chars on screen (>45 limit). Distill into short keywords!"
            )
        elif total_cjk == 0 and total_en_words > 65:
            warns.append(
                f"[Canvas Overload] Scene '{sc_id}' ({prim}) packs {total_en_words} EN words on screen (>65 limit). Distill into short keywords!"
            )
    return warns


_KNOWN_EN_VOCAB_CACHE: set[str] | None = None
_KNOWN_EN_VOCAB_REASON: str = ""


_WHISPER_EN_EQUIVALENTS: dict[str, tuple[str, ...]] = {
    "claude": ("claude", "cloud", "claw", "claud"), "anthropic": ("anthropic", "antropic", "entropic"),
    "google": ("google", "谷歌"), "apple": ("apple", "苹果"), "mister": ("mister", "mr", "mrbeast"),
    "doctor": ("doctor", "dr"), "saas": ("saas", "sas"), "paas": ("paas", "pas"), "iaas": ("iaas", "ias"),
    "nextjs": ("nextjs", "next"), "nodejs": ("nodejs", "node"), "vuejs": ("vuejs", "vue"),
}


def _get_known_english_vocab() -> set[str]:
    """Lazily load CMUdict + engdict-hot.rep + namedict + built-in tech vocab for OOV pronunciation linting."""
    global _KNOWN_EN_VOCAB_CACHE, _KNOWN_EN_VOCAB_REASON
    if _KNOWN_EN_VOCAB_CACHE is not None:
        return _KNOWN_EN_VOCAB_CACHE

    gsv_text_dir = VOICE_CLONE_ROOT / "GPT_SoVITS" / "text"
    pkl_p = gsv_text_dir / "engdict_cache.pickle"
    loaded_cmudict = False
    vocab: set[str] = set()
    fail_reason = ""
    try:
        with open(pkl_p, "rb") as pf:
            data = pickle.load(pf)
        if isinstance(data, dict) and data:
            vocab.update(str(k).lower() for k in data.keys())
            loaded_cmudict = True
        else:
            fail_reason = f"CMUdict cache at {pkl_p} is empty or invalid"
    except PermissionError:
        fail_reason = f"Permission denied reading CMUdict at {pkl_p} (likely blocked by sandbox)"
    except FileNotFoundError:
        fail_reason = f"CMUdict cache not found at {pkl_p}"
    except Exception as exc:
        fail_reason = f"Failed to load CMUdict at {pkl_p} ({exc})"

    if not loaded_cmudict:
        _KNOWN_EN_VOCAB_CACHE = set()
        _KNOWN_EN_VOCAB_REASON = fail_reason
        return _KNOWN_EN_VOCAB_CACHE

    vocab.update(w.lower() for w in _LETTER_ACRONYMS)
    vocab.update(_HOT_WHOLE_WORDS)
    vocab.update(w.lower() for w in _PRESERVE_EXACT_CASE)
    hot_p = gsv_text_dir / "engdict-hot.rep"
    try:
        for line in hot_p.read_text(encoding="utf-8", errors="ignore").splitlines():
            parts = line.strip().split()
            if parts:
                vocab.add(parts[0].lower())
    except OSError:
        pass

    _KNOWN_EN_VOCAB_CACHE = vocab
    _KNOWN_EN_VOCAB_REASON = ""
    return vocab


def get_english_vocab_diagnostic() -> str | None:
    """Return a human-readable diagnostic when English OOV CMUdict loading was skipped, or None if loaded."""
    vocab = _get_known_english_vocab()
    if vocab:
        return None
    return _KNOWN_EN_VOCAB_REASON or f"CMUdict cache unavailable under {VOICE_CLONE_ROOT}"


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


REAL_EVIDENCE_PRIMITIVES = {"spotlight_window_tour", "live_web_showcase"}
REAL_EVIDENCE_MEDIA_KEYS = ("imageFile", "secondaryImageFile", "videoFile", "captureId")
# Primitives whose distinct visual modes (e.g. full_bleed_evidence vs dual_phone_compare)
# produce completely different screen compositions and may legally appear back-to-back
# when their mode and primary media assets differ.
MULTI_MODE_EVIDENCE_PRIMITIVES = {"spotlight_window_tour"}


def _scene_media_signature(sc_data: dict) -> tuple[str, ...]:
    if not isinstance(sc_data, dict):
        return ()
    sig: list[str] = []
    for k in REAL_EVIDENCE_MEDIA_KEYS:
        val = sc_data.get(k)
        if isinstance(val, str) and val.strip():
            sig.append(f"{k}:{val.strip()}")
    return tuple(sig)


def _is_real_evidence_scene(prim: str, sc_data: dict) -> bool:
    if prim in REAL_EVIDENCE_PRIMITIVES:
        return True
    if isinstance(sc_data, dict):
        return any(isinstance(sc_data.get(k), str) and sc_data.get(k).strip() for k in REAL_EVIDENCE_MEDIA_KEYS)
    return False


def audit_evidence_ratio(proj: dict, min_ratio: float | None = None) -> dict:
    """
    Deterministic visual-evidence telemetry across the entire project and per chapter:
    - Computes spoken-weight (units) ratio of real-evidence scenes (screenshots/UI/captures/video)
      versus abstract vector cards (excluding chapter_card transitions from consecutive-abstract checks).
    - Detects consecutive runs of >= 2 non-chapter abstract cards (visual PPT fatigue).
    """
    raw_target = proj.get("min_evidence_ratio") if min_ratio is None else min_ratio
    target_ratio = float(raw_target) if raw_target is not None else 0.60

    total_scenes = 0
    evidence_scenes = 0
    non_chapter_scenes = 0
    non_chapter_evidence_scenes = 0
    total_units = 0
    evidence_units = 0
    per_chapter: list[dict] = []
    consecutive_abstract_runs: list[dict] = []

    current_run: list[dict] = []

    def _flush_run() -> None:
        nonlocal current_run
        if len(current_run) >= 2:
            consecutive_abstract_runs.append(
                {
                    "scenes": [item["id"] for item in current_run],
                    "primitives": [item["primitive"] for item in current_run],
                    "chapters": sorted({item["chapter"] for item in current_run}),
                    "units": sum(item["units"] for item in current_run),
                }
            )
        current_run = []

    for c_idx, ch in enumerate(proj.get("chapters", []), 1):
        ch_total_scenes = 0
        ch_ev_scenes = 0
        ch_total_units = 0
        ch_ev_units = 0
        for sc in ch.get("scenes", []):
            if bool(sc.get("disabled")):
                continue
            sc_id = str(sc.get("id") or "?")
            prim = str(sc.get("primitive") or "")
            sc_data = sc.get("data") if isinstance(sc.get("data"), dict) else {}
            sc_units = 0
            for cl in sc.get("clauses", []):
                if isinstance(cl, dict):
                    txt = str(cl.get("display_text") or cl.get("text") or cl.get("tts_text") or "")
                else:
                    txt = str(cl or "")
                sc_units += max(1, count_units(txt)) if txt.strip() else 0

            is_ch_card = prim == "chapter_card"
            is_ev = _is_real_evidence_scene(prim, sc_data)

            total_scenes += 1
            ch_total_scenes += 1
            total_units += sc_units
            ch_total_units += sc_units
            if not is_ch_card:
                non_chapter_scenes += 1
            if is_ev:
                evidence_scenes += 1
                ch_ev_scenes += 1
                evidence_units += sc_units
                ch_ev_units += sc_units
                if not is_ch_card:
                    non_chapter_evidence_scenes += 1
                _flush_run()
            elif is_ch_card:
                # Chapter cards break visual runs cleanly
                _flush_run()
            else:
                current_run.append({"id": sc_id, "primitive": prim, "chapter": c_idx, "units": sc_units})

        per_chapter.append(
            {
                "chapter": c_idx,
                "title": str(ch.get("title") or f"Ch{c_idx:02d}"),
                "total_scenes": ch_total_scenes,
                "evidence_scenes": ch_ev_scenes,
                "total_units": ch_total_units,
                "evidence_units": ch_ev_units,
                "ratio": (ch_ev_units / ch_total_units) if ch_total_units > 0 else 0.0,
            }
        )
    _flush_run()

    overall_ratio = (evidence_units / total_units) if total_units > 0 else 0.0
    return {
        "target_ratio": target_ratio, "has_real_evidence": evidence_scenes > 0,
        "total_scenes": total_scenes, "evidence_scenes": evidence_scenes,
        "non_chapter_scenes": non_chapter_scenes, "non_chapter_evidence_scenes": non_chapter_evidence_scenes,
        "total_units": total_units, "evidence_units": evidence_units, "overall_ratio": overall_ratio,
        "per_chapter": per_chapter, "consecutive_abstract_runs": consecutive_abstract_runs,
    }


def format_evidence_telemetry(report: dict) -> str:
    """Format a compact one-block human/agent telemetry summary for CLI lint output."""
    overall_pct = report["overall_ratio"] * 100.0
    target_pct = report["target_ratio"] * 100.0
    ch_parts = [
        f"Ch{c['chapter']:02d}={c['ratio'] * 100.0:.0f}%({c['evidence_scenes']}/{c['total_scenes']})"
        for c in report.get("per_chapter", [])
    ]
    runs = report.get("consecutive_abstract_runs", [])
    run_str = (
        "none"
        if not runs
        else "; ".join(f"{' -> '.join(r['scenes'])} ({r['units']}u)" for r in runs)
    )
    return (
        f"[Evidence Telemetry] Real-media spoken ratio: {overall_pct:.1f}% "
        f"(target >= {target_pct:.0f}%, {report['evidence_scenes']}/{report['total_scenes']} scenes, "
        f"{report['non_chapter_evidence_scenes']}/{report['non_chapter_scenes']} non-chapter) | "
        f"Per-chapter: {' | '.join(ch_parts)} | Consecutive abstract runs: {run_str}"
    )


OUTRO_SIGNOFF_ZH = "点个关注吧，下个视频见"
OUTRO_SIGNOFF_EN = "Subscribe, and see you in the next video."
_EN_OUTRO_SIGNOFF_RE = re.compile(
    r"^(?:hit\s+|click\s+|tap\s+)?subscribe[,]?\s+and\s+(?:i['’]?ll\s+|we['’]?ll\s+)?see\s+you\s+in\s+the\s+next\s+(?:video|one)[.!?~]*$",
    flags=re.IGNORECASE,
)
_HOLLOW_ZH_QUESTION_RE = re.compile(
    r"^(?:大家|你们|你|各位|评论区)?(?:对此|对这事|觉得|认为)?(?:怎么看|觉得呢|怎么想|有什么看法|有啥看法|欢迎[在]?评论区留言)[呢吗呀啊？?\s。！!]*$"
)
_HOLLOW_EN_QUESTION_RE = re.compile(
    r"^(?:what\s+do\s+you\s+(?:guys\s+)?think|thoughts|let\s+me\s+know\s+(?:what\s+you\s+think\s+)?in\s+the\s+comments|drop\s+a\s+comment(?:\s+below)?)[?!.\s]*$",
    flags=re.IGNORECASE,
)


def is_zh_outro_signoff(text: str) -> bool:
    cleaned = re.sub(r"[。！!.~～？?\s]+$", "", str(text or "").strip())
    return re.sub(r"\s*[,，、]\s*", "，", cleaned) == OUTRO_SIGNOFF_ZH


def is_en_outro_signoff(text: str) -> bool:
    return bool(_EN_OUTRO_SIGNOFF_RE.match(re.sub(r"\s+", " ", str(text or "").strip())))


def is_outro_signoff_clause(text: str) -> bool:
    return is_zh_outro_signoff(text) or is_en_outro_signoff(text)


def _clause_raw_text(cl) -> str:
    return str(cl.get("display_text") or cl.get("text") or cl.get("tts_text") or "").strip() if isinstance(cl, dict) else str(cl or "").strip()


def audit_outro_closure(proj: dict) -> list[str]:
    """Verify the final enabled scene ends with (1) a concrete comment question hook + (2) the fixed sign-off CTA."""
    enabled = [sc for ch in proj.get("chapters", []) for sc in ch.get("scenes", []) if not bool(sc.get("disabled"))]
    if not enabled or not enabled[-1].get("clauses"):
        return []
    last_sc = enabled[-1]
    clauses = list(last_sc.get("clauses") or [])
    sc_id, is_zh, warns = str(last_sc.get("id") or "?"), is_chinese_video_project(proj), []
    last_cl = clauses[-1]
    last_disp = _clause_raw_text(last_cl)
    last_tts = str(last_cl.get("tts_text") or last_disp).strip() if isinstance(last_cl, dict) else last_disp

    if is_zh:
        has_signoff = is_zh_outro_signoff(last_disp) or is_zh_outro_signoff(last_tts)
        if not has_signoff:
            warns.append(f"[Outro Hook Policy] Final scene '{sc_id}' must end with the exact closing clause '{OUTRO_SIGNOFF_ZH}。' (got {last_disp!r}).")
    else:
        has_signoff = is_en_outro_signoff(last_disp) or is_en_outro_signoff(last_tts)
        if not has_signoff:
            warns.append(f"[Outro Hook Policy] Final scene '{sc_id}' must end with the fixed sign-off '{OUTRO_SIGNOFF_EN}' (with zh_text='{OUTRO_SIGNOFF_ZH}。'; got {last_disp!r}).")
        elif isinstance(last_cl, dict) and any(isinstance(c, dict) and str(c.get("zh_text") or "").strip() for c in clauses):
            last_zh = str(last_cl.get("zh_text") or "").strip()
            if not is_zh_outro_signoff(last_zh):
                warns.append(f"[Outro Hook Policy] Final scene '{sc_id}' sign-off clause zh_text must be '{OUTRO_SIGNOFF_ZH}。' (got {last_zh!r}).")

    hook_pool = clauses[:-1][-2:] if has_signoff else clauses[-2:]
    q_clauses = [
        c for c in hook_pool
        if "?" in _clause_raw_text(c) or "？" in _clause_raw_text(c)
        or (isinstance(c, dict) and ("?" in str(c.get("tts_text") or "") or "？" in str(c.get("tts_text") or "")))
    ]
    if not q_clauses:
        target_label, q_mark = (f"'{OUTRO_SIGNOFF_ZH}。'", "？") if is_zh else (f"'{OUTRO_SIGNOFF_EN}'", "?")
        warns.append(f"[Outro Hook Policy] Final scene '{sc_id}' is missing a comment-triggering question hook ('{q_mark}') immediately before {target_label}.")
    else:
        q_disp = _clause_raw_text(q_clauses[-1])
        if _HOLLOW_ZH_QUESTION_RE.match(q_disp) or _HOLLOW_EN_QUESTION_RE.match(q_disp):
            warns.append(f"[Outro Hook Policy] Final scene '{sc_id}' uses a generic hollow question ({q_disp!r}); ask a concrete binary-choice or personal-stakes debate question instead.")
    return warns


def lint_project(
    proj: dict,
    strict_sync: bool = False,
    voice_override: str | None = None,
    warn_missing_oov_dict: bool = False,
    proj_dir: Path | None = None,
    avatar_override: str | None = None,
) -> list[str]:
    warnings = []
    banned_sfx_errors: list[str] = []
    has_any_en_clause = False
    normalize_project_clauses(proj)
    chapters = proj.get("chapters", [])
    if not chapters:
        raise ValueError("Project JSON must contain non-empty 'chapters' array.")

    top_sfx_err = find_banned_sfx_reason(proj.get("sfx"))
    if top_sfx_err:
        banned_sfx_errors.append(f"[Banned SFX] Project sfx={proj.get('sfx')!r}: {top_sfx_err}")
    if proj.get("ambient_bed") is True:
        banned_sfx_errors.append(
            "[Banned Ambient Bed] Project sets ambient_bed=true (synthetic hum/drone). "
            "Keep ambient_bed=false and use clean documentary BGM tracks via 'bgm' instead."
        )
    raw_bgm = proj.get("bgm")
    bgm_ban_err = find_banned_bgm_reason(raw_bgm)
    if bgm_ban_err:
        banned_sfx_errors.append(f"[Banned BGM] Project bgm={raw_bgm!r}: {bgm_ban_err}")
    elif raw_bgm and not isinstance(raw_bgm, bool):
        warnings.extend(
            validate_bgm_config_for_lint(
                raw_bgm, proj_dir=proj_dir, total_chapters=max(1, len(extract_project_chapters_for_bgm(proj))),
                resolve_file_fn=resolve_bgm_file_light,
                min_gain=MIN_BGM_GAIN_DB, max_gain=MAX_BGM_GAIN_DB, min_duck=MIN_BGM_DUCK_DB, max_duck=MAX_BGM_DUCK_DB,
                chapters=chapters, count_units_fn=count_units,
            )
        )

    avatar_cfg = resolve_avatar_config(proj, proj_dir=proj_dir, avatar_override=avatar_override)
    available_avatar_moods = set(avatar_cfg["availableMoods"]) if avatar_cfg else set()
    if avatar_cfg is None and not avatar_override and is_chinese_video_project(proj):
        raw_av = proj.get("avatar")
        if raw_av is False or (isinstance(raw_av, str) and raw_av.strip().lower() in {"none", "off", "false", "0", ""}) or (isinstance(raw_av, dict) and raw_av.get("enabled") is False):
            warnings.append(
                f"[ZH Avatar Disabled] Chinese project explicitly sets avatar={raw_av!r}, hiding Little Bear IP. "
                "Set \"avatar\": \"default\" (or omit \"avatar\") unless the user explicitly asked to disable it — "
                "never copy \"avatar\": false from video_project_en.json."
            )

    reg = load_voice_registry()
    top_voice = voice_override or proj.get("default_voice") or proj.get("voice")
    if top_voice:
        vid, vcfg = resolve_voice_entry(top_voice, reg)
        if not (VOICE_CLONE_ROOT / vcfg.get("gpt_weights", "")).is_file():
            warnings.append(f"[Voice Pending] Default voice '{vid}' weights are not trained yet ({vcfg.get('gpt_weights')}).")

    prev_prim = None
    prev_mode = None
    prev_media_sig: tuple[str, ...] = ()
    enabled_scenes_total = 0
    for c_idx, ch in enumerate(chapters, 1):
        ch_sfx_err = find_banned_sfx_reason(ch.get("sfx"))
        if ch_sfx_err:
            banned_sfx_errors.append(f"[Banned SFX] Chapter {c_idx} sfx={ch.get('sfx')!r}: {ch_sfx_err}")
        if ch.get("voice"):
            cvid, cvcfg = resolve_voice_entry(ch.get("voice"), reg)
            if not cvcfg.get("gpt_weights") or not (VOICE_CLONE_ROOT / cvcfg.get("gpt_weights", "")).is_file():
                warnings.append(f"[Voice Pending] Chapter {c_idx} uses untrained voice '{cvid}'.")
        scenes = ch.get("scenes", [])
        if not scenes:
            raise ValueError(f"[Chapter {c_idx}] Must contain non-empty 'scenes' array.")
        if len(scenes) > 12:
            warnings.append(
                f"[Chapter {c_idx}] Has {len(scenes)} scenes (>12). Split into 45-60s chapters for faster incremental rendering."
            )
        for sc in scenes:
            sc_disabled = sc.get("disabled")
            if sc_disabled is not None and not isinstance(sc_disabled, bool):
                raise ValueError(f"Scene '{sc.get('id')}' field 'disabled' must be a boolean, got {type(sc_disabled).__name__}.")
            is_disabled = bool(sc_disabled)
            if not is_disabled:
                enabled_scenes_total += 1
            if not sc.get("clauses"):
                raise ValueError(f"Scene '{sc.get('id')}' in Chapter {c_idx} must contain non-empty 'clauses' array.")
            sc_sfx_err = find_banned_sfx_reason(sc.get("sfx"))
            if sc_sfx_err:
                banned_sfx_errors.append(f"[Banned SFX] Scene '{sc.get('id')}' sfx={sc.get('sfx')!r}: {sc_sfx_err}")
            if sc.get("voice"):
                svid, svcfg = resolve_voice_entry(sc.get("voice"), reg)
                if not svcfg.get("gpt_weights") or not (VOICE_CLONE_ROOT / svcfg.get("gpt_weights", "")).is_file():
                    warnings.append(f"[Voice Pending] Scene '{sc.get('id')}' uses untrained voice '{svid}'.")
            prim = sc.get("primitive")
            if prim not in VALID_PRIMITIVES:
                raise ValueError(f"Scene '{sc.get('id')}' uses unknown primitive '{prim}'. Valid: {sorted(VALID_PRIMITIVES)}")
            sc_data = sc.get("data") if sc.get("data") is not None else {}
            sc_mode = sc_data.get("mode") if isinstance(sc_data, dict) else None
            deprecated_modes = {
                ("org_tree_radiate", "hierarchy_compare"): "hierarchy_compare mode was removed; use radial org_tree_radiate or convergent_hub_bus.",
                ("pipeline_timeline_flow", "race_timeline"): "race_timeline mode was removed; use domino pipeline_timeline_flow or matrix_compare.",
                ("metaphor_canvas", "no_door_house"): "no_door_house mode was removed; use deep_module_box or vignette_metaphor_stage.",
            }
            if (prim, sc_mode) in deprecated_modes:
                raise ValueError(f"Scene '{sc.get('id')}' uses deleted sub-mode '{sc_mode}' on '{prim}': {deprecated_modes[(prim, sc_mode)]}")
            warnings.extend(validate_scene_data_schema(str(sc.get("id")), str(prim), sc_data, strict=strict_sync))
            data_str = json.dumps(sc_data, ensure_ascii=False)
            if EMOJI_RE.search(data_str):
                warnings.append(
                    f"[No-Emoji Policy] Scene '{sc.get('id')}' ({prim}) contains emoji in scene.data. Prefer pure text + code-drawn vector icon keys (e.g. 'bot', 'lock', 'zap', 'scale', 'cog', 'trash', 'alert')."
                )
            if not is_disabled:
                cur_media_sig = _scene_media_signature(sc_data)
                same_prim = prim == prev_prim
                cur_media_kind = "video" if (isinstance(sc_data, dict) and sc_data.get("videoFile")) else ("image" if (isinstance(sc_data, dict) and sc_data.get("imageFile")) else "")
                prev_media_kind = "video" if any(s.startswith("videoFile:") for s in prev_media_sig) else ("image" if any(s.startswith("imageFile:") for s in prev_media_sig) else "")
                distinct_mode_or_media_kind = (
                    (sc_mode is not None and prev_mode is not None and sc_mode != prev_mode)
                    or (bool(cur_media_kind) and bool(prev_media_kind) and cur_media_kind != prev_media_kind)
                )
                allowed_multimode_adjacent = (
                    same_prim
                    and prim in MULTI_MODE_EVIDENCE_PRIMITIVES
                    and distinct_mode_or_media_kind
                    and (not cur_media_sig or cur_media_sig != prev_media_sig)
                )
                if same_prim and not allowed_multimode_adjacent:
                    warnings.append(
                        f"[Anti-Fatigue] Scene '{sc.get('id')}' repeats adjacent primitive '{prim}'"
                        f"{f' (mode={sc_mode!r})' if sc_mode else ''}. Consider alternating!"
                    )
                if prim in REAL_EVIDENCE_PRIMITIVES and isinstance(sc_data, dict):
                    has_media = bool(sc_data.get("videoFile") or sc_data.get("imageFile"))
                    if has_media and (sc_mode in ("framed", "window") or sc_data.get("fullBleed") is False):
                        warnings.append(
                            f"[Full-Bleed Media Policy] Scene '{sc.get('id')}' ({prim}) explicitly disables full-bleed "
                            f"(mode={sc_mode!r}, fullBleed={sc_data.get('fullBleed')!r}). Keep real footage/screenshots full-bleed (1920x1080)!"
                        )
                prev_prim = prim
                prev_mode = sc_mode
                prev_media_sig = cur_media_sig
            warnings.extend(audit_scene_canvas_copy(str(sc.get("id")), str(prim), sc_data))

            if avatar_cfg:
                sc_av = extract_scene_avatar_fields(sc)
                sc_mood = sc_av.get("avatarMood")
                if sc_mood and sc_mood != "normal" and sc_mood not in available_avatar_moods:
                    warnings.append(
                        f"[Avatar Mood] Scene '{sc.get('id')}' requests avatarMood={sc_mood!r} not found in pack "
                        f"'{avatar_cfg['packName']}' (available: {sorted(available_avatar_moods)})."
                    )

            for cl_idx, cl in enumerate(sc.get("clauses", []), 1):
                cl_sfx_err = find_banned_sfx_reason(cl.get("sfx"))
                if cl_sfx_err:
                    banned_sfx_errors.append(
                        f"[Banned SFX] Scene '{sc.get('id')}' clause #{cl_idx} sfx={cl.get('sfx')!r}: {cl_sfx_err}"
                    )
                for p_key in ("pause_ms", "pause_after_ms"):
                    p_val = cl.get(p_key)
                    if p_val is not None:
                        if isinstance(p_val, bool) or not isinstance(p_val, (int, float)):
                            raise ValueError(f"Scene '{sc.get('id')}' clause field '{p_key}' must be a number (0..5000), got {p_val!r}.")
                        if float(p_val) < 0 or float(p_val) > 5000:
                            warnings.append(f"[Pause Range] Scene '{sc.get('id')}' clause {p_key}={p_val} is outside 0..5000ms and will be clamped.")
                if avatar_cfg:
                    cl_mood = extract_clause_avatar_mood(cl)
                    if cl_mood and cl_mood != "normal" and cl_mood not in available_avatar_moods:
                        warnings.append(
                            f"[Avatar Mood] Scene '{sc.get('id')}' clause requests avatarMood={cl_mood!r} not found in pack "
                            f"'{avatar_cfg['packName']}' (available: {sorted(available_avatar_moods)})."
                        )
                if cl.get("voice"):
                    clvid, clvcfg = resolve_voice_entry(cl.get("voice"), reg)
                    if not clvcfg.get("gpt_weights") or not (VOICE_CLONE_ROOT / clvcfg.get("gpt_weights", "")).is_file():
                        warnings.append(f"[Voice Pending] Scene '{sc.get('id')}' clause uses untrained voice '{clvid}'.")
                disp = cl.get("display_text", "")
                tts = cl.get("tts_text") or disp
                if count_cjk(disp) == 0 and re.search(r"[A-Za-z]", disp):
                    en_w = _count_en_words(disp)
                    disp_len = len(disp.strip())
                    if en_w > 16 or disp_len > 90:
                        warnings.append(
                            f"[Caption Length] Scene '{sc.get('id')}' EN display_text has {en_w} words / {disp_len} chars (>16 words or >90 chars): {disp}"
                        )
                else:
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
                if re.search(r"[A-Za-z]", tts):
                    has_any_en_clause = True
                warnings.extend(audit_bilingual_prosody(str(sc.get("id")), tts, disp))
    if enabled_scenes_total == 0:
        raise ValueError("Project must contain at least one enabled scene (all scenes have disabled=true).")
    if banned_sfx_errors:
        raise ValueError("\n".join(banned_sfx_errors))

    # Native 16:9 capture viewport guard (prevents vertical crop on full-bleed 1920x1080 live_web_showcase)
    for cap in proj.get("captures") or []:
        if not isinstance(cap, dict):
            continue
        vp = cap.get("viewport") or {}
        vw = float(vp.get("width") or 1280)
        vh = float(vp.get("height") or 720)
        if vw > 0 and vh > 0 and abs((vw / vh) - (16.0 / 9.0)) > 0.06:
            warnings.append(
                f"[Capture Aspect] captures[] entry '{cap.get('sceneId') or cap.get('output')}' uses {int(vw)}x{int(vh)} "
                f"(non-16:9). Use native 16:9 viewport (e.g. 1280x720 with deviceScaleFactor: 1.5 -> 1920x1080) so full-bleed playback never crops!"
            )

    # Real-evidence ratio & consecutive abstract-card fatigue guard (auto-active for evidence-backed documentaries)
    ev_report = audit_evidence_ratio(proj)
    explicit_ev_target = proj.get("min_evidence_ratio") is not None
    if (ev_report["has_real_evidence"] and enabled_scenes_total >= 4) or explicit_ev_target:
        target_ratio = ev_report["target_ratio"]
        if round(ev_report["overall_ratio"] * 100.0, 1) < round(target_ratio * 100.0, 1):
            warnings.append(
                f"[Evidence Ratio] Overall real-evidence spoken weight is {ev_report['overall_ratio'] * 100.0:.1f}% "
                f"(< {target_ratio * 100.0:.0f}% target; {ev_report['evidence_scenes']}/{ev_report['total_scenes']} scenes). "
                f"Add more spotlight_window_tour (full_bleed_evidence / dual_phone_compare) or live_web_showcase captures."
            )
        for ch_stat in ev_report["per_chapter"]:
            if ch_stat["total_scenes"] >= 3 and ch_stat["ratio"] < 0.45:
                warnings.append(
                    f"[Evidence Ratio] Chapter {ch_stat['chapter']} ({ch_stat['title']!r}) drops to "
                    f"{ch_stat['ratio'] * 100.0:.1f}% real-evidence weight (<45%; {ch_stat['evidence_scenes']}/{ch_stat['total_scenes']} scenes)."
                )
        for run in ev_report["consecutive_abstract_runs"]:
            warnings.append(
                f"[Abstract Fatigue] Consecutive non-evidence abstract cards detected: "
                f"{' -> '.join(run['scenes'])} ({', '.join(run['primitives'])}; ~{run['units']} spoken units). "
                f"Break up abstract runs with real UI screenshots, dual_phone_compare, or live_web_showcase captures."
            )

    outro_opt = proj.get("outro_hook")
    if outro_opt is not False and (enabled_scenes_total >= 2 or outro_opt is True):
        warnings.extend(audit_outro_closure(proj))

    if warn_missing_oov_dict and has_any_en_clause:
        oov_diag = get_english_vocab_diagnostic()
        if oov_diag:
            warnings.append(
                f"[OOV Audit Skipped] {oov_diag}; English OOV pronunciation check was skipped "
                f"(grant VoiceClone read access or set VSTUDIO_VOICE_ROOT to enable)."
            )
    return warnings
