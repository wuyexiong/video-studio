"""Structured micro-editing engine, Fast-Path preview bundle hot-patcher, and persistent undo/redo history."""

from __future__ import annotations

import copy
import hashlib
import json
import re
import time
import uuid
from pathlib import Path
from typing import Any

from .avatar import extract_clause_avatar_mood, extract_scene_avatar_fields, resolve_avatar_config, resolve_default_show_subtitles, stage_avatar_pack
from .config import sha256_str
from .fs_sync import atomic_write_json, atomic_write_text, project_edit_lock
from .linter import lint_project
from .project_discovery import (  # noqa: F401 - re-exported for cohesive API
    MEDIA_FIELD_KEYS,
    build_primitive_specs,
    clean_project_cache,
    compute_file_sha256,
    discover_project_dir,
    import_project_asset,
    inspect_edition,
    read_json_dict,
    resolve_preview_paths,
    safe_slug_name,
    stage_single_media_ref,
)
from .text_norm import derive_display_text_from_tts, extract_clause_review_text, normalize_clause_entry


def _find_scene(proj: dict[str, Any], scene_id: str) -> tuple[int, int, dict[str, Any]]:
    for ch_idx, ch in enumerate(proj.get("chapters") or []):
        if not isinstance(ch, dict):
            continue
        for sc_idx, sc in enumerate(ch.get("scenes") or []):
            if isinstance(sc, dict) and str(sc.get("id")) == str(scene_id):
                return ch_idx, sc_idx, sc
    raise KeyError(f"Scene not found: {scene_id}")


def _redistribute_chars_for_display(
    existing_chars: list[dict[str, Any]],
    new_display: str,
    start: float,
    end: float,
) -> list[dict[str, Any]]:
    """Keep smooth karaoke highlight timings when user edits subtitle display_text without re-running alignment."""
    tokens = re.findall(r"[\u4e00-\u9fff]|[A-Za-z0-9]+", new_display) or ([new_display] if new_display else [])
    if not tokens:
        return []
    span_start = float(existing_chars[0]["start"]) if existing_chars else float(start)
    span_end = float(existing_chars[-1]["end"]) if existing_chars else float(end)
    if span_end <= span_start:
        span_end = span_start + max(0.3, float(end) - float(start))
    if len(existing_chars) == len(tokens):
        return [{"text": tok, "start": ch["start"], "end": ch["end"]} for tok, ch in zip(tokens, existing_chars)]
    step = (span_end - span_start) / float(max(1, len(tokens)))
    return [
        {"text": tok, "start": round(span_start + i * step, 3), "end": round(span_start + (i + 1) * step, 3)}
        for i, tok in enumerate(tokens)
    ]


def fast_patch_preview_bundle(
    proj: dict[str, Any],
    proj_dir: Path,
    out_dir: Path,
    slug: str,
) -> dict[str, Any] | None:
    """Fast-Path (<50ms) hot-patch of staged `preview_bundle.json` and `preview_<slug>_studio_props.json`."""
    paths = resolve_preview_paths(proj_dir, out_dir, slug)
    bundle_path = paths["bundlePath"]
    bundle = read_json_dict(bundle_path)
    if not bundle or not isinstance(bundle.get("chapters"), list):
        return None

    preview_pub_dir = paths["previewPubDir"]
    preview_rel = str(paths["previewKey"])
    src_scene_map = {
        str(sc["id"]): sc
        for ch in (proj.get("chapters") or [])
        if isinstance(ch, dict)
        for sc in (ch.get("scenes") or [])
        if isinstance(sc, dict) and sc.get("id")
    }

    avatar_payload = None
    try:
        av_cfg = resolve_avatar_config(proj, proj_dir=proj_dir)
        if av_cfg:
            avatar_payload, _, _ = stage_avatar_pack(av_cfg, preview_pub_dir, preview_rel, use_hardlink=False)
    except Exception:
        avatar_payload = None

    project_title = str(proj.get("title") or slug)
    for ch_payload in bundle["chapters"]:
        if not isinstance(ch_payload, dict):
            continue
        ch_payload["showWaveform"] = bool(proj.get("show_waveform", True))
        ch_payload["waveformStyle"] = str(proj.get("waveform_style", "silk_prism") or "silk_prism")
        ch_payload["showSubtitles"] = resolve_default_show_subtitles(proj)
        ch_payload["subtitleFontSize"] = int(proj.get("subtitle_font_size", 56))
        ch_payload["chapterHudFontSize"] = int(proj.get("chapter_hud_font_size", 40))
        if avatar_payload:
            ch_payload["avatar"] = avatar_payload
        else:
            ch_payload.pop("avatar", None)

        new_captions: list[dict[str, Any]] = []
        for sc_p in ch_payload.get("scenes") or []:
            if not isinstance(sc_p, dict):
                continue
            src_sc = src_scene_map.get(str(sc_p.get("id") or ""))
            if src_sc is None:
                new_captions.extend(sc_p.get("clauses") or [])
                continue

            staged_data = copy.deepcopy(src_sc.get("data") or {})
            for mfield in MEDIA_FIELD_KEYS:
                raw_ref = staged_data.get(mfield)
                if raw_ref:
                    staged_val = stage_single_media_ref(proj_dir, str(raw_ref), preview_pub_dir, preview_rel)
                    staged_data[mfield] = staged_val
                    if not staged_val and mfield == "videoFile" and not staged_data.get("placeholderLabel"):
                        staged_data["placeholderLabel"] = f"Preview Pending Capture · {Path(str(raw_ref)).name}"
            sc_p["data"] = staged_data

            for ak in ("avatar", "avatarMood", "avatarMoodDurationSec"):
                sc_p.pop(ak, None)
            sc_p.update(extract_scene_avatar_fields(src_sc))

            src_clauses = [normalize_clause_entry(cl) for cl in (src_sc.get("clauses") or [])]
            for idx, p_cl in enumerate(sc_p.get("clauses") or []):
                if idx < len(src_clauses):
                    s_cl = src_clauses[idx]
                    new_disp = str(s_cl.get("display_text") or "")
                    if new_disp and new_disp != p_cl.get("displayText"):
                        p_cl["chars"] = _redistribute_chars_for_display(
                            p_cl.get("chars") or [],
                            new_disp,
                            float(p_cl.get("start") or 0.0),
                            float(p_cl.get("end") or 0.0),
                        )
                        p_cl["displayText"] = new_disp
                    rev = extract_clause_review_text(s_cl)
                    if rev:
                        p_cl["reviewText"] = rev
                    else:
                        p_cl.pop("reviewText", None)
                    cl_mood = extract_clause_avatar_mood(s_cl)
                    if cl_mood:
                        p_cl["avatarMood"] = cl_mood
                    else:
                        p_cl.pop("avatarMood", None)
                new_captions.append(p_cl)
        ch_payload["captions"] = new_captions

    bundle["projectTitle"] = project_title
    if bundle["chapters"]:
        bundle["payload"] = bundle["chapters"][0]

    new_version = sha256_str(
        json.dumps(
            {
                "mode": bundle.get("mode", "preview"),
                "title": project_title,
                "masterAudioFile": bundle.get("masterAudioFile", ""),
                "chapters": bundle["chapters"],
                "diffWindows": bundle.get("diffWindows", []),
            },
            ensure_ascii=False,
            sort_keys=True,
        )
    )[:12]
    bundle["bundleVersion"] = new_version

    total_dur_sec = round(float(bundle["chapters"][0].get("globalTotalDurationSec") or 0.0), 3) if bundle["chapters"] else 0.0
    identity_meta = read_json_dict(paths["studioPropsPath"])
    identity_meta.update(
        {
            "slug": slug,
            "previewKey": preview_rel,
            "projectDir": str(proj_dir.resolve()),
            "projectTitle": project_title,
            "publicRoot": str(paths["publicRoot"]),
            "bundleVersion": new_version,
            "mode": bundle.get("mode", "preview"),
            "totalDurationSec": total_dur_sec,
        }
    )
    atomic_write_json(bundle_path, bundle, compact=True)
    atomic_write_json(paths["previewPropsPath"], bundle, compact=True)
    atomic_write_json(paths["studioPropsPath"], identity_meta)
    return identity_meta


def rebuild_dry_preview_bundle(proj: dict[str, Any], proj_dir: Path, out_dir: Path) -> dict[str, Any]:
    """Run synchronous (<200ms) dry-preview chapter build + bundle staging (zero TTS/GPU)."""
    from .chapter_builders import build_chapters_dry_preview_mode
    from .studio_daemon import stage_preview_bundle

    proj_copy = copy.deepcopy(proj)
    slug = str(proj_copy.get("slug") or "project")
    fps = int(proj_copy.get("fps") or 30)
    speed_default = float(proj_copy.get("speed_factor") or 1.06)
    chapters = build_chapters_dry_preview_mode(proj_copy, speed_default=speed_default, fps=fps)
    _, studio_props_path, _, _ = stage_preview_bundle(
        proj=proj_copy,
        proj_dir=proj_dir,
        out_dir=out_dir,
        chapters=chapters,
        slug=slug,
        fps=fps,
        mode_name="dry-preview",
    )
    return read_json_dict(studio_props_path)


def compute_dirty_tts_clauses(proj: dict[str, Any], bundle: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Compare current `video_project.json` clauses against staged real-audio `preview_bundle.json`."""
    if not bundle or bundle.get("mode") != "preview":
        return []
    staged_map = {
        str(sc["id"]): sc
        for ch in (bundle.get("chapters") or [])
        for sc in (ch.get("scenes") or [])
        if isinstance(sc, dict) and sc.get("id")
    }
    dirty: list[dict[str, Any]] = []
    for ch in proj.get("chapters") or []:
        for sc in ch.get("scenes") or []:
            if not isinstance(sc, dict) or not sc.get("id"):
                continue
            sc_id = str(sc["id"])
            staged_sc = staged_map.get(sc_id)
            if bool(sc.get("disabled")):
                if staged_sc is not None:
                    dirty.append({"sceneId": sc_id, "clauseIndex": -1, "reason": "scene_disabled"})
                continue
            if staged_sc is None:
                dirty.append({"sceneId": sc_id, "clauseIndex": -1, "reason": "scene_added_or_enabled"})
                continue
            src_clauses = [normalize_clause_entry(cl) for cl in (sc.get("clauses") or [])]
            staged_clauses = staged_sc.get("clauses") or []
            if len(src_clauses) != len(staged_clauses):
                dirty.append({"sceneId": sc_id, "clauseIndex": -1, "reason": "clause_count_changed"})
                continue
            for idx, (s_cl, p_cl) in enumerate(zip(src_clauses, staged_clauses)):
                cur_tts = str(s_cl.get("tts_text") or s_cl.get("display_text") or "").strip()
                old_tts = str(p_cl.get("ttsText") or "").strip()
                if cur_tts != old_tts:
                    dirty.append(
                        {"sceneId": sc_id, "clauseIndex": idx, "reason": "tts_text_changed", "currentTts": cur_tts, "stagedTts": old_tts}
                    )
    return dirty


class EditHistoryStore:
    """Persistent per-edition JSON undo/redo ring buffer (up to 50 steps) with external-change hash tracking."""

    def __init__(self, out_dir: Path, slug: str, max_steps: int = 50) -> None:
        out_res = out_dir.resolve()
        self._lock_dir = out_res.parent if out_res.name.startswith("video_output") else out_res
        self.hist_dir = out_res / ".vstudio_cache" / f"edit_history_{safe_slug_name(slug)}"
        self.meta_path = self.hist_dir / "index.json"
        self.max_steps = max(5, int(max_steps))

    def _load_meta(self) -> dict[str, Any]:
        meta = read_json_dict(self.meta_path)
        meta.setdefault("undo", [])
        meta.setdefault("redo", [])
        meta.setdefault("lastWrittenHash", "")
        return meta

    def _save_meta(self, meta: dict[str, Any]) -> None:
        self.hist_dir.mkdir(parents=True, exist_ok=True)
        atomic_write_json(self.meta_path, meta)

    def _write_snapshot(self, raw_text: str) -> str:
        self.hist_dir.mkdir(parents=True, exist_ok=True)
        digest = hashlib.sha256(raw_text.encode("utf-8")).hexdigest()[:8]
        snap_id = f"snap_{int(time.time() * 1000)}_{uuid.uuid4().hex[:6]}_{digest}.json"
        atomic_write_text(self.hist_dir / snap_id, raw_text)
        return snap_id

    def _prune_unused(self, meta: dict[str, Any]) -> None:
        keep = {item["file"] for item in meta["undo"] + meta["redo"] if isinstance(item, dict) and item.get("file")}
        keep.add("index.json")
        if self.hist_dir.is_dir():
            for f in self.hist_dir.iterdir():
                if f.is_file() and not f.name.startswith(".") and f.name not in keep:
                    f.unlink(missing_ok=True)

    def record_before_write(self, prev_raw_text: str, new_hash: str, label: str) -> dict[str, Any]:
        with project_edit_lock(self._lock_dir):
            meta = self._load_meta()
            meta["undo"].append(
                {
                    "file": self._write_snapshot(prev_raw_text),
                    "label": label or "微剪修改",
                    "ts": round(time.time(), 3),
                    "hash": hashlib.sha256(prev_raw_text.encode("utf-8")).hexdigest(),
                }
            )
            meta["undo"] = meta["undo"][-self.max_steps :]
            meta["redo"] = []
            meta["lastWrittenHash"] = new_hash
            self._save_meta(meta)
            self._prune_unused(meta)
            return self.status(current_hash=new_hash)

    def set_known_hash(self, file_hash: str) -> None:
        with project_edit_lock(self._lock_dir):
            meta = self._load_meta()
            meta["lastWrittenHash"] = file_hash
            self._save_meta(meta)

    def _pop(self, src_key: str, dst_key: str, current_raw_text: str) -> tuple[str, str] | None:
        with project_edit_lock(self._lock_dir):
            meta = self._load_meta()
            if not meta[src_key]:
                return None
            entry = meta[src_key].pop()
            snap_path = self.hist_dir / entry["file"]
            if not snap_path.is_file():
                self._save_meta(meta)
                return None
            restored_text = snap_path.read_text(encoding="utf-8")
            parsed_check = json.loads(restored_text)
            if not isinstance(parsed_check, dict):
                raise ValueError("Corrupted edit history snapshot (root is not a JSON object)")
            meta[dst_key].append(
                {
                    "file": self._write_snapshot(current_raw_text),
                    "label": entry.get("label", "修改"),
                    "ts": round(time.time(), 3),
                    "hash": hashlib.sha256(current_raw_text.encode("utf-8")).hexdigest(),
                }
            )
            meta["lastWrittenHash"] = hashlib.sha256(restored_text.encode("utf-8")).hexdigest()
            self._save_meta(meta)
            self._prune_unused(meta)
            return restored_text, str(entry.get("label") or "修改")

    def pop_undo(self, current_raw_text: str) -> tuple[str, str] | None:
        return self._pop("undo", "redo", current_raw_text)

    def pop_redo(self, current_raw_text: str) -> tuple[str, str] | None:
        return self._pop("redo", "undo", current_raw_text)

    def status(self, current_hash: str = "") -> dict[str, Any]:
        meta = self._load_meta()
        last_h = str(meta.get("lastWrittenHash") or "")
        return {
            "canUndo": len(meta["undo"]) > 0,
            "canRedo": len(meta["redo"]) > 0,
            "undoCount": len(meta["undo"]),
            "redoCount": len(meta["redo"]),
            "undoLabel": str(meta["undo"][-1].get("label") or "") if meta["undo"] else "",
            "redoLabel": str(meta["redo"][-1].get("label") or "") if meta["redo"] else "",
            "lastWrittenHash": last_h,
            "externalChanged": bool(last_h and current_hash and last_h != current_hash),
        }


def _apply_single_op(proj: dict[str, Any], op: dict[str, Any]) -> tuple[str, str]:
    kind = str(op.get("op") or "").strip()

    if kind == "update_scene_data":
        scene_id = str(op.get("sceneId") or "")
        _, _, sc = _find_scene(proj, scene_id)
        data = sc.setdefault("data", {})
        if not isinstance(data, dict):
            data = sc["data"] = {}
        patch = op.get("patch") if isinstance(op.get("patch"), dict) else {}
        for k, v in patch.items():
            if v is None:
                data.pop(k, None)
            else:
                data[k] = v
        for dk in op.get("deleteKeys") or []:
            data.pop(str(dk), None)
        return "instant", f"修改 {scene_id} 画面({', '.join(list(patch.keys())[:3]) or 'data'})"

    if kind == "update_scene_meta":
        scene_id = str(op.get("sceneId") or "")
        _, _, sc = _find_scene(proj, scene_id)
        tier = "instant"
        changed_fields: list[str] = []
        for field in ("disabled", "avatar", "avatarMood", "avatarMoodDurationSec", "pause_after_ms", "sfx"):
            if field not in op:
                continue
            val = op[field]
            if val is None or val == "":
                sc.pop(field, None)
            else:
                sc[field] = val
            changed_fields.append(field)
            if field in {"disabled", "pause_after_ms", "sfx"}:
                tier = "restitch"
        return tier, f"更新 {scene_id} ({', '.join(changed_fields)})"

    if kind == "update_clause":
        scene_id = str(op.get("sceneId") or "")
        c_idx = int(op.get("clauseIndex"))
        _, _, sc = _find_scene(proj, scene_id)
        clauses = sc.get("clauses")
        if not isinstance(clauses, list) or c_idx < 0 or c_idx >= len(clauses):
            raise IndexError(f"Clause index {c_idx} out of range for scene '{scene_id}'")
        orig = clauses[c_idx]
        norm = normalize_clause_entry(orig)
        orig_tts = str(norm.get("tts_text") or "")
        cl_dict: dict[str, Any] = dict(orig) if isinstance(orig, dict) else {}
        cl_dict["display_text"] = norm["display_text"]
        cl_dict["tts_text"] = orig_tts
        tier = "instant"

        if "display_text" in op:
            new_disp = str(op["display_text"] or "").strip()
            if not new_disp:
                raise ValueError("display_text cannot be empty")
            cl_dict["display_text"] = new_disp

        if "zh_text" in op or "review_text" in op:
            raw_zh = op.get("zh_text") if "zh_text" in op else op.get("review_text")
            for old_k in ("review_text", "reviewText", "zh_text", "zhText"):
                cl_dict.pop(old_k, None)
            if str(raw_zh or "").strip():
                cl_dict["zh_text"] = str(raw_zh).strip()

        if "tts_text" in op:
            new_tts = str(op["tts_text"] or "").strip()
            if not new_tts:
                raise ValueError("tts_text cannot be empty")
            if new_tts != orig_tts:
                cl_dict["tts_text"] = new_tts
                tier = "resynth"
                if op.get("sync_display_from_tts") and "display_text" not in op:
                    cl_dict["display_text"] = derive_display_text_from_tts(new_tts)

        if "avatarMood" in op:
            mood = str(op.get("avatarMood") or "").strip()
            if mood and mood != "inherit":
                cl_dict["avatarMood"] = mood
            else:
                cl_dict.pop("avatarMood", None)

        if "pause_ms" in op or "pause_after_ms" in op:
            raw_p = op.get("pause_after_ms") if "pause_after_ms" in op else op.get("pause_ms")
            cl_dict.pop("pause_ms", None)
            cl_dict.pop("pause_after_ms", None)
            if raw_p is not None and raw_p != "":
                cl_dict["pause_ms"] = max(0, min(5000, int(round(float(raw_p)))))
            if tier == "instant":
                tier = "restitch"

        extra_keys = set(cl_dict.keys()) - {"display_text", "tts_text"}
        if isinstance(orig, str) and not extra_keys and cl_dict["display_text"] == derive_display_text_from_tts(cl_dict["tts_text"]):
            clauses[c_idx] = cl_dict["tts_text"]
        else:
            clauses[c_idx] = cl_dict
        return tier, f"微剪 {scene_id} 句#{c_idx + 1}"

    if kind == "update_project_meta":
        changed = []
        tier = "instant"
        for field in ("title", "show_subtitles", "show_waveform", "subtitle_font_size", "waveform_style", "avatar", "bgm"):
            if field in op:
                if op[field] is None:
                    proj.pop(field, None)
                else:
                    proj[field] = op[field]
                changed.append(field)
                if field == "bgm":
                    tier = "restitch"
        return tier, f"更新工程设置({', '.join(changed)})"

    if kind == "reorder_scenes":
        ch_idx = int(op.get("chapterIndex"))
        new_ids = [str(x) for x in (op.get("sceneIds") or [])]
        ch = (proj.get("chapters") or [])[ch_idx]
        cur_scenes = ch.get("scenes") or []
        by_id = {str(sc.get("id")): sc for sc in cur_scenes}
        if set(new_ids) != set(by_id.keys()) or len(new_ids) != len(cur_scenes):
            raise ValueError("sceneIds must be an exact permutation of existing chapter scene IDs")
        ch["scenes"] = [by_id[sid] for sid in new_ids]
        return "restitch", f"调整第 {ch_idx + 1} 章分镜顺序"

    raise ValueError(f"Unsupported patch op: {kind!r}")


_TIER_RANK = {"instant": 1, "restitch": 2, "resynth": 3}


def apply_project_patch(
    proj_file: Path,
    out_dir: Path,
    ops: list[dict[str, Any]],
    label: str = "",
    base_hash: str | None = None,
    force: bool = False,
) -> dict[str, Any]:
    """Atomically apply micro-edits to `video_project*.json`, lint, save undo snapshot, and hot-patch bundle."""
    proj_file, proj_dir, out_dir = proj_file.resolve(), proj_file.resolve().parent, out_dir.resolve()
    if not ops:
        raise ValueError("ops must be a non-empty list")

    with project_edit_lock(proj_dir):
        orig_raw_text = proj_file.read_text(encoding="utf-8")
        current_hash = hashlib.sha256(orig_raw_text.encode("utf-8")).hexdigest()
        if base_hash and not force and base_hash != current_hash:
            return {
                "ok": False,
                "conflict": True,
                "error": "Project file was modified externally (e.g. by Agent or IDE).",
                "currentHash": current_hash,
            }

        proj = json.loads(orig_raw_text)
        slug = safe_slug_name(str(proj.get("slug") or proj_file.stem))
        mutated = copy.deepcopy(proj)
        max_tier = "instant"
        auto_labels: list[str] = []
        for op in ops:
            tier, op_lbl = _apply_single_op(mutated, op)
            if _TIER_RANK[tier] > _TIER_RANK[max_tier]:
                max_tier = tier
            auto_labels.append(op_lbl)

        lint_warnings = lint_project(copy.deepcopy(mutated), strict_sync=False, proj_dir=proj_dir)
        new_raw_text = json.dumps(mutated, ensure_ascii=False, indent=2) + "\n"
        new_hash = hashlib.sha256(new_raw_text.encode("utf-8")).hexdigest()
        atomic_write_text(proj_file, new_raw_text)

        hist_status = EditHistoryStore(out_dir, slug).record_before_write(
            orig_raw_text, new_hash, label.strip() or " · ".join(auto_labels[:2])
        )
        paths = resolve_preview_paths(proj_dir, out_dir, slug)
        existing_identity = read_json_dict(paths["studioPropsPath"])
        needs_rebuild = ""
        if max_tier == "instant":
            new_identity = fast_patch_preview_bundle(mutated, proj_dir, out_dir, slug)
        elif str(existing_identity.get("mode") or "") == "dry-preview" or not paths["bundlePath"].is_file():
            new_identity = rebuild_dry_preview_bundle(mutated, proj_dir, out_dir)
        else:
            new_identity = fast_patch_preview_bundle(mutated, proj_dir, out_dir, slug)
            needs_rebuild = "preview"

        return {
            "ok": True,
            "tier": max_tier,
            "needsRebuild": needs_rebuild,
            "sourceHash": new_hash,
            "bundleVersion": str((new_identity or existing_identity).get("bundleVersion") or ""),
            "lintWarnings": lint_warnings,
            "history": hist_status,
            "dirtyTts": compute_dirty_tts_clauses(mutated, read_json_dict(paths["bundlePath"])),
            "source": mutated,
        }


def apply_undo_or_redo(proj_file: Path, out_dir: Path, direction: str = "undo") -> dict[str, Any]:
    """Undo or redo the last micro-edit snapshot and hot-refresh the preview bundle."""
    proj_file, proj_dir, out_dir = proj_file.resolve(), proj_file.resolve().parent, out_dir.resolve()
    with project_edit_lock(proj_dir):
        cur_text = proj_file.read_text(encoding="utf-8")
        slug = safe_slug_name(str(json.loads(cur_text).get("slug") or proj_file.stem))
        hist = EditHistoryStore(out_dir, slug)
        res = hist.pop_undo(cur_text) if direction == "undo" else hist.pop_redo(cur_text)
        if res is None:
            return {"ok": False, "error": "Nothing to undo" if direction == "undo" else "Nothing to redo"}
        restored_text, label = res

        restored_proj = json.loads(restored_text)
        atomic_write_text(proj_file, restored_text)
        new_hash = hashlib.sha256(restored_text.encode("utf-8")).hexdigest()
        lint_warnings = lint_project(copy.deepcopy(restored_proj), strict_sync=False, proj_dir=proj_dir)
        paths = resolve_preview_paths(proj_dir, out_dir, slug)
        existing_identity = read_json_dict(paths["studioPropsPath"])
        if str(existing_identity.get("mode") or "") == "dry-preview":
            new_identity = rebuild_dry_preview_bundle(restored_proj, proj_dir, out_dir)
        else:
            new_identity = fast_patch_preview_bundle(restored_proj, proj_dir, out_dir, slug)

        return {
            "ok": True,
            "direction": direction,
            "label": label,
            "sourceHash": new_hash,
            "bundleVersion": str((new_identity or existing_identity).get("bundleVersion") or ""),
            "lintWarnings": lint_warnings,
            "history": hist.status(current_hash=new_hash),
            "dirtyTts": compute_dirty_tts_clauses(restored_proj, read_json_dict(paths["bundlePath"])),
            "source": restored_proj,
        }


def set_project_avatar_visibility(proj_file: Path, out_dir: Path, enabled: bool) -> dict[str, Any]:
    """Atomically toggle Little Bear IP (`avatar`) on/off in `video_project*.json` and hot-patch preview bundle in <50ms."""
    proj_file, proj_dir, out_dir = proj_file.resolve(), proj_file.resolve().parent, out_dir.resolve()
    with project_edit_lock(proj_dir):
        orig_raw_text = proj_file.read_text(encoding="utf-8")
        proj = json.loads(orig_raw_text)
        slug = safe_slug_name(str(proj.get("slug") or proj_file.stem))

        mutated = copy.deepcopy(proj)
        prev_av = mutated.get("avatar")
        if enabled:
            if isinstance(prev_av, dict):
                next_av: Any = {**prev_av, "enabled": True}
            else:
                next_av = "default"
            mutated["avatar"] = next_av
            av_cfg = resolve_avatar_config(mutated, proj_dir=proj_dir)
            if not av_cfg:
                raise ValueError(
                    "未检测到全局默认小熊 IP 素材包，请在 .vstudio.local.json 中配置 \"default_avatar\" 目录路径"
                )
        else:
            if isinstance(prev_av, dict):
                next_av = {**prev_av, "enabled": False}
            else:
                next_av = False
            mutated["avatar"] = next_av
            av_cfg = None

        lint_warnings = lint_project(copy.deepcopy(mutated), strict_sync=False, proj_dir=proj_dir)
        new_raw_text = json.dumps(mutated, ensure_ascii=False, indent=2) + "\n"
        new_hash = hashlib.sha256(new_raw_text.encode("utf-8")).hexdigest()
        atomic_write_text(proj_file, new_raw_text)

        hist_status = EditHistoryStore(out_dir, slug).record_before_write(
            orig_raw_text, new_hash, "显示小熊 IP" if enabled else "隐藏小熊 IP"
        )
        paths = resolve_preview_paths(proj_dir, out_dir, slug)
        existing_identity = read_json_dict(paths["studioPropsPath"])
        patched = fast_patch_preview_bundle(mutated, proj_dir, out_dir, slug)
        if patched is None and not paths["bundlePath"].is_file():
            patched = rebuild_dry_preview_bundle(mutated, proj_dir, out_dir)

        return {
            "ok": True,
            "avatarEnabled": bool(av_cfg),
            "rawAvatar": mutated["avatar"],
            "packName": str((av_cfg or {}).get("packName") or ""),
            "sourceHash": new_hash,
            "bundleVersion": str((patched or existing_identity).get("bundleVersion") or ""),
            "lintWarnings": lint_warnings,
            "history": hist_status,
        }


_VALID_WAVEFORM_STYLES = {"silk_prism", "silk_ribbon", "bars"}


def set_project_waveform_visibility(
    proj_file: Path,
    out_dir: Path,
    enabled: bool,
    style: str | None = None,
) -> dict[str, Any]:
    """Atomically toggle bottom-right voice waveform HUD (`show_waveform`) in `video_project*.json` and hot-patch preview bundle in <50ms."""
    proj_file, proj_dir, out_dir = proj_file.resolve(), proj_file.resolve().parent, out_dir.resolve()
    with project_edit_lock(proj_dir):
        orig_raw_text = proj_file.read_text(encoding="utf-8")
        proj = json.loads(orig_raw_text)
        slug = safe_slug_name(str(proj.get("slug") or proj_file.stem))

        mutated = copy.deepcopy(proj)
        show_wf = bool(enabled)
        mutated["show_waveform"] = show_wf
        if style is not None:
            clean_style = str(style).strip().lower()
            if clean_style not in _VALID_WAVEFORM_STYLES:
                raise ValueError(f"Unsupported waveform_style: {style!r}")
            mutated["waveform_style"] = clean_style
        wf_style = str(mutated.get("waveform_style") or "silk_prism")

        lint_warnings = lint_project(copy.deepcopy(mutated), strict_sync=False, proj_dir=proj_dir)
        new_raw_text = json.dumps(mutated, ensure_ascii=False, indent=2) + "\n"
        new_hash = hashlib.sha256(new_raw_text.encode("utf-8")).hexdigest()
        atomic_write_text(proj_file, new_raw_text)

        hist_status = EditHistoryStore(out_dir, slug).record_before_write(
            orig_raw_text, new_hash, "显示右下角声纹波纹" if show_wf else "隐藏右下角声纹波纹"
        )
        paths = resolve_preview_paths(proj_dir, out_dir, slug)
        existing_identity = read_json_dict(paths["studioPropsPath"])
        patched = fast_patch_preview_bundle(mutated, proj_dir, out_dir, slug)
        if patched is None and not paths["bundlePath"].is_file():
            patched = rebuild_dry_preview_bundle(mutated, proj_dir, out_dir)

        return {
            "ok": True,
            "showWaveform": show_wf,
            "waveformStyle": wf_style,
            "sourceHash": new_hash,
            "bundleVersion": str((patched or existing_identity).get("bundleVersion") or ""),
            "lintWarnings": lint_warnings,
            "history": hist_status,
        }
