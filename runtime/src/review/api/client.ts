/**
 * Modular HTTP client & native desktop preload helpers for `workspace_server.py`.
 * Zero Electron imports — 100% browser-safe.
 */

import type {
  EditionSummary,
  HyperframesStatusResponse,
  JobInfo,
  LiveStudioEntry,
  ProjectSummary,
  VStudioDesktopAPI,
  WorkspaceEnvironment,
  WorkspaceStatusResponse,
} from './workspaceTypes';
import type {
  BgmLibraryResponse,
  BgmRemixProgressResponse,
  BgmTrackItem,
  EditorSourceResponse,
  PatchOp,
  PatchResponse,
  SaveProjectBgmResponse,
  SetProjectAvatarResponse,
  SetProjectWaveformResponse,
} from './editorAndMediaTypes';

export function isWorkspaceMode(): boolean {
  return Boolean(typeof window !== 'undefined' && window.vstudio_workspace);
}

export function getDesktopBridge(): VStudioDesktopAPI | null {
  if (typeof window !== 'undefined' && window.vstudioDesktop && window.vstudioDesktop.isDesktop) {
    return window.vstudioDesktop;
  }
  return null;
}

export function countCjkChars(text: string): number {
  const m = String(text || '').match(/[\u4e00-\u9fff]/g);
  return m ? m.length : 0;
}

export function formatBytes(bytes: number): string {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: 'no-store',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok && !data.conflict) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const workspaceHubApi = {
  getStatus: () => apiJson<WorkspaceStatusResponse>('/api/workspace/status'),
  getLiveStudios: () => apiJson<{ ok: boolean; studios: LiveStudioEntry[] }>('/api/workspace/live-studios'),
  stopLiveStudios: (opts: { port?: number; all?: boolean }) =>
    apiJson<{ ok: boolean; stoppedPorts: number[]; remaining: LiveStudioEntry[] }>('/api/workspace/live-studios/stop', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),
  getHyperframes: () => apiJson<HyperframesStatusResponse>('/api/workspace/hyperframes'),
  stopHyperframes: (opts: { all?: boolean; pid?: number; port?: number; projectDir?: string }) =>
    apiJson<{
      ok: boolean;
      stopped: Array<{ pid: number; port: number; projectName: string; projectDir: string; reclaimedBytes: number }>;
      reclaimedBytes: number;
      status: HyperframesStatusResponse;
    }>('/api/workspace/hyperframes/stop', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),
  startHyperframes: (projectDir: string, openBrowser = false) =>
    apiJson<{
      ok: boolean;
      started: {
        pid: number;
        port: number;
        projectDir: string;
        projectName: string;
        serverUrl: string;
        studioUrl: string;
        reused: boolean;
      };
      status: HyperframesStatusResponse;
    }>('/api/workspace/hyperframes/start', {
      method: 'POST',
      body: JSON.stringify({ projectDir, openBrowser }),
    }),
  openHyperframes: (opts: { port?: number; projectDir?: string }) =>
    apiJson<{ ok: boolean; url: string; port: number }>('/api/workspace/hyperframes/open', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),
  openProject: (path: string, editionId?: string, autoDryPreview = true) =>
    apiJson<{ ok: boolean; project: ProjectSummary; activeEdition: EditionSummary }>('/api/workspace/open', {
      method: 'POST',
      body: JSON.stringify({ path, editionId, autoDryPreview }),
    }),
  switchEdition: (editionId: string) =>
    apiJson<{ ok: boolean; project: ProjectSummary; activeEdition: EditionSummary }>('/api/workspace/switch-edition', {
      method: 'POST',
      body: JSON.stringify({ editionId }),
    }),
  closeProject: () => apiJson<{ ok: boolean }>('/api/workspace/close', { method: 'POST', body: '{}' }),
  removeRecent: (projectDir: string) =>
    apiJson<{ ok: boolean }>('/api/workspace/recent/remove', {
      method: 'POST',
      body: JSON.stringify({ projectDir }),
    }),
  cleanCache: (projectDir: string, mode: 'render' | 'all' = 'all') =>
    apiJson<{ ok: boolean; mode?: 'render' | 'all'; reclaimedBytes: number; closedActiveProject?: boolean }>(
      '/api/workspace/cache/clean',
      {
        method: 'POST',
        body: JSON.stringify({ projectDir, mode }),
      }
    ),
  unloadMlx: () =>
    apiJson<{ ok: boolean; unloaded: string[]; environment?: WorkspaceEnvironment }>('/api/workspace/mlx/unload', {
      method: 'POST',
      body: '{}',
    }),
  unloadTts: () =>
    apiJson<{ ok: boolean; action: string; wasLoaded?: boolean; rssBefore?: number; environment?: WorkspaceEnvironment }>(
      '/api/workspace/tts/unload',
      {
        method: 'POST',
        body: '{}',
      }
    ),
};

export const editorApi = {
  getEditorSource: () => apiJson<EditorSourceResponse>('/api/editor/source'),
  patchProject: (ops: PatchOp[], opts?: { label?: string; baseHash?: string; force?: boolean }) =>
    apiJson<PatchResponse>('/api/editor/patch', {
      method: 'POST',
      body: JSON.stringify({
        ops,
        label: opts?.label || '',
        baseHash: opts?.baseHash || '',
        force: Boolean(opts?.force),
      }),
    }),
  undo: () => apiJson<PatchResponse & { label?: string }>('/api/editor/undo', { method: 'POST', body: '{}' }),
  redo: () => apiJson<PatchResponse & { label?: string }>('/api/editor/redo', { method: 'POST', body: '{}' }),
  reloadExternal: () => apiJson<{ ok: boolean; sourceHash: string }>('/api/editor/reload-external', { method: 'POST', body: '{}' }),
  importAssetPath: (sourcePath: string, sceneId?: string, field?: string) =>
    apiJson<{ ok: boolean; asset: { relativePath: string; fileName: string }; patch?: PatchResponse }>('/api/editor/import-asset', {
      method: 'POST',
      body: JSON.stringify({ sourcePath, sceneId, field }),
    }),
  importAssetBase64: (fileName: string, base64Data: string, sceneId?: string, field?: string) =>
    apiJson<{ ok: boolean; asset: { relativePath: string; fileName: string }; patch?: PatchResponse }>('/api/editor/import-asset', {
      method: 'POST',
      body: JSON.stringify({ fileName, base64Data, sceneId, field }),
    }),
};

export const mediaAndOverlayApi = {
  getBgmLibrary: (projectDir?: string) =>
    apiJson<BgmLibraryResponse>(
      projectDir ? `/api/bgm/library?project=${encodeURIComponent(projectDir)}` : '/api/bgm/library'
    ),
  ensureSharedBgmDir: () =>
    apiJson<{ ok: boolean; sharedDir: string }>('/api/bgm/ensure-dir', {
      method: 'POST',
      body: '{}',
    }),
  importBgmPath: (sourcePath: string, scope: 'shared' | 'project' = 'shared') =>
    apiJson<{ ok: boolean; imported: BgmTrackItem } & BgmLibraryResponse>('/api/bgm/import', {
      method: 'POST',
      body: JSON.stringify({ sourcePath, scope }),
    }),
  importBgmBase64: (fileName: string, base64Data: string, scope: 'shared' | 'project' = 'shared') =>
    apiJson<{ ok: boolean; imported: BgmTrackItem } & BgmLibraryResponse>('/api/bgm/import', {
      method: 'POST',
      body: JSON.stringify({ fileName, base64Data, scope }),
    }),
  saveProjectBgm: (payload: {
    enabled: boolean;
    mode?: 'single' | 'segments';
    file: string;
    gain_db: number;
    duck_db: number;
    crossfade_sec?: number;
    segments?: Array<{
      file: string;
      from_chapter: number;
      to_chapter: number;
      gain_db: number;
      duck_db?: number;
    }>;
    mute_scenes: string[];
    remixPreview?: boolean;
  }) =>
    apiJson<SaveProjectBgmResponse>('/api/project/bgm', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getBgmRemixProgress: () => apiJson<BgmRemixProgressResponse>('/api/bgm/remix-progress'),
  setProjectAvatar: (enabled: boolean) =>
    apiJson<SetProjectAvatarResponse>('/api/project/avatar', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
  setProjectWaveform: (enabled: boolean, style?: string) =>
    apiJson<SetProjectWaveformResponse>('/api/project/waveform', {
      method: 'POST',
      body: JSON.stringify(style ? { enabled, style } : { enabled }),
    }),
};

export const jobsApi = {
  listJobs: () => apiJson<{ ok: boolean; jobs: JobInfo[] }>('/api/jobs'),
  startJob: (payload: {
    kind: 'dry-preview' | 'preview' | 'export-1080p' | 'export-1080p60' | 'export-4k30' | 'export-4k60' | 'export-srt';
    subtitles?: boolean;
    waveform?: boolean;
    avatar?: 'default' | 'none' | 'auto' | string;
    noAvatar?: boolean;
    bgm?: boolean | string;
    noBgm?: boolean;
    bgmGainDb?: number;
    bgmDuckDb?: number;
    codec?: 'h264' | 'h265';
    crf?: number;
    x264Preset?: 'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast' | 'medium' | 'slow';
    jpegQuality?: number;
    resolution?: '1080p' | '4k';
    fps?: number;
    noStoryboard?: boolean;
    noQaSheet?: boolean;
    noSceneCache?: boolean;
    forceRender?: boolean;
    hardwareEncoding?: boolean;
  }) =>
    apiJson<{ ok: boolean; job?: JobInfo; instant?: boolean; srtPath?: string; zhSrtPath?: string }>('/api/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelJob: (jobId: string) =>
    apiJson<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' }),
};

export const workspaceApi = {
  ...workspaceHubApi,
  ...editorApi,
  ...mediaAndOverlayApi,
  ...jobsApi,
};
