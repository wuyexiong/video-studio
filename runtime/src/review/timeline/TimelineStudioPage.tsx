import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Player, type CallbackListener, type PlayerRef } from '@remotion/player';
import type { ChapterRenderPayload, ReviewSubtitleMode } from '../../core/types';
import { StudioFullVideo, type StudioPreviewProps } from '../../Root';
import type { EditionSummary, ProjectSummary, RawProjectJson } from '../desktopBridge';
import {
  IconArrowLeft,
  IconAvatarBear,
  IconDownload,
  IconLayers,
  IconMaximize,
  IconPause,
  IconPlay,
  IconRepeat,
  IconSidebar,
  IconSkipBack,
  IconSkipForward,
  IconSpinner,
  IconVolume,
  IconVolumeMute,
  IconWaveform,
} from '../Icons';
import { ReviewSubModeToggle, SPEED_OPTIONS } from '../ReviewControls';
import type { ReviewNoteEntry } from '../timelineIndex';
import {
  buildNleTimelineModel,
  computeFitBox16x9,
  computeSafeLoopRange,
  formatSmpteTimecode,
  resolveTimelinePlayerSync,
  type NleMediaAsset,
  type NleSelectionRef,
} from './nleModel';
import { TimelineMediaPool } from './TimelineMediaPool';
import { TimelineClipInspector } from './TimelineClipInspector';
import { TimelineMultiTrack, type NleLoopRange } from './TimelineMultiTrack';

const UPPER_PCT_LS_KEY = 'vstudio_nle_upper_pct';

function loadInitialUpperPct(): number {
  try {
    const raw = Number(localStorage.getItem(UPPER_PCT_LS_KEY));
    if (Number.isFinite(raw) && raw >= 32 && raw <= 62) return raw;
  } catch {
    // ignore
  }
  return 46;
}

export interface TimelineStudioBridge {
  togglePlay: () => void;
  jumpScene: (delta: -1 | 1) => void;
  getCurrentFrame: () => number;
}

interface TimelineStudioPageProps {
  wsMode: boolean;
  projectTitle: string;
  slug: string;
  chapters: ChapterRenderPayload[];
  rawProject: RawProjectJson | null | undefined;
  masterAudioFile?: string;
  playerInputProps: StudioPreviewProps;
  activeProject: ProjectSummary | null;
  activeEdition: EditionSummary | null;
  initialFrame: number;
  previewHud: boolean;
  avatarEnabled?: boolean;
  avatarToggling?: boolean;
  waveformEnabled?: boolean;
  waveformToggling?: boolean;
  effectiveReviewSubMode: ReviewSubtitleMode;
  hasReviewText: boolean;
  exportSubtitlesEnabled: boolean;
  playbackRate: number;
  isMuted: boolean;
  notes: Record<string, ReviewNoteEntry>;
  approvedScenes: Record<string, boolean>;
  saveState?: 'idle' | 'saving' | 'saved';
  isDryPreview?: boolean;
  previewBanner?: React.ReactNode;
  anyModalOpen?: boolean;
  bridgeRef?: React.MutableRefObject<TimelineStudioBridge | null>;
  onOpenShortcuts?: () => void;
  onReturnToReview: (lastFrame: number) => void;
  onSwitchEdition: (editionId: string) => void;
  onToggleHud: () => void;
  onToggleAvatar?: () => void;
  onToggleWaveform?: () => void;
  onSelectSubMode: (mode: ReviewSubtitleMode) => void;
  onSelectRate: (rate: number) => void;
  onToggleMute: () => void;
  onOpenExport: () => void;
  onToggleSceneApproval: (sceneId: string) => void;
  onToggleNoteTag: (key: string, base: Omit<ReviewNoteEntry, 'tags' | 'note'>, tag: string) => void;
  onUpdateNoteText: (key: string, base: Omit<ReviewNoteEntry, 'tags' | 'note'>, text: string) => void;
  onDeleteNote: (key: string) => void;
  onCopyToClipboard: (text: string, toastLabel?: string) => void;
  onToast: (msg: string) => void;
}

export const TimelineStudioPage: React.FC<TimelineStudioPageProps> = ({
  wsMode,
  projectTitle,
  slug,
  chapters,
  rawProject,
  masterAudioFile,
  playerInputProps,
  activeProject,
  activeEdition,
  initialFrame,
  previewHud,
  avatarEnabled = false,
  avatarToggling = false,
  waveformEnabled = true,
  waveformToggling = false,
  effectiveReviewSubMode,
  hasReviewText,
  exportSubtitlesEnabled,
  playbackRate,
  isMuted,
  notes,
  approvedScenes,
  saveState = 'idle',
  isDryPreview = false,
  previewBanner,
  anyModalOpen = false,
  bridgeRef,
  onOpenShortcuts,
  onReturnToReview,
  onSwitchEdition,
  onToggleHud,
  onToggleAvatar,
  onToggleWaveform,
  onSelectSubMode,
  onSelectRate,
  onToggleMute,
  onOpenExport,
  onToggleSceneApproval,
  onToggleNoteTag,
  onUpdateNoteText,
  onDeleteNote,
  onCopyToClipboard,
  onToast,
}) => {
  const model = useMemo(
    () => buildNleTimelineModel(chapters, rawProject, notes, approvedScenes, masterAudioFile || ''),
    [chapters, rawProject, notes, approvedScenes, masterAudioFile]
  );

  const [currentFrame, setCurrentFrame] = useState<number>(() =>
    Math.max(0, Math.min(model.totalFrames - 1, Math.round(initialFrame || 0)))
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [showMediaPool, setShowMediaPool] = useState<boolean>(true);
  const [upperPct, setUpperPct] = useState<number>(loadInitialUpperPct);
  const [isDraggingUpper, setIsDraggingUpper] = useState<boolean>(false);
  const [selection, setSelection] = useState<NleSelectionRef | null>(null);
  const [highlightedAsset, setHighlightedAsset] = useState<NleMediaAsset | null>(null);
  const [loopRange, setLoopRange] = useState<NleLoopRange | null>(null);
  const [noteInputOpen, setNoteInputOpen] = useState<boolean>(false);
  const [monitorBox, setMonitorBox] = useState<{ width: number; height: number } | null>(null);

  const playerRef = useRef<PlayerRef | null>(null);
  const monitorStageRef = useRef<HTMLDivElement | null>(null);
  const monitorFrameRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const loopRangeRef = useRef<NleLoopRange | null>(null);
  const lastFrameCommitRef = useRef<number>(0);
  const currentFrameRef = useRef<number>(currentFrame);
  currentFrameRef.current = currentFrame;
  const initialFrameRef = useRef<number>(initialFrame);
  const prevContextKeyRef = useRef<string | null>(null);
  const zoomApiRef = useRef<{
    zoomIn: () => void;
    zoomOut: () => void;
    fitAll: () => void;
    toggleSnap: () => void;
  } | null>(null);

  const projectContextKey = `${activeProject?.projectDir || ''}::${slug}::${activeEdition?.editionId || ''}::${playerInputProps.mode || ''}`;
  const playerKey = `nle_${projectContextKey}_${model.totalFrames}`;

  useEffect(() => {
    loopRangeRef.current = loopRange;
  }, [loopRange]);

  // Sync mute state whenever mute flag or Player instance changes
  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    try {
      if (isMuted) p.mute();
      else p.unmute();
    } catch {
      // ignore
    }
  }, [isMuted, playerKey]);

  // Synchronize Player frame, playback state, and listeners across initial mount, edition/project switch, and hot-reload
  useEffect(() => {
    const player = playerRef.current;
    const isInitialMount = prevContextKeyRef.current === null;
    const contextChanged = !isInitialMount && prevContextKeyRef.current !== projectContextKey;
    prevContextKeyRef.current = projectContextKey;

    const sync = resolveTimelinePlayerSync({
      isInitialMount,
      contextChanged,
      initialFrame: initialFrameRef.current,
      previousFrame: currentFrameRef.current,
      totalFrames: model.totalFrames,
    });

    if (sync.resetPlaybackState) {
      setIsPlaying(false);
    }
    if (sync.clearTransientUi) {
      setSelection(null);
      setHighlightedAsset(null);
      setLoopRange(null);
      setNoteInputOpen(false);
    } else {
      setLoopRange((lr) => (lr && lr.endFrame < model.totalFrames ? lr : null));
    }

    currentFrameRef.current = sync.targetFrame;
    setCurrentFrame(sync.targetFrame);
    if (!player) return;

    player.seekTo(sync.targetFrame);

    const onFrameUpdate: CallbackListener<'frameupdate'> = (e) => {
      const f = e.detail.frame;
      const playingNow = player.isPlaying();
      const lr = loopRangeRef.current;
      const wrapThreshold =
        lr && lr.endFrame >= model.totalFrames - 1 && lr.endFrame > lr.startFrame + 1
          ? lr.endFrame - 1
          : lr?.endFrame ?? Infinity;
      if (lr && playingNow && f >= wrapThreshold) {
        player.seekTo(lr.startFrame);
        lastFrameCommitRef.current = performance.now();
        setCurrentFrame(lr.startFrame);
        return;
      }
      if (playingNow) {
        const now = performance.now();
        if (now - lastFrameCommitRef.current < 48) return;
        lastFrameCommitRef.current = now;
      }
      setCurrentFrame(f);
    };
    const onPlay: CallbackListener<'play'> = () => setIsPlaying(true);
    const onPause: CallbackListener<'pause'> = () => {
      setIsPlaying(false);
      setCurrentFrame(player.getCurrentFrame());
    };
    const onEnded: CallbackListener<'ended'> = () => {
      const lr = loopRangeRef.current;
      if (lr) {
        player.seekTo(lr.startFrame);
        lastFrameCommitRef.current = performance.now();
        setCurrentFrame(lr.startFrame);
        player.play();
      }
    };

    player.addEventListener('frameupdate', onFrameUpdate);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);
    player.addEventListener('ended', onEnded);
    return () => {
      player.removeEventListener('frameupdate', onFrameUpdate);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
      player.removeEventListener('ended', onEnded);
    };
  }, [playerKey, projectContextKey, model.totalFrames]);

  const seekFrame = useCallback(
    (frame: number, shouldPlay = false, keepLoop = false) => {
      const clamped = Math.max(0, Math.min(model.totalFrames - 1, Math.round(frame)));
      const lr = loopRangeRef.current;
      if (!keepLoop && lr && (clamped < lr.startFrame || clamped > lr.endFrame)) {
        loopRangeRef.current = null;
        setLoopRange(null);
        if (shouldPlay) onToast('已离开循环区间，自动关闭循环');
      }
      const p = playerRef.current;
      if (p) {
        p.seekTo(clamped);
        if (shouldPlay) p.play();
      }
      currentFrameRef.current = clamped;
      setCurrentFrame(clamped);
    },
    [model.totalFrames, onToast]
  );

  const stepPlayhead = useCallback(
    (deltaFrames: number) => {
      const cur = playerRef.current?.getCurrentFrame() ?? currentFrameRef.current;
      seekFrame(cur + deltaFrames, false);
    },
    [seekFrame]
  );

  // Compute mathematically exact 16:9 monitor dimensions inside .nle-monitor-stage on any resize / splitter drag
  useEffect(() => {
    const stage = monitorStageRef.current;
    if (!stage) return;
    const measure = () => {
      const cs = window.getComputedStyle(stage);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      const availW = Math.max(0, stage.clientWidth - padX);
      const availH = Math.max(0, stage.clientHeight - padY);
      if (availW <= 0 || availH <= 0) return;
      const next = computeFitBox16x9(availW, availH);
      setMonitorBox((prev) =>
        prev && prev.width === next.width && prev.height === next.height ? prev : next
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  const activeVideoClip = useMemo(
    () =>
      model.videoClips.find((v) => currentFrame >= v.startFrame && currentFrame < v.endFrame) ||
      model.videoClips[0],
    [currentFrame, model.videoClips]
  );

  const activeVideoClipRef = useRef(activeVideoClip);
  activeVideoClipRef.current = activeVideoClip;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const jumpAdjacentScene = useCallback(
    (delta: -1 | 1) => {
      if (!model.videoClips.length) return;
      const curId = activeVideoClipRef.current?.id;
      const curIdx = model.videoClips.findIndex((v) => v.id === curId);
      const nextIdx = Math.max(0, Math.min(model.videoClips.length - 1, (curIdx < 0 ? 0 : curIdx) + delta));
      const target = model.videoClips[nextIdx];
      if (target) {
        setSelection({ kind: 'video', id: target.id });
        seekFrame(target.startFrame, isPlayingRef.current);
      }
    },
    [model.videoClips, seekFrame]
  );

  const handleSelectPoolClip = useCallback(
    (sel: NleSelectionRef, jumpFrame?: number) => {
      setSelection(sel);
      if (typeof jumpFrame === 'number') seekFrame(jumpFrame, false);
    },
    [seekFrame]
  );

  const handleSeekOnly = useCallback((f: number) => seekFrame(f, false), [seekFrame]);
  const handleCollapseMediaPool = useCallback(() => setShowMediaPool(false), []);
  const handleToggleNoteInput = useCallback(() => setNoteInputOpen((v) => !v), []);
  const handleZoomApiReady = useCallback(
    (api: { zoomIn: () => void; zoomOut: () => void; fitAll: () => void; toggleSnap: () => void }) => {
      zoomApiRef.current = api;
    },
    []
  );

  useEffect(() => {
    if (!bridgeRef) return;
    bridgeRef.current = {
      togglePlay: () => playerRef.current?.toggle(),
      jumpScene: jumpAdjacentScene,
      getCurrentFrame: () => playerRef.current?.getCurrentFrame() ?? currentFrameRef.current,
    };
    return () => {
      bridgeRef.current = null;
    };
  }, [bridgeRef, jumpAdjacentScene]);

  const handleLoopClip = useCallback(
    (startFrame: number, endFrame: number, label: string) => {
      const safeLoop = computeSafeLoopRange(startFrame, endFrame, model.totalFrames, label);
      loopRangeRef.current = safeLoop;
      setLoopRange(safeLoop);
      seekFrame(safeLoop.startFrame, true, true);
      onToast(`已开启片段循环：${label}`);
    },
    [model.totalFrames, onToast, seekFrame]
  );

  const handleToggleLoopButton = useCallback(() => {
    if (loopRange) {
      setLoopRange(null);
      onToast('已关闭区间循环');
      return;
    }
    if (activeVideoClip) {
      handleLoopClip(activeVideoClip.startFrame, activeVideoClip.endFrame, activeVideoClip.sceneId);
    }
  }, [activeVideoClip, handleLoopClip, loopRange, onToast]);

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
      void monitorFrameRef.current?.requestFullscreen?.();
    } catch {
      // ignore
    }
  }, []);

  // Horizontal splitter drag between Upper Stage and Lower Multi-Track
  const handleStartUpperDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDraggingUpper(true);
      let latest = upperPct;
      const onMove = (ev: PointerEvent) => {
        const box = bodyRef.current?.getBoundingClientRect();
        if (!box || box.height <= 0) return;
        const pct = ((ev.clientY - box.top) / box.height) * 100;
        latest = Math.max(32, Math.min(62, Number(pct.toFixed(1))));
        setUpperPct(latest);
      };
      const onUp = () => {
        setIsDraggingUpper(false);
        try {
          localStorage.setItem(UPPER_PCT_LS_KEY, String(latest));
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
    },
    [upperPct]
  );

  const handleResetUpperPct = useCallback(() => {
    setUpperPct(46);
    try {
      localStorage.setItem(UPPER_PCT_LS_KEY, '46');
    } catch {
      // ignore
    }
  }, []);

  // Pro NLE Keyboard Shortcuts scoped to Timeline Studio page (blocked when global modals/drawers are open)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (anyModalOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '?' && onOpenShortcuts) {
        e.preventDefault();
        onOpenShortcuts();
        return;
      }

      const lower = e.key.toLowerCase();
      if (e.key === 'Escape') {
        setSelection(null);
        setHighlightedAsset(null);
        setNoteInputOpen(false);
      } else if (lower === 'b') {
        e.preventDefault();
        setShowMediaPool((v) => !v);
      } else if (lower === 'n') {
        e.preventDefault();
        zoomApiRef.current?.toggleSnap();
      } else if (e.shiftKey && lower === 'z') {
        e.preventDefault();
        zoomApiRef.current?.fitAll();
      } else if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        zoomApiRef.current?.zoomIn();
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        zoomApiRef.current?.zoomOut();
      } else if (e.shiftKey && lower === 'm') {
        e.preventDefault();
        playerRef.current?.pause();
        setNoteInputOpen(true);
        window.setTimeout(() => {
          const el = document.getElementById('nle_note_textarea') as HTMLTextAreaElement | null;
          if (el) el.focus();
        }, 30);
      } else if (!e.shiftKey && lower === 'm') {
        e.preventDefault();
        onToggleMute();
      } else if (!e.shiftKey && e.key === ' ') {
        e.preventDefault();
        const targetEl = e.target as HTMLElement | null;
        if (targetEl?.tagName === 'BUTTON') targetEl.blur();
        playerRef.current?.toggle();
      } else if (!e.shiftKey && lower === 'k') {
        e.preventDefault();
        playerRef.current?.pause();
      } else if (!e.shiftKey && lower === 'l') {
        e.preventDefault();
        const p = playerRef.current;
        if (!p) return;
        if (!p.isPlaying()) {
          p.play();
        } else {
          const curIdx = SPEED_OPTIONS.indexOf(playbackRate);
          const nextRate = SPEED_OPTIONS[Math.min(SPEED_OPTIONS.length - 1, Math.max(1, curIdx + 1))];
          onSelectRate(nextRate);
          onToast(`倍速 ${nextRate.toFixed(2)}x`);
        }
      } else if (!e.shiftKey && lower === 'j') {
        e.preventDefault();
        stepPlayhead(-model.fps * 2);
      } else if (e.key === '[') {
        e.preventDefault();
        jumpAdjacentScene(-1);
      } else if (e.key === ']') {
        e.preventDefault();
        jumpAdjacentScene(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepPlayhead(-(e.shiftKey ? 1 : Math.round(model.fps * 0.5)));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepPlayhead(e.shiftKey ? 1 : Math.round(model.fps * 0.5));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [anyModalOpen, jumpAdjacentScene, model.fps, onOpenShortcuts, onSelectRate, onToast, onToggleMute, playbackRate, stepPlayhead]);

  const highlightedClipIds = useMemo(
    () => new Set<string>(highlightedAsset?.clipIds || []),
    [highlightedAsset]
  );

  // Live 8-bar VU energy meter sampled around current playhead frame (drops to quiet baseline when paused or muted)
  const vuActive = isPlaying && !isMuted && !isDryPreview;
  const vuBars = useMemo(() => {
    const weights = [0.65, 0.88, 1.0, 0.94, 0.82, 0.72, 0.56, 0.42];
    if (!vuActive) return weights.map(() => 0.12);
    const out: number[] = [];
    const baseE = model.frameEnergies[Math.min(model.totalFrames - 1, Math.max(0, currentFrame))] || 0;
    for (let i = 0; i < weights.length; i++) {
      const f = Math.max(0, Math.min(model.totalFrames - 1, currentFrame + (i - 3)));
      const e = (model.frameEnergies[f] || 0) * 0.5 + baseE * 0.5;
      out.push(Math.max(0.12, Math.min(1, e * weights[i] * 1.25)));
    }
    return out;
  }, [currentFrame, model.frameEnergies, model.totalFrames, vuActive]);

  const globalSec = currentFrame / model.fps;

  return (
    <div className="nle-shell">
      {/* Top NLE Header Bar */}
      <header className="nle-topbar">
        <div className="nle-topbar-left">
          <button
            type="button"
            className="rv-mini"
            onClick={() => onReturnToReview(playerRef.current?.getCurrentFrame() ?? currentFrame)}
            title="返回导演审片台并保持当前播放位置"
            style={{ flexShrink: 0 }}
          >
            <IconArrowLeft size={12} />
            返回审片台
          </button>

          <span className="nle-page-badge">
            <IconLayers size={11} />
            多轨时间线
          </span>

          <span className="rv-title-compact" title={projectTitle || slug}>
            {projectTitle || slug}
          </span>

          {wsMode && activeProject && activeProject.editions.length > 1 && (
            <div className="vs-edition-pills" title="快速切换工程双语版本">
              {activeProject.editions.map((ed) => (
                <button
                  key={ed.editionId}
                  type="button"
                  className={`vs-ed-pill ${activeEdition?.editionId === ed.editionId ? 'active' : ''}`}
                  onClick={() => onSwitchEdition(ed.editionId)}
                >
                  {ed.editionId.toUpperCase()}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="nle-topbar-center">
          <div className="nle-tc-readout" title="SMPTE 时间码（时:分:秒:帧）">
            <span className="nle-tc-cur">{formatSmpteTimecode(globalSec, model.fps, true)}</span>
            <span className="nle-tc-sep">/</span>
            <span className="nle-tc-total">{formatSmpteTimecode(model.totalDurationSec, model.fps, true)}</span>
          </div>
          <span className="nle-spec-pill">1920×1080 · {model.fps}fps</span>
        </div>

        <div className="nle-topbar-right">
          <button
            type="button"
            className={`rv-btn ${showMediaPool ? 'active' : 'ghost'}`}
            onClick={() => setShowMediaPool((v) => !v)}
            title="显示 / 收起左侧素材库与大纲 (B)"
          >
            <IconSidebar size={12} />
            <span className="rv-hide-compact">素材库</span>
          </button>
          <button
            type="button"
            className={`rv-btn ${previewHud ? 'active' : 'ghost'}`}
            onClick={onToggleHud}
            title="切换视频画面定位角标"
          >
            HUD:{previewHud ? '开' : '关'}
          </button>
          {onToggleAvatar && (
            <button
              type="button"
              className={`rv-btn ${avatarToggling || avatarEnabled ? 'active' : 'ghost'} ${avatarToggling ? 'is-loading' : ''}`}
              onClick={onToggleAvatar}
              disabled={avatarToggling}
              title="一键显示 / 隐藏画面中的小熊 IP 形象（同步更新工程配置与 V3 轨道）"
            >
              {avatarToggling ? <IconSpinner size={12} /> : <IconAvatarBear size={12} />}
              小熊:{avatarEnabled ? '开' : '关'}
            </button>
          )}
          {onToggleWaveform && (
            <button
              type="button"
              className={`rv-btn ${waveformToggling || waveformEnabled ? 'active' : 'ghost'} ${waveformToggling ? 'is-loading' : ''}`}
              onClick={onToggleWaveform}
              disabled={waveformToggling}
              title="一键显示 / 隐藏画面右下角的声纹波纹（同步更新工程配置与 V3 轨道）"
            >
              {waveformToggling ? <IconSpinner size={12} /> : <IconWaveform size={12} />}
              声纹:{waveformEnabled ? '开' : '关'}
            </button>
          )}
          <ReviewSubModeToggle
            mode={effectiveReviewSubMode}
            hasReviewText={hasReviewText}
            exportSubtitlesEnabled={exportSubtitlesEnabled}
            onSelect={onSelectSubMode}
          />
          {wsMode && (
            <button
              type="button"
              className="rv-btn amber"
              onClick={onOpenExport}
              title="导出成片 MP4 / SRT (⌘E)"
            >
              <IconDownload size={13} />
              导出
            </button>
          )}
        </div>
      </header>

      {/* Main Split Body */}
      <div className="nle-body" ref={bodyRef}>
        {/* Upper 3-Pane NLE Stage: Media Pool | Program Monitor | Clip Inspector */}
        <div className="nle-upper" style={{ height: `${upperPct}%` }}>
          {showMediaPool && (
            <TimelineMediaPool
              model={model}
              highlightedAssetKey={highlightedAsset?.key || null}
              activeSceneId={activeVideoClip?.sceneId}
              onHighlightAsset={setHighlightedAsset}
              onSelectClip={handleSelectPoolClip}
              onSeekFrame={handleSeekOnly}
              onCollapse={handleCollapseMediaPool}
            />
          )}

          {/* Center Program Monitor */}
          <section className="nle-monitor-pane" aria-label="实时监看窗口">
            {previewBanner}
            <div className="nle-monitor-stage" ref={monitorStageRef}>
              <div
                className="nle-monitor-frame"
                ref={monitorFrameRef}
                style={monitorBox ? { width: monitorBox.width, height: monitorBox.height } : undefined}
              >
                <Player
                  key={playerKey}
                  ref={playerRef}
                  component={StudioFullVideo}
                  inputProps={playerInputProps}
                  durationInFrames={model.totalFrames}
                  fps={model.fps}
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

            {/* Compact NLE Transport Bar */}
            <div className="nle-transport">
              <div className="nle-transport-group">
                <div className="rv-step-group" title="剪辑走带控制（Space/K 播停 · Shift+←/→ 逐帧 · [/] 切幕）">
                  <button
                    type="button"
                    className="rv-step-btn"
                    onClick={() => jumpAdjacentScene(-1)}
                    title="上一幕 ([)"
                  >
                    <IconSkipBack size={12} />
                  </button>
                  <button
                    type="button"
                    className="rv-step-btn rv-step-sec"
                    onClick={() => stepPlayhead(-1)}
                    title="后退 1 帧 (Shift+←)"
                  >
                    -1f
                  </button>
                  <button
                    type="button"
                    className="rv-step-btn play-toggle"
                    onClick={() => playerRef.current?.toggle()}
                    title="播放 / 暂停 (Space / K)"
                    aria-label={isPlaying ? '暂停' : '播放'}
                  >
                    {isPlaying ? <IconPause size={12} /> : <IconPlay size={12} />}
                  </button>
                  <button
                    type="button"
                    className="rv-step-btn rv-step-sec"
                    onClick={() => stepPlayhead(1)}
                    title="前进 1 帧 (Shift+→)"
                  >
                    +1f
                  </button>
                  <button
                    type="button"
                    className="rv-step-btn"
                    onClick={() => jumpAdjacentScene(1)}
                    title="下一幕 (])"
                  >
                    <IconSkipForward size={12} />
                  </button>
                </div>

                <div
                  className={`nle-vu-wrap ${!vuActive ? 'idle' : ''}`}
                  title={isMuted ? '已静音' : isDryPreview ? '无声排版预览' : isPlaying ? '实时人声音量电平表' : '暂停中（播放时显示实时音量电平）'}
                >
                  <span className="nle-vu-label">VU</span>
                  <div className="nle-vu-bars">
                    {vuBars.map((lvl, idx) => (
                      <span
                        key={idx}
                        className={`nle-vu-bar ${lvl > 0.88 ? 'peak' : lvl > 0.72 ? 'hot' : ''}`}
                        style={{ height: `${Math.round(lvl * 100)}%` }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="nle-transport-group">
                <div className="rv-speed-group" role="group" aria-label="播放倍速">
                  {SPEED_OPTIONS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      className={`rv-speed-pill ${playbackRate === sp ? 'active' : ''}`}
                      onClick={() => onSelectRate(sp)}
                    >
                      {sp.toFixed(2)}x
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className={`rv-btn ${loopRange ? 'loop-active' : 'ghost'}`}
                  onClick={handleToggleLoopButton}
                  title={loopRange ? `正在循环：${loopRange.label}（点击关闭）` : '开启当前幕循环'}
                >
                  <IconRepeat size={11} />
                  <span className="nle-loop-lbl">{loopRange ? '循环中' : '循环'}</span>
                </button>

                <button
                  type="button"
                  className={`rv-btn ghost icon-only ${isMuted ? 'active' : ''}`}
                  onClick={onToggleMute}
                  title={isMuted ? '取消静音 (M)' : '静音预览 (M)'}
                >
                  {isMuted ? <IconVolumeMute size={13} /> : <IconVolume size={13} />}
                </button>

                <button
                  type="button"
                  className="rv-btn ghost icon-only"
                  onClick={handleFullscreen}
                  title="全屏预览画布"
                >
                  <IconMaximize size={12} />
                </button>
              </div>
            </div>
          </section>

          {/* Right Pane: Clip & Track Inspector */}
          <TimelineClipInspector
            model={model}
            selection={selection}
            currentFrame={currentFrame}
            notes={notes}
            approvedScenes={approvedScenes}
            saveState={saveState}
            isDryPreview={isDryPreview}
            noteInputOpen={noteInputOpen}
            onToggleNoteInput={handleToggleNoteInput}
            onSeekFrame={seekFrame}
            onLoopClip={handleLoopClip}
            onToggleSceneApproval={onToggleSceneApproval}
            onToggleNoteTag={onToggleNoteTag}
            onUpdateNoteText={onUpdateNoteText}
            onDeleteNote={onDeleteNote}
            onCopyToClipboard={onCopyToClipboard}
            onSelectClip={setSelection}
          />
        </div>

        {/* Draggable Horizontal Splitter */}
        <div
          className={`nle-h-splitter ${isDraggingUpper ? 'dragging' : ''}`}
          onPointerDown={handleStartUpperDrag}
          onDoubleClick={handleResetUpperPct}
          title="拖拽调整监看区与多轨时间线高度比例（双击恢复默认）"
          role="separator"
          aria-orientation="horizontal"
        />

        {/* Lower Full-Width Multi-Track Timeline */}
        <TimelineMultiTrack
          model={model}
          resetKey={projectContextKey}
          currentFrame={currentFrame}
          isPlaying={isPlaying}
          selection={selection}
          highlightedClipIds={highlightedClipIds}
          loopRange={loopRange}
          onSelectClip={setSelection}
          onSeekFrame={seekFrame}
          onZoomApiReady={handleZoomApiReady}
        />
      </div>
    </div>
  );
};
