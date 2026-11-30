#!/usr/bin/env node
/**
 * Universal 60fps Retina Chrome Dynamic Web Capture for video-studio.
 * Auto-discovers local Chrome/Chromium and system FFmpeg across macOS, Linux, and Windows.
 *
 * Usage:
 *   node capture_web.mjs --spec capture_spec.json
 *
 * Spec JSON schema:
 * {
 *   "url": "https://... or file:///...",
 *   "output": "/abs/path/to/clip.mp4",
 *   "durationSec": 4.5,
 *   "fps": 60,
 *   "viewport": { "width": 1280, "height": 800 },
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
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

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

function whichSync(binName) {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    const out = execFileSync(cmd, [binName], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return out.split(/\r?\n/)[0] || '';
  } catch {
    return '';
  }
}

function detectChromePath(localCfg) {
  const explicit = process.env.VSTUDIO_CHROME_PATH || localCfg.chrome_path;
  if (explicit) return explicit;
  for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'msedge']) {
    const found = whichSync(bin);
    if (found) return found;
  }
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return candidates.find((p) => fs.existsSync(p)) || '';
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
const CHROME_PATH = detectChromePath(LOCAL_CFG);
const FFMPEG_PATH = detectFfmpegPath(LOCAL_CFG);

const specIdx = process.argv.indexOf('--spec');
if (specIdx === -1 || !process.argv[specIdx + 1]) {
  console.error('Usage: node capture_web.mjs --spec <spec.json>');
  process.exit(1);
}

const spec = JSON.parse(fs.readFileSync(process.argv[specIdx + 1], 'utf-8'));
const fps = spec.fps || 60;
const durationSec = spec.durationSec || 4.5;
const totalFrames = Math.max(30, Math.round(durationSec * fps));
const width = spec.viewport?.width || 1280;
const height = spec.viewport?.height || 800;
const startY = Number(spec.startScrollY ?? 0);
const endY = Number(spec.endScrollY ?? 720);
const outMp4 = path.resolve(spec.output);

const tmpDir = `/tmp/vstudio_cap_${process.pid}_${Date.now()}`;
fs.mkdirSync(tmpDir, { recursive: true });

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

const resolvedProxy = detectProxyServer(spec.url, spec.proxy);

let browser = null;
let context = null;

try {
  browser = await chromium.launch({
    ...(CHROME_PATH ? { executablePath: CHROME_PATH } : {}),
    headless: true,
    args: ['--font-render-hinting=none', '--force-color-profile=srgb'],
  });

  context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    locale: spec.locale || 'en-US',
    ...(resolvedProxy ? { proxy: { server: resolvedProxy } } : {}),
  });

  const page = await context.newPage();
  await page.goto(spec.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForLoadState('networkidle', { timeout: spec.networkIdleTimeoutMs ?? 5000 }).catch(() => {});
  await page.waitForTimeout(spec.initialWaitMs ?? 500);

  const clicked = new Set();
  const sliders = Array.isArray(spec.sliderActions) ? spec.sliderActions : [];
  const clicks = Array.isArray(spec.clickSelectors) ? spec.clickSelectors : [];

  for (let f = 0; f < totalFrames; f++) {
    const ratio = f / Math.max(1, totalFrames - 1);

    // Execute scheduled clicks
    for (let i = 0; i < clicks.length; i++) {
      if (!clicked.has(i) && ratio >= (clicks[i].atRatio ?? 0.3)) {
        clicked.add(i);
        await page.click(clicks[i].selector).catch(() => {});
      }
    }

    // Smooth scroll between startRatio (default 0.08) and endRatio (default 0.55 if sliders exist, else 0.88)
    const scrollStartR = spec.scrollStartRatio ?? 0.08;
    const scrollEndR = spec.scrollEndRatio ?? (sliders.length > 0 ? 0.55 : 0.88);
    if (ratio <= scrollStartR) {
      await page.evaluate((y) => window.scrollTo(0, y), startY);
    } else if (ratio <= scrollEndR) {
      const sp = easeInOutCubic((ratio - scrollStartR) / Math.max(0.01, scrollEndR - scrollStartR));
      await page.evaluate((y) => window.scrollTo(0, y), startY + (endY - startY) * sp);
    } else {
      await page.evaluate((y) => window.scrollTo(0, y), endY);
    }

    // Execute live slider drags
    for (const sl of sliders) {
      const r0 = sl.startRatio ?? 0.56;
      const r1 = sl.endRatio ?? 0.92;
      if (ratio >= r0 && ratio <= r1) {
        const sp = easeInOutCubic((ratio - r0) / Math.max(0.01, r1 - r0));
        let val = sl.from + (sl.to - sl.from) * sp;
        if (sl.step) val = Math.round(val / sl.step) * sl.step;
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

    const jpg = path.join(tmpDir, `f_${String(f).padStart(5, '0')}.jpg`);
    await page.screenshot({ path: jpg, type: 'jpeg', quality: 92 });
  }

  await context.close();
  context = null;
  await browser.close();
  browser = null;

  fs.mkdirSync(path.dirname(outMp4), { recursive: true });
  execFileSync(FFMPEG_PATH, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-framerate', String(fps),
    '-i', path.join(tmpDir, 'f_%05d.jpg'),
    '-vf', `scale=trunc(${width}/2)*2:trunc(${height}/2)*2:flags=lanczos`,
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    outMp4,
  ]);

  console.log(`Captured 60fps stream (${totalFrames} frames -> ${outMp4})`);
} finally {
  if (context) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
