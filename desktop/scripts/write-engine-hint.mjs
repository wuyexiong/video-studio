#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const distDir = path.resolve(__dirname, '../dist');
fs.mkdirSync(distDir, { recursive: true });

// If building inside `.worktrees/<name>`, point packaged app at the worktree root while developing,
// or let user override via VSTUDIO_ENGINE_ROOT / menu.
const portable = process.argv.includes('--portable');
const targetRoot = process.env.VSTUDIO_BUILD_ENGINE_ROOT || (portable ? null : repoRoot);
fs.writeFileSync(
  path.join(distDir, 'engine_default.json'),
  JSON.stringify({ engineRoot: targetRoot }, null, 2) + '\n',
  'utf-8'
);
console.log(`[engine-hint] Embedded default engine root: ${targetRoot || '(portable)'}`);
