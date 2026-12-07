import type { ChapterRenderPayload, ClauseTiming, DiffSceneWindow, StudioScene } from '../core/types';
import { hasDistinctPhoneticTts, hasEnglishText } from '../core/reviewHud';

export interface IndexedClause {
  key: string;
  chapterIndex: number;
  sceneId: string;
  clauseIdx1: number;
  totalSceneClauses: number;
  displayText: string;
  ttsText: string;
  reviewText: string;
  hasReviewText: boolean;
  hasTtsDiff: boolean;
  hasEnglish: boolean;
  globalStartFrame: number;
  globalEndFrame: number;
  globalStartSec: number;
  globalEndSec: number;
}

export interface IndexedScene {
  globalNum: number;
  key: string;
  chapterIndex: number;
  chapterTitle: string;
  sceneId: string;
  primitive: string;
  diffStatus: 'added' | 'modified' | 'unchanged';
  hasEnglish: boolean;
  durationSec: number;
  globalStartFrame: number;
  globalEndFrame: number;
  globalStartSec: number;
  globalEndSec: number;
  clauses: IndexedClause[];
}

export interface IndexedChapter {
  chapterIndex: number;
  chapterTitle: string;
  fps: number;
  durationSec: number;
  startFrame: number;
  endFrame: number;
  durationFrames: number;
  startSec: number;
  scenes: IndexedScene[];
}

export interface FullTimelineIndex {
  fps: number;
  totalFrames: number;
  totalDurationSec: number;
  chapters: IndexedChapter[];
  scenes: IndexedScene[];
  clauses: IndexedClause[];
}

export interface DiffWindowSegment {
  window: DiffSceneWindow;
  startFrame: number;
  endFrame: number;
  durationFrames: number;
  chapterStartFrameInFull: number;
}

export interface DiffTimelineIndex {
  fps: number;
  totalFrames: number;
  segments: DiffWindowSegment[];
}

export interface ActivePlayheadLocation {
  chapter?: IndexedChapter;
  scene?: IndexedScene;
  clause?: IndexedClause;
  globalSec: number;
}

export interface ReviewNoteEntry {
  key: string;
  type: 'scene' | 'clause';
  chapterIndex: number;
  sceneId: string;
  clauseIdx?: number;
  primitive?: string;
  ts: string;
  text: string;
  ttsText?: string;
  tags: string[];
  note: string;
}

export function formatTimecode(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function buildFullTimelineIndex(chaptersRaw: ChapterRenderPayload[]): FullTimelineIndex {
  const list = Array.isArray(chaptersRaw) ? chaptersRaw : [];
  const fps = list[0]?.fps || 30;
  const chapters: IndexedChapter[] = [];
  const scenes: IndexedScene[] = [];
  const clauses: IndexedClause[] = [];

  let cursorFrame = 0;
  let globalSceneNum = 0;

  for (let cIdx = 0; cIdx < list.length; cIdx++) {
    const ch = list[cIdx];
    const chFps = ch.fps || fps;
    const chFrames = Math.max(30, Math.round((ch.chapterDurationSec || 5) * chFps));
    const chStartFrame = cursorFrame;
    const chEndFrame = chStartFrame + chFrames;
    const chStartSec = chStartFrame / chFps;
    const chNumber = ch.chapterIndex || cIdx + 1;
    const chTitle = ch.chapterTitle || `Chapter ${chNumber}`;
    const chScenes: IndexedScene[] = [];

    const rawScenes: StudioScene[] = Array.isArray(ch.scenes) ? ch.scenes : [];
    for (const sc of rawScenes) {
      globalSceneNum += 1;
      const scLocalStart = Math.max(0, Number(sc.start || 0));
      const scLocalEnd = Math.max(scLocalStart + 0.1, Number(sc.end || scLocalStart + (sc.duration || 3)));
      const scStartFrame = chStartFrame + Math.round(scLocalStart * chFps);
      const scEndFrame = Math.min(chEndFrame, Math.max(scStartFrame + 1, chStartFrame + Math.round(scLocalEnd * chFps)));
      const rawClauses: ClauseTiming[] = Array.isArray(sc.clauses) ? sc.clauses : [];
      const totalSceneClauses = Math.max(1, rawClauses.length);
      const scClauses: IndexedClause[] = [];

      for (let i = 0; i < rawClauses.length; i++) {
        const cl = rawClauses[i];
        const clIdx1 = (cl.clauseIndex ?? i) + 1;
        const clLocalStart = Math.max(0, Number(cl.start ?? scLocalStart));
        const clLocalEnd = Math.max(clLocalStart + 0.05, Number(cl.end ?? clLocalStart + 1));
        const clStartFrame = chStartFrame + Math.round(clLocalStart * chFps);
        const clEndFrame = Math.min(chEndFrame, Math.max(clStartFrame + 1, chStartFrame + Math.round(clLocalEnd * chFps)));
        const disp = String(cl.displayText || '').trim();
        const tts = String(cl.ttsText || '').trim();
        const rev = String(cl.reviewText || '').trim();
        const item: IndexedClause = {
          key: `${sc.id}_c${clIdx1}`,
          chapterIndex: chNumber,
          sceneId: sc.id,
          clauseIdx1: clIdx1,
          totalSceneClauses,
          displayText: disp,
          ttsText: tts,
          reviewText: rev,
          hasReviewText: Boolean(rev),
          hasTtsDiff: hasDistinctPhoneticTts(disp, tts),
          hasEnglish: hasEnglishText(disp, tts),
          globalStartFrame: clStartFrame,
          globalEndFrame: clEndFrame,
          globalStartSec: clStartFrame / chFps,
          globalEndSec: clEndFrame / chFps,
        };
        scClauses.push(item);
        clauses.push(item);
      }

      const diffSt = sc.diffStatus === 'added' || sc.diffStatus === 'modified' ? sc.diffStatus : 'unchanged';
      const indexedSc: IndexedScene = {
        globalNum: globalSceneNum,
        key: sc.id,
        chapterIndex: chNumber,
        chapterTitle: chTitle,
        sceneId: sc.id,
        primitive: sc.primitive,
        diffStatus: diffSt,
        hasEnglish: scClauses.some((c) => c.hasEnglish),
        durationSec: Number((sc.duration || scLocalEnd - scLocalStart).toFixed(1)),
        globalStartFrame: scStartFrame,
        globalEndFrame: scEndFrame,
        globalStartSec: scStartFrame / chFps,
        globalEndSec: scEndFrame / chFps,
        clauses: scClauses,
      };
      chScenes.push(indexedSc);
      scenes.push(indexedSc);
    }

    chapters.push({
      chapterIndex: chNumber,
      chapterTitle: chTitle,
      fps: chFps,
      durationSec: Number((ch.chapterDurationSec || 5).toFixed(1)),
      startFrame: chStartFrame,
      endFrame: chEndFrame,
      durationFrames: chFrames,
      startSec: chStartSec,
      scenes: chScenes,
    });
    cursorFrame = chEndFrame;
  }

  return {
    fps,
    totalFrames: Math.max(30, cursorFrame),
    totalDurationSec: Math.max(1, cursorFrame / fps),
    chapters,
    scenes,
    clauses,
  };
}

export function buildDiffTimelineIndex(
  fullIndex: FullTimelineIndex,
  diffWindows: DiffSceneWindow[]
): DiffTimelineIndex {
  const fps = fullIndex.fps || 30;
  const segments: DiffWindowSegment[] = [];
  let cursor = 0;

  for (const win of diffWindows || []) {
    const ch = fullIndex.chapters.find((c) => c.chapterIndex === win.chapterIndex) || fullIndex.chapters[0];
    const chFps = ch?.fps || fps;
    const chTotalFrames = ch ? ch.durationFrames : 150;
    const startF = Math.max(0, Math.round(win.clipStartSec * chFps));
    const endF = Math.min(chTotalFrames, Math.max(startF + 15, Math.round(win.clipEndSec * chFps)));
    const clipFrames = Math.max(15, endF - startF);
    segments.push({
      window: win,
      startFrame: cursor,
      endFrame: cursor + clipFrames,
      durationFrames: clipFrames,
      chapterStartFrameInFull: ch ? ch.startFrame : 0,
    });
    cursor += clipFrames;
  }

  return {
    fps,
    totalFrames: Math.max(30, cursor || Math.round(3 * fps)),
    segments,
  };
}

export function resolveActivePlayhead(
  index: FullTimelineIndex,
  globalFrame: number
): ActivePlayheadLocation {
  const f = Math.max(0, Math.min(index.totalFrames - 1, Math.floor(globalFrame || 0)));
  const globalSec = f / Math.max(1, index.fps);

  let activeChapter = index.chapters[0];
  for (let i = index.chapters.length - 1; i >= 0; i--) {
    if (f >= index.chapters[i].startFrame) {
      activeChapter = index.chapters[i];
      break;
    }
  }

  let activeScene = activeChapter?.scenes[0] || index.scenes[0];
  if (activeChapter && activeChapter.scenes.length > 0) {
    for (let i = activeChapter.scenes.length - 1; i >= 0; i--) {
      if (f >= activeChapter.scenes[i].globalStartFrame) {
        activeScene = activeChapter.scenes[i];
        break;
      }
    }
  }

  let activeClause: IndexedClause | undefined;
  if (activeScene && activeScene.clauses.length > 0) {
    const bridgeFrames = Math.round(0.38 * index.fps);
    const tailFrames = Math.round(0.14 * index.fps);
    for (let i = activeScene.clauses.length - 1; i >= 0; i--) {
      const c = activeScene.clauses[i];
      const nextC = activeScene.clauses[i + 1];
      const gap = nextC ? nextC.globalStartFrame - c.globalEndFrame : 9999;
      const holdEnd = gap > 0 && gap <= bridgeFrames ? nextC.globalStartFrame : c.globalEndFrame + tailFrames;
      if (f >= c.globalStartFrame - 1 && f <= holdEnd) {
        activeClause = c;
        break;
      }
    }
    if (!activeClause) {
      // Fallback to nearest preceding clause inside this scene so Shift+C always has context
      for (let i = activeScene.clauses.length - 1; i >= 0; i--) {
        if (f >= activeScene.clauses[i].globalStartFrame) {
          activeClause = activeScene.clauses[i];
          break;
        }
      }
      if (!activeClause) activeClause = activeScene.clauses[0];
    }
  }

  return { chapter: activeChapter, scene: activeScene, clause: activeClause, globalSec };
}

export function mapDiffFrameToFullFrame(
  diffIndex: DiffTimelineIndex,
  diffFrame: number
): number {
  if (!diffIndex.segments.length) return 0;
  const f = Math.max(0, Math.floor(diffFrame || 0));
  let seg = diffIndex.segments[0];
  for (let i = diffIndex.segments.length - 1; i >= 0; i--) {
    if (f >= diffIndex.segments[i].startFrame) {
      seg = diffIndex.segments[i];
      break;
    }
  }
  const offsetInsideSeg = Math.max(0, f - seg.startFrame);
  const clipStartLocalFrame = Math.max(0, Math.round(seg.window.clipStartSec * diffIndex.fps));
  return seg.chapterStartFrameInFull + clipStartLocalFrame + offsetInsideSeg;
}

export function formatSingleLocator(
  scene: IndexedScene,
  clause?: IndexedClause
): string {
  if (clause) {
    return `${scene.sceneId} 句#${clause.clauseIdx1}（${formatTimecode(clause.globalStartSec)} · 「${clause.displayText}」）：`;
  }
  return `${scene.sceneId}（${formatTimecode(scene.globalStartSec)} · ${scene.primitive}）：`;
}

export function formatReviewNotesMarkdown(
  slug: string,
  projectTitle: string,
  notesMap: Record<string, ReviewNoteEntry>
): string {
  const entries = Object.values(notesMap).filter(
    (e) => (e.tags && e.tags.length > 0) || Boolean((e.note || '').trim())
  );
  if (entries.length === 0) return '';

  entries.sort((a, b) => {
    if (a.chapterIndex !== b.chapterIndex) return a.chapterIndex - b.chapterIndex;
    const sa = parseInt((a.sceneId.match(/_s(\d+)/) || [])[1] || '0', 10);
    const sb = parseInt((b.sceneId.match(/_s(\d+)/) || [])[1] || '0', 10);
    if (sa !== sb) return sa - sb;
    if (a.sceneId !== b.sceneId) return a.sceneId.localeCompare(b.sceneId);
    return (a.clauseIdx || 0) - (b.clauseIdx || 0);
  });

  const lines: string[] = [
    `请按以下审片定位精准修改 ${slug}${projectTitle && projectTitle !== slug ? `（${projectTitle}）` : ''}：`,
  ];
  entries.forEach((fb, i) => {
    const tagStr = fb.tags.length > 0 ? `[${fb.tags.join(' / ')}] ` : '';
    const noteStr = (fb.note || '').trim();
    if (fb.type === 'scene') {
      lines.push(
        `${i + 1}. ${fb.sceneId}（${fb.ts} · ${fb.primitive || 'scene'}）：${tagStr}${noteStr || '需要调整'}`
      );
    } else {
      const ttsSuffix = fb.ttsText && hasDistinctPhoneticTts(fb.text, fb.ttsText) ? ` | TTS: ${fb.ttsText}` : '';
      lines.push(
        `${i + 1}. ${fb.sceneId} 句#${fb.clauseIdx}（${fb.ts} · 原句「${fb.text}」${ttsSuffix}）：${tagStr}${noteStr || '需要调整'}`
      );
    }
  });
  return lines.join('\n');
}

export function buildWaveformTimelineSamples(
  chaptersRaw: ChapterRenderPayload[],
  targetBins = 360
): number[] {
  const bins = Math.max(32, Math.min(1200, Math.floor(targetBins)));
  const list = Array.isArray(chaptersRaw) ? chaptersRaw : [];
  const frameEnergies: number[] = [];

  for (const ch of list) {
    const chFps = ch.fps || 30;
    const chFrames = Math.max(30, Math.round((ch.chapterDurationSec || 5) * chFps));
    const wf = Array.isArray(ch.waveform) ? ch.waveform : [];
    for (let f = 0; f < chFrames; f++) {
      const bars = wf[f];
      if (Array.isArray(bars) && bars.length > 0) {
        let sum = 0;
        for (let b = 0; b < bars.length; b++) sum += Number(bars[b] || 0);
        frameEnergies.push(sum / bars.length);
      } else {
        frameEnergies.push(0);
      }
    }
  }

  if (frameEnergies.length === 0) {
    return new Array(bins).fill(0);
  }

  const out: number[] = new Array(bins).fill(0);
  let peak = 0.001;
  for (let i = 0; i < bins; i++) {
    const fStart = Math.floor((i / bins) * frameEnergies.length);
    const fEnd = Math.max(fStart + 1, Math.floor(((i + 1) / bins) * frameEnergies.length));
    let maxV = 0;
    let avgV = 0;
    for (let f = fStart; f < Math.min(fEnd, frameEnergies.length); f++) {
      const v = frameEnergies[f];
      if (v > maxV) maxV = v;
      avgV += v;
    }
    avgV /= Math.max(1, fEnd - fStart);
    // Blend peak & mean so short plosives stay visible without crushing speech contour
    const blended = maxV * 0.65 + avgV * 0.35;
    out[i] = blended;
    if (blended > peak) peak = blended;
  }

  return out.map((v) => Math.max(0, Math.min(1, Number((v / peak).toFixed(4)))));
}

export function getAdjacentScene(
  index: FullTimelineIndex,
  currentSceneKey: string | undefined,
  delta: -1 | 1
): IndexedScene | undefined {
  if (!index.scenes.length) return undefined;
  const curIdx = index.scenes.findIndex((s) => s.key === currentSceneKey);
  if (curIdx < 0) return index.scenes[0];
  const nextIdx = Math.max(0, Math.min(index.scenes.length - 1, curIdx + delta));
  return index.scenes[nextIdx];
}

export interface InspectorFilterOptions {
  chapterFilter?: string;
  searchQuery?: string;
  ttsOnly?: boolean;
  englishOnly?: boolean;
  diffOnly?: boolean;
  unapprovedOnly?: boolean;
  markedOnly?: boolean;
  notes?: Record<string, ReviewNoteEntry>;
  approvedScenes?: Record<string, boolean>;
}

export interface FilteredSceneItem {
  sc: IndexedScene;
  clausesToRender: IndexedClause[];
  scHasNote: boolean;
  anyClNote: boolean;
  isOk: boolean;
}

export interface FilteredChapterGroup {
  ch: IndexedChapter;
  visibleScenes: FilteredSceneItem[];
}

export function filterTimelineChapters(
  chapters: IndexedChapter[],
  opts: InspectorFilterOptions
): FilteredChapterGroup[] {
  const chapterFilter = opts.chapterFilter ?? 'all';
  const qLower = (opts.searchQuery ?? '').trim().toLowerCase();
  const ttsOnly = Boolean(opts.ttsOnly);
  const englishOnly = Boolean(opts.englishOnly);
  const diffOnly = Boolean(opts.diffOnly);
  const unapprovedOnly = Boolean(opts.unapprovedOnly);
  const markedOnly = Boolean(opts.markedOnly);
  const notes = opts.notes ?? {};
  const approvedScenes = opts.approvedScenes ?? {};

  const groups: FilteredChapterGroup[] = [];
  for (const ch of chapters) {
    if (chapterFilter !== 'all' && chapterFilter !== String(ch.chapterIndex)) {
      continue;
    }
    const visibleScenes: FilteredSceneItem[] = [];
    for (const sc of ch.scenes) {
      const scHasNote = Boolean(notes[sc.key]);
      const anyClNote = sc.clauses.some((c) => Boolean(notes[c.key]));
      const isOk = Boolean(approvedScenes[sc.key]) && !scHasNote && !anyClNote;
      if (diffOnly && sc.diffStatus === 'unchanged') continue;
      if (unapprovedOnly && isOk) continue;
      if (markedOnly && !scHasNote && !anyClNote) continue;

      const matchedClauses = sc.clauses.filter((cl) => {
        if (ttsOnly && !cl.hasTtsDiff) return false;
        if (englishOnly && !cl.hasEnglish) return false;
        if (markedOnly && !notes[cl.key] && !scHasNote) return false;
        if (qLower) {
          const hay = `${sc.sceneId} ${sc.primitive} ${ch.chapterTitle} 句#${cl.clauseIdx1} ${cl.displayText} ${cl.ttsText} ${cl.reviewText}`.toLowerCase();
          return hay.includes(qLower);
        }
        return true;
      });
      const sceneMatches =
        !qLower || `${sc.sceneId} ${sc.primitive} ${ch.chapterTitle}`.toLowerCase().includes(qLower);

      if ((ttsOnly || englishOnly) && matchedClauses.length === 0) continue;
      if (qLower && !sceneMatches && matchedClauses.length === 0) continue;

      const clausesToRender =
        qLower && sceneMatches && matchedClauses.length === 0 ? sc.clauses : matchedClauses;
      visibleScenes.push({ sc, clausesToRender, scHasNote, anyClNote, isOk });
    }
    if (visibleScenes.length > 0) {
      groups.push({ ch, visibleScenes });
    }
  }
  return groups;
}
