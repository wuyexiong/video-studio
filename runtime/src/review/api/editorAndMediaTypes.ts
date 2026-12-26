/**
 * Micro-Editor, Raw Project JSON, BGM Studio & Canvas Overlay DTO contracts.
 */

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
