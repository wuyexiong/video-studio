import { execFile, execFileSync } from 'node:child_process';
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

  for (const fallback of ['/opt/homebrew/bin/python3', '/usr/local/bin/python3']) {
    if (fs.existsSync(fallback)) return fallback;
  }
  if (fs.existsSync('/usr/bin/python3')) {
    // Avoid triggering macOS system CLT install modal when `/usr/bin/python3` is only an unconfigured Apple stub
    const hasCltOrXcode =
      process.platform !== 'darwin' ||
      fs.existsSync('/Library/Developer/CommandLineTools/usr/bin/python3') ||
      fs.existsSync('/Applications/Xcode.app/Contents/Developer/usr/bin/python3');
    if (hasCltOrXcode) return '/usr/bin/python3';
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

const _LOGIN_PATH_START = '__VSTUDIO_PATH_START__';
const _LOGIN_PATH_END = '__VSTUDIO_PATH_END__';

function normalizePathDir(dir: string): string {
  const trimmed = dir.trim();
  if (!trimmed || !path.isAbsolute(trimmed)) return '';
  // fnm creates ephemeral per-shell symlinks under `fnm_multishells/<pid>_<ts>/bin`
  // pointing to a permanent alias/version directory; resolve to the stable target.
  if (trimmed.includes('fnm_multishells')) {
    try {
      const parent = path.dirname(trimmed);
      if (path.basename(trimmed) === 'bin' && fs.lstatSync(parent).isSymbolicLink()) {
        const target = fs.readlinkSync(parent);
        const resolvedParent = path.resolve(path.dirname(parent), target);
        const stableBin = path.join(resolvedParent, 'bin');
        if (path.isAbsolute(stableBin) && fs.existsSync(stableBin)) return stableBin;
      }
      const real = fs.realpathSync(trimmed);
      return path.isAbsolute(real) ? real : '';
    } catch {
      return '';
    }
  }
  return path.normalize(trimmed);
}

function parseMarkedLoginPath(out: string): string[] {
  const startIdx = out.indexOf(_LOGIN_PATH_START);
  const endIdx = startIdx >= 0 ? out.indexOf(_LOGIN_PATH_END, startIdx + _LOGIN_PATH_START.length) : -1;
  if (startIdx >= 0 && endIdx > startIdx) {
    const rawPath = out.slice(startIdx + _LOGIN_PATH_START.length, endIdx);
    return rawPath
      .split(path.delimiter)
      .map(normalizePathDir)
      .filter((d) => Boolean(d) && fs.existsSync(d));
  }
  return [];
}

/**
 * Non-blocking async login-shell PATH query for Electron startup:
 * tries non-interactive `-lc` first (avoids slow interactive `.zshrc` plugins),
 * destroys pipes on timeout so inherited background children never hang startup.
 */
export async function resolveLoginShellPathAsync(timeoutMs = 1500): Promise<string[]> {
  if (process.platform !== 'darwin' && process.platform !== 'linux') return [];
  const shellCandidates = [process.env.SHELL || '', '/bin/zsh', '/bin/bash'].filter(
    (sh, idx, arr) => Boolean(sh) && arr.indexOf(sh) === idx && fs.existsSync(sh)
  );
  const shell = shellCandidates[0];
  if (!shell) return [];

  const cmd = `printf "${_LOGIN_PATH_START}%s${_LOGIN_PATH_END}" "$PATH"`;
  const env = {
    ...process.env,
    DISABLE_AUTO_UPDATE: 'true',
    ZSH_TMUX_AUTOSTART: 'false',
  };

  for (const [flags, limit] of [
    [['-lc', cmd], Math.min(timeoutMs, 1000)],
    [['-ilc', cmd], timeoutMs],
  ] as const) {
    const dirs = await new Promise<string[]>((resolve) => {
      let done = false;
      const finish = (res: string[]) => {
        if (!done) {
          done = true;
          resolve(res);
        }
      };
      const child = execFile(shell, [...flags], { encoding: 'utf-8', env }, (_err, stdout) => {
        clearTimeout(timer);
        finish(typeof stdout === 'string' ? parseMarkedLoginPath(stdout) : []);
      });
      const timer = setTimeout(() => {
        try {
          child.stdout?.destroy();
          child.stderr?.destroy();
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        finish([]);
      }, limit);
    });
    if (dirs.length > 0) return dirs;
  }
  return [];
}

/**
 * Query the user's real login shell PATH (matching VS Code / Raycast behavior on macOS)
 * with strict timeouts so any version manager (fnm/nvm/volta/mise/nix/custom) works.
 */
export function resolveLoginShellPath(timeoutMs = 1800): string[] {
  if (process.platform !== 'darwin' && process.platform !== 'linux') return [];
  const shellCandidates = [process.env.SHELL || '', '/bin/zsh', '/bin/bash'].filter(
    (sh, idx, arr) => Boolean(sh) && arr.indexOf(sh) === idx && fs.existsSync(sh)
  );
  const shell = shellCandidates[0];
  if (!shell) return [];

  const cmd = `printf "${_LOGIN_PATH_START}%s${_LOGIN_PATH_END}" "$PATH"`;
  const env = {
    ...process.env,
    DISABLE_AUTO_UPDATE: 'true',
    ZSH_TMUX_AUTOSTART: 'false',
  };

  for (const [flags, limit] of [
    [['-lc', cmd], Math.min(timeoutMs, 1000)],
    [['-ilc', cmd], timeoutMs],
  ] as const) {
    try {
      const out = execFileSync(shell, [...flags], {
        timeout: limit,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
        env,
      });
      const dirs = parseMarkedLoginPath(out);
      if (dirs.length > 0) return dirs;
    } catch {
      // Timeout or non-zero exit: fall through to next mode / deterministic directory scan
    }
  }
  return [];
}

/**
 * Build a complete PATH for Finder/Dock-launched macOS apps where login shell profiles (.zshrc)
 * are NOT loaded, combining explicit overrides, real login shell PATH, and deterministic fallbacks.
 */
export function resolveAugmentedPath(
  engineRoot: string,
  pythonBin: string,
  opts?: { skipLoginShell?: boolean; precomputedLoginDirs?: string[] }
): string {
  const home = os.homedir();
  const explicitDirs: string[] = [];
  const fallbackDirs: string[] = [];

  const localCfg = readJsonFileSafe(path.join(engineRoot, '.vstudio.local.json'));
  const globalCfg = readJsonFileSafe(path.join(home, '.config', 'video-studio', 'config.json'));
  for (const rawNode of [process.env.VSTUDIO_NODE, localCfg.node_bin, globalCfg.node_bin]) {
    if (typeof rawNode === 'string' && rawNode.trim() && fs.existsSync(rawNode.trim())) {
      const nd = normalizePathDir(path.dirname(rawNode.trim()));
      if (nd) explicitDirs.push(nd);
    }
  }

  const loginShellDirs = opts?.skipLoginShell
    ? []
    : opts?.precomputedLoginDirs !== undefined
    ? opts.precomputedLoginDirs
    : resolveLoginShellPath();

  // fnm (default alias, macOS Application Support, or newest installed version)
  const fnmBases = [
    process.env.FNM_DIR || '',
    path.join(home, '.local', 'share', 'fnm'),
    path.join(home, 'Library', 'Application Support', 'fnm'),
    path.join(home, '.fnm'),
  ].filter(Boolean);
  for (const fnmBase of fnmBases) {
    const defBin = path.join(fnmBase, 'aliases', 'default', 'bin');
    if (fs.existsSync(path.join(defBin, 'node'))) fallbackDirs.push(defBin);
    const newest = newestSubdirBin(path.join(fnmBase, 'node-versions'), ['installation', 'bin']);
    if (newest) fallbackDirs.push(newest);
  }

  // nvm / volta / mise / asdf / nodenv / n / nix / homebrew
  const nvmNewest = newestSubdirBin(path.join(home, '.nvm', 'versions', 'node'), ['bin']);
  if (nvmNewest) fallbackDirs.push(nvmNewest);
  for (const p of [
    path.join(home, '.volta', 'bin'),
    path.join(home, '.local', 'share', 'mise', 'shims'),
    path.join(home, '.asdf', 'shims'),
    path.join(home, '.nodenv', 'shims'),
    path.join(home, 'n', 'bin'),
    path.join(home, '.nix-profile', 'bin'),
    '/nix/var/nix/profiles/default/bin',
    path.join(home, '.local', 'bin'),
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    path.dirname(pythonBin),
  ]) {
    if (p && fs.existsSync(p)) fallbackDirs.push(p);
  }

  const existing = (process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin')
    .split(path.delimiter)
    .map(normalizePathDir)
    .filter(Boolean);
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const rawDir of [...explicitDirs, ...loginShellDirs, ...fallbackDirs, ...existing]) {
    const dir = normalizePathDir(rawDir);
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    merged.push(dir);
  }
  return merged.join(path.delimiter);
}

export async function resolveAugmentedPathAsync(engineRoot: string, pythonBin: string): Promise<string> {
  const loginDirs = await resolveLoginShellPathAsync();
  return resolveAugmentedPath(engineRoot, pythonBin, { precomputedLoginDirs: loginDirs });
}
