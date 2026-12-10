import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface EngineResolution {
  engineRoot: string;
  pythonBin: string;
  distDir: string;
}

const DESKTOP_ENGINE_CFG_PATH = path.join(os.homedir(), '.config', 'video-studio', 'desktop_engine.json');

export function isValidEngineRoot(dir: string): boolean {
  if (!dir) return false;
  try {
    const resolved = fs.realpathSync(dir);
    return (
      fs.existsSync(path.join(resolved, 'scripts', 'vstudio', 'workspace_server.py')) &&
      fs.existsSync(path.join(resolved, 'runtime', 'scripts', 'build-review-app.mjs'))
    );
  } catch {
    return false;
  }
}

export function saveEngineRootPreference(engineRoot: string): void {
  const dir = path.dirname(DESKTOP_ENGINE_CFG_PATH);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    DESKTOP_ENGINE_CFG_PATH,
    JSON.stringify({ engineRoot: path.resolve(engineRoot) }, null, 2) + '\n',
    'utf-8'
  );
}

function readJsonFileSafe(p: string): Record<string, any> {
  try {
    if (!fs.existsSync(p)) return {};
    const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function resolveEngineRoot(appDistDir: string): string | null {
  const candidates: string[] = [];

  if (process.env.VSTUDIO_ENGINE_ROOT) {
    candidates.push(process.env.VSTUDIO_ENGINE_ROOT);
  }

  // Dev mode: `desktop/dist/engineResolver.js` -> `../..` is repo root
  candidates.push(path.resolve(appDistDir, '../..'));

  // Build-time embedded hint (`desktop/dist/engine_default.json`)
  const hint = readJsonFileSafe(path.join(appDistDir, 'engine_default.json'));
  if (typeof hint.engineRoot === 'string' && hint.engineRoot.trim()) {
    candidates.push(hint.engineRoot.trim());
  }

  // Persisted user preference (`~/.config/video-studio/desktop_engine.json`)
  const saved = readJsonFileSafe(DESKTOP_ENGINE_CFG_PATH);
  if (typeof saved.engineRoot === 'string' && saved.engineRoot.trim()) {
    candidates.push(saved.engineRoot.trim());
  }

  // Global skill symlink fallback (`~/.gemini/config/skills/video-studio`)
  candidates.push(path.join(os.homedir(), '.gemini', 'config', 'skills', 'video-studio'));

  for (const cand of candidates) {
    if (isValidEngineRoot(cand)) {
      try {
        return fs.realpathSync(cand);
      } catch {
        return path.resolve(cand);
      }
    }
  }
  return null;
}

export function resolvePythonBin(engineRoot: string): string {
  if (process.env.VSTUDIO_PYTHON && fs.existsSync(process.env.VSTUDIO_PYTHON)) {
    return process.env.VSTUDIO_PYTHON;
  }

  const localCfg = readJsonFileSafe(path.join(engineRoot, '.vstudio.local.json'));
  if (typeof localCfg.python_bin === 'string' && fs.existsSync(localCfg.python_bin)) {
    return localCfg.python_bin;
  }

  const globalCfg = readJsonFileSafe(path.join(os.homedir(), '.config', 'video-studio', 'config.json'));
  if (typeof globalCfg.python_bin === 'string' && fs.existsSync(globalCfg.python_bin)) {
    return globalCfg.python_bin;
  }

  const venvPy = path.join(engineRoot, '.venv', 'bin', 'python');
  if (fs.existsSync(venvPy)) {
    return venvPy;
  }

  for (const fallback of ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3']) {
    if (fs.existsSync(fallback)) return fallback;
  }
  return 'python3';
}

function newestSubdirBin(parentDir: string, suffixParts: string[]): string | null {
  try {
    if (!fs.existsSync(parentDir)) return null;
    const entries = fs
      .readdirSync(parentDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => {
        const binDir = path.join(parentDir, d.name, ...suffixParts);
        const nodeBin = path.join(binDir, 'node');
        if (!fs.existsSync(nodeBin)) return null;
        let mtime = 0;
        try {
          mtime = fs.statSync(nodeBin).mtimeMs;
        } catch {
          mtime = 0;
        }
        return { binDir, name: d.name, mtime };
      })
      .filter((x): x is { binDir: string; name: string; mtime: number } => Boolean(x));
    if (entries.length === 0) return null;
    entries.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }) || b.mtime - a.mtime);
    return entries[0].binDir;
  } catch {
    return null;
  }
}

/**
 * Build a complete PATH for Finder/Dock-launched macOS apps where login shell profiles (.zshrc)
 * are NOT loaded, ensuring `node` (fnm/nvm/volta/mise/asdf/homebrew), `ffmpeg`, and `python` resolve.
 */
export function resolveAugmentedPath(engineRoot: string, pythonBin: string): string {
  const home = os.homedir();
  const candidates: string[] = [];

  const localCfg = readJsonFileSafe(path.join(engineRoot, '.vstudio.local.json'));
  const globalCfg = readJsonFileSafe(path.join(home, '.config', 'video-studio', 'config.json'));
  for (const rawNode of [process.env.VSTUDIO_NODE, localCfg.node_bin, globalCfg.node_bin]) {
    if (typeof rawNode === 'string' && rawNode.trim() && fs.existsSync(rawNode.trim())) {
      candidates.push(path.dirname(rawNode.trim()));
    }
  }

  // fnm (default alias, macOS Application Support, or newest installed version)
  const fnmBases = [
    process.env.FNM_DIR || '',
    path.join(home, '.local', 'share', 'fnm'),
    path.join(home, 'Library', 'Application Support', 'fnm'),
    path.join(home, '.fnm'),
  ].filter(Boolean);
  for (const fnmBase of fnmBases) {
    const defBin = path.join(fnmBase, 'aliases', 'default', 'bin');
    if (fs.existsSync(path.join(defBin, 'node'))) candidates.push(defBin);
    const newest = newestSubdirBin(path.join(fnmBase, 'node-versions'), ['installation', 'bin']);
    if (newest) candidates.push(newest);
  }

  // nvm / volta / mise / asdf / nodenv / n
  const nvmNewest = newestSubdirBin(path.join(home, '.nvm', 'versions', 'node'), ['bin']);
  if (nvmNewest) candidates.push(nvmNewest);
  for (const p of [
    path.join(home, '.volta', 'bin'),
    path.join(home, '.local', 'share', 'mise', 'shims'),
    path.join(home, '.asdf', 'shims'),
    path.join(home, '.nodenv', 'shims'),
    path.join(home, 'n', 'bin'),
    path.join(home, '.local', 'bin'),
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    path.dirname(pythonBin),
  ]) {
    if (p && fs.existsSync(p)) candidates.push(p);
  }

  const existing = (process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin').split(path.delimiter).filter(Boolean);
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const dir of [...candidates, ...existing]) {
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    merged.push(dir);
  }
  return merged.join(path.delimiter);
}
