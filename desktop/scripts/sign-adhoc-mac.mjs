#!/usr/bin/env node
/**
 * Apply local inside-out ad-hoc code signature on macOS arm64 builds when `identity: null` is used,
 * so Apple Silicon AMFI launches `Video Studio.app` cleanly without Code Signature Invalid kills.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { signMacAppAdhoc } from './after-pack-sign.mjs';

if (process.platform !== 'darwin') {
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appPath = path.resolve(__dirname, '../release/mac-arm64/Video Studio.app');
if (!fs.existsSync(appPath)) {
  console.error(`[sign-adhoc] App bundle not found: ${appPath}`);
  process.exit(1);
}

signMacAppAdhoc(appPath);
