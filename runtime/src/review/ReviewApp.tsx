import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Player } from '@remotion/player';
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
} from './timelineIndex';
import { APP_STYLES } from './reviewStyles';
import {
  SUB_MODE_LS_KEY,
  SUB_MODE_OPTIONS,
  StoryboardContactView,
  loadInitialSubMode,
} from './ReviewControls';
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
import { useCanvasOverlayToggles } from './useCanvasOverlayToggles';
import { IconArrowLeft, IconBrandMark, IconSliders } from './Icons';
import { TimelineStudioPage, type TimelineStudioBridge } from './timeline/TimelineStudioPage';
import { TIMELINE_STUDIO_STYLES } from './timeline/timelineStudioStyles';
import { useToastAndSplit } from './hooks/useToastAndSplit';
import { useReviewPlaybackAndLoop } from './hooks/useReviewPlaybackAndLoop';
import { useReviewFiltersAndScroll } from './hooks/useReviewFiltersAndScroll';
import { useReviewNotesController } from './hooks/useReviewNotesController';
import { useReviewKeyboardAndMenu } from './hooks/useReviewKeyboardAndMenu';

const COMBINED_STYLES = `${APP_STYLES}\n${DESKTOP_EXTRA_STYLES}\n${TIMELINE_STUDIO_STYLES}`;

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
  const [lowerDeckTab, setLowerDeckTab] = useState<LowerDeckTab>('rhythm');
  const [previewHud, setPreviewHud] = useState<boolean>(true);
  const [reviewSubMode, setReviewSubMode] = useState<ReviewSubtitleMode>(loadInitialSubMode);

  const [showTimelineStudio, setShowTimelineStudio] = useState<boolean>(false);
  const [showBgmPanel, setShowBgmPanel] = useState<boolean>(false);
  const [bgmEnabledHint, setBgmEnabledHint] = useState<boolean | null>(null);
  const [bgmRemixing, setBgmRemixing] = useState<boolean>(false);
  const [showClearNotesModal, setShowClearNotesModal] = useState<boolean>(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [sbCacheBust, setSbCacheBust] = useState<number>(() => Date.now());

  const {
    toastMsg,
    showToast,
    copyToClipboard,
    splitLeftPct,
    isDraggingSplit,
    mainWorkspaceRef,
    handleStartSplitDrag,
    handleResetSplit,
  } = useToastAndSplit();

  const bundleVersionRef = useRef<string>('');
  const bundleFetchSeqRef = useRef<number>(0);
  const modalOrBusyRef = useRef<boolean>(false);
  const menuNavRef = useRef<(action: string) => void>(() => {});
  const timelineBridgeRef = useRef<TimelineStudioBridge | null>(null);
  const flushNotesRef = useRef<() => Promise<void>>(async () => {});
  const resetNotesUiRef = useRef<() => void>(() => {});
  const resetPlaybackUiRef = useRef<() => void>(() => {});
  const resetOverlayOverridesRef = useRef<() => void>(() => {});
  const resetFiltersForJumpRef = useRef<{ resetAll: () => void; clearSecondary: () => void }>({
    resetAll: () => {},
    clearSecondary: () => {},
  });

  const fetchBundle = useCallback(
    async (isReload = false, silentToast = false) => {
      const seq = ++bundleFetchSeqRef.current;
      try {
        const res = await fetch('/api/bundle', { cache: 'no-store' });
        if (seq !== bundleFetchSeqRef.current) return;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as BundleApiResponse;
        if (seq !== bundleFetchSeqRef.current) return;
        if (data.noActiveProject) {
          setBundle(null);
          return;
        }
        setBundle(data);
        resetOverlayOverridesRef.current();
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
        if (seq === bundleFetchSeqRef.current) {
          setLoadErr(String(err));
        }
      }
    },
    [showToast]
  );

  const resetEditionUi = useCallback(() => {
    resetNotesUiRef.current();
    resetPlaybackUiRef.current();
    setBgmEnabledHint(null);
    setShowBgmPanel(false);
    resetOverlayOverridesRef.current();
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
    modalOrBusyRef,
    onFetchBundle: fetchBundle,
    onBeforeContextSwitch: () => flushNotesRef.current(),
    onResetEditionUi: resetEditionUi,
    onSetLoadErr: setLoadErr,
    onToast: showToast,
    onMenuNavigate: (action) => menuNavRef.current(action),
  });

  useEffect(() => {
    const checkVersion = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (wsMode && (showHub || !activeProject)) return;
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (!res.ok) return;
        const info = await res.json();
        const ver = String(info?.bundleVersion || '');
        if (ver && ver !== bundleVersionRef.current) fetchBundle(true);
        if (wsMode) {
          const sh = String(info?.sourceHash || '');
          if (sh && sourceHashRef.current && sh !== sourceHashRef.current) fetchEditorSource();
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

  const chapters = useMemo(() => (Array.isArray(bundle?.chapters) ? bundle!.chapters : []), [bundle]);
  const fullIndex = useMemo(() => buildFullTimelineIndex(chapters), [chapters]);
  const waveformSamples = useMemo(() => buildWaveformTimelineSamples(chapters, 420), [chapters]);
  const sceneBoundaryFrames = useMemo(() => fullIndex.scenes.map((s) => s.globalStartFrame), [fullIndex.scenes]);
  const diffWindows = useMemo(
    () => (Array.isArray(bundle?.diffWindows) && bundle!.diffWindows.length > 0 ? bundle!.diffWindows : deriveDiffWindowsFromChapters(chapters)),
    [bundle, chapters]
  );
  const diffIndex = useMemo(() => buildDiffTimelineIndex(fullIndex, diffWindows), [fullIndex, diffWindows]);

  const isWorkbenchMounted = !(wsMode && (!wsReady || showHub || !activeProject || !activeEdition)) && !loadErr && Boolean(bundle);
  const playerInstanceKey = `${bundle?.slug || ''}_${bundle?.mode || 'none'}_${bundle?.editionId || ''}_${bundle?.bundleVersion || ''}`;

  const {
    viewMode,
    loopMode,
    playbackRate,
    setPlaybackRate,
    isMuted,
    setIsMuted,
    currentFrame,
    isPlaying,
    setIsPlaying,
    playerRef,
    playerFrameRef,
    effectiveFullFrame,
    activeLocation,
    activeScene,
    activeClause,
    effectiveLoopRange,
    playheadPct,
    resetPlaybackUi,
    seekFullAndPlay,
    cycleLoopMode,
    jumpAdjacentScene,
    stepPlayhead,
    exitTimelineWithSync,
    handleReturnFromTimeline,
    handleSelectViewMode,
    handleFullscreen,
  } = useReviewPlaybackAndLoop({
    fullIndex,
    diffIndex,
    bundleVersion: bundle?.bundleVersion,
    playerMounted: isWorkbenchMounted && !showTimelineStudio,
    playerInstanceKey,
    showTimelineStudio,
    setShowTimelineStudio,
    timelineBridgeRef,
    showToast,
  });
  resetPlaybackUiRef.current = resetPlaybackUi;

  const {
    notes,
    approvedScenes,
    openBoxes,
    saveState,
    notesMarkdown,
    flushDirtyNotes,
    resetNotesUi,
    toggleSceneApproval,
    toggleTagOnItem,
    updateNoteText,
    deleteSingleNote,
    markCurrentPlayheadClause,
    saveNotesToWorkspace,
    clearNotes,
    handleJumpToNote,
    handleCopyForAgent,
    handleCopyMarkdown,
    handleToggleOpenBox,
    handleDismissEmptyBox,
  } = useReviewNotesController({
    slug: bundle?.slug,
    projectTitle: bundle?.projectTitle,
    projectDir: activeProject?.projectDir,
    editionId: bundle?.editionId || activeEdition?.editionId,
    bundleVersion: bundle?.bundleVersion,
    reviewNotesPath: bundle?.reviewNotesPath,
    activeEdition,
    fullIndex,
    activeLocation,
    playerRef,
    setInspectorTab,
    resetFiltersForJumpRef,
    seekFullAndPlay,
    showToast,
    copyToClipboard,
  });
  flushNotesRef.current = flushDirtyNotes;
  resetNotesUiRef.current = resetNotesUi;

  const {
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
  } = useReviewFiltersAndScroll({
    chapters,
    fullIndex,
    activeLocation,
    activeScene,
    viewMode,
    notes,
    approvedScenes,
  });
  resetFiltersForJumpRef.current = { resetAll: resetAllFilters, clearSecondary: clearSecondaryFilters };

  const hasReviewText = useMemo(() => fullIndex.clauses.some((c) => c.hasReviewText), [fullIndex.clauses]);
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
    const order: ReviewSubtitleMode[] = hasReviewText ? ['off', 'orig', 'bilingual', 'zh'] : ['off', 'orig'];
    const cur = hasReviewText ? reviewSubMode : reviewSubMode === 'off' ? 'off' : 'orig';
    selectReviewSubMode(order[(order.indexOf(cur) + 1) % order.length], true);
  }, [hasReviewText, reviewSubMode, selectReviewSubMode]);

  const anyModalOpen = showExportModal || showBgmPanel || showClearNotesModal || showShortcutsModal || showJobsDrawer;
  modalOrBusyRef.current = anyModalOpen || bgmRemixing;

  useReviewKeyboardAndMenu({
    wsMode,
    showHub,
    showTimelineStudio,
    setShowTimelineStudio,
    exitTimelineWithSync,
    showExportModal,
    showClearNotesModal,
    anyModalOpen,
    setShowShortcutsModal,
    activeLocation,
    copyToClipboard,
    markCurrentPlayheadClause,
    toggleSceneApproval,
    cycleReviewSubMode,
    viewMode,
    handleSelectViewMode,
    playbackRate,
    setPlaybackRate,
    setIsMuted,
    setIsPlaying,
    stepPlayhead,
    fps: fullIndex.fps,
    jumpAdjacentScene,
    showToast,
    playerRef,
    timelineBridgeRef,
    menuNavRef,
  });

  const derivedBgmEnabled = useMemo(() => {
    if (bgmEnabledHint !== null) return bgmEnabledHint;
    const raw = editorState?.source?.bgm;
    if (typeof raw === 'string') return Boolean(raw.trim() && !['none', 'off', 'false'].includes(raw.trim().toLowerCase()));
    if (raw && typeof raw === 'object') {
      const rec = raw as Record<string, unknown>;
      const hasSeg =
        Array.isArray(rec.segments) &&
        rec.segments.some((s) => (typeof s === 'string' ? Boolean(s.trim()) : Boolean(s && typeof s === 'object' && String((s as Record<string, unknown>).file || '').trim())));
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

  const handleBgmSaved = useCallback(
    async (res: SaveProjectBgmResponse) => {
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
    },
    [currentFrame, fetchBundle, fetchEditorSource, playerRef, showToast, wsMode]
  );

  const {
    avatarEnabled,
    avatarToggling,
    waveformEnabled,
    waveformToggling,
    effectiveChapters,
    resetOverlayOverrides,
    handleToggleAvatar,
    handleToggleWaveform,
  } = useCanvasOverlayToggles({
    chapters,
    wsMode,
    fetchBundle,
    fetchEditorSource,
    showToast,
  });
  resetOverlayOverridesRef.current = resetOverlayOverrides;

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

  const handleOpenHub = useCallback(() => {
    setShowTimelineStudio(false);
    setShowBgmPanel(false);
    setShowExportModal(false);
    setShowHub(true);
  }, [setShowExportModal, setShowHub]);
  const handleToggleBgmPanel = useCallback(() => setShowBgmPanel((v) => !v), []);
  const handleActiveProjectCacheCleaned = useCallback(
    async (projectDir: string, closedActive: boolean) => {
      if (!activeProject || activeProject.projectDir !== projectDir) return;
      if (closedActive) {
        setBundle(null);
        bundleVersionRef.current = '';
      } else {
        await Promise.all([fetchBundle(true, true), fetchEditorSource()]);
      }
    },
    [activeProject, fetchBundle, fetchEditorSource]
  );
  const handleOpenTimelineStudio = useCallback(() => {
    playerRef.current?.pause();
    setIsPlaying(false);
    setShowTimelineStudio(true);
  }, [playerRef, setIsPlaying]);
  const handleToggleHud = useCallback(() => setPreviewHud((v) => !v), []);
  const handleSelectSubMode = useCallback((mode: ReviewSubtitleMode) => selectReviewSubMode(mode, true), [selectReviewSubMode]);
  const handleToggleJobs = useCallback(() => setShowJobsDrawer((v) => !v), [setShowJobsDrawer]);
  const handleOpenShortcuts = useCallback(() => setShowShortcutsModal(true), []);
  const handleOpenExport = useCallback(() => setShowExportModal(true), [setShowExportModal]);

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
            onActiveProjectCacheCleaned={handleActiveProjectCacheCleaned}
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
          waveformEnabled={waveformEnabled} waveformToggling={waveformToggling} onToggleWaveform={handleToggleWaveform}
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
            waveformEnabled={waveformEnabled} waveformToggling={waveformToggling}
            bgmEnabled={derivedBgmEnabled} bgmPanelOpen={showBgmPanel} bgmRemixing={bgmRemixing}
            effectiveReviewSubMode={effectiveReviewSubMode} hasReviewText={hasReviewText}
            exportSubtitlesEnabled={exportSubtitlesEnabled} approvedCount={approvedCount}
            totalScenes={fullIndex.scenes.length} flaggedSceneCount={flaggedSceneCount}
            runningJobsCount={runningJobsCount} onOpenHub={handleOpenHub}
            onOpenTimelineStudio={handleOpenTimelineStudio} onSwitchEdition={handleSwitchEdition}
            onSelectViewMode={handleSelectViewMode} onToggleHud={handleToggleHud} onToggleAvatar={handleToggleAvatar}
            onToggleWaveform={handleToggleWaveform}
            onToggleBgmPanel={handleToggleBgmPanel} onSelectSubMode={handleSelectSubMode}
            onOpenProjectDir={handleOpenProjectDir} onOpenPublishGuide={handleOpenPublishGuide}
            onToggleJobs={handleToggleJobs} onOpenShortcuts={handleOpenShortcuts} onOpenExport={handleOpenExport}
          />

          <div
            className="rv-main"
            ref={mainWorkspaceRef}
            style={{ ['--split-left' as string]: `${splitLeftPct}%` }}
          >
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
                        spaceKeyToPlayOrPause={false}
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

            <div
              className={`rv-splitter ${isDraggingSplit ? 'dragging' : ''}`}
              onPointerDown={handleStartSplitDrag}
              onDoubleClick={handleResetSplit}
              title="拖拽调整左右比例（双击恢复 55 / 45）"
              role="separator"
              aria-orientation="vertical"
            />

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
        isOpen={showBgmPanel}
        projectContextKey={`${activeProject?.projectDir || ''}::${activeEdition?.editionId || ''}::${bundle.slug || ''}`}
        isDryPreview={bundle.mode === 'dry-preview'} mainPlayerIsPlaying={isPlaying}
        onClose={() => setShowBgmPanel(false)} onPauseMainPlayer={() => playerRef.current?.pause()}
        onBgmSaved={handleBgmSaved} onBgmStatusChange={setBgmEnabledHint}
        onRemixingChange={setBgmRemixing} onToast={showToast}
      />

      {wsMode && showExportModal && activeEdition && (
        <ExportModal
          edition={activeEdition}
          waveformEnabled={waveformEnabled}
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
