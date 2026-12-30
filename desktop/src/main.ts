import { app, BrowserWindow, dialog, ipcMain, Notification, shell, type IpcMainInvokeEvent } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import {
  isValidEngineRoot,
  resolveAugmentedPathAsync,
  resolveEngineRoot,
  resolvePythonBin,
  saveEngineRootPreference,
} from './engineResolver';
import { installMacAppMenu } from './macMenu';

app.setName('Video Studio');

const WINDOW_BOUNDS_PATH = path.join(os.homedir(), '.config', 'video-studio', 'window_bounds.json');

const SAFE_OPEN_FILE_EXTS = new Set([
  '.html', '.htm', '.md', '.txt', '.pdf', '.json', '.srt',
  '.mp4', '.mov', '.webm', '.png', '.jpg', '.jpeg', '.webp',
  '.gif', '.svg', '.wav', '.mp3', '.m4a', '.flac', '.ogg',
]);

const MACOS_BUNDLE_DIR_EXTS = new Set([
  '.app', '.scptd', '.workflow', '.action', '.pkg', '.mpkg',
  '.plugin', '.bundle', '.framework', '.kext', '.xpc', '.prefpane', '.qlgenerator',
]);

interface PendingOpen {
  targetPath: string;
  editionId?: string;
}

let mainWindow: BrowserWindow | null = null;
let daemonProc: ChildProcess | null = null;
let daemonUrl = '';
let daemonOrigin = '';
let daemonAuthToken = '';
let savedEngineRoot = '';
let pendingOpen: PendingOpen | null = null;
let rendererReadyForExternal = false;
let isQuitting = false;

function loadWindowBounds(): { width: number; height: number; x?: number; y?: number } {
  try {
    if (fs.existsSync(WINDOW_BOUNDS_PATH)) {
      const b = JSON.parse(fs.readFileSync(WINDOW_BOUNDS_PATH, 'utf-8'));
      if (b && typeof b.width === 'number' && typeof b.height === 'number') {
        return {
          width: Math.max(1080, Math.min(3400, b.width)),
          height: Math.max(700, Math.min(2200, b.height)),
          x: typeof b.x === 'number' ? b.x : undefined,
          y: typeof b.y === 'number' ? b.y : undefined,
        };
      }
    }
  } catch {
    // ignore
  }
  return { width: 1460, height: 920 };
}

function saveWindowBounds(win: BrowserWindow): void {
  try {
    const b = win.getBounds();
    fs.mkdirSync(path.dirname(WINDOW_BOUNDS_PATH), { recursive: true });
    fs.writeFileSync(WINDOW_BOUNDS_PATH, JSON.stringify(b, null, 2) + '\n', 'utf-8');
  } catch {
    // ignore
  }
}

function parseVstudioUrl(rawUrl: string): PendingOpen | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'vstudio:') return null;
    const project = u.searchParams.get('project') || u.searchParams.get('path') || '';
    const editionId = u.searchParams.get('edition') || undefined;
    if (!project.trim()) return null;
    return { targetPath: project.trim(), editionId };
  } catch {
    return null;
  }
}

function dispatchExternalOpen(item: PendingOpen): void {
  if (rendererReadyForExternal && mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send('vstudio:open-project', item.targetPath, item.editionId);
  } else {
    pendingOpen = item;
  }
}

function stopWorkspaceDaemon(): void {
  if (!daemonProc) return;
  const proc = daemonProc;
  daemonProc = null;
  try {
    proc.kill('SIGTERM');
    setTimeout(() => {
      try {
        if (!proc.killed) proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }, 2000).unref();
  } catch {
    // ignore
  }
}

async function ensureEngineRootInteractive(): Promise<string | null> {
  const detected = resolveEngineRoot(__dirname);
  if (detected) return detected;

  const picked = await dialog.showOpenDialog({
    title: '选择 video-studio 引擎目录',
    message: '请选择包含 scripts/vstudio/workspace_server.py 的 video-studio 目录',
    properties: ['openDirectory'],
  });
  if (picked.canceled || !picked.filePaths[0]) return null;
  const chosen = picked.filePaths[0];
  if (!isValidEngineRoot(chosen)) {
    dialog.showErrorBox('目录无效', `所选目录未找到 scripts/vstudio/workspace_server.py：\n${chosen}`);
    return null;
  }
  saveEngineRootPreference(chosen);
  return chosen;
}

function openSafeExternalHttpUrl(rawUrl: string): void {
  try {
    const parsed = new URL(rawUrl);
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password) {
      shell.openExternal(parsed.toString()).catch(() => {});
    }
  } catch {
    // ignore malformed external URL
  }
}

function isTrustedIpcSender(event: IpcMainInvokeEvent): boolean {
  if (!daemonOrigin) return false;
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (event.sender !== mainWindow.webContents) return false;
  const frame = event.senderFrame;
  if (!frame || frame !== mainWindow.webContents.mainFrame) return false;
  try {
    return new URL(frame.url).origin === daemonOrigin;
  } catch {
    return false;
  }
}

function isMacBundleDirectory(realDirPath: string): boolean {
  if (process.platform !== 'darwin') return false;
  const lower = realDirPath.toLowerCase();
  for (const ext of MACOS_BUNDLE_DIR_EXTS) {
    if (lower.endsWith(ext)) return true;
  }
  return fs.existsSync(path.join(realDirPath, 'Contents', 'Info.plist'));
}

async function startWorkspaceDaemon(engineRoot: string): Promise<string> {
  const pythonBin = resolvePythonBin(engineRoot);
  const augmentedPath = await resolveAugmentedPathAsync(engineRoot, pythonBin);
  const authToken = crypto.randomBytes(32).toString('base64url');

  return new Promise((resolve, reject) => {
    const scriptsDir = path.join(engineRoot, 'scripts');
    const distDir = path.join(engineRoot, 'runtime', '.vstudio_review_dist');
    const env = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      PYTHONPATH: process.env.PYTHONPATH ? `${scriptsDir}${path.delimiter}${process.env.PYTHONPATH}` : scriptsDir,
      VSTUDIO_AUTH_TOKEN: authToken,
      // Ensure Homebrew + fnm/nvm/volta/mise Node + Python tool paths exist when launched from Finder/Dock
      PATH: augmentedPath,
    };

    const args = ['-m', 'vstudio.workspace_server', '--host', '127.0.0.1', '--port', '0', '--parent-pid', String(process.pid)];
    if (fs.existsSync(path.join(distDir, 'review_app.js'))) {
      args.push('--dist-dir', distDir, '--no-build');
    }

    const child = spawn(pythonBin, args, {
      cwd: engineRoot,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    daemonProc = child;
    daemonAuthToken = authToken;

    let settled = false;
    const stderrLines: string[] = [];

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        reject(new Error(`Timed out waiting for workspace_server.py.\n${stderrLines.slice(-15).join('\n')}`));
      }
    }, 20000);

    const rlOut = readline.createInterface({ input: child.stdout });
    rlOut.on('line', (line) => {
      if (!settled && line.startsWith('VSTUDIO_WORKSPACE_READY ')) {
        try {
          const info = JSON.parse(line.slice('VSTUDIO_WORKSPACE_READY '.length));
          if (info?.url) {
            settled = true;
            clearTimeout(timer);
            const resolvedUrl = String(info.url);
            daemonOrigin = new URL(resolvedUrl).origin;
            resolve(resolvedUrl);
          }
        } catch (err) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      }
    });

    const rlErr = readline.createInterface({ input: child.stderr });
    rlErr.on('line', (line) => {
      stderrLines.push(line);
      if (stderrLines.length > 80) stderrLines.shift();
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('exit', (code) => {
      if (daemonProc === child) {
        daemonProc = null;
        if (!isQuitting) {
          daemonUrl = '';
          daemonOrigin = '';
        }
      }
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(
          new Error(
            `workspace_server.py exited early (code=${code}) using ${pythonBin}:\n${stderrLines.slice(-15).join('\n')}`
          )
        );
      }
    });
  });
}

async function createMainWindow(): Promise<void> {
  const bounds = loadWindowBounds();
  const win = new BrowserWindow({
    ...bounds,
    minWidth: 1080,
    minHeight: 700,
    title: 'Video Studio',
    backgroundColor: '#000000',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 15 } : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow = win;
  rendererReadyForExternal = false;

  win.once('ready-to-show', () => {
    win.show();
    win.focus();
  });

  win.on('close', () => {
    saveWindowBounds(win);
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
      rendererReadyForExternal = false;
    }
  });

  // Prevent main window from navigating away from the authenticated Workspace host page
  win.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const u = new URL(targetUrl);
      if (u.origin === daemonOrigin && (u.pathname === '/' || u.pathname === '/index.html' || u.pathname === '/__vstudio_auth')) {
        return;
      }
    } catch {
      // block malformed navigation below
    }
    event.preventDefault();
    openSafeExternalHttpUrl(targetUrl);
  });

  // Open external HTTP(S) links in macOS browser; only allow locked-down (no-preload) media preview popups on exact daemon origin
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (
        daemonOrigin &&
        u.origin === daemonOrigin &&
        !u.username &&
        !u.password &&
        (u.pathname === '/api/storyboard.jpg' || u.pathname.startsWith('/public/'))
      ) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            webPreferences: {
              preload: undefined,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
              webSecurity: true,
            },
          },
        };
      }
    } catch {
      return { action: 'deny' };
    }
    openSafeExternalHttpUrl(url);
    return { action: 'deny' };
  });

  const bootUrl = daemonAuthToken
    ? `${daemonUrl}/__vstudio_auth?token=${encodeURIComponent(daemonAuthToken)}`
    : daemonUrl;
  await win.loadURL(bootUrl);
}

function registerIpcHandlers(): void {
  ipcMain.handle('desktop:consumePendingOpen', (ev) => {
    if (!isTrustedIpcSender(ev)) return null;
    rendererReadyForExternal = true;
    const item = pendingOpen;
    pendingOpen = null;
    return item;
  });

  ipcMain.handle('dialog:openProject', async (ev) => {
    if (!isTrustedIpcSender(ev)) return null;
    const win = mainWindow || BrowserWindow.getFocusedWindow();
    const opts: Electron.OpenDialogOptions = {
      title: '打开 Video Studio 工程文件夹或 video_project.json',
      properties: ['openDirectory', 'openFile'],
      filters: [{ name: 'Video Studio Project', extensions: ['json'] }],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths[0]) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:pickAsset', async (ev, kind: 'image' | 'video' | 'audio' | 'any') => {
    if (!isTrustedIpcSender(ev)) return null;
    const win = mainWindow || BrowserWindow.getFocusedWindow();
    const filters =
      kind === 'image'
        ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'] }]
        : kind === 'video'
        ? [{ name: 'Videos', extensions: ['mp4', 'mov', 'webm'] }]
        : kind === 'audio'
        ? [{ name: 'Audio Tracks', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'flac'] }]
        : [{ name: 'Media Assets', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'mp4', 'mov', 'webm', 'wav', 'm4a', 'mp3', 'ogg', 'flac'] }];
    const opts: Electron.OpenDialogOptions = {
      title: kind === 'audio' ? '选择要导入曲库的本地无版权音乐' : '选择要导入工程的本地素材',
      properties: ['openFile'],
      filters,
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths[0]) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('shell:revealInFinder', async (ev, targetPath: string) => {
    if (!isTrustedIpcSender(ev)) return;
    if (typeof targetPath !== 'string' || !path.isAbsolute(targetPath)) return;
    if (fs.existsSync(targetPath)) {
      shell.showItemInFolder(targetPath);
    }
  });

  ipcMain.handle('shell:openSharedBgmDir', async (ev): Promise<{ dir: string; error: string }> => {
    if (!isTrustedIpcSender(ev)) return { dir: '', error: 'Unauthorized IPC sender' };
    const rawEnv = (process.env.VSTUDIO_BGM_DIR || '').trim();
    const targetDir = rawEnv
      ? rawEnv.startsWith('~/')
        ? path.join(os.homedir(), rawEnv.slice(2))
        : path.resolve(rawEnv)
      : path.join(os.homedir(), 'Movies', 'videoStudio', '_shared_audio', 'bgm');
    try {
      fs.mkdirSync(targetDir, { recursive: true });
      const realDir = fs.realpathSync(targetDir);
      if (isMacBundleDirectory(realDir)) {
        return { dir: targetDir, error: 'Blocked bundle directory' };
      }
      const err = await shell.openPath(realDir);
      return { dir: targetDir, error: err || '' };
    } catch (e) {
      return { dir: targetDir, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle('shell:openPath', async (ev, targetPath: string): Promise<string> => {
    if (!isTrustedIpcSender(ev)) return 'Unauthorized IPC sender';
    if (typeof targetPath !== 'string' || !path.isAbsolute(targetPath)) return 'Invalid path';
    if (!fs.existsSync(targetPath)) return 'Path does not exist';
    let realTarget = '';
    let isDir = false;
    try {
      realTarget = fs.realpathSync(targetPath);
      isDir = fs.statSync(realTarget).isDirectory();
    } catch {
      return 'Unable to inspect path';
    }
    if (isDir) {
      if (isMacBundleDirectory(realTarget)) {
        shell.showItemInFolder(realTarget);
        return '';
      }
      return await shell.openPath(realTarget);
    }
    const ext = path.extname(realTarget).toLowerCase();
    if (!SAFE_OPEN_FILE_EXTS.has(ext)) {
      return `Blocked file type (${ext || 'executable'})`;
    }
    return await shell.openPath(realTarget);
  });

  ipcMain.handle('notify:show', async (ev, payload: { title: string; body: string; revealPath?: string }) => {
    if (!isTrustedIpcSender(ev)) return;
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title: String(payload?.title || 'Video Studio'),
      body: String(payload?.body || ''),
    });
    if (typeof payload?.revealPath === 'string' && path.isAbsolute(payload.revealPath)) {
      const rp = payload.revealPath;
      n.on('click', () => {
        if (fs.existsSync(rp)) shell.showItemInFolder(rp);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
        }
      });
    }
    n.show();
  });
}

// Single-instance lock & macOS protocol / Dock file drop handling
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('vstudio', process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient('vstudio');
  }

  app.on('second-instance', (_ev, argv) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    for (const arg of argv) {
      const parsed = parseVstudioUrl(arg);
      if (parsed) {
        dispatchExternalOpen(parsed);
        break;
      }
    }
  });

  app.on('open-url', (event, rawUrl) => {
    event.preventDefault();
    const parsed = parseVstudioUrl(rawUrl);
    if (parsed) dispatchExternalOpen(parsed);
  });

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (filePath) dispatchExternalOpen({ targetPath: filePath });
  });

  app.whenReady().then(async () => {
    registerIpcHandlers();
    installMacAppMenu({
      sendAction: (action) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('vstudio:menu-action', action);
        }
      },
      onSelectEngineRoot: async () => {
        const picked = await dialog.showOpenDialog({
          title: '重新指定 video-studio 引擎目录',
          properties: ['openDirectory'],
        });
        if (!picked.canceled && picked.filePaths[0] && isValidEngineRoot(picked.filePaths[0])) {
          saveEngineRootPreference(picked.filePaths[0]);
          dialog.showMessageBox({
            type: 'info',
            title: '引擎目录已更新',
            message: '请重启 Video Studio 使新的引擎目录生效。',
          });
        }
      },
    });

    const engineRoot = await ensureEngineRootInteractive();
    if (!engineRoot) {
      app.quit();
      return;
    }
    savedEngineRoot = engineRoot;

    try {
      daemonUrl = await startWorkspaceDaemon(engineRoot);
    } catch (err) {
      dialog.showErrorBox(
        'Video Studio 本地引擎启动失败',
        err instanceof Error ? err.message : String(err)
      );
      app.quit();
      return;
    }

    await createMainWindow();

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0 && !isQuitting) {
        if (!daemonUrl && savedEngineRoot) {
          try {
            daemonUrl = await startWorkspaceDaemon(savedEngineRoot);
          } catch {
            return;
          }
        }
        if (daemonUrl) {
          await createMainWindow();
        }
      }
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    stopWorkspaceDaemon();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
