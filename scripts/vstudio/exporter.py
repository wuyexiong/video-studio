"""Remotion render CLI builder, persistent bundle cache, parallel capture scheduler, and CLI entrypoint."""

import argparse
from contextlib import contextmanager
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
import numpy as np
import soundfile as sf

try:
    import fcntl
except ImportError:  # pragma: no cover - Windows fallback
    fcntl = None

from .config import (
    BATCH_RENDER_SCRIPT, CHROME_PATH, FFMPEG, NODE_BIN, REMOTION_BIN, RUNTIME_DIR,
    compute_runtime_source_hash, detect_remotion_headless_shell, resolve_render_browser_config, sha256_str,
)
from .avatar import resolve_avatar_config, resolve_default_show_subtitles, stage_avatar_pack
from .bgm_library import apply_cli_bgm_overrides, format_active_bgm_summary
from .capture_runner import CaptureScheduler, resolve_capture_spec, run_capture_if_needed
from .mlx_audio_daemon import get_mlx_audio_daemon_status, stop_mlx_audio_daemon, unload_mlx_audio_daemon_models
from .voice_registry import get_tts_server_status, unload_tts_server_models
from .encode_profile import (
    DEFAULT_CODEC, DEFAULT_COLOR_SPACE, DEFAULT_JPEG_QUALITY, DEFAULT_X264_PRESET,
    VALID_CODECS, VALID_X264_PRESETS, resolve_encode_profile, resolve_master_output_suffix,
)
from .render_planner import execute_batch_render_tasks, execute_render_tasks, format_render_task_label, plan_render_tasks
from .scene_render_cache import (
    _hardlink_or_copy, assemble_job_bundle_dir, build_chapter_render_cache_key,
    prepare_chapter_scene_plan, quantize_chapter_flex_weights,
)
from .linter import audit_evidence_ratio, describe_primitives, format_evidence_telemetry, lint_project
from .handoff import emit_handoff_if_requested
from .chapter_builders import (
    _ffmpeg_concat_escape, build_chapters_clone_mode, build_chapters_dry_preview_mode,
    build_chapters_passthrough_mode, compute_voice_waveform_frames, export_review_srt,
    export_srt, generate_qa_contact_sheet,
)
from .studio_daemon import (
    launch_or_refresh_studio,
    list_active_studios,
    print_chapter_timeline_summary,
    stage_preview_bundle,
    stop_project_studio,
)
from .preview_review import render_storyboard_sheet_jpg


@contextmanager
def _bundle_cache_lock(lock_path: Path):
    """Cross-process file lock protecting shared Remotion runtime bundle compilation."""
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with open(lock_path, "a+", encoding="utf-8") as lock_f:
        if fcntl is not None:
            fcntl.flock(lock_f.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            if fcntl is not None:
                fcntl.flock(lock_f.fileno(), fcntl.LOCK_UN)


def resolve_default_render_concurrency(explicit: str | None = None, cpu_count: int | None = None) -> str:
    """
    Choose the empirically optimal per-Chrome Remotion concurrency.
    On Apple Silicon / macOS, a single headless Chrome hits GPU/IPC contention above 6 tabs
    (benchmarked: c=6 beats c=8/10/14); higher core counts scale cleanly via parallel chapter workers.
    """
    if explicit is not None and str(explicit).strip():
        return str(explicit).strip()
    n_cpu = max(1, int(cpu_count if cpu_count is not None else (os.cpu_count() or 4)))
    if n_cpu >= 12:
        return "6"
    if n_cpu >= 8:
        return "4"
    return str(max(1, n_cpu // 2))


def resolve_chapter_render_plan(
    num_to_render: int,
    render_scale: int = 1,
    explicit_concurrency: str | None = None,
    explicit_parallel_chapters: int | None = None,
    cpu_count: int | None = None,
) -> tuple[int, str]:
    """
    Plan `(parallel_chapter_workers, per_worker_concurrency)` to saturate multi-core CPUs without
    exceeding single-Chrome IPC limits (~6 tabs/browser):
    - 18-core M5 Max, 1080p, 3+ chapters -> (3 workers, c=6)
    - 18-core M5 Max, 1080p, 2 chapters  -> (2 workers, c=6)
    - 18-core M5 Max, 4K,    2+ chapters -> (2 workers, c=6)
    - 8-11 cores                         -> (1 worker,  c=4)
    """
    n_cpu = max(1, int(cpu_count if cpu_count is not None else (os.cpu_count() or 4)))
    n_jobs = max(0, int(num_to_render))
    if explicit_parallel_chapters is not None:
        workers = max(1, min(max(1, n_jobs), int(explicit_parallel_chapters)))
    elif n_jobs <= 1 or n_cpu < 12:
        workers = 1
    else:
        max_auto = 2 if int(render_scale) >= 2 else 3
        workers = max(1, min(n_jobs, max_auto, n_cpu // 6))

    if explicit_concurrency is not None and str(explicit_concurrency).strip():
        per_worker_c = str(explicit_concurrency).strip()
    else:
        per_worker_c = str(min(6, max(2, n_cpu // workers))) if workers > 1 else resolve_default_render_concurrency(None, cpu_count=n_cpu)
    return workers, per_worker_c


def ensure_cached_remotion_bundle(
    runtime_src_hash: str,
    verbose_render: bool = False,
    bundle_cache_root: Path | None = None,
    max_cached_bundles: int = 3,
) -> Path:
    """
    Persistently cache Webpack-compiled Remotion bundle keyed by `runtime_src_hash` (with an empty public dir).
    Eliminates 6-12s Webpack cold-compiles on every export across both single- and multi-chapter projects.
    """
    cache_root = (bundle_cache_root or (RUNTIME_DIR / ".vstudio_bundle_cache")).resolve()
    target_dir = cache_root / f"bundle_{runtime_src_hash}"
    ready_marker = target_dir / ".bundle_ready"
    if ready_marker.is_file() and (target_dir / "index.html").is_file() and (target_dir / "bundle.js").is_file():
        return target_dir

    remotion_quiet_flags = ["--log=info"] if verbose_render else ["--quiet", "--log=error"]
    with _bundle_cache_lock(cache_root / ".bundle.lock"):
        if ready_marker.is_file() and (target_dir / "index.html").is_file() and (target_dir / "bundle.js").is_file():
            return target_dir

        tmp_bundle = cache_root / f".tmp_bundle_{runtime_src_hash}_{os.getpid()}"
        empty_pub = cache_root / f".tmp_empty_pub_{os.getpid()}"
        shutil.rmtree(tmp_bundle, ignore_errors=True)
        shutil.rmtree(empty_pub, ignore_errors=True)
        empty_pub.mkdir(parents=True, exist_ok=True)
        try:
            print(f"[Bundle] Compiling reusable Remotion runtime bundle ({runtime_src_hash})...")
            res = subprocess.run(
                [str(REMOTION_BIN), "bundle", "src/index.ts", f"--public-dir={empty_pub}", f"--out-dir={tmp_bundle}", *remotion_quiet_flags],
                cwd=str(RUNTIME_DIR), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=False,
            )
            if res.returncode != 0:
                raise subprocess.CalledProcessError(res.returncode, res.args, output=res.stdout, stderr=res.stderr)
            if verbose_render and res.stdout:
                print(res.stdout, end="")
            shutil.rmtree(tmp_bundle / "public", ignore_errors=True)
            (tmp_bundle / ".bundle_ready").write_text(runtime_src_hash, encoding="utf-8")
            if target_dir.exists():
                shutil.rmtree(target_dir, ignore_errors=True)
            tmp_bundle.replace(target_dir)
        finally:
            shutil.rmtree(tmp_bundle, ignore_errors=True)
            shutil.rmtree(empty_pub, ignore_errors=True)

        # Prune older runtime hash bundles so cache directory stays bounded
        cached_dirs = [
            p for p in cache_root.iterdir()
            if p.is_dir() and p.name.startswith("bundle_") and p != target_dir
        ]
        cached_dirs.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        for stale in cached_dirs[max(0, int(max_cached_bundles) - 1):]:
            shutil.rmtree(stale, ignore_errors=True)

    return target_dir


def ensure_remotion_headless_shell(runtime_dir: Path = RUNTIME_DIR, verbose_render: bool = False) -> str:
    """Ensure Remotion's isolated `chrome-headless-shell` is ready once under a cross-process lock."""
    found = detect_remotion_headless_shell(runtime_dir=runtime_dir)
    if found:
        return found
    lock_path = Path(runtime_dir) / ".vstudio_bundle_cache" / ".remotion_browser.lock"
    with _bundle_cache_lock(lock_path):
        found = detect_remotion_headless_shell(runtime_dir=runtime_dir)
        if found:
            return found
        print("[Browser] Preparing isolated Remotion chrome-headless-shell via `remotion browser ensure`...", flush=True)
        res = subprocess.run(
            [str(REMOTION_BIN), "browser", "ensure"],
            cwd=str(runtime_dir),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            check=False,
        )
        if res.returncode != 0:
            raise subprocess.CalledProcessError(res.returncode, res.args, output=res.stdout, stderr=res.stderr)
        if verbose_render and res.stdout:
            print(res.stdout, end="")
        return detect_remotion_headless_shell(runtime_dir=runtime_dir)


def stage_scene_media_files(
    staged_scenes: list[dict],
    proj_dir: Path,
    dst_dir: Path,
    rel_prefix: str,
    per_scene_mtimes: dict[str, float] | None = None,
) -> float:
    """
    Safely stage scene media assets (`videoFile`, `avatarFile`, `imageFile`, `secondaryImageFile`) into `dst_dir`:
    - Enforces workspace path-containment against `proj_dir`
    - Uses zero-copy hardlinks when on the same filesystem (falling back to copy2)
    - Gracefully clears missing asset paths to `""` with a warning instead of hanging Remotion `staticFile()`
    """
    resolved_proj = proj_dir.resolve()
    latest_mtime = 0.0
    for sc in staged_scenes:
        d = sc.get("data")
        if not isinstance(d, dict):
            continue
        sc_mtime = 0.0
        for field in ("videoFile", "avatarFile", "imageFile", "secondaryImageFile"):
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
                sc_mtime = max(sc_mtime, st.st_mtime)
                dst_name = f"{src_f.stem}_{sha256_str(f'{src_f}|{st.st_size}')[:6]}{src_f.suffix}"
                dst_p = dst_dir / dst_name
                if not dst_p.is_file():
                    _hardlink_or_copy(src_f, dst_p)
                d[field] = f"{rel_prefix}/{dst_name}"
            else:
                print(f"[Asset Warn] Scene '{sc.get('id')}' missing {field} ({src_f}); falling back to clean placeholder.")
                d[field] = ""
                if field == "videoFile" and not d.get("placeholderLabel"):
                    d["placeholderLabel"] = f"Missing Asset · {Path(raw_ref).name}"
        if per_scene_mtimes is not None and sc.get("id") is not None:
            sid = str(sc.get("id"))
            per_scene_mtimes[sid] = max(per_scene_mtimes.get(sid, 0.0), sc_mtime)
    return latest_mtime


def build_remotion_render_cmd(
    remotion_bin: Path,
    comp_id: str,
    chap_mp4: Path,
    export_pub_root: Path,
    props_file: Path,
    chrome_path: str,
    render_scale: int = 1,
    crf: int | None = None,
    hardware_encoding: bool = False,
    concurrency: str | None = None,
    verbose_render: bool = False,
    entry_point: str = "src/index.ts",
    use_prebuilt_bundle: bool = False,
    x264_preset: str | None = None,
    muted: bool = False,
    frame_range: tuple[int, int] | None = None,
    gl_renderer: str | None = None,
    codec: str = DEFAULT_CODEC,
    jpeg_quality: int = DEFAULT_JPEG_QUALITY,
) -> list[str]:
    """Build Remotion fallback CLI arguments matching the Tier A (JPEG 95 + H.264/H.265) profile."""
    prof = resolve_encode_profile(codec=codec, crf=crf, x264_preset=x264_preset, jpeg_quality=jpeg_quality, hardware_encoding=hardware_encoding)
    cmd = [str(remotion_bin), "render", entry_point, comp_id, str(chap_mp4)]
    if not use_prebuilt_bundle:
        cmd.append(f"--public-dir={export_pub_root}")
    cmd.append(f"--props={props_file}")
    if chrome_path:
        cmd.append(f"--browser-executable={chrome_path}")
    if gl_renderer:
        cmd.append(f"--gl={gl_renderer}")
    cmd.extend([
        f"--codec={prof['codec']}",
        "--image-format=jpeg",
        f"--jpeg-quality={prof['jpeg_quality']}",
        "--pixel-format=yuv420p",
    ])
    if frame_range is not None:
        cmd.append(f"--frames={int(frame_range[0])}-{int(frame_range[1])}")
    if muted:
        cmd.append("--muted")
    if not verbose_render:
        cmd.extend(["--quiet", "--log=error"])
    if render_scale == 2:
        cmd.append("--scale=2")
    if hardware_encoding:
        cmd.extend(["--hardware-acceleration=if-possible", "--video-bitrate=16M" if render_scale == 2 else "--video-bitrate=8M"])
    else:
        cmd.append(f"--crf={prof['crf']}")
        if prof["codec"] == "h264" and prof["preset"]:
            cmd.append(f"--x264-preset={prof['preset']}")
    if concurrency:
        cmd.append(f"--concurrency={concurrency}")
    return cmd


def build_exporter_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="AGY video-studio Master Builder (16:9 Widescreen + Isolated Multi-Project Studio Preview)")
    parser.add_argument("--project", required=False, help="Path to video_project.json")
    parser.add_argument("--out-dir", required=False, help="Output directory for MP4, SRT, and preview props")
    parser.add_argument("--aspects", default="16x9", help="Deprecated/compatibility flag; always renders 16x9 (1920x1080)")
    parser.add_argument("--voice", type=str, default=None, help="Override voice ID or alias from voices/registry.json (e.g. default, narrator, female_01, 女声)")
    parser.add_argument("--avatar", type=str, default=None, help="Override PNGTuber avatar pack ('default', pack directory path, or 'none' to disable)")
    parser.add_argument("--no-avatar", action="store_true", help="Disable PNGTuber avatar overlay (including Chinese default IP avatar or project-configured avatar)")
    parser.add_argument("--no-subtitles", action="store_true", help="Hide burned-in bottom subtitles in rendered MP4/storyboard (SRT & zh.srt still export)")
    parser.add_argument("--subtitles", action="store_true", help="Force-enable burned-in bottom subtitles even if show_subtitles=false in video_project.json")
    parser.add_argument("--no-waveform", action="store_true", help="Hide bottom-right real-time voice waveform HUD in rendered MP4/preview")
    parser.add_argument("--waveform", action="store_true", help="Force-enable bottom-right real-time voice waveform HUD even if show_waveform=false in video_project.json")
    parser.add_argument("--bgm", type=str, default=None, help="Temporarily specify or override BGM track filename/path (resolved via resolve_bgm_file without editing JSON)")
    parser.add_argument("--no-bgm", action="store_true", help="Disable background music (BGM) during preview/export while keeping voiceover and SFX intact (zero TTS rebuild)")
    parser.add_argument("--bgm-gain-db", type=float, default=None, help="Temporarily override BGM base gain in dB (default: -28.0, clamped to -48..-12)")
    parser.add_argument("--bgm-duck-db", type=float, default=None, help="Temporarily override BGM voice-ducking attenuation in dB (default: -7.0, clamped to -24..0)")
    parser.add_argument("--speed", type=float, default=None, help="Override TTS speed_factor")
    parser.add_argument("--fps", type=int, default=None, help="Override video frame rate (e.g. 30 or 60)")
    parser.add_argument("--resolution", choices=["1080p", "4k"], default=None, help="Output resolution preset: 1080p (1920x1080, scale=1) or 4k (3840x2160, scale=2)")
    parser.add_argument("--codec", choices=list(VALID_CODECS), default=DEFAULT_CODEC, help="Video codec: h265 (default, HEVC hvc1 + SIMD/NEON, ~30%% smaller files) or h264 (AVC Tier A fallback)")
    parser.add_argument("--crf", type=int, default=None, help="Constant Rate Factor (default: 20 for h265, 19 for h264; lower=higher quality)")
    parser.add_argument("--x264-preset", choices=list(VALID_X264_PRESETS), default=None, help="Software encoder speed/compression preset (default: fast for h265, medium for h264)")
    parser.add_argument("--jpeg-quality", type=int, default=DEFAULT_JPEG_QUALITY, help="Remotion intermediate JPEG frame capture quality 70-100 (default: 95)")
    parser.add_argument("--hardware-encoding", action="store_true", help="Opt-in to VideoToolbox hardware encoding instead of default compact libx264 CRF")
    parser.add_argument("--concurrency", type=str, default=None, help="Per-chapter Remotion render concurrency (default: empirically optimal 6 tabs/browser on 12+ cores)")
    parser.add_argument("--parallel-chapters", type=int, default=None, help="Number of chapters to render in parallel (default: auto 2-3 workers on 12-18+ core CPUs)")
    parser.add_argument("--render-browser", type=str, default=None, help="Render browser override: auto (prefers chrome-headless-shell), chrome (system Chrome), or executable path")
    parser.add_argument("--gl", type=str, default=None, help="Chromium GL renderer override (default: angle on macOS)")
    parser.add_argument("--no-scene-cache", action="store_true", help="Disable scene-level incremental MP4 caching and render whole chapters")
    parser.add_argument("--voice-file", type=str, default=None, help="Optional raw human .wav/.m4a for passthrough mode")
    parser.add_argument("--lint-only", action="store_true")
    parser.add_argument("--write-handoff", action="store_true", help="Generate deterministic ./stage2_handoff.md (timestamps, Guard table, captures, cover candidates)")
    parser.add_argument("--handoff-out", type=str, default=None, help="Optional output path for --write-handoff")
    parser.add_argument("--strict-sync", action="store_true", help="Raise error on any CJK mismatch between display_text and tts_text")
    parser.add_argument("--dry-preview", action="store_true", help="Gate 1 (<2s): Silent layout & pacing preview in Remotion Studio (skips TTS, captures & MP4 render)")
    parser.add_argument("--preview", action="store_true", help="Gate 2 (~1m): Synthesize voice + align + capture web streams, then preview full video in isolated Remotion Studio without MP4 encoding")
    parser.add_argument("--export", action="store_true", help="Gate 3: Render & losslessly stitch final 16:9 MP4 master (default when --dry-preview/--preview are omitted)")
    parser.add_argument("--preview-port", type=int, default=None, help="Optional preferred port for Remotion Studio; auto-assigns an isolated port starting from 3310 if omitted or occupied by another project")
    parser.add_argument("--foreground-studio", action="store_true", help="Run Remotion Studio in foreground blocking mode instead of detached background daemon")
    parser.add_argument("--list-studios", action="store_true", help="List all active Remotion Studio preview servers across ports 3310..3359 and exit")
    parser.add_argument("--mlx-status", action="store_true", help="Show status of the singleton warm MLX Align/ASR daemon and exit")
    parser.add_argument("--stop-mlx-daemon", action="store_true", help="Stop the singleton warm MLX Align/ASR daemon (releasing GPU memory) and exit")
    parser.add_argument("--tts-status", action="store_true", help="Show status and resident memory of the local TTS service and exit")
    parser.add_argument("--unload-tts", action="store_true", help="Unload resident TTS model weights to release unified RAM and exit")
    parser.add_argument("--describe-primitives", type=str, default=None, help="Print exact JSON schema & sub-mode notes for comma-separated primitives (e.g. 'chapter_card,flow_3node') and exit")
    parser.add_argument("--stop-studio", action="store_true", help="Stop the background Remotion Studio server belonging to --project and exit")
    parser.add_argument("--no-studio", action="store_true", help="In --dry-preview/--preview mode, stage preview bundle & exit immediately without starting Preview Studio process")
    parser.add_argument("--classic-studio", action="store_true", help="Use legacy Remotion CLI Webpack Studio instead of the built-in two-way @remotion/player Review Studio")
    parser.add_argument("--no-open", action="store_true", help="Start Preview Studio server without auto-opening a browser window")
    parser.add_argument("--verbose-render", action="store_true", help="Show verbose per-frame Remotion render logs instead of clean --log=error output")
    parser.add_argument("--no-storyboard", action="store_true", help="Skip rendering the <slug>_storyboard_sheet.jpg all-scene grid during --dry-preview/--preview")
    parser.add_argument("--no-qa-sheet", action="store_true", help="Skip generating the post-export 2x3 QA contact sheet image")
    parser.add_argument("--force-render", action="store_true")
    return parser


def main(argv: list[str] | None = None):
    parser = build_exporter_arg_parser()
    args = parser.parse_args(argv)

    if args.describe_primitives:
        print(describe_primitives(args.describe_primitives))
        return

    if args.mlx_status:
        st = get_mlx_audio_daemon_status()
        if not st:
            print("Warm MLX Audio Daemon is not running (auto-starts lazily on first TTS/align cache miss).")
        else:
            models = ", ".join(st.get("loaded_models") or []) or "(idle / unloaded)"
            print(
                f"Warm MLX Audio Daemon online: {st['url']} | pid={st.get('pid')} | "
                f"served={st.get('requests_served', 0)} | idle={st.get('idle_sec', 0)}s/{int(st.get('idle_ttl_sec', 900))}s | "
                f"models={models}"
            )
        return

    if args.stop_mlx_daemon:
        stopped = stop_mlx_audio_daemon()
        print(f"==> [{'Stopped' if stopped else 'No Running MLX Audio Daemon Found'}] Warm MLX Align/ASR service.")
        return

    if args.tts_status:
        tst = get_tts_server_status()
        if not tst:
            print("Local TTS service is not running (auto-starts lazily on first TTS cache miss).")
        else:
            rss_gb = tst.get("rssBytes", 0) / (1024 ** 3)
            state_tag = "loaded" if tst.get("modelLoaded") else "idle/unloaded"
            print(f"Local TTS service online: {tst['url']} | pid={tst.get('pid')} | state={state_tag} | rss={rss_gb:.2f} GB")
        return

    if args.unload_tts:
        ures = unload_tts_server_models(stop_if_no_unload=True)
        print(f"==> [TTS Memory] action={ures.get('action')} ok={ures.get('ok')}")
        return

    if args.list_studios:
        studios = list_active_studios()
        if not studios:
            print("No active Remotion Studio preview servers found on ports 3310..3359.")
        else:
            print(f"Active Remotion Studio Preview Servers ({len(studios)}):")
            for s in studios:
                print(
                    f"  http://localhost:{s['port']} | engine={s.get('engine') or 'classic'} | slug={s.get('slug') or '?'} | "
                    f"title={s.get('projectTitle') or '-'} | dir={s.get('projectDir') or '(legacy)'}"
                )
        return

    if not args.project or (not args.out_dir and not args.lint_only and not args.write_handoff):
        parser.error("the following arguments are required: --project (and --out-dir unless --lint-only or --write-handoff)")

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

    if args.no_subtitles and args.subtitles:
        raise ValueError("Choose either --subtitles or --no-subtitles, not both.")
    if args.no_subtitles or args.subtitles:
        proj["show_subtitles"] = bool(args.subtitles)
    if args.no_waveform and args.waveform:
        raise ValueError("Choose either --waveform or --no-waveform, not both.")
    if args.no_waveform or args.waveform:
        proj["show_waveform"] = bool(args.waveform)
    apply_cli_bgm_overrides(
        proj, bgm=args.bgm, no_bgm=args.no_bgm, bgm_gain_db=args.bgm_gain_db, bgm_duck_db=args.bgm_duck_db
    )
    effective_avatar = "none" if args.no_avatar else args.avatar
    warnings = lint_project(
        proj, strict_sync=args.strict_sync, voice_override=args.voice,
        warn_missing_oov_dict=True, proj_dir=proj_dir, avatar_override=effective_avatar,
    )
    for w in warnings:
        print("LINT WARN:", w)
    ev_report = audit_evidence_ratio(proj)
    if ev_report["has_real_evidence"]:
        print(format_evidence_telemetry(ev_report))
    if args.write_handoff and not args.dry_preview and not args.preview and not args.export:
        emit_handoff_if_requested(proj_path, args.out_dir, args.handoff_out)
        if args.lint_only:
            print("Lint passed!")
        return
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
            avatar_override=effective_avatar,
        )
        if not args.no_storyboard:
            render_storyboard_sheet_jpg(
                preview_props_path=preview_props_path,
                public_root=public_root,
                preview_key=preview_key,
                out_dir=out_dir,
                cache_dir=cache_dir,
                slug=slug,
                verbose_render=args.verbose_render,
                force_render=args.force_render,
                explicit_browser=args.render_browser,
                explicit_gl=args.gl,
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
            classic_studio=args.classic_studio,
        )
        if args.write_handoff:
            emit_handoff_if_requested(proj_path, out_dir, args.handoff_out)
        return

    # 1 + 2. Synthesize & align chapters while overlapping parallel Chrome web captures!
    known_scene_ids = {
        str(sc.get("id"))
        for ch in proj.get("chapters", [])
        for sc in ch.get("scenes", [])
        if sc.get("id") is not None
    }
    capture_scheduler = CaptureScheduler(
        captures=proj.get("captures", []),
        proj_dir=proj_dir,
        cache_dir=cache_dir,
        known_scene_ids=known_scene_ids,
        project_fps=fps,
        render_scale=render_scale,
        force_render=args.force_render,
    )
    try:
        capture_scheduler.start_unlinked()
        voice_file = args.voice_file or proj.get("raw_voice_path")
        if voice_file or proj.get("voice_mode") == "passthrough":
            if not voice_file:
                raise ValueError("Passthrough mode requires --voice-file or 'raw_voice_path' in project JSON.")
            chapters = build_chapters_passthrough_mode(proj, (proj_dir / voice_file).resolve(), cache_dir, fps=fps, proj_dir=proj_dir)
        else:
            chapters = build_chapters_clone_mode(
                proj,
                cache_dir,
                speed_default=speed,
                fps=fps,
                voice_override=args.voice,
                on_chapter_done=capture_scheduler.on_chapter_ready,
                proj_dir=proj_dir,
            )

        scene_dur_map = {
            sc_o["id"]: sc_o["duration"]
            for ch_o in chapters
            for sc_o in ch_o.get("scenes", [])
        }
        capture_scheduler.finish_all(scene_dur_map)
    except Exception:
        capture_scheduler.shutdown()
        raise

    export_srt(chapters, out_dir / f"{slug}.srt")
    rev_srt = export_review_srt(chapters, out_dir / f"{slug}.zh.srt")
    if rev_srt is not None:
        print(f"==> [Review SRT] Reference Chinese subtitles: {rev_srt}")

    # Gate 2: Full Audio + Captures Real-Time Browser Preview (--preview, zero MP4 encoding wait!)
    if args.preview and not args.export:
        print_chapter_timeline_summary(chapters, f"FULL PREVIEW (Real Voice + {fps}fps Captures)")
        preview_props_path, studio_props_path, preview_key, public_root = stage_preview_bundle(
            proj=proj,
            proj_dir=proj_dir,
            out_dir=out_dir,
            chapters=chapters,
            slug=slug,
            fps=fps,
            mode_name="preview",
            avatar_override=effective_avatar,
        )
        if not args.no_storyboard:
            render_storyboard_sheet_jpg(
                preview_props_path=preview_props_path,
                public_root=public_root,
                preview_key=preview_key,
                out_dir=out_dir,
                cache_dir=cache_dir,
                slug=slug,
                verbose_render=args.verbose_render,
                force_render=args.force_render,
                explicit_browser=args.render_browser,
                explicit_gl=args.gl,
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
            classic_studio=args.classic_studio,
        )
        if args.write_handoff:
            emit_handoff_if_requested(proj_path, out_dir, args.handoff_out)
        return

    # 3. Stage media directly into per-job prebuilt bundle/public (hardlinked, zero redundant Webpack compiles!)
    stable_job_rel = f"job_{slug}"
    job_rel = f"job_{slug}_{os.getpid()}"
    export_bundle_dir = cache_dir / f"export_bundle_{os.getpid()}"
    export_pub_root = export_bundle_dir / "public"
    job_pub_dir = export_pub_root / job_rel
    runtime_src_hash = compute_runtime_source_hash()
    render_muted = True  # Master WAV is always muxed losslessly onto video in step 4 (-map 0:v:0 -map 1:a:0)

    total_ch = len(chapters)
    comp_id = "Studio16x9"
    chap_mp4s = []
    enc = resolve_encode_profile(
        codec=args.codec, crf=args.crf, x264_preset=args.x264_preset,
        jpeg_quality=args.jpeg_quality, hardware_encoding=args.hardware_encoding,
    )

    try:
        job_pub_dir.mkdir(parents=True, exist_ok=True)
        avatar_cfg = resolve_avatar_config(proj, proj_dir=proj_dir, avatar_override=effective_avatar)
        if avatar_cfg:
            print(
                f"[Avatar] Active: {avatar_cfg['packName']} "
                f"(size={avatar_cfg['sizePx']}px, pos={avatar_cfg['position']}, moods={len(avatar_cfg['availableMoods'])})"
            )
        else:
            print("[Avatar] Disabled")
        avatar_payload, _, avatar_mtime = stage_avatar_pack(
            avatar_cfg, job_pub_dir, job_rel, use_hardlink=True
        )
        chapter_jobs: list[dict] = []
        all_ch_durs = [c_item["chapterDurationSec"] for c_item in chapters]
        flex_weights = quantize_chapter_flex_weights(all_ch_durs)

        for ch in chapters:
            c_num = ch["chapterIndex"]
            audio_name = f"chap_{c_num:02d}.wav"
            _hardlink_or_copy(Path(ch["audioAbsPath"]), job_pub_dir / audio_name, overwrite=True)

            # Stage any scene videoFile / avatarFile / imageFile / secondaryImageFile paths relative to project dir
            staged_scenes = json.loads(json.dumps(ch["scenes"]))
            per_scene_mtimes: dict[str, float] = {}
            latest_asset_mtime = max(
                avatar_mtime,
                stage_scene_media_files(staged_scenes, proj_dir, job_pub_dir, job_rel, per_scene_mtimes=per_scene_mtimes),
            )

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
                "waveformStyle": str(proj.get("waveform_style", "silk_prism") or "silk_prism"),
                "showSubtitles": resolve_default_show_subtitles(proj),
                "subtitleFontSize": int(proj.get("subtitle_font_size", 56)),
                "chapterHudFontSize": int(proj.get("chapter_hud_font_size", 40)),
                "waveform": waveform_frames,
                "scenes": staged_scenes,
                "captions": ch["captions"],
            }
            if avatar_payload:
                payload["avatar"] = avatar_payload
            props_json = json.dumps({"payload": payload}, ensure_ascii=False, sort_keys=True)
            render_key = build_chapter_render_cache_key(
                payload=payload,
                stable_job_rel=stable_job_rel,
                job_rel=job_rel,
                audio_filename=Path(ch["audioAbsPath"]).name,
                runtime_src_hash=runtime_src_hash,
                render_scale=render_scale,
                hardware_encoding=enc["hardware_encoding"],
                crf=enc["crf"],
                x264_preset=enc["preset"],
                muted=render_muted,
                codec=enc["codec"],
                jpeg_quality=enc["jpeg_quality"],
                color_space=enc["color_space"],
            )
            spec_tag = "16x9" if (render_scale == 1 and fps == 30) else f"{resolution}_{fps}fps"
            if enc["codec"] == "h265":
                spec_tag = f"{spec_tag}_h265"
            chap_mp4 = cache_dir / f"render_{slug}_{spec_tag}_ch{c_num:02d}_{render_key}.mp4"
            props_file = cache_dir / f"props_{slug}_{spec_tag}_ch{c_num:02d}.json"
            props_file.write_text(props_json, encoding="utf-8")
            asset_updated = chap_mp4.exists() and (latest_asset_mtime > chap_mp4.stat().st_mtime)
            needs_render = bool(args.force_render or not chap_mp4.exists() or asset_updated)
            job_entry: dict = {
                "c_num": c_num,
                "ch": ch,
                "spec_tag": spec_tag,
                "chap_mp4": chap_mp4,
                "props_file": props_file,
                "needs_render": needs_render,
                "scene_segments": [],
            }
            if needs_render and not args.no_scene_cache:
                scene_segs = prepare_chapter_scene_plan(
                    job=job_entry, payload=payload, per_scene_mtimes=per_scene_mtimes, avatar_mtime=avatar_mtime,
                    stable_job_rel=stable_job_rel, job_rel=job_rel, runtime_src_hash=runtime_src_hash,
                    cache_dir=cache_dir, slug=slug, fps=fps, render_scale=render_scale,
                    hardware_encoding=enc["hardware_encoding"], crf=enc["crf"], x264_preset=enc["preset"],
                    muted=render_muted, force_render=args.force_render, codec=enc["codec"],
                    jpeg_quality=enc["jpeg_quality"], color_space=enc["color_space"],
                )
                job_entry["scene_segments"] = scene_segs
                if scene_segs:
                    hit_n = sum(1 for s in scene_segs if not s["needs_render"])
                    dirty_n = len(scene_segs) - hit_n
                    if hit_n > 0:
                        print(f"[SceneCache {spec_tag}] Chapter {c_num}/{total_ch}: {hit_n}/{len(scene_segs)} scenes cached, rendering {dirty_n} dirty scene(s)", flush=True)
            chapter_jobs.append(job_entry)

        jobs_to_render = [job for job in chapter_jobs if job["needs_render"]]
        for job in chapter_jobs:
            if not job["needs_render"]:
                print(f"[Cache Hit {job['spec_tag']}] Chapter {job['c_num']}/{total_ch} unchanged -> skipping render!")

        render_tasks, parallel_workers, effective_concurrency = plan_render_tasks(
            jobs_to_render=jobs_to_render, fps=fps, render_scale=render_scale,
            hardware_encoding=args.hardware_encoding, explicit_concurrency=args.concurrency,
            explicit_parallel_chapters=args.parallel_chapters,
        )
        browser_exec, gl_renderer, browser_label = resolve_render_browser_config(args.render_browser, args.gl)
        render_entry, use_prebuilt_bundle = "src/index.ts", False
        if render_tasks:
            # Release idle MLX (~3.3 GB) & TTS (~5 GB) Unified memory before heavy headless-Chrome rendering
            unloaded_mlx = unload_mlx_audio_daemon_models()
            if unloaded_mlx:
                print(f"[Memory] Unloaded idle MLX models before export render: {', '.join(unloaded_mlx)}")
            tts_unload = unload_tts_server_models(stop_if_no_unload=False)
            if tts_unload.get("action") == "unloaded" and tts_unload.get("wasLoaded"):
                print("[Memory] Unloaded idle TTS models before export render (auto-reloads on next TTS call)")
            cached_bundle = ensure_cached_remotion_bundle(runtime_src_hash=runtime_src_hash, verbose_render=args.verbose_render)
            assemble_job_bundle_dir(cached_bundle, export_bundle_dir)
            render_entry, use_prebuilt_bundle = str(export_bundle_dir), True
            if browser_exec is None and browser_label == "chrome-headless-shell" and not detect_remotion_headless_shell():
                ensure_remotion_headless_shell(verbose_render=args.verbose_render)

        def _task_label(task: dict) -> str:
            return format_render_task_label(
                task, total_ch, fps, render_scale, parallel_workers, effective_concurrency,
                browser_label, gl_renderer, enc["hardware_encoding"], enc["preset"], codec=enc["codec"],
            )

        use_batch_renderer = bool(
            render_tasks
            and use_prebuilt_bundle
            and BATCH_RENDER_SCRIPT.is_file()
            and os.environ.get("VSTUDIO_DISABLE_BATCH_RENDER") != "1"
        )
        if use_batch_renderer:
            print(
                f"[BatchRender] {len(render_tasks)} task(s) -> {min(parallel_workers, len(render_tasks))} persistent "
                f"{browser_label} worker(s) ({enc['codec'].upper()} crf={enc['crf']} preset={enc['preset']} "
                f"jq={enc['jpeg_quality']} {enc['color_space']}, gl={gl_renderer or 'default'}, c={effective_concurrency})",
                flush=True,
            )
            execute_batch_render_tasks(
                jobs_to_render=jobs_to_render, render_tasks=render_tasks, parallel_workers=parallel_workers,
                slug=slug, cache_dir=cache_dir, ffmpeg_bin=FFMPEG, node_bin=NODE_BIN,
                batch_script=BATCH_RENDER_SCRIPT, runtime_dir=RUNTIME_DIR, serve_url=render_entry,
                comp_id=comp_id, browser_executable=browser_exec, browser_label=browser_label,
                gl_renderer=gl_renderer, render_scale=render_scale, concurrency=effective_concurrency,
                crf=enc["crf"], x264_preset=enc["preset"], hardware_encoding=enc["hardware_encoding"],
                muted=render_muted, verbose_render=args.verbose_render, task_label_fn=_task_label,
                codec=enc["codec"], jpeg_quality=enc["jpeg_quality"], color_space=enc["color_space"],
            )
        elif jobs_to_render:
            def _render_single_task(task: dict, out_p: Path) -> None:
                print(f"[Render] {_task_label(task)}...")
                render_cmd = build_remotion_render_cmd(
                    remotion_bin=REMOTION_BIN, comp_id=comp_id, chap_mp4=out_p, export_pub_root=export_pub_root,
                    props_file=task["job"]["props_file"], chrome_path=browser_exec or "", render_scale=render_scale,
                    crf=enc["crf"], hardware_encoding=enc["hardware_encoding"], concurrency=effective_concurrency,
                    verbose_render=args.verbose_render, entry_point=render_entry,
                    use_prebuilt_bundle=use_prebuilt_bundle, x264_preset=enc["preset"],
                    muted=render_muted, frame_range=task["frame_range"], gl_renderer=gl_renderer,
                    codec=enc["codec"], jpeg_quality=enc["jpeg_quality"],
                )
                subprocess.run(render_cmd, cwd=str(RUNTIME_DIR), check=True)

            execute_render_tasks(
                jobs_to_render=jobs_to_render, render_tasks=render_tasks, parallel_workers=parallel_workers,
                slug=slug, cache_dir=cache_dir, ffmpeg_bin=FFMPEG, run_task_fn=_render_single_task, codec=enc["codec"],
            )

        chap_mp4s = [job["chap_mp4"] for job in chapter_jobs]
        out_suffix = resolve_master_output_suffix(render_scale, fps, codec=enc["codec"])
        final_mp4 = out_dir / f"{slug}_{out_suffix}.mp4"
        master_pcm = np.concatenate([sf.read(ch["audioAbsPath"], dtype="float32")[0] for ch in chapters])
        master_wav_all = cache_dir / f"master_{slug}_full.wav"
        sf.write(str(master_wav_all), master_pcm, 48000, subtype="PCM_16")
        mux_tag_args = ["-tag:v", "hvc1"] if enc["codec"] == "h265" else []
        if len(chap_mp4s) == 1:
            mux_in = ["-i", str(chap_mp4s[0])]
        else:
            # Concatenate lossless PCM chapter WAVs directly & mux onto concatenated video
            # to eliminate any per-chapter AAC encoder priming sample drift across 10-minute videos!
            concat_txt = cache_dir / f"concat_{slug}_{out_suffix}.txt"
            concat_txt.write_text("\n".join(f"file '{_ffmpeg_concat_escape(p)}'" for p in chap_mp4s) + "\n", encoding="utf-8")
            mux_in = ["-f", "concat", "-safe", "0", "-i", str(concat_txt)]
        subprocess.run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
            *mux_in, "-i", str(master_wav_all),
            "-map", "0:v:0", "-map", "1:a:0",
            "-c:v", "copy", *mux_tag_args, "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart", str(final_mp4)
        ], check=True)

        total_dur_sec = float(chapters[0]["globalTotalDurationSec"])
        bgm_summary = format_active_bgm_summary(proj.get("bgm"), proj_dir=proj_dir, total_chapters=len(chapters) or None)
        if bgm_summary:
            print(bgm_summary)
        print(f"==> Finished {out_suffix} Master Video ({total_dur_sec}s): {final_mp4}")
        if not args.no_qa_sheet:
            qa_sheet_path = out_dir / f"{slug}_qa_sheet.jpg"
            if generate_qa_contact_sheet(final_mp4, qa_sheet_path, total_dur_sec):
                print(f"==> QA Contact Sheet (6-frame 2x3 grid): {qa_sheet_path}")
    finally:
        # Clean temporary per-process export bundle dir (including staged hardlinked public/)
        shutil.rmtree(export_bundle_dir, ignore_errors=True)
