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
  CLAUSE_TAGS,
  ReviewSubModeToggle,
  SCENE_TAGS,
  SPEED_OPTIONS,
  SUB_MODE_LS_KEY,
  SUB_MODE_OPTIONS,
  StoryboardContactView,
  loadInitialSubMode,
  renderClauseDisplayText,
} from './ReviewControls';
import { WaveformScrubBar, type LoopRange } from './WaveformScrubBar';
import { DESKTOP_EXTRA_STYLES } from './desktopStyles';
import { ProjectHub } from './ProjectHub';
import { MicroEditPanel } from './MicroEditPanel';
import { ExportModal, JobsDrawer, PreviewRebuildBanner } from './ExportAndJobsModal';
import { ReviewTopbar } from './ReviewTopbar';
import { LowerTimelineDeck } from './LowerTimelineDeck';
import { useDesktopWorkspace } from './useDesktopWorkspace';
import { IconArrowLeft, IconCheck, IconCopy, IconEdit, IconPause, IconPlay, IconPlus, IconRepeat, IconSave, IconSkipBack, IconSkipForward, IconSliders, IconTerminal } from './Icons';

type ViewMode = 'full' | 'diff' | 'storyboard';
type LowerDeckTab = 'timeline' | 'scene_detail';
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
  const [lowerDeckTab, setLowerDeckTab] = useState<LowerDeckTab>('timeline');
  const [loopMode, setLoopMode] = useState<LoopMode>('off');
  const [loopTarget, setLoopTarget] = useState<LoopRange | null>(null);
  const [previewHud, setPreviewHud] = useState<boolean>(true);
  const [reviewSubMode, setReviewSubMode] = useState<ReviewSubtitleMode>(loadInitialSubMode);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [currentFrame, setCurrentFrame] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Filters & inspector state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [autoFollow, setAutoFollow] = useState<boolean>(true);
  const [englishOnly, setEnglishOnly] = useState<boolean>(false);
  const [ttsOnly, setTtsOnly] = useState<boolean>(false);
  const [diffOnly, setDiffOnly] = useState<boolean>(false);
  const [unapprovedOnly, setUnapprovedOnly] = useState<boolean>(false);
  const [markedOnly, setMarkedOnly] = useState<boolean>(false);
  const [basketCollapsed, setBasketCollapsed] = useState<boolean>(false);

  // Review notes & per-scene approvals
  const [notes, setNotes] = useState<Record<string, ReviewNoteEntry>>({});
  const [approvedScenes, setApprovedScenes] = useState<Record<string, boolean>>({});
  const [openBoxes, setOpenBoxes] = useState<Record<string, boolean>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [toastMsg, setToastMsg] = useState<string>('');
  const [sbCacheBust, setSbCacheBust] = useState<number>(() => Date.now());

  const playerRef = useRef<PlayerRef | null>(null);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const deckScrollRef = useRef<HTMLDivElement | null>(null);
  const pendingSeekRef = useRef<{ frame: number; play: boolean } | null>(null);
  const bundleVersionRef = useRef<string>('');
  const toastTimerRef = useRef<number | null>(null);
  const lastAutoScrollKeyRef = useRef<string>('');
  const notesInitializedRef = useRef<boolean>(false);
  const loopRangeRef = useRef<LoopRange | null>(null);
  const loopModeRef = useRef<LoopMode>('off');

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
  const resetEditionUi = useCallback(() => {
    notesInitializedRef.current = false;
    setNotes({});
    setApprovedScenes({});
    setOpenBoxes({});
    setCurrentFrame(0);
    setViewMode('full');
    setLoopMode('off');
    setLoopTarget(null);
  }, []);

  const {
    wsMode,
    desktop,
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
    handleSwitchEdition,
    handleApplyPatchSuccess,
    handleTriggerPreviewRebuild,
    handleTriggerResynth,
    handleCancelJob,
    handleJobStarted,
    runUndo,
    runRedo,
  } = useDesktopWorkspace({
    bundleVersionRef,
    onFetchBundle: fetchBundle,
    onResetEditionUi: resetEditionUi,
    onSetLoadErr: setLoadErr,
    onToast: showToast,
    onMenuNavigate: (action) => menuNavRef.current(action),
  });

  // Restore notes & approvals from server / localStorage
  useEffect(() => {
    if (!bundle?.slug || notesInitializedRef.current) return;
    notesInitializedRef.current = true;
    const lsNotesKey = `vstudio_player_notes_${bundle.slug}`;
    const lsAppKey = `vstudio_player_approved_${bundle.slug}`;
    (async () => {
      try {
        const res = await fetch('/api/notes', { cache: 'no-store' });
        if (res.ok) {
          const payload = await res.json();
          const hasSrvNotes = payload?.notes && Object.keys(payload.notes).length > 0;
          const hasSrvApp = payload?.approved && Object.keys(payload.approved).length > 0;
          if (hasSrvNotes) setNotes(payload.notes);
          if (hasSrvApp) setApprovedScenes(payload.approved);
          if (hasSrvNotes || hasSrvApp) return;
        }
      } catch {
        // fallback to localStorage
      }
      try {
        const rawN = localStorage.getItem(lsNotesKey);
        if (rawN) {
          const parsed = JSON.parse(rawN);
          if (parsed && typeof parsed === 'object') setNotes(parsed);
        }
        const rawA = localStorage.getItem(lsAppKey);
        if (rawA) {
          const parsedA = JSON.parse(rawA);
          if (parsedA && typeof parsedA === 'object') setApprovedScenes(parsedA);
        }
      } catch {
        // ignore
      }
    })();
  }, [bundle?.slug]);

  useEffect(() => {
    if (!bundle?.slug || !notesInitializedRef.current) return;
    try {
      localStorage.setItem(`vstudio_player_notes_${bundle.slug}`, JSON.stringify(notes));
      localStorage.setItem(`vstudio_player_approved_${bundle.slug}`, JSON.stringify(approvedScenes));
    } catch {
      // ignore
    }
  }, [bundle?.slug, notes, approvedScenes]);

  // Live hot-reload polling (/api/version every 1.5s)
  useEffect(() => {
    const timer = window.setInterval(async () => {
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
    }, 1500);
    return () => window.clearInterval(timer);
  }, [activeProject, fetchBundle, fetchEditorSource, showHub, wsMode]);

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

  // Subscribe to @remotion/player frameupdate / play / pause + enforce Scene/Clause Loop!
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const onFrameUpdate: CallbackListener<'frameupdate'> = (e) => {
      const f = e.detail.frame;
      if (loopModeRef.current !== 'off' && loopRangeRef.current && player.isPlaying()) {
        const lr = loopRangeRef.current;
        if (f >= lr.endFrame) {
          player.seekTo(lr.startFrame);
          setCurrentFrame(lr.startFrame);
          return;
        }
      }
      setCurrentFrame(f);
    };
    const onPlay: CallbackListener<'play'> = () => setIsPlaying(true);
    const onPause: CallbackListener<'pause'> = () => setIsPlaying(false);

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
  }, [viewMode, bundle?.bundleVersion]);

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

  const persistToServer = useCallback(
    async (
      nextNotes: Record<string, ReviewNoteEntry>,
      nextApproved: Record<string, boolean>,
      nextMarkdown: string,
      silent = false
    ) => {
      if (!silent) setSaveState('saving');
      try {
        const res = await fetch('/api/notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notes: nextNotes, approved: nextApproved, markdown: nextMarkdown }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!silent) {
          setSaveState('saved');
          showToast(`已保存至 ${data.fileName || 'review_notes.md'}`);
        }
      } catch {
        if (!silent) {
          setSaveState('idle');
          showToast('保存失败，可直接点「一键复制」粘贴给 AI');
        }
      }
    },
    [showToast]
  );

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
      // Adding a note clears green approval on that scene so pending status stays honest
      setApprovedScenes((prev) => {
        if (!prev[base.sceneId]) return prev;
        const copy = { ...prev };
        delete copy[base.sceneId];
        return copy;
      });
      setSaveState('idle');
    },
    []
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
        // Silently sync approval progress to workspace disk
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
  }, [activeLocation]);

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

  // Pro NLE Keyboard Shortcuts + macOS Cmd+Z / Cmd+E / Cmd+O + Native Menu Bridge
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (wsMode && (e.metaKey || e.ctrlKey) && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'o' && e.shiftKey) {
          e.preventDefault();
          setShowHub((v) => !v);
          return;
        }
        if (lower === 'o' && !e.shiftKey) {
          e.preventDefault();
          if (desktop) {
            desktop.openProjectDialog().then((p) => {
              if (p) void handleOpenProject(p);
            });
          } else {
            setShowHub(true);
          }
          return;
        }
        if (lower === 'e' && activeEdition && !showHub) {
          e.preventDefault();
          setShowExportModal(true);
          return;
        }
        if (lower === 'z' && !isEditable && activeEdition && !showHub) {
          e.preventDefault();
          if (e.shiftKey) runRedo();
          else runUndo();
          return;
        }
      }

      if (isEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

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
          showToast(`倍速 ${nextRate.toFixed(2).replace(/0$/, '')}x`);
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
    desktop,
    activeEdition,
    showHub,
    handleOpenProject,
    runUndo,
    runRedo,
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
    if (action === 'view-full') setViewMode('full');
    else if (action === 'view-diff') {
      setViewMode('diff');
      setCurrentFrame(0);
    } else if (action === 'view-storyboard') setViewMode('storyboard');
    else if (action === 'play-pause') playerRef.current?.toggle();
    else if (action === 'prev-scene') jumpAdjacentScene(-1);
    else if (action === 'next-scene') jumpAdjacentScene(1);
  };

  const noteCount = useMemo(() => Object.keys(notes).length, [notes]);
  const sceneHasNoteMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const sc of fullIndex.scenes) {
      map[sc.key] = Boolean(notes[sc.key]) || sc.clauses.some((c) => Boolean(notes[c.key]));
    }
    return map;
  }, [fullIndex.scenes, notes]);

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

  const hasAnyActiveFilter =
    chapterFilter !== 'all' ||
    Boolean(searchQuery.trim()) ||
    englishOnly ||
    ttsOnly ||
    diffOnly ||
    unapprovedOnly ||
    markedOnly;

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
    await persistToServer(notes, approvedScenes, notesMarkdown, false);
  }, [persistToServer, notes, approvedScenes, notesMarkdown]);

  const clearNotes = useCallback(async () => {
    setNotes({});
    setOpenBoxes({});
    setSaveState('idle');
    await persistToServer({}, approvedScenes, '', true);
    showToast('已清空修改清单（验收打勾保留）');
  }, [approvedScenes, persistToServer, showToast]);

  const exportSubtitlesEnabled = chapters.length === 0 || chapters[0]?.showSubtitles !== false;
  const effectiveReviewSubMode: ReviewSubtitleMode = hasReviewText
    ? reviewSubMode
    : reviewSubMode === 'off'
    ? 'off'
    : 'orig';

  const playerInputProps: StudioPreviewProps = useMemo(
    () => ({
      projectTitle: bundle?.projectTitle,
      slug: bundle?.slug,
      previewKey: bundle?.previewKey,
      bundleVersion: bundle?.bundleVersion,
      mode: bundle?.mode,
      previewHud,
      reviewSubMode: effectiveReviewSubMode,
      masterAudioFile: bundle?.masterAudioFile,
      chapters,
      payload: chapters[0],
      diffWindows,
      diffSummary: bundle?.diffSummary,
    }),
    [bundle, chapters, diffWindows, previewHud, effectiveReviewSubMode]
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

  const combinedStyles = `${APP_STYLES}\n${DESKTOP_EXTRA_STYLES}`;

  if (wsMode && (!wsReady || showHub || !activeProject || !activeEdition)) {
    return (
      <div className={isMacDesktop ? 'vs-macos-inset' : ''}>
        <style>{combinedStyles}</style>
        {!wsReady ? (
          <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#888888', fontSize: 13.5, fontWeight: 500 }}>
            正在启动 Video Studio 工作台…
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
        {showJobsDrawer && <JobsDrawer jobs={jobs} logsByJob={logsByJob} onClose={() => setShowJobsDrawer(false)} onCancelJob={handleCancelJob} />}
        <div className={`rv-toast ${toastMsg ? 'show' : ''}`}>{toastMsg || '已复制'}</div>
      </div>
    );
  }

  if (loadErr) {
    return (
      <>
        <style>{combinedStyles}</style>
        <div style={{ padding: 48, color: 'var(--coral-text)', fontFamily: '"SF Mono", Menlo, monospace', fontSize: 13 }}>
          Failed to load preview bundle: {loadErr}
          {wsMode && (
            <div style={{ marginTop: 14 }}>
              <button className="rv-btn amber" onClick={() => setShowHub(true)}><IconArrowLeft size={12} /> 返回工程库</button>
            </div>
          )}
        </div>
      </>
    );
  }

  if (!bundle) {
    return (
      <>
        <style>{combinedStyles}</style>
        <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#888888', fontSize: 13.5, fontWeight: 500 }}>
          正在加载 Video Studio 审片台…
        </div>
      </>
    );
  }

  const runningJobsCount = jobs.filter((j) => j.status === 'running').length;
  const activePreviewJob = jobs.find((j) => j.status === 'running' && (j.kind === 'preview' || j.kind === 'dry-preview')) || null;
  const isSilentOrMissingPreview = Boolean(wsMode && (bundle.mode === 'dry-preview' || bundle.missingPreviewBundle || chapters.length === 0));
  const isCurrentSceneApproved = Boolean(
    activeScene && approvedScenes[activeScene.key] && !sceneHasNoteMap[activeScene.key]
  );

  return (
    <div className={isMacDesktop ? 'vs-macos-inset' : ''}>
      <style>{combinedStyles}</style>
      <div className="rv-shell">
        <ReviewTopbar
          wsMode={wsMode}
          projectTitle={bundle.projectTitle || ''}
          slug={bundle.slug || ''}
          totalDurationSec={fullIndex.totalDurationSec}
          activeProject={activeProject}
          activeEdition={activeEdition}
          viewMode={viewMode}
          changedSceneCount={changedSceneCount}
          previewHud={previewHud}
          effectiveReviewSubMode={effectiveReviewSubMode}
          hasReviewText={hasReviewText}
          exportSubtitlesEnabled={exportSubtitlesEnabled}
          approvedCount={approvedCount}
          totalScenes={fullIndex.scenes.length}
          flaggedSceneCount={flaggedSceneCount}
          runningJobsCount={runningJobsCount}
          onOpenHub={() => setShowHub(true)}
          onSwitchEdition={handleSwitchEdition}
          onSelectViewMode={(mode) => {
            setViewMode(mode);
            if (mode === 'diff') setCurrentFrame(0);
          }}
          onToggleHud={() => setPreviewHud((v) => !v)}
          onSelectSubMode={(mode) => selectReviewSubMode(mode, true)}
          onToggleJobs={() => setShowJobsDrawer((v) => !v)}
          onOpenExport={() => setShowExportModal(true)}
        />

        {/* Main Split Workspace */}
        <div className="rv-main">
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
                  <div className="rv-player-frame">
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
                      controls
                      clickToPlay
                      spaceKeyToPlayOrPause
                      acknowledgeRemotionLicense
                      style={{ width: '100%', height: '100%' }}
                    />
                  </div>
                </div>

                {/* Live Playhead Action Dock + Shuttle + Loop + Quick Approve */}
                <div className="rv-playhead-bar">
                  <div className="rv-ph-meta">
                    <span>Ch{String(activeLocation.chapter?.chapterIndex || 1).padStart(2, '0')}</span>
                    <span className="rv-ph-id">{activeScene?.sceneId || '-'}</span>
                    {activeClause && (
                      <span className="rv-ph-cl">
                        句#{activeClause.clauseIdx1}/{activeClause.totalSceneClauses}
                      </span>
                    )}
                    <span className="rv-ph-prim">{activeScene?.primitive || '-'}</span>
                    <span className="rv-ph-ts">
                      {formatTimecode(activeLocation.globalSec)} / {formatTimecode(fullIndex.totalDurationSec)}
                    </span>
                  </div>
                  <div className="rv-ph-actions">
                    <div className="rv-speed-group" role="group" aria-label="播放倍速">
                      {SPEED_OPTIONS.map((sp) => (
                        <button
                          key={sp}
                          className={`rv-speed-pill ${playbackRate === sp ? 'active' : ''}`}
                          onClick={() => setPlaybackRate(sp)}
                        >
                          {sp.toFixed(2).replace(/0$/, '')}x
                        </button>
                      ))}
                    </div>
                    <div className="rv-step-group" title="切幕与逐秒/逐帧控制（快捷键 [ / ] / J / K / L）">
                      <button className="rv-step-btn" onClick={() => jumpAdjacentScene(-1)} title="上一幕 ([)">
                        <IconSkipBack size={12} /> 幕
                      </button>
                      <button className="rv-step-btn" onClick={() => stepPlayhead(-fullIndex.fps)} title="后退 1 秒">
                        -1s
                      </button>
                      <button className="rv-step-btn" onClick={() => playerRef.current?.toggle()} title="播放/暂停 (Space / K)">
                        {isPlaying ? <IconPause size={12} /> : <IconPlay size={12} />}
                      </button>
                      <button className="rv-step-btn" onClick={() => stepPlayhead(fullIndex.fps)} title="前进 1 秒">
                        +1s
                      </button>
                      <button className="rv-step-btn" onClick={() => jumpAdjacentScene(1)} title="下一幕 (])">
                        幕 <IconSkipForward size={12} />
                      </button>
                    </div>
                    <button
                      className={`rv-btn ${
                        loopMode === 'clause' ? 'emerald' : loopMode === 'scene' ? 'active' : ''
                      }`}
                      onClick={cycleLoopMode}
                      title="点击切换：关闭循环 → 单幕循环 → 单句循环"
                    >
                      <IconRepeat size={12} /> {loopMode === 'off' ? '循环:关' : loopMode === 'scene' ? '循环幕' : '循环句'}
                    </button>
                    <button
                      className={`rv-btn ${isCurrentSceneApproved ? 'emerald-solid' : 'emerald'}`}
                      onClick={() => activeScene && toggleSceneApproval(activeScene.sceneId)}
                      title="标记当前幕验收通过 (快捷键 Shift+A)"
                    >
                      <IconCheck size={12} /> {isCurrentSceneApproved ? '已通过' : '通过'}
                    </button>
                    <button
                      className="rv-btn"
                      onClick={() => {
                        if (activeScene) copyToClipboard(formatSingleLocator(activeScene, activeClause));
                      }}
                      title="复制当前句定位 (快捷键 Shift+C)"
                    >
                      <IconCopy size={12} /> 复制句
                    </button>
                    <button
                      className="rv-btn coral"
                      onClick={markCurrentPlayheadClause}
                      title="暂停并在右侧打开当前句修改框 (快捷键 Shift+M)"
                    >
                      <IconPlus size={12} /> 改
                    </button>
                  </div>
                </div>

                <LowerTimelineDeck
                  chapters={fullIndex.chapters}
                  scenes={fullIndex.scenes}
                  totalFrames={fullIndex.totalFrames}
                  effectiveFullFrame={effectiveFullFrame}
                  playheadPct={playheadPct}
                  waveformSamples={waveformSamples}
                  sceneBoundaryFrames={sceneBoundaryFrames}
                  effectiveLoopRange={effectiveLoopRange}
                  activeChapterIndex={activeLocation.chapter?.chapterIndex}
                  activeScene={activeScene}
                  activeClause={activeClause}
                  lowerDeckTab={lowerDeckTab}
                  deckScrollRef={deckScrollRef}
                  sceneHasNoteMap={sceneHasNoteMap}
                  approvedScenes={approvedScenes}
                  activeRawSceneData={activeRawSceneData}
                  onSelectDeckTab={setLowerDeckTab}
                  onSeekFullAndPlay={seekFullAndPlay}
                  onToggleSceneApproval={toggleSceneApproval}
                  onCopyToClipboard={(text) => copyToClipboard(text)}
                />
              </>
            )}
          </section>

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
            <div className="rv-filters">
              <div className="rv-filter-row">
                <input
                  className="rv-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    hasReviewText
                      ? '搜英文/中文译文、ch2_s3 或原语...'
                      : '搜台词、ch2_s3、品牌或原语...'
                  }
                />
                <button
                  className={`rv-btn ${autoFollow ? 'active' : ''}`}
                  onClick={() => setAutoFollow((v) => !v)}
                  title="播放或拖动时自动将当前幕置顶"
                >
                  置顶跟随:{autoFollow ? '开' : '关'}
                </button>
                <button
                  className={`rv-btn ${unapprovedOnly ? 'active' : ''}`}
                  onClick={() => setUnapprovedOnly((v) => !v)}
                  title="只看尚未勾选「通过」的幕"
                >
                  未验收({unapprovedCount})
                </button>
                <button
                  className={`rv-btn ${englishOnly ? 'active' : ''}`}
                  onClick={() => setEnglishOnly((v) => !v)}
                  title="只看有英文的台词句（方便集中核对中英混排读音与字幕）"
                >
                  含英文({englishClauseCount})
                </button>
                <button
                  className={`rv-btn ${ttsOnly ? 'active' : ''}`}
                  onClick={() => setTtsOnly((v) => !v)}
                  title="只看有独立 TTS 注音改写的台词句"
                >
                  注音
                </button>
                {changedSceneCount > 0 && (
                  <button
                    className={`rv-btn ${diffOnly ? 'active' : ''}`}
                    onClick={() => setDiffOnly((v) => !v)}
                  >
                    变更
                  </button>
                )}
                <button
                  className={`rv-btn ${markedOnly ? 'active' : ''}`}
                  onClick={() => setMarkedOnly((v) => !v)}
                >
                  已标({noteCount})
                </button>
              </div>
              <div className="rv-ch-pills">
                <button
                  className={`rv-ch-pill ${chapterFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setChapterFilter('all')}
                >
                  全部 {fullIndex.chapters.length} 章
                </button>
                {fullIndex.chapters.map((ch) => (
                  <button
                    key={ch.chapterIndex}
                    className={`rv-ch-pill ${chapterFilter === String(ch.chapterIndex) ? 'active' : ''}`}
                    onClick={() => {
                      setChapterFilter(String(ch.chapterIndex));
                      seekFullAndPlay(ch.startFrame, false);
                    }}
                  >
                    Ch{String(ch.chapterIndex).padStart(2, '0')} · {formatTimecode(ch.startSec)}
                  </button>
                ))}
              </div>
            </div>

            <div className="rv-list" ref={listScrollRef}>
              {filteredChapters.length === 0 ? (
                <div className="rv-empty-state">
                  <span>当前筛选条件下没有匹配的台词或分镜</span>
                  {hasAnyActiveFilter && (
                    <button className="rv-btn" onClick={resetAllFilters}>
                      重置筛选条件
                    </button>
                  )}
                </div>
              ) : (
                filteredChapters.map(({ ch, visibleScenes }) => (
                  <div key={ch.chapterIndex}>
                    <div
                      className="rv-ch-banner"
                      onClick={() => seekFullAndPlay(ch.startFrame, true)}
                      title="点击从本章开头开始播放"
                    >
                      <span className="rv-ch-name">
                        Ch{String(ch.chapterIndex).padStart(2, '0')} · {ch.chapterTitle}
                      </span>
                      <span className="rv-ch-meta">
                        {formatTimecode(ch.startSec)} · {ch.durationSec}s
                      </span>
                    </div>

                    {visibleScenes.map(({ sc, clausesToRender, scHasNote, anyClNote, isOk }) => {
                      const isScPlaying = activeScene?.key === sc.key;
                      const scFb = notes[sc.key];
                      const scOpen = Boolean(openBoxes[sc.key] || scHasNote);
                      const scBase: Omit<ReviewNoteEntry, 'tags' | 'note'> = {
                        key: sc.key,
                        type: 'scene',
                        chapterIndex: sc.chapterIndex,
                        sceneId: sc.sceneId,
                        primitive: sc.primitive,
                        ts: formatTimecode(sc.globalStartSec),
                        text: '',
                      };

                      return (
                        <div
                          key={sc.key}
                          id={`row_${sc.key}`}
                          className={`rv-scene-card ${isScPlaying ? 'playing-now' : ''} ${
                            scHasNote || anyClNote ? 'has-note' : isOk ? 'approved' : ''
                          }`}
                        >
                          <div className="rv-scene-head">
                            <div
                              className="rv-scene-left"
                              onClick={() => seekFullAndPlay(sc.globalStartFrame, true)}
                              title="点击跳播本幕"
                            >
                              <span className="rv-sc-num">#{String(sc.globalNum).padStart(2, '0')}</span>
                              <span className="rv-sc-id">{sc.sceneId}</span>
                              <span className="rv-sc-prim">{sc.primitive}</span>
                              {sc.diffStatus !== 'unchanged' && (
                                <span className="rv-sc-diff">
                                  {sc.diffStatus === 'added' ? 'NEW' : 'DIFF'}
                                </span>
                              )}
                              <span className="rv-sc-ts">
                                {formatTimecode(sc.globalStartSec)} ({sc.durationSec}s)
                              </span>
                            </div>
                            <div className="rv-sc-btns">
                              <button
                                className={`rv-mini ${isOk ? 'ok-solid' : 'ok'}`}
                                onClick={() => toggleSceneApproval(sc.sceneId)}
                                title="标记本幕验收通过"
                              >
                                <IconCheck size={11} /> {isOk ? '已通过' : '通过'}
                              </button>
                              <button
                                className="rv-mini"
                                onClick={() => copyToClipboard(formatSingleLocator(sc))}
                                title="复制本幕定位"
                              >
                                <IconCopy size={11} />
                              </button>
                              <button
                                className={`rv-mini ${scHasNote ? 'active' : ''}`}
                                onClick={() =>
                                  setOpenBoxes((prev) => ({ ...prev, [sc.key]: !prev[sc.key] }))
                                }
                              >
                                {scHasNote ? <><IconEdit size={11} /> 已标</> : <><IconPlus size={11} /> 画面</>}
                              </button>
                            </div>
                          </div>

                          {scOpen && (
                            <div className="rv-note-editor">
                              <div className="rv-chip-row">
                                {SCENE_TAGS.map((tag) => (
                                  <button
                                    key={tag}
                                    className={`rv-chip ${scFb?.tags.includes(tag) ? 'selected' : ''}`}
                                    onClick={() => toggleTagOnItem(sc.key, scBase, tag)}
                                  >
                                    {tag}
                                  </button>
                                ))}
                              </div>
                              <input
                                id={`inp_${sc.key}`}
                                className="rv-input"
                                type="text"
                                value={scFb?.note || ''}
                                placeholder="输入这一幕的画面/原语调整意见（如：换 flow_3node / 标题精简）..."
                                onChange={(e) => updateNoteText(sc.key, scBase, e.target.value)}
                              />
                            </div>
                          )}

                          <div>
                            {clausesToRender.map((cl) => {
                              const isClPlaying = activeClause?.key === cl.key;
                              const clFb = notes[cl.key];
                              const clHasNote = Boolean(clFb);
                              const clOpen = Boolean(openBoxes[cl.key] || clHasNote);
                              const clBase: Omit<ReviewNoteEntry, 'tags' | 'note'> = {
                                key: cl.key,
                                type: 'clause',
                                chapterIndex: sc.chapterIndex,
                                sceneId: sc.sceneId,
                                clauseIdx: cl.clauseIdx1,
                                ts: formatTimecode(cl.globalStartSec),
                                text: cl.displayText,
                                ttsText: cl.ttsText,
                              };

                              return (
                                <div
                                  key={cl.key}
                                  id={`row_${cl.key}`}
                                  className={`rv-clause-row ${isClPlaying ? 'playing-now' : ''} ${
                                    clHasNote ? 'has-note' : ''
                                  }`}
                                >
                                  <div className="rv-cl-top">
                                    <div
                                      className="rv-cl-main"
                                      onClick={() => seekFullAndPlay(cl.globalStartFrame, true)}
                                      title="点击句子直接跳到该帧播放"
                                    >
                                      <div className="rv-cl-line">
                                        <span className="rv-cl-idx">句#{cl.clauseIdx1}</span>
                                        <span className="rv-cl-ts">{formatTimecode(cl.globalStartSec)}</span>
                                        <span className="rv-cl-text">
                                          {renderClauseDisplayText(cl.displayText, englishOnly)}
                                        </span>
                                      </div>
                                      {cl.reviewText && (
                                        <div className="rv-cl-zh">中 · {cl.reviewText}</div>
                                      )}
                                      {cl.hasTtsDiff && (
                                        <div className="rv-cl-tts">TTS · {cl.ttsText}</div>
                                      )}
                                    </div>
                                    <div className="rv-cl-acts">
                                      <button
                                        className="rv-mini"
                                        onClick={() => copyToClipboard(formatSingleLocator(sc, cl))}
                                        title="一键复制本句定位"
                                      >
                                        <IconCopy size={11} />
                                      </button>
                                      <button
                                        className={`rv-mini ${clHasNote ? 'active' : ''}`}
                                        onClick={() => {
                                          setOpenBoxes((prev) => ({ ...prev, [cl.key]: !prev[cl.key] }));
                                          window.setTimeout(() => {
                                            const el = document.getElementById(`inp_${cl.key}`) as HTMLInputElement | null;
                                            if (el) el.focus();
                                          }, 20);
                                        }}
                                      >
                                        {clHasNote ? <IconEdit size={11} /> : <><IconPlus size={11} /> 改</>}
                                      </button>
                                    </div>
                                  </div>

                                  {clOpen && (
                                    <div className="rv-note-editor" style={{ borderRadius: 6, border: '1px solid var(--border-strong)' }}>
                                      <div className="rv-chip-row">
                                        {CLAUSE_TAGS.map((tag) => (
                                          <button
                                            key={tag}
                                            className={`rv-chip ${clFb?.tags.includes(tag) ? 'selected' : ''}`}
                                            onClick={() => toggleTagOnItem(cl.key, clBase, tag)}
                                          >
                                            {tag}
                                          </button>
                                        ))}
                                      </div>
                                      <input
                                        id={`inp_${cl.key}`}
                                        className="rv-input"
                                        type="text"
                                        value={clFb?.note || ''}
                                        placeholder="输入本句调整意见（如：改成「xxx」/ 英文读清楚点 / 停顿加到 600ms）..."
                                        onChange={(e) => updateNoteText(cl.key, clBase, e.target.value)}
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            {/* Sticky Bottom Feedback Basket */}
            <div className="rv-basket">
              <div className="rv-basket-head">
                <div className="rv-basket-title">
                  <span>审片修改单</span>
                  <span className="rv-count-pill">{noteCount} 条</span>
                  <button className="rv-mini" onClick={() => setBasketCollapsed((v) => !v)}>
                    {basketCollapsed ? '展开' : '收起'}
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button className="rv-btn coral" onClick={clearNotes}>
                    清空
                  </button>
                  <button
                    className={`rv-btn ${saveState === 'saved' ? 'copied' : 'emerald'}`}
                    onClick={saveNotesToWorkspace}
                    disabled={saveState === 'saving'}
                    title="直接保存到当前项目的 video_output/<slug>_review_notes.md"
                  >
                    {saveState === 'saving'
                      ? '保存中…'
                      : saveState === 'saved'
                      ? <><IconCheck size={12} /> 已存工作区</>
                      : <><IconSave size={12} /> 存到工作区</>}
                  </button>
                  {wsMode && activeEdition && (
                    <button
                      className="rv-btn amber"
                      onClick={async () => {
                        if (!notesMarkdown) {
                          showToast('还没有标记修改项，可先点任意一句或按 Shift+M');
                          return;
                        }
                        await persistToServer(notes, approvedScenes, notesMarkdown, true);
                        setSaveState('saved');
                        const notesPath = bundle.reviewNotesPath || `${activeEdition.outDir}/${activeEdition.slug}_review_notes.md`;
                        const agentPrompt = `请读取审片修改意见单 ${notesPath} ，按其中标注逐条修改工程 ${activeEdition.projectFile} 并重新运行 --preview 刷新预览。`;
                        copyToClipboard(agentPrompt, '已落盘并复制 Agent 修改指令，直接粘贴即可');
                      }}
                      title="自动保存修改单并复制精简指令直接丢给 Agent 执行"
                    >
                      <IconTerminal size={12} /> 复制给 Agent
                    </button>
                  )}
                  <button
                    className="rv-btn"
                    onClick={() => {
                      if (!notesMarkdown) {
                        showToast('还没有标记修改项，可先点任意一句或按 Shift+M');
                        return;
                      }
                      copyToClipboard(notesMarkdown, `已复制 ${noteCount} 条修改意见`);
                    }}
                  >
                    <IconCopy size={12} /> 复制全文
                  </button>
                </div>
              </div>
              {!basketCollapsed && (
                <textarea
                  className="rv-basket-area"
                  readOnly
                  value={notesMarkdown}
                  placeholder="拖拽声波轨快速定位停顿；J/K/L 梭控播放，[/] 切幕，Shift+A 验收通过，Shift+C 复制当前句，Shift+M 记一笔修改。"
                />
              )}
            </div>
            </>
            )}
          </aside>
        </div>
      </div>

      {wsMode && showExportModal && activeEdition && (
        <ExportModal
          edition={activeEdition}
          onClose={() => setShowExportModal(false)}
          onJobStarted={handleJobStarted}
          onToast={showToast}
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
