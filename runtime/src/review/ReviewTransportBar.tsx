import React from 'react';
import {
  IconCheck,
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
  return (
    <div className="rv-playhead-bar">
      <div className="rv-ph-row rv-ph-transport-row">
        <div className="rv-ph-left">
          <div className="rv-step-group" title="播控与切幕（快捷键 Space/K/J/L · [/]）">
            <button type="button" className="rv-step-btn" onClick={() => onJumpAdjacentScene(-1)} title="上一幕 ([)">
              <IconSkipBack size={12} />
            </button>
            <button type="button" className="rv-step-btn rv-step-sec" onClick={() => onStepPlayhead(-fps)} title="后退 1 秒">
              -1s
            </button>
            <button
              type="button"
              className="rv-step-btn play-toggle"
              onClick={onTogglePlay}
              title="播放 / 暂停 (Space / K)"
              aria-label={isPlaying ? '暂停' : '播放'}
            >
              {isPlaying ? <IconPause size={12} /> : <IconPlay size={12} />}
            </button>
            <button type="button" className="rv-step-btn rv-step-sec" onClick={() => onStepPlayhead(fps)} title="前进 1 秒">
              +1s
            </button>
            <button type="button" className="rv-step-btn" onClick={() => onJumpAdjacentScene(1)} title="下一幕 (])">
              <IconSkipForward size={12} />
            </button>
          </div>

          <span className="rv-ph-ts">
            {formatTimecode(globalSec)}
            <span className="rv-ph-ts-total"> / {formatTimecode(totalDurationSec)}</span>
          </span>
        </div>

        <div className="rv-ph-right">
          <div className="rv-speed-group" role="group" aria-label="播放倍速" title="播放倍速（快捷键 L 连续提速）">
            {SPEED_OPTIONS.map((sp) => {
              const label = `${sp.toFixed(2)}x`;
              const isActive = playbackRate === sp;
              return (
                <button
                  key={sp}
                  type="button"
                  className={`rv-speed-pill ${isActive ? 'active' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => onSelectRate(sp)}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className={`rv-btn ghost icon-only ${isMuted ? 'active' : ''}`}
            onClick={onToggleMute}
            title={isMuted ? '取消静音 (M)' : '静音预览 (M)'}
            aria-label={isMuted ? '取消静音' : '静音'}
          >
            {isMuted ? <IconVolumeMute size={13} /> : <IconVolume size={13} />}
          </button>
          <button
            type="button"
            className="rv-btn ghost icon-only"
            onClick={onFullscreen}
            title="全屏预览画布"
            aria-label="全屏预览"
          >
            <IconMaximize size={12} />
          </button>
        </div>
      </div>

      <div className="rv-ph-row rv-ph-review-row">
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
            type="button"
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
            type="button"
            className={`rv-btn ${isCurrentSceneApproved ? 'emerald-solid' : 'emerald'}`}
            onClick={() => activeScene && onToggleSceneApproval(activeScene.sceneId)}
            title="标记当前幕验收通过 (Shift+A)"
          >
            <IconCheck size={12} /> {isCurrentSceneApproved ? '已通过' : '通过'}
          </button>
          <button
            type="button"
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
            type="button"
            className="rv-btn coral"
            onClick={onMarkCurrentClause}
            title="暂停并在右侧打开当前句修改框 (Shift+M)"
          >
            <IconPlus size={12} /> 改
          </button>
        </div>
      </div>
    </div>
  );
});
