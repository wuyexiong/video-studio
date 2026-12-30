"""Primitive editor specification export, safe local asset import, and tiered cache cleanup."""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import Any

from .avatar import resolve_avatar_config
from .config import VALID_PRIMITIVES
from .schema_validator import (
    PRIMITIVE_ALLOWED_KEYS,
    PRIMITIVE_ALLOWED_MODES,
    PRIMITIVE_SPECIFIC_KEYS,
    UNIVERSAL_HEADER_KEYS,
    VALID_TONES,
    _LIST_KEYS,
    _NUMERIC_KEYS,
)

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


def _is_reusable_in_project_asset(src: Path, proj_dir: Path) -> bool:
    """Return True only if `src` lives inside `proj_dir` and NOT inside `.vstudio_cache` / dotfiles / `video_output*`."""
    if not src.is_relative_to(proj_dir):
        return False
    rel_parts = src.relative_to(proj_dir).parts
    if not rel_parts:
        return False
    for part in rel_parts:
        if part.startswith(".") or part.startswith("video_output"):
            return False
    return True


def import_project_asset(
    proj_dir: Path,
    edition_lang: str,
    source_path: Path,
    out_dir: Path | None = None,
    slug: str = "",
    preferred_name: str = "",
) -> dict[str, Any]:
    """Copy a local image/video/audio file into `<proj_dir>/assets/<lang>/` and return its project-relative path."""
    from .project_discovery import compute_file_sha256, resolve_preview_paths, stage_single_media_ref

    proj_dir = proj_dir.resolve()
    src = Path(source_path).expanduser().resolve()
    if not src.is_file():
        raise FileNotFoundError(f"Asset file not found: {src}")
    ext = (Path(preferred_name).suffix if preferred_name and Path(preferred_name).suffix else src.suffix).lower()
    if ext not in ALLOWED_ASSET_EXTS:
        raise ValueError(f"Unsupported asset file type '{ext}'. Allowed: {sorted(ALLOWED_ASSET_EXTS)}")

    assets_dir = proj_dir / "assets" / ("en" if edition_lang == "en" else "zh")
    assets_dir.mkdir(parents=True, exist_ok=True)
    if not preferred_name and _is_reusable_in_project_asset(src, proj_dir):
        rel_path = src.relative_to(proj_dir).as_posix()
        dst = src
    else:
        raw_stem = Path(preferred_name).stem if preferred_name else src.stem
        clean_stem = re.sub(r"[^A-Za-z0-9_.-]+", "_", raw_stem)
        clean_stem = re.sub(r"\.{2,}", "_", clean_stem).strip("._-") or "asset"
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
    Never follows directory symlinks outside `proj_dir`.
    """
    from .project_discovery import _classify_cache_entry, _find_stale_chapter_wavs, dir_size_bytes

    clean_mode = "render" if str(mode or "").strip().lower() == "render" else "all"
    proj_dir = proj_dir.resolve()
    reclaimed = 0
    removed_paths: list[str] = []
    for child in proj_dir.iterdir():
        if child.is_symlink() or not (child.is_dir() and child.name.startswith("video_output")):
            continue
        cache_dir = child / ".vstudio_cache"
        if cache_dir.is_dir() and not cache_dir.is_symlink():
            entries = list(cache_dir.iterdir())
            stale_chaps = _find_stale_chapter_wavs(entries)
            for entry in entries:
                kind = _classify_cache_entry(entry.name, stale_chap_wavs=stale_chaps)
                if kind == "keep":
                    continue
                if clean_mode == "render" and kind in {"preview", "tts"}:
                    continue
                if entry.is_symlink():
                    entry.unlink(missing_ok=True)
                    removed_paths.append(str(entry))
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
                    if stale_f.is_symlink():
                        stale_f.unlink(missing_ok=True)
                        removed_paths.append(str(stale_f))
                    elif stale_f.is_file():
                        try:
                            reclaimed += stale_f.stat().st_size
                        except OSError:
                            pass
                        stale_f.unlink(missing_ok=True)
                        removed_paths.append(str(stale_f))
    return {"ok": True, "mode": clean_mode, "reclaimedBytes": reclaimed, "removedDirs": removed_paths}
