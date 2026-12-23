"""Multi-segment chapter-relay BGM parsing, normalization, validation, and chapter planning (zero-numpy)."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable

DEFAULT_BGM_CROSSFADE_SEC: float = 1.6
MIN_BGM_CROSSFADE_SEC: float = 0.0
MAX_BGM_CROSSFADE_SEC: float = 6.0

_DISABLE_TOKENS = {"", "none", "off", "false", "mute", "silent"}


def clamp_bgm_crossfade_sec(value: Any, default: float = DEFAULT_BGM_CROSSFADE_SEC) -> float:
    if value is None or isinstance(value, bool):
        return default
    try:
        return round(max(MIN_BGM_CROSSFADE_SEC, min(MAX_BGM_CROSSFADE_SEC, float(value))), 2)
    except (TypeError, ValueError):
        return default


def _parse_optional_chapter_int(value: Any) -> int | None:
    if value is None or isinstance(value, bool) or str(value).strip() == "":
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def extract_project_chapters_for_bgm(proj: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Return active (non-empty, non-all-disabled) 1-based chapters for BGM UI and segment planning."""
    if not isinstance(proj, dict):
        return []
    out: list[dict[str, Any]] = []
    for ch in proj.get("chapters") or []:
        if not isinstance(ch, dict):
            continue
        active_scenes = [sc for sc in (ch.get("scenes") or []) if isinstance(sc, dict) and not bool(sc.get("disabled")) and sc.get("id")]
        if not active_scenes:
            continue
        idx = len(out) + 1
        title = str(ch.get("title") or f"Chapter {idx}").strip()
        out.append({
            "index": idx,
            "title": title,
            "sceneCount": len(active_scenes),
            "firstSceneId": str(active_scenes[0]["id"]),
            "lastSceneId": str(active_scenes[-1]["id"]),
        })
    return out


def compute_default_chapter_ranges(num_segments: int, total_chapters: int) -> list[tuple[int, int]]:
    """Compute natural 1-based chapter spans when segment ranges are omitted."""
    k = max(1, int(num_segments))
    n = max(1, int(total_chapters))
    if k == 1:
        return [(1, n)]
    if n == 1:
        return [(1, 1) for _ in range(k)]
    if k == 2:
        split_at = max(1, min(n - 1, int(round(n * 0.67))))
        return [(1, split_at), (split_at + 1, n)]
    if k >= n:
        return [(min(i + 1, n), min(i + 1, n)) for i in range(k)]
    ranges: list[tuple[int, int]] = []
    start = 1
    for i in range(k):
        rem_segs = k - i
        rem_ch = n - start + 1
        take = max(1, (rem_ch + rem_segs - 1) // rem_segs) if i < k - 1 else rem_ch
        end = min(n, start + take - 1)
        ranges.append((start, end))
        start = min(n, end + 1)
    return ranges


def has_raw_bgm_segments(raw_bgm: Any) -> bool:
    if not isinstance(raw_bgm, dict):
        return False
    segs = raw_bgm.get("segments")
    return isinstance(segs, list) and len(segs) > 0


def parse_raw_bgm_segments(
    raw_bgm: Any,
    *,
    default_gain_db: float,
    default_duck_db: float,
    clamp_gain_fn: Callable[[Any, float], float],
    clamp_duck_fn: Callable[[Any, float], float],
    total_chapters: int | None = None,
) -> list[dict[str, Any]]:
    """Parse `bgm.segments[]` into clean normalized segment descriptors with 1-based chapter bounds."""
    if not isinstance(raw_bgm, dict):
        return []
    raw_list = raw_bgm.get("segments")
    if not isinstance(raw_list, list) or not raw_list:
        return []

    parsed: list[dict[str, Any]] = []
    any_explicit_bounds = False
    for item in raw_list:
        if isinstance(item, str):
            f_ref = item.strip()
            if not f_ref or f_ref.lower() in _DISABLE_TOKENS:
                continue
            parsed.append({
                "file": f_ref,
                "from_chapter": None,
                "to_chapter": None,
                "gain_db": default_gain_db,
                "duck_db": default_duck_db,
            })
        elif isinstance(item, dict):
            f_ref = str(item.get("file") or item.get("name") or "").strip()
            if not f_ref or f_ref.lower() in _DISABLE_TOKENS:
                continue
            fc = _parse_optional_chapter_int(item.get("from_chapter", item.get("fromChapter")))
            tc = _parse_optional_chapter_int(item.get("to_chapter", item.get("toChapter")))
            if fc is not None or tc is not None:
                any_explicit_bounds = True
            raw_g = item.get("gain_db", item.get("gainDb"))
            raw_d = item.get("duck_db", item.get("duckDb"))
            parsed.append({
                "file": f_ref,
                "from_chapter": fc,
                "to_chapter": tc,
                "gain_db": clamp_gain_fn(raw_g, default_gain_db) if raw_g is not None else default_gain_db,
                "duck_db": clamp_duck_fn(raw_d, default_duck_db) if raw_d is not None else default_duck_db,
            })

    if not parsed:
        return []

    max_ch = max(1, int(total_chapters)) if (total_chapters is not None and total_chapters > 0) else None
    if not any_explicit_bounds:
        n_eff = max_ch if max_ch is not None else len(parsed)
        auto_ranges = compute_default_chapter_ranges(len(parsed), n_eff)
        for seg, (fc, tc) in zip(parsed, auto_ranges):
            seg["from_chapter"] = fc
            seg["to_chapter"] = tc
        return parsed

    prev_to = 0
    for idx, seg in enumerate(parsed):
        fc = seg["from_chapter"]
        tc = seg["to_chapter"]
        if fc is None:
            fc = max(1, prev_to + 1)
            if max_ch is not None:
                fc = min(fc, max_ch)
        else:
            fc = max(1, fc)
        if tc is None:
            next_fc = parsed[idx + 1]["from_chapter"] if idx + 1 < len(parsed) else None
            if next_fc is not None and next_fc > fc:
                tc = next_fc - 1
            elif max_ch is not None:
                tc = max(fc, max_ch)
            else:
                tc = fc
        else:
            tc = max(fc, tc)
        seg["from_chapter"] = fc
        seg["to_chapter"] = tc
        prev_to = tc
    return parsed


def enrich_bgm_segments(
    segments: list[dict[str, Any]],
    *,
    proj_dir: Path | None,
    resolve_file_fn: Callable[[str, Path | None], Path | None],
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for seg in segments:
        f_ref = str(seg.get("file") or "").strip()
        resolved = resolve_file_fn(f_ref, proj_dir) if f_ref else None
        out.append({
            "file": f_ref,
            "from_chapter": int(seg["from_chapter"]),
            "to_chapter": int(seg["to_chapter"]),
            "gain_db": float(seg["gain_db"]),
            "duck_db": float(seg["duck_db"]),
            "resolvedPath": str(resolved) if resolved else "",
            "resolvedName": resolved.name if resolved else (Path(f_ref).name if f_ref else ""),
            "exists": bool(resolved and resolved.is_file()),
        })
    return out


def sanitize_bgm_segments_for_save(
    raw_segments: Any,
    *,
    base_gain_db: float,
    base_duck_db: float,
    total_chapters: int,
    find_banned_fn: Callable[[Any], str | None],
    clamp_gain_fn: Callable[[Any, float], float],
    clamp_duck_fn: Callable[[Any, float], float],
) -> list[dict[str, Any]]:
    """Validate and clean segments submitted via UI/API before atomic write to project JSON."""
    if not isinstance(raw_segments, list):
        return []
    cleaned: list[dict[str, Any]] = []
    n_ch = max(1, int(total_chapters))
    for item in raw_segments:
        if not isinstance(item, dict):
            continue
        f_ref = str(item.get("file") or item.get("name") or "").strip()
        if not f_ref or f_ref.lower() in _DISABLE_TOKENS:
            continue
        banned = find_banned_fn(f_ref)
        if banned:
            raise ValueError(f"[Audio Hygiene] {banned}")
        fc = _parse_optional_chapter_int(item.get("from_chapter", item.get("fromChapter")))
        tc = _parse_optional_chapter_int(item.get("to_chapter", item.get("toChapter")))
        fc_v = max(1, min(n_ch, fc)) if fc is not None else 1
        tc_v = max(fc_v, min(n_ch, tc)) if tc is not None else n_ch
        g_raw = item.get("gain_db", item.get("gainDb"))
        d_raw = item.get("duck_db", item.get("duckDb"))
        entry: dict[str, Any] = {
            "file": f_ref,
            "from_chapter": fc_v,
            "to_chapter": tc_v,
            "gain_db": clamp_gain_fn(g_raw, base_gain_db) if g_raw is not None else base_gain_db,
        }
        if d_raw is not None:
            d_val = clamp_duck_fn(d_raw, base_duck_db)
            if abs(d_val - base_duck_db) > 0.01:
                entry["duck_db"] = d_val
        cleaned.append(entry)
    return cleaned


def resolve_chapter_bgm_plan(
    raw_bgm: Any,
    *,
    chapter_number: int,
    total_chapters: int,
    clamp_gain_fn: Callable[[Any, float], float],
    clamp_duck_fn: Callable[[Any, float], float],
    default_gain_db: float = -28.0,
    default_duck_db: float = -7.0,
) -> dict[str, Any] | None:
    """Resolve effective BGM config for 1-based `chapter_number` (single-track, chapter-relay, or 1-chapter split)."""
    if not raw_bgm or isinstance(raw_bgm, bool):
        return None
    cfg = {"file": raw_bgm} if isinstance(raw_bgm, str) else (dict(raw_bgm) if isinstance(raw_bgm, dict) else None)
    if not cfg or cfg.get("enabled") is False:
        return None

    base_gain = clamp_gain_fn(cfg.get("gain_db"), default_gain_db)
    base_duck = clamp_duck_fn(cfg.get("duck_db"), default_duck_db)
    crossfade_sec = clamp_bgm_crossfade_sec(cfg.get("crossfade_sec", cfg.get("crossfadeSec")))
    common = {
        "mute_scenes": list(cfg.get("mute_scenes") or []),
        "mute_lead_sec": cfg.get("mute_lead_sec", 0.85),
        "mute_ramp_sec": cfg.get("mute_ramp_sec", 0.35),
        "mute_max_sec": cfg.get("mute_max_sec"),
        "fade_in_sec": cfg.get("fade_in_sec", 0.8),
        "fade_out_sec": cfg.get("fade_out_sec", 1.2),
        "crossfade_sec": crossfade_sec,
    }

    if not has_raw_bgm_segments(cfg):
        raw_file = str(cfg.get("file") or cfg.get("name") or "").strip()
        if not raw_file or raw_file.lower() in _DISABLE_TOKENS:
            return None
        return {
            **common,
            "enabled": True,
            "file": raw_file,
            "gain_db": base_gain,
            "duck_db": base_duck,
            "_mode": "single",
            "_segment_index": 0,
            "_is_segment_start": chapter_number <= 1,
            "_is_segment_end": chapter_number >= max(1, total_chapters),
            "_has_prev_segment": False,
            "_has_next_segment": False,
        }

    n_ch = max(1, int(total_chapters))
    segs = parse_raw_bgm_segments(
        cfg,
        default_gain_db=base_gain,
        default_duck_db=base_duck,
        clamp_gain_fn=clamp_gain_fn,
        clamp_duck_fn=clamp_duck_fn,
        total_chapters=n_ch,
    )
    if not segs:
        return None

    if n_ch == 1 and len(segs) >= 2:
        return {
            **common,
            "enabled": True,
            "file": segs[0]["file"],
            "gain_db": base_gain,
            "duck_db": base_duck,
            "segments": segs,
            "_mode": "intra_chapter_split",
            "_segment_index": 0,
            "_is_segment_start": True,
            "_is_segment_end": True,
            "_has_prev_segment": False,
            "_has_next_segment": False,
        }

    def _match_seg_index(ch_num: int) -> int | None:
        if ch_num < 1 or ch_num > n_ch:
            return None
        for idx, s in enumerate(segs):
            if int(s["from_chapter"]) <= ch_num <= int(s["to_chapter"]):
                return idx
        return None

    cur_idx = _match_seg_index(chapter_number)
    if cur_idx is None:
        return None
    prev_idx = _match_seg_index(chapter_number - 1)
    next_idx = _match_seg_index(chapter_number + 1)
    seg = segs[cur_idx]
    return {
        **common,
        "enabled": True,
        "file": seg["file"],
        "gain_db": float(seg["gain_db"]),
        "duck_db": float(seg["duck_db"]),
        "_mode": "segments",
        "_segment_index": cur_idx,
        "_is_segment_start": prev_idx != cur_idx,
        "_is_segment_end": next_idx != cur_idx,
        "_has_prev_segment": prev_idx is not None and prev_idx != cur_idx,
        "_has_next_segment": next_idx is not None and next_idx != cur_idx,
    }


def validate_bgm_config_for_lint(
    raw_bgm: Any,
    *,
    proj_dir: Path | None,
    total_chapters: int,
    resolve_file_fn: Callable[[str, Path | None], Path | None],
    min_gain: float,
    max_gain: float,
    min_duck: float,
    max_duck: float,
    chapters: list[Any] | None = None,
    count_units_fn: Callable[[str], int] | None = None,
) -> list[str]:
    """Validate single-track or multi-segment BGM config and return human-readable lint warnings."""
    warnings: list[str] = []
    if not raw_bgm or isinstance(raw_bgm, bool):
        return warnings
    bgm_dict = {"file": raw_bgm} if isinstance(raw_bgm, str) else (raw_bgm if isinstance(raw_bgm, dict) else None)
    if not bgm_dict or bgm_dict.get("enabled") is False:
        return warnings

    def _check_range(obj: dict[str, Any], prefix: str) -> None:
        for gk, lo_b, hi_b in (("gain_db", min_gain, max_gain), ("duck_db", min_duck, max_duck)):
            gval = obj.get(gk)
            if gval is not None and not isinstance(gval, bool):
                try:
                    gf = float(gval)
                    if gf < lo_b or gf > hi_b:
                        warnings.append(f"[BGM Range] {prefix}.{gk}={gval} is outside {lo_b}..{hi_b} dB and will be clamped.")
                except (TypeError, ValueError):
                    warnings.append(f"[BGM Range] {prefix}.{gk}={gval!r} is not a valid number and will use default.")

    _check_range(bgm_dict, "bgm")

    raw_segs = bgm_dict.get("segments")
    if isinstance(raw_segs, list) and len(raw_segs) > 0:
        valid_count = 0
        ch_owner: dict[int, int] = {}
        n_ch = max(1, int(total_chapters))
        for i, item in enumerate(raw_segs, 1):
            if isinstance(item, dict):
                f_ref = str(item.get("file") or item.get("name") or "").strip()
                _check_range(item, f"bgm.segments[{i - 1}]")
                fc = _parse_optional_chapter_int(item.get("from_chapter", item.get("fromChapter")))
                tc = _parse_optional_chapter_int(item.get("to_chapter", item.get("toChapter")))
            elif isinstance(item, str):
                f_ref = item.strip()
                fc, tc = None, None
            else:
                warnings.append(f"[BGM Segment] bgm.segments[{i - 1}] must be an object or track filename string.")
                continue
            if not f_ref or f_ref.lower() in _DISABLE_TOKENS:
                warnings.append(f"[BGM Missing] bgm.segments[{i - 1}].file is empty.")
                continue
            valid_count += 1
            if resolve_file_fn(f_ref, proj_dir) is None:
                warnings.append(
                    f"[BGM Missing] bgm.segments[{i - 1}].file {f_ref!r} was not found in project assets/bgm or shared BGM library."
                )
            if fc is not None and tc is not None and tc < fc:
                warnings.append(f"[BGM Segment] bgm.segments[{i - 1}] has to_chapter ({tc}) < from_chapter ({fc}).")
            if fc is not None and fc > n_ch:
                warnings.append(f"[BGM Segment] bgm.segments[{i - 1}].from_chapter ({fc}) exceeds active chapters ({n_ch}).")
            if fc is not None:
                lo = max(1, fc)
                hi = min(n_ch, tc if tc is not None else n_ch)
                for c_num in range(lo, hi + 1):
                    if c_num in ch_owner:
                        warnings.append(
                            f"[BGM Segment] Chapter {c_num} is covered by multiple BGM segments (#{ch_owner[c_num]} and #{i}); first segment wins."
                        )
                    else:
                        ch_owner[c_num] = i
        if valid_count == 0:
            warnings.append("[BGM Missing] bgm.enabled is true but bgm.segments has no valid track files.")
    else:
        bgm_ref = str(bgm_dict.get("file") or bgm_dict.get("name") or "").strip()
        if bgm_ref and bgm_ref.lower() not in _DISABLE_TOKENS:
            if resolve_file_fn(bgm_ref, proj_dir) is None:
                warnings.append(
                    f"[BGM Missing] bgm.enabled is true but file {bgm_ref!r} was not found in project assets/bgm "
                    f"or shared BGM library; runtime will degrade gracefully to pure voiceover."
                )
        elif not bgm_ref:
            warnings.append(
                "[BGM Missing] bgm.enabled is true but bgm.file is empty; runtime will degrade gracefully to pure voiceover."
            )

    if isinstance(raw_bgm, dict) and isinstance(raw_bgm.get("mute_scenes"), list) and chapters is not None:
        scene_map = {
            str(sc.get("id") or "").strip(): sc
            for ch_item in chapters
            if isinstance(ch_item, dict)
            for sc in (ch_item.get("scenes") or [])
            if isinstance(sc, dict) and not sc.get("disabled") and str(sc.get("id") or "").strip()
        }
        for raw_sid in raw_bgm["mute_scenes"]:
            sid = str(raw_sid or "").strip()
            if not sid:
                continue
            target_sc = scene_map.get(sid)
            if target_sc is None:
                warnings.append(f"[BGM Mute Scene] bgm.mute_scenes references unknown or disabled scene '{sid}'.")
                continue
            sc_clauses = target_sc.get("clauses") or []
            sc_units = (
                sum(count_units_fn(str((c.get("display_text") if isinstance(c, dict) else c) or "")) for c in sc_clauses)
                if count_units_fn is not None
                else 0
            )
            if (
                target_sc.get("primitive") != "chapter_card"
                and (len(sc_clauses) >= 2 or sc_units > 22)
                and raw_bgm.get("mute_max_sec") is None
            ):
                warnings.append(
                    f"[BGM Long-Scene Mute] bgm.mute_scenes includes multi-clause narrative scene '{sid}' "
                    f"({len(sc_clauses)} clauses). Keep mute_scenes=[] for continuous BGM "
                    "(runtime automatically caps drops at mute_max_sec=3.5s to prevent 20-30s BGM blackouts)."
                )
    return warnings


def format_normalized_bgm_summary(norm: dict[str, Any]) -> str | None:
    """Format post-export telemetry summary for single-track or multi-segment BGM."""
    if not norm.get("enabled"):
        return None
    mutes = norm.get("mute_scenes") or []
    mutes_str = ",".join(mutes) if mutes else "none"
    segs = norm.get("segments") or []
    if segs:
        active_segs = [s for s in segs if s.get("exists")]
        if not active_segs:
            return None
        parts = []
        for s in active_segs:
            fc, tc = int(s["from_chapter"]), int(s["to_chapter"])
            ch_lbl = f"Ch{fc}" if fc == tc else f"Ch{fc}-{tc}"
            parts.append(f"[{ch_lbl}] {s['resolvedName']} ({float(s['gain_db']):.1f}dB)")
        return (
            f"==> [BGM Mix] {len(active_segs)} segments: {' -> '.join(parts)} | "
            f"duck_db={float(norm['duck_db']):.1f} dB | crossfade={float(norm.get('crossfade_sec', 1.6)):.1f}s | mute_scenes={mutes_str}"
        )
    if not norm.get("exists"):
        return None
    return (
        f"==> [BGM Mix] track={norm['resolvedName']} | "
        f"gain_db={float(norm['gain_db']):.1f} dB | duck_db={float(norm['duck_db']):.1f} dB | mute_scenes={mutes_str}"
    )


def apply_cli_bgm_overrides_impl(
    proj: dict[str, Any], *, bgm: str | None = None, no_bgm: bool = False,
    bgm_gain_db: float | None = None, bgm_duck_db: float | None = None,
    default_gain_db: float = -28.0, default_duck_db: float = -7.0,
    clamp_gain_fn: Callable[[Any, float], float],
    clamp_duck_fn: Callable[[Any, float], float],
) -> None:
    """Apply in-memory CLI BGM overrides without mutating disk JSON (supports single-track & segments[])."""
    import copy

    has_bgm_arg = bgm is not None and str(bgm).strip() != ""
    if no_bgm and has_bgm_arg:
        raise ValueError("Choose either --bgm or --no-bgm, not both.")
    if no_bgm:
        proj["bgm"] = None
        return

    cur = proj.get("bgm")
    if has_bgm_arg:
        b_str = str(bgm).strip()
        if b_str.lower() in _DISABLE_TOKENS:
            proj["bgm"] = None
            return
        cfg = dict(cur) if isinstance(cur, dict) else {}
        cfg.pop("segments", None)
        cfg["enabled"] = True
        cfg["file"] = b_str
        cfg.setdefault("gain_db", default_gain_db)
        cfg.setdefault("duck_db", default_duck_db)
        cur = cfg
        proj["bgm"] = cur

    if bgm_gain_db is not None or bgm_duck_db is not None:
        if isinstance(cur, str) and cur.strip() and cur.strip().lower() not in _DISABLE_TOKENS:
            cur = {"enabled": True, "file": cur.strip(), "gain_db": default_gain_db, "duck_db": default_duck_db}
        elif cur is None and bgm is None:
            cur = None
        if isinstance(cur, dict):
            cur = copy.deepcopy(cur)
            if bgm_gain_db is not None:
                cur["gain_db"] = clamp_gain_fn(bgm_gain_db, default_gain_db)
            if bgm_duck_db is not None:
                cur["duck_db"] = clamp_duck_fn(bgm_duck_db, default_duck_db)
            if isinstance(cur.get("segments"), list):
                for seg in cur["segments"]:
                    if isinstance(seg, dict):
                        if bgm_gain_db is not None:
                            seg["gain_db"] = cur["gain_db"]
                        if bgm_duck_db is not None:
                            seg["duck_db"] = cur["duck_db"]
            proj["bgm"] = cur


def build_saved_bgm_entry(
    prev_bgm: Any,
    payload: dict[str, Any],
    *,
    total_chapters: int,
    default_gain_db: float,
    default_duck_db: float,
    find_banned_fn: Callable[[Any], str | None],
    clamp_gain_fn: Callable[[Any, float], float],
    clamp_duck_fn: Callable[[Any, float], float],
) -> tuple[dict[str, Any], str]:
    """Construct validated `bgm` JSON object & human history label for save_project_bgm_config."""
    enabled = bool(payload.get("enabled", True))
    req_mode = str(payload.get("mode") or "").strip().lower()
    raw_segments = payload.get("segments")
    use_segments = (req_mode == "segments") or (req_mode != "single" and isinstance(raw_segments, list) and len(raw_segments) > 0)
    gain_db = clamp_gain_fn(payload.get("gain_db", payload.get("gainDb")), default_gain_db)
    duck_db = clamp_duck_fn(payload.get("duck_db", payload.get("duckDb")), default_duck_db)
    crossfade_sec = clamp_bgm_crossfade_sec(payload.get("crossfade_sec", payload.get("crossfadeSec")))

    cleaned_segments: list[dict[str, Any]] = []
    if use_segments:
        cleaned_segments = sanitize_bgm_segments_for_save(
            raw_segments, base_gain_db=gain_db, base_duck_db=duck_db, total_chapters=total_chapters,
            find_banned_fn=find_banned_fn, clamp_gain_fn=clamp_gain_fn, clamp_duck_fn=clamp_duck_fn,
        )
        file_ref = cleaned_segments[0]["file"] if cleaned_segments else ""
        if enabled and not cleaned_segments:
            enabled = False
    else:
        file_ref = str(payload.get("file") or "").strip()
        if file_ref.lower() in _DISABLE_TOKENS:
            file_ref = ""
        if file_ref:
            banned = find_banned_fn(file_ref)
            if banned:
                raise ValueError(f"[Audio Hygiene] {banned}")
        if enabled and not file_ref:
            enabled = False

    raw_mutes = payload.get("mute_scenes", payload.get("muteScenes"))
    mute_scenes: list[str] = []
    if isinstance(raw_mutes, list):
        seen_m: set[str] = set()
        for m in raw_mutes:
            sid = str(m or "").strip()
            if sid and sid not in seen_m:
                seen_m.add(sid)
                mute_scenes.append(sid)

    new_bgm: dict[str, Any] = dict(prev_bgm) if isinstance(prev_bgm, dict) else {}
    new_bgm.pop("name", None)
    new_bgm.update({"enabled": enabled, "file": file_ref, "gain_db": gain_db, "duck_db": duck_db, "mute_scenes": mute_scenes})
    if use_segments and cleaned_segments:
        new_bgm["segments"] = cleaned_segments
        new_bgm["crossfade_sec"] = crossfade_sec
    else:
        new_bgm.pop("segments", None)
        new_bgm.pop("crossfade_sec", None)

    label_track = (
        f"{len(cleaned_segments)}段接力" if (use_segments and cleaned_segments) else Path(file_ref).name
    ) if (enabled and (file_ref or cleaned_segments)) else "关闭"
    return new_bgm, label_track
