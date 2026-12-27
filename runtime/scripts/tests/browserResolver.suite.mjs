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
import {
  computeX265Pools,
  createRenderFfmpegOverride,
  normalizeVideoCodec,
  prepareSystemFfmpegBinariesDir,
  resolveEncoderPreset,
} from '../ffmpeg-override.mjs';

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

  test('Render FFmpeg override applies accurate BT.601->BT.709 conversion for H.264/H.265 and protects copy stitcher', () => {
    assert.equal(normalizeVideoCodec('hevc'), 'h265');
    assert.equal(normalizeVideoCodec('avc'), 'h264');
    assert.equal(normalizeVideoCodec(undefined), 'h265');
    assert.equal(resolveEncoderPreset(null, 'h264'), 'medium');
    assert.equal(resolveEncoderPreset(null, 'h265'), 'fast');

    // 1. H.264 Tier A software pre-stitcher
    const h264Override = createRenderFfmpegOverride({ codec: 'h264', preset: 'medium', imageFormat: 'jpeg', colorSpace: 'bt709' });
    const h264In = ['-r', '60', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '19', '-y', '/tmp/pre.mp4'];
    const h264Out = h264Override({ type: 'pre-stitcher', args: h264In });
    assert.ok(h264Out.includes('zscale=matrixin=470bg:rangein=full:matrix=709:range=limited,format=yuv420p'));
    assert.ok(h264Out.includes('colorprim=bt709:transfer=bt709:colormatrix=bt709:fullrange=off'));
    assert.ok(h264Out.includes('-colorspace') && h264Out.includes('bt709'));
    assert.ok(!h264Out.includes('hvc1'));

    // 2. H.265 software pre-stitcher injects -preset, no-sao=1 BT.709 x265-params, and -tag:v hvc1
    const h265Override = createRenderFfmpegOverride({ codec: 'h265', preset: 'fast', imageFormat: 'jpeg', colorSpace: 'bt709' });
    const h265In = ['-r', '60', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-i', '-', '-c:v', 'libx265', '-pix_fmt', 'yuv420p', '-crf', '20', '-y', '/tmp/pre.mp4'];
    const h265Out = h265Override({ type: 'pre-stitcher', args: h265In });
    assert.equal(h265Out[h265Out.indexOf('-preset') + 1], 'fast');
    assert.equal(h265Out[h265Out.indexOf('-tag:v') + 1], 'hvc1');
    const x265p = h265Out[h265Out.indexOf('-x265-params') + 1];
    assert.ok(x265p.includes('no-sao=1') && x265p.includes('colormatrix=bt709') && x265p.includes('range=limited'));

    // 3. Stream-copy stitcher pass MUST NOT add -vf or encoder params, and adds hvc1 + faststart for h265
    const copyIn = ['-i', '/tmp/pre.mp4', '-an', '-c:v', 'copy', '-map_metadata', '-1', '-y', '/tmp/out.mp4'];
    const h265Copy = h265Override({ type: 'stitcher', args: copyIn });
    assert.ok(!h265Copy.includes('-vf'));
    assert.ok(!h265Copy.includes('-x265-params'));
    assert.equal(h265Copy[h265Copy.indexOf('-tag:v') + 1], 'hvc1');
    assert.equal(h265Copy[h265Copy.indexOf('-movflags') + 1], 'faststart');

    const h264Copy = h264Override({ type: 'stitcher', args: copyIn });
    assert.deepEqual(h264Copy, copyIn);

    // 4. Apple VideoToolbox HEVC hardware encoder adds BT.709 + hvc1 without x265-params or preset
    const vtIn = ['-r', '60', '-vcodec', 'mjpeg', '-i', '-', '-c:v', 'hevc_videotoolbox', '-b:v', '16M', '-y', '/tmp/vt.mp4'];
    const vtOut = h265Override({ type: 'pre-stitcher', args: vtIn });
    assert.equal(vtOut[vtOut.indexOf('-tag:v') + 1], 'hvc1');
    assert.ok(!vtOut.includes('-x265-params'));
    assert.ok(!vtOut.includes('-preset'));
    assert.ok(vtOut.includes('zscale=matrixin=470bg:rangein=full:matrix=709:range=limited,format=yuv420p'));

    // 5. System SIMD FFmpeg without zscale falls back to accurate scale filter + x265 pools cap
    assert.equal(computeX265Pools(2, 18), 9);
    assert.equal(computeX265Pools(1, 18), null);
    const sysH265Ov = createRenderFfmpegOverride({
      codec: 'h265',
      preset: 'fast',
      imageFormat: 'jpeg',
      colorSpace: 'bt709',
      useZscale: false,
      x265Pools: 9,
    });
    const sysOut = sysH265Ov({ type: 'pre-stitcher', args: h265In });
    assert.ok(sysOut.includes('scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p'));
    assert.ok(sysOut[sysOut.indexOf('-x265-params') + 1].includes('pools=9'));

    // 6. System SIMD FFmpeg binariesDirectory shim isolates DYLD_LIBRARY_PATH while preserving Remotion compositor
    const tmpShim = fs.mkdtempSync(path.join(os.tmpdir(), 'vstudio_shim_test_'));
    try {
      const fakeBin = path.join(tmpShim, 'bin');
      const fakeComp = path.join(tmpShim, 'compositor');
      const fakeCache = path.join(tmpShim, 'cache');
      fs.mkdirSync(fakeBin, { recursive: true });
      fs.mkdirSync(fakeComp, { recursive: true });
      const fakeFfmpeg = path.join(fakeBin, 'ffmpeg');
      const fakeFfprobe = path.join(fakeBin, 'ffprobe');
      fs.writeFileSync(fakeFfmpeg, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      fs.writeFileSync(fakeFfprobe, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      fs.writeFileSync(path.join(fakeComp, 'remotion'), 'comp', { mode: 0o755 });
      fs.writeFileSync(path.join(fakeComp, 'libavcodec.dylib'), 'dylib');

      const shim = prepareSystemFfmpegBinariesDir({
        runtimeDir: tmpShim,
        ffmpegBin: fakeFfmpeg,
        cacheRoot: fakeCache,
        compositorDirOverride: fakeComp,
        probeFn: () => ({ ok: true, hasLibx265: true, hasSimd: true, hasZscale: false, reason: 'ok' }),
      });
      assert.equal(shim.active, true);
      assert.equal(shim.hasZscale, false);
      assert.ok(fs.existsSync(path.join(shim.binariesDirectory, 'remotion')));
      assert.ok(fs.existsSync(path.join(shim.binariesDirectory, 'libavcodec.dylib')));
      const ffShimTxt = fs.readFileSync(path.join(shim.binariesDirectory, 'ffmpeg'), 'utf8');
      assert.ok(ffShimTxt.includes('unset DYLD_LIBRARY_PATH'));
      assert.ok(ffShimTxt.includes(fakeFfmpeg));

      // Rejects [noasm] builds cleanly (falls back to Remotion bundled ffmpeg)
      const noasm = prepareSystemFfmpegBinariesDir({
        runtimeDir: tmpShim,
        ffmpegBin: fakeFfmpeg,
        cacheRoot: fakeCache,
        compositorDirOverride: fakeComp,
        probeFn: () => ({ ok: true, hasLibx265: true, hasSimd: false, hasZscale: false, reason: 'ok' }),
      });
      assert.equal(noasm.active, false);
    } finally {
      fs.rmSync(tmpShim, { recursive: true, force: true });
    }
  });
}
