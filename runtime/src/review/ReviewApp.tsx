import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Player, type CallbackListener, type PlayerRef } from '@remotion/player';
import type { ReviewSubtitleMode } from '../core/types';
import {
  StudioDiffVideo,
  StudioFullVideo,
  deriveDiffWindowsFromChapters,
  type StudioPreviewProps,
} from '../Root';
import {
  buildDiffTimelineIndex,
  buildFullTimelineIndex,
  buildWaveformTimelineSamples,
  filterTimelineChapters,
  formatReviewNotesMarkdown,
  formatSingleLocator,
  formatTimecode,
  getAdjacentScene,
  mapDiffFrameToFullFrame,
  resolveActivePlayhead,
  type ReviewNoteEntry,
} from './timelineIndex';
import { APP_STYLES } from './reviewStyles';
import {
  SPEED_OPTIONS,
  SUB_MODE_LS_KEY,
  SUB_MODE_OPTIONS,
  StoryboardContactView,
  loadInitialSubMode,
} from './ReviewControls';
import {
  type LoopRange,
  type WaveformHoverInfo,
  type WaveformNoteMarker,
  type WaveformSceneBand,
} from './WaveformScrubBar';
import { DESKTOP_EXTRA_STYLES } from './desktopStyles';
import { ProjectHub } from './ProjectHub';
import { MicroEditPanel } from './MicroEditPanel';
import { BgmStudioPanel } from './BgmStudioPanel';
import { workspaceApi, type SaveProjectBgmResponse } from './desktopBridge';
import {
  ClearNotesModal,
  ExportModal,
  JobsDrawer,
  PreviewRebuildBanner,
  ShortcutHelpModal,
} from './ExportAndJobsModal';
import { ReviewTopbar } from './ReviewTopbar';
import { LowerTimelineDeck, type LowerDeckTab } from './LowerTimelineDeck';
import { ReviewScriptList } from './ReviewScriptList';
import { ReviewBasket } from './ReviewBasket';
import { ReviewTransportBar } from './ReviewTransportBar';
import { ReviewFilterBar } from './ReviewFilterBar';
import { useDesktopWorkspace } from './useDesktopWorkspace';
import { useNotesAutosave } from './useNotesAutosave';
import { IconArrowLeft, IconBrandMark, IconSliders } from './Icons';
import { TimelineStudioPage, type TimelineStudioBridge } from './timeline/TimelineStudioPage';
import { TIMELINE_STUDIO_STYLES } from './timeline/timelineStudioStyles';

const COMBINED_STYLES = `${APP_STYLES}\n${DESKTOP_EXTRA_STYLES}\n${TIMELINE_STUDIO_STYLES}`;
const SPLIT_LS_KEY = 'vstudio_review_split_left_pct';

function loadInitialSplitPct(): number {
  try {
    const raw = Number(localStorage.getItem(SPLIT_LS_KEY));
    if (Number.isFinite(raw) && raw >= 40 && raw <= 72) return raw;
  } catch {
    // ignore
  }
  return 55;
}

type ViewMode = 'full' | 'diff' | 'storyboard';
type LoopMode = 'off' | 'scene' | 'clause';

interface BundleApiResponse extends StudioPreviewProps {
  hasStoryboard?: boolean;
  storyboardUrl?: string;
  reviewNotesPath?: string;
  noActiveProject?: boolean;
  missingPreviewBundle?: boolean;
  error?: string;
  editionId?: string;
}

export const ReviewApp: React.FC = () => {
  const [bundle, setBundle] = useState<BundleApiResponse | null>(null);
  const [loadErr, setLoadErr] = useState<string>('');
  const [viewMode, setViewMode] = useState<ViewMode>('full');
  const [lowerDeckTab, setLowerDeckTab] = useState<LowerDeckTab>('rhythm');
  const [loopMode, setLoopMode] = useState<LoopMode>('off');
  const [loopTarget, setLoopTarget] = useState<LoopRange | null>(null);
  const [previewHud, setPreviewHud] = useState<boolean>(true);
  const [reviewSubMode, setReviewSubMode] = useState<ReviewSubtitleMode>(loadInitialSubMode);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [currentFrame, setCurrentFrame] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Resizable split state (55/45 default)
  const [splitLeftPct, setSplitLeftPct] = useState<number>(loadInitialSplitPct);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);

  // Filters & inspector state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [autoFollow, setAutoFollow] = useState<boolean>(true);
  const [englishOnly, setEnglishOnly] = useState<boolean>(false);
  const [ttsOnly, setTtsOnly] = useState<boolean>(false);
  const [diffOnly, setDiffOnly] = useState<boolean>(false);
  const [unapprovedOnly, setUnapprovedOnly] = useState<boolean>(false);
  const [markedOnly, setMarkedOnly] = useState<boolean>(false);

  // Modals & dedicated sub-pages
  const [showTimelineStudio, setShowTimelineStudio] = useState<boolean>(false);
  const [showBgmPanel, setShowBgmPanel] = useState<boolean>(false);
  const [bgmEnabledHint, setBgmEnabledHint] = useState<boolean | null>(null);
  const [bgmRemixing, setBgmRemixing] = useState<boolean>(false);
  const [avatarOverride, setAvatarOverride] = useState<boolean | null>(null);
  const [avatarToggling, setAvatarToggling] = useState<boolean>(false);
  const [showClearNotesModal, setShowClearNotesModal] = useState<boolean>(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);

  // Review notes & per-scene approvals
  const [notes, setNotes] = useState<Record<string, ReviewNoteEntry>>({});
  const [approvedScenes, setApprovedScenes] = useState<Record<string, boolean>>({});
  const [openBoxes, setOpenBoxes] = useState<Record<string, boolean>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [toastMsg, setToastMsg] = useState<string>('');
  const [sbCacheBust, setSbCacheBust] = useState<number>(() => Date.now());

  const playerRef = useRef<PlayerRef | null>(null);
  const playerFrameRef = useRef<HTMLDivElement | null>(null);
  const mainWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const deckScrollRef = useRef<HTMLDivElement | null>(null);
  const pendingSeekRef = useRef<{ frame: number; play: boolean } | null>(null);
  const bundleVersionRef = useRef<string>('');
  const toastTimerRef = useRef<number | null>(null);
  const lastAutoScrollKeyRef = useRef<string>('');
  const loopRangeRef = useRef<LoopRange | null>(null);
  const loopModeRef = useRef<LoopMode>('off');
  const lastFrameCommitRef = useRef<number>(0);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(''), 1900);
  }, []);

  const copyToClipboard = useCallback(
    (text: string, toastLabel?: string) => {
      const fallback = () => {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
        } catch {
          // ignore
        }
        document.body.removeChild(ta);
      };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).catch(fallback);
      } else {
        fallback();
      }
      showToast(toastLabel || `已复制：${text.length > 34 ? `${text.slice(0, 34)}…` : text}`);
    },
    [showToast]
  );

  // Sync mute state to Remotion Player
  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    try {
      if (isMuted) p.mute();
      else p.unmute();
    } catch {
      // ignore
    }
  }, [isMuted, viewMode, bundle?.bundleVersion]);

  const handleStartSplitDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingSplit(true);
    let latestPct = splitLeftPct;

    const onMove = (ev: PointerEvent) => {
      const box = mainWorkspaceRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0) return;
      const rawPct = ((ev.clientX - box.left) / box.width) * 100;
      latestPct = Math.max(40, Math.min(72, Number(rawPct.toFixed(1))));
      setSplitLeftPct(latestPct);
    };

    const onUp = () => {
      setIsDraggingSplit(false);
      try {
        localStorage.setItem(SPLIT_LS_KEY, String(latestPct));
      } catch {
        // ignore
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, [splitLeftPct]);

  const handleResetSplit = useCallback(() => {
    setSplitLeftPct(55);
    try {
      localStorage.setItem(SPLIT_LS_KEY, '55');
    } catch {
      // ignore
    }
    showToast('已恢复默认 55 / 45 分栏比例');
  }, [showToast]);

  const fetchBundle = useCallback(
    async (isReload = false, silentToast = false) => {
      try {
        const res = await fetch('/api/bundle', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as BundleApiResponse;
        if (data.noActiveProject) {
          setBundle(null);
          return;
        }
        setBundle(data);
        setAvatarOverride(null);
        setLoadErr('');
        bundleVersionRef.current = String(data.bundleVersion || '');
        if (data.projectTitle || data.slug) {
          document.title = `[${data.slug || 'review'}] ${data.projectTitle || 'Review Studio'} · Video Studio`;
        }
        if (isReload && !silentToast) {
          setSbCacheBust(Date.now());
          showToast(`工程已热更新 (Round ${data.diffSummary?.round || 1})`);
        } else if (isReload) {
          setSbCacheBust(Date.now());
        }
      } catch (err) {
        setLoadErr(String(err));
      }
    },
    [showToast]
  );

  const menuNavRef = useRef<(action: string) => void>(() => {});
  const timelineBridgeRef = useRef<TimelineStudioBridge | null>(null);
  const flushNotesRef = useRef<() => Promise<void>>(async () => {});
  const resetNotesPersistenceRef = useRef<() => void>(() => {});
  const resetEditionUi = useCallback(() => {
    resetNotesPersistenceRef.current();
    setNotes({});
    setApprovedScenes({});
    setOpenBoxes({});
    setSaveState('idle');
    setCurrentFrame(0);
    setViewMode('full');
    setLoopMode('off');
    setLoopTarget(null);
    setBgmEnabledHint(null);
    setAvatarOverride(null);
  }, []);

  const {
    wsMode,
    isMacDesktop,
    wsReady,
    showHub,
    setShowHub,
    activeProject,
    activeEdition,
    recentProjects,
    wsEnv,
    inspectorTab,
    setInspectorTab,
    editorState,
    showExportModal,
    setShowExportModal,
    showJobsDrawer,
    setShowJobsDrawer,
    jobs,
    logsByJob,
    sourceHashRef,
    fetchEditorSource,
    refreshHubOnly,
    refreshWorkspaceStatus,
    handleOpenProject,
    handleOpenProjectDir,
    handleOpenPublishGuide,
    handleSwitchEdition,
    handleApplyPatchSuccess,
    handleTriggerPreviewRebuild,
    handleTriggerResynth,
    handleCancelJob,
    handleJobStarted,
  } = useDesktopWorkspace({
    bundleVersionRef,
    onFetchBundle: fetchBundle,
    onBeforeContextSwitch: () => flushNotesRef.current(),
    onResetEditionUi: resetEditionUi,
    onSetLoadErr: setLoadErr,
    onToast: showToast,
    onMenuNavigate: (action) => menuNavRef.current(action),
  });

  // Live hot-reload polling (/api/version every 1.5s, paused when window hidden)
  useEffect(() => {
    const checkVersion = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (wsMode && (showHub || !activeProject)) return;
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (!res.ok) return;
        const info = await res.json();
        const ver = String(info?.bundleVersion || '');
        if (ver && ver !== bundleVersionRef.current) {
          fetchBundle(true);
        }
        if (wsMode) {
          const sh = String(info?.sourceHash || '');
          if (sh && sourceHashRef.current && sh !== sourceHashRef.current) {
            fetchEditorSource();
          }
        }
      } catch {
        // ignore
      }
    };
    const timer = window.setInterval(checkVersion, 1500);
    const onVis = () => {
      if (!document.hidden) void checkVersion();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [activeProject, fetchBundle, fetchEditorSource, showHub, sourceHashRef, wsMode]);

  // Derived timeline indices & real audio waveform samples
  const chapters = useMemo(() => (Array.isArray(bundle?.chapters) ? bundle!.chapters : []), [bundle]);
  const fullIndex = useMemo(() => buildFullTimelineIndex(chapters), [chapters]);
  const waveformSamples = useMemo(() => buildWaveformTimelineSamples(chapters, 420), [chapters]);
  const sceneBoundaryFrames = useMemo(
    () => fullIndex.scenes.map((s) => s.globalStartFrame),
    [fullIndex.scenes]
  );
  const diffWindows = useMemo(() => {
    if (Array.isArray(bundle?.diffWindows) && bundle!.diffWindows.length > 0) {
      return bundle!.diffWindows;
    }
    return deriveDiffWindowsFromChapters(chapters);
  }, [bundle, chapters]);
  const diffIndex = useMemo(() => buildDiffTimelineIndex(fullIndex, diffWindows), [fullIndex, diffWindows]);

  const effectiveFullFrame = useMemo(() => {
    if (viewMode === 'diff' && diffIndex.segments.length > 0) {
      return mapDiffFrameToFullFrame(diffIndex, currentFrame);
    }
    return currentFrame;
  }, [viewMode, diffIndex, currentFrame]);

  const activeLocation = useMemo(
    () => resolveActivePlayhead(fullIndex, effectiveFullFrame),
    [fullIndex, effectiveFullFrame]
  );

  const activeScene = activeLocation.scene;
  const activeClause = activeLocation.clause;

  // Keep refs updated for fast 30fps loop checks inside Player listener
  const effectiveLoopRange: LoopRange | null = useMemo(() => {
    if (loopMode === 'off' || viewMode !== 'full') return null;
    if (loopTarget) return loopTarget;
    if (loopMode === 'scene' && activeScene) {
      return {
        startFrame: activeScene.globalStartFrame,
        endFrame: Math.max(activeScene.globalStartFrame + 10, activeScene.globalEndFrame - 2),
        label: activeScene.sceneId,
      };
    }
    if (loopMode === 'clause' && activeScene && activeClause) {
      return {
        startFrame: activeClause.globalStartFrame,
        endFrame: Math.min(
          activeScene.globalEndFrame - 1,
          Math.max(activeClause.globalStartFrame + 8, activeClause.globalEndFrame + 4)
        ),
        label: `${activeScene.sceneId} 句#${activeClause.clauseIdx1}`,
      };
    }
    return null;
  }, [loopMode, loopTarget, viewMode, activeScene, activeClause]);

  useEffect(() => {
    loopModeRef.current = loopMode;
    loopRangeRef.current = effectiveLoopRange;
  }, [loopMode, effectiveLoopRange]);

  // Subscribe to @remotion/player frameupdate / play / pause + enforce Scene/Clause Loop
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const onFrameUpdate: CallbackListener<'frameupdate'> = (e) => {
      const f = e.detail.frame;
      const playingNow = player.isPlaying();
      if (loopModeRef.current !== 'off' && loopRangeRef.current && playingNow) {
        const lr = loopRangeRef.current;
        if (f >= lr.endFrame) {
          player.seekTo(lr.startFrame);
          lastFrameCommitRef.current = performance.now();
          setCurrentFrame(lr.startFrame);
          return;
        }
      }
      if (playingNow) {
        const now = performance.now();
        if (now - lastFrameCommitRef.current < 64) return;
        lastFrameCommitRef.current = now;
      }
      setCurrentFrame(f);
    };
    const onPlay: CallbackListener<'play'> = () => setIsPlaying(true);
    const onPause: CallbackListener<'pause'> = () => {
      setIsPlaying(false);
      setCurrentFrame(player.getCurrentFrame());
    };

    player.addEventListener('frameupdate', onFrameUpdate);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);

    if (pendingSeekRef.current) {
      const target = pendingSeekRef.current;
      pendingSeekRef.current = null;
      player.seekTo(target.frame);
      setCurrentFrame(target.frame);
      if (target.play) player.play();
    }

    return () => {
      player.removeEventListener('frameupdate', onFrameUpdate);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
    };
  }, [viewMode, bundle?.bundleVersion, showTimelineStudio]);

  const seekFullAndPlay = useCallback(
    (frame: number, shouldPlay = true, syncLoopTarget = true) => {
      const clamped = Math.max(0, Math.min(fullIndex.totalFrames - 1, Math.round(frame)));
      if (syncLoopTarget && loopMode !== 'off') {
        const destLoc = resolveActivePlayhead(fullIndex, clamped);
        if (loopMode === 'scene' && destLoc.scene) {
          setLoopTarget({
            startFrame: destLoc.scene.globalStartFrame,
            endFrame: Math.max(destLoc.scene.globalStartFrame + 10, destLoc.scene.globalEndFrame - 2),
            label: destLoc.scene.sceneId,
          });
        } else if (loopMode === 'clause' && destLoc.scene && destLoc.clause) {
          setLoopTarget({
            startFrame: destLoc.clause.globalStartFrame,
            endFrame: Math.min(
              destLoc.scene.globalEndFrame - 1,
              Math.max(destLoc.clause.globalStartFrame + 8, destLoc.clause.globalEndFrame + 4)
            ),
            label: `${destLoc.scene.sceneId} 句#${destLoc.clause.clauseIdx1}`,
          });
        }
      }
      if (viewMode !== 'full') {
        pendingSeekRef.current = { frame: clamped, play: shouldPlay };
        setViewMode('full');
        setCurrentFrame(clamped);
        return;
      }
      const p = playerRef.current;
      if (p) {
        p.seekTo(clamped);
        setCurrentFrame(clamped);
        if (shouldPlay) p.play();
      }
    },
    [fullIndex, loopMode, viewMode]
  );

  const cycleLoopMode = useCallback(() => {
    setLoopMode((prev) => {
      const next: LoopMode = prev === 'off' ? 'scene' : prev === 'scene' ? 'clause' : 'off';
      if (next === 'off') {
        setLoopTarget(null);
        showToast('循环已关闭');
      } else if (next === 'scene' && activeScene) {
        setLoopTarget({
          startFrame: activeScene.globalStartFrame,
          endFrame: Math.max(activeScene.globalStartFrame + 10, activeScene.globalEndFrame - 2),
          label: activeScene.sceneId,
        });
        showToast(`已开启单幕循环：${activeScene.sceneId}`);
      } else if (next === 'clause' && activeScene && activeClause) {
        setLoopTarget({
          startFrame: activeClause.globalStartFrame,
          endFrame: Math.min(
            activeScene.globalEndFrame - 1,
            Math.max(activeClause.globalStartFrame + 8, activeClause.globalEndFrame + 4)
          ),
          label: `${activeScene.sceneId} 句#${activeClause.clauseIdx1}`,
        });
        showToast(`已开启单句循环：${activeScene.sceneId} 句#${activeClause.clauseIdx1}`);
      }
      return next;
    });
  }, [activeScene, activeClause, showToast]);

  const jumpAdjacentScene = useCallback(
    (delta: -1 | 1) => {
      const nextSc = getAdjacentScene(fullIndex, activeScene?.key, delta);
      if (nextSc) {
        seekFullAndPlay(nextSc.globalStartFrame, isPlaying, true);
      }
    },
    [fullIndex, activeScene?.key, seekFullAndPlay, isPlaying]
  );

  // Auto-pin active scene cleanly to TOP of right inspector & keep lower deck card in view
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

  const notesMarkdown = useMemo(
    () => formatReviewNotesMarkdown(bundle?.slug || 'project', bundle?.projectTitle || '', notes),
    [bundle?.slug, bundle?.projectTitle, notes]
  );

  const { persistToServer, markNotesDirty, flushDirtyNotes, cancelAutosave, resetPersistence } = useNotesAutosave({
    slug: bundle?.slug,
    editionId: bundle?.editionId,
    bundleVersion: bundle?.bundleVersion,
    notes,
    approvedScenes,
    notesMarkdown,
    setNotes,
    setApprovedScenes,
    setSaveState,
    onToast: showToast,
  });
  flushNotesRef.current = flushDirtyNotes;
  resetNotesPersistenceRef.current = resetPersistence;

  // Note & approval mutations
  const upsertNote = useCallback(
    (
      key: string,
      base: Omit<ReviewNoteEntry, 'tags' | 'note'>,
      updater: (prev: ReviewNoteEntry) => ReviewNoteEntry
    ) => {
      setNotes((prev) => {
        const cur: ReviewNoteEntry = prev[key] || { ...base, tags: [], note: '' };
        const next = updater({ ...cur, ...base });
        const empty = next.tags.length === 0 && !next.note.trim();
        const copy = { ...prev };
        if (empty) delete copy[key];
        else copy[key] = next;
        return copy;
      });
      setApprovedScenes((prev) => {
        if (!prev[base.sceneId]) return prev;
        const copy = { ...prev };
        delete copy[base.sceneId];
        return copy;
      });
      markNotesDirty();
    },
    [markNotesDirty]
  );

  const toggleSceneApproval = useCallback(
    (sceneId: string) => {
      setApprovedScenes((prev) => {
        const nextVal = !prev[sceneId];
        const nextMap = { ...prev };
        if (nextVal) nextMap[sceneId] = true;
        else delete nextMap[sceneId];
        const approvedCnt = Object.values(nextMap).filter(Boolean).length;
        showToast(
          nextVal
            ? `${sceneId} 验收通过 (${approvedCnt}/${fullIndex.scenes.length})`
            : `已取消 ${sceneId} 通过标记`
        );
        persistToServer(notes, nextMap, notesMarkdown, true);
        return nextMap;
      });
    },
    [fullIndex.scenes.length, notes, notesMarkdown, persistToServer, showToast]
  );

  const toggleTagOnItem = useCallback(
    (key: string, base: Omit<ReviewNoteEntry, 'tags' | 'note'>, tag: string) => {
      setOpenBoxes((prev) => ({ ...prev, [key]: true }));
      upsertNote(key, base, (cur) => {
        const exists = cur.tags.includes(tag);
        return {
          ...cur,
          tags: exists ? cur.tags.filter((t) => t !== tag) : [...cur.tags, tag],
        };
      });
    },
    [upsertNote]
  );

  const updateNoteText = useCallback(
    (key: string, base: Omit<ReviewNoteEntry, 'tags' | 'note'>, text: string) => {
      upsertNote(key, base, (cur) => ({ ...cur, note: text }));
    },
    [upsertNote]
  );

  const deleteSingleNote = useCallback(
    (key: string) => {
      cancelAutosave();
      setNotes((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        const nextMd = formatReviewNotesMarkdown(bundle?.slug || 'project', bundle?.projectTitle || '', next);
        void persistToServer(next, approvedScenes, nextMd, true).then((ok) => {
          if (ok) setSaveState('saved');
        });
        return next;
      });
      setOpenBoxes((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      showToast('已移除该条批注');
    },
    [approvedScenes, bundle?.projectTitle, bundle?.slug, cancelAutosave, persistToServer, showToast]
  );

  const markCurrentPlayheadClause = useCallback(() => {
    const sc = activeLocation.scene;
    const cl = activeLocation.clause;
    if (!sc) return;
    playerRef.current?.pause();
    setInspectorTab('review');
    const targetKey = cl ? cl.key : sc.key;
    setChapterFilter('all');
    setEnglishOnly(false);
    setTtsOnly(false);
    setDiffOnly(false);
    setUnapprovedOnly(false);
    setMarkedOnly(false);
    setOpenBoxes((prev) => ({ ...prev, [targetKey]: true }));
    window.setTimeout(() => {
      const inp = document.getElementById(`inp_${targetKey}`) as HTMLInputElement | null;
      if (inp) inp.focus();
    }, 45);
  }, [activeLocation, setInspectorTab]);

  const stepPlayhead = useCallback(
    (deltaFrames: number) => {
      const maxF = viewMode === 'diff' ? diffIndex.totalFrames - 1 : fullIndex.totalFrames - 1;
      const cur = playerRef.current?.getCurrentFrame() ?? currentFrame;
      const next = Math.max(0, Math.min(maxF, cur + deltaFrames));
      playerRef.current?.seekTo(next);
      setCurrentFrame(next);
    },
    [viewMode, diffIndex.totalFrames, fullIndex.totalFrames, currentFrame]
  );

  const hasReviewText = useMemo(
    () => fullIndex.clauses.some((c) => c.hasReviewText),
    [fullIndex.clauses]
  );

  const selectReviewSubMode = useCallback(
    (mode: ReviewSubtitleMode, notify = false) => {
      setReviewSubMode(mode);
      try {
        localStorage.setItem(SUB_MODE_LS_KEY, mode);
      } catch {
        // ignore
      }
      if (notify) {
        const hit = SUB_MODE_OPTIONS.find((o) => o.value === mode);
        if (hit) showToast(hit.toast);
      }
    },
    [showToast]
  );

  const cycleReviewSubMode = useCallback(() => {
    const order: ReviewSubtitleMode[] = hasReviewText
      ? ['off', 'orig', 'bilingual', 'zh']
      : ['off', 'orig'];
    const cur = hasReviewText ? reviewSubMode : reviewSubMode === 'off' ? 'off' : 'orig';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    selectReviewSubMode(next, true);
  }, [hasReviewText, reviewSubMode, selectReviewSubMode]);

  const anyModalOpen = showExportModal || showBgmPanel || showClearNotesModal || showShortcutsModal || showJobsDrawer;

  const derivedBgmEnabled = useMemo(() => {
    if (bgmEnabledHint !== null) return bgmEnabledHint;
    const raw = editorState?.source?.bgm;
    if (typeof raw === 'string') return Boolean(raw.trim() && !['none', 'off', 'false'].includes(raw.trim().toLowerCase()));
    if (raw && typeof raw === 'object') {
      const rec = raw as Record<string, unknown>;
      const hasSeg =
        Array.isArray(rec.segments) &&
        rec.segments.some((s) => typeof s === 'string' ? Boolean(s.trim()) : Boolean(s && typeof s === 'object' && String((s as Record<string, unknown>).file || '').trim()));
      return rec.enabled !== false && (hasSeg || Boolean(String(rec.file || rec.name || '').trim()));
    }
    return false;
  }, [bgmEnabledHint, editorState?.source?.bgm]);

  useEffect(() => {
    if (wsMode || !bundle?.slug) return;
    workspaceApi.getBgmLibrary().then((r) => {
      if (r.ok) setBgmEnabledHint(Boolean(r.currentBgm?.enabled));
    }).catch(() => {});
  }, [wsMode, bundle?.slug]);

  const handleBgmSaved = useCallback(async (res: SaveProjectBgmResponse) => {
    setBgmEnabledHint(Boolean(res.bgm?.enabled));
    const savedFrame = playerRef.current?.getCurrentFrame() ?? currentFrame;
    const wasPlaying = playerRef.current?.isPlaying() ?? false;
    if (res.remixed || (res.bundleVersion && res.bundleVersion !== bundleVersionRef.current)) {
      await fetchBundle(true, true);
      window.setTimeout(() => {
        const p = playerRef.current;
        if (p) {
          p.seekTo(savedFrame);
          if (wasPlaying) p.play();
        }
      }, 20);
    }
    if (wsMode) void fetchEditorSource();
    showToast(
      res.remixed
        ? `BGM 混音已热刷新 (${((res.elapsedMs || 0) / 1000).toFixed(1)}s)`
        : res.message || 'BGM 配置已保存至工程 JSON'
    );
  }, [currentFrame, fetchBundle, fetchEditorSource, showToast, wsMode]);

  const exitTimelineWithSync = useCallback(
    (nextView: ViewMode = 'full') => {
      const lastF = timelineBridgeRef.current?.getCurrentFrame();
      if (typeof lastF === 'number' && nextView === 'full') {
        const clamped = Math.max(0, Math.min(fullIndex.totalFrames - 1, Math.round(lastF)));
        pendingSeekRef.current = { frame: clamped, play: false };
        setCurrentFrame(clamped);
      } else if (nextView === 'diff') {
        setCurrentFrame(0);
      }
      setIsPlaying(false);
      setViewMode(nextView);
      setShowTimelineStudio(false);
    },
    [fullIndex.totalFrames]
  );

  // Pro NLE Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === '4' && !(wsMode && showHub)) {
        e.preventDefault();
        if (showTimelineStudio) {
          exitTimelineWithSync('full');
        } else {
          playerRef.current?.pause();
          setIsPlaying(false);
          setShowTimelineStudio(true);
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ((wsMode && showHub) || showTimelineStudio) return;

      if (e.key === '?' && !showExportModal && !showClearNotesModal) {
        e.preventDefault();
        setShowShortcutsModal((v) => !v);
        return;
      }
      if (anyModalOpen) return;

      const lower = e.key.toLowerCase();
      if (e.shiftKey && lower === 'c') {
        e.preventDefault();
        if (activeLocation.scene) {
          copyToClipboard(formatSingleLocator(activeLocation.scene, activeLocation.clause));
        }
      } else if (e.shiftKey && lower === 'm') {
        e.preventDefault();
        markCurrentPlayheadClause();
      } else if (e.shiftKey && lower === 'a') {
        e.preventDefault();
        if (activeLocation.scene) toggleSceneApproval(activeLocation.scene.sceneId);
      } else if (e.shiftKey && lower === 't') {
        e.preventDefault();
        cycleReviewSubMode();
      } else if (!e.shiftKey && lower === 'm' && viewMode !== 'storyboard') {
        e.preventDefault();
        setIsMuted((prev) => {
          showToast(!prev ? '已静音预览' : '已恢复预览声音');
          return !prev;
        });
      } else if (!e.shiftKey && lower === 'k' && viewMode !== 'storyboard') {
        e.preventDefault();
        playerRef.current?.pause();
      } else if (!e.shiftKey && lower === 'l' && viewMode !== 'storyboard') {
        e.preventDefault();
        const p = playerRef.current;
        if (!p) return;
        if (!p.isPlaying()) {
          p.play();
        } else {
          const curIdx = SPEED_OPTIONS.indexOf(playbackRate);
          const nextRate = SPEED_OPTIONS[Math.min(SPEED_OPTIONS.length - 1, Math.max(1, curIdx + 1))];
          setPlaybackRate(nextRate);
          showToast(`倍速 ${nextRate.toFixed(2)}x`);
        }
      } else if (!e.shiftKey && lower === 'j' && viewMode !== 'storyboard') {
        e.preventDefault();
        stepPlayhead(-fullIndex.fps * 2);
      } else if (e.key === '[' && viewMode !== 'storyboard') {
        e.preventDefault();
        jumpAdjacentScene(-1);
      } else if (e.key === ']' && viewMode !== 'storyboard') {
        e.preventDefault();
        jumpAdjacentScene(1);
      } else if (e.key === 'ArrowLeft' && viewMode !== 'storyboard') {
        e.preventDefault();
        stepPlayhead(-(e.shiftKey ? 1 : Math.round(fullIndex.fps * 0.5)));
      } else if (e.key === 'ArrowRight' && viewMode !== 'storyboard') {
        e.preventDefault();
        stepPlayhead(e.shiftKey ? 1 : Math.round(fullIndex.fps * 0.5));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    wsMode,
    showHub,
    showTimelineStudio,
    exitTimelineWithSync,
    showExportModal,
    showClearNotesModal,
    anyModalOpen,
    activeLocation,
    copyToClipboard,
    markCurrentPlayheadClause,
    toggleSceneApproval,
    cycleReviewSubMode,
    viewMode,
    playbackRate,
    stepPlayhead,
    fullIndex.fps,
    jumpAdjacentScene,
    showToast,
  ]);

  menuNavRef.current = (action: string) => {
    if (action === 'view-full') {
      if (showTimelineStudio) exitTimelineWithSync('full');
      else setViewMode('full');
    } else if (action === 'view-diff') {
      if (showTimelineStudio) exitTimelineWithSync('diff');
      else {
        setViewMode('diff');
        setCurrentFrame(0);
      }
    } else if (action === 'view-storyboard') {
      if (showTimelineStudio) exitTimelineWithSync('storyboard');
      else setViewMode('storyboard');
    } else if (action === 'view-timeline') {
      if (showTimelineStudio) exitTimelineWithSync('full');
      else {
        playerRef.current?.pause();
        setIsPlaying(false);
        setShowTimelineStudio(true);
      }
    } else if (action === 'play-pause') {
      if (showTimelineStudio) timelineBridgeRef.current?.togglePlay();
      else playerRef.current?.toggle();
    } else if (action === 'prev-scene') {
      if (showTimelineStudio) timelineBridgeRef.current?.jumpScene(-1);
      else jumpAdjacentScene(-1);
    } else if (action === 'next-scene') {
      if (showTimelineStudio) timelineBridgeRef.current?.jumpScene(1);
      else jumpAdjacentScene(1);
    }
  };

  const noteCount = useMemo(() => Object.keys(notes).length, [notes]);
  const sceneHasNoteMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const sc of fullIndex.scenes) {
      map[sc.key] = Boolean(notes[sc.key]) || sc.clauses.some((c) => Boolean(notes[c.key]));
    }
    return map;
  }, [fullIndex.scenes, notes]);

  // Waveform situation overlays: per-scene approval/flag ribbon + exact note pins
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

  const resetAllFilters = useCallback(() => {
    setChapterFilter('all');
    setSearchQuery('');
    setEnglishOnly(false);
    setTtsOnly(false);
    setDiffOnly(false);
    setUnapprovedOnly(false);
    setMarkedOnly(false);
  }, []);

  const saveNotesToWorkspace = useCallback(async () => {
    cancelAutosave();
    await persistToServer(notes, approvedScenes, notesMarkdown, false);
  }, [cancelAutosave, persistToServer, notes, approvedScenes, notesMarkdown]);

  const clearNotes = useCallback(async () => {
    cancelAutosave();
    setNotes({});
    setOpenBoxes({});
    await persistToServer({}, approvedScenes, '', true);
    setSaveState('saved');
    showToast('已清空修改清单（验收打勾保留）');
  }, [approvedScenes, cancelAutosave, persistToServer, showToast]);

  const handleJumpToNote = useCallback(
    (entry: ReviewNoteEntry) => {
      const sc = fullIndex.scenes.find((s) => s.sceneId === entry.sceneId);
      if (!sc) return;
      const cl = entry.type === 'clause' && entry.clauseIdx
        ? sc.clauses.find((c) => c.clauseIdx1 === entry.clauseIdx)
        : undefined;
      const targetFrame = cl ? cl.globalStartFrame : sc.globalStartFrame;
      setChapterFilter('all');
      setSearchQuery('');
      setUnapprovedOnly(false);
      setEnglishOnly(false);
      setTtsOnly(false);
      setDiffOnly(false);
      setMarkedOnly(false);
      setOpenBoxes((prev) => ({ ...prev, [entry.key]: true }));
      seekFullAndPlay(targetFrame, false, true);
      window.setTimeout(() => {
        const rowEl = document.getElementById(`row_${entry.key}`) || document.getElementById(`row_${sc.key}`);
        if (rowEl) rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
    },
    [fullIndex.scenes, seekFullAndPlay]
  );

  const handleCopyForAgent = useCallback(async () => {
    if (!notesMarkdown || !activeEdition) {
      showToast('还没有标记修改项，可先点任意一句或按 Shift+M');
      return;
    }
    cancelAutosave();
    await persistToServer(notes, approvedScenes, notesMarkdown, true);
    setSaveState('saved');
    const notesPath = bundle?.reviewNotesPath || `${activeEdition.outDir}/${activeEdition.slug}_review_notes.md`;
    const agentPrompt = `请读取审片修改意见单 ${notesPath} ，按其中标注逐条修改工程 ${activeEdition.projectFile} 并重新运行 --preview 刷新预览。`;
    copyToClipboard(agentPrompt, '已落盘并复制 Agent 修改指令，直接粘贴即可');
  }, [activeEdition, approvedScenes, bundle?.reviewNotesPath, cancelAutosave, copyToClipboard, notes, notesMarkdown, persistToServer, showToast]);

  const handleCopyMarkdown = useCallback(() => {
    if (!notesMarkdown) {
      showToast('还没有标记修改项，可先点任意一句或按 Shift+M');
      return;
    }
    copyToClipboard(notesMarkdown, `已复制 ${noteCount} 条修改意见`);
  }, [copyToClipboard, noteCount, notesMarkdown, showToast]);

  const bundleAvatarEnabled = Boolean(chapters[0]?.avatar && chapters[0].avatar.enabled !== false);
  const avatarEnabled = avatarOverride !== null ? avatarOverride : bundleAvatarEnabled;
  const effectiveChapters = useMemo(() => {
    if (avatarOverride === null) return chapters;
    if (!avatarOverride) return chapters.map((ch) => (ch.avatar ? { ...ch, avatar: { ...ch.avatar, enabled: false } } : ch));
    return chapters.map((ch) => (ch.avatar?.sprites?.idle ? { ...ch, avatar: { ...ch.avatar, enabled: true } } : ch));
  }, [chapters, avatarOverride]);

  const handleToggleAvatar = useCallback(async () => {
    const next = !avatarEnabled;
    setAvatarOverride(next);
    setAvatarToggling(true);
    try {
      const res = await workspaceApi.setProjectAvatar(next);
      await fetchBundle(true, true);
      if (wsMode) void fetchEditorSource();
      showToast(res.avatarEnabled ? '已显示小熊 IP（已同步至工程配置）' : '已隐藏小熊 IP（已同步至工程配置）');
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (!next && bundleAvatarEnabled) {
        showToast('已在当前预览隐藏小熊 IP');
      } else {
        setAvatarOverride(null);
        showToast(raw === 'Not Found' || raw.includes('404') ? '后台服务尚未加载新接口，请重启一次 Video Studio.app' : `切换小熊 IP 失败：${raw}`);
      }
    } finally {
      setAvatarToggling(false);
    }
  }, [avatarEnabled, bundleAvatarEnabled, fetchBundle, fetchEditorSource, showToast, wsMode]);

  const exportSubtitlesEnabled = chapters.length === 0 || chapters[0]?.showSubtitles !== false;
  const effectiveReviewSubMode: ReviewSubtitleMode = hasReviewText
    ? reviewSubMode
    : reviewSubMode === 'off'
    ? 'off'
    : 'orig';

  const playerInputProps: StudioPreviewProps = useMemo(
    () => ({
      projectTitle: bundle?.projectTitle, slug: bundle?.slug, previewKey: bundle?.previewKey,
      bundleVersion: bundle?.bundleVersion, mode: bundle?.mode, previewHud,
      reviewSubMode: effectiveReviewSubMode, masterAudioFile: bundle?.masterAudioFile,
      chapters: effectiveChapters, payload: effectiveChapters[0], diffWindows, diffSummary: bundle?.diffSummary,
    }),
    [bundle, effectiveChapters, diffWindows, previewHud, effectiveReviewSubMode]
  );

  const playheadPct = useMemo(() => {
    const denom = Math.max(1, fullIndex.totalFrames - 1);
    return Math.min(100, Math.max(0, (effectiveFullFrame / denom) * 100));
  }, [effectiveFullFrame, fullIndex.totalFrames]);

  const changedSceneCount = useMemo(
    () => fullIndex.scenes.filter((s) => s.diffStatus !== 'unchanged').length,
    [fullIndex.scenes]
  );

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

  const handleOpenHub = useCallback(() => {
    setShowTimelineStudio(false);
    setShowHub(true);
  }, [setShowHub]);
  const handleOpenTimelineStudio = useCallback(() => {
    playerRef.current?.pause();
    setIsPlaying(false);
    setShowTimelineStudio(true);
  }, []);
  const handleReturnFromTimeline = useCallback(
    (lastFrame: number) => {
      const clamped = Math.max(0, Math.min(fullIndex.totalFrames - 1, Math.round(lastFrame || 0)));
      pendingSeekRef.current = { frame: clamped, play: false };
      setIsPlaying(false);
      setCurrentFrame(clamped);
      setViewMode('full');
      setShowTimelineStudio(false);
    },
    [fullIndex.totalFrames]
  );
  const handleSelectViewMode = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    if (mode === 'diff') setCurrentFrame(0);
  }, []);
  const handleToggleHud = useCallback(() => setPreviewHud((v) => !v), []);
  const handleSelectSubMode = useCallback(
    (mode: ReviewSubtitleMode) => selectReviewSubMode(mode, true),
    [selectReviewSubMode]
  );
  const handleToggleJobs = useCallback(() => setShowJobsDrawer((v) => !v), [setShowJobsDrawer]);
  const handleOpenShortcuts = useCallback(() => setShowShortcutsModal(true), []);
  const handleOpenExport = useCallback(() => setShowExportModal(true), [setShowExportModal]);

  const handleToggleOpenBox = useCallback((key: string, focusInput = false) => {
    setOpenBoxes((prev) => ({ ...prev, [key]: !prev[key] }));
    if (focusInput) {
      window.setTimeout(() => {
        const el = document.getElementById(`inp_${key}`) as HTMLInputElement | null;
        if (el) el.focus();
      }, 20);
    }
  }, []);

  const handleDismissEmptyBox = useCallback(
    (key: string) => {
      setOpenBoxes((prev) => {
        if (!prev[key]) return prev;
        if (notes[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    },
    [notes]
  );

  const handleFullscreen = useCallback(() => {
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen();
        return;
      }
      if (playerRef.current?.requestFullscreen) {
        playerRef.current.requestFullscreen();
        return;
      }
      void playerFrameRef.current?.requestFullscreen?.();
    } catch {
      // ignore
    }
  }, []);

  if (wsMode && (!wsReady || showHub || !activeProject || !activeEdition)) {
    return (
      <div className={isMacDesktop ? 'vs-macos-inset' : ''}>
        <style>{COMBINED_STYLES}</style>
        {!wsReady ? (
          <div className="rv-loading-screen">
            <IconBrandMark size={24} />
            <div style={{ fontSize: 13, fontWeight: 500, color: '#EDEDED' }}>正在启动 Video Studio 工作台</div>
            <div className="rv-loading-bar" />
          </div>
        ) : (
          <ProjectHub
            recentProjects={recentProjects}
            environment={wsEnv}
            hasActiveProject={Boolean(activeProject && activeEdition)}
            onOpenProject={handleOpenProject}
            onReturnToActive={() => setShowHub(false)}
            onRefreshStatus={refreshHubOnly}
            onToast={showToast}
          />
        )}
        {showJobsDrawer && (
          <JobsDrawer jobs={jobs} logsByJob={logsByJob} onClose={() => setShowJobsDrawer(false)} onCancelJob={handleCancelJob} />
        )}
        <div className={`rv-toast ${toastMsg ? 'show' : ''}`}>{toastMsg || '已复制'}</div>
      </div>
    );
  }

  if (loadErr) {
    return (
      <>
        <style>{COMBINED_STYLES}</style>
        <div style={{ padding: 48, color: 'var(--coral-text)', fontFamily: '"SF Mono", Menlo, monospace', fontSize: 13 }}>
          Failed to load preview bundle: {loadErr}
          {wsMode && (
            <div style={{ marginTop: 14 }}>
              <button className="rv-btn amber" onClick={() => setShowHub(true)}>
                <IconArrowLeft size={12} /> 返回工程库
              </button>
            </div>
          )}
        </div>
      </>
    );
  }

  if (!bundle) {
    return (
      <>
        <style>{COMBINED_STYLES}</style>
        <div className="rv-loading-screen">
          <IconBrandMark size={24} />
          <div style={{ fontSize: 13, fontWeight: 500, color: '#EDEDED' }}>正在加载 Video Studio 审片台</div>
          <div className="rv-loading-bar" />
        </div>
      </>
    );
  }

  const runningJobsCount = jobs.filter((j) => j.status === 'running').length;
  const activePreviewJob =
    jobs.find((j) => j.status === 'running' && (j.kind === 'preview' || j.kind === 'dry-preview')) || null;
  const isSilentOrMissingPreview = Boolean(
    wsMode && (bundle.mode === 'dry-preview' || bundle.missingPreviewBundle || chapters.length === 0)
  );
  const isCurrentSceneApproved = Boolean(
    activeScene && approvedScenes[activeScene.key] && !sceneHasNoteMap[activeScene.key]
  );

  return (
    <div className={isMacDesktop ? 'vs-macos-inset' : ''}>
      <style>{COMBINED_STYLES}</style>
      {showTimelineStudio ? (
        <TimelineStudioPage
          wsMode={wsMode} projectTitle={bundle.projectTitle || ''} slug={bundle.slug || ''}
          chapters={effectiveChapters} rawProject={editorState?.source} masterAudioFile={bundle.masterAudioFile}
          playerInputProps={playerInputProps} activeProject={activeProject} activeEdition={activeEdition}
          initialFrame={effectiveFullFrame} previewHud={previewHud}
          avatarEnabled={avatarEnabled} avatarToggling={avatarToggling} onToggleAvatar={handleToggleAvatar}
          effectiveReviewSubMode={effectiveReviewSubMode}
          hasReviewText={hasReviewText} exportSubtitlesEnabled={exportSubtitlesEnabled}
          playbackRate={playbackRate} isMuted={isMuted} notes={notes} approvedScenes={approvedScenes} saveState={saveState}
          isDryPreview={bundle.mode === 'dry-preview'}
          previewBanner={isSilentOrMissingPreview ? (
            <PreviewRebuildBanner
              missingBundle={Boolean(bundle.missingPreviewBundle || chapters.length === 0)}
              missingError={bundle.error} runningJob={activePreviewJob}
              onRebuildPreview={handleTriggerPreviewRebuild} onOpenJobs={() => setShowJobsDrawer(true)}
            />
          ) : undefined}
          anyModalOpen={anyModalOpen} bridgeRef={timelineBridgeRef} onOpenShortcuts={handleOpenShortcuts}
          onReturnToReview={handleReturnFromTimeline} onSwitchEdition={handleSwitchEdition}
          onToggleHud={handleToggleHud} onSelectSubMode={handleSelectSubMode} onSelectRate={setPlaybackRate}
          onToggleMute={() => setIsMuted((v) => !v)} onOpenExport={handleOpenExport}
          onToggleSceneApproval={toggleSceneApproval} onToggleNoteTag={toggleTagOnItem}
          onUpdateNoteText={updateNoteText} onDeleteNote={deleteSingleNote}
          onCopyToClipboard={copyToClipboard} onToast={showToast}
        />
      ) : (
      <div className="rv-shell">
        <ReviewTopbar
          wsMode={wsMode} projectTitle={bundle.projectTitle || ''} slug={bundle.slug || ''}
          totalDurationSec={fullIndex.totalDurationSec} activeProject={activeProject} activeEdition={activeEdition}
          viewMode={viewMode} changedSceneCount={changedSceneCount} previewHud={previewHud}
          avatarEnabled={avatarEnabled} avatarToggling={avatarToggling}
          bgmEnabled={derivedBgmEnabled} bgmPanelOpen={showBgmPanel} bgmRemixing={bgmRemixing}
          effectiveReviewSubMode={effectiveReviewSubMode} hasReviewText={hasReviewText}
          exportSubtitlesEnabled={exportSubtitlesEnabled} approvedCount={approvedCount}
          totalScenes={fullIndex.scenes.length} flaggedSceneCount={flaggedSceneCount}
          runningJobsCount={runningJobsCount} onOpenHub={handleOpenHub}
          onOpenTimelineStudio={handleOpenTimelineStudio} onSwitchEdition={handleSwitchEdition}
          onSelectViewMode={handleSelectViewMode} onToggleHud={handleToggleHud} onToggleAvatar={handleToggleAvatar}
          onToggleBgmPanel={() => setShowBgmPanel((v) => !v)} onSelectSubMode={handleSelectSubMode}
          onOpenProjectDir={handleOpenProjectDir} onOpenPublishGuide={handleOpenPublishGuide}
          onToggleJobs={handleToggleJobs} onOpenShortcuts={handleOpenShortcuts} onOpenExport={handleOpenExport}
        />

        {/* Main Resizable Split Workspace */}
        <div
          className="rv-main"
          ref={mainWorkspaceRef}
          style={{ ['--split-left' as string]: `${splitLeftPct}%` }}
        >
          {/* Left Stage */}
          <section className="rv-stage">
            {viewMode === 'storyboard' ? (
              <StoryboardContactView
                hasStoryboard={bundle.hasStoryboard}
                sbCacheBust={sbCacheBust}
                scenes={fullIndex.scenes}
                activeSceneKey={activeScene?.key}
                onSelectScene={(frame) => seekFullAndPlay(frame, true)}
              />
            ) : (
              <>
                {isSilentOrMissingPreview && (
                  <PreviewRebuildBanner
                    missingBundle={Boolean(bundle.missingPreviewBundle || chapters.length === 0)}
                    missingError={bundle.error}
                    runningJob={activePreviewJob}
                    onRebuildPreview={handleTriggerPreviewRebuild}
                    onOpenJobs={() => setShowJobsDrawer(true)}
                  />
                )}
                <div className="rv-player-area">
                  <div className="rv-player-frame" ref={playerFrameRef}>
                    <Player
                      key={`${viewMode}_${bundle.mode || 'none'}_${bundle.editionId || ''}`}
                      ref={playerRef}
                      component={viewMode === 'diff' ? StudioDiffVideo : StudioFullVideo}
                      inputProps={playerInputProps}
                      durationInFrames={viewMode === 'diff' ? diffIndex.totalFrames : fullIndex.totalFrames}
                      fps={fullIndex.fps}
                      compositionWidth={1920}
                      compositionHeight={1080}
                      playbackRate={playbackRate}
                      initiallyMuted={isMuted}
                      controls={false}
                      clickToPlay
                      spaceKeyToPlayOrPause
                      acknowledgeRemotionLicense
                      style={{ width: '100%', height: '100%' }}
                    />
                  </div>
                </div>

                <ReviewTransportBar
                  isPlaying={isPlaying} isMuted={isMuted} playbackRate={playbackRate} loopMode={loopMode}
                  globalSec={activeLocation.globalSec} totalDurationSec={fullIndex.totalDurationSec} fps={fullIndex.fps}
                  activeScene={activeScene} activeClause={activeClause} isCurrentSceneApproved={isCurrentSceneApproved}
                  onJumpAdjacentScene={jumpAdjacentScene} onStepPlayhead={stepPlayhead}
                  onTogglePlay={() => playerRef.current?.toggle()} onSelectRate={setPlaybackRate}
                  onToggleMute={() => setIsMuted((v) => !v)} onFullscreen={handleFullscreen}
                  onCycleLoopMode={cycleLoopMode} onToggleSceneApproval={toggleSceneApproval}
                  onCopyToClipboard={(text) => copyToClipboard(text)} onMarkCurrentClause={markCurrentPlayheadClause}
                />

                <LowerTimelineDeck
                  chapters={fullIndex.chapters} scenes={fullIndex.scenes} totalFrames={fullIndex.totalFrames}
                  effectiveFullFrame={effectiveFullFrame} playheadPct={playheadPct} waveformSamples={waveformSamples}
                  sceneBoundaryFrames={sceneBoundaryFrames} sceneBands={waveformSceneBands}
                  noteMarkers={waveformNoteMarkers} resolveHoverInfo={resolveWaveformHoverInfo}
                  effectiveLoopRange={effectiveLoopRange} activeChapterIndex={activeLocation.chapter?.chapterIndex}
                  activeScene={activeScene} lowerDeckTab={lowerDeckTab} deckScrollRef={deckScrollRef}
                  sceneHasNoteMap={sceneHasNoteMap} approvedScenes={approvedScenes} notes={notes}
                  activeRawSceneData={activeRawSceneData} onSelectDeckTab={setLowerDeckTab}
                  onSeekFullAndPlay={seekFullAndPlay} onToggleSceneApproval={toggleSceneApproval}
                  onCopyToClipboard={(text) => copyToClipboard(text)}
                />
              </>
            )}
          </section>

          {/* Draggable Split Handle */}
          <div
            className={`rv-splitter ${isDraggingSplit ? 'dragging' : ''}`}
            onPointerDown={handleStartSplitDrag}
            onDoubleClick={handleResetSplit}
            title="拖拽调整左右比例（双击恢复 55 / 45）"
            role="separator"
            aria-orientation="vertical"
          />

          {/* Right Two-Way Inspector (Pure Read-Only Review by default; Advanced Micro-Edit via Menu ⌘\) */}
          <aside className="rv-inspector">
            {wsMode && inspectorTab === 'edit' ? (
              <>
                <div className="vs-me-toolbar" style={{ background: '#0A0A0A', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#EDEDED', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <IconSliders size={13} /> 高级微剪面板
                  </span>
                  <button className="rv-mini" onClick={() => setInspectorTab('review')}>
                    <IconArrowLeft size={11} /> 返回只读阅片
                  </button>
                </div>
                <MicroEditPanel
                  editorState={editorState}
                  activeSceneId={activeScene?.sceneId || ''}
                  activeClauseIdx0={activeClause ? activeClause.clauseIdx1 - 1 : null}
                  onRefreshAll={async (reloadBundle) => {
                    await refreshWorkspaceStatus();
                    if (reloadBundle) await fetchBundle(true, true);
                  }}
                  onApplyPatchSuccess={handleApplyPatchSuccess}
                  onSeekToClause={(sceneId, clIdx0) => {
                    const sc = fullIndex.scenes.find((s) => s.sceneId === sceneId);
                    const cl = sc?.clauses?.[clIdx0];
                    if (cl) seekFullAndPlay(cl.globalStartFrame, true);
                    else if (sc) seekFullAndPlay(sc.globalStartFrame, true);
                  }}
                  onTriggerResynth={handleTriggerResynth}
                  onToast={showToast}
                />
              </>
            ) : (
              <>
                <ReviewFilterBar
                  chapters={fullIndex.chapters} hasReviewText={hasReviewText} searchQuery={searchQuery}
                  chapterFilter={chapterFilter} autoFollow={autoFollow} unapprovedOnly={unapprovedOnly}
                  englishOnly={englishOnly} ttsOnly={ttsOnly} diffOnly={diffOnly} markedOnly={markedOnly}
                  unapprovedCount={unapprovedCount} englishClauseCount={englishClauseCount}
                  changedSceneCount={changedSceneCount} noteCount={noteCount} hasAnyActiveFilter={hasAnyActiveFilter}
                  onSearchChange={setSearchQuery} onToggleAutoFollow={() => setAutoFollow((v) => !v)}
                  onToggleUnapproved={() => setUnapprovedOnly((v) => !v)} onToggleEnglish={() => setEnglishOnly((v) => !v)}
                  onToggleTts={() => setTtsOnly((v) => !v)} onToggleDiff={() => setDiffOnly((v) => !v)}
                  onToggleMarked={() => setMarkedOnly((v) => !v)} onResetFilters={resetAllFilters}
                  onSelectChapter={(val, startFrame) => {
                    setChapterFilter(val);
                    if (typeof startFrame === 'number') seekFullAndPlay(startFrame, false);
                  }}
                />
                <ReviewScriptList
                  listScrollRef={listScrollRef} filteredChapters={filteredChapters} hasAnyActiveFilter={hasAnyActiveFilter}
                  activeSceneKey={activeScene?.key} activeClauseKey={activeClause?.key} englishOnly={englishOnly}
                  notes={notes} openBoxes={openBoxes} onResetFilters={resetAllFilters} onSeekFullAndPlay={seekFullAndPlay}
                  onToggleSceneApproval={toggleSceneApproval} onCopyToClipboard={copyToClipboard}
                  onToggleOpenBox={handleToggleOpenBox} onDismissEmptyBox={handleDismissEmptyBox}
                  onToggleTag={toggleTagOnItem} onUpdateNoteText={updateNoteText}
                />
                <ReviewBasket
                  wsMode={wsMode} notes={notes} notesMarkdown={notesMarkdown} saveState={saveState}
                  hasActiveEdition={Boolean(activeEdition)} onJumpToNote={handleJumpToNote} onDeleteNote={deleteSingleNote}
                  onRequestClearNotes={() => setShowClearNotesModal(true)} onSaveNotes={saveNotesToWorkspace}
                  onCopyForAgent={handleCopyForAgent} onCopyMarkdown={handleCopyMarkdown}
                />
              </>
            )}
          </aside>
        </div>
      </div>
      )}

      <BgmStudioPanel
        isOpen={showBgmPanel} isDryPreview={bundle.mode === 'dry-preview'} mainPlayerIsPlaying={isPlaying}
        onClose={() => setShowBgmPanel(false)} onPauseMainPlayer={() => playerRef.current?.pause()}
        onBgmSaved={handleBgmSaved} onBgmStatusChange={setBgmEnabledHint}
        onRemixingChange={setBgmRemixing} onToast={showToast}
      />

      {wsMode && showExportModal && activeEdition && (
        <ExportModal
          edition={activeEdition}
          onClose={() => setShowExportModal(false)}
          onJobStarted={handleJobStarted}
          onToast={showToast}
        />
      )}

      {showClearNotesModal && noteCount > 0 && (
        <ClearNotesModal
          noteCount={noteCount}
          onClose={() => setShowClearNotesModal(false)}
          onConfirm={clearNotes}
        />
      )}

      {showShortcutsModal && (
        <ShortcutHelpModal
          wsMode={wsMode}
          hasReviewText={hasReviewText}
          onClose={() => setShowShortcutsModal(false)}
        />
      )}

      {wsMode && showJobsDrawer && (
        <JobsDrawer
          jobs={jobs}
          logsByJob={logsByJob}
          onClose={() => setShowJobsDrawer(false)}
          onCancelJob={handleCancelJob}
        />
      )}

      <div className={`rv-toast ${toastMsg ? 'show' : ''}`}>{toastMsg || '已复制'}</div>
    </div>
  );
};
