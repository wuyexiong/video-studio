import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectRemotionHeadlessShell,
  isMacOsStableChromePath,
  resolveCaptureBrowser,
  resolveRemotionStillBrowser,
} from '../resolve-browser.mjs';

export function registerBrowserResolverTests(test) {
  test('Isolated macOS headless browser resolver prevents com.google.Chrome LaunchServices collisions', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vstudio_browser_res_'));
    try {
      const repoDir = path.join(tmpRoot, 'repo');
      const rtDir = path.join(repoDir, 'runtime');
      const pwCache = path.join(tmpRoot, 'ms-playwright');
      fs.mkdirSync(rtDir, { recursive: true });
      fs.mkdirSync(pwCache, { recursive: true });

      const macStable = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
      const macCanary = '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary';
      assert.equal(isMacOsStableChromePath(macStable), true);
      assert.equal(isMacOsStableChromePath(macCanary), false);
      assert.equal(isMacOsStableChromePath('/Applications/Chromium.app/Contents/MacOS/Chromium'), false);

      const onlyStable = resolveCaptureBrowser({
        localCfg: {},
        runtimeDir: rtDir,
        repoRoot: repoDir,
        platform: 'darwin',
        env: { PLAYWRIGHT_BROWSERS_PATH: pwCache },
        homeDir: tmpRoot,
        whichFn: () => '',
        existsFn: (p) => p === macStable,
      });
      assert.equal(onlyStable.needsEnsureRemotion, true);
      assert.equal(onlyStable.executablePath, macStable);
      assert.equal(onlyStable.isMacStableChrome, true);
      assert.equal(onlyStable.source, 'macos-stable-fallback');

      const canaryPicked = resolveCaptureBrowser({
        localCfg: {},
        runtimeDir: rtDir,
        repoRoot: repoDir,
        platform: 'darwin',
        env: { PLAYWRIGHT_BROWSERS_PATH: pwCache },
        homeDir: tmpRoot,
        whichFn: () => '',
        existsFn: (p) => p === macStable || p === macCanary,
      });
      assert.equal(canaryPicked.executablePath, macCanary);
      assert.equal(canaryPicked.isMacStableChrome, false);
      assert.equal(canaryPicked.needsEnsureRemotion, false);

      const repoHs = path.join(repoDir, '.remotion', 'chrome-headless-shell', 'mac-arm64', 'chrome-headless-shell');
      fs.mkdirSync(path.dirname(repoHs), { recursive: true });
      fs.writeFileSync(repoHs, '#!/bin/sh\n');
      assert.equal(detectRemotionHeadlessShell({ runtimeDir: rtDir, repoRoot: repoDir }), repoHs);

      const capFromRepoHs = resolveCaptureBrowser({
        localCfg: {},
        runtimeDir: rtDir,
        repoRoot: repoDir,
        platform: 'darwin',
        env: { PLAYWRIGHT_BROWSERS_PATH: pwCache },
        homeDir: tmpRoot,
        whichFn: () => '',
        existsFn: (p) => p === macStable || fs.existsSync(p),
      });
      assert.equal(capFromRepoHs.executablePath, repoHs);
      assert.equal(capFromRepoHs.label, 'chrome-headless-shell');
      assert.equal(capFromRepoHs.isMacStableChrome, false);

      const stillFromRepoHs = resolveRemotionStillBrowser({
        localCfg: {},
        runtimeDir: rtDir,
        repoRoot: repoDir,
        platform: 'darwin',
        env: {},
        homeDir: tmpRoot,
        whichFn: () => '',
        existsFn: (p) => p === macStable,
      });
      assert.equal(stillFromRepoHs.browserExecutable, repoHs);
      assert.equal(stillFromRepoHs.gl, 'angle');
      assert.equal(stillFromRepoHs.isMacStableChrome, false);

      const pwHs = path.join(pwCache, 'chromium_headless_shell-1255', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell');
      fs.mkdirSync(path.dirname(pwHs), { recursive: true });
      fs.writeFileSync(pwHs, '#!/bin/sh\n');
      const capFromPw = resolveCaptureBrowser({
        localCfg: {},
        runtimeDir: rtDir,
        repoRoot: repoDir,
        platform: 'darwin',
        env: { PLAYWRIGHT_BROWSERS_PATH: pwCache },
        homeDir: tmpRoot,
        whichFn: () => '',
        existsFn: (p) => p === macStable || fs.existsSync(p),
      });
      assert.equal(capFromPw.executablePath, pwHs);
      assert.equal(capFromPw.label, 'playwright-chromium');
      assert.equal(capFromPw.isMacStableChrome, false);

      const rtHs = path.join(rtDir, 'node_modules', '.remotion', 'chrome-headless-shell', 'mac-arm64', 'chrome-headless-shell');
      fs.mkdirSync(path.dirname(rtHs), { recursive: true });
      fs.writeFileSync(rtHs, '#!/bin/sh\n');
      const stillFromRtHs = resolveRemotionStillBrowser({
        localCfg: {},
        runtimeDir: rtDir,
        repoRoot: repoDir,
        platform: 'darwin',
        env: {},
        homeDir: tmpRoot,
        whichFn: () => '',
        existsFn: (p) => p === macStable,
      });
      assert.equal(stillFromRtHs.browserExecutable, undefined);
      assert.equal(stillFromRtHs.label, 'chrome-headless-shell');
      assert.equal(stillFromRtHs.isMacStableChrome, false);

      const explicitSystem = resolveCaptureBrowser({
        localCfg: {},
        runtimeDir: rtDir,
        repoRoot: repoDir,
        platform: 'darwin',
        env: { VSTUDIO_CHROME_PATH: 'chrome', PLAYWRIGHT_BROWSERS_PATH: pwCache },
        homeDir: tmpRoot,
        whichFn: () => '',
        existsFn: (p) => p === macStable,
      });
      assert.equal(explicitSystem.executablePath, macStable);
      assert.equal(explicitSystem.label, 'chrome-system');
      assert.equal(explicitSystem.isMacStableChrome, true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
}
