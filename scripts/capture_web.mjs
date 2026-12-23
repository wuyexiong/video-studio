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
const scrollKeyframes = Array.isArray(spec.scrollKeyframes) && spec.scrollKeyframes.length >= 2
  ? [...spec.scrollKeyframes]
      .map((kf) => ({ atRatio: Math.max(0, Math.min(1, Number(kf.atRatio ?? 0))), y: Number(kf.y ?? 0) }))
      .sort((a, b) => a.atRatio - b.atRatio)
  : null;
const setupClicks = Array.isArray(spec.setupClicks) ? spec.setupClicks : [];
const removeFixedPopupsWithText = Array.isArray(spec.removeFixedPopupsWithText) ? spec.removeFixedPopupsWithText : [];
const freezeSelectors = Array.isArray(spec.freezeSelectors) ? spec.freezeSelectors : [];
const hideBrokenImages = spec.hideBrokenImages !== false;
const prewarmImages = spec.prewarmImages !== false;
const outMp4 = path.resolve(spec.output);
const tmpMp4 = `${outMp4}.part.${process.pid}.${Date.now()}.mp4`;

function easeInOutCubic(p) {
  const c = Math.max(0, Math.min(1, p));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function computeTargetScrollY(ratio, scrollStartR, scrollEndR) {
  if (scrollKeyframes) {
    if (ratio <= scrollKeyframes[0].atRatio) return scrollKeyframes[0].y;
    const last = scrollKeyframes[scrollKeyframes.length - 1];
    if (ratio >= last.atRatio) return last.y;
    for (let i = 0; i < scrollKeyframes.length - 1; i++) {
      const k0 = scrollKeyframes[i];
      const k1 = scrollKeyframes[i + 1];
      if (ratio >= k0.atRatio && ratio <= k1.atRatio) {
        if (k1.y === k0.y || k1.atRatio <= k0.atRatio) return k1.y;
        const sp = easeInOutCubic((ratio - k0.atRatio) / Math.max(0.0001, k1.atRatio - k0.atRatio));
        return Math.round((k0.y + (k1.y - k0.y) * sp) * 2) / 2;
      }
    }
    return last.y;
  }
  if (ratio <= scrollStartR) return startY;
  if (ratio <= scrollEndR) {
    const sp = easeInOutCubic((ratio - scrollStartR) / Math.max(0.01, scrollEndR - scrollStartR));
    return Math.round((startY + (endY - startY) * sp) * 2) / 2;
  }
  return endY;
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

  // Disable CSS smooth scrolling globally so per-frame window.scrollTo never rubber-bands or oscillates.
  await page.addStyleTag({ content: 'html, body, * { scroll-behavior: auto !important; }' }).catch(() => {});

  // Execute optional pre-capture UI setup clicks (e.g. switching a chart tab to "All time" before Frame 0).
  for (const step of setupClicks) {
    try {
      let loc = page.locator(step.selector || 'button');
      if (step.text) {
        loc = loc.filter({ hasText: step.text });
      }
      if (await loc.count()) {
        await loc.first().click({ timeout: 3000 });
        await page.waitForTimeout(Number(step.waitMs ?? 500));
      }
    } catch {
      // ignore optional setup click failure
    }
  }
  if (setupClicks.length > 0) {
    await page.mouse.move(4, 4).catch(() => {});
  }

  // Pre-warm lazy-loaded images across the scroll trajectory and heal CORP-blocked SimpleIcons SVGs.
  if (prewarmImages) {
    const imgSummary = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      let needsWarmup = false;
      for (const img of imgs) {
        if (img.loading === 'lazy' || !img.complete || img.naturalWidth === 0) {
          needsWarmup = true;
        }
        img.loading = 'eager';
        img.decoding = 'sync';
        const raw = img.getAttribute('src') || '';
        const m = raw.match(/^https:\/\/cdn\.simpleicons\.org\/([^/?#]+)/i);
        if (m) {
          img.removeAttribute('srcset');
          img.src = `https://cdn.jsdelivr.net/npm/simple-icons@13/icons/${m[1]}.svg`;
          needsWarmup = true;
        }
      }
      return { count: imgs.length, needsWarmup, scrollHeight: document.documentElement.scrollHeight };
    }).catch(() => ({ count: 0, needsWarmup: false, scrollHeight: 0 }));

    if (imgSummary.count > 0 && imgSummary.needsWarmup) {
      const maxKeyframeY = scrollKeyframes
        ? Math.max(...scrollKeyframes.map((k) => k.y))
        : Math.max(startY, endY);
      const maxScanY = Math.min(
        imgSummary.scrollHeight,
        Math.max(maxKeyframeY + height, height)
      );
      const stepY = Math.max(240, Math.round(height * 0.75));
      for (let y = 0; y <= maxScanY; y += stepY) {
        await page.evaluate((yy) => window.scrollTo({ top: yy, left: 0, behavior: 'instant' }), y).catch(() => {});
        await page.waitForTimeout(90);
      }
      await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
      await page.evaluate(async () => {
        const pending = Array.from(document.querySelectorAll('img'))
          .filter((img) => !img.complete)
          .map((img) => new Promise((resolve) => {
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
          }));
        if (pending.length > 0) {
          await Promise.race([
            Promise.all(pending),
            new Promise((resolve) => setTimeout(resolve, 2500)),
          ]);
        }
      }).catch(() => {});
    }
  }

  const initialY = scrollKeyframes ? scrollKeyframes[0].y : startY;
  await page.evaluate((yy) => window.scrollTo({ top: yy, left: 0, behavior: 'instant' }), initialY).catch(() => {});
  await page.waitForTimeout(spec.initialWaitMs ?? 500);

  if (removeFixedPopupsWithText.length > 0) {
    await page.evaluate((needles) => {
      for (const el of Array.from(document.querySelectorAll('div, aside, section, dialog'))) {
        const pos = getComputedStyle(el).position;
        if (pos === 'fixed' || pos === 'sticky') {
          const txt = el.innerText || '';
          if (needles.some((n) => n && txt.includes(n))) {
            el.remove();
          }
        }
      }
    }, removeFixedPopupsWithText).catch(() => {});
  }

  if (hideBrokenImages) {
    await page.evaluate(() => {
      for (const img of Array.from(document.querySelectorAll('img'))) {
        if (img.complete && img.naturalWidth === 0) {
          img.style.display = 'none';
        }
      }
    }).catch(() => {});
  }

  if (freezeSelectors.length > 0) {
    await page.evaluate((selectors) => {
      for (const sel of selectors) {
        for (const el of Array.from(document.querySelectorAll(sel))) {
          const clone = el.cloneNode(true);
          for (const slot of Array.from(clone.querySelectorAll('[style*="perspective"]'))) {
            const faces = Array.from(slot.children).filter(
              (c) => getComputedStyle(c).position === 'absolute' || (c.getAttribute('style') || '').includes('backface-visibility')
            );
            faces.forEach((face, idx) => {
              if (idx === 0) {
                face.style.transform = 'none';
                face.style.opacity = '1';
              } else {
                face.style.display = 'none';
              }
            });
          }
          el.replaceWith(clone);
        }
      }
    }, freezeSelectors).catch(() => {});
  }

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

    // Compute smooth scroll target between scrollStartR and scrollEndR (or across scrollKeyframes)
    const targetY = computeTargetScrollY(ratio, scrollStartR, scrollEndR);
    const scrollChanged = lastScrollY === null || targetY !== lastScrollY;
    if (scrollChanged) {
      await page.evaluate((y) => {
        window.scrollTo({ top: y, left: 0, behavior: 'instant' });
      }, targetY);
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
