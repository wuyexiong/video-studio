import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CallbackListener, PlayerRef } from '@remotion/player';
import {
  getAdjacentScene,
  mapDiffFrameToFullFrame,
  resolveActivePlayhead,
  type DiffTimelineIndex,
  type FullTimelineIndex,
} from '../timelineIndex';
import type { LoopRange } from '../WaveformScrubBar';
import type { TimelineStudioBridge } from '../timeline/TimelineStudioPage';

export type ViewMode = 'full' | 'diff' | 'storyboard';
export type LoopMode = 'off' | 'scene' | 'clause';

export function useReviewPlaybackAndLoop(params: {
  fullIndex: FullTimelineIndex;
  diffIndex: DiffTimelineIndex;
  bundleVersion?: string;
  showTimelineStudio: boolean;
  setShowTimelineStudio: React.Dispatch<React.SetStateAction<boolean>>;
  timelineBridgeRef: React.MutableRefObject<TimelineStudioBridge | null>;
  showToast: (msg: string) => void;
}) {
  const {
    fullIndex,
    diffIndex,
    bundleVersion,
    showTimelineStudio,
    setShowTimelineStudio,
    timelineBridgeRef,
    showToast,
  } = params;

  const [viewMode, setViewMode] = useState<ViewMode>('full');
  const [loopMode, setLoopMode] = useState<LoopMode>('off');
  const [loopTarget, setLoopTarget] = useState<LoopRange | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [currentFrame, setCurrentFrame] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const playerRef = useRef<PlayerRef | null>(null);
  const playerFrameRef = useRef<HTMLDivElement | null>(null);
  const pendingSeekRef = useRef<{ frame: number; play: boolean } | null>(null);
  const loopRangeRef = useRef<LoopRange | null>(null);
  const loopModeRef = useRef<LoopMode>('off');
  const lastFrameCommitRef = useRef<number>(0);

  const resetPlaybackUi = useCallback(() => {
    setCurrentFrame(0);
    setViewMode('full');
    setLoopMode('off');
    setLoopTarget(null);
  }, []);

  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    try {
      if (isMuted) p.mute();
      else p.unmute();
    } catch {
      // ignore
    }
  }, [isMuted, viewMode, bundleVersion]);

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
  }, [viewMode, bundleVersion, showTimelineStudio]);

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
      if (nextSc) seekFullAndPlay(nextSc.globalStartFrame, isPlaying, true);
    },
    [fullIndex, activeScene?.key, seekFullAndPlay, isPlaying]
  );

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
    [fullIndex.totalFrames, setShowTimelineStudio, timelineBridgeRef]
  );

  const handleReturnFromTimeline = useCallback(
    (lastFrame: number) => {
      const clamped = Math.max(0, Math.min(fullIndex.totalFrames - 1, Math.round(lastFrame || 0)));
      pendingSeekRef.current = { frame: clamped, play: false };
      setIsPlaying(false);
      setCurrentFrame(clamped);
      setViewMode('full');
      setShowTimelineStudio(false);
    },
    [fullIndex.totalFrames, setShowTimelineStudio]
  );

  const handleSelectViewMode = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    if (mode === 'diff') setCurrentFrame(0);
  }, []);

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

  const playheadPct = useMemo(() => {
    const denom = Math.max(1, fullIndex.totalFrames - 1);
    return Math.min(100, Math.max(0, (effectiveFullFrame / denom) * 100));
  }, [effectiveFullFrame, fullIndex.totalFrames]);

  return {
    viewMode,
    setViewMode,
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
  };
}
