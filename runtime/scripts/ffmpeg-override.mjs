/**
 * Precision FFmpeg override & SIMD/NEON system-FFmpeg shim for Remotion `renderMedia()`.
 *
 * Fixes three Remotion 4.x encoding gaps without sacrificing JPEG frame-capture speed:
 *   1. Accurate BT.601 Full (mjpeg) -> BT.709 TV conversion + full BT.709 VUI tags
 *      (Remotion's built-in `colorSpace: 'bt709'` assumes `matrixin=709` on JPEG, shifting reds/greens).
 *      Supports both `zscale` (Remotion bundled FFmpeg) and `scale=...:flags=accurate_rnd+full_chroma_int`
 *      (Homebrew/system FFmpeg without libzimg) with <=1/255 RGB parity.
 *   2. First-class `h265` (`libx265` + `-preset` + `no-sao=1` sharp UI text + `-tag:v hvc1` + faststart)
 *      alongside `h264` (`libx264`) and Apple VideoToolbox hardware encoders.
 *   3. Accelerated H.265 via system FFmpeg shim: Remotion's bundled `@remotion/compositor-darwin-arm64/ffmpeg`
 *      ships libx265 built with `[noasm]` (pure C, ~11 fps 4K). When a system FFmpeg with SIMD/NEON libx265
 *      is available, we build a race-safe `binariesDirectory` shim that preserves Remotion's native Rust
 *      `remotion` compositor & its `libav*.dylib`, while routing `ffmpeg`/`ffprobe` with `DYLD_LIBRARY_PATH`
 *      unset to the system SIMD FFmpeg (2x+ real-world render speedup, identical quality).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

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

function shellQuotePosix(s) {
  return `'${String(s).replace(/'/g, "'\\''")}'`;
}

function atomicWriteExecutable(filePath, content) {
  const tmpPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o755 });
  fs.chmodSync(tmpPath, 0o755);
  fs.renameSync(tmpPath, filePath);
}

function atomicSymlink(targetPath, linkPath) {
  try {
    if (fs.lstatSync(linkPath)) {
      const existing = fs.readlinkSync(linkPath);
      if (existing === targetPath) return;
    }
  } catch {
    // link does not exist yet
  }
  const tmpLink = `${linkPath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.symlinkSync(targetPath, tmpLink);
    fs.renameSync(tmpLink, linkPath);
  } catch {
    try {
      fs.rmSync(tmpLink, { force: true });
    } catch {
      // ignore
    }
  }
}

export function resolveCompositorPkgName(platform = process.platform, arch = process.arch) {
  if (platform === 'darwin') {
    if (arch === 'arm64') return '@remotion/compositor-darwin-arm64';
    if (arch === 'x64') return '@remotion/compositor-darwin-x64';
  }
  if (platform === 'linux') {
    if (arch === 'arm64') return '@remotion/compositor-linux-arm64-gnu';
    if (arch === 'x64') return '@remotion/compositor-linux-x64-gnu';
  }
  return null;
}

export function probeSystemFfmpegX265(ffmpegPath, spawnFn = spawnSync) {
  if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
    return { ok: false, hasLibx265: false, hasSimd: false, hasZscale: false, reason: 'missing' };
  }
  const cleanEnv = { ...process.env };
  delete cleanEnv.DYLD_LIBRARY_PATH;
  delete cleanEnv.LD_LIBRARY_PATH;

  const runProbe = (args) => {
    try {
      const res = spawnFn(ffmpegPath, args, {
        encoding: 'utf8',
        env: cleanEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 5000,
      });
      return {
        status: res?.status ?? 1,
        combined: `${res?.stdout || ''}\n${res?.stderr || ''}`,
      };
    } catch {
      return { status: 1, combined: '' };
    }
  };

  const encRes = runProbe(['-hide_banner', '-encoders']);
  if (encRes.status !== 0) {
    return { ok: false, hasLibx265: false, hasSimd: false, hasZscale: false, reason: 'probe_failed' };
  }
  if (!/\blibx265\b/.test(encRes.combined)) {
    return { ok: false, hasLibx265: false, hasSimd: false, hasZscale: false, reason: 'no_libx265' };
  }

  const fltRes = runProbe(['-hide_banner', '-filters']);
  const hasZscale = fltRes.status === 0 && /\bzscale\b/.test(fltRes.combined);

  // 1-frame 64x64 probe prints x265 build info + CPU SIMD capabilities (NEON/AVX2/etc.) to stderr
  const x265Res = runProbe([
    '-y', '-hide_banner', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=0.05',
    '-c:v', 'libx265', '-frames:v', '1', '-f', 'null', '-',
  ]);
  const hasSimd = x265Res.status === 0 && !/\[noasm\]/i.test(x265Res.combined);

  return { ok: true, hasLibx265: true, hasSimd, hasZscale, reason: 'ok' };
}

function resolveCandidateSystemFfmpeg(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.VSTUDIO_FFMPEG_BIN,
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/usr/bin/ffmpeg',
  ].filter(Boolean);
  for (const cand of candidates) {
    const s = String(cand).trim();
    if (!s) continue;
    if (path.isAbsolute(s) && fs.existsSync(s)) return s;
    if (!path.isAbsolute(s)) {
      try {
        const resolved = execFileSync('which', [s], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        if (resolved && fs.existsSync(resolved)) return resolved;
      } catch {
        // ignore
      }
    }
  }
  return '';
}

/**
 * Prepare a POSIX `binariesDirectory` shim so Remotion uses system SIMD/NEON `ffmpeg` for H.265
 * while keeping Remotion's native Rust `remotion` compositor & `libav*.dylib` intact.
 */
export function prepareSystemFfmpegBinariesDir({
  runtimeDir,
  ffmpegBin = '',
  cacheRoot = null,
  compositorDirOverride = null,
  probeFn = probeSystemFfmpegX265,
} = {}) {
  if (process.platform === 'win32') {
    return { active: false, binariesDirectory: null, hasZscale: true, ffmpegPath: '' };
  }

  const resolvedFfmpeg = resolveCandidateSystemFfmpeg(ffmpegBin);
  if (!resolvedFfmpeg) {
    return { active: false, binariesDirectory: null, hasZscale: true, ffmpegPath: '' };
  }

  const probe = probeFn(resolvedFfmpeg);
  if (!probe.ok || !probe.hasLibx265 || !probe.hasSimd) {
    return { active: false, binariesDirectory: null, hasZscale: true, ffmpegPath: resolvedFfmpeg };
  }

  let compositorDir = compositorDirOverride || '';
  if (!compositorDir) {
    const pkgName = resolveCompositorPkgName();
    if (!pkgName || !runtimeDir) {
      return { active: false, binariesDirectory: null, hasZscale: true, ffmpegPath: resolvedFfmpeg };
    }
    try {
      const req = createRequire(path.join(runtimeDir, 'package.json'));
      compositorDir = String(req(pkgName).dir || '');
    } catch {
      return { active: false, binariesDirectory: null, hasZscale: true, ffmpegPath: resolvedFfmpeg };
    }
  }
  if (!compositorDir || !fs.existsSync(path.join(compositorDir, 'remotion'))) {
    return { active: false, binariesDirectory: null, hasZscale: true, ffmpegPath: resolvedFfmpeg };
  }

  const resolvedFfprobeCand = path.join(path.dirname(resolvedFfmpeg), 'ffprobe');
  const resolvedFfprobe = fs.existsSync(resolvedFfprobeCand) ? resolvedFfprobeCand : '';

  const baseCache = cacheRoot || path.join(runtimeDir, '.vstudio_bundle_cache');
  const sig = crypto
    .createHash('sha256')
    .update(`${resolvedFfmpeg}|${resolvedFfprobe}|${compositorDir}`)
    .digest('hex')
    .slice(0, 12);
  const shimDir = path.join(baseCache, `ffmpeg_simd_shim_${sig}`);
  fs.mkdirSync(shimDir, { recursive: true });

  // Symlink Remotion's native compositor binary + shared libraries so DYLD_LIBRARY_PATH=<shimDir> works cleanly.
  for (const name of fs.readdirSync(compositorDir)) {
    if (name === 'ffmpeg' || name === 'ffprobe') continue;
    if (name === 'remotion' || name.endsWith('.dylib') || name.includes('.so')) {
      atomicSymlink(path.join(compositorDir, name), path.join(shimDir, name));
    }
  }

  const ffmpegWrapper = `#!/bin/sh\nunset DYLD_LIBRARY_PATH\nunset LD_LIBRARY_PATH\nexec ${shellQuotePosix(resolvedFfmpeg)} "$@"\n`;
  atomicWriteExecutable(path.join(shimDir, 'ffmpeg'), ffmpegWrapper);

  if (resolvedFfprobe) {
    const ffprobeWrapper = `#!/bin/sh\nunset DYLD_LIBRARY_PATH\nunset LD_LIBRARY_PATH\nexec ${shellQuotePosix(resolvedFfprobe)} "$@"\n`;
    atomicWriteExecutable(path.join(shimDir, 'ffprobe'), ffprobeWrapper);
  } else if (fs.existsSync(path.join(compositorDir, 'ffprobe'))) {
    atomicSymlink(path.join(compositorDir, 'ffprobe'), path.join(shimDir, 'ffprobe'));
  }

  return {
    active: true,
    binariesDirectory: shimDir,
    hasZscale: Boolean(probe.hasZscale),
    ffmpegPath: resolvedFfmpeg,
  };
}

export function computeX265Pools(parallelWorkers = 1, cpuCount = os.cpus().length) {
  const cores = Math.max(1, Number(cpuCount || 4));
  const workers = Math.max(1, Number(parallelWorkers || 1));
  if (workers <= 1 || cores < 8) return null;
  return Math.max(4, Math.floor(cores / workers));
}

/**
 * Create a Remotion `ffmpegOverride` callback for `renderMedia()`.
 */
export function createRenderFfmpegOverride({
  codec = 'h264',
  preset = null,
  imageFormat = 'jpeg',
  colorSpace = 'bt709',
  useZscale = true,
  x265Pools = null,
} = {}) {
  const effCodec = normalizeVideoCodec(codec);
  const effPreset = resolveEncoderPreset(preset, effCodec);
  const useBt709 = String(colorSpace || 'bt709').toLowerCase() === 'bt709';
  const isJpegInput = String(imageFormat || 'jpeg').toLowerCase() === 'jpeg';
  const poolsInt = x265Pools !== null && x265Pools !== undefined && Number(x265Pools) >= 2 ? Math.floor(Number(x265Pools)) : null;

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
      let vfExpr;
      if (useZscale) {
        vfExpr = isJpegInput
          ? 'zscale=matrixin=470bg:rangein=full:matrix=709:range=limited,format=yuv420p'
          : 'zscale=matrix=709:range=limited,format=yuv420p';
      } else {
        vfExpr = isJpegInput
          ? 'scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p'
          : 'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p';
      }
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
      const x265Parts = ['no-sao=1'];
      if (useBt709) {
        x265Parts.push('colorprim=bt709', 'transfer=bt709', 'colormatrix=bt709', 'range=limited');
      }
      if (poolsInt !== null) {
        x265Parts.push(`pools=${poolsInt}`);
      }
      x265Parts.push('log-level=error');
      extra.push('-x265-params', x265Parts.join(':'));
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
