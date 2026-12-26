#!/usr/bin/env node
/**
 * Build the @remotion/player Two-Way Synced Review App bundle into `runtime/.vstudio_review_dist/`
 * using local `esbuild` (<400ms, cached by runtime source hash so repeated launches are instant).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { syncPrimitivesSchema } from './export-primitives-schema.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(RUNTIME_DIR, '..');
const DIST_DIR = path.join(RUNTIME_DIR, '.vstudio_review_dist');
const OUT_JS = path.join(DIST_DIR, 'review_app.js');
const HASH_FILE = path.join(DIST_DIR, 'build.hash');

const require = createRequire(path.join(RUNTIME_DIR, 'package.json'));
const esbuild = require('esbuild');

function computeHash() {
  const h = crypto.createHash('sha256');
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (/\.(ts|tsx|css|json)$/.test(ent.name)) {
        h.update(path.relative(RUNTIME_DIR, full));
        h.update('\0');
        h.update(fs.readFileSync(full));
        h.update('\0');
      }
    }
  };
  walk(path.join(RUNTIME_DIR, 'src'));
  for (const extra of [path.join(RUNTIME_DIR, 'package.json'), path.join(REPO_ROOT, 'resources/design_tokens.json')]) {
    if (fs.existsSync(extra)) {
      h.update(path.relative(REPO_ROOT, extra));
      h.update('\0');
      h.update(fs.readFileSync(extra));
      h.update('\0');
    }
  }
  return h.digest('hex').slice(0, 16);
}

syncPrimitivesSchema({ quiet: true });
const force = process.argv.includes('--force');
const expectedHash = computeHash();

if (!force && fs.existsSync(OUT_JS) && fs.existsSync(HASH_FILE)) {
  const existing = fs.readFileSync(HASH_FILE, 'utf-8').trim();
  if (existing === expectedHash) {
    process.stdout.write(JSON.stringify({ ok: true, cached: true, hash: expectedHash, outFile: OUT_JS }) + '\n');
    process.exit(0);
  }
}

fs.mkdirSync(DIST_DIR, { recursive: true });
const t0 = Date.now();

await esbuild.build({
  entryPoints: [path.join(RUNTIME_DIR, 'src/review/reviewEntry.tsx')],
  bundle: true,
  minify: true,
  sourcemap: false,
  format: 'iife',
  platform: 'browser',
  target: ['chrome108', 'safari16'],
  outfile: OUT_JS,
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  loader: {
    '.svg': 'dataurl',
    '.png': 'dataurl',
    '.jpg': 'dataurl',
  },
});

fs.writeFileSync(HASH_FILE, expectedHash + '\n', 'utf-8');
const elapsedMs = Date.now() - t0;
process.stdout.write(
  JSON.stringify({ ok: true, cached: false, hash: expectedHash, outFile: OUT_JS, elapsedMs }) + '\n'
);
