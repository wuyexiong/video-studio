/**
 * Precision FFmpeg override for Remotion `renderMedia()` in Video Studio.
 *
 * Fixes two Remotion 4.x encoding gaps without sacrificing JPEG frame-capture speed:
 *   1. Accurate BT.601 Full (mjpeg) -> BT.709 TV conversion (`zscale`) + full BT.709 VUI tags
 *      (Remotion's built-in `colorSpace: 'bt709'` assumes `matrixin=709` on JPEG, shifting reds/greens).
 *   2. First-class `h265` (`libx265` + `-preset` + `no-sao=1` sharp UI text + `-tag:v hvc1` + faststart)
 *      alongside `h264` (`libx264`) and Apple VideoToolbox hardware encoders.
 */

const VALID_PRESETS = new Set(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow']);

export function normalizeVideoCodec(raw) {
  const v = String(raw || 'h264').trim().toLowerCase();
  if (v === 'h265' || v === 'hevc' || v === 'h.265' || v === 'x265') return 'h265';
  return 'h264';
}

export function resolveEncoderPreset(raw, codec) {
  const v = String(raw || '').trim().toLowerCase();
  if (v && VALID_PRESETS.has(v)) return v;
  return normalizeVideoCodec(codec) === 'h265' ? 'fast' : 'medium';
}

function findOutputVideoCodecIndex(args) {
  let lastInputIdx = -1;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-i') lastInputIdx = i;
  }
  for (let i = Math.max(0, lastInputIdx + 2); i < args.length - 1; i++) {
    if (args[i] === '-c:v' || args[i] === '-vcodec') {
      return i;
    }
  }
  return -1;
}

function hasFlag(args, flag, startIdx = 0) {
  for (let i = startIdx; i < args.length; i++) {
    if (args[i] === flag) return true;
  }
  return false;
}

function stripFlagsAfter(args, startIdx, flagValueCounts) {
  const out = args.slice(0, startIdx);
  for (let i = startIdx; i < args.length; i++) {
    const tok = args[i];
    if (Object.prototype.hasOwnProperty.call(flagValueCounts, tok)) {
      i += flagValueCounts[tok];
      continue;
    }
    out.push(tok);
  }
  return out;
}

/**
 * Create a Remotion `ffmpegOverride` callback for `renderMedia()`.
 */
export function createRenderFfmpegOverride({
  codec = 'h264',
  preset = null,
  imageFormat = 'jpeg',
  colorSpace = 'bt709',
} = {}) {
  const effCodec = normalizeVideoCodec(codec);
  const effPreset = resolveEncoderPreset(preset, effCodec);
  const useBt709 = String(colorSpace || 'bt709').toLowerCase() === 'bt709';
  const isJpegInput = String(imageFormat || 'jpeg').toLowerCase() === 'jpeg';

  return ({ args }) => {
    if (!Array.isArray(args) || args.length === 0) return args;
    const encIdx = findOutputVideoCodecIndex(args);
    if (encIdx < 0) return args;

    const encoder = String(args[encIdx + 1] || '');
    const insertAt = encIdx + 2;

    // Stream-copy stitcher pass (`-c:v copy`): NEVER inject video filters or encoder params.
    if (encoder === 'copy') {
      const extraCopy = [];
      if (effCodec === 'h265') {
        if (!hasFlag(args, '-tag:v', insertAt)) {
          extraCopy.push('-tag:v', 'hvc1');
        }
        if (!hasFlag(args, '-movflags', insertAt)) {
          extraCopy.push('-movflags', 'faststart');
        }
      }
      if (extraCopy.length === 0) return args;
      return [...args.slice(0, insertAt), ...extraCopy, ...args.slice(insertAt)];
    }

    // Active encoding pass (`pre-stitcher` or non-preencoded `stitcher`)
    let cleaned = args;
    if (useBt709) {
      cleaned = stripFlagsAfter(args, insertAt, {
        '-colorspace': 1,
        '-colorspace:v': 1,
        '-color_primaries': 1,
        '-color_primaries:v': 1,
        '-color_trc': 1,
        '-color_trc:v': 1,
        '-color_range': 1,
        '-x264-params': 1,
        '-x265-params': 1,
      });
    }

    const extra = [];
    if (useBt709) {
      const vfExpr = isJpegInput
        ? 'zscale=matrixin=470bg:rangein=full:matrix=709:range=limited,format=yuv420p'
        : 'zscale=matrix=709:range=limited,format=yuv420p';
      if (!hasFlag(cleaned, '-vf', insertAt)) {
        extra.push('-vf', vfExpr);
      }
      extra.push(
        '-colorspace', 'bt709',
        '-color_primaries', 'bt709',
        '-color_trc', 'bt709',
        '-color_range', 'tv'
      );
    }

    if (encoder === 'libx264') {
      if (useBt709) {
        extra.push('-x264-params', 'colorprim=bt709:transfer=bt709:colormatrix=bt709:fullrange=off');
      }
    } else if (encoder === 'libx265') {
      if (!hasFlag(cleaned, '-preset', insertAt)) {
        extra.push('-preset', effPreset);
      }
      const x265Params = useBt709
        ? 'no-sao=1:colorprim=bt709:transfer=bt709:colormatrix=bt709:range=limited:log-level=error'
        : 'no-sao=1:log-level=error';
      extra.push('-x265-params', x265Params);
      if (!hasFlag(cleaned, '-tag:v', insertAt)) {
        extra.push('-tag:v', 'hvc1');
      }
    } else if (encoder === 'hevc_videotoolbox') {
      if (!hasFlag(cleaned, '-tag:v', insertAt)) {
        extra.push('-tag:v', 'hvc1');
      }
    }

    if (extra.length === 0) return cleaned;
    return [...cleaned.slice(0, insertAt), ...extra, ...cleaned.slice(insertAt)];
  };
}
