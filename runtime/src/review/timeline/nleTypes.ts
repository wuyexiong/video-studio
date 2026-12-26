import type { CharTiming } from '../../core/types';

export type NleTrackId =
  | 'markers'
  | 'subtitles'
  | 'overlays'
  | 'media'
  | 'video'
  | 'voice'
  | 'sfx'
  | 'bgm';

export type NleClipKind =
  | 'chapter'
  | 'note'
  | 'subtitle'
  | 'pause'
  | 'overlay'
  | 'media'
  | 'video'
  | 'voice'
  | 'sfx'
  | 'bgm';

export interface NleTrackDef {
  id: NleTrackId;
  code: string;
  label: string;
  group: 'meta' | 'text' | 'video' | 'audio';
  accent: string;
  defaultHeight: number;
  collapsedHeight: number;
}

export const NLE_TRACK_DEFS: NleTrackDef[] = [
  { id: 'markers', code: 'M', label: '章节与标记', group: 'meta', accent: '#94A3B8', defaultHeight: 28, collapsedHeight: 22 },
  { id: 'subtitles', code: 'T1', label: '字幕轨', group: 'text', accent: '#F59E0B', defaultHeight: 42, collapsedHeight: 24 },
  { id: 'overlays', code: 'V3', label: '角色 / HUD', group: 'video', accent: '#06B6D4', defaultHeight: 32, collapsedHeight: 22 },
  { id: 'media', code: 'V2', label: '媒体素材', group: 'video', accent: '#6366F1', defaultHeight: 34, collapsedHeight: 22 },
  { id: 'video', code: 'V1', label: '主视频 / 分幕', group: 'video', accent: '#3B82F6', defaultHeight: 50, collapsedHeight: 26 },
  { id: 'voice', code: 'A1', label: '配音人声', group: 'audio', accent: '#22C55E', defaultHeight: 58, collapsedHeight: 26 },
  { id: 'sfx', code: 'A2', label: 'SFX 音效', group: 'audio', accent: '#A855F7', defaultHeight: 34, collapsedHeight: 22 },
  { id: 'bgm', code: 'A3', label: 'BGM / 环境音', group: 'audio', accent: '#14B8A6', defaultHeight: 34, collapsedHeight: 22 },
];

export interface NleSelectionRef {
  kind: NleClipKind;
  id: string;
}

export interface NleChapterMarker {
  id: string;
  chapterIndex: number;
  title: string;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  sceneCount: number;
  audioFile: string;
  fps: number;
}

export interface NleVideoClip {
  id: string;
  sceneId: string;
  globalNum: number;
  chapterIndex: number;
  chapterTitle: string;
  primitive: string;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  diffStatus: 'added' | 'modified' | 'unchanged';
  approvalStatus: 'approved' | 'flagged' | 'pending';
  clauseCount: number;
  leadText: string;
  transitionKind: 'stage_spring' | 'fade_only_full_bleed';
  isFullBleed: boolean;
  mediaCount: number;
  hasFocusCamera: boolean;
  blurZoneCount: number;
  avatarEnabled: boolean;
  avatarMood: string;
  rawData: Record<string, any>;
}

export interface NleMediaClip {
  id: string;
  assetKey: string;
  sceneId: string;
  chapterIndex: number;
  mediaRole: 'video' | 'image' | 'image_secondary' | 'avatar_media';
  filePath: string;
  fileName: string;
  ext: string;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  mode: string;
  fullBleed: boolean;
  focusKeyframeCount: number;
  hasFocusBox: boolean;
  blurZoneCount: number;
  primitive: string;
}

export interface NleOverlayClip {
  id: string;
  overlayKind: 'avatar' | 'hud';
  sceneId: string;
  chapterIndex: number;
  label: string;
  mood: string;
  packName: string;
  position: string;
  shape: string;
  glowMode: string;
  motion: string;
  sizePx: number;
  waveformStyle: string;
  showWaveform: boolean;
  showSubtitles: boolean;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface NleCharTimingGlobal extends CharTiming {
  globalStartSec: number;
  globalEndSec: number;
  durationMs: number;
}

export interface NleSubtitleClip {
  id: string;
  clauseKey: string;
  sceneId: string;
  chapterIndex: number;
  clauseIdx1: number;
  totalSceneClauses: number;
  displayText: string;
  ttsText: string;
  reviewText: string;
  hasReviewText: boolean;
  hasTtsDiff: boolean;
  hasEnglish: boolean;
  unitCount: number;
  paceLabel: string;
  gapAfterMs: number;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  chars: NleCharTimingGlobal[];
  hasNote: boolean;
}

export interface NlePauseGap {
  id: string;
  sceneId: string;
  chapterIndex: number;
  afterClauseKey: string;
  afterClauseIdx1: number;
  isSceneEnd: boolean;
  durationMs: number;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  overrideMs: number | null;
  pauseScale: number;
}

export interface NleVoiceClip {
  id: string;
  clauseKey: string;
  sceneId: string;
  chapterIndex: number;
  clauseIdx1: number;
  voice: string;
  preset: string;
  speed: number;
  moodGainDb: number;
  moodSource: string;
  pauseAfterMs: number;
  pauseScale: number;
  chapterAudioFile: string;
  displayText: string;
  ttsText: string;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface NleSfxClip {
  id: string;
  assetKey: string;
  name: string;
  source: 'auto' | 'scene' | 'clause';
  sceneId: string;
  clauseKey?: string;
  clauseIdx1?: number;
  chapterIndex: number;
  align: 'start' | 'end';
  offsetMs: number;
  gainDb: number | null;
  triggerSec: number;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  audioHygieneWarn: boolean;
}

export interface NleBgmMuteSpan {
  sceneId: string;
  startFrame: number;
  endFrame: number;
}

export interface NleBgmClip {
  id: string;
  assetKey: string;
  kind: 'bgm' | 'ambient_bed';
  label: string;
  filePath: string;
  gainDb: number;
  duckDb: number;
  fadeInSec: number;
  fadeOutSec: number;
  loop: boolean;
  muteScenes: string[];
  muteFrameSpans: NleBgmMuteSpan[];
  segmentIndex?: number;
  fromChapter?: number;
  toChapter?: number;
  crossfadeSec?: number;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface NleNoteMarker {
  id: string;
  noteKey: string;
  sceneId: string;
  clauseIdx?: number;
  chapterIndex: number;
  type: 'scene' | 'clause';
  frame: number;
  sec: number;
  tags: string[];
  note: string;
  text: string;
}

export type NleAssetCategory = 'video' | 'image' | 'audio' | 'sfx' | 'avatar' | 'disabled_scene';

export interface NleMediaAsset {
  key: string;
  category: NleAssetCategory;
  name: string;
  path: string;
  detail: string;
  usageCount: number;
  clipIds: string[];
  firstFrame: number;
  firstSelection?: NleSelectionRef;
  warn?: boolean;
}

export interface NleTimelineModel {
  fps: number;
  totalFrames: number;
  totalDurationSec: number;
  hasRawProject: boolean;
  isPassthroughMode: boolean;
  chapters: NleChapterMarker[];
  videoClips: NleVideoClip[];
  mediaClips: NleMediaClip[];
  overlayClips: NleOverlayClip[];
  subtitleClips: NleSubtitleClip[];
  pauseGaps: NlePauseGap[];
  voiceClips: NleVoiceClip[];
  sfxClips: NleSfxClip[];
  bgmClips: NleBgmClip[];
  noteMarkers: NleNoteMarker[];
  mediaAssets: NleMediaAsset[];
  disabledScenes: Array<{ chapterIndex: number; sceneId: string; primitive: string; clauseCount: number }>;
  frameEnergies: Float32Array;
  stats: {
    chapterCount: number;
    sceneCount: number;
    disabledSceneCount: number;
    clauseCount: number;
    mediaClipCount: number;
    sfxCount: number;
    bgmCount: number;
    noteCount: number;
    avgPaceLabel: string;
  };
}

export interface RulerTick {
  sec: number;
  frame: number;
  major: boolean;
  label: string;
}

export type NleRegisterAssetFn = (
  key: string,
  category: NleAssetCategory,
  name: string,
  path: string,
  detail: string,
  clipId: string,
  frame: number,
  sel?: NleSelectionRef,
  warn?: boolean
) => void;
