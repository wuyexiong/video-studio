#!/usr/bin/env node
/**
 * Universal Retina Chrome Dynamic Web Capture for video-studio.
 * Streams JPEG frame buffers directly into FFmpeg (zero /tmp frame disk I/O),
 * reuses static-dwell frames, and auto-discovers Chrome/Chromium & FFmpeg cross-platform.
 *
 * Usage:
 *   node capture_web.mjs --spec capture_spec.json
 *
 * Spec JSON schema:
 * {
 *   "url": "https://... or file:///...",
 *   "output": "/abs/path/to/clip.mp4",
 *   "durationSec": 4.5,
 *   "fps": 30,
 *   "deviceScaleFactor": 1,
 *   "downscaleToViewport": false,
 *   "dynamicPage": false,
 *   "viewport": { "width": 1280, "height": 720 },
 *   "startScrollY": 0,
 *   "endScrollY": 900,
 *   "sliderActions": [
 *     { "selector": "#simUv", "from": 3000, "to": 22000, "step": 500, "startRatio": 0.45, "endRatio": 0.85 }
 *   ],
 *   "clickSelectors": [
 *     { "selector": "#tab-pricing", "atRatio": 0.35 }
 *   ]
 * }
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  ensureRemotionHeadlessShell,
  resolveCaptureBrowser,
  warnMacStableChrome,
  whichSync,
} from '../runtime/scripts/resolve-browser.mjs';

const SCRIPT_DIR = path.dirname(fs.realpathSync(fileURLToPath(import.meta.url)));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const RUNTIME_DIR = path.resolve(REPO_ROOT, 'runtime');
const requireFromRuntime = createRequire(path.join(RUNTIME_DIR, 'package.json'));
const { chromium } = requireFromRuntime('playwright-core');

function loadLocalConfig() {
  const cfgPath = process.env.VSTUDIO_CONFIG || path.join(REPO_ROOT, '.vstudio.local.json');
  try {
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    }
  } catch {
    // ignore malformed or unreadable optional config
  }
  return {};
}

function detectFfmpegPath(localCfg) {
  const explicit = process.env.VSTUDIO_FFMPEG || localCfg.ffmpeg_path;
  if (explicit) return explicit;
  const inPath = whichSync('ffmpeg');
  if (inPath) return inPath;
  for (const cand of ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']) {
    if (fs.existsSync(cand)) return cand;
  }
  return 'ffmpeg';
}

const LOCAL_CFG = loadLocalConfig();
const FFMPEG_PATH = detectFfmpegPath(LOCAL_CFG);

const specIdx = process.argv.indexOf('--spec');
if (specIdx === -1 || !process.argv[specIdx + 1]) {
  console.error('Usage: node capture_web.mjs --spec <spec.json>');
  process.exit(1);
}

const spec = JSON.parse(fs.readFileSync(process.argv[specIdx + 1], 'utf-8'));
const fps = Math.max(1, Number(spec.fps || 60));
const durationSec = Math.max(0.5, Number(spec.durationSec || 4.5));
const totalFrames = Math.max(15, Math.round(durationSec * fps));
const width = Math.max(64, Math.round(Number(spec.viewport?.width || 1280)));
const height = Math.max(64, Math.round(Number(spec.viewport?.height || 720)));
const dpr = Math.max(1, Number(spec.deviceScaleFactor ?? 1));
const downscaleToViewport = Boolean(spec.downscaleToViewport);
const jpegQuality = Math.max(60, Math.min(100, Math.round(Number(spec.jpegQuality ?? 90))));
const dynamicPage = Boolean(spec.dynamicPage);
const startY = Number(spec.startScrollY ?? 0);
const endY = Number(spec.endScrollY ?? 720);
const outMp4 = path.resolve(spec.output);
const tmpMp4 = `${outMp4}.part.${process.pid}.${Date.now()}.mp4`;

function easeInOutCubic(p) {
  const c = Math.max(0, Math.min(1, p));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function matchesNoProxy(hostname, noProxyRaw) {
  if (!noProxyRaw || !hostname) return false;
  const host = hostname.toLowerCase();
  for (const entry of noProxyRaw.split(',')) {
    const token = entry.trim().toLowerCase().replace(/:\d+$/, '');
    if (!token) continue;
    if (token === '*') return true;
    const bare = token.startsWith('.') ? token.slice(1) : token;
    if (host === bare || host.endsWith('.' + bare)) return true;
  }
  return false;
}

function detectProxyServer(targetUrl, explicitProxy) {
  if (explicitProxy) return explicitProxy;
  if (!targetUrl || /^(file:|https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|::1))/i.test(targetUrl)) {
    return null;
  }
  try {
    const parsed = new URL(targetUrl);
    const noProxy = process.env.NO_PROXY || process.env.no_proxy || '';
    if (matchesNoProxy(parsed.hostname, noProxy)) return null;
  } catch {
    // ignore URL parse error for non-standard targets
  }
  const envProxy = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  if (envProxy) return envProxy;
  if (process.platform === 'darwin') {
    try {
      const out = execFileSync('scutil', ['--proxy'], { encoding: 'utf8', timeout: 2000 });
      const checks = [
        ['HTTPEnable', 'HTTPProxy', 'HTTPPort', 'http'],
        ['HTTPSEnable', 'HTTPSProxy', 'HTTPSPort', 'http'],
        ['SOCKSEnable', 'SOCKSProxy', 'SOCKSPort', 'socks5'],
      ];
      for (const [enKey, hostKey, portKey, scheme] of checks) {
        const en = out.match(new RegExp(`${enKey}\\s*:\\s*(\\d+)`))?.[1];
        const host = out.match(new RegExp(`${hostKey}\\s*:\\s*([^\\s]+)`))?.[1];
        const port = out.match(new RegExp(`${portKey}\\s*:\\s*(\\d+)`))?.[1];
        if (en === '1' && host && port) {
          return `${scheme}://${host}:${port}`;
        }
      }
    } catch {
      // ignore if scutil unavailable in sandbox
    }
  }
  return null;
}

function writeBufferToStream(stream, buf) {
  if (stream.destroyed || !stream.writable) {
    return Promise.reject(new Error('FFmpeg stdin stream closed unexpectedly'));
  }
  if (stream.write(buf)) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      stream.off('drain', onDrain);
      stream.off('error', onErr);
      stream.off('close', onClose);
    };
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onErr = (err) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('FFmpeg stdin stream closed while waiting for drain'));
    };
    stream.once('drain', onDrain);
    stream.once('error', onErr);
    stream.once('close', onClose);
  });
}

const resolvedProxy = detectProxyServer(spec.url, spec.proxy);

const playwrightDefaultPath = (() => {
  try {
    return chromium.executablePath();
  } catch {
    return '';
  }
})();

let resolvedBrowser = resolveCaptureBrowser({
  localCfg: LOCAL_CFG,
  explicitBrowser: spec.browserExecutable || '',
  runtimeDir: RUNTIME_DIR,
  repoRoot: REPO_ROOT,
  playwrightExecutablePath: playwrightDefaultPath,
});

if (resolvedBrowser.needsEnsureRemotion && process.env.VSTUDIO_NO_AUTO_BROWSER_DOWNLOAD !== '1') {
  try {
    const ensuredPath = await ensureRemotionHeadlessShell({
      runtimeDir: RUNTIME_DIR,
      requireFromRuntime,
      logLevel: 'info',
    });
    if (ensuredPath) {
      resolvedBrowser = {
        executablePath: ensuredPath,
        label: 'chrome-headless-shell',
        source: 'remotion-ensured',
        isMacStableChrome: false,
        needsEnsureRemotion: false,
      };
    }
  } catch (err) {
    console.warn(
      `[Browser Warn] Could not auto-prepare Remotion chrome-headless-shell (${err?.message || err}); falling back to next available browser.`
    );
  }
}

if (resolvedBrowser.isMacStableChrome && resolvedBrowser.executablePath) {
  warnMacStableChrome(`capture_web.mjs (${resolvedBrowser.source})`, resolvedBrowser.executablePath);
}

const CHROME_PATH = resolvedBrowser.executablePath;

let browser = null;
let context = null;
let ffmpegProc = null;

try {
  browser = await chromium.launch({
    ...(CHROME_PATH ? { executablePath: CHROME_PATH } : {}),
    headless: true,
    args: ['--font-render-hinting=none', '--force-color-profile=srgb'],
  });

  context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    locale: spec.locale || 'en-US',
    ...(resolvedProxy ? { proxy: { server: resolvedProxy } } : {}),
  });

  const page = await context.newPage();
  await page.goto(spec.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForLoadState('networkidle', { timeout: spec.networkIdleTimeoutMs ?? 5000 }).catch(() => {});
  await page.waitForTimeout(spec.initialWaitMs ?? 500);

  fs.mkdirSync(path.dirname(outMp4), { recursive: true });
  const exactScaledW = width * dpr;
  const exactScaledH = height * dpr;
  const outW = Math.max(2, Math.floor(Math.round(downscaleToViewport ? width : exactScaledW) / 2) * 2);
  const outH = Math.max(2, Math.floor(Math.round(downscaleToViewport ? height : exactScaledH) / 2) * 2);
  const needsScale = downscaleToViewport
    ? (dpr !== 1 || width % 2 !== 0 || height % 2 !== 0)
    : (!Number.isInteger(exactScaledW) || !Number.isInteger(exactScaledH) || exactScaledW % 2 !== 0 || exactScaledH % 2 !== 0);
  const scaleFilter = downscaleToViewport
    ? `scale=trunc(${width}/2)*2:trunc(${height}/2)*2:flags=lanczos`
    : 'scale=trunc(iw/2)*2:trunc(ih/2)*2:flags=lanczos';
  const ffmpegArgs = [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-framerate', String(fps),
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-i', '-',
    ...(needsScale ? ['-vf', scaleFilter] : []),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    tmpMp4,
  ];
  ffmpegProc = spawn(FFMPEG_PATH, ffmpegArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffmpegStderr = '';
  ffmpegProc.stderr?.on('data', (chunk) => {
    ffmpegStderr += chunk.toString();
  });
  const ffmpegExitPromise = new Promise((resolve, reject) => {
    ffmpegProc.once('error', reject);
    ffmpegProc.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg capture encode exited with code ${code}: ${ffmpegStderr.trim()}`));
    });
  });

  const clicked = new Set();
  const sliders = Array.isArray(spec.sliderActions) ? spec.sliderActions : [];
  const clicks = Array.isArray(spec.clickSelectors) ? spec.clickSelectors : [];
  const scrollStartR = spec.scrollStartRatio ?? 0.08;
  const scrollEndR = spec.scrollEndRatio ?? (sliders.length > 0 ? 0.55 : 0.88);
  const settleAfterClickFrames = Math.max(1, Math.round(fps * 0.25));

  let lastScrollY = null;
  let lastSliderKey = '';
  const lastSliderValueBySelector = new Map();
  let lastFrameBuf = null;
  let forceCaptureRemaining = 0;
  let renderedShots = 0;
  let reusedShots = 0;

  for (let f = 0; f < totalFrames; f++) {
    const ratio = f / Math.max(1, totalFrames - 1);
    let clickedThisFrame = false;

    // Execute scheduled clicks
    for (let i = 0; i < clicks.length; i++) {
      if (!clicked.has(i) && ratio >= (clicks[i].atRatio ?? 0.3)) {
        clicked.add(i);
        clickedThisFrame = true;
        forceCaptureRemaining = Math.max(forceCaptureRemaining, settleAfterClickFrames);
        await page.click(clicks[i].selector).catch(() => {});
      }
    }

    // Compute smooth scroll target between scrollStartR and scrollEndR
    let targetY;
    if (ratio <= scrollStartR) {
      targetY = startY;
    } else if (ratio <= scrollEndR) {
      const sp = easeInOutCubic((ratio - scrollStartR) / Math.max(0.01, scrollEndR - scrollStartR));
      targetY = Math.round((startY + (endY - startY) * sp) * 2) / 2;
    } else {
      targetY = endY;
    }
    const scrollChanged = lastScrollY === null || targetY !== lastScrollY;
    if (scrollChanged) {
      await page.evaluate((y) => window.scrollTo(0, y), targetY);
      lastScrollY = targetY;
    }

    // Compute and execute live slider drags (only dispatch DOM events when stepped value actually changes)
    const sliderVals = [];
    for (const sl of sliders) {
      const r0 = sl.startRatio ?? 0.56;
      const r1 = sl.endRatio ?? 0.92;
      if (ratio >= r0 && ratio <= r1) {
        const sp = easeInOutCubic((ratio - r0) / Math.max(0.01, r1 - r0));
        let val = sl.from + (sl.to - sl.from) * sp;
        if (sl.step) val = Math.round(val / sl.step) * sl.step;
        sliderVals.push(`${sl.selector}=${val}`);
        if (lastSliderValueBySelector.get(sl.selector) !== val) {
          lastSliderValueBySelector.set(sl.selector, val);
          await page.evaluate(
            ({ selector, value }) => {
              const el = document.querySelector(selector);
              if (el) {
                el.value = String(value);
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
              }
            },
            { selector: sl.selector, value: val }
          );
        }
      }
    }
    const sliderKey = sliderVals.join('|');
    const sliderChanged = sliderKey !== lastSliderKey;
    lastSliderKey = sliderKey;

    const canReuseStatic =
      !dynamicPage &&
      lastFrameBuf !== null &&
      !clickedThisFrame &&
      forceCaptureRemaining <= 0 &&
      !scrollChanged &&
      !sliderChanged;

    if (canReuseStatic) {
      await writeBufferToStream(ffmpegProc.stdin, lastFrameBuf);
      reusedShots += 1;
    } else {
      if (forceCaptureRemaining > 0) {
        forceCaptureRemaining -= 1;
      }
      const frameBuf = await page.screenshot({ type: 'jpeg', quality: jpegQuality });
      lastFrameBuf = frameBuf;
      await writeBufferToStream(ffmpegProc.stdin, frameBuf);
      renderedShots += 1;
    }
  }

  ffmpegProc.stdin.end();
  await ffmpegExitPromise;
  ffmpegProc = null;

  fs.renameSync(tmpMp4, outMp4);

  await context.close();
  context = null;
  await browser.close();
  browser = null;

  const browserTag = resolvedBrowser.label ? `, browser=${resolvedBrowser.label}` : '';
  console.log(
    `Captured ${fps}fps ${outW}x${outH} stream (${totalFrames} frames: ${renderedShots} rendered, ${reusedShots} static reused${browserTag} -> ${outMp4})`
  );
} finally {
  if (ffmpegProc) {
    try {
      ffmpegProc.stdin?.destroy();
      ffmpegProc.kill('SIGKILL');
    } catch {
      // ignore cleanup error
    }
  }
  if (fs.existsSync(tmpMp4)) {
    fs.rmSync(tmpMp4, { force: true });
  }
  if (context) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
}
