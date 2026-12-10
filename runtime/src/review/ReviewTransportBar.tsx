import React, { useEffect, useRef, useState } from 'react';
import {
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconMaximize,
  IconPause,
  IconPlay,
  IconPlus,
  IconRepeat,
  IconSkipBack,
  IconSkipForward,
  IconVolume,
  IconVolumeMute,
} from './Icons';
import { SPEED_OPTIONS } from './ReviewControls';
import { formatSingleLocator, formatTimecode, type IndexedClause, type IndexedScene } from './timelineIndex';

interface ReviewTransportBarProps {
  isPlaying: boolean;
  isMuted: boolean;
  playbackRate: number;
  loopMode: 'off' | 'scene' | 'clause';
  globalSec: number;
  totalDurationSec: number;
  fps: number;
  activeScene?: IndexedScene | null;
  activeClause?: IndexedClause | null;
  isCurrentSceneApproved: boolean;
  onJumpAdjacentScene: (delta: -1 | 1) => void;
  onStepPlayhead: (deltaFrames: number) => void;
  onTogglePlay: () => void;
  onSelectRate: (rate: number) => void;
  onToggleMute: () => void;
  onFullscreen: () => void;
  onCycleLoopMode: () => void;
  onToggleSceneApproval: (sceneId: string) => void;
  onCopyToClipboard: (text: string) => void;
  onMarkCurrentClause: () => void;
}

export const ReviewTransportBar: React.FC<ReviewTransportBarProps> = React.memo(({
  isPlaying,
  isMuted,
  playbackRate,
  loopMode,
  globalSec,
  totalDurationSec,
  fps,
  activeScene,
  activeClause,
  isCurrentSceneApproved,
  onJumpAdjacentScene,
  onStepPlayhead,
  onTogglePlay,
  onSelectRate,
  onToggleMute,
  onFullscreen,
  onCycleLoopMode,
  onToggleSceneApproval,
  onCopyToClipboard,
  onMarkCurrentClause,
}) => {
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const speedWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!speedMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (speedWrapRef.current && !speedWrapRef.current.contains(e.target as Node)) {
        setSpeedMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [speedMenuOpen]);

  const speedLabel = `${playbackRate.toFixed(2).replace(/\.?0+$/, '')}x`;

  return (
    <div className="rv-playhead-bar">
      <div className="rv-ph-left">
        <div className="rv-step-group" title="播控与切幕（快捷键 Space/K/J/L · [/]）">
          <button className="rv-step-btn" onClick={() => onJumpAdjacentScene(-1)} title="上一幕 ([)">
            <IconSkipBack size={12} />
          </button>
          <button className="rv-step-btn rv-step-sec" onClick={() => onStepPlayhead(-fps)} title="后退 1 秒">
            -1s
          </button>
          <button
            className="rv-step-btn play-toggle"
            onClick={onTogglePlay}
            title="播放 / 暂停 (Space / K)"
            aria-label={isPlaying ? '暂停' : '播放'}
          >
            {isPlaying ? <IconPause size={12} /> : <IconPlay size={12} />}
          </button>
          <button className="rv-step-btn rv-step-sec" onClick={() => onStepPlayhead(fps)} title="前进 1 秒">
            +1s
          </button>
          <button className="rv-step-btn" onClick={() => onJumpAdjacentScene(1)} title="下一幕 (])">
            <IconSkipForward size={12} />
          </button>
        </div>

        <span className="rv-ph-ts">
          {formatTimecode(globalSec)}
          <span className="rv-ph-ts-total"> / {formatTimecode(totalDurationSec)}</span>
        </span>

        <div className="rv-speed-wrap" ref={speedWrapRef}>
          <button
            className={`rv-speed-trigger ${playbackRate !== 1.0 ? 'active' : ''}`}
            onClick={() => setSpeedMenuOpen((v) => !v)}
            title="播放倍速（快捷键 L 连续提速）"
          >
            {speedLabel}
            <IconChevronDown size={11} />
          </button>
          {speedMenuOpen && (
            <div className="rv-speed-pop" role="menu">
              {SPEED_OPTIONS.map((sp) => (
                <button
                  key={sp}
                  className={`rv-speed-opt ${playbackRate === sp ? 'active' : ''}`}
                  onClick={() => {
                    onSelectRate(sp);
                    setSpeedMenuOpen(false);
                  }}
                >
                  <span>{sp.toFixed(2).replace(/\.?0+$/, '')}x</span>
                  {playbackRate === sp && <IconCheck size={11} />}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          className={`rv-btn ghost icon-only ${isMuted ? 'active' : ''}`}
          onClick={onToggleMute}
          title={isMuted ? '取消静音 (M)' : '静音预览 (M)'}
          aria-label={isMuted ? '取消静音' : '静音'}
        >
          {isMuted ? <IconVolumeMute size={13} /> : <IconVolume size={13} />}
        </button>
        <button
          className="rv-btn ghost icon-only"
          onClick={onFullscreen}
          title="全屏预览画布"
          aria-label="全屏预览"
        >
          <IconMaximize size={12} />
        </button>
      </div>

      <div className="rv-ph-meta">
        <span className="rv-ph-id">{activeScene?.sceneId || '-'}</span>
        {activeClause && (
          <span className="rv-ph-cl">
            句#{activeClause.clauseIdx1}/{activeClause.totalSceneClauses}
          </span>
        )}
        <span className="rv-ph-prim">{activeScene?.primitive || ''}</span>
      </div>

      <div className="rv-ph-actions">
        <button
          className={`rv-btn ${loopMode !== 'off' ? 'loop-active' : 'ghost'}`}
          onClick={onCycleLoopMode}
          title="点击切换：关闭循环 → 单幕循环 → 单句循环"
        >
          <IconRepeat size={12} />
          <span className="rv-ph-loop-lbl">
            {loopMode === 'off' ? '循环' : loopMode === 'scene' ? '循环幕' : '循环句'}
          </span>
        </button>
        <button
          className={`rv-btn ${isCurrentSceneApproved ? 'emerald-solid' : 'emerald'}`}
          onClick={() => activeScene && onToggleSceneApproval(activeScene.sceneId)}
          title="标记当前幕验收通过 (Shift+A)"
        >
          <IconCheck size={12} /> {isCurrentSceneApproved ? '已通过' : '通过'}
        </button>
        <button
          className="rv-btn ghost icon-only"
          onClick={() => {
            if (activeScene) onCopyToClipboard(formatSingleLocator(activeScene, activeClause || undefined));
          }}
          title="复制当前句定位 (Shift+C)"
          aria-label="复制当前句定位"
        >
          <IconCopy size={12} />
        </button>
        <button
          className="rv-btn coral"
          onClick={onMarkCurrentClause}
          title="暂停并在右侧打开当前句修改框 (Shift+M)"
        >
          <IconPlus size={12} /> 改
        </button>
      </div>
    </div>
  );
});
