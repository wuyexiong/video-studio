import React from 'react';
import { IconCheck, IconCopy, IconFilm, IconSliders } from './Icons';
import {
  formatSingleLocator,
  formatTimecode,
  type IndexedChapter,
  type IndexedClause,
  type IndexedScene,
} from './timelineIndex';
import { WaveformScrubBar, type LoopRange } from './WaveformScrubBar';

interface LowerTimelineDeckProps {
  chapters: IndexedChapter[];
  scenes: IndexedScene[];
  totalFrames: number;
  effectiveFullFrame: number;
  playheadPct: number;
  waveformSamples: number[];
  sceneBoundaryFrames: number[];
  effectiveLoopRange: LoopRange | null;
  activeChapterIndex?: number;
  activeScene?: IndexedScene | null;
  activeClause?: IndexedClause | null;
  lowerDeckTab: 'timeline' | 'scene_detail';
  deckScrollRef: React.RefObject<HTMLDivElement>;
  sceneHasNoteMap: Record<string, boolean>;
  approvedScenes: Record<string, boolean>;
  activeRawSceneData: Array<[string, string]>;
  onSelectDeckTab: (tab: 'timeline' | 'scene_detail') => void;
  onSeekFullAndPlay: (frame: number, shouldPlay: boolean, resetLoop?: boolean) => void;
  onToggleSceneApproval: (sceneId: string) => void;
  onCopyToClipboard: (text: string) => void;
}

export const LowerTimelineDeck: React.FC<LowerTimelineDeckProps> = React.memo(({
  chapters,
  scenes,
  totalFrames,
  effectiveFullFrame,
  playheadPct,
  waveformSamples,
  sceneBoundaryFrames,
  effectiveLoopRange,
  activeChapterIndex,
  activeScene,
  activeClause,
  lowerDeckTab,
  deckScrollRef,
  sceneHasNoteMap,
  approvedScenes,
  activeRawSceneData,
  onSelectDeckTab,
  onSeekFullAndPlay,
  onToggleSceneApproval,
  onCopyToClipboard,
}) => {
  return (
    <div className="rv-lower-deck">
      <div className="rv-timeline-rack">
        <div className="rv-ch-track">
          {chapters.map((ch) => {
            const isActCh = activeChapterIndex === ch.chapterIndex;
            return (
              <div
                key={ch.chapterIndex}
                className={`rv-ch-seg ${isActCh ? 'active' : ''}`}
                style={{ flex: Math.max(1, ch.durationFrames) }}
                onClick={() => onSeekFullAndPlay(ch.startFrame, true)}
                title={`Ch${String(ch.chapterIndex).padStart(2, '0')} · ${ch.chapterTitle} (${formatTimecode(ch.startSec)})`}
              >
                <span className="rv-ch-seg-lbl">
                  Ch{String(ch.chapterIndex).padStart(2, '0')} · {ch.chapterTitle}
                </span>
                <span className="rv-ch-seg-ts">{formatTimecode(ch.startSec)}</span>
              </div>
            );
          })}
          <div className="rv-tl-needle" style={{ left: `${playheadPct.toFixed(2)}%` }} />
        </div>

        <WaveformScrubBar
          samples={waveformSamples}
          totalFrames={totalFrames}
          currentFrame={effectiveFullFrame}
          sceneBoundaries={sceneBoundaryFrames}
          loopRange={effectiveLoopRange}
          onSeekFrame={(f) => onSeekFullAndPlay(f, false, false)}
        />
      </div>

      <div className="rv-deck-tabs">
        <div className="rv-deck-tab-group">
          <button
            className={`rv-btn ${lowerDeckTab === 'timeline' ? 'active' : ''}`}
            onClick={() => onSelectDeckTab('timeline')}
          >
            <IconFilm size={12} />
            全部分镜 ({scenes.length} 幕)
          </button>
          <button
            className={`rv-btn ${lowerDeckTab === 'scene_detail' ? 'active' : ''}`}
            onClick={() => onSelectDeckTab('scene_detail')}
          >
            <IconSliders size={12} />
            当前幕参数 ({activeScene?.sceneId || '-'})
          </button>
        </div>
        <span style={{ fontSize: 11, color: '#666666', fontFamily: '"SF Mono", Menlo, monospace' }}>
          点卡片跳播 · 绿边通过 · 红边待改
        </span>
      </div>

      <div className="rv-deck-scroll" ref={deckScrollRef}>
        {lowerDeckTab === 'timeline' ? (
          <div className="rv-scene-grid">
            {scenes.map((sc) => {
              const isAct = activeScene?.key === sc.key;
              const hasAnyNote = Boolean(sceneHasNoteMap[sc.key]);
              const isOk = Boolean(approvedScenes[sc.key]) && !hasAnyNote;
              const scDurF = Math.max(1, sc.globalEndFrame - sc.globalStartFrame);
              const scPct = isAct
                ? Math.min(100, Math.max(0, ((effectiveFullFrame - sc.globalStartFrame) / scDurF) * 100))
                : effectiveFullFrame >= sc.globalEndFrame
                ? 100
                : 0;
              return (
                <div
                  key={sc.key}
                  id={`sg_${sc.key}`}
                  className={`rv-sg-card ${isAct ? 'active' : ''} ${
                    hasAnyNote ? 'has-note' : isOk ? 'approved' : ''
                  }`}
                  onClick={() => onSeekFullAndPlay(sc.globalStartFrame, true)}
                  title={`点击跳播 ${sc.sceneId} (${formatTimecode(sc.globalStartSec)})`}
                >
                  <div className="rv-sg-top">
                    <span className="rv-sg-id">
                      #{String(sc.globalNum).padStart(2, '0')} {sc.sceneId}
                      {isOk && (
                        <span style={{ color: 'var(--emerald-text)', display: 'inline-flex' }}>
                          <IconCheck size={11} />
                        </span>
                      )}
                    </span>
                    <span className="rv-sg-time">
                      {formatTimecode(sc.globalStartSec)} · {sc.durationSec}s
                    </span>
                  </div>
                  <div className="rv-sg-mid">
                    <span className="rv-sg-prim">{sc.primitive}</span>
                    <div style={{ display: 'flex', gap: 3 }}>
                      <button
                        className={`rv-mini ${isOk ? 'ok-solid' : 'ok'}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleSceneApproval(sc.sceneId);
                        }}
                        title="验收打勾"
                      >
                        <IconCheck size={11} />
                      </button>
                      <button
                        className="rv-mini"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCopyToClipboard(formatSingleLocator(sc));
                        }}
                        title="复制本幕定位"
                      >
                        <IconCopy size={11} />
                      </button>
                    </div>
                  </div>
                  <div className="rv-sg-lead">{sc.clauses[0]?.displayText || '(无字幕)'}</div>
                  <div className="rv-sg-prog">
                    <div
                      className="rv-sg-prog-fill"
                      style={{ width: `${scPct.toFixed(1)}%`, opacity: isAct ? 1 : 0.28 }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rv-detail-grid">
            <div className="rv-detail-box">
              <div className="rv-detail-title">
                <span>画面上屏文案与参数（点任意行复制定位）</span>
                <span style={{ color: '#888888', fontFamily: '"SF Mono", Menlo, monospace' }}>{activeScene?.primitive}</span>
              </div>
              {activeRawSceneData.length === 0 ? (
                <div style={{ fontSize: 12, color: '#888888' }}>本幕无额外上屏参数</div>
              ) : (
                activeRawSceneData.map(([k, v]) => (
                  <div
                    key={k}
                    className="rv-kv-row"
                    onClick={() => {
                      if (activeScene) {
                        onCopyToClipboard(`${activeScene.sceneId} 画面字段 ${k}（当前「${v}」）：`);
                      }
                    }}
                    title="点击复制该字段定位以便修改上屏文案"
                  >
                    <span className="rv-kv-k">{k}</span>
                    <span className="rv-kv-v">{v}</span>
                  </div>
                ))
              )}
            </div>
            <div className="rv-detail-box">
              <div className="rv-detail-title">
                <span>当前幕全句时间轴（点击跳帧）</span>
                <span style={{ color: '#888888' }}>{activeScene?.clauses.length || 0} 句</span>
              </div>
              {(activeScene?.clauses || []).map((cl) => (
                <div
                  key={cl.key}
                  className="rv-kv-row"
                  style={{
                    borderLeft: activeClause?.key === cl.key ? '2px solid #FFFFFF' : '2px solid transparent',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                  onClick={() => onSeekFullAndPlay(cl.globalStartFrame, true)}
                >
                  <div style={{ minWidth: 0 }}>
                    <span className="rv-cl-idx" style={{ marginRight: 6 }}>
                      句#{cl.clauseIdx1}
                    </span>
                    <span className="rv-kv-v">{cl.displayText}</span>
                    {cl.reviewText && <div className="rv-cl-zh">中 · {cl.reviewText}</div>}
                    {cl.hasTtsDiff && (
                      <div className="rv-cl-tts" style={{ display: 'block', marginTop: 3 }}>
                        TTS · {cl.ttsText}
                      </div>
                    )}
                  </div>
                  <button
                    className="rv-mini"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (activeScene) onCopyToClipboard(formatSingleLocator(activeScene, cl));
                    }}
                    title="复制该句定位"
                  >
                    <IconCopy size={11} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
