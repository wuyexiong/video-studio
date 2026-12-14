"""On-demand primitive catalog lookup, 6-8-12 canvas copy diet, OOV/coarticulation audit, and storyboard linter."""

import json
import pickle
import re
from pathlib import Path

from .config import EMOJI_RE, NUMBER_CHARS, SKILL_ROOT, VALID_PRIMITIVES, VOICE_CLONE_ROOT
from .avatar import extract_clause_avatar_mood, extract_scene_avatar_fields, resolve_avatar_config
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
        "title",
        "headline",
        "header",
        "leftTitle",
        "rightTitle",
        "arch1Title",
        "arch2Title",
        "baseTitle",
        "hubTitle",
        "centerTitle",
        "role",
        "hudTitle",
        "cardTitle",
        "lockTitle",
        "specTitle",
        "appTitle",
        "prodTitle",
        "cleanVmTitle",
        "manifestTitle",
    }
    DETAIL_KEYS = {
        "subtitle",
        "subheadline",
        "detail",
        "note",
        "metricLabel",
        "hudSubtext",
        "leftSub",
        "rightSub",
        "leftDetail",
        "rightDetail",
        "arch1Desc",
        "arch2Desc",
        "bottomCaption",
        "failBanner",
        "footerWarning",
    }
    SKIP_TOTAL_PRIMS = {"evidence_clip", "terminal_code_live", "skill_editor_spotlight"}
    IGNORE_KEYS = {
        "videoFile",
        "imageFile",
        "secondaryImageFile",
        "avatarFile",
        "placeholderLabel",
        "filePath",
        "mode",
        "objectFit",
        "tone",
        "topAccentTone",
        "topAccentWord",
        "color",
        "icon",
        "stepperStyle",
        "taskIcon",
        "cursorIcon",
        "criteriaIcon",
        "leftIcon",
        "rightIcon",
        "gaugeIcon",
        "sourceIcon",
        "targetIcon",
        "avatarMonogram",
        "id",
        "status",
        "kind",
        "align",
        "url",
        "codeLines",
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
    "claude": ("claude", "cloud", "claw", "claud"),
    "anthropic": ("anthropic", "antropic", "entropic"),
    "google": ("google", "谷歌"),
    "apple": ("apple", "苹果"),
    "mister": ("mister", "mr", "mrbeast"),
    "doctor": ("doctor", "dr"),
    "saas": ("saas", "sas"),
    "paas": ("paas", "pas"),
    "iaas": ("iaas", "ias"),
    "nextjs": ("nextjs", "next"),
    "nodejs": ("nodejs", "node"),
    "vuejs": ("vuejs", "vue"),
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


def lint_project(
    proj: dict,
    strict_sync: bool = False,
    voice_override: str | None = None,
    warn_missing_oov_dict: bool = False,
    proj_dir: Path | None = None,
    avatar_override: str | None = None,
) -> list[str]:
    warnings = []
    has_any_en_clause = False
    normalize_project_clauses(proj)
    chapters = proj.get("chapters", [])
    if not chapters:
        raise ValueError("Project JSON must contain non-empty 'chapters' array.")

    avatar_cfg = resolve_avatar_config(proj, proj_dir=proj_dir, avatar_override=avatar_override)
    available_avatar_moods = set(avatar_cfg["availableMoods"]) if avatar_cfg else set()

    reg = load_voice_registry()
    top_voice = voice_override or proj.get("default_voice") or proj.get("voice")
    if top_voice:
        vid, vcfg = resolve_voice_entry(top_voice, reg)
        if not (VOICE_CLONE_ROOT / vcfg.get("gpt_weights", "")).is_file():
            warnings.append(f"[Voice Pending] Default voice '{vid}' weights are not trained yet ({vcfg.get('gpt_weights')}).")

    prev_prim = None
    enabled_scenes_total = 0
    for c_idx, ch in enumerate(chapters, 1):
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
                if prim == prev_prim:
                    warnings.append(f"[Anti-Fatigue] Scene '{sc.get('id')}' repeats adjacent primitive '{prim}'. Consider alternating!")
                prev_prim = prim
            warnings.extend(audit_scene_canvas_copy(str(sc.get("id")), str(prim), sc_data))

            if avatar_cfg:
                sc_av = extract_scene_avatar_fields(sc)
                sc_mood = sc_av.get("avatarMood")
                if sc_mood and sc_mood != "normal" and sc_mood not in available_avatar_moods:
                    warnings.append(
                        f"[Avatar Mood] Scene '{sc.get('id')}' requests avatarMood={sc_mood!r} not found in pack "
                        f"'{avatar_cfg['packName']}' (available: {sorted(available_avatar_moods)})."
                    )

            for cl in sc.get("clauses", []):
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
    if warn_missing_oov_dict and has_any_en_clause:
        oov_diag = get_english_vocab_diagnostic()
        if oov_diag:
            warnings.append(
                f"[OOV Audit Skipped] {oov_diag}; English OOV pronunciation check was skipped "
                f"(grant VoiceClone read access or set VSTUDIO_VOICE_ROOT to enable)."
            )
    return warnings
