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
