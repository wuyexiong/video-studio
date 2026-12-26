import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChapterRenderPayload } from '../../core/types';
import {
  filterTimelineChapters,
  formatTimecode,
  resolveActivePlayhead,
  type FullTimelineIndex,
  type ActivePlayheadLocation,
  type ReviewNoteEntry,
  type IndexedScene,
} from '../timelineIndex';
import type {
  WaveformHoverInfo,
  WaveformNoteMarker,
  WaveformSceneBand,
} from '../WaveformScrubBar';
import type { ViewMode } from './useReviewPlaybackAndLoop';

export function useReviewFiltersAndScroll(params: {
  chapters: ChapterRenderPayload[];
  fullIndex: FullTimelineIndex;
  activeLocation: ActivePlayheadLocation;
  activeScene: IndexedScene | undefined;
  viewMode: ViewMode;
  notes: Record<string, ReviewNoteEntry>;
  approvedScenes: Record<string, boolean>;
}) {
  const { chapters, fullIndex, activeLocation, activeScene, viewMode, notes, approvedScenes } = params;

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [autoFollow, setAutoFollow] = useState<boolean>(true);
  const [englishOnly, setEnglishOnly] = useState<boolean>(false);
  const [ttsOnly, setTtsOnly] = useState<boolean>(false);
  const [diffOnly, setDiffOnly] = useState<boolean>(false);
  const [unapprovedOnly, setUnapprovedOnly] = useState<boolean>(false);
  const [markedOnly, setMarkedOnly] = useState<boolean>(false);

  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const deckScrollRef = useRef<HTMLDivElement | null>(null);
  const lastAutoScrollKeyRef = useRef<string>('');

  const resetAllFilters = useCallback(() => {
    setChapterFilter('all');
    setSearchQuery('');
    setEnglishOnly(false);
    setTtsOnly(false);
    setDiffOnly(false);
    setUnapprovedOnly(false);
    setMarkedOnly(false);
  }, []);

  const clearSecondaryFilters = useCallback(() => {
    setChapterFilter('all');
    setEnglishOnly(false);
    setTtsOnly(false);
    setDiffOnly(false);
    setUnapprovedOnly(false);
    setMarkedOnly(false);
  }, []);

  useEffect(() => {
    if (!autoFollow || viewMode === 'storyboard') return;
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) return;
    const scKey = activeLocation.scene?.key || '';
    const clKey = activeLocation.clause?.key || '';
    const trackKey = `${scKey}|${clKey}`;
    if (!scKey || trackKey === lastAutoScrollKeyRef.current) return;

    const activeChIdx = activeLocation.scene?.chapterIndex;
    if (
      activeChIdx &&
      chapterFilter !== 'all' &&
      chapterFilter !== String(activeChIdx) &&
      !searchQuery.trim() &&
      !englishOnly &&
      !ttsOnly &&
      !markedOnly &&
      !diffOnly &&
      !unapprovedOnly
    ) {
      setChapterFilter('all');
      return;
    }

    lastAutoScrollKeyRef.current = trackKey;

    const listEl = listScrollRef.current;
    const sceneEl = document.getElementById(`row_${scKey}`);
    const clauseEl = clKey ? document.getElementById(`row_${clKey}`) : null;

    if (listEl && sceneEl) {
      const listRect = listEl.getBoundingClientRect();
      const scRect = sceneEl.getBoundingClientRect();
      const scTopInList = scRect.top - listRect.top + listEl.scrollTop;

      let desiredTop = Math.max(0, scTopInList - 10);
      if (clauseEl) {
        const clRect = clauseEl.getBoundingClientRect();
        const clBottomRelToScene = clRect.bottom - scRect.top;
        if (clBottomRelToScene > listEl.clientHeight - 24) {
          const clTopInList = clRect.top - listRect.top + listEl.scrollTop;
          desiredTop = Math.max(0, clTopInList - 14);
        }
      }
      listEl.scrollTo({ top: desiredTop, behavior: 'smooth' });
    }

    const deckEl = deckScrollRef.current;
    const sgEl = document.getElementById(`sg_${scKey}`);
    if (deckEl && sgEl) {
      const dRect = deckEl.getBoundingClientRect();
      const sRect = sgEl.getBoundingClientRect();
      if (sRect.top < dRect.top + 4 || sRect.bottom > dRect.bottom - 4) {
        const sgTopInDeck = sRect.top - dRect.top + deckEl.scrollTop;
        deckEl.scrollTo({ top: Math.max(0, sgTopInDeck - 8), behavior: 'smooth' });
      }
    }
  }, [
    activeLocation.clause?.key,
    activeLocation.scene?.key,
    activeLocation.scene?.chapterIndex,
    autoFollow,
    viewMode,
    chapterFilter,
    searchQuery,
    englishOnly,
    ttsOnly,
    markedOnly,
    diffOnly,
    unapprovedOnly,
  ]);

  const noteCount = useMemo(() => Object.keys(notes).length, [notes]);
  const sceneHasNoteMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const sc of fullIndex.scenes) {
      map[sc.key] = Boolean(notes[sc.key]) || sc.clauses.some((c) => Boolean(notes[c.key]));
    }
    return map;
  }, [fullIndex.scenes, notes]);

  const waveformSceneBands: WaveformSceneBand[] = useMemo(
    () =>
      fullIndex.scenes.map((sc) => ({
        sceneId: sc.sceneId,
        startFrame: sc.globalStartFrame,
        endFrame: sc.globalEndFrame,
        status: sceneHasNoteMap[sc.key]
          ? 'flagged'
          : approvedScenes[sc.key]
          ? 'approved'
          : 'pending',
      })),
    [fullIndex.scenes, approvedScenes, sceneHasNoteMap]
  );

  const waveformNoteMarkers: WaveformNoteMarker[] = useMemo(() => {
    const out: WaveformNoteMarker[] = [];
    for (const entry of Object.values(notes)) {
      const sc = fullIndex.scenes.find((s) => s.sceneId === entry.sceneId);
      if (!sc) continue;
      if (entry.type === 'clause' && entry.clauseIdx) {
        const cl = sc.clauses.find((c) => c.clauseIdx1 === entry.clauseIdx);
        out.push({
          key: entry.key,
          frame: cl ? cl.globalStartFrame : sc.globalStartFrame,
          label: `${entry.sceneId} 句#${entry.clauseIdx}`,
        });
      } else {
        out.push({
          key: entry.key,
          frame: sc.globalStartFrame,
          label: entry.sceneId,
        });
      }
    }
    return out;
  }, [fullIndex.scenes, notes]);

  const resolveWaveformHoverInfo = useCallback(
    (frame: number): WaveformHoverInfo | null => {
      const loc = resolveActivePlayhead(fullIndex, frame);
      if (!loc.scene) return null;
      const status: 'approved' | 'flagged' | 'pending' = sceneHasNoteMap[loc.scene.key]
        ? 'flagged'
        : approvedScenes[loc.scene.key]
        ? 'approved'
        : 'pending';
      const label = loc.clause
        ? `${loc.scene.sceneId} · 句#${loc.clause.clauseIdx1}`
        : loc.scene.sceneId;
      return { timecode: formatTimecode(loc.globalSec), label, status };
    },
    [approvedScenes, fullIndex, sceneHasNoteMap]
  );

  const approvedCount = useMemo(
    () => fullIndex.scenes.filter((s) => Boolean(approvedScenes[s.key]) && !sceneHasNoteMap[s.key]).length,
    [fullIndex.scenes, approvedScenes, sceneHasNoteMap]
  );
  const flaggedSceneCount = useMemo(
    () => fullIndex.scenes.filter((s) => Boolean(sceneHasNoteMap[s.key])).length,
    [fullIndex.scenes, sceneHasNoteMap]
  );
  const unapprovedCount = Math.max(0, fullIndex.scenes.length - approvedCount);
  const englishClauseCount = useMemo(
    () => fullIndex.clauses.filter((c) => c.hasEnglish).length,
    [fullIndex.clauses]
  );
  const changedSceneCount = useMemo(
    () => fullIndex.scenes.filter((s) => s.diffStatus !== 'unchanged').length,
    [fullIndex.scenes]
  );

  const filteredChapters = useMemo(
    () =>
      filterTimelineChapters(fullIndex.chapters, {
        chapterFilter,
        searchQuery,
        ttsOnly,
        englishOnly,
        diffOnly,
        unapprovedOnly,
        markedOnly,
        notes,
        approvedScenes,
      }),
    [
      fullIndex.chapters,
      chapterFilter,
      searchQuery,
      ttsOnly,
      englishOnly,
      diffOnly,
      unapprovedOnly,
      markedOnly,
      notes,
      approvedScenes,
    ]
  );

  const activeSecondaryFilterCount =
    (unapprovedOnly ? 1 : 0) +
    (englishOnly ? 1 : 0) +
    (ttsOnly ? 1 : 0) +
    (diffOnly ? 1 : 0) +
    (markedOnly ? 1 : 0);

  const hasAnyActiveFilter =
    chapterFilter !== 'all' || Boolean(searchQuery.trim()) || activeSecondaryFilterCount > 0;

  const activeRawSceneData = useMemo(() => {
    if (!activeScene) return [] as Array<[string, string]>;
    const rawCh = chapters.find((c) => c.chapterIndex === activeScene.chapterIndex);
    const rawSc = rawCh?.scenes?.find((s) => s.id === activeScene.sceneId);
    const d = rawSc?.data;
    if (!d || typeof d !== 'object') return [] as Array<[string, string]>;
    const skip = new Set(['blurZones', 'focusBox', 'focusSequence', 'clauseFocus', 'itemFocus']);
    const pairs: Array<[string, string]> = [];
    for (const [k, v] of Object.entries(d)) {
      if (skip.has(k) || v === undefined || v === null || v === '') continue;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        pairs.push([k, String(v)]);
      } else {
        try {
          const s = JSON.stringify(v);
          pairs.push([k, s.length > 140 ? `${s.slice(0, 140)}…` : s]);
        } catch {
          // ignore
        }
      }
    }
    return pairs;
  }, [activeScene, chapters]);

  return {
    searchQuery,
    setSearchQuery,
    chapterFilter,
    setChapterFilter,
    autoFollow,
    setAutoFollow,
    englishOnly,
    setEnglishOnly,
    ttsOnly,
    setTtsOnly,
    diffOnly,
    setDiffOnly,
    unapprovedOnly,
    setUnapprovedOnly,
    markedOnly,
    setMarkedOnly,
    listScrollRef,
    deckScrollRef,
    resetAllFilters,
    clearSecondaryFilters,
    noteCount,
    sceneHasNoteMap,
    waveformSceneBands,
    waveformNoteMarkers,
    resolveWaveformHoverInfo,
    approvedCount,
    flaggedSceneCount,
    unapprovedCount,
    englishClauseCount,
    changedSceneCount,
    filteredChapters,
    hasAnyActiveFilter,
    activeRawSceneData,
  };
}
