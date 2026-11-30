#!/usr/bin/env node
/**
 * Real Headless Chromium Pixel-Level Still-Frame Smoke Suite (`renderStill`)
 *
 * Bundles `runtime/src/index.ts` once via `@remotion/bundler`, opens a single warm
 * Chromium instance via `@remotion/renderer`, mounts all 40 primitive JSON examples
 * parsed live from `references/primitives-catalog.md` into `Studio16x9`, and renders
 * real PNG pixel buffers at mid-beat (`frame = i * 60 + 28`, `960x540`) to verify:
 *  - Zero browser `pageerror` / CSS / SVG / font / `delayRender` failures
 *  - Valid PNG header & exact `960x540` IHDR dimensions
 *  - Non-blank visual complexity (`> 3.5 KB` compressed PNG per primitive)
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(RUNTIME_DIR, '..');
const require = createRequire(path.join(RUNTIME_DIR, 'package.json'));

const { bundle } = require('@remotion/bundler');
const { openBrowser, selectComposition, renderStill } = require('@remotion/renderer');

function whichSync(binName) {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    const out = execFileSync(cmd, [binName], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return out.split(/\r?\n/)[0] || '';
  } catch {
    return '';
  }
}

function detectChromeExecutable() {
  if (process.env.VSTUDIO_CHROME_PATH) return process.env.VSTUDIO_CHROME_PATH;
  const localCfgPath = process.env.VSTUDIO_CONFIG || path.join(REPO_ROOT, '.vstudio.local.json');
  try {
    if (fs.existsSync(localCfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(localCfgPath, 'utf-8'));
      if (cfg.chrome_path && fs.existsSync(cfg.chrome_path)) return cfg.chrome_path;
    }
  } catch {
    // ignore optional config read failure
  }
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
  ];
  return candidates.find((p) => fs.existsSync(p)) || undefined;
}

function parseCatalogExamples() {
  const md = fs.readFileSync(path.join(REPO_ROOT, 'references/primitives-catalog.md'), 'utf-8');
  const examples = [];
  const lines = md.split(/\r?\n/);
  let currentPrimitive = null;
  let inJson = false;
  let jsonBuf = [];

  for (const line of lines) {
    const hMatch = line.match(/^###\s+.*?`([a-z0-9_]+)`/);
    if (hMatch) {
      currentPrimitive = hMatch[1];
      inJson = false;
      jsonBuf = [];
      continue;
    }
    if (currentPrimitive && line.trim().startsWith('```json')) {
      inJson = true;
      jsonBuf = [];
      continue;
    }
    if (inJson && line.trim().startsWith('```')) {
      inJson = false;
      const rawTxt = jsonBuf.join('\n').trim();
      const parsed = JSON.parse(rawTxt.startsWith('{') ? rawTxt : `{\n${rawTxt}\n}`);
      const cleanData = { ...(parsed.data || {}) };
      // Mirror exporter.py's missing-asset placeholder fallback so catalog mock paths don't block delayRender()
      for (const mediaKey of ['videoFile', 'imageFile', 'avatarFile']) {
        if (cleanData[mediaKey] && !/^https?:\/\//i.test(cleanData[mediaKey])) {
          if (mediaKey !== 'avatarFile' && !cleanData.placeholderLabel) {
            cleanData.placeholderLabel = path.basename(String(cleanData[mediaKey]));
          }
          cleanData[mediaKey] = '';
        }
      }
      examples.push({ primitive: currentPrimitive, data: cleanData });
      currentPrimitive = null;
      continue;
    }
    if (inJson) jsonBuf.push(line);
  }
  return examples;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('Real Chromium renderStill Pixel Smoke Suite across all 40 Catalog Primitives', async () => {
  const examples = parseCatalogExamples();
  assert.equal(examples.length, 40, `Expected 40 catalog examples, got ${examples.length}`);

  const fps = 30;
  const sceneSec = 2.0;
  const framesPerScene = fps * sceneSec; // 60 frames

  const scenes = examples.map((ex, i) => {
    const start = i * sceneSec;
    const end = start + sceneSec;
    return {
      id: `still_${ex.primitive}`,
      primitive: ex.primitive,
      start,
      end,
      duration: sceneSec,
      clauses: [
        {
          sceneId: `still_${ex.primitive}`,
          clauseIndex: 0,
          displayText: `第 ${i + 1} 号原语真实浏览器像素验收`,
          ttsText: `第 ${i + 1} 号原语真实浏览器像素验收。`,
          start: start + 0.05,
          end: start + 0.95,
          chars: [],
        },
        {
          sceneId: `still_${ex.primitive}`,
          clauseIndex: 1,
          displayText: '验证字体排版与矢量图层合成',
          ttsText: '验证字体排版与矢量图层合成。',
          start: start + 1.0,
          end: end - 0.05,
          chars: [],
        },
      ],
      data: ex.data,
    };
  });

  const totalDurationSec = examples.length * sceneSec;
  const inputProps = {
    payload: {
      fps,
      chapterIndex: 1,
      totalChapters: 2,
      chapterTitle: 'Chromium Pixel Smoke',
      chapterStartOffsetSec: 0,
      chapterDurationSec: totalDurationSec,
      globalTotalDurationSec: totalDurationSec * 2,
      chapterFlexWeights: [500, 500],
      audioFile: '',
      showWaveform: true,
      subtitleFontSize: 56,
      scenes,
      captions: scenes.flatMap((s) => s.clauses),
    },
  };

  const tmpBundleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vstudio_still_smoke_'));
  const browserExecutable = detectChromeExecutable();
  let browser = null;

  try {
    const serveUrl = await bundle({
      entryPoint: path.join(RUNTIME_DIR, 'src/index.ts'),
      outDir: tmpBundleDir,
      onProgress: () => {},
    });

    browser = await openBrowser('chrome', {
      ...(browserExecutable ? { browserExecutable } : {}),
    });

    const composition = await selectComposition({
      serveUrl,
      id: 'Studio16x9',
      inputProps,
      puppeteerInstance: browser,
      ...(browserExecutable ? { browserExecutable } : {}),
    });

    assert.equal(composition.width, 1920);
    assert.equal(composition.height, 1080);
    assert.equal(composition.durationInFrames, examples.length * framesPerScene);

    for (let i = 0; i < examples.length; i++) {
      const { primitive } = examples[i];
      const targetFrame = i * framesPerScene + 28; // Mid-scene beat after entrance springs settle
      const res = await renderStill({
        composition,
        serveUrl,
        inputProps,
        frame: targetFrame,
        imageFormat: 'png',
        scale: 0.5, // 960x540 crisp smoke verification
        puppeteerInstance: browser,
        ...(browserExecutable ? { browserExecutable } : {}),
      });

      const buf = res.buffer;
      assert.ok(Buffer.isBuffer(buf), `${primitive}: expected PNG Buffer from renderStill`);
      assert.ok(
        buf.subarray(0, 8).equals(PNG_MAGIC),
        `${primitive}: output missing valid PNG signature`
      );
      const pngWidth = buf.readUInt32BE(16);
      const pngHeight = buf.readUInt32BE(20);
      assert.equal(pngWidth, 960, `${primitive}: expected 960px width at scale=0.5`);
      assert.equal(pngHeight, 540, `${primitive}: expected 540px height at scale=0.5`);
      assert.ok(
        buf.length > 3500,
        `${primitive}: PNG suspiciously small (${buf.length} bytes) — likely blank frame!`
      );
    }
  } finally {
    if (browser) {
      await browser.close({ silent: true }).catch(() => {});
    }
    fs.rmSync(tmpBundleDir, { recursive: true, force: true });
  }
});
