"""Remotion render CLI builder, shared single-bundle multi-chapter export, and CLI entrypoint."""

import argparse
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
import numpy as np
import soundfile as sf

from .config import CAPTURE_SCRIPT, CHROME_PATH, FFMPEG, REMOTION_BIN, RUNTIME_DIR, compute_runtime_source_hash, sha256_str
from .linter import describe_primitives, lint_project
from .chapter_builders import _ffmpeg_concat_escape, build_chapters_clone_mode, build_chapters_dry_preview_mode, build_chapters_passthrough_mode, compute_voice_waveform_frames, export_srt, generate_qa_contact_sheet
from .studio_daemon import launch_or_refresh_studio, list_active_studios, print_chapter_timeline_summary, stage_preview_bundle, stop_project_studio


def quantize_chapter_flex_weights(durations_sec: list[float], buckets: int = 24) -> list[int]:
    """
    Quantize multi-chapter durations into coarse integer flex weights (default 24 buckets ~ 4% steps)
    so minor spoken timing edits in Chapter 1 do NOT cascade-invalidate MP4 caches for Chapters 2..N.
    """
    if len(durations_sec) <= 1:
        return [1] * len(durations_sec)
    clamped = [max(0.1, float(d)) for d in durations_sec]
    total = max(0.1, sum(clamped))
    return [max(1, int(round((d / total) * buckets))) for d in clamped]


def build_chapter_render_cache_key(
    payload: dict,
    stable_job_rel: str,
    job_rel: str,
    audio_filename: str,
    runtime_src_hash: str,
    render_scale: int = 1,
    hardware_encoding: bool = False,
    crf: int = 17,
) -> str:
    """
    Compute a chapter-isolated MP4 render cache key:
    - Strips cross-chapter `chapterStartOffsetSec`, `globalTotalDurationSec`, and raw `chapterDurationsSec`
      so editing Chapter K never invalidates unaffected Chapters != K unless coarse flex proportions shift.
    """
    canonical_payload = dict(payload)
    canonical_payload["chapterStartOffsetSec"] = 0.0
    canonical_payload["globalTotalDurationSec"] = canonical_payload.get("chapterDurationSec", 0.0)
    canonical_payload.pop("chapterDurationsSec", None)
    props_json = json.dumps({"payload": canonical_payload}, ensure_ascii=False, sort_keys=True)
    stable_props = props_json.replace(f"{job_rel}/", f"{stable_job_rel}/")
    scale_sig = "" if render_scale == 1 else f"|scale={render_scale}"
    enc_sig = "|hw" if hardware_encoding else ("" if int(crf) == 17 else f"|crf={int(crf)}")
    return sha256_str(stable_props + "|" + audio_filename + "|" + runtime_src_hash + scale_sig + enc_sig)


def stage_scene_media_files(
    staged_scenes: list[dict],
    proj_dir: Path,
    dst_dir: Path,
    rel_prefix: str,
) -> float:
    """
    Safely stage scene media assets (`videoFile`, `avatarFile`, `imageFile`) into `dst_dir`:
    - Enforces workspace path-containment against `proj_dir`
    - Gracefully clears missing asset paths to `""` with a warning instead of hanging Remotion `staticFile()`
    """
    resolved_proj = proj_dir.resolve()
    latest_mtime = 0.0
    for sc in staged_scenes:
        d = sc.get("data")
        if not isinstance(d, dict):
            continue
        for field in ("videoFile", "avatarFile", "imageFile"):
            raw_ref = d.get(field)
            if not raw_ref or not isinstance(raw_ref, str):
                continue
            if re.match(r"^(?:https?:|data:|blob:)", raw_ref, flags=re.IGNORECASE):
                continue
            src_f = (resolved_proj / raw_ref).resolve()
            if not src_f.is_relative_to(resolved_proj):
                raise ValueError(
                    f"Security error: Scene '{sc.get('id')}' {field}={raw_ref!r} escapes project directory {resolved_proj}."
                )
            if src_f.is_file():
                st = src_f.stat()
                latest_mtime = max(latest_mtime, st.st_mtime)
                dst_name = f"{src_f.stem}_{sha256_str(f'{src_f}|{st.st_size}')[:6]}{src_f.suffix}"
                dst_p = dst_dir / dst_name
                if not dst_p.is_file():
                    shutil.copy2(src_f, dst_p)
                d[field] = f"{rel_prefix}/{dst_name}"
            else:
                print(f"[Asset Warn] Scene '{sc.get('id')}' missing {field} ({src_f}); falling back to clean placeholder.")
                d[field] = ""
                if field == "videoFile" and not d.get("placeholderLabel"):
                    d["placeholderLabel"] = f"Missing Asset · {Path(raw_ref).name}"
    return latest_mtime


def build_remotion_render_cmd(
    remotion_bin: Path,
    comp_id: str,
    chap_mp4: Path,
    export_pub_root: Path,
    props_file: Path,
    chrome_path: str,
    render_scale: int = 1,
    crf: int = 17,
    hardware_encoding: bool = False,
    concurrency: str | None = None,
    verbose_render: bool = False,
    entry_point: str = "src/index.ts",
    use_prebuilt_bundle: bool = False,
) -> list[str]:
    """
    Build Remotion chapter render CLI arguments.
    Defaults to software `libx264 --crf=17` (with B-frames + static macroblock skip) across both 1080p and 4K,
    keeping 6-7 min 4K60 editorial videos around ~80-110 MB instead of 600-720 MB VideoToolbox CBR bloat.
    """
    cmd = [
        str(remotion_bin),
        "render",
        entry_point,
        comp_id,
        str(chap_mp4),
    ]
    if not use_prebuilt_bundle:
        cmd.append(f"--public-dir={export_pub_root}")
    cmd.append(f"--props={props_file}")
    if chrome_path:
        cmd.append(f"--browser-executable={chrome_path}")
    cmd.extend([
        "--codec=h264",
        "--pixel-format=yuv420p",
    ])
    if not verbose_render:
        cmd.extend(["--quiet", "--log=error"])
    if render_scale == 2:
        cmd.append("--scale=2")
    if hardware_encoding:
        cmd.extend([
            "--hardware-acceleration=if-possible",
            "--video-bitrate=16M" if render_scale == 2 else "--video-bitrate=8M",
        ])
    else:
        cmd.append(f"--crf={int(crf)}")
    if concurrency:
        cmd.append(f"--concurrency={concurrency}")
    return cmd


def main():
    parser = argparse.ArgumentParser(description="AGY video-studio Master Builder (16:9 Widescreen + Isolated Multi-Project Studio Preview)")
    parser.add_argument("--project", required=False, help="Path to video_project.json")
    parser.add_argument("--out-dir", required=False, help="Output directory for MP4, SRT, and preview props")
    parser.add_argument("--aspects", default="16x9", help="Deprecated/compatibility flag; always renders 16x9 (1920x1080)")
    parser.add_argument("--voice", type=str, default=None, help="Override voice ID or alias from voices/registry.json (e.g. default, narrator, female_01, 女声)")
    parser.add_argument("--speed", type=float, default=None, help="Override TTS speed_factor")
    parser.add_argument("--fps", type=int, default=None, help="Override video frame rate (e.g. 30 or 60)")
    parser.add_argument("--resolution", choices=["1080p", "4k"], default=None, help="Output resolution preset: 1080p (1920x1080, scale=1) or 4k (3840x2160, scale=2)")
    parser.add_argument("--crf", type=int, default=17, help="libx264 Constant Rate Factor quality (default: 17; keeps 4K60 sharp & compact at ~80-110MB)")
    parser.add_argument("--hardware-encoding", action="store_true", help="Opt-in to VideoToolbox hardware encoding instead of default compact libx264 CRF")
    parser.add_argument("--concurrency", type=str, default=None, help="Remotion render concurrency (e.g. '12' or '75%%')")
    parser.add_argument("--voice-file", type=str, default=None, help="Optional raw human .wav/.m4a for passthrough mode")
    parser.add_argument("--lint-only", action="store_true")
    parser.add_argument("--strict-sync", action="store_true", help="Raise error on any CJK mismatch between display_text and tts_text")
    parser.add_argument("--dry-preview", action="store_true", help="Gate 1 (<2s): Silent layout & pacing preview in Remotion Studio (skips TTS, captures & MP4 render)")
    parser.add_argument("--preview", action="store_true", help="Gate 2 (~1m): Synthesize voice + align + capture web streams, then preview full video in isolated Remotion Studio without MP4 encoding")
    parser.add_argument("--export", action="store_true", help="Gate 3: Render & losslessly stitch final 16:9 MP4 master (default when --dry-preview/--preview are omitted)")
    parser.add_argument("--preview-port", type=int, default=None, help="Optional preferred port for Remotion Studio; auto-assigns an isolated port starting from 3310 if omitted or occupied by another project")
    parser.add_argument("--foreground-studio", action="store_true", help="Run Remotion Studio in foreground blocking mode instead of detached background daemon")
    parser.add_argument("--list-studios", action="store_true", help="List all active Remotion Studio preview servers across ports 3310..3359 and exit")
    parser.add_argument("--describe-primitives", type=str, default=None, help="Print exact JSON schema & sub-mode notes for comma-separated primitives (e.g. 'chapter_card,flow_3node') and exit")
    parser.add_argument("--stop-studio", action="store_true", help="Stop the background Remotion Studio server belonging to --project and exit")
    parser.add_argument("--no-studio", action="store_true", help="In --dry-preview/--preview mode, stage preview bundle & exit immediately without starting Remotion Studio process")
    parser.add_argument("--no-open", action="store_true", help="Start Remotion Studio server without auto-opening a browser window")
    parser.add_argument("--verbose-render", action="store_true", help="Show verbose per-frame Remotion render logs instead of clean --log=error output")
    parser.add_argument("--no-qa-sheet", action="store_true", help="Skip generating the post-export 2x3 QA contact sheet image")
    parser.add_argument("--force-render", action="store_true")
    args = parser.parse_args()

    if args.describe_primitives:
        print(describe_primitives(args.describe_primitives))
        return

    if args.list_studios:
        studios = list_active_studios()
        if not studios:
            print("No active Remotion Studio preview servers found on ports 3310..3359.")
        else:
            print(f"Active Remotion Studio Preview Servers ({len(studios)}):")
            for s in studios:
                print(
                    f"  http://localhost:{s['port']} | slug={s.get('slug') or '?'} | "
                    f"title={s.get('projectTitle') or '-'} | dir={s.get('projectDir') or '(legacy)'}"
                )
        return

    if not args.project or (not args.out_dir and not args.lint_only):
        parser.error("the following arguments are required: --project (and --out-dir unless --lint-only)")

    if args.dry_preview and args.preview:
        raise ValueError("Choose either --dry-preview (silent fast layout check) or --preview (full voice+capture preview), not both.")

    proj_path = Path(args.project).resolve()
    proj_dir = proj_path.parent
    proj = json.loads(proj_path.read_text(encoding="utf-8"))
    slug = proj.get("slug", proj_path.stem)

    if args.stop_studio:
        out_dir_stop = Path(args.out_dir).resolve()
        was_stopped = stop_project_studio(proj_dir, out_dir_stop, slug)
        print(f"==> [{'Stopped' if was_stopped else 'No Running Studio Found'}] Project '{slug}' ({proj_dir})")
        return

    warnings = lint_project(proj, strict_sync=args.strict_sync, voice_override=args.voice)
    for w in warnings:
        print("LINT WARN:", w)
    if args.lint_only:
        print("Lint passed!")
        return

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    cache_dir = out_dir / ".vstudio_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    project_title = proj.get("title", slug)
    speed = args.speed or float(proj.get("speed_factor", 1.06))
    fps = int(args.fps or proj.get("fps", 30))
    resolution = (args.resolution or proj.get("resolution") or "1080p").lower()
    render_scale = 2 if resolution == "4k" else 1

    # Gate 1: Instant Silent Layout & Pacing Preview (--dry-preview)
    if args.dry_preview:
        chapters = build_chapters_dry_preview_mode(proj, speed_default=speed, fps=fps)
        print_chapter_timeline_summary(chapters, "DRY-PREVIEW (Silent Layout Check)")
        preview_props_path, studio_props_path, preview_key, public_root = stage_preview_bundle(
            proj=proj,
            proj_dir=proj_dir,
            out_dir=out_dir,
            chapters=chapters,
            slug=slug,
            fps=fps,
            mode_name="dry-preview",
        )
        launch_or_refresh_studio(
            preview_props_path=preview_props_path,
            studio_props_path=studio_props_path,
            proj_dir=proj_dir,
            out_dir=out_dir,
            slug=slug,
            preview_key=preview_key,
            public_root=public_root,
            project_title=project_title,
            requested_port=args.preview_port,
            no_studio=args.no_studio,
            no_open=args.no_open,
            foreground=args.foreground_studio,
        )
        return

    # 1. Synthesize & align chapters FIRST so dynamic web captures can match exact spoken scene durations!
    voice_file = args.voice_file or proj.get("raw_voice_path")
    if voice_file or proj.get("voice_mode") == "passthrough":
        if not voice_file:
            raise ValueError("Passthrough mode requires --voice-file or 'raw_voice_path' in project JSON.")
        chapters = build_chapters_passthrough_mode(proj, (proj_dir / voice_file).resolve(), cache_dir, fps=fps)
    else:
        chapters = build_chapters_clone_mode(proj, cache_dir, speed_default=speed, fps=fps, voice_override=args.voice)

    scene_dur_map = {
        sc_o["id"]: sc_o["duration"]
        for ch_o in chapters
        for sc_o in ch_o.get("scenes", [])
    }

    # 2. Execute automated Chrome 60fps captures (auto-extending durationSec to match scene voiceover if sceneId linked!)
    for cap_spec in proj.get("captures", []):
        target_mp4 = (proj_dir / cap_spec["output"]).resolve()
        resolved_spec = dict(cap_spec)
        resolved_spec["output"] = str(target_mp4)
        linked_sc = cap_spec.get("sceneId")
        if linked_sc and linked_sc in scene_dur_map:
            synced_dur = np.ceil((scene_dur_map[linked_sc] + 0.35) * 2.0) / 2.0
            resolved_spec["durationSec"] = float(max(float(cap_spec.get("durationSec", 4.5)), synced_dur))
        spec_json = json.dumps(resolved_spec, ensure_ascii=False, sort_keys=True, indent=2)
        spec_hash = sha256_str(spec_json)
        spec_marker = cache_dir / f"cap_{spec_hash}.json"
        if args.force_render or not target_mp4.exists() or not spec_marker.exists():
            spec_pending = cache_dir / f"cap_{spec_hash}.{os.getpid()}.pending.json"
            try:
                spec_pending.write_text(spec_json, encoding="utf-8")
                subprocess.run(["node", str(CAPTURE_SCRIPT), "--spec", str(spec_pending)], check=True)
                spec_pending.replace(spec_marker)
            finally:
                spec_pending.unlink(missing_ok=True)

    export_srt(chapters, out_dir / f"{slug}.srt")

    # Gate 2: Full Audio + Captures Real-Time Browser Preview (--preview, zero MP4 encoding wait!)
    if args.preview and not args.export:
        print_chapter_timeline_summary(chapters, "FULL PREVIEW (Real Voice + 60fps Captures)")
        preview_props_path, studio_props_path, preview_key, public_root = stage_preview_bundle(
            proj=proj,
            proj_dir=proj_dir,
            out_dir=out_dir,
            chapters=chapters,
            slug=slug,
            fps=fps,
            mode_name="preview",
        )
        launch_or_refresh_studio(
            preview_props_path=preview_props_path,
            studio_props_path=studio_props_path,
            proj_dir=proj_dir,
            out_dir=out_dir,
            slug=slug,
            preview_key=preview_key,
            public_root=public_root,
            project_title=project_title,
            requested_port=args.preview_port,
            no_studio=args.no_studio,
            no_open=args.no_open,
            foreground=args.foreground_studio,
        )
        return

    # 3. Stage media into per-process isolated `--public-dir` (zero shared runtime/public bloat!) & render in 16:9
    stable_job_rel = f"job_{slug}"
    job_rel = f"job_{slug}_{os.getpid()}"
    export_pub_root = cache_dir / f"export_public_{os.getpid()}"
    export_bundle_dir = cache_dir / f"export_bundle_{os.getpid()}"
    job_pub_dir = export_pub_root / job_rel
    runtime_src_hash = compute_runtime_source_hash()
    remotion_quiet_flags = ["--log=info"] if args.verbose_render else ["--quiet", "--log=error"]

    total_ch = len(chapters)
    comp_id = "Studio16x9"
    chap_mp4s = []

    try:
        job_pub_dir.mkdir(parents=True, exist_ok=True)
        chapter_jobs: list[dict] = []
        all_ch_durs = [c_item["chapterDurationSec"] for c_item in chapters]
        flex_weights = quantize_chapter_flex_weights(all_ch_durs)

        for ch in chapters:
            c_num = ch["chapterIndex"]
            audio_name = f"chap_{c_num:02d}.wav"
            shutil.copy2(ch["audioAbsPath"], job_pub_dir / audio_name)

            # Stage any scene videoFile / avatarFile / imageFile paths relative to project dir
            staged_scenes = json.loads(json.dumps(ch["scenes"]))
            latest_asset_mtime = stage_scene_media_files(staged_scenes, proj_dir, job_pub_dir, job_rel)

            waveform_frames = compute_voice_waveform_frames(ch["audioAbsPath"], fps=fps, n_bars=16)

            payload = {
                "fps": fps,
                "chapterIndex": c_num,
                "totalChapters": total_ch,
                "chapterTitle": ch["chapterTitle"],
                "chapterStartOffsetSec": ch["chapterStartOffsetSec"],
                "chapterDurationSec": ch["chapterDurationSec"],
                "globalTotalDurationSec": ch["globalTotalDurationSec"],
                "chapterDurationsSec": all_ch_durs,
                "chapterFlexWeights": flex_weights,
                "audioFile": f"{job_rel}/{audio_name}",
                "showWaveform": bool(proj.get("show_waveform", True)),
                "subtitleFontSize": int(proj.get("subtitle_font_size", 56)),
                "waveform": waveform_frames,
                "scenes": staged_scenes,
                "captions": ch["captions"],
            }
            props_json = json.dumps({"payload": payload}, ensure_ascii=False, sort_keys=True)
            render_key = build_chapter_render_cache_key(
                payload=payload,
                stable_job_rel=stable_job_rel,
                job_rel=job_rel,
                audio_filename=Path(ch["audioAbsPath"]).name,
                runtime_src_hash=runtime_src_hash,
                render_scale=render_scale,
                hardware_encoding=args.hardware_encoding,
                crf=args.crf,
            )
            spec_tag = "16x9" if (render_scale == 1 and fps == 30) else f"{resolution}_{fps}fps"
            chap_mp4 = cache_dir / f"render_{slug}_{spec_tag}_ch{c_num:02d}_{render_key}.mp4"
            props_file = cache_dir / f"props_{slug}_{spec_tag}_ch{c_num:02d}.json"
            props_file.write_text(props_json, encoding="utf-8")
            asset_updated = chap_mp4.exists() and (latest_asset_mtime > chap_mp4.stat().st_mtime)
            needs_render = bool(args.force_render or not chap_mp4.exists() or asset_updated)
            chapter_jobs.append(
                {
                    "c_num": c_num,
                    "ch": ch,
                    "spec_tag": spec_tag,
                    "chap_mp4": chap_mp4,
                    "props_file": props_file,
                    "needs_render": needs_render,
                }
            )

        num_to_render = sum(1 for item in chapter_jobs if item["needs_render"])
        render_entry = "src/index.ts"
        use_prebuilt_bundle = False
        if num_to_render >= 2:
            print(f"[Bundle] Compiling shared Remotion bundle once for {num_to_render} chapters...")
            subprocess.run([
                str(REMOTION_BIN), "bundle", "src/index.ts",
                f"--public-dir={export_pub_root}",
                f"--out-dir={export_bundle_dir}",
                *remotion_quiet_flags,
            ], cwd=str(RUNTIME_DIR), check=True)
            render_entry = str(export_bundle_dir)
            use_prebuilt_bundle = True

        for job in chapter_jobs:
            c_num = job["c_num"]
            ch = job["ch"]
            spec_tag = job["spec_tag"]
            chap_mp4 = job["chap_mp4"]
            props_file = job["props_file"]

            if job["needs_render"]:
                res_desc = "3840x2160 4K" if render_scale == 2 else "1920x1080"
                print(f"[Render {res_desc} @ {fps}fps] Chapter {c_num}/{total_ch} ({ch['chapterDurationSec']}s)...")
                render_cmd = build_remotion_render_cmd(
                    remotion_bin=REMOTION_BIN,
                    comp_id=comp_id,
                    chap_mp4=chap_mp4,
                    export_pub_root=export_pub_root,
                    props_file=props_file,
                    chrome_path=CHROME_PATH,
                    render_scale=render_scale,
                    crf=args.crf,
                    hardware_encoding=args.hardware_encoding,
                    concurrency=args.concurrency,
                    verbose_render=args.verbose_render,
                    entry_point=render_entry,
                    use_prebuilt_bundle=use_prebuilt_bundle,
                )
                subprocess.run(render_cmd, cwd=str(RUNTIME_DIR), check=True)
            else:
                print(f"[Cache Hit {spec_tag}] Chapter {c_num}/{total_ch} unchanged -> skipping render!")

            chap_mp4s.append(chap_mp4)

        if render_scale == 2:
            out_suffix = "4k60" if fps == 60 else f"4k_{fps}fps"
        elif fps != 30:
            out_suffix = f"16x9_{fps}fps"
        else:
            out_suffix = "16x9"
        final_mp4 = out_dir / f"{slug}_{out_suffix}.mp4"
        master_pcm = np.concatenate([sf.read(ch["audioAbsPath"], dtype="float32")[0] for ch in chapters])
        master_wav_all = cache_dir / f"master_{slug}_full.wav"
        sf.write(str(master_wav_all), master_pcm, 48000, subtype="PCM_16")
        if len(chap_mp4s) == 1:
            subprocess.run([
                FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(chap_mp4s[0]),
                "-i", str(master_wav_all),
                "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-movflags", "+faststart", str(final_mp4)
            ], check=True)
        else:
            # Concatenate lossless PCM chapter WAVs directly & mux onto concatenated H.264 video
            # to eliminate any per-chapter AAC encoder priming sample drift across 10-minute videos!
            concat_txt = cache_dir / f"concat_{slug}_{out_suffix}.txt"
            concat_txt.write_text("\n".join(f"file '{_ffmpeg_concat_escape(p)}'" for p in chap_mp4s) + "\n", encoding="utf-8")
            subprocess.run([
                FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
                "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-i", str(master_wav_all),
                "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-movflags", "+faststart", str(final_mp4)
            ], check=True)

        total_dur_sec = float(chapters[0]["globalTotalDurationSec"])
        print(f"==> Finished {out_suffix} Master Video ({total_dur_sec}s): {final_mp4}")
        if not args.no_qa_sheet:
            qa_sheet_path = out_dir / f"{slug}_qa_sheet.jpg"
            if generate_qa_contact_sheet(final_mp4, qa_sheet_path, total_dur_sec):
                print(f"==> QA Contact Sheet (6-frame 2x3 grid): {qa_sheet_path}")
    finally:
        # Clean temporary per-process export public root & bundle dir
        shutil.rmtree(export_pub_root, ignore_errors=True)
        shutil.rmtree(export_bundle_dir, ignore_errors=True)
