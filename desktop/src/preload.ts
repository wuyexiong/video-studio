import { contextBridge, ipcRenderer, webUtils } from 'electron';

const desktopApi = {
  isDesktop: true,
  platform: process.platform,
  openProjectDialog: (): Promise<string | null> => ipcRenderer.invoke('dialog:openProject'),
  consumePendingOpen: (): Promise<{ targetPath: string; editionId?: string } | null> =>
    ipcRenderer.invoke('desktop:consumePendingOpen'),
  pickAssetDialog: (kind?: 'image' | 'video' | 'audio' | 'any'): Promise<string | null> =>
    ipcRenderer.invoke('dialog:pickAsset', kind || 'any'),
  revealInFinder: (targetPath: string): Promise<void> => ipcRenderer.invoke('shell:revealInFinder', targetPath),
  openPath: (targetPath: string): Promise<string> => ipcRenderer.invoke('shell:openPath', targetPath),
  openSharedBgmDir: (): Promise<{ dir: string; error: string }> => ipcRenderer.invoke('shell:openSharedBgmDir'),
  notify: (title: string, body: string, revealPath?: string): Promise<void> =>
    ipcRenderer.invoke('notify:show', { title, body, revealPath }),
  getPathForFile: (file: File): string => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  onMenuAction: (cb: (action: string, payload?: unknown) => void): (() => void) => {
    const listener = (_ev: Electron.IpcRendererEvent, action: string, payload?: unknown) => {
      cb(action, payload);
    };
    ipcRenderer.on('vstudio:menu-action', listener);
    return () => {
      ipcRenderer.removeListener('vstudio:menu-action', listener);
    };
  },
  onOpenExternalProject: (cb: (targetPath: string, editionId?: string) => void): (() => void) => {
    const listener = (_ev: Electron.IpcRendererEvent, targetPath: string, editionId?: string) => {
      cb(targetPath, editionId);
    };
    ipcRenderer.on('vstudio:open-project', listener);
    return () => {
      ipcRenderer.removeListener('vstudio:open-project', listener);
    };
  },
};

contextBridge.exposeInMainWorld('vstudioDesktop', desktopApi);
