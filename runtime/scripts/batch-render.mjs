#!/usr/bin/env node
/**
 * Persistent-browser Remotion batch renderer for Video Studio (P1-A).
 *
 * Opens ONE headless browser (preferring Remotion's bundled chrome-headless-shell with
 * Metal/ANGLE on macOS, benchmarked 1.87x faster than full Google Chrome at SSIM 0.9966)
 * and renders a queue of chapters / frame-ranges / scenes sequentially while reusing both
 * the browser instance and per-props `selectComposition()` metadata.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  computeX265Pools,
  createRenderFfmpegOverride,
  normalizeVideoCodec,
  prepareSystemFfmpegBinariesDir,
  resolveEncoderPreset,
} from './ffmpeg-override.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RUNTIME_DIR = path.resolve(__dirname, '..');
const require = createRequire(path.join(RUNTIME_DIR, 'package.json'));
const { openBrowser, selectComposition, renderMedia } = require('@remotion/renderer');

function parseArgs(argv) {
  let manifestPath = '';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--manifest' && argv[i + 1]) {
      manifestPath = argv[++i];
    } else if (a.startsWith('--manifest=')) {
      manifestPath = a.slice('--manifest='.length);
    }
  }
  if (!manifestPath) {
    throw new Error('Usage: node scripts/batch-render.mjs --manifest <manifest.json>');
  }
  return { manifestPath: path.resolve(manifestPath) };
}

function parseConcurrency(raw) {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const s = String(raw).trim();
  if (/^\d+$/.test(s)) return Number(s);
  return s;
}

async function main() {
  const { manifestPath } = parseArgs(process.argv.slice(2));
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const tasks = Array.isArray(manifest.tasks) ? manifest.tasks : [];
  if (tasks.length === 0) {
    return;
  }

  const serveUrl = String(manifest.serveUrl || '');
  const compId = String(manifest.compId || 'Studio16x9');
  const browserExecutable = manifest.browserExecutable ? String(manifest.browserExecutable) : null;
  const gl = manifest.gl ? String(manifest.gl) : null;
  const chromiumOptions = gl ? { gl } : {};
  const scale = Math.max(1, Number(manifest.scale || 1));
  const concurrency = parseConcurrency(manifest.concurrency);
  const codec = normalizeVideoCodec(manifest.codec);
  const defaultCrf = codec === 'h265' ? 20 : 19;
  const crf = manifest.crf !== undefined && manifest.crf !== null ? Number(manifest.crf) : defaultCrf;
  const x264Preset = resolveEncoderPreset(manifest.x264Preset, codec);
  const jpegQuality = Math.max(
    70,
    Math.min(100, manifest.jpegQuality !== undefined && manifest.jpegQuality !== null ? Number(manifest.jpegQuality) : 95)
  );
  const colorSpace = manifest.colorSpace ? String(manifest.colorSpace) : 'bt709';
  const hardwareEncoding = Boolean(manifest.hardwareEncoding);
  const videoBitrate = hardwareEncoding ? String(manifest.videoBitrate || (scale >= 2 ? '16M' : '8M')) : undefined;
  const muted = manifest.muted !== false;
  const verbose = Boolean(manifest.verbose);
  const logLevel = verbose ? 'info' : 'error';
  const parallelWorkers = Math.max(1, Number(manifest.parallelWorkers || 1));

  // Remotion's bundled darwin-arm64 ffmpeg compiles libx265 with [noasm]; route software H.265
  // through system SIMD/NEON ffmpeg via a race-safe binariesDirectory shim when available.
  const simdShim =
    codec === 'h265' && !hardwareEncoding
      ? prepareSystemFfmpegBinariesDir({
          runtimeDir: RUNTIME_DIR,
          ffmpegBin: manifest.ffmpegBin ? String(manifest.ffmpegBin) : '',
        })
      : { active: false, binariesDirectory: null, hasZscale: true, ffmpegPath: '' };
  const binariesDirectory = simdShim.active ? simdShim.binariesDirectory : undefined;
  const x265Pools = codec === 'h265' && !hardwareEncoding ? computeX265Pools(parallelWorkers) : null;
  if (simdShim.active && verbose) {
    console.log(
      `[BatchRender] Using system SIMD FFmpeg for H.265: ${simdShim.ffmpegPath} (zscale=${simdShim.hasZscale}, pools=${x265Pools ?? 'auto'})`
    );
  }

  const ffmpegOverride = createRenderFfmpegOverride({
    codec,
    preset: x264Preset,
    imageFormat: 'jpeg',
    colorSpace,
    useZscale: simdShim.active ? simdShim.hasZscale : true,
    x265Pools,
  });

  let activeTmpPath = '';
  let browser = null;
  let shuttingDown = false;

  const cleanupAndExit = async (sigName, code) => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      if (activeTmpPath && fs.existsSync(activeTmpPath)) {
        fs.rmSync(activeTmpPath, { force: true });
      }
    } catch {
      // ignore
    }
    try {
      if (browser) {
        await browser.close({ silent: true });
      }
    } catch {
      // ignore
    }
    process.exit(code);
  };

  process.on('SIGTERM', () => {
    void cleanupAndExit('SIGTERM', 143);
  });
  process.on('SIGINT', () => {
    void cleanupAndExit('SIGINT', 130);
  });

  const bootStart = performance.now();
  browser = await openBrowser('chrome', {
    browserExecutable,
    chromiumOptions,
    logLevel,
  });
  const bootSec = ((performance.now() - bootStart) / 1000).toFixed(2);
  if (verbose) {
    console.log(
      `[BatchRender] Browser ready (${manifest.browserLabel || (browserExecutable ? 'custom-chrome' : 'chrome-headless-shell')}, gl=${gl || 'default'}) in ${bootSec}s for ${tasks.length} task(s)`
    );
  }

  const propsCache = new Map();
  const compCache = new Map();

  try {
    for (let idx = 0; idx < tasks.length; idx++) {
      const task = tasks[idx];
      const propsFile = path.resolve(String(task.propsFile));
      const outMp4 = path.resolve(String(task.outputLocation));
      const frameRange =
        Array.isArray(task.frameRange) && task.frameRange.length === 2
          ? [Number(task.frameRange[0]), Number(task.frameRange[1])]
          : null;
      const label = String(task.label || `task ${idx + 1}/${tasks.length}`);

      let inputProps = propsCache.get(propsFile);
      if (!inputProps) {
        inputProps = JSON.parse(fs.readFileSync(propsFile, 'utf8'));
        propsCache.set(propsFile, inputProps);
      }

      let composition = compCache.get(propsFile);
      if (!composition) {
        composition = await selectComposition({
          serveUrl,
          id: compId,
          inputProps,
          puppeteerInstance: browser,
          chromiumOptions,
          ...(binariesDirectory ? { binariesDirectory } : {}),
          logLevel,
        });
        compCache.set(propsFile, composition);
      }

      fs.mkdirSync(path.dirname(outMp4), { recursive: true });
      const tmpOut = path.join(
        path.dirname(outMp4),
        `.${path.basename(outMp4)}.${process.pid}.${idx}.tmp.mp4`
      );
      activeTmpPath = tmpOut;
      fs.rmSync(tmpOut, { force: true });

      const t0 = performance.now();
      const renderOpts = {
        composition,
        serveUrl,
        codec,
        imageFormat: 'jpeg',
        jpegQuality,
        pixelFormat: 'yuv420p',
        ffmpegOverride,
        ...(binariesDirectory ? { binariesDirectory } : {}),
        outputLocation: tmpOut,
        inputProps,
        puppeteerInstance: browser,
        chromiumOptions,
        scale,
        concurrency,
        muted,
        frameRange,
        overwrite: true,
        logLevel,
      };
      if (hardwareEncoding) {
        renderOpts.hardwareAcceleration = 'if-possible';
        renderOpts.videoBitrate = videoBitrate;
      } else {
        renderOpts.hardwareAcceleration = 'disable';
        renderOpts.crf = crf;
        // Remotion throws if x264Preset is passed when codec !== 'h264'; for h265, ffmpegOverride sets `-preset`.
        if (codec === 'h264' && x264Preset) {
          renderOpts.x264Preset = x264Preset;
        }
      }

      await renderMedia(renderOpts);
      fs.renameSync(tmpOut, outMp4);
      activeTmpPath = '';

      const elapsed = Math.max(0.01, (performance.now() - t0) / 1000);
      const renderedFrames = frameRange
        ? Math.max(1, frameRange[1] - frameRange[0] + 1)
        : Math.max(1, Number(composition.durationInFrames || 1));
      const fpsRate = (renderedFrames / elapsed).toFixed(1);
      console.log(
        `[Render ${idx + 1}/${tasks.length}] ${label} -> ${elapsed.toFixed(1)}s (${fpsRate} fps)`
      );
    }
  } finally {
    if (activeTmpPath && fs.existsSync(activeTmpPath)) {
      try {
        fs.rmSync(activeTmpPath, { force: true });
      } catch {
        // ignore
      }
    }
    if (browser) {
      await browser.close({ silent: true });
    }
  }
}

main().catch((err) => {
  console.error('[BatchRender Error]', err && err.stack ? err.stack : String(err));
  process.exit(1);
});
