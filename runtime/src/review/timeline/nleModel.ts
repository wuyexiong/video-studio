import {
  isSceneFullBleed,
  type ChapterRenderPayload,
  type CharTiming,
  type ClauseTiming,
  type StudioScene,
} from '../../core/types';
import { isAvatarVisibleOnScene } from '../../core/AvatarOverlay';
import { hasDistinctPhoneticTts, hasEnglishText } from '../../core/reviewHud';
import type { RawProjectJson } from '../desktopBridge';
import type { ReviewNoteEntry } from '../timelineIndex';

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

const KINETIC_SFX_PRIMITIVES = new Set<string>([
  'chapter_card',
  'synergy_puzzle_pair',
  'before_after_transformer',
  'focus_hud_demo',
  'spotlight_window_tour',
]);

const CLAUSE_MOOD_GAIN_DB: Record<string, number> = {
  alert: 1.1,
  emphasize: 1.0,
  question: 0.5,
  idea: 0.5,
  approve: 0.3,
  wait: -0.5,
  inspect: -0.4,
};

const BANNED_SFX_EXACT = new Set<string>([
  'error',
  'glitch',
  'glitch-1',
  'glitch-2',
  'glitch-3',
  'static',
  'buzz',
  'buzzer',
  'zap',
  'alarm',
  'siren',
  'screech',
  'white-noise',
  'whitenoise',
  'electric-static',
]);

const BANNED_SFX_RE =
  /(?:^|[-_.\s])(?:glitch\d*|error\d*|static|white[-_ ]?noise|electric[-_ ]?(?:shock|static|zap|buzz|storm)|zap|buzzer?|screech|siren|alarm|distort(?:ion|ed)?|crackle|harsh[-_ ]?noise)(?:$|[-_.\s])/i;

const AUDIO_EXT_RE = /\.(?:mp3|wav|m4a|ogg|flac|aac)$/i;

export function isBannedSfxName(rawName: string): boolean {
  const clean = String(rawName || '').trim();
  if (!clean) return false;
  const baseName = basenameOf(clean);
  const stem = AUDIO_EXT_RE.test(baseName) ? baseName.replace(AUDIO_EXT_RE, '') : baseName;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return (
    BANNED_SFX_EXACT.has(norm(baseName)) ||
    BANNED_SFX_EXACT.has(norm(stem)) ||
    BANNED_SFX_RE.test(baseName) ||
    BANNED_SFX_RE.test(stem)
  );
}

function basenameOf(p: string): string {
  const clean = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function extOf(p: string): string {
  const name = basenameOf(p);
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toUpperCase() : '';
}

function countTextUnits(text: string): { cjk: number; words: number; total: number; mainlyEn: boolean } {
  const s = String(text || '');
  const cjk = (s.match(/[\u4E00-\u9FFF\u3400-\u4DBF]/g) || []).length;
  const words = (
    s.replace(/[\u4E00-\u9FFF\u3400-\u4DBF]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []
  ).length;
  return { cjk, words, total: cjk + words, mainlyEn: words > cjk };
}

function estimateSfxDurationSec(name: string): number {
  const lower = name.toLowerCase();
  if (lower.includes('riser') || lower.includes('cinematic')) return 1.15;
  if (lower.includes('impact') || lower.includes('boom')) return 0.8;
  if (lower.includes('whoosh') || lower.includes('transition') || lower.includes('swoosh')) return 0.65;
  if (lower.includes('click') || lower.includes('pop') || lower.includes('ping') || lower.includes('tick')) return 0.42;
  return 0.58;
}

interface ParsedSfxCue {
  name: string;
  gainDb: number | null;
  offsetSec: number;
  align: 'start' | 'end';
}

function parseSfxCue(
  rawSfx: unknown,
  defaultKind: string,
  defaultGainDb: number | null
): ParsedSfxCue | null {
  if (rawSfx === false || rawSfx === null || rawSfx === undefined) return null;
  if (rawSfx === true) {
    return { name: defaultKind, gainDb: defaultGainDb, offsetSec: -0.045, align: 'start' };
  }
  if (typeof rawSfx === 'string') {
    const name = rawSfx.trim();
    const low = name.toLowerCase();
    if (!name || low === 'none' || low === 'off' || low === 'false' || low === 'mute' || low === 'silent') {
      return null;
    }
    const align: 'start' | 'end' = low === 'riser' || low === 'whoosh-cinematic' ? 'end' : 'start';
    return { name, gainDb: defaultGainDb, offsetSec: align === 'end' ? 0 : -0.045, align };
  }
  if (typeof rawSfx === 'object') {
    const obj = rawSfx as Record<string, any>;
    const name = String(obj.name || obj.file || defaultKind).trim();
    const low = name.toLowerCase();
    if (!name || low === 'none' || low === 'off' || low === 'false' || low === 'mute' || low === 'silent') {
      return null;
    }
    const gainDb = obj.gain_db !== undefined && obj.gain_db !== null ? Number(obj.gain_db) : defaultGainDb;
    const rawAlign = String(obj.align || (low === 'riser' || low === 'whoosh-cinematic' ? 'end' : 'start')).toLowerCase();
    const align: 'start' | 'end' = rawAlign === 'end' ? 'end' : 'start';
    const offsetSec =
      obj.offset_sec !== undefined && obj.offset_sec !== null
        ? Number(obj.offset_sec)
        : align === 'end'
        ? 0
        : -0.045;
    return {
      name,
      gainDb: Number.isFinite(gainDb) ? gainDb : defaultGainDb,
      offsetSec: Number.isFinite(offsetSec) ? offsetSec : 0,
      align,
    };
  }
  return null;
}

export function formatSmpteTimecode(sec: number, fps = 30, alwaysShowHours = false): string {
  const safeFps = Math.max(1, Math.round(fps || 30));
  const safeSec = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalFrames = Math.round(safeSec * safeFps);
  const ff = totalFrames % safeFps;
  const totalWholeSec = Math.floor(totalFrames / safeFps);
  const ss = totalWholeSec % 60;
  const mm = Math.floor(totalWholeSec / 60) % 60;
  const hh = Math.floor(totalWholeSec / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (alwaysShowHours || hh > 0) {
    return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
  }
  return `${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

export function formatRulerTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const roundedTenths = Math.round(safe * 10);
  const mm = Math.floor(roundedTenths / 600);
  const remTenths = roundedTenths % 600;
  const wholeSec = Math.floor(remTenths / 10);
  const tenth = remTenths % 10;
  const ssStr =
    tenth === 0 ? String(wholeSec).padStart(2, '0') : `${String(wholeSec).padStart(2, '0')}.${tenth}`;
  return `${String(mm).padStart(2, '0')}:${ssStr}`;
}

export function computeRulerTicks(
  pxPerSec: number,
  totalDurationSec: number,
  fps = 30,
  windowStartSec?: number,
  windowEndSec?: number
): RulerTick[] {
  const safePx = Math.max(0.1, pxPerSec);
  const steps = [0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  let majorStep = 10;
  for (const cand of steps) {
    if (cand * safePx >= 78) {
      majorStep = cand;
      break;
    }
    majorStep = cand;
  }
  const subDivs = majorStep >= 10 ? 5 : majorStep >= 2 ? 4 : majorStep >= 1 ? 5 : 2;
  const minorStep = majorStep / subDivs;
  const ticks: RulerTick[] = [];
  const totalSteps = Math.ceil(totalDurationSec / minorStep);
  const startStep =
    windowStartSec !== undefined && Number.isFinite(windowStartSec)
      ? Math.max(0, Math.floor(Math.max(0, windowStartSec) / minorStep))
      : 0;
  const endStep =
    windowEndSec !== undefined && Number.isFinite(windowEndSec)
      ? Math.min(totalSteps, Math.ceil(Math.max(0, windowEndSec) / minorStep))
      : totalSteps;
  for (let i = startStep; i <= endStep; i++) {
    const sec = Number((i * minorStep).toFixed(4));
    if (sec > totalDurationSec + 0.001) break;
    const major = i % subDivs === 0;
    ticks.push({
      sec,
      frame: Math.round(sec * fps),
      major,
      label: major ? formatRulerTime(sec) : '',
    });
  }
  return ticks;
}

export function buildNleTimelineModel(
  chaptersRaw: ChapterRenderPayload[],
  rawProject: RawProjectJson | null | undefined,
  notes: Record<string, ReviewNoteEntry> = {},
  approvedScenes: Record<string, boolean> = {},
  masterAudioFile = ''
): NleTimelineModel {
  const list = Array.isArray(chaptersRaw) ? chaptersRaw : [];
  const fps = list[0]?.fps || rawProject?.fps || 30;

  // Map raw scenes by sceneId and collect disabled scenes
  const rawSceneById = new Map<string, { rawCh: any; rawSc: any; chapterIdx: number }>();
  const disabledScenes: Array<{ chapterIndex: number; sceneId: string; primitive: string; clauseCount: number }> = [];
  if (rawProject && Array.isArray(rawProject.chapters)) {
    rawProject.chapters.forEach((rawCh, cIdx) => {
      for (const rawSc of rawCh.scenes || []) {
        if (!rawSc?.id) continue;
        if (rawSc.disabled) {
          disabledScenes.push({
            chapterIndex: cIdx + 1,
            sceneId: rawSc.id,
            primitive: rawSc.primitive || 'unknown',
            clauseCount: Array.isArray(rawSc.clauses) ? rawSc.clauses.length : 0,
          });
        } else {
          rawSceneById.set(rawSc.id, { rawCh, rawSc, chapterIdx: cIdx + 1 });
        }
      }
    });
  }

  const hasRawProject = Boolean(rawProject && Array.isArray(rawProject.chapters));
  const isPassthroughMode = String(rawProject?.voice_mode || '').trim().toLowerCase() === 'passthrough';
  const defaultVoice = String(rawProject?.default_voice || rawProject?.voice || 'default');
  const defaultPreset = String(rawProject?.default_preset || 'default');
  const rawDefaultSpeed = Number(rawProject?.speed_factor);
  const defaultSpeed = Number.isFinite(rawDefaultSpeed) && rawDefaultSpeed > 0 ? rawDefaultSpeed : 1.0;
  const rawProjectPauseScale = Number(rawProject?.pause_scale);
  const projectPauseScale =
    Number.isFinite(rawProjectPauseScale) && rawProjectPauseScale > 0 ? rawProjectPauseScale : 1.0;
  const defaultSfxGainDb =
    rawProject?.sfx_gain_db !== undefined && rawProject?.sfx_gain_db !== null
      ? Number(rawProject.sfx_gain_db)
      : null;

  const chapters: NleChapterMarker[] = [];
  const videoClips: NleVideoClip[] = [];
  const mediaClips: NleMediaClip[] = [];
  const overlayClips: NleOverlayClip[] = [];
  const subtitleClips: NleSubtitleClip[] = [];
  const pauseGaps: NlePauseGap[] = [];
  const voiceClips: NleVoiceClip[] = [];
  const sfxClips: NleSfxClip[] = [];
  const bgmClips: NleBgmClip[] = [];
  const noteMarkers: NleNoteMarker[] = [];

  const assetMap = new Map<string, NleMediaAsset>();
  const registerAsset = (
    key: string,
    category: NleAssetCategory,
    name: string,
    path: string,
    detail: string,
    clipId: string,
    frame: number,
    sel?: NleSelectionRef,
    warn = false
  ) => {
    const prev = assetMap.get(key);
    if (prev) {
      prev.usageCount += 1;
      if (clipId && !prev.clipIds.includes(clipId)) prev.clipIds.push(clipId);
      if (warn) prev.warn = true;
    } else {
      assetMap.set(key, {
        key,
        category,
        name,
        path,
        detail,
        usageCount: 1,
        clipIds: clipId ? [clipId] : [],
        firstFrame: frame,
        firstSelection: sel,
        warn,
      });
    }
  };

  let cursorFrame = 0;
  let globalSceneNum = 0;
  const energyList: number[] = [];
  let totalCjk = 0;
  let totalWords = 0;
  let totalSpeechSec = 0;

  for (let cIdx = 0; cIdx < list.length; cIdx++) {
    const ch = list[cIdx];
    const chFps = ch.fps || fps;
    const chFrames = Math.max(30, Math.round((ch.chapterDurationSec || 5) * chFps));
    const chStartFrame = cursorFrame;
    const chEndFrame = chStartFrame + chFrames;
    const chStartSec = chStartFrame / chFps;
    const chEndSec = chEndFrame / chFps;
    const chNumber = ch.chapterIndex || cIdx + 1;
    const chTitle = ch.chapterTitle || `Chapter ${chNumber}`;

    // Collect frame-level waveform energy for A1 canvas rendering
    const wf = Array.isArray(ch.waveform) ? ch.waveform : [];
    for (let f = 0; f < chFrames; f++) {
      const bars = wf[f];
      if (Array.isArray(bars) && bars.length > 0) {
        let sum = 0;
        let maxB = 0;
        for (let b = 0; b < bars.length; b++) {
          const v = Number(bars[b] || 0);
          sum += v;
          if (v > maxB) maxB = v;
        }
        energyList.push(maxB * 0.6 + (sum / bars.length) * 0.4);
      } else {
        energyList.push(0);
      }
    }

    const chId = `ch_${chNumber}`;
    const rawScenes: StudioScene[] = Array.isArray(ch.scenes) ? ch.scenes : [];
    chapters.push({
      id: chId,
      chapterIndex: chNumber,
      title: chTitle,
      startFrame: chStartFrame,
      endFrame: chEndFrame,
      startSec: chStartSec,
      endSec: chEndSec,
      durationSec: Number((chEndSec - chStartSec).toFixed(2)),
      sceneCount: rawScenes.length,
      audioFile: ch.audioFile || '',
      fps: chFps,
    });

    if (ch.audioFile) {
      registerAsset(
        `audio:${ch.audioFile}`,
        'audio',
        `Ch${String(chNumber).padStart(2, '0')} 混音轨`,
        ch.audioFile,
        `${(chEndSec - chStartSec).toFixed(1)}s · 48kHz WAV`,
        '',
        chStartFrame,
        { kind: 'chapter', id: chId }
      );
    }

    // Register avatar sprite pack once (matches AvatarOverlay: requires enabled !== false and sprites.idle)
    const chapterHasAvatar = Boolean(
      ch.avatar && ch.avatar.enabled !== false && ch.avatar.sprites && Boolean(ch.avatar.sprites.idle)
    );
    if (chapterHasAvatar && ch.avatar) {
      const packName = ch.avatar.packName || 'Avatar Pack';
      const spriteCount = Object.keys(ch.avatar.sprites).length;
      if (!assetMap.has(`avatar:${packName}`)) {
        assetMap.set(`avatar:${packName}`, {
          key: `avatar:${packName}`,
          category: 'avatar',
          name: packName,
          path: `${spriteCount} 种情绪立绘 (${Object.keys(ch.avatar.sprites).slice(0, 4).join(', ')}${spriteCount > 4 ? '…' : ''})`,
          detail: `${ch.avatar.sizePx || 200}px · ${ch.avatar.position || 'bottom_left'}`,
          usageCount: 0,
          clipIds: [],
          firstFrame: chStartFrame,
        });
      }
    }

    // If chapter has no avatar enabled, emit a chapter-level HUD/Waveform overlay clip on V3 so V3 stays informative
    if (!chapterHasAvatar && (ch.showWaveform !== false || ch.showSubtitles !== false)) {
      overlayClips.push({
        id: `ov_hud_ch${chNumber}`,
        overlayKind: 'hud',
        sceneId: rawScenes[0]?.id || chId,
        chapterIndex: chNumber,
        label: ch.showWaveform !== false ? `HUD + 波形 (${ch.waveformStyle || 'silk_prism'})` : '章节顶栏 HUD',
        mood: '',
        packName: '',
        position: 'top_left / bottom_right',
        shape: 'hud',
        glowMode: 'none',
        motion: 'spring',
        sizePx: ch.chapterHudFontSize || 40,
        waveformStyle: String(ch.waveformStyle || 'silk_prism'),
        showWaveform: ch.showWaveform !== false,
        showSubtitles: ch.showSubtitles !== false,
        startFrame: chStartFrame,
        endFrame: chEndFrame,
        startSec: chStartSec,
        endSec: chEndSec,
        durationSec: Number((chEndSec - chStartSec).toFixed(2)),
      });
    }

    // Flatten chapter clauses for inter-clause gap checks
    for (let sIdx = 0; sIdx < rawScenes.length; sIdx++) {
      const sc = rawScenes[sIdx];
      globalSceneNum += 1;
      const scLocalStart = Math.max(0, Number(sc.start || 0));
      const scLocalEnd = Math.max(scLocalStart + 0.1, Number(sc.end || scLocalStart + (sc.duration || 3)));
      const scStartFrame = chStartFrame + Math.round(scLocalStart * chFps);
      const scEndFrame = Math.min(chEndFrame, Math.max(scStartFrame + 1, chStartFrame + Math.round(scLocalEnd * chFps)));
      const scStartSec = scStartFrame / chFps;
      const scEndSec = scEndFrame / chFps;
      const scDurSec = Number((scEndSec - scStartSec).toFixed(2));

      const rawRef = rawSceneById.get(sc.id);
      const rawSc = rawRef?.rawSc;
      const rawCh = rawRef?.rawCh;
      const scData = (sc.data && typeof sc.data === 'object' ? sc.data : {}) as Record<string, any>;

      const isFullBleed = isSceneFullBleed(sc.primitive, scData);

      const scClauses: ClauseTiming[] = Array.isArray(sc.clauses) ? sc.clauses : [];
      const scHasNote =
        Boolean(notes[sc.id]) ||
        scClauses.some((cl, i) => Boolean(notes[`${sc.id}_c${(cl.clauseIndex ?? i) + 1}`]));
      const approvalStatus: 'approved' | 'flagged' | 'pending' = scHasNote
        ? 'flagged'
        : approvedScenes[sc.id]
        ? 'approved'
        : 'pending';

      const blurZoneCount = Array.isArray(scData.blurZones) ? scData.blurZones.length : 0;
      const focusSeqCount = Array.isArray(scData.focusSequence) ? scData.focusSequence.length : 0;
      const hasFocusBox = Boolean(scData.focusBox && typeof scData.focusBox === 'object');

      // V2 Media clips extracted from scene.data
      const mediaFields: Array<{ key: string; role: NleMediaClip['mediaRole'] }> = [
        { key: 'videoFile', role: 'video' },
        { key: 'imageFile', role: 'image' },
        { key: 'secondaryImageFile', role: 'image_secondary' },
        { key: 'avatarFile', role: 'avatar_media' },
      ];
      let sceneMediaCount = 0;
      for (const mf of mediaFields) {
        const ref = scData[mf.key];
        if (typeof ref === 'string' && ref.trim()) {
          sceneMediaCount += 1;
          const filePath = ref.trim();
          const fileName = basenameOf(filePath);
          const ext = extOf(filePath) || (mf.role === 'video' ? 'MP4' : 'IMG');
          const mClipId = `med_${sc.id}_${mf.key}`;
          const assetKey = `media:${filePath}`;
          mediaClips.push({
            id: mClipId,
            assetKey,
            sceneId: sc.id,
            chapterIndex: chNumber,
            mediaRole: mf.role,
            filePath,
            fileName,
            ext,
            startFrame: scStartFrame,
            endFrame: scEndFrame,
            startSec: scStartSec,
            endSec: scEndSec,
            durationSec: scDurSec,
            mode: String(scData.mode || ''),
            fullBleed: isFullBleed,
            focusKeyframeCount: focusSeqCount,
            hasFocusBox,
            blurZoneCount,
            primitive: sc.primitive,
          });
          registerAsset(
            assetKey,
            mf.role === 'video' ? 'video' : 'image',
            fileName,
            filePath,
            `${ext}${focusSeqCount > 0 ? ` · ${focusSeqCount}聚焦` : ''}${blurZoneCount > 0 ? ` · ${blurZoneCount}脱敏` : ''}`,
            mClipId,
            scStartFrame,
            { kind: 'media', id: mClipId }
          );
        }
      }

      const avatarVis = isAvatarVisibleOnScene(ch.avatar, sc);
      const scMood = String(sc.avatarMood || 'neutral');

      // V1 Video / Scene clip
      const vClipId = `vid_${sc.id}`;
      videoClips.push({
        id: vClipId,
        sceneId: sc.id,
        globalNum: globalSceneNum,
        chapterIndex: chNumber,
        chapterTitle: chTitle,
        primitive: sc.primitive,
        startFrame: scStartFrame,
        endFrame: scEndFrame,
        startSec: scStartSec,
        endSec: scEndSec,
        durationSec: scDurSec,
        diffStatus: sc.diffStatus === 'added' || sc.diffStatus === 'modified' ? sc.diffStatus : 'unchanged',
        approvalStatus,
        clauseCount: scClauses.length,
        leadText: String(scClauses[0]?.displayText || '').trim(),
        transitionKind: isFullBleed ? 'fade_only_full_bleed' : 'stage_spring',
        isFullBleed,
        mediaCount: sceneMediaCount,
        hasFocusCamera: focusSeqCount > 0 || hasFocusBox,
        blurZoneCount,
        avatarEnabled: avatarVis,
        avatarMood: scMood,
        rawData: scData,
      });

      // V3 Avatar overlay clip(s) per scene
      if (avatarVis && ch.avatar) {
        const ovId = `ov_av_${sc.id}`;
        const packName = ch.avatar.packName || 'Avatar Pack';
        const clauseMoods = scClauses.map((c) => c.avatarMood).filter(Boolean) as string[];
        const moodLabel =
          clauseMoods.length > 0
            ? Array.from(new Set([scMood, ...clauseMoods])).join(' → ')
            : scMood;
        overlayClips.push({
          id: ovId,
          overlayKind: 'avatar',
          sceneId: sc.id,
          chapterIndex: chNumber,
          label: `Avatar: ${moodLabel}`,
          mood: moodLabel,
          packName,
          position: ch.avatar.position || 'bottom_left',
          shape: ch.avatar.shape || 'sticker',
          glowMode: ch.avatar.glowMode || 'mood',
          motion: ch.avatar.motion || 'editorial',
          sizePx: ch.avatar.sizePx || 200,
          waveformStyle: String(ch.waveformStyle || 'silk_prism'),
          showWaveform: ch.showWaveform !== false,
          showSubtitles: ch.showSubtitles !== false,
          startFrame: scStartFrame,
          endFrame: scEndFrame,
          startSec: scStartSec,
          endSec: scEndSec,
          durationSec: scDurSec,
        });
        const avAsset = assetMap.get(`avatar:${packName}`);
        if (avAsset) {
          avAsset.usageCount += 1;
          avAsset.clipIds.push(ovId);
          if (!avAsset.firstSelection) {
            avAsset.firstSelection = { kind: 'overlay', id: ovId };
            avAsset.firstFrame = scStartFrame;
          }
        }
      }

      // Scene-level SFX (A2) — mirrors chapter_builders.py:147-156 & audio_fx.py:372-385
      // Only synthesized in clone mode when rawProject is available; align='end' anchors SFX tail to scStartSec
      const defaultSceneSfxKind = sIdx === 0 ? 'warm_pop' : 'soft_transition';
      const rawScSfx = rawSc?.sfx;
      let sceneSfxCue: (ParsedSfxCue & { source: 'auto' | 'scene' }) | null = null;
      if (hasRawProject && !isPassthroughMode) {
        if (rawScSfx === undefined || rawScSfx === null) {
          if (sIdx === 0 || KINETIC_SFX_PRIMITIVES.has(sc.primitive)) {
            sceneSfxCue = {
              name: defaultSceneSfxKind,
              gainDb: defaultSfxGainDb,
              offsetSec: -0.045,
              align: 'start',
              source: 'auto',
            };
          }
        } else {
          const parsed = parseSfxCue(rawScSfx, defaultSceneSfxKind, defaultSfxGainDb);
          if (parsed) sceneSfxCue = { ...parsed, source: 'scene' };
        }
      }

      if (sceneSfxCue) {
        const trigSec = Math.max(chStartSec + 0.01, scStartSec + sceneSfxCue.offsetSec);
        const estDur = estimateSfxDurationSec(sceneSfxCue.name);
        const startSec = sceneSfxCue.align === 'end' ? Math.max(chStartSec, trigSec - estDur) : trigSec;
        const endSec =
          sceneSfxCue.align === 'end'
            ? Math.min(chEndSec, Math.max(startSec + 0.2, trigSec))
            : Math.min(chEndSec, startSec + estDur);
        const sfxStartFrame = Math.max(chStartFrame, Math.round(startSec * chFps));
        const sfxEndFrame = Math.min(chEndFrame, Math.max(sfxStartFrame + 6, Math.round(endSec * chFps)));
        const sfxId = `sfx_sc_${sc.id}`;
        const assetKey = `sfx:${sceneSfxCue.name}`;
        const warn = isBannedSfxName(sceneSfxCue.name);
        sfxClips.push({
          id: sfxId,
          assetKey,
          name: sceneSfxCue.name,
          source: sceneSfxCue.source,
          sceneId: sc.id,
          chapterIndex: chNumber,
          align: sceneSfxCue.align,
          offsetMs: Math.round(sceneSfxCue.offsetSec * 1000),
          gainDb: sceneSfxCue.gainDb,
          triggerSec: Number(trigSec.toFixed(3)),
          startFrame: sfxStartFrame,
          endFrame: sfxEndFrame,
          startSec: sfxStartFrame / chFps,
          endSec: sfxEndFrame / chFps,
          durationSec: Number(((sfxEndFrame - sfxStartFrame) / chFps).toFixed(2)),
          audioHygieneWarn: warn,
        });
        registerAsset(
          assetKey,
          'sfx',
          sceneSfxCue.name,
          sceneSfxCue.source === 'auto' ? '原语自动音效' : '场景 SFX 音效',
          warn ? '建议替换为纪录片白名单音效' : `${sceneSfxCue.align === 'end' ? '尾对齐' : '首对齐'}`,
          sfxId,
          sfxStartFrame,
          { kind: 'sfx', id: sfxId },
          warn
        );
      }

      // Clauses -> T1 Subtitles, A1 Voice clips, Pause Gaps, Clause-level A2 SFX
      const rawScPauseScale = Number(rawSc?.pause_scale ?? rawCh?.pause_scale ?? projectPauseScale);
      const scPauseScale = Number.isFinite(rawScPauseScale) && rawScPauseScale > 0 ? rawScPauseScale : projectPauseScale;
      const rawScSpeed = Number(rawSc?.speed);
      const scSpeed = Number.isFinite(rawScSpeed) && rawScSpeed > 0 ? rawScSpeed : defaultSpeed;
      const rawClausesList = Array.isArray(rawSc?.clauses) ? rawSc.clauses : [];

      for (let i = 0; i < scClauses.length; i++) {
        const cl = scClauses[i];
        const rawClIdx = cl.clauseIndex ?? i;
        const clIdx1 = rawClIdx + 1;
        const clauseKey = `${sc.id}_c${clIdx1}`;
        const rawClCandidate = rawClausesList[rawClIdx] ?? rawClausesList[i];
        const rawClObj =
          typeof rawClCandidate === 'object' && rawClCandidate !== null
            ? (rawClCandidate as Record<string, any>)
            : null;

        const clLocalStart = Math.max(0, Number(cl.start ?? scLocalStart));
        const clLocalEnd = Math.max(clLocalStart + 0.05, Number(cl.end ?? clLocalStart + 1));
        const clStartFrame = chStartFrame + Math.round(clLocalStart * chFps);
        const clEndFrame = Math.min(chEndFrame, Math.max(clStartFrame + 2, chStartFrame + Math.round(clLocalEnd * chFps)));
        const clStartSec = clStartFrame / chFps;
        const clEndSec = clEndFrame / chFps;
        const clDurSec = Math.max(0.05, clEndSec - clStartSec);

        // Compute actual gap to next clause (or next scene's first clause / scene end)
        let nextStartSec = scEndSec;
        const isSceneEnd = i === scClauses.length - 1;
        if (i + 1 < scClauses.length) {
          nextStartSec = chStartSec + Math.max(0, Number(scClauses[i + 1].start ?? scLocalEnd));
        } else if (sIdx + 1 < rawScenes.length && rawScenes[sIdx + 1].clauses?.length) {
          nextStartSec = chStartSec + Math.max(0, Number(rawScenes[sIdx + 1].clauses[0].start ?? scLocalEnd));
        }
        const gapAfterMs = Math.max(0, Math.round((nextStartSec - clEndSec) * 1000));

        const disp = String(cl.displayText || '').trim();
        const tts = String(cl.ttsText || '').trim();
        const rev = String(cl.reviewText || '').trim();
        const units = countTextUnits(disp);
        totalCjk += units.cjk;
        totalWords += units.words;
        totalSpeechSec += clDurSec;
        const paceLabel =
          units.total > 0 && clDurSec > 0
            ? `${(units.total / clDurSec).toFixed(1)} ${units.mainlyEn ? '词/秒' : '字/秒'}`
            : '-';

        const globalChars: NleCharTimingGlobal[] = (Array.isArray(cl.chars) ? cl.chars : []).map((chItem) => {
          const gs = chStartSec + Number(chItem.start || 0);
          const ge = chStartSec + Number(chItem.end || 0);
          return {
            text: String(chItem.text || ''),
            start: Number(chItem.start || 0),
            end: Number(chItem.end || 0),
            globalStartSec: Number(gs.toFixed(3)),
            globalEndSec: Number(ge.toFixed(3)),
            durationMs: Math.max(0, Math.round((ge - gs) * 1000)),
          };
        });

        subtitleClips.push({
          id: `sub_${clauseKey}`,
          clauseKey,
          sceneId: sc.id,
          chapterIndex: chNumber,
          clauseIdx1: clIdx1,
          totalSceneClauses: Math.max(1, scClauses.length),
          displayText: disp,
          ttsText: tts,
          reviewText: rev,
          hasReviewText: Boolean(rev),
          hasTtsDiff: hasDistinctPhoneticTts(disp, tts),
          hasEnglish: hasEnglishText(disp, tts),
          unitCount: units.total,
          paceLabel,
          gapAfterMs,
          startFrame: clStartFrame,
          endFrame: clEndFrame,
          startSec: clStartSec,
          endSec: clEndSec,
          durationSec: Number(clDurSec.toFixed(2)),
          chars: globalChars,
          hasNote: Boolean(notes[clauseKey]),
        });

        // Explicit pause gap block when >= 140ms
        const gapEndFrame = Math.min(chEndFrame, Math.round(nextStartSec * chFps));
        if (gapAfterMs >= 140 && gapEndFrame > clEndFrame + 1) {
          const isChapterEnd = isSceneEnd && sIdx === rawScenes.length - 1;
          const overrideRaw =
            rawClObj?.pause_after_ms ??
            rawClObj?.pause_ms ??
            (isSceneEnd ? rawSc?.pause_after_ms : null) ??
            (isChapterEnd ? rawCh?.chapter_tail_pause_ms : null);
          const overrideNum = overrideRaw !== undefined && overrideRaw !== null ? Number(overrideRaw) : NaN;
          pauseGaps.push({
            id: `gap_${clauseKey}`,
            sceneId: sc.id,
            chapterIndex: chNumber,
            afterClauseKey: clauseKey,
            afterClauseIdx1: clIdx1,
            isSceneEnd,
            durationMs: gapAfterMs,
            startFrame: clEndFrame,
            endFrame: gapEndFrame,
            startSec: clEndSec,
            endSec: gapEndFrame / chFps,
            overrideMs: Number.isFinite(overrideNum) ? overrideNum : null,
            pauseScale: scPauseScale,
          });
        }

        // A1 Voice clip
        const effMood = String(cl.avatarMood || sc.avatarMood || '').trim().toLowerCase();
        const moodGainDb =
          effMood && CLAUSE_MOOD_GAIN_DB[effMood] !== undefined
            ? CLAUSE_MOOD_GAIN_DB[effMood]
            : sc.primitive === 'chapter_card'
            ? -0.4
            : 0;
        const voiceName = String(cl.voice || rawClObj?.voice || rawSc?.voice || rawCh?.voice || defaultVoice);
        const presetName = String(cl.preset || rawClObj?.preset || rawSc?.preset || defaultPreset);

        const voiceClipId = `vox_${clauseKey}`;
        voiceClips.push({
          id: voiceClipId,
          clauseKey,
          sceneId: sc.id,
          chapterIndex: chNumber,
          clauseIdx1: clIdx1,
          voice: voiceName,
          preset: presetName,
          speed: scSpeed,
          moodGainDb,
          moodSource: effMood || (sc.primitive === 'chapter_card' ? 'chapter_card' : 'neutral'),
          pauseAfterMs: gapAfterMs,
          pauseScale: scPauseScale,
          chapterAudioFile: ch.audioFile || '',
          displayText: disp,
          ttsText: tts,
          startFrame: clStartFrame,
          endFrame: clEndFrame,
          startSec: clStartSec,
          endSec: clEndSec,
          durationSec: Number(clDurSec.toFixed(2)),
        });
        if (ch.audioFile) {
          const chAudioAsset = assetMap.get(`audio:${ch.audioFile}`);
          if (chAudioAsset && !chAudioAsset.clipIds.includes(voiceClipId)) {
            chAudioAsset.clipIds.push(voiceClipId);
          }
        }

        // Clause-level SFX (A2) — mirrors chapter_builders.py:230-234 (align='end' anchors SFX tail to clStartSec)
        if (hasRawProject && !isPassthroughMode && rawClObj && rawClObj.sfx !== undefined && rawClObj.sfx !== null) {
          const parsedClSfx = parseSfxCue(rawClObj.sfx, 'click-soft', defaultSfxGainDb);
          if (parsedClSfx) {
            const trigSec = Math.max(chStartSec + 0.01, clStartSec + parsedClSfx.offsetSec);
            const estDur = estimateSfxDurationSec(parsedClSfx.name);
            const sSec = parsedClSfx.align === 'end' ? Math.max(chStartSec, trigSec - estDur) : trigSec;
            const eSec =
              parsedClSfx.align === 'end'
                ? Math.min(chEndSec, Math.max(sSec + 0.2, trigSec))
                : Math.min(chEndSec, sSec + estDur);
            const sf = Math.max(chStartFrame, Math.round(sSec * chFps));
            const ef = Math.min(chEndFrame, Math.max(sf + 6, Math.round(eSec * chFps)));
            const sfxId = `sfx_cl_${clauseKey}`;
            const assetKey = `sfx:${parsedClSfx.name}`;
            const warn = isBannedSfxName(parsedClSfx.name);
            sfxClips.push({
              id: sfxId,
              assetKey,
              name: parsedClSfx.name,
              source: 'clause',
              sceneId: sc.id,
              clauseKey,
              clauseIdx1: clIdx1,
              chapterIndex: chNumber,
              align: parsedClSfx.align,
              offsetMs: Math.round(parsedClSfx.offsetSec * 1000),
              gainDb: parsedClSfx.gainDb,
              triggerSec: Number(trigSec.toFixed(3)),
              startFrame: sf,
              endFrame: ef,
              startSec: sf / chFps,
              endSec: ef / chFps,
              durationSec: Number(((ef - sf) / chFps).toFixed(2)),
              audioHygieneWarn: warn,
            });
            registerAsset(
              assetKey,
              'sfx',
              parsedClSfx.name,
              '分句 SFX 音效',
              warn ? '建议替换为纪录片白名单音效' : `${parsedClSfx.align === 'end' ? '尾对齐' : '首对齐'}`,
              sfxId,
              sf,
              { kind: 'sfx', id: sfxId },
              warn
            );
          }
        }
      }
    }

    cursorFrame = chEndFrame;
  }

  const totalFrames = Math.max(30, cursorFrame);
  const totalDurationSec = Math.max(1, totalFrames / fps);

  // Normalize frameEnergies into Float32Array
  const frameEnergies = new Float32Array(totalFrames);
  let peakE = 0.001;
  for (let i = 0; i < Math.min(totalFrames, energyList.length); i++) {
    if (energyList[i] > peakE) peakE = energyList[i];
  }
  for (let i = 0; i < Math.min(totalFrames, energyList.length); i++) {
    frameEnergies[i] = Math.max(0, Math.min(1, energyList[i] / peakE));
  }

  // Register master audio if available (binds all A1 voice clipIds so Media Pool click highlights timeline)
  if (masterAudioFile) {
    const masterKey = `audio_master:${masterAudioFile}`;
    assetMap.set(masterKey, {
      key: masterKey,
      category: 'audio',
      name: '全片主混音 (Master)',
      path: masterAudioFile,
      detail: `${totalDurationSec.toFixed(1)}s · 整片合并音轨`,
      usageCount: Math.max(1, voiceClips.length),
      clipIds: voiceClips.map((v) => v.id),
      firstFrame: voiceClips[0]?.startFrame ?? 0,
      firstSelection: voiceClips[0] ? { kind: 'voice', id: voiceClips[0].id } : undefined,
    });
  }

  // Prune avatar pack assets that ended up hidden on every scene (usageCount === 0)
  for (const [k, asset] of Array.from(assetMap.entries())) {
    if (asset.category === 'avatar' && asset.usageCount === 0) {
      assetMap.delete(k);
    }
  }

  // Sort SFX cues chronologically so external label spacing & navigation are deterministic
  sfxClips.sort((a, b) => a.startFrame - b.startFrame || a.endFrame - b.endFrame);

  // A3 BGM & Ambient Bed — mirrors scripts/vstudio/audio_fx.py:249-367
  const sceneById = new Map(videoClips.map((v) => [v.sceneId, v]));
  if (hasRawProject && !isPassthroughMode) {
    const rawBgm = rawProject?.bgm;
    let resolvedBgm = false;
    if (typeof rawBgm === 'string' || (typeof rawBgm === 'object' && rawBgm !== null)) {
      const bObj = typeof rawBgm === 'string' ? { file: rawBgm } : (rawBgm as Record<string, any>);
      const isEnabled = bObj.enabled !== false;
      const bgmFile = isEnabled ? String(bObj.file || bObj.path || '').trim() : '';
      if (bgmFile) {
        resolvedBgm = true;
        const rawGain = bObj.gain_db !== undefined ? Number(bObj.gain_db) : -28;
        const rawDuck = bObj.duck_db !== undefined ? Number(bObj.duck_db) : -7;
        const rawFadeIn = bObj.fade_in_sec !== undefined ? Number(bObj.fade_in_sec) : 0.8;
        const rawFadeOut = bObj.fade_out_sec !== undefined ? Number(bObj.fade_out_sec) : 1.2;
        const safeGainDb = Number.isFinite(rawGain) ? rawGain : -28;
        const safeDuckDb = Number.isFinite(rawDuck) ? rawDuck : -7;
        const safeFadeInSec = Number.isFinite(rawFadeIn) ? rawFadeIn : 0.8;
        const safeFadeOutSec = Number.isFinite(rawFadeOut) ? rawFadeOut : 1.2;
        const loop = bObj.loop !== undefined ? Boolean(bObj.loop) : true;
        const muteScenes: string[] = Array.isArray(bObj.mute_scenes)
          ? bObj.mute_scenes.map((x: unknown) => String(x || '').trim()).filter(Boolean)
          : [];
        const rawLead = bObj.mute_lead_sec !== undefined ? Number(bObj.mute_lead_sec) : 0.85;
        const muteLeadSec = Number.isFinite(rawLead) ? Math.max(0, Math.min(3.0, rawLead)) : 0.85;
        const muteFrameSpans: NleBgmMuteSpan[] = [];
        for (const sid of muteScenes) {
          const vClip = sceneById.get(sid);
          if (!vClip) continue;
          const mStart = Math.max(0, vClip.startFrame - Math.round(muteLeadSec * fps));
          const mEnd = Math.min(totalFrames, vClip.endFrame);
          if (mEnd > mStart) {
            muteFrameSpans.push({ sceneId: sid, startFrame: mStart, endFrame: mEnd });
          }
        }
        muteFrameSpans.sort((a, b) => a.startFrame - b.startFrame);

        const bgmId = 'bgm_main';
        const assetKey = `bgm:${bgmFile}`;
        bgmClips.push({
          id: bgmId,
          assetKey,
          kind: 'bgm',
          label: basenameOf(bgmFile),
          filePath: bgmFile,
          gainDb: safeGainDb,
          duckDb: safeDuckDb,
          fadeInSec: safeFadeInSec,
          fadeOutSec: safeFadeOutSec,
          loop,
          muteScenes,
          muteFrameSpans,
          startFrame: 0,
          endFrame: totalFrames,
          startSec: 0,
          endSec: totalDurationSec,
          durationSec: Number(totalDurationSec.toFixed(2)),
        });
        registerAsset(
          assetKey,
          'audio',
          `BGM · ${basenameOf(bgmFile)}`,
          bgmFile,
          `${safeGainDb} dB · 人声闪避 ${safeDuckDb} dB${muteScenes.length ? ` · ${muteScenes.length}幕静音` : ''}`,
          bgmId,
          0,
          { kind: 'bgm', id: bgmId }
        );
      }
    }
    if (!resolvedBgm && rawProject?.ambient_bed) {
      const ambId = 'bgm_ambient_bed';
      bgmClips.push({
        id: ambId,
        assetKey: 'bgm:ambient_bed',
        kind: 'ambient_bed',
        label: 'Ambient Bed (柔和环境音床)',
        filePath: 'procedural://ambient_bed',
        gainDb: -32,
        duckDb: 0,
        fadeInSec: 0.45,
        fadeOutSec: 0.45,
        loop: true,
        muteScenes: [],
        muteFrameSpans: [],
        startFrame: 0,
        endFrame: totalFrames,
        startSec: 0,
        endSec: totalDurationSec,
        durationSec: Number(totalDurationSec.toFixed(2)),
      });
    }
  }

  // Disabled scenes in Media Pool
  for (const ds of disabledScenes) {
    assetMap.set(`disabled:${ds.sceneId}`, {
      key: `disabled:${ds.sceneId}`,
      category: 'disabled_scene',
      name: ds.sceneId,
      path: `Ch${String(ds.chapterIndex).padStart(2, '0')} · ${ds.primitive}`,
      detail: `已禁用 · ${ds.clauseCount} 句`,
      usageCount: 0,
      clipIds: [],
      firstFrame: 0,
    });
  }

  // Review Note Markers
  const subByKey = new Map(subtitleClips.map((s) => [s.clauseKey, s]));
  for (const entry of Object.values(notes)) {
    const sc = sceneById.get(entry.sceneId);
    if (!sc) continue;
    const cl = entry.type === 'clause' && entry.clauseIdx ? subByKey.get(`${entry.sceneId}_c${entry.clauseIdx}`) : undefined;
    const frame = cl ? cl.startFrame : sc.startFrame;
    noteMarkers.push({
      id: `note_${entry.key}`,
      noteKey: entry.key,
      sceneId: entry.sceneId,
      clauseIdx: entry.clauseIdx,
      chapterIndex: entry.chapterIndex,
      type: entry.type,
      frame,
      sec: frame / fps,
      tags: entry.tags || [],
      note: entry.note || '',
      text: entry.text || '',
    });
  }
  noteMarkers.sort((a, b) => a.frame - b.frame);

  const totalUnits = totalCjk + totalWords;
  const mainlyEn = totalWords > totalCjk;
  const avgPaceLabel =
    totalSpeechSec > 0 && totalUnits > 0
      ? `${(totalUnits / totalSpeechSec).toFixed(1)} ${mainlyEn ? '词/秒' : '字/秒'}`
      : '-';

  return {
    fps,
    totalFrames,
    totalDurationSec,
    hasRawProject,
    isPassthroughMode,
    chapters,
    videoClips,
    mediaClips,
    overlayClips,
    subtitleClips,
    pauseGaps,
    voiceClips,
    sfxClips,
    bgmClips,
    noteMarkers,
    mediaAssets: Array.from(assetMap.values()),
    disabledScenes,
    frameEnergies,
    stats: {
      chapterCount: chapters.length,
      sceneCount: videoClips.length,
      disabledSceneCount: disabledScenes.length,
      clauseCount: subtitleClips.length,
      mediaClipCount: mediaClips.length,
      sfxCount: sfxClips.length,
      bgmCount: bgmClips.length,
      noteCount: noteMarkers.length,
      avgPaceLabel,
    },
  };
}

export function collectSnapFrames(model: NleTimelineModel): number[] {
  const set = new Set<number>([0, model.totalFrames - 1]);
  for (const ch of model.chapters) {
    set.add(ch.startFrame);
    set.add(ch.endFrame);
  }
  for (const v of model.videoClips) {
    set.add(v.startFrame);
    set.add(v.endFrame);
  }
  for (const s of model.subtitleClips) {
    set.add(s.startFrame);
    set.add(s.endFrame);
  }
  for (const n of model.noteMarkers) {
    set.add(n.frame);
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function snapFrameIfNear(
  rawFrame: number,
  snapFrames: number[],
  pxPerSec: number,
  fps: number,
  thresholdPx = 7
): number {
  if (!snapFrames.length) return rawFrame;
  const maxDeltaFrames = Math.max(1, Math.round((thresholdPx / Math.max(0.1, pxPerSec)) * fps));
  // Binary search nearest snap point
  let lo = 0;
  let hi = snapFrames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (snapFrames[mid] < rawFrame) lo = mid + 1;
    else hi = mid;
  }
  let best = rawFrame;
  let bestDist = maxDeltaFrames + 1;
  for (const idx of [lo - 1, lo, lo + 1]) {
    if (idx < 0 || idx >= snapFrames.length) continue;
    const d = Math.abs(snapFrames[idx] - rawFrame);
    if (d < bestDist) {
      bestDist = d;
      best = snapFrames[idx];
    }
  }
  return bestDist <= maxDeltaFrames ? best : rawFrame;
}

export function formatInspectorRawValue(v: unknown, maxLen = 140): string {
  if (v === undefined) return 'undefined';
  if (v === null) return 'null';
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
    return String(v);
  }
  try {
    const serialized = JSON.stringify(v);
    if (serialized === undefined) return String(v);
    return serialized.length > maxLen ? `${serialized.slice(0, maxLen)}…` : serialized;
  } catch {
    return '[Unserializable]';
  }
}

export function formatInspectorRawJson(obj: unknown): string {
  try {
    const serialized = JSON.stringify(obj, null, 2);
    return serialized ?? 'undefined';
  } catch {
    return '[Unserializable]';
  }
}

export interface TimelinePlayerSyncInput {
  isInitialMount: boolean;
  contextChanged: boolean;
  initialFrame: number;
  previousFrame: number;
  totalFrames: number;
}

export interface TimelinePlayerSyncResult {
  targetFrame: number;
  resetPlaybackState: boolean;
  clearTransientUi: boolean;
}

export function resolveTimelinePlayerSync(input: TimelinePlayerSyncInput): TimelinePlayerSyncResult {
  const maxFrame = Math.max(0, Math.round(input.totalFrames || 1) - 1);
  const clamp = (f: number) => Math.max(0, Math.min(maxFrame, Math.round(Number.isFinite(f) ? f : 0)));
  if (input.isInitialMount) {
    return {
      targetFrame: clamp(input.initialFrame),
      resetPlaybackState: true,
      clearTransientUi: false,
    };
  }
  if (input.contextChanged) {
    return {
      targetFrame: 0,
      resetPlaybackState: true,
      clearTransientUi: true,
    };
  }
  return {
    targetFrame: clamp(input.previousFrame),
    resetPlaybackState: true,
    clearTransientUi: false,
  };
}

export const NLE_ABSOLUTE_MIN_PX_PER_SEC = 0.25;
export const NLE_MAX_PX_PER_SEC = 180;

export function computeFitPxPerSec(viewportWidth: number, totalDurationSec: number): number {
  const usable = Math.max(320, viewportWidth - 32);
  const dur = Math.max(1, Number.isFinite(totalDurationSec) ? totalDurationSec : 1);
  return Math.max(NLE_ABSOLUTE_MIN_PX_PER_SEC, Math.min(120, usable / dur));
}

export function computeEffectiveMinPx(fitPxPerSec: number): number {
  return Math.max(NLE_ABSOLUTE_MIN_PX_PER_SEC, Math.min(2.5, fitPxPerSec * 0.92));
}

export function pxPerSecToSliderValue(px: number, minPx: number): number {
  const safeMin = Math.max(0.1, minPx);
  const lo = Math.log(safeMin);
  const hi = Math.log(NLE_MAX_PX_PER_SEC);
  const cur = Math.log(Math.max(safeMin, Math.min(NLE_MAX_PX_PER_SEC, px)));
  return Math.round(((cur - lo) / Math.max(0.01, hi - lo)) * 100);
}

export function sliderValueToPxPerSec(val: number, minPx: number): number {
  const safeMin = Math.max(0.1, minPx);
  const lo = Math.log(safeMin);
  const hi = Math.log(NLE_MAX_PX_PER_SEC);
  const t = Math.max(0, Math.min(1, val / 100));
  return Math.exp(lo + t * (hi - lo));
}

export function computeSafeLoopRange(
  startFrame: number,
  endFrame: number,
  totalFrames: number,
  label: string
): { startFrame: number; endFrame: number; label: string } {
  const maxFrame = Math.max(1, Math.round(totalFrames || 1) - 1);
  let safeStart = Math.max(0, Math.min(maxFrame, Math.round(startFrame)));
  let safeEnd = Math.min(maxFrame, Math.max(safeStart + 2, Math.round(endFrame) - 1));
  if (safeEnd <= safeStart) {
    safeStart = Math.max(0, safeEnd - 2);
  }
  return { startFrame: safeStart, endFrame: safeEnd, label };
}

export function computeFitBox16x9(availW: number, availH: number): { width: number; height: number } {
  const safeW = Math.max(0, Number.isFinite(availW) ? availW : 0);
  const safeH = Math.max(0, Number.isFinite(availH) ? availH : 0);
  if (safeW <= 0 || safeH <= 0) return { width: 0, height: 0 };
  const targetW = Math.min(safeW, (safeH * 16) / 9);
  const targetH = (targetW * 9) / 16;
  return {
    width: Math.max(1, Math.floor(targetW)),
    height: Math.max(1, Math.floor(targetH)),
  };
}
