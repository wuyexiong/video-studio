"""Preview delta-diff tracking, dual-track script review sheet, and all-scene storyboard contact sheet renderer."""

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

from .config import (
    CHROME_PATH,
    REMOTION_BIN,
    RUNTIME_DIR,
    compute_runtime_source_hash,
    detect_remotion_headless_shell,
    resolve_render_browser_config,
    sha256_str,
)


_TRAILING_PUNCT_NORM_RE = re.compile(r"[，。！？、；：,.!?;:…—]+$")


def _atomic_write_json(target_path: Path, data: dict) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_p = target_path.with_suffix(f".{os.getpid()}.tmp.json")
    tmp_p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_p.replace(target_path)


def _link_or_copy(src: Path, dst: Path) -> None:
    dst.unlink(missing_ok=True)
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def has_distinct_phonetic_tts(display_text: str | None, tts_text: str | None) -> bool:
    """Return True when tts_text differs meaningfully from display_text (e.g. English phonetic respelling)."""
    def _norm(val: str | None) -> str:
        s = _TRAILING_PUNCT_NORM_RE.sub("", str(val or "").strip())
        return re.sub(r"\s+", " ", s).lower()

    d = _norm(display_text)
    t = _norm(tts_text)
    return bool(d and t and d != t)


def compute_scene_content_hash(raw_sc: dict, proj_dir: Path) -> str:
    """
    Compute a deterministic, mode-independent fingerprint for a scene so:
    - Any edit to `primitive`, `scene.data`, media file contents, or spoken/caption clauses marks it modified;
    - Switching `--dry-preview` -> `--preview` without editing script/assets does NOT falsely mark scenes changed.
    """
    resolved_proj = proj_dir.resolve()
    raw_data = json.loads(json.dumps(raw_sc.get("data") or {}))
    if isinstance(raw_data, dict):
        for field in ("videoFile", "avatarFile", "imageFile", "secondaryImageFile"):
            ref = raw_data.get(field)
            if isinstance(ref, str) and ref and not re.match(r"^(?:https?:|data:|blob:)", ref, flags=re.IGNORECASE):
                cand = (resolved_proj / ref).resolve()
                if cand.is_file():
                    st = cand.stat()
                    raw_data[field] = f"{ref}|{st.st_size}|{st.st_mtime_ns}"
    clauses_sig = [
        {
            "d": str(c.get("displayText") or c.get("display_text") or "").strip(),
            "t": str(c.get("ttsText") or c.get("tts_text") or c.get("displayText") or c.get("display_text") or "").strip(),
            "v": str(c.get("voice") or ""),
            "p": str(c.get("preset") or ""),
            "m": str(c.get("avatarMood") or c.get("avatar_mood") or ""),
        }
        for c in (raw_sc.get("clauses") or [])
    ]
    canon = json.dumps(
        {
            "primitive": str(raw_sc.get("primitive") or ""),
            "data": raw_data,
            "clauses": clauses_sig,
            "avatar": raw_sc.get("avatar"),
            "avatarMood": raw_sc.get("avatarMood") or raw_sc.get("avatar_mood"),
            "avatarMoodDurationSec": raw_sc.get("avatarMoodDurationSec") or raw_sc.get("avatar_mood_duration_sec"),
        },
        ensure_ascii=False,
        sort_keys=True,
    )
    return sha256_str(canon)[:16]


def compute_and_apply_preview_diff(
    chapters_raw: list[dict],
    chapter_payloads: list[dict],
    proj_dir: Path,
    out_dir: Path,
    context_sec: float = 2.0,
    slug: str | None = None,
) -> tuple[list[dict], dict]:
    """
    Compare current scene content hashes against `<out_dir>/.vstudio_cache/prev_preview_manifest_<slug>.json`,
    stamp `diffStatus` ('added' | 'modified' | 'unchanged') onto `chapter_payloads`, and build coalesced
    `diffWindows` (each with +/- `context_sec` chapter padding) for `StudioDiffPreview`.
    """
    cache_dir = out_dir / ".vstudio_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    safe_slug = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(slug or "").strip()).strip("_")
    manifest_name = f"prev_preview_manifest_{safe_slug}.json" if safe_slug else "prev_preview_manifest.json"
    manifest_path = cache_dir / manifest_name

    cur_hashes: dict[str, str] = {}
    for ch in chapters_raw:
        c_num = int(ch.get("chapterIndex", 1))
        for sc in ch.get("scenes", []):
            key = f"ch{c_num}:{sc.get('id', '')}"
            cur_hashes[key] = compute_scene_content_hash(sc, proj_dir)

    prev_data: dict | None = None
    if manifest_path.is_file():
        try:
            prev_data = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            prev_data = None

    statuses: dict[str, str] = {}
    removed_keys: list[str] = []

    if not isinstance(prev_data, dict) or not isinstance(prev_data.get("sceneHashes"), dict):
        round_num = 1
        statuses = {k: "unchanged" for k in cur_hashes}
        _atomic_write_json(
            manifest_path,
            {
                "slug": safe_slug,
                "round": round_num,
                "sceneHashes": cur_hashes,
                "lastDiffStatuses": {},
                "lastRemovedScenes": [],
            },
        )
    else:
        prev_hashes: dict[str, str] = prev_data["sceneHashes"]
        prev_round = int(prev_data.get("round") or 1)
        if cur_hashes == prev_hashes:
            round_num = prev_round
            preserved = prev_data.get("lastDiffStatuses") or {}
            statuses = {k: str(preserved.get(k) or "unchanged") for k in cur_hashes}
            removed_keys = list(prev_data.get("lastRemovedScenes") or [])
        else:
            round_num = prev_round + 1
            for k, h in cur_hashes.items():
                if k not in prev_hashes:
                    statuses[k] = "added"
                elif prev_hashes[k] != h:
                    statuses[k] = "modified"
                else:
                    statuses[k] = "unchanged"
            removed_keys = [k for k in prev_hashes if k not in cur_hashes]
            _atomic_write_json(
                manifest_path,
                {
                    "slug": safe_slug,
                    "round": round_num,
                    "sceneHashes": cur_hashes,
                    "lastDiffStatuses": {k: v for k, v in statuses.items() if v != "unchanged"},
                    "lastRemovedScenes": removed_keys,
                },
            )

    diff_windows: list[dict] = []
    changed_keys: list[str] = []
    added_count = 0
    modified_count = 0

    for ch_p in chapter_payloads:
        c_num = int(ch_p.get("chapterIndex", 1))
        ch_dur = max(0.5, float(ch_p.get("chapterDurationSec", 5.0)))
        for sc in ch_p.get("scenes", []):
            key = f"ch{c_num}:{sc.get('id', '')}"
            st = statuses.get(key, "unchanged")
            sc["diffStatus"] = st
            if st not in ("added", "modified"):
                continue
            changed_keys.append(key)
            if st == "added":
                added_count += 1
            else:
                modified_count += 1

            sc_start = float(sc.get("start", 0.0))
            sc_end = float(sc.get("end", sc_start + float(sc.get("duration", 3.0))))
            w_start = round(max(0.0, sc_start - context_sec), 3)
            w_end = round(min(ch_dur, sc_end + context_sec), 3)

            prev_w = diff_windows[-1] if diff_windows else None
            if prev_w and prev_w["chapterIndex"] == c_num and w_start <= prev_w["clipEndSec"] + 0.25:
                prev_w["clipEndSec"] = round(max(prev_w["clipEndSec"], w_end), 3)
                prev_w["focusEndSec"] = round(max(prev_w["focusEndSec"], sc_end), 3)
                prev_w["sceneIds"].append(sc["id"])
                prev_w["primitives"].append(sc["primitive"])
                if st == "modified":
                    prev_w["status"] = "modified"
                prev_w["id"] = f"ch{c_num}_{'_'.join(prev_w['sceneIds'])}"
            else:
                diff_windows.append(
                    {
                        "id": f"ch{c_num}_{sc['id']}",
                        "chapterIndex": c_num,
                        "chapterTitle": ch_p.get("chapterTitle", f"Chapter {c_num}"),
                        "sceneIds": [sc["id"]],
                        "primitives": [sc["primitive"]],
                        "status": st,
                        "clipStartSec": w_start,
                        "clipEndSec": w_end,
                        "focusStartSec": round(sc_start, 3),
                        "focusEndSec": round(sc_end, 3),
                    }
                )

    diff_summary = {
        "round": round_num,
        "changedCount": len(changed_keys),
        "addedCount": added_count,
        "modifiedCount": modified_count,
        "changedSceneKeys": changed_keys,
        "removedSceneKeys": removed_keys,
    }
    return diff_windows, diff_summary


def _extract_scene_data_strings(data_obj: object, limit: int = 5) -> list[str]:
    if not isinstance(data_obj, dict):
        return []
    skip_keys = {
        "tone",
        "mode",
        "stepperStyle",
        "icon",
        "videoFile",
        "imageFile",
        "secondaryImageFile",
        "avatarFile",
        "placeholderLabel",
    }
    snippets: list[str] = []
    for k, v in data_obj.items():
        if k in skip_keys:
            continue
        if isinstance(v, str) and v.strip():
            snippets.append(f"{k}=`{v.strip()[:28]}`")
        elif isinstance(v, list) and v and all(isinstance(x, str) for x in v[:3]):
            joined = " / ".join(str(x).strip()[:16] for x in v[:3] if str(x).strip())
            if joined:
                snippets.append(f"{k}=[{joined}]")
        if len(snippets) >= limit:
            break
    return snippets


def write_script_review_sheet(
    proj: dict,
    chapter_payloads: list[dict],
    diff_summary: dict,
    out_md: Path,
    mode_name: str = "preview",
) -> Path:
    """Write a zero-dependency dual-track Script & Scene Locator Markdown sheet for instant human/Agent review."""
    slug = proj.get("slug", "project")
    title = proj.get("title", slug)
    total_dur = float(chapter_payloads[0].get("globalTotalDurationSec", 0.0)) if chapter_payloads else 0.0
    total_scenes = sum(len(ch.get("scenes", [])) for ch in chapter_payloads)
    mm_tot, ss_tot = int(total_dur // 60), int(round(total_dur % 60))
    round_num = int(diff_summary.get("round", 1))
    changed_keys = diff_summary.get("changedSceneKeys") or []

    def _fmt_mmss(sec: float) -> str:
        s_clamped = max(0.0, float(sec))
        return f"{int(s_clamped // 60):02d}:{int(s_clamped % 60):02d}"

    lines = [
        f"# 分镜与双轨台词核对单 · {title}",
        "",
        f"- **Project Slug**: `{slug}` | **Mode**: `{mode_name}` | **Round**: `R{round_num:02d}`",
        f"- **总计**: `{len(chapter_payloads)}` 章 · `{total_scenes}` 幕 · 总时长 `{mm_tot:02d}:{ss_tot:02d}` (`{total_dur:.1f}s`)",
    ]
    if changed_keys:
        lines.append(
            f"- **本轮变更 ({len(changed_keys)} 幕)**: {', '.join(f'`{k}`' for k in changed_keys)} "
            f"*(可在 Studio 左侧切换 `StudioDiffPreview` 仅连播变更片段)*"
        )
    lines.append("")
    lines.append("> 审片反馈提示：直接引用 **`sceneId` + `句#N`**（例如：`ch1_s2 句#2 停顿加长；ch2_s1 换成 flow_3node`）即可让 Agent 精准修改。")
    lines.append("")

    global_sc_idx = 1
    for ch in chapter_payloads:
        c_num = int(ch.get("chapterIndex", 1))
        ch_title = ch.get("chapterTitle", f"Chapter {c_num}")
        ch_off = float(ch.get("chapterStartOffsetSec", 0.0))
        ch_dur = float(ch.get("chapterDurationSec", 0.0))
        lines.append(f"## Ch{c_num:02d} · {ch_title} (`{ch_dur:.1f}s`)")
        lines.append("")

        for sc in ch.get("scenes", []):
            sc_id = sc.get("id", f"s{global_sc_idx}")
            prim = sc.get("primitive", "-")
            sc_start = ch_off + float(sc.get("start", 0.0))
            sc_end = ch_off + float(sc.get("end", 0.0))
            sc_dur = float(sc.get("duration", max(0.0, sc_end - sc_start)))
            diff_st = sc.get("diffStatus", "unchanged")
            diff_badge = " `[NEW]`" if diff_st == "added" else (" `[DIFF]`" if diff_st == "modified" else "")
            lines.append(
                f"### #{global_sc_idx:02d} · `{sc_id}` · `{prim}` (`{sc_dur:.1f}s` · {_fmt_mmss(sc_start)}–{_fmt_mmss(sc_end)}){diff_badge}"
            )
            data_hints = _extract_scene_data_strings(sc.get("data"))
            if data_hints:
                lines.append(f"- **画面文案**: {', '.join(data_hints)}")
            for cl in sc.get("clauses", []):
                c_num_1 = int(cl.get("clauseIndex", 0)) + 1
                disp = str(cl.get("displayText") or "").strip()
                tts = str(cl.get("ttsText") or "").strip()
                rev = str(cl.get("reviewText") or "").strip()
                lines.append(f"- **句#{c_num_1}**: {disp}")
                if rev:
                    lines.append(f"  - `中译`: {rev}")
                if has_distinct_phonetic_tts(disp, tts):
                    lines.append(f"  - `TTS`: `{tts}`")
            lines.append("")
            global_sc_idx += 1

    out_md.parent.mkdir(parents=True, exist_ok=True)
    out_md.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")
    return out_md


def build_storyboard_still_cmd(
    remotion_bin: Path,
    bundle_entry: Path | str,
    out_jpg: Path,
    props_file: Path,
    chrome_path: str,
    verbose_render: bool = False,
    gl_renderer: str | None = None,
) -> list[str]:
    """Build `remotion still` CLI arguments to render the full-scene 65%-settle `StudioStoryboardSheet`."""
    cmd = [
        str(remotion_bin),
        "still",
        str(bundle_entry),
        "StudioStoryboardSheet",
        str(out_jpg),
        "--frame=0",
        f"--props={props_file}",
        "--image-format=jpeg",
        "--jpeg-quality=86",
    ]
    if chrome_path:
        cmd.append(f"--browser-executable={chrome_path}")
    if gl_renderer:
        cmd.append(f"--gl={gl_renderer}")
    if not verbose_render:
        cmd.extend(["--quiet", "--log=error"])
    return cmd


def render_storyboard_sheet_jpg(
    preview_props_path: Path,
    public_root: Path,
    preview_key: str,
    out_dir: Path,
    cache_dir: Path,
    slug: str,
    verbose_render: bool = False,
    force_render: bool = False,
    explicit_browser: str | None = None,
    explicit_gl: str | None = None,
) -> Path | None:
    """
    Render `<out_dir>/<slug>_storyboard_sheet.jpg` (every scene frozen at its 65% settled frame + DIFF badges)
    using the cached prebuilt Remotion bundle so both humans and multimodal Agents can inspect all scenes in 1 image.
    """
    from .exporter import assemble_job_bundle_dir, ensure_cached_remotion_bundle, ensure_remotion_headless_shell

    out_jpg = out_dir / f"{slug}_storyboard_sheet.jpg"
    runtime_src_hash = compute_runtime_source_hash()
    try:
        bundle_ver = json.loads(preview_props_path.read_text(encoding="utf-8")).get("bundleVersion", "")
    except Exception:
        bundle_ver = ""
    cache_sig = sha256_str(f"{bundle_ver}|{runtime_src_hash}")[:12]
    cached_jpg = cache_dir / f"storyboard_{slug}_{cache_sig}.jpg"

    if cached_jpg.is_file() and not force_render:
        shutil.copy2(cached_jpg, out_jpg)
        print(f"==> [Storyboard Sheet · Cache Hit] All-scene 65% settle grid: {out_jpg}")
        return out_jpg

    tmp_sb_bundle = cache_dir / f"sb_bundle_{os.getpid()}"
    try:
        cached_bundle = ensure_cached_remotion_bundle(runtime_src_hash, verbose_render=verbose_render)
        pub_dir = assemble_job_bundle_dir(cached_bundle, tmp_sb_bundle)
        src_preview_dir = public_root / preview_key
        if src_preview_dir.is_dir():
            dst_preview_dir = pub_dir / preview_key
            dst_preview_dir.mkdir(parents=True, exist_ok=True)
            for asset_f in src_preview_dir.iterdir():
                if asset_f.is_file():
                    _link_or_copy(asset_f, dst_preview_dir / asset_f.name)

        browser_exec, gl_renderer, browser_label = resolve_render_browser_config(explicit_browser, explicit_gl)
        if browser_exec is None and browser_label == "chrome-headless-shell" and not detect_remotion_headless_shell():
            ensure_remotion_headless_shell(verbose_render=verbose_render)
        still_cmd = build_storyboard_still_cmd(
            remotion_bin=REMOTION_BIN,
            bundle_entry=tmp_sb_bundle,
            out_jpg=cached_jpg,
            props_file=preview_props_path,
            chrome_path=browser_exec or "",
            verbose_render=verbose_render,
            gl_renderer=gl_renderer,
        )
        subprocess.run(still_cmd, cwd=str(RUNTIME_DIR), check=True)
        if cached_jpg.is_file():
            shutil.copy2(cached_jpg, out_jpg)
            print(f"==> [Storyboard Sheet] All-scene 65% settle grid: {out_jpg}")
            return out_jpg
    except Exception as exc:
        print(f"[Storyboard Warn] Could not render storyboard contact sheet: {exc}")
    finally:
        shutil.rmtree(tmp_sb_bundle, ignore_errors=True)
    return None
