#!/usr/bin/env node
/**
 * Shared isolated headless browser resolver for Node scripts (`capture_web.mjs`, `smoke-render-still.mjs`).
 *
 * Prevents macOS LaunchServices Bundle ID (`com.google.Chrome`) collisions that block Dock/Spotlight
 * launches of daily Google Chrome whenever video-studio runs headless renders or web captures.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const MACOS_STABLE_CHROME_SUFFIX = '/google chrome.app/contents/macos/google chrome';

export function isMacOsStableChromePath(filePath) {
  if (!filePath) return false;
  const norm = String(filePath).trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return norm.endsWith(MACOS_STABLE_CHROME_SUFFIX);
}

export function warnMacStableChrome(contextLabel, executablePath) {
  console.warn(
    `[Browser Warn] ${contextLabel} is using macOS Google Chrome.app (${executablePath}). ` +
      'Running stable Chrome headless registers a BackgroundOnly com.google.Chrome instance in LaunchServices, ' +
      'which can block opening Chrome from Dock/Spotlight while running. ' +
      'Unset VSTUDIO_CHROME_PATH / VSTUDIO_CAPTURE_BROWSER (or install chrome-headless-shell / Playwright Chromium) to stay isolated.'
  );
}

export function whichSync(binName, platform = process.platform) {
  const cmd = platform === 'win32' ? 'where' : 'which';
  try {
    const out = execFileSync(cmd, [binName], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return out.split(/\r?\n/)[0] || '';
  } catch {
    return '';
  }
}

function compareNaturalDesc(a, b) {
  const tokA = String(a).split(/(\d+)/);
  const tokB = String(b).split(/(\d+)/);
  const len = Math.max(tokA.length, tokB.length);
  for (let i = 0; i < len; i++) {
    const sa = tokA[i] ?? '';
    const sb = tokB[i] ?? '';
    if (sa === sb) continue;
    const na = /^\d+$/.test(sa) ? Number(sa) : null;
    const nb = /^\d+$/.test(sb) ? Number(sb) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return nb - na;
    } else {
      const cmp = sb.localeCompare(sa);
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

function findFirstFileRecursive(baseDir, targetNames, maxDepth = 6) {
  if (!baseDir || !fs.existsSync(baseDir)) return '';
  const targetSet = new Set(targetNames);
  const matches = [];

  function walk(curDir, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(curDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      const full = path.join(curDir, ent.name);
      if (ent.isFile() || ent.isSymbolicLink()) {
        if (targetSet.has(ent.name)) {
          try {
            if (fs.statSync(full).isFile()) {
              matches.push(full);
            }
          } catch {
            // ignore broken symlink
          }
        }
      } else if (ent.isDirectory()) {
        walk(full, depth + 1);
      }
    }
  }

  walk(baseDir, 0);
  if (matches.length === 0) return '';
  for (const name of targetNames) {
    const hit = matches.find((m) => path.basename(m) === name);
    if (hit) return hit;
  }
  return matches[0];
}

function getRemotionCacheRoots({ runtimeDir, repoRoot }) {
  const raw = [
    runtimeDir ? path.join(runtimeDir, 'node_modules', '.remotion') : '',
    repoRoot ? path.join(repoRoot, '.remotion') : '',
    runtimeDir ? path.join(runtimeDir, '.remotion') : '',
  ].filter(Boolean);
  return [...new Set(raw.map((p) => path.resolve(p)))];
}

export function detectRemotionHeadlessShell({ runtimeDir, repoRoot }) {
  const targets = ['chrome-headless-shell', 'chrome-headless-shell.exe', 'headless_shell'];
  for (const root of getRemotionCacheRoots({ runtimeDir, repoRoot })) {
    const found = findFirstFileRecursive(path.join(root, 'chrome-headless-shell'), targets, 5);
    if (found) return found;
  }
  return '';
}

export function detectRemotionChromeForTesting({ runtimeDir, repoRoot }) {
  const targets = ['Google Chrome for Testing', 'chrome', 'chrome.exe'];
  for (const root of getRemotionCacheRoots({ runtimeDir, repoRoot })) {
    const found = findFirstFileRecursive(path.join(root, 'chrome-for-testing'), targets, 6);
    if (found) return found;
  }
  return '';
}

function getPlaywrightCacheDirs({ platform = process.platform, env = process.env, homeDir = os.homedir() }) {
  const envDir = String(env.PLAYWRIGHT_BROWSERS_PATH || '').trim();
  if (envDir && envDir !== '0') {
    return [path.resolve(envDir.replace(/^~(?=\/|$)/, homeDir))];
  }
  if (platform === 'darwin') {
    return [path.join(homeDir, 'Library', 'Caches', 'ms-playwright')];
  }
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
    return [path.join(localAppData, 'ms-playwright')];
  }
  return [path.join(homeDir, '.cache', 'ms-playwright')];
}

export function detectPlaywrightChromium({
  platform = process.platform,
  env = process.env,
  homeDir = os.homedir(),
  playwrightExecutablePath = '',
} = {}) {
  const cacheDirs = getPlaywrightCacheDirs({ platform, env, homeDir });

  // 1. Prefer Playwright's lightweight chromium_headless_shell (zero .app bundle / Bundle ID)
  for (const cacheDir of cacheDirs) {
    if (!fs.existsSync(cacheDir)) continue;
    let entries;
    try {
      entries = fs.readdirSync(cacheDir, { withFileTypes: true });
    } catch {
      continue;
    }
    const hsDirs = entries
      .filter((e) => e.isDirectory() && e.name.startsWith('chromium_headless_shell-'))
      .map((e) => e.name)
      .sort(compareNaturalDesc);
    for (const dirName of hsDirs) {
      const hit = findFirstFileRecursive(
        path.join(cacheDir, dirName),
        ['chrome-headless-shell', 'headless_shell', 'chrome-headless-shell.exe', 'headless_shell.exe'],
        5
      );
      if (hit) return hit;
    }
  }

  // 2. Exact Playwright-matched chromium executablePath (Google Chrome for Testing)
  if (playwrightExecutablePath && fs.existsSync(playwrightExecutablePath)) {
    return playwrightExecutablePath;
  }

  // 3. Any installed Playwright chromium-<rev> in cache
  for (const cacheDir of cacheDirs) {
    if (!fs.existsSync(cacheDir)) continue;
    let entries;
    try {
      entries = fs.readdirSync(cacheDir, { withFileTypes: true });
    } catch {
      continue;
    }
    const crDirs = entries
      .filter((e) => e.isDirectory() && e.name.startsWith('chromium-'))
      .map((e) => e.name)
      .sort(compareNaturalDesc);
    for (const dirName of crDirs) {
      const hit = findFirstFileRecursive(
        path.join(cacheDir, dirName),
        ['Google Chrome for Testing', 'Chromium', 'chrome', 'chrome.exe'],
        6
      );
      if (hit) return hit;
    }
  }

  return '';
}

function getMacIsolatedAppCandidates(homeDir = os.homedir()) {
  const homeApps = path.join(homeDir, 'Applications');
  return [
    '/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    path.join(homeApps, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
    '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    path.join(homeApps, 'Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary'),
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    path.join(homeApps, 'Chromium.app/Contents/MacOS/Chromium'),
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ];
}

function getMacStableChromeCandidates(homeDir = os.homedir()) {
  const homeApps = path.join(homeDir, 'Applications');
  return [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    path.join(homeApps, 'Google Chrome.app/Contents/MacOS/Google Chrome'),
  ];
}

function firstExisting(paths, existsFn = fs.existsSync) {
  for (const p of paths) {
    try {
      if (p && existsFn(p)) return p;
    } catch {
      // ignore
    }
  }
  return '';
}

export function detectSystemChrome({
  platform = process.platform,
  homeDir = os.homedir(),
  whichFn = (bin) => whichSync(bin, platform),
  existsFn = fs.existsSync,
} = {}) {
  if (platform === 'darwin') {
    const macHit = firstExisting(
      [...getMacStableChromeCandidates(homeDir), ...getMacIsolatedAppCandidates(homeDir)],
      existsFn
    );
    if (macHit) return macHit;
  }
  for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'msedge']) {
    const found = whichFn(bin);
    if (found) return found;
  }
  return firstExisting(
    [
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ],
    existsFn
  );
}

export function resolveCaptureBrowser({
  localCfg = {},
  explicitBrowser = '',
  runtimeDir,
  repoRoot,
  platform = process.platform,
  env = process.env,
  homeDir = os.homedir(),
  playwrightExecutablePath = '',
  whichFn = (bin) => whichSync(bin, platform),
  existsFn = fs.existsSync,
} = {}) {
  const rawExplicit =
    explicitBrowser || env.VSTUDIO_CAPTURE_BROWSER || env.VSTUDIO_CHROME_PATH || localCfg?.chrome_path || '';
  const trimmed = String(rawExplicit).trim();
  const low = trimmed.toLowerCase();

  if (trimmed) {
    if (low === 'chrome' || low === 'system' || low === 'google-chrome') {
      const sysChrome = detectSystemChrome({ platform, homeDir, whichFn, existsFn });
      return {
        executablePath: sysChrome,
        label: 'chrome-system',
        source: 'explicit-system',
        isMacStableChrome: platform === 'darwin' && isMacOsStableChromePath(sysChrome),
        needsEnsureRemotion: false,
      };
    }
    if (low !== 'auto' && low !== 'headless-shell' && low !== 'headless') {
      return {
        executablePath: trimmed,
        label: 'chrome-custom',
        source: 'explicit-path',
        isMacStableChrome: platform === 'darwin' && isMacOsStableChromePath(trimmed),
        needsEnsureRemotion: false,
      };
    }
  }

  const forceHeadlessShell = low === 'headless-shell' || low === 'headless';

  if (forceHeadlessShell) {
    const remotionHs = detectRemotionHeadlessShell({ runtimeDir, repoRoot });
    if (remotionHs) {
      return {
        executablePath: remotionHs,
        label: 'chrome-headless-shell',
        source: 'remotion-headless-shell',
        isMacStableChrome: false,
        needsEnsureRemotion: false,
      };
    }
    const pw = detectPlaywrightChromium({ platform, env, homeDir, playwrightExecutablePath });
    if (pw) {
      return {
        executablePath: pw,
        label: 'playwright-chromium',
        source: 'playwright',
        isMacStableChrome: false,
        needsEnsureRemotion: false,
      };
    }
    return {
      executablePath: '',
      label: 'chrome-headless-shell',
      source: 'ensure-remotion',
      isMacStableChrome: false,
      needsEnsureRemotion: true,
    };
  }

  // 1. Playwright-managed standalone browser (100% CDP version-matched when installed)
  const pw = detectPlaywrightChromium({ platform, env, homeDir, playwrightExecutablePath });
  if (pw) {
    return {
      executablePath: pw,
      label: 'playwright-chromium',
      source: 'playwright',
      isMacStableChrome: false,
      needsEnsureRemotion: false,
    };
  }

  // 2. Remotion-managed standalone chrome-headless-shell (zero bundle ID conflict, already installed by Remotion)
  const remotionHs = detectRemotionHeadlessShell({ runtimeDir, repoRoot });
  if (remotionHs) {
    return {
      executablePath: remotionHs,
      label: 'chrome-headless-shell',
      source: 'remotion-headless-shell',
      isMacStableChrome: false,
      needsEnsureRemotion: false,
    };
  }

  // 3. Remotion chrome-for-testing if cached
  const remotionCft = detectRemotionChromeForTesting({ runtimeDir, repoRoot });
  if (remotionCft) {
    return {
      executablePath: remotionCft,
      label: 'chrome-for-testing',
      source: 'remotion-cft',
      isMacStableChrome: false,
      needsEnsureRemotion: false,
    };
  }

  // 4. macOS standalone apps without com.google.Chrome bundle ID
  if (platform === 'darwin') {
    const macIsolated = firstExisting(getMacIsolatedAppCandidates(homeDir), existsFn);
    if (macIsolated) {
      return {
        executablePath: macIsolated,
        label: 'chromium-isolated',
        source: 'macos-isolated-app',
        isMacStableChrome: false,
        needsEnsureRemotion: false,
      };
    }
    for (const bin of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'msedge']) {
      const found = whichFn(bin);
      if (found && !isMacOsStableChromePath(found)) {
        return {
          executablePath: found,
          label: 'chromium-path',
          source: 'path',
          isMacStableChrome: false,
          needsEnsureRemotion: false,
        };
      }
    }
    // No isolated browser found yet on macOS: prefer auto-ensuring Remotion chrome-headless-shell;
    // keep stable Google Chrome.app strictly as last-resort offline fallback with explicit warning.
    const stableFallback = firstExisting(getMacStableChromeCandidates(homeDir), existsFn);
    return {
      executablePath: stableFallback,
      label: stableFallback ? 'chrome-system-fallback' : '',
      source: stableFallback ? 'macos-stable-fallback' : 'none',
      isMacStableChrome: Boolean(stableFallback),
      needsEnsureRemotion: true,
    };
  }

  // 5. Linux / Windows system browser
  const sysChrome = detectSystemChrome({ platform, homeDir, whichFn, existsFn });
  return {
    executablePath: sysChrome,
    label: sysChrome ? 'chrome-system' : '',
    source: sysChrome ? 'system' : 'none',
    isMacStableChrome: false,
    needsEnsureRemotion: !sysChrome,
  };
}

export function resolveRemotionStillBrowser({
  localCfg = {},
  explicitBrowser = '',
  explicitGl = undefined,
  runtimeDir,
  repoRoot,
  platform = process.platform,
  env = process.env,
  homeDir = os.homedir(),
  whichFn = (bin) => whichSync(bin, platform),
  existsFn = fs.existsSync,
} = {}) {
  const rawGl = explicitGl !== undefined ? explicitGl : env.VSTUDIO_RENDER_GL ?? localCfg?.render_gl;
  let gl;
  if (rawGl !== undefined && rawGl !== null) {
    const g = String(rawGl).trim().toLowerCase();
    gl = g === '' || g === 'default' || g === 'none' || g === 'auto' ? null : g;
  } else {
    gl = platform === 'darwin' ? 'angle' : null;
  }

  const rawBrowser =
    explicitBrowser || env.VSTUDIO_RENDER_BROWSER || env.VSTUDIO_CHROME_PATH || localCfg?.chrome_path || '';
  const trimmed = String(rawBrowser).trim();
  const low = trimmed.toLowerCase();
  let forceHeadlessShell = false;

  if (trimmed) {
    if (low === 'chrome' || low === 'system' || low === 'google-chrome') {
      const sysChrome = detectSystemChrome({ platform, homeDir, whichFn, existsFn });
      return {
        browserExecutable: sysChrome || undefined,
        gl,
        label: 'chrome-system',
        isMacStableChrome: platform === 'darwin' && isMacOsStableChromePath(sysChrome),
      };
    }
    if (low === 'headless-shell' || low === 'headless') {
      forceHeadlessShell = true;
    } else if (low !== 'auto') {
      return {
        browserExecutable: trimmed,
        gl,
        label: 'chrome-custom',
        isMacStableChrome: platform === 'darwin' && isMacOsStableChromePath(trimmed),
      };
    }
  }

  const hsPath = detectRemotionHeadlessShell({ runtimeDir, repoRoot });
  if (hsPath) {
    const runtimeRemotionDir = path.resolve(runtimeDir, 'node_modules', '.remotion');
    const resolvedHs = path.resolve(hsPath);
    const inRuntimeDefault =
      resolvedHs === runtimeRemotionDir || resolvedHs.startsWith(runtimeRemotionDir + path.sep);
    return {
      browserExecutable: inRuntimeDefault ? undefined : hsPath,
      gl,
      label: 'chrome-headless-shell',
      isMacStableChrome: false,
    };
  }

  if (forceHeadlessShell || platform === 'darwin') {
    return {
      browserExecutable: undefined,
      gl,
      label: 'chrome-headless-shell',
      isMacStableChrome: false,
    };
  }

  const sysChrome = detectSystemChrome({ platform, homeDir, whichFn, existsFn });
  if (sysChrome) {
    return {
      browserExecutable: sysChrome,
      gl,
      label: 'chrome-system',
      isMacStableChrome: false,
    };
  }
  return {
    browserExecutable: undefined,
    gl,
    label: 'chrome-headless-shell',
    isMacStableChrome: false,
  };
}

export async function ensureRemotionHeadlessShell({ runtimeDir, requireFromRuntime, logLevel = 'info' }) {
  const prevCwd = process.cwd();
  try {
    process.chdir(runtimeDir);
    const { ensureBrowser } = requireFromRuntime('@remotion/renderer');
    const status = await ensureBrowser({ chromeMode: 'headless-shell', logLevel });
    if (status && status.path && fs.existsSync(status.path)) {
      return status.path;
    }
    return detectRemotionHeadlessShell({ runtimeDir, repoRoot: path.resolve(runtimeDir, '..') });
  } finally {
    try {
      process.chdir(prevCwd);
    } catch {
      // ignore cwd restore failure
    }
  }
}
