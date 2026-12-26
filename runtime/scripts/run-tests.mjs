#!/usr/bin/env node
/**
 * Modular Zero-Network Closed-Loop Test Runner for `video-studio` Remotion Runtime.
 *
 * Flags:
 *   --suite=primitives|review|browser|nle   Run only the matching domain suite(s)
 *   --quiet                                 Print a single summary line when 100% green
 *   --dump-schema-keys                      Dump Zod top-level keys JSON for parity check
 */
import nodeTest from 'node:test';
import { runtime } from './tests/harness.mjs';
import { registerPrimitivesTests } from './tests/primitives.suite.mjs';
import { registerReviewAndOverlayTests } from './tests/reviewAndOverlay.suite.mjs';
import { registerBrowserResolverTests } from './tests/browserResolver.suite.mjs';
import { registerNleTimelineTests } from './tests/nleTimeline.suite.mjs';

if (process.argv.includes('--dump-schema-keys')) {
  process.stdout.write(JSON.stringify(runtime.getAllowedTopLevelKeysByPrimitive(), null, 2));
  process.exit(0);
}

const suiteArg = process.argv.find((a) => a.startsWith('--suite='))?.split('=')[1] || 'all';
const quiet = process.argv.includes('--quiet');

const SUITES = {
  primitives: registerPrimitivesTests,
  review: registerReviewAndOverlayTests,
  browser: registerBrowserResolverTests,
  nle: registerNleTimelineTests,
};

const selectedNames =
  suiteArg === 'all'
    ? Object.keys(SUITES)
    : suiteArg.split(',').map((s) => s.trim()).filter((s) => SUITES[s]);

if (selectedNames.length === 0) {
  process.stderr.write(`Unknown --suite=${suiteArg}. Valid suites: ${Object.keys(SUITES).join(', ')}\n`);
  process.exit(2);
}

if (quiet) {
  const cases = [];
  const collector = (name, fn) => cases.push({ name, fn });
  for (const s of selectedNames) SUITES[s](collector);
  const t0 = performance.now();
  let failed = 0;
  for (const c of cases) {
    try {
      await c.fn();
    } catch (err) {
      failed += 1;
      process.stderr.write(`FAIL: ${c.name}\n${err?.stack || err}\n`);
    }
  }
  const ms = Math.round(performance.now() - t0);
  if (failed > 0) {
    process.stderr.write(`FAILED · ${failed}/${cases.length} runtime test(s) failed (${ms}ms)\n`);
    process.exit(1);
  }
  process.stdout.write(`OK · ${cases.length}/${cases.length} runtime tests passed [${selectedNames.join(',')}] (${ms}ms)\n`);
} else {
  for (const s of selectedNames) SUITES[s](nodeTest);
}
