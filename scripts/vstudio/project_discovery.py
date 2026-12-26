"""Project directory & bilingual edition discovery, schema introspection, local asset import, and cache cleanup."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
from pathlib import Path
from typing import Any

from .avatar import resolve_avatar_config
from .config import VALID_PRIMITIVES, sha256_str
from .schema_validator import (
    PRIMITIVE_ALLOWED_KEYS,
    PRIMITIVE_ALLOWED_MODES,
    PRIMITIVE_SPECIFIC_KEYS,
    UNIVERSAL_HEADER_KEYS,
    VALID_TONES,
    _LIST_KEYS,
    _NUMERIC_KEYS,
)
from .hyperframes_manager import discover_hyperframes_subdirs
from .studio_daemon import resolve_preview_key


MEDIA_FIELD_KEYS = ("imageFile", "secondaryImageFile", "videoFile", "avatarFile")
ALLOWED_ASSET_EXTS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".svg",
    ".gif",
    ".mp4",
    ".mov",
    ".webm",
    ".wav",
    ".m4a",
    ".mp3",
}
_PILL_BUDGET_KEYS = {
    "badge",
    "leftPill",
    "rightPill",
    "topPillTag",
    "clickedLabel",
    "primaryAction",
    "secondaryAction",
    "topPill",
}
_TITLE_BUDGET_KEYS = {
    "title",
    "topTitle",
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
    "windowTitle",
    "heading",
    "docTitle",
}
_DETAIL_BUDGET_KEYS = {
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
    "footnote",
    "caption",
    "subText",
}


_FILE_SHA256_CACHE: dict[str, tuple[int, int, str]] = {}
_BUNDLE_META_CACHE: dict[str, tuple[int, int, float, str]] = {}
_BUNDLE_DUR_RE = re.compile(rb'"globalTotalDurationSec"\s*:\s*([0-9]+(?:\.[0-9]+)?)')
_BUNDLE_MODE_RE = re.compile(rb'"mode"\s*:\s*"([^"]{1,32})"')


def compute_file_sha256(path: Path) -> str:
    if not path.is_file():
        return ""
    try:
        st = path.stat()
        key = str(path)
        cached = _FILE_SHA256_CACHE.get(key)
        if cached and cached[0] == st.st_mtime_ns and cached[1] == st.st_size:
            return cached[2]
    except OSError:
        return ""
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    digest = h.hexdigest()
    if len(_FILE_SHA256_CACHE) > 256:
        _FILE_SHA256_CACHE.clear()
    _FILE_SHA256_CACHE[key] = (st.st_mtime_ns, st.st_size, digest)
    return digest


def _read_bundle_duration_fast(bundle_path: Path) -> tuple[float, str]:
    """Read `(globalTotalDurationSec, mode)` from a multi-MB preview_bundle.json without full JSON deserialization."""
    try:
        st = bundle_path.stat()
    except OSError:
        return 0.0, ""
    key = str(bundle_path)
    cached = _BUNDLE_META_CACHE.get(key)
    if cached and cached[0] == st.st_mtime_ns and cached[1] == st.st_size:
        return cached[2], cached[3]

    dur = 0.0
    mode = ""
    try:
        with bundle_path.open("rb") as f:
            head = f.read(65536)
        m_mode = _BUNDLE_MODE_RE.search(head)
        if m_mode:
            mode = m_mode.group(1).decode("utf-8", errors="ignore")
        m_dur = _BUNDLE_DUR_RE.search(head)
        if m_dur:
            dur = float(m_dur.group(1))
        elif st.st_size > 65536:
            with bundle_path.open("rb") as f:
                f.seek(max(0, st.st_size - 65536))
                tail = f.read(65536)
            m_tail = _BUNDLE_DUR_RE.search(tail)
            if m_tail:
                dur = float(m_tail.group(1))
    except OSError:
        return 0.0, ""

    if len(_BUNDLE_META_CACHE) > 64:
        _BUNDLE_META_CACHE.clear()
    _BUNDLE_META_CACHE[key] = (st.st_mtime_ns, st.st_size, dur, mode)
    return dur, mode


def safe_slug_name(slug: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", str(slug or "project")).strip("_") or "project"


def read_json_dict(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        obj = json.loads(path.read_text(encoding="utf-8"))
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {}


def dir_size_bytes(root: Path) -> int:
    if not root.exists():
        return 0
    total = 0
    for dirpath, _dirnames, filenames in os.walk(root):
        for fn in filenames:
            try:
                total += (Path(dirpath) / fn).stat().st_size
            except OSError:
                pass
    return total


_CHAP_WAV_RE = re.compile(r"^(chap_\d+)_.*\.wav$")


def _find_stale_chapter_wavs(entries: list[Path]) -> set[str]:
    """
    When multiple hashed `chap_XX_<hash>.wav` files exist for the same chapter index
    (left behind by prior script/timing revisions), keep only the newest one and
    mark superseded historical copies as disposable render cache.
    """
    by_chapter: dict[str, list[tuple[int, str]]] = {}
    for entry in entries:
        if not entry.is_file():
            continue
        m = _CHAP_WAV_RE.match(entry.name)
        if not m:
            continue
        try:
            mtime_ns = entry.stat().st_mtime_ns
        except OSError:
            mtime_ns = 0
        by_chapter.setdefault(m.group(1), []).append((mtime_ns, entry.name))

    stale: set[str] = set()
    for items in by_chapter.values():
        if len(items) <= 1:
            continue
        items.sort(reverse=True)
        for _, name in items[1:]:
            stale.add(name)
    return stale


def _classify_cache_entry(name: str, stale_chap_wavs: set[str] | None = None) -> str:
    """Classify a top-level entry inside `.vstudio_cache/` as protected metadata, preview, reusable tts/capture, or disposable render."""
    if name.startswith(("review_notes_", "edit_history_", "prev_preview_manifest_")):
        return "keep"
    if name == "studio_public":
        return "preview"
    if stale_chap_wavs and name in stale_chap_wavs:
        return "render"
    if name.startswith("cap_") and name.endswith(".json") and ".pending." not in name:
        return "tts"
    if name.startswith(("clause_", "group_", "chap_", "human_")):
        return "tts"
    return "render"


def inspect_cache_breakdown(cache_dir: Path) -> dict[str, int]:
    """Compute exact byte breakdown of a `.vstudio_cache` directory by safety tier."""
    totals = {"renderBytes": 0, "previewBytes": 0, "ttsBytes": 0, "protectedBytes": 0, "cleanableBytes": 0}
    if not cache_dir.is_dir():
        return totals
    try:
        entries = list(cache_dir.iterdir())
    except OSError:
        return totals
    stale_chaps = _find_stale_chapter_wavs(entries)
    for entry in entries:
        kind = _classify_cache_entry(entry.name, stale_chap_wavs=stale_chaps)
        try:
            sz = dir_size_bytes(entry) if entry.is_dir() else entry.stat().st_size
        except OSError:
            sz = 0
        if kind == "keep":
            totals["protectedBytes"] += sz
        elif kind == "preview":
            totals["previewBytes"] += sz
        elif kind == "tts":
            totals["ttsBytes"] += sz
        else:
            totals["renderBytes"] += sz
    totals["cleanableBytes"] = totals["renderBytes"] + totals["previewBytes"] + totals["ttsBytes"]
    return totals


def _resolve_edition_out_dir(proj_dir: Path, proj_file: Path, lang: str) -> Path:
    if lang == "en" or proj_file.name == "video_project_en.json":
        return (proj_dir / "video_output_en").resolve()
    if proj_file.name == "video_project.json":
        return (proj_dir / "video_output").resolve()
    stem = proj_file.stem
    suffix = stem[len("video_project_") :] if stem.startswith("video_project_") else stem
    cand = proj_dir / f"video_output_{suffix}"
    return cand.resolve() if cand.exists() else (proj_dir / "video_output").resolve()


def resolve_preview_paths(proj_dir: Path, out_dir: Path, slug: str) -> dict[str, Path]:
    """Locate staged preview studio props, preview bundle JSON, and public root for an edition."""
    studio_props_path = out_dir / f"preview_{slug}_studio_props.json"
    preview_props_path = out_dir / f"preview_{slug}_props.json"
    identity = read_json_dict(studio_props_path)
    pub_root_str = str(identity.get("publicRoot") or "")
    public_root = Path(pub_root_str).resolve() if pub_root_str else (out_dir / ".vstudio_cache" / "studio_public").resolve()
    preview_key = str(identity.get("previewKey") or "") or resolve_preview_key(slug, proj_dir, public_root=public_root)
    preview_pub_dir = public_root / preview_key
    return {
        "studioPropsPath": studio_props_path,
        "previewPropsPath": preview_props_path,
        "publicRoot": public_root,
        "previewPubDir": preview_pub_dir,
        "previewKey": Path(preview_key),
        "bundlePath": preview_pub_dir / "preview_bundle.json",
    }


def stage_single_media_ref(proj_dir: Path, raw_ref: str, preview_pub_dir: Path, preview_rel: str) -> str:
    if not raw_ref:
        return ""
    if raw_ref.startswith(f"{preview_rel}/") and (preview_pub_dir / raw_ref[len(preview_rel) + 1 :]).is_file():
        return raw_ref
    src_f = (proj_dir / raw_ref).resolve()
    if not src_f.is_file():
        return ""
    f_st = src_f.stat()
    f_sig = sha256_str(f"{src_f}|{f_st.st_size}|{f_st.st_mtime_ns}")[:8]
    dst_name = f"{src_f.stem}_{f_sig}{src_f.suffix}"
    dst_f = preview_pub_dir / dst_name
    if not dst_f.is_file():
        preview_pub_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src_f, dst_f)
    return f"{preview_rel}/{dst_name}"


_COVER_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}


def _score_cover_candidate(path: Path) -> tuple[int, float]:
    name = path.name.lower()
    score = 0
    if any(k in name for k in ("youtube", "yt_", "_yt", "16x9", "16_9", "16-9", "bilibili", "landscape", "wide")):
        score += 40
    if any(k in name for k in ("cover", "thumb", "hero", "final", "variant_a", "_a.")):
        score += 15
    if any(k in name for k in ("xhs", "xiaohongshu", "douyin", "3x4", "3_4", "3-4", "9x16", "vertical", "portrait", "小红书", "抖音")):
        score -= 25
    if any(k in name for k in ("mask", "raw", "draft", "grid", "sheet", "contact")):
        score -= 40
    try:
        mtime = path.stat().st_mtime
    except OSError:
        mtime = 0.0
    return score, mtime


def find_edition_cover(proj_dir: Path, lang: str, out_dir: Path, slug: str) -> tuple[Path | None, str]:
    """
    Pick the highest-recognition preview thumbnail for a project card:
      1. Edition-matching cover folder (`covers_en/` for EN, `covers/` for ZH) preferring 16:9 covers
      2. Sibling cover folder (`covers/` / `covers_en/`)
      3. Project-root `cover*` / `thumbnail*` image
      4. Fallback to `<out_dir>/<slug>_qa_sheet.jpg` or `<out_dir>/<slug>_storyboard_sheet.jpg`
    """
    folder_order = ("covers_en", "covers") if lang == "en" else ("covers", "covers_en")
    for folder_name in folder_order:
        cdir = proj_dir / folder_name
        if not cdir.is_dir():
            continue
        cands: list[Path] = []
        for p in cdir.iterdir():
            if p.name.startswith("."):
                continue
            if p.is_file() and p.suffix.lower() in _COVER_IMAGE_EXTS:
                cands.append(p)
            elif p.is_dir():
                for sub in p.iterdir():
                    if not sub.name.startswith(".") and sub.is_file() and sub.suffix.lower() in _COVER_IMAGE_EXTS:
                        cands.append(sub)
        if cands:
            cands.sort(key=_score_cover_candidate, reverse=True)
            return cands[0].resolve(), "cover"

    root_cands = [
        p
        for p in proj_dir.iterdir()
        if p.is_file()
        and not p.name.startswith(".")
        and p.suffix.lower() in _COVER_IMAGE_EXTS
        and any(k in p.stem.lower() for k in ("cover", "thumb", "poster"))
    ]
    if root_cands:
        root_cands.sort(key=_score_cover_candidate, reverse=True)
        return root_cands[0].resolve(), "cover"

    qa_path = out_dir / f"{slug}_qa_sheet.jpg"
    if qa_path.is_file():
        return qa_path.resolve(), "qa"
    sb_path = out_dir / f"{slug}_storyboard_sheet.jpg"
    if sb_path.is_file():
        return sb_path.resolve(), "storyboard"
    return None, ""


_EN_PUBLISH_HTML_NAMES = (
    "publish_kit_en.html",
    "publish_kit_youtube_en.html",
    "publish_kit_and_covers_en.html",
    "publish_guide_en.html",
)
_ZH_PUBLISH_HTML_NAMES = (
    "publish_kit_and_covers.html",
    "publish_kit_zh.html",
    "publish_kit_and_covers_zh.html",
    "publish_guide.html",
    "publish_kit.html",
)


def _is_en_publish_html_name(stem: str) -> bool:
    low = stem.lower()
    return (
        low.endswith(("_en", "-en"))
        or "_en_" in low
        or "-en-" in low
        or "youtube_en" in low
        or "youtube-en" in low
    )


def find_edition_publish_guide_html(proj_dir: Path, lang: str, out_dir: Path) -> Path | None:
    """
    Locate the edition-matching publish guide HTML file inside a project:
      - EN edition prefers `publish_kit_en.html` / `publish_kit_youtube_en.html` / `*publish*en*.html`,
        then falls back to general `publish_kit_and_covers.html` / `*publish*.html`.
      - ZH edition prefers `publish_kit_and_covers.html` / `publish_kit_zh.html` / non-EN `*publish*.html`,
        then falls back to EN publish HTML if only EN exists.
    Searches project root first (so relative `./covers/...` paths resolve cleanly), then `out_dir`.
    """
    search_dirs: list[Path] = [proj_dir]
    if out_dir.resolve() != proj_dir.resolve() and out_dir.is_dir():
        search_dirs.append(out_dir)

    primary_names = _EN_PUBLISH_HTML_NAMES if lang == "en" else _ZH_PUBLISH_HTML_NAMES
    fallback_names = _ZH_PUBLISH_HTML_NAMES if lang == "en" else _EN_PUBLISH_HTML_NAMES

    for d in search_dirs:
        for fname in primary_names:
            cand = d / fname
            if cand.is_file():
                return cand.resolve()

    def _scan_publish_htmls(want_en: bool) -> Path | None:
        for d in search_dirs:
            cands: list[Path] = []
            try:
                for p in d.iterdir():
                    if not p.is_file() or p.name.startswith(".") or p.suffix.lower() not in {".html", ".htm"}:
                        continue
                    low = p.stem.lower()
                    if "publish" not in low:
                        continue
                    if _is_en_publish_html_name(low) == want_en:
                        cands.append(p)
            except OSError:
                continue
            if cands:
                cands.sort(key=lambda p: p.stat().st_mtime if p.exists() else 0.0, reverse=True)
                return cands[0].resolve()
        return None

    matched = _scan_publish_htmls(lang == "en")
    if matched is not None:
        return matched

    for d in search_dirs:
        for fname in fallback_names:
            cand = d / fname
            if cand.is_file():
                return cand.resolve()

    return _scan_publish_htmls(lang != "en")


def inspect_edition(proj_dir: Path, proj_file: Path) -> dict[str, Any]:
    """Read summary metadata for one `video_project*.json` edition without mutating files."""
    proj_dir = proj_dir.resolve()
    proj_file = proj_file.resolve()
    raw = read_json_dict(proj_file)
    fname = proj_file.name
    if fname == "video_project_en.json":
        edition_id, lang, label = "en", "en", "English (EN)"
    elif fname == "video_project.json":
        edition_id, lang, label = "zh", "zh", "中文 (ZH)"
    else:
        stem = proj_file.stem
        edition_id = stem[len("video_project_") :] if stem.startswith("video_project_") else stem
        lang = "en" if raw.get("default_preset") == "en" or edition_id.endswith("_en") else "zh"
        label = edition_id

    slug = str(raw.get("slug") or proj_file.stem)
    title = str(raw.get("title") or slug)
    out_dir = _resolve_edition_out_dir(proj_dir, proj_file, lang)
    chapters = raw.get("chapters") if isinstance(raw.get("chapters"), list) else []
    scene_count = 0
    enabled_scene_count = 0
    for ch in chapters:
        if not isinstance(ch, dict):
            continue
        for sc in ch.get("scenes") or []:
            if isinstance(sc, dict):
                scene_count += 1
                if not bool(sc.get("disabled")):
                    enabled_scene_count += 1

    paths = resolve_preview_paths(proj_dir, out_dir, slug)
    identity = read_json_dict(paths["studioPropsPath"])
    bundle_path = paths["bundlePath"]
    has_preview_bundle = bundle_path.is_file()
    preview_mode = str(identity.get("mode") or ("preview" if has_preview_bundle else "none"))
    duration_sec = float(identity.get("totalDurationSec") or 0.0)
    if has_preview_bundle and (duration_sec <= 0.0 or not preview_mode or preview_mode == "none"):
        fast_dur, fast_mode = _read_bundle_duration_fast(bundle_path)
        if duration_sec <= 0.0 and fast_dur > 0.0:
            duration_sec = fast_dur
        if (not preview_mode or preview_mode == "none") and fast_mode:
            preview_mode = fast_mode

    notes_json = read_json_dict(out_dir / ".vstudio_cache" / f"review_notes_{safe_slug_name(slug)}.json")
    notes_map = notes_json.get("notes") if isinstance(notes_json.get("notes"), dict) else {}
    approved_map = notes_json.get("approved") if isinstance(notes_json.get("approved"), dict) else {}
    storyboard_path = out_dir / f"{slug}_storyboard_sheet.jpg"
    cover_path, thumb_kind = find_edition_cover(proj_dir, lang, out_dir, slug)
    publish_guide_path = find_edition_publish_guide_html(proj_dir, lang, out_dir)
    publish_guide_rel = ""
    if publish_guide_path is not None:
        try:
            publish_guide_rel = publish_guide_path.relative_to(proj_dir).as_posix()
        except ValueError:
            publish_guide_rel = publish_guide_path.name
    mp4_candidates = [
        out_dir / f"{slug}_4k60.mp4",
        out_dir / f"{slug}_4k60_h265.mp4",
        out_dir / f"{slug}_4k_30fps.mp4",
        out_dir / f"{slug}_4k_30fps_h265.mp4",
        out_dir / f"{slug}_16x9_60fps.mp4",
        out_dir / f"{slug}_16x9_60fps_h265.mp4",
        out_dir / f"{slug}_16x9.mp4",
        out_dir / f"{slug}_16x9_h265.mp4",
    ]
    existing_mp4s = [p for p in mp4_candidates if p.is_file()]
    existing_mp4s.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    mp4_path = existing_mp4s[0] if existing_mp4s else (out_dir / f"{slug}_16x9.mp4")
    srt_path = out_dir / f"{slug}.srt"
    zh_srt_path = out_dir / f"{slug}.zh.srt"
    try:
        updated_at = proj_file.stat().st_mtime
    except OSError:
        updated_at = 0.0

    cache_bd = inspect_cache_breakdown(out_dir / ".vstudio_cache")
    return {
        "editionId": edition_id,
        "lang": lang,
        "label": label,
        "slug": slug,
        "title": title,
        "projectDir": str(proj_dir),
        "projectFile": str(proj_file),
        "projectFileName": proj_file.name,
        "outDir": str(out_dir),
        "chapterCount": len(chapters),
        "sceneCount": scene_count,
        "enabledSceneCount": enabled_scene_count,
        "durationSec": round(duration_sec, 2),
        "hasPreviewBundle": has_preview_bundle,
        "previewMode": preview_mode if has_preview_bundle else "none",
        "bundleVersion": str(identity.get("bundleVersion") or ""),
        "hasStoryboard": storyboard_path.is_file(),
        "storyboardPath": str(storyboard_path) if storyboard_path.is_file() else "",
        "hasCover": cover_path is not None and thumb_kind == "cover",
        "coverPath": str(cover_path) if cover_path is not None else "",
        "thumbKind": thumb_kind,
        "hasPublishGuideHtml": publish_guide_path is not None,
        "publishGuideHtmlPath": str(publish_guide_path) if publish_guide_path is not None else "",
        "publishGuideHtmlName": publish_guide_path.name if publish_guide_path is not None else "",
        "publishGuideHtmlRelPath": publish_guide_rel,
        "hasMasterMp4": mp4_path.is_file(),
        "mp4Path": str(mp4_path) if mp4_path.is_file() else "",
        "srtPath": str(srt_path) if srt_path.is_file() else "",
        "zhSrtPath": str(zh_srt_path) if zh_srt_path.is_file() else "",
        "approvedCount": sum(1 for v in approved_map.values() if v),
        "noteCount": len(notes_map),
        "cacheBytes": cache_bd["cleanableBytes"],
        "renderCacheBytes": cache_bd["renderBytes"],
        "previewCacheBytes": cache_bd["previewBytes"],
        "ttsCacheBytes": cache_bd["ttsBytes"],
        "updatedAt": round(updated_at, 3),
    }


def discover_project_dir(target_path: Path | str) -> dict[str, Any]:
    """Inspect a directory or `video_project*.json` file and discover all editions (EN / ZH / custom)."""
    p = Path(target_path).expanduser().resolve()
    if not p.exists():
        raise FileNotFoundError(f"Path does not exist: {p}")

    selected_file: Path | None = None
    if p.is_file():
        if p.suffix.lower() != ".json":
            raise ValueError(f"Expected a directory or project .json file, got: {p.name}")
        proj_dir = p.parent
        selected_file = p
    else:
        proj_dir = p

    candidates: list[Path] = []
    for canonical in ("video_project_en.json", "video_project.json"):
        cp = proj_dir / canonical
        if cp.is_file():
            candidates.append(cp)
    for extra in sorted(proj_dir.glob("video_project*.json")):
        if extra.is_file() and extra not in candidates:
            candidates.append(extra)

    if selected_file is not None and selected_file not in candidates:
        raw_sel = read_json_dict(selected_file)
        if isinstance(raw_sel.get("chapters"), list):
            candidates.insert(0, selected_file)
        else:
            raise ValueError(f"JSON file '{selected_file.name}' is missing 'chapters'.")

    if not candidates:
        for cand in sorted(proj_dir.glob("*.json")):
            raw_c = read_json_dict(cand)
            if isinstance(raw_c.get("chapters"), list) and raw_c.get("chapters"):
                candidates.append(cand)

    if not candidates:
        raise ValueError(f"No video_project.json / video_project_en.json found in: {proj_dir}")

    # Validate JSON syntax on primary candidate(s) so corrupted files report clear errors immediately
    valid_candidates: list[Path] = []
    first_parse_err: str = ""
    for cf in candidates:
        try:
            parsed_cf = json.loads(cf.read_text(encoding="utf-8"))
            if isinstance(parsed_cf, dict):
                valid_candidates.append(cf)
            elif not first_parse_err:
                first_parse_err = f"{cf.name} 顶层必须是 JSON 对象"
        except Exception as exc:
            if not first_parse_err:
                first_parse_err = f"{cf.name} JSON 语法错误：{exc}"
    if not valid_candidates:
        raise ValueError(first_parse_err or f"Invalid project JSON in: {proj_dir}")
    candidates = valid_candidates

    editions = [inspect_edition(proj_dir, cf) for cf in candidates]
    default_edition = editions[0]["editionId"]
    if selected_file is not None:
        for ed in editions:
            if Path(ed["projectFile"]).resolve() == selected_file.resolve():
                default_edition = ed["editionId"]
                break

    return {
        "projectDir": str(proj_dir),
        "projectName": editions[0]["title"] or proj_dir.name,
        "folderName": proj_dir.name,
        "defaultEditionId": default_edition,
        "editions": editions,
        "hyperframesDirs": discover_hyperframes_subdirs(proj_dir),
        "totalCacheBytes": sum(int(ed.get("cacheBytes") or 0) for ed in editions),
        "renderCacheBytes": sum(int(ed.get("renderCacheBytes") or 0) for ed in editions),
        "previewCacheBytes": sum(int(ed.get("previewCacheBytes") or 0) for ed in editions),
        "ttsCacheBytes": sum(int(ed.get("ttsCacheBytes") or 0) for ed in editions),
        "updatedAt": max((float(ed.get("updatedAt") or 0.0) for ed in editions), default=0.0),
    }


def build_primitive_specs(proj: dict[str, Any] | None = None, proj_dir: Path | None = None) -> dict[str, Any]:
    """Export schema metadata for all 40 primitives + copy-diet budgets + active avatar moods."""
    primitives_meta: dict[str, Any] = {}
    for prim in sorted(VALID_PRIMITIVES):
        fields_meta: dict[str, dict[str, Any]] = {}
        for k in sorted(PRIMITIVE_ALLOWED_KEYS.get(prim, set())):
            if k in {"tone", "topAccentTone"}:
                ftype = "tone"
            elif k == "mode" and prim in PRIMITIVE_ALLOWED_MODES:
                ftype = "mode"
            elif k == "objectFit":
                ftype = "enum"
            elif k in {"fullBleed", "showTrunkLock", "showRecIndicator", "highlightLastRule"}:
                ftype = "boolean"
            elif k in MEDIA_FIELD_KEYS:
                ftype = "media"
            elif k in _NUMERIC_KEYS or k.endswith("Clause") or (k == "rows" and prim != "row_permission_table"):
                ftype = "number"
            elif k in _LIST_KEYS:
                ftype = "json"
            else:
                ftype = "string"

            f_info: dict[str, Any] = {"type": ftype, "section": "header" if k in UNIVERSAL_HEADER_KEYS else "specific"}
            if k in _PILL_BUDGET_KEYS:
                f_info["cjkBudget"] = {"target": 6, "max": 7, "kind": "pill"}
            elif k in _TITLE_BUDGET_KEYS:
                f_info["cjkBudget"] = {"target": 8, "max": 9, "kind": "title"}
            elif k in _DETAIL_BUDGET_KEYS:
                f_info["cjkBudget"] = {"target": 12, "max": 14, "kind": "detail"}
            if ftype == "mode":
                f_info["options"] = sorted(PRIMITIVE_ALLOWED_MODES[prim])
            elif ftype == "tone":
                f_info["options"] = sorted(VALID_TONES)
            elif k == "objectFit":
                f_info["options"] = ["contain", "cover"]
            fields_meta[k] = f_info

        primitives_meta[prim] = {
            "headerKeys": sorted(UNIVERSAL_HEADER_KEYS),
            "specificKeys": sorted(PRIMITIVE_SPECIFIC_KEYS.get(prim, set())),
            "modes": sorted(PRIMITIVE_ALLOWED_MODES.get(prim, set())),
            "fields": fields_meta,
        }

    avatar_moods = ["normal", "hello", "idea", "emphasize", "inspect", "approve", "question", "awkward", "wait", "alert"]
    avatar_pack_name = ""
    if proj is not None:
        try:
            av_cfg = resolve_avatar_config(proj, proj_dir=proj_dir)
            if av_cfg and av_cfg.get("availableMoods"):
                avatar_moods = sorted(set(["normal", *av_cfg["availableMoods"]]))
                avatar_pack_name = str(av_cfg.get("packName") or "")
        except Exception:
            pass

    return {
        "primitives": primitives_meta,
        "tones": sorted(VALID_TONES),
        "mediaFields": list(MEDIA_FIELD_KEYS),
        "availableAvatarMoods": avatar_moods,
        "avatarPackName": avatar_pack_name,
        "sceneTotalCjkLimit": 45,
    }


def import_project_asset(
    proj_dir: Path,
    edition_lang: str,
    source_path: Path,
    out_dir: Path | None = None,
    slug: str = "",
) -> dict[str, Any]:
    """Copy a local image/video/audio file into `<proj_dir>/assets/<lang>/` and return its project-relative path."""
    proj_dir = proj_dir.resolve()
    src = Path(source_path).expanduser().resolve()
    if not src.is_file():
        raise FileNotFoundError(f"Asset file not found: {src}")
    ext = src.suffix.lower()
    if ext not in ALLOWED_ASSET_EXTS:
        raise ValueError(f"Unsupported asset file type '{ext}'. Allowed: {sorted(ALLOWED_ASSET_EXTS)}")

    assets_dir = proj_dir / "assets" / ("en" if edition_lang == "en" else "zh")
    assets_dir.mkdir(parents=True, exist_ok=True)
    if src.is_relative_to(proj_dir):
        rel_path = src.relative_to(proj_dir).as_posix()
        dst = src
    else:
        clean_stem = re.sub(r"[^A-Za-z0-9_.-]+", "_", src.stem).strip("_") or "asset"
        dst = assets_dir / f"{clean_stem}_{compute_file_sha256(src)[:8]}{ext}"
        if not dst.is_file():
            shutil.copy2(src, dst)
        rel_path = dst.relative_to(proj_dir).as_posix()

    staged_url = ""
    if out_dir and slug:
        paths = resolve_preview_paths(proj_dir, out_dir, slug)
        if paths["bundlePath"].is_file():
            staged_url = stage_single_media_ref(proj_dir, rel_path, paths["previewPubDir"], str(paths["previewKey"]))
    return {"ok": True, "relativePath": rel_path, "absolutePath": str(dst), "fileName": dst.name, "stagedPath": staged_url}


def clean_project_cache(proj_dir: Path, mode: str = "all") -> dict[str, Any]:
    """
    Safely clean `.vstudio_cache` under `video_output*` inside `proj_dir` while ALWAYS preserving
    tiny user metadata (`review_notes_*.json`, `edit_history_*`, `prev_preview_manifest_*`), project JSONs, and final exports.
    - mode="render": removes only heavy disposable render/export/temp caches (keeps real-voice preview & TTS cache!).
    - mode="all": removes render + TTS + staged preview (`studio_public/`) and stale `preview_*_props.json` pointers.
    """
    clean_mode = "render" if str(mode or "").strip().lower() == "render" else "all"
    proj_dir = proj_dir.resolve()
    reclaimed = 0
    removed_paths: list[str] = []
    for child in proj_dir.iterdir():
        if not (child.is_dir() and child.name.startswith("video_output")):
            continue
        cache_dir = child / ".vstudio_cache"
        if cache_dir.is_dir():
            entries = list(cache_dir.iterdir())
            stale_chaps = _find_stale_chapter_wavs(entries)
            for entry in entries:
                kind = _classify_cache_entry(entry.name, stale_chap_wavs=stale_chaps)
                if kind == "keep":
                    continue
                if clean_mode == "render" and kind in {"preview", "tts"}:
                    continue
                try:
                    sz = dir_size_bytes(entry) if entry.is_dir() else entry.stat().st_size
                except OSError:
                    sz = 0
                if entry.is_dir():
                    shutil.rmtree(entry, ignore_errors=True)
                else:
                    entry.unlink(missing_ok=True)
                reclaimed += sz
                removed_paths.append(str(entry))
        if clean_mode == "all":
            for stale_name in ("preview_*_studio_props.json", "preview_*_props.json"):
                for stale_f in child.glob(stale_name):
                    if stale_f.is_file():
                        try:
                            reclaimed += stale_f.stat().st_size
                        except OSError:
                            pass
                        stale_f.unlink(missing_ok=True)
                        removed_paths.append(str(stale_f))
    return {"ok": True, "mode": clean_mode, "reclaimedBytes": reclaimed, "removedDirs": removed_paths}
