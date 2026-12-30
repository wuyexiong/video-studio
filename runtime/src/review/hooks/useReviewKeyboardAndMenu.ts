import React, { useEffect } from 'react';
import type { PlayerRef } from '@remotion/player';
import { SPEED_OPTIONS } from '../ReviewControls';
import { formatSingleLocator, type ActivePlayheadLocation } from '../timelineIndex';
import type { TimelineStudioBridge } from '../timeline/TimelineStudioPage';
import type { ViewMode } from './useReviewPlaybackAndLoop';

export function useReviewKeyboardAndMenu(params: {
  wsMode: boolean;
  showHub: boolean;
  showTimelineStudio: boolean;
  setShowTimelineStudio: React.Dispatch<React.SetStateAction<boolean>>;
  exitTimelineWithSync: (nextView?: ViewMode) => void;
  showExportModal: boolean;
  showClearNotesModal: boolean;
  anyModalOpen: boolean;
  setShowShortcutsModal: React.Dispatch<React.SetStateAction<boolean>>;
  activeLocation: ActivePlayheadLocation;
  copyToClipboard: (text: string, toastLabel?: string) => void;
  markCurrentPlayheadClause: () => void;
  toggleSceneApproval: (sceneId: string) => void;
  cycleReviewSubMode: () => void;
  viewMode: ViewMode;
  handleSelectViewMode: (mode: ViewMode) => void;
  playbackRate: number;
  setPlaybackRate: React.Dispatch<React.SetStateAction<number>>;
  setIsMuted: React.Dispatch<React.SetStateAction<boolean>>;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  stepPlayhead: (deltaFrames: number) => void;
  fps: number;
  jumpAdjacentScene: (delta: -1 | 1) => void;
  showToast: (msg: string) => void;
  playerRef: React.MutableRefObject<PlayerRef | null>;
  timelineBridgeRef: React.MutableRefObject<TimelineStudioBridge | null>;
  menuNavRef: React.MutableRefObject<(action: string) => void>;
}) {
  const {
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
    fps,
    jumpAdjacentScene,
    showToast,
    playerRef,
    timelineBridgeRef,
    menuNavRef,
  } = params;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) return;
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
      } else if (!e.shiftKey && e.key === ' ' && viewMode !== 'storyboard') {
        e.preventDefault();
        if (tag === 'BUTTON') targetEl?.blur();
        playerRef.current?.toggle();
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
        stepPlayhead(-fps * 2);
      } else if (e.key === '[' && viewMode !== 'storyboard') {
        e.preventDefault();
        jumpAdjacentScene(-1);
      } else if (e.key === ']' && viewMode !== 'storyboard') {
        e.preventDefault();
        jumpAdjacentScene(1);
      } else if (e.key === 'ArrowLeft' && viewMode !== 'storyboard') {
        e.preventDefault();
        stepPlayhead(-(e.shiftKey ? 1 : Math.round(fps * 0.5)));
      } else if (e.key === 'ArrowRight' && viewMode !== 'storyboard') {
        e.preventDefault();
        stepPlayhead(e.shiftKey ? 1 : Math.round(fps * 0.5));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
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
    playbackRate,
    setPlaybackRate,
    setIsMuted,
    setIsPlaying,
    stepPlayhead,
    fps,
    jumpAdjacentScene,
    showToast,
    playerRef,
  ]);

  menuNavRef.current = (action: string) => {
    if (action === 'view-full') {
      if (showTimelineStudio) exitTimelineWithSync('full');
      else handleSelectViewMode('full');
    } else if (action === 'view-diff') {
      if (showTimelineStudio) exitTimelineWithSync('diff');
      else handleSelectViewMode('diff');
    } else if (action === 'view-storyboard') {
      if (showTimelineStudio) exitTimelineWithSync('storyboard');
      else handleSelectViewMode('storyboard');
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
}
