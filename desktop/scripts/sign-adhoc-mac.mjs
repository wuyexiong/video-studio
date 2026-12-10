#!/usr/bin/env node
/**
 * Apply local ad-hoc code signature on macOS arm64 builds when `identity: null` is used,
 * so Apple Silicon AMFI launches `Video Studio.app` cleanly without Code Signature Invalid kills.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin') {
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appPath = path.resolve(__dirname, '../release/mac-arm64/Video Studio.app');
if (!fs.existsSync(appPath)) {
  console.error(`[sign-adhoc] App bundle not found: ${appPath}`);
  process.exit(1);
}

execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
console.log(`[sign-adhoc] Verified ad-hoc signature for ${appPath}`);
