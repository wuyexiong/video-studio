/**
 * Typed client for Video Studio Desktop Workspace Daemon (`workspace_server.py`)
 * and optional Electron macOS native preload bridge (`window.vstudioDesktop`).
 * Zero Electron imports — 100% browser-safe and backward-compatible with `review_server.py`.
 */

export interface EditionSummary {
  editionId: string;
  lang: 'en' | 'zh' | string;
  label: string;
  slug: string;
  title: string;
  projectDir: string;
  projectFile: string;
  projectFileName: string;
  outDir: string;
  chapterCount: number;
  sceneCount: number;
  enabledSceneCount: number;
  durationSec: number;
  hasPreviewBundle: boolean;
  previewMode: string;
  bundleVersion: string;
  hasStoryboard: boolean;
  storyboardPath: string;
  hasCover?: boolean;
  coverPath?: string;
  thumbKind?: 'cover' | 'qa' | 'storyboard' | '';
  hasPublishGuideHtml?: boolean;
  publishGuideHtmlPath?: string;
  publishGuideHtmlName?: string;
  publishGuideHtmlRelPath?: string;
  hasMasterMp4: boolean;
  mp4Path: string;
  srtPath: string;
  zhSrtPath: string;
  approvedCount: number;
  noteCount: number;
  cacheBytes: number;
  renderCacheBytes?: number;
  previewCacheBytes?: number;
  ttsCacheBytes?: number;
  updatedAt: number;
}

export interface HyperframesDirRef {
  projectDir: string;
  projectName: string;
}

export interface ProjectSummary {
  projectDir: string;
  projectName: string;
  folderName: string;
  defaultEditionId: string;
  editions: EditionSummary[];
  hyperframesDirs?: HyperframesDirRef[];
  totalCacheBytes: number;
  renderCacheBytes?: number;
  previewCacheBytes?: number;
  ttsCacheBytes?: number;
  updatedAt: number;
  lastOpenedAt?: number;
  lastEditionId?: string;
}

export interface LiveStudioEntry {
  port: number;
  slug: string;
  projectDir: string;
  projectTitle: string;
  engine: string;
}

export interface HyperframesPreviewEntry {
  pid: number;
  port: number;
  projectDir: string;
  projectName: string;
  parentProjectDir: string;
  parentProjectName: string;
  serverUrl: string;
  studioUrl: string;
  rssBytes: number;
  nodeRssBytes: number;
  chromeRssBytes: number;
  processCount: number;
  nodeProcessCount: number;
  chromeProcessCount: number;
  uptime: string;
  version: string;
  inRecentProjects: boolean;
}

export interface HyperframesStoppedEntry {
  projectDir: string;
  projectName: string;
  parentProjectDir: string;
  parentProjectName: string;
  source: 'recent-project' | 'stopped-history' | string;
  inRecentProjects: boolean;
  updatedAt: number;
}

export interface HyperframesStatusResponse {
  ok: boolean;
  cliAvailable: boolean;
  cliPath: string;
  summary: {
    runningCount: number;
    totalProcessCount: number;
    totalNodeProcessCount: number;
    totalChromeProcessCount: number;
    totalRssBytes: number;
    totalNodeRssBytes: number;
    totalChromeRssBytes: number;
    stoppedCount: number;
  };
  running: HyperframesPreviewEntry[];
  stopped: HyperframesStoppedEntry[];
}

export interface JobInfo {
  id: string;
  kind: string;
  label: string;
  projectDir: string;
  editionId: string;
  slug: string;
  outDir: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  progress: number;
  stage: string;
  startedAt: number;
  finishedAt?: number | null;
  returnCode?: number | null;
  error?: string;
  outputPath?: string;
  logCount?: number;
  logs?: string[];
  newLogs?: string[];
}

export interface WorkspaceEnvironment {
  skillRoot: string;
  pythonBin: string;
  nodeBin?: string;
  nodeReady?: boolean;
  ffmpegBin: string;
  ffmpegReady: boolean;
  chromePath: string;
  chromeReady: boolean;
  mlxDaemonOnline: boolean;
  mlxLoadedModels?: string[];
  ttsServerOnline?: boolean;
  ttsModelLoaded?: boolean;
  ttsRssBytes?: number;
  ttsModelName?: string;
}

export interface WorkspaceStatusResponse {
  ok: boolean;
  workspaceMode: boolean;
  activeProject: ProjectSummary | null;
  activeEdition: EditionSummary | null;
  recentProjects: ProjectSummary[];
  jobs: JobInfo[];
  environment: WorkspaceEnvironment;
}

export interface FieldSpec {
  type: 'string' | 'number' | 'boolean' | 'tone' | 'mode' | 'enum' | 'media' | 'json';
  section: 'header' | 'specific';
  options?: string[];
  cjkBudget?: { target: number; max: number; kind: 'pill' | 'title' | 'detail' };
}

export interface PrimitiveSpec {
  headerKeys: string[];
  specificKeys: string[];
  modes: string[];
  fields: Record<string, FieldSpec>;
}

export interface EditorSpecs {
  primitives: Record<string, PrimitiveSpec>;
  tones: string[];
  mediaFields: string[];
  availableAvatarMoods: string[];
  avatarPackName: string;
  sceneTotalCjkLimit: number;
}

export interface EditHistoryStatus {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undoLabel: string;
  redoLabel: string;
  lastWrittenHash: string;
  externalChanged: boolean;
}

export interface DirtyTtsItem {
  sceneId: string;
  clauseIndex: number;
  reason: string;
  currentTts?: string;
  stagedTts?: string;
}

export interface RawProjectJson {
  slug?: string;
  title?: string;
  archetype?: string;
  voice_mode?: string;
  fps?: number;
  speed_factor?: number;
  pause_scale?: number;
  show_subtitles?: boolean;
  show_waveform?: boolean;
  subtitle_font_size?: number;
  chapter_hud_font_size?: number;
  waveform_style?: string;
  avatar?: unknown;
  voice?: string;
  default_voice?: string;
  default_preset?: string;
  bgm?: unknown;
  ambient_bed?: boolean;
  sfx_gain_db?: number;
  coherent_group_tts?: boolean;
  auto_mood_presets?: boolean;
  chapters: Array<{
    title?: string;
    voice?: string;
    pause_scale?: number;
    chapter_tail_pause_ms?: number;
    scenes: Array<{
      id: string;
      primitive: string;
      disabled?: boolean;
      avatar?: boolean;
      avatarMood?: string;
      avatarMoodDurationSec?: number;
      pause_after_ms?: number;
      pause_scale?: number;
      voice?: string;
      preset?: string;
      speed?: number;
      sfx?: boolean | string | Record<string, any>;
      data?: Record<string, any>;
      clauses: Array<string | Record<string, any>>;
    }>;
  }>;
}

export interface EditorSourceResponse {
  ok: boolean;
  projectDir: string;
  projectFile: string;
  outDir: string;
  editionId: string;
  lang: string;
  slug: string;
  sourceHash: string;
  source: RawProjectJson;
  lintWarnings: string[];
  schemaError: string;
  history: EditHistoryStatus;
  dirtyTts: DirtyTtsItem[];
  specs: EditorSpecs;
}

export interface PatchOp {
  op:
    | 'update_scene_data'
    | 'update_scene_meta'
    | 'update_clause'
    | 'update_project_meta'
    | 'reorder_scenes';
  [key: string]: any;
}

export interface PatchResponse {
  ok: boolean;
  conflict?: boolean;
  error?: string;
  tier?: 'instant' | 'restitch' | 'resynth';
  needsRebuild?: string;
  sourceHash?: string;
  bundleVersion?: string;
  lintWarnings?: string[];
  history?: EditHistoryStatus;
  dirtyTts?: DirtyTtsItem[];
  source?: RawProjectJson;
}

export interface BgmTrackItem {
  id: string;
  name: string;
  fileName: string;
  file: string;
  scope: 'shared' | 'project';
  durationSec: number;
  sizeBytes: number;
  streamUrl: string;
  note: string;
  license?: string;
  source?: string;
}

export interface BgmSegmentItem {
  file: string;
  from_chapter: number;
  to_chapter: number;
  gain_db: number;
  duck_db?: number;
  resolvedPath?: string;
  resolvedName?: string;
  exists?: boolean;
}

export interface BgmChapterOption {
  index: number;
  title: string;
  sceneCount: number;
  firstSceneId?: string;
  lastSceneId?: string;
}

export interface BgmNormalizedConfig {
  enabled: boolean;
  mode?: 'single' | 'segments';
  file: string;
  gain_db: number;
  duck_db: number;
  crossfade_sec?: number;
  segments?: BgmSegmentItem[];
  mute_scenes: string[];
  fade_in_sec: number;
  fade_out_sec: number;
  resolvedPath: string;
  resolvedName: string;
  exists: boolean;
}

export interface BgmSceneOption {
  id: string;
  chapterIndex: number;
  primitive: string;
  label: string;
}

export interface BgmLibraryResponse {
  ok: boolean;
  sharedDir: string;
  sharedDirExists: boolean;
  projectBgmDir: string;
  currentBgm: BgmNormalizedConfig;
  chapters?: BgmChapterOption[];
  scenes: BgmSceneOption[];
  tracks: BgmTrackItem[];
}

export interface SaveProjectBgmResponse {
  ok: boolean;
  bgm: BgmNormalizedConfig;
  rawBgm: Record<string, any>;
  sourceHash: string;
  lintWarnings: string[];
  history?: EditHistoryStatus;
  remixed?: boolean;
  needsTtsRebuild?: boolean;
  mode?: string;
  bundleVersion?: string;
  masterAudioFile?: string;
  chapterAudioFiles?: string[];
  elapsedMs?: number;
  message?: string;
}

export interface BgmRemixProgressResponse {
  ok: boolean;
  active: boolean;
  phase: 'idle' | 'saving' | 'loading_engine' | 'mixing_chapter' | 'mastering_bundle' | 'done' | 'error' | string;
  percent: number;
  stepLabel: string;
  chapterCurrent: number;
  chapterTotal: number;
  elapsedMs: number;
}

export interface SetProjectAvatarResponse {
  ok: boolean;
  avatarEnabled: boolean;
  rawAvatar: unknown;
  packName: string;
  sourceHash: string;
  bundleVersion: string;
  lintWarnings: string[];
  history?: EditHistoryStatus;
}

export interface SetProjectWaveformResponse {
  ok: boolean;
  showWaveform: boolean;
  waveformStyle: string;
  sourceHash: string;
  bundleVersion: string;
  lintWarnings: string[];
  history?: EditHistoryStatus;
}

export interface VStudioDesktopAPI {
  isDesktop: boolean;
  platform: string;
  openProjectDialog: () => Promise<string | null>;
  consumePendingOpen?: () => Promise<{ targetPath: string; editionId?: string } | null>;
  pickAssetDialog: (kind?: 'image' | 'video' | 'audio' | 'any') => Promise<string | null>;
  revealInFinder: (targetPath: string) => Promise<void>;
  openPath: (targetPath: string) => Promise<string | void>;
  openSharedBgmDir?: () => Promise<{ dir: string; error: string }>;
  notify: (title: string, body: string, revealPath?: string) => Promise<void>;
  getPathForFile?: (file: File) => string;
  onMenuAction: (cb: (action: string, payload?: any) => void) => () => void;
  onOpenExternalProject: (cb: (targetPath: string, editionId?: string) => void) => () => void;
}

declare global {
  interface Window {
    vstudio_workspace?: boolean;
    vstudioDesktop?: VStudioDesktopAPI;
  }
}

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

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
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

export const workspaceApi = {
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
    crf?: number;
    x264Preset?: 'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast' | 'medium' | 'slow';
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
