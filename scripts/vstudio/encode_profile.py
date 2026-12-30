"""Single-source-of-truth video encoding profiles, validation, and cache-key signatures.

Default master profile (`h265` · 4K60 preferred):
  - Intermediate frame capture: JPEG quality=95 (eliminates Remotion's default JPEG 80 text/edge ringing)
  - Accurate color conversion: BT.601 Full -> BT.709 TV + full BT.709 VUI tags (`yuv420p`)
  - Codec & rate control: `libx265` CRF 20, preset `fast`, `no-sao=1` (preserves crisp UI typography),
    `-tag:v hvc1` (Apple/web safe), accelerated ~1.9x via system SIMD/NEON FFmpeg shim (~30% smaller files)

Compatibility fallback (`--codec h264` · Tier A):
  - `libx264` CRF 19, preset `medium` (`avc1`, 100% platform-safe fallback)
  - Shares the same JPEG 95 + accurate BT.709 color pipeline
"""

from __future__ import annotations

import argparse
from typing import Any

VALID_CODECS = ("h264", "h265")
DEFAULT_CODEC = "h265"

VALID_X264_PRESETS = ("ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow")
DEFAULT_X264_PRESET = "fast"

DEFAULT_CRF_BY_CODEC: dict[str, int] = {
    "h264": 19,
    "h265": 20,
}
DEFAULT_PRESET_BY_CODEC: dict[str, str] = {
    "h264": "medium",
    "h265": "fast",
}

DEFAULT_JPEG_QUALITY = 95
DEFAULT_COLOR_SPACE = "bt709"


def normalize_codec(raw: str | None) -> str:
    val = str(raw or DEFAULT_CODEC).strip().lower()
    if val in {"hevc", "h.265", "x265"}:
        val = "h265"
    elif val in {"avc", "h.264", "x264"}:
        val = "h264"
    if val not in VALID_CODECS:
        raise ValueError(f"Unsupported video codec {raw!r}; expected one of {', '.join(VALID_CODECS)}")
    return val


def resolve_encode_profile(
    codec: str | None = None,
    crf: int | None = None,
    x264_preset: str | None = None,
    jpeg_quality: int | None = None,
    hardware_encoding: bool = False,
) -> dict[str, Any]:
    """Normalize and resolve codec-aware encoding defaults for CLI, batch renderer, and Desktop jobs."""
    eff_codec = normalize_codec(codec)
    if crf is None:
        eff_crf = DEFAULT_CRF_BY_CODEC[eff_codec]
    else:
        eff_crf = max(12, min(32, int(crf)))

    raw_preset = str(x264_preset or "").strip().lower()
    if not raw_preset or raw_preset == "auto":
        eff_preset = DEFAULT_PRESET_BY_CODEC[eff_codec]
    elif raw_preset in VALID_X264_PRESETS:
        eff_preset = raw_preset
    else:
        raise ValueError(f"Unsupported encoder preset {x264_preset!r}; expected one of {', '.join(VALID_X264_PRESETS)}")

    if jpeg_quality is None:
        eff_jq = DEFAULT_JPEG_QUALITY
    else:
        eff_jq = max(70, min(100, int(jpeg_quality)))

    return {
        "codec": eff_codec,
        "crf": eff_crf,
        "preset": eff_preset,
        "jpeg_quality": eff_jq,
        "color_space": DEFAULT_COLOR_SPACE,
        "hardware_encoding": bool(hardware_encoding),
    }


def resolve_master_output_suffix(render_scale: int, fps: int, codec: str = DEFAULT_CODEC) -> str:
    """Compute canonical output filename suffix (`4k60`, `4k_30fps`, `16x9`, plus `_h265` for HEVC)."""
    eff_codec = normalize_codec(codec)
    if int(render_scale) >= 2:
        base = "4k60" if int(fps) == 60 else f"4k_{int(fps)}fps"
    elif int(fps) != 30:
        base = f"16x9_{int(fps)}fps"
    else:
        base = "16x9"
    return f"{base}_h265" if eff_codec == "h265" else base


def build_encode_cache_signature(
    render_scale: int = 1,
    hardware_encoding: bool = False,
    crf: int = 19,
    x264_preset: str | None = None,
    muted: bool = False,
    codec: str = DEFAULT_CODEC,
    jpeg_quality: int = DEFAULT_JPEG_QUALITY,
    color_space: str = DEFAULT_COLOR_SPACE,
) -> str:
    """Build deterministic cache-key suffix isolating codec, quality, preset, JPEG capture, and color pipeline."""
    eff_codec = normalize_codec(codec)
    scale_sig = "" if int(render_scale) == 1 else f"|scale={int(render_scale)}"
    codec_sig = "" if eff_codec == "h264" else f"|codec={eff_codec}"
    if hardware_encoding:
        enc_sig = "|hw"
    else:
        enc_sig = f"|crf={int(crf)}"
        if x264_preset:
            enc_sig += f"|preset={x264_preset}"
    jq_sig = f"|jq={int(jpeg_quality)}"
    cs_sig = f"|cs={color_space}" if color_space else ""
    muted_sig = "|muted" if muted else ""
    return f"{scale_sig}{codec_sig}{enc_sig}{jq_sig}{cs_sig}{muted_sig}"


def build_exporter_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="AGY video-studio Master Builder (16:9 Widescreen + Isolated Multi-Project Studio Preview)")
    parser.add_argument("--project", required=False, help="Path to video_project.json")
    parser.add_argument("--out-dir", required=False, help="Output directory for MP4, SRT, and preview props")
    parser.add_argument("--aspects", default="16x9", help="Deprecated/compatibility flag; always renders 16x9 (1920x1080)")
    parser.add_argument("--voice", type=str, default=None, help="Override voice ID or alias from voices/registry.json")
    parser.add_argument("--avatar", type=str, default=None, help="Override PNGTuber avatar pack ('default', pack directory path, or 'none' to disable)")
    parser.add_argument("--no-avatar", action="store_true", help="Disable PNGTuber avatar overlay")
    parser.add_argument("--no-subtitles", action="store_true", help="Hide burned-in bottom subtitles in rendered MP4/storyboard")
    parser.add_argument("--subtitles", action="store_true", help="Force-enable burned-in bottom subtitles")
    parser.add_argument("--no-waveform", action="store_true", help="Hide bottom-right real-time voice waveform HUD")
    parser.add_argument("--waveform", action="store_true", help="Force-enable bottom-right real-time voice waveform HUD")
    parser.add_argument("--bgm", type=str, default=None, help="Temporarily specify or override BGM track filename/path")
    parser.add_argument("--no-bgm", action="store_true", help="Disable background music (BGM) during preview/export")
    parser.add_argument("--bgm-gain-db", type=float, default=None, help="Temporarily override BGM base gain in dB (-48..-12)")
    parser.add_argument("--bgm-duck-db", type=float, default=None, help="Temporarily override BGM voice-ducking attenuation in dB (-24..0)")
    parser.add_argument("--speed", type=float, default=None, help="Override TTS speed_factor")
    parser.add_argument("--fps", type=int, default=None, help="Override video frame rate (e.g. 30 or 60)")
    parser.add_argument("--resolution", choices=["1080p", "4k"], default=None, help="Output resolution preset: 1080p or 4k")
    parser.add_argument("--codec", choices=list(VALID_CODECS), default=DEFAULT_CODEC, help="Video codec: h265 (default) or h264")
    parser.add_argument("--crf", type=int, default=None, help="Constant Rate Factor (default: 20 for h265, 19 for h264)")
    parser.add_argument("--x264-preset", choices=list(VALID_X264_PRESETS), default=None, help="Software encoder speed/compression preset")
    parser.add_argument("--jpeg-quality", type=int, default=DEFAULT_JPEG_QUALITY, help="Remotion intermediate JPEG frame capture quality 70-100 (default: 95)")
    parser.add_argument("--hardware-encoding", action="store_true", help="Opt-in to VideoToolbox hardware encoding")
    parser.add_argument("--concurrency", type=str, default=None, help="Per-chapter Remotion render concurrency")
    parser.add_argument("--parallel-chapters", type=int, default=None, help="Number of chapters to render in parallel")
    parser.add_argument("--render-browser", type=str, default=None, help="Render browser override: auto, chrome, or executable path")
    parser.add_argument("--gl", type=str, default=None, help="Chromium GL renderer override (default: angle on macOS)")
    parser.add_argument("--no-scene-cache", action="store_true", help="Disable scene-level incremental MP4 caching")
    parser.add_argument("--voice-file", type=str, default=None, help="Optional raw human .wav/.m4a for passthrough mode")
    parser.add_argument("--lint-only", action="store_true")
    parser.add_argument("--write-handoff", action="store_true", help="Generate deterministic ./stage2_handoff.md")
    parser.add_argument("--handoff-out", type=str, default=None, help="Optional output path for --write-handoff")
    parser.add_argument("--strict-sync", action="store_true", help="Raise error on any CJK mismatch between display_text and tts_text")
    parser.add_argument("--dry-preview", action="store_true", help="Gate 1 (<2s): Silent layout & pacing preview")
    parser.add_argument("--preview", action="store_true", help="Gate 2 (~1m): Synthesize voice + align + capture web streams")
    parser.add_argument("--export", action="store_true", help="Gate 3: Render & losslessly stitch final 16:9 MP4 master")
    parser.add_argument("--preview-port", type=int, default=None, help="Optional preferred port for Remotion Studio")
    parser.add_argument("--foreground-studio", action="store_true", help="Run Remotion Studio in foreground blocking mode")
    parser.add_argument("--list-studios", action="store_true", help="List all active Remotion Studio preview servers across ports 3310..3359")
    parser.add_argument("--mlx-status", action="store_true", help="Show status of the singleton warm MLX Align/ASR daemon")
    parser.add_argument("--stop-mlx-daemon", action="store_true", help="Stop the singleton warm MLX Align/ASR daemon")
    parser.add_argument("--tts-status", action="store_true", help="Show status and resident memory of the local TTS service")
    parser.add_argument("--unload-tts", action="store_true", help="Unload resident TTS model weights to release unified RAM")
    parser.add_argument("--describe-primitives", type=str, default=None, help="Print exact JSON schema & sub-mode notes for comma-separated primitives")
    parser.add_argument("--stop-studio", action="store_true", help="Stop the background Remotion Studio server belonging to --project")
    parser.add_argument("--no-studio", action="store_true", help="Stage preview bundle & exit without starting Preview Studio process")
    parser.add_argument("--classic-studio", action="store_true", help="Use legacy Remotion CLI Webpack Studio")
    parser.add_argument("--no-open", action="store_true", help="Start Preview Studio server without auto-opening a browser window")
    parser.add_argument("--verbose-render", action="store_true", help="Show verbose per-frame Remotion render logs")
    parser.add_argument("--no-storyboard", action="store_true", help="Skip rendering the <slug>_storyboard_sheet.jpg all-scene grid")
    parser.add_argument("--no-qa-sheet", action="store_true", help="Skip generating the post-export 2x3 QA contact sheet image")
    parser.add_argument("--force-render", action="store_true")
    return parser
