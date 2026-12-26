/**
 * Workspace Hub, HyperFrames, Jobs & Native Preload DTO contracts.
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
