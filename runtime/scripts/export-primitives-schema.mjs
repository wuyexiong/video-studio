#!/usr/bin/env node
/**
 * Single-Source-of-Truth Schema Exporter:
 * Introspects `runtime/src/core/schemas.ts` via local `esbuild` (<40ms) and writes
 * `resources/primitives_schema.json` consumed by Python `scripts/vstudio/schema_validator.py`.
 *
 * Flags:
 *   --check   Verify `resources/primitives_schema.json` matches `schemas.ts` without writing.
 *   --quiet   Suppress stdout when writing or already up-to-date.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(RUNTIME_DIR, '..');
const OUT_JSON = path.join(REPO_ROOT, 'resources', 'primitives_schema.json');

const require = createRequire(path.join(RUNTIME_DIR, 'package.json'));
const esbuild = require('esbuild');

export function buildPrimitivesSchemaSpec() {
  const res = esbuild.buildSync({
    entryPoints: [path.join(RUNTIME_DIR, 'src/core/schemas.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
  });
  const mod = { exports: {} };
  new Function('exports', 'require', 'module', res.outputFiles[0].text)(mod.exports, require, mod);
  const { PRIMITIVE_DATA_SCHEMAS, ToneSchema, UniversalHeaderFields } = mod.exports;

  const universalHeaderKeys = Object.keys(UniversalHeaderFields).sort();
  const universalSet = new Set(universalHeaderKeys);
  const validTones = [...ToneSchema._def.values].sort();

  const primitives = {};
  const typesByKey = new Map();

  for (const prim of Object.keys(PRIMITIVE_DATA_SCHEMAS).sort()) {
    const schema = PRIMITIVE_DATA_SCHEMAS[prim];
    const specificKeys = [];
    let modes = [];

    for (const [k, rawField] of Object.entries(schema.shape)) {
      if (!universalSet.has(k)) specificKeys.push(k);
      let cur = rawField;
      while (cur._def.typeName === 'ZodOptional' || cur._def.typeName === 'ZodNullable') {
        cur = cur._def.innerType;
      }
      const tn = cur._def.typeName;
      if (k === 'mode' && tn === 'ZodEnum') {
        modes = [...cur._def.values].sort();
      }
      if (!typesByKey.has(k)) typesByKey.set(k, new Set());
      typesByKey.get(k).add(tn);
    }

    primitives[prim] = {
      specificKeys: specificKeys.sort(),
      modes,
    };
  }

  const numericKeys = [];
  const listKeys = [];
  for (const [k, tset] of Array.from(typesByKey.entries()).sort(([a], [b]) => a.localeCompare(b))) {
    const arr = Array.from(tset);
    if (arr.length === 1 && arr[0] === 'ZodNumber' && !k.endsWith('Clause')) {
      numericKeys.push(k);
    } else if (arr.length === 1 && arr[0] === 'ZodArray' && k !== 'clauseFocus' && k !== 'itemFocus') {
      listKeys.push(k);
    }
  }

  return {
    _generatedFrom: 'runtime/src/core/schemas.ts',
    validTones,
    universalHeaderKeys,
    numericKeys,
    listKeys,
    primitives,
  };
}

export function syncPrimitivesSchema({ checkOnly = false, quiet = false } = {}) {
  const spec = buildPrimitivesSchemaSpec();
  const serialized = JSON.stringify(spec, null, 2) + '\n';
  const existing = fs.existsSync(OUT_JSON) ? fs.readFileSync(OUT_JSON, 'utf-8') : '';

  if (checkOnly) {
    return { inSync: existing === serialized, outPath: OUT_JSON, primitiveCount: Object.keys(spec.primitives).length };
  }
  if (existing !== serialized) {
    fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
    fs.writeFileSync(OUT_JSON, serialized, 'utf-8');
    if (!quiet) {
      process.stdout.write(`Synced ${Object.keys(spec.primitives).length} primitives -> resources/primitives_schema.json\n`);
    }
    return { updated: true, outPath: OUT_JSON };
  }
  if (!quiet) {
    process.stdout.write(`resources/primitives_schema.json already in sync (${Object.keys(spec.primitives).length} primitives)\n`);
  }
  return { updated: false, outPath: OUT_JSON };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkOnly = process.argv.includes('--check');
  const quiet = process.argv.includes('--quiet');
  if (checkOnly) {
    const res = syncPrimitivesSchema({ checkOnly: true, quiet });
    if (!res.inSync) {
      process.stderr.write(
        'Schema drift detected: resources/primitives_schema.json is out of sync with runtime/src/core/schemas.ts.\n' +
          'Run: node runtime/scripts/export-primitives-schema.mjs\n'
      );
      process.exit(1);
    }
    if (!quiet) process.stdout.write(`Schema sync OK (${res.primitiveCount} primitives)\n`);
  } else {
    syncPrimitivesSchema({ quiet });
  }
}
