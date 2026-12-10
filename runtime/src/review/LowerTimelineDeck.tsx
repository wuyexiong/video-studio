import React, { useMemo } from 'react';
import { IconCheck, IconCopy, IconFilm, IconSliders, IconTimeline } from './Icons';
import {
  formatSingleLocator,
  formatTimecode,
  type IndexedChapter,
  type IndexedScene,
  type ReviewNoteEntry,
} from './timelineIndex';
import {
  WaveformScrubBar,
  type LoopRange,
  type WaveformHoverInfo,
  type WaveformNoteMarker,
  type WaveformSceneBand,
} from './WaveformScrubBar';

export type LowerDeckTab = 'rhythm' | 'grid' | 'scene_detail';

interface LowerTimelineDeckProps {
  chapters: IndexedChapter[];
  scenes: IndexedScene[];
  totalFrames: number;
  effectiveFullFrame: number;
  playheadPct: number;
  waveformSamples: number[];
  sceneBoundaryFrames: number[];
  sceneBands: WaveformSceneBand[];
  noteMarkers: WaveformNoteMarker[];
  resolveHoverInfo: (frame: number) => WaveformHoverInfo | null;
  effectiveLoopRange: LoopRange | null;
  activeChapterIndex?: number;
  activeScene?: IndexedScene | null;
  lowerDeckTab: LowerDeckTab;
  deckScrollRef: React.RefObject<HTMLDivElement>;
  sceneHasNoteMap: Record<string, boolean>;
  approvedScenes: Record<string, boolean>;
  notes: Record<string, ReviewNoteEntry>;
  activeRawSceneData: Array<[string, string]>;
  onSelectDeckTab: (tab: LowerDeckTab) => void;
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
  sceneBands,
  noteMarkers,
  resolveHoverInfo,
  effectiveLoopRange,
  activeChapterIndex,
  activeScene,
  lowerDeckTab,
  deckScrollRef,
  sceneHasNoteMap,
  approvedScenes,
  notes,
  activeRawSceneData,
  onSelectDeckTab,
  onSeekFullAndPlay,
  onToggleSceneApproval,
  onCopyToClipboard,
}) => {
  const activeSceneNotes = useMemo(() => {
    if (!activeScene) return [] as ReviewNoteEntry[];
    return Object.values(notes).filter((n) => n.sceneId === activeScene.sceneId);
  }, [activeScene, notes]);

  const activeSceneStats = useMemo(() => {
    if (!activeScene) return null;
    const clCount = activeScene.clauses.length;
    let cjkCount = 0;
    let wordCount = 0;
    for (const c of activeScene.clauses) {
      const txt = c.displayText || '';
      const cjk = txt.match(/[\u4E00-\u9FFF\u3400-\u4DBF]/g);
      if (cjk) cjkCount += cjk.length;
      const words = txt.replace(/[\u4E00-\u9FFF\u3400-\u4DBF]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g);
      if (words) wordCount += words.length;
    }
    const totalUnits = cjkCount + wordCount;
    const isMainlyEn = wordCount > cjkCount;
    const avgSec = clCount > 0 ? (activeScene.durationSec / clCount).toFixed(1) : '-';
    const paceLabel =
      activeScene.durationSec > 0 && totalUnits > 0
        ? `${(totalUnits / activeScene.durationSec).toFixed(1)} ${isMainlyEn ? '词/秒' : '字/秒'}`
        : '-';
    const hasNote = Boolean(sceneHasNoteMap[activeScene.key]);
    const isOk = Boolean(approvedScenes[activeScene.key]) && !hasNote;
    return { clCount, avgSec, paceLabel, hasNote, isOk };
  }, [activeScene, approvedScenes, sceneHasNoteMap]);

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
          sceneBands={sceneBands}
          noteMarkers={noteMarkers}
          loopRange={effectiveLoopRange}
          resolveHoverInfo={resolveHoverInfo}
          onSeekFrame={(f) => onSeekFullAndPlay(f, false, false)}
        />
      </div>

      <div className="rv-deck-tabs">
        <div className="rv-mode-tabs">
          <button
            className={`rv-mode-btn ${lowerDeckTab === 'rhythm' ? 'active' : ''}`}
            onClick={() => onSelectDeckTab('rhythm')}
            title="按每幕真实时长比例排布的 NLE 节奏轨，快速发现节奏拖沓与原语重复"
          >
            <IconTimeline size={12} />
            节奏轨 ({scenes.length})
          </button>
          <button
            className={`rv-mode-btn ${lowerDeckTab === 'grid' ? 'active' : ''}`}
            onClick={() => onSelectDeckTab('grid')}
            title="全部分镜卡片总览"
          >
            <IconFilm size={12} />
            分镜网格
          </button>
          <button
            className={`rv-mode-btn ${lowerDeckTab === 'scene_detail' ? 'active' : ''}`}
            onClick={() => onSelectDeckTab('scene_detail')}
            title="查看当前幕上屏字段与节奏摘要"
          >
            <IconSliders size={12} />
            参数 ({activeScene?.sceneId || '-'})
          </button>
        </div>
        <div className="rv-deck-legend">
          <span className="rv-legend-item">
            <span className="rv-legend-swatch" style={{ background: 'var(--emerald)' }} />
            通过
          </span>
          <span className="rv-legend-item">
            <span className="rv-legend-swatch" style={{ background: 'var(--coral)' }} />
            待改
          </span>
        </div>
      </div>

      <div className="rv-deck-scroll" ref={deckScrollRef}>
        {lowerDeckTab === 'rhythm' ? (
          <div className="rv-nle-list">
            {chapters.map((ch) => (
              <div key={ch.chapterIndex} className="rv-nle-ch-group">
                <div className="rv-nle-ch-hdr">
                  <span className="rv-nle-ch-name">
                    Ch{String(ch.chapterIndex).padStart(2, '0')} · {ch.chapterTitle}
                  </span>
                  <span>
                    {formatTimecode(ch.startSec)} · {ch.durationSec}s · {ch.scenes.length} 幕
                  </span>
                </div>
                <div className="rv-nle-track">
                  {ch.scenes.map((sc) => {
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
                        className={`rv-nle-block ${isAct ? 'active' : ''} ${
                          hasAnyNote ? 'has-note' : isOk ? 'approved' : ''
                        }`}
                        style={{ flex: scDurF }}
                        onClick={() => onSeekFullAndPlay(sc.globalStartFrame, true)}
                        title={`#${String(sc.globalNum).padStart(2, '0')} ${sc.sceneId} · ${sc.primitive} (${sc.durationSec}s) — ${sc.clauses[0]?.displayText || ''}`}
                      >
                        <div className="rv-nle-top">
                          <span className="rv-nle-id">{sc.sceneId}</span>
                          <span className="rv-nle-dur">{sc.durationSec}s</span>
                        </div>
                        <div className="rv-nle-prim">{sc.primitive}</div>
                        <div className="rv-sg-prog">
                          <div
                            className="rv-sg-prog-fill"
                            style={{ width: `${scPct.toFixed(1)}%`, opacity: isAct ? 1 : 0.2 }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : lowerDeckTab === 'grid' ? (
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
                    <div className="rv-sg-acts">
                      <button
                        className={`rv-mini ${isOk ? 'ok-solid' : 'ghost'}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleSceneApproval(sc.sceneId);
                        }}
                        title="验收打勾"
                      >
                        <IconCheck size={11} />
                      </button>
                      <button
                        className="rv-mini ghost"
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
                      style={{ width: `${scPct.toFixed(1)}%`, opacity: isAct ? 1 : 0.25 }}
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
                <span>画面上屏文案与参数（点击复制字段定位）</span>
                <span style={{ color: 'var(--muted)', fontFamily: '"SF Mono", Menlo, monospace' }}>
                  {activeScene?.primitive || '-'}
                </span>
              </div>
              {activeRawSceneData.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>本幕无额外上屏参数</div>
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
                <span>本幕节奏与审片态势</span>
                {activeScene && activeSceneStats && (
                  <button
                    className={`rv-mini ${activeSceneStats.isOk ? 'ok-solid' : 'ok'}`}
                    onClick={() => onToggleSceneApproval(activeScene.sceneId)}
                  >
                    <IconCheck size={11} />
                    {activeSceneStats.isOk ? '已通过' : '标记通过'}
                  </button>
                )}
              </div>
              {activeScene && activeSceneStats ? (
                <>
                  <div className="rv-stat-grid">
                    <div className="rv-stat-cell">
                      <span className="rv-stat-lbl">时长 / 起点</span>
                      <span className="rv-stat-val">
                        {activeScene.durationSec}s · {formatTimecode(activeScene.globalStartSec)}
                      </span>
                    </div>
                    <div className="rv-stat-cell">
                      <span className="rv-stat-lbl">口播分句</span>
                      <span className="rv-stat-val">
                        {activeSceneStats.clCount} 句（均 {activeSceneStats.avgSec}s）
                      </span>
                    </div>
                    <div className="rv-stat-cell">
                      <span className="rv-stat-lbl">口播语速</span>
                      <span className="rv-stat-val">{activeSceneStats.paceLabel}</span>
                    </div>
                    <div className="rv-stat-cell">
                      <span className="rv-stat-lbl">变更 / 状态</span>
                      <span
                        className="rv-stat-val"
                        style={{
                          color: activeSceneStats.hasNote
                            ? 'var(--coral-text)'
                            : activeSceneStats.isOk
                            ? 'var(--emerald-text)'
                            : '#EDEDED',
                        }}
                      >
                        {activeSceneStats.hasNote ? `${activeSceneNotes.length} 条待改` : activeSceneStats.isOk ? '已验收' : '待审阅'}
                      </span>
                    </div>
                  </div>
                  {activeSceneNotes.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 2 }}>
                      <div style={{ fontSize: 11, color: 'var(--coral-text)', fontWeight: 600 }}>
                        本幕已标批注 ({activeSceneNotes.length})
                      </div>
                      {activeSceneNotes.map((n) => (
                        <div key={n.key} className="rv-kv-row" style={{ cursor: 'default', borderColor: 'rgba(229, 72, 77, 0.28)' }}>
                          <span className="rv-kv-k" style={{ minWidth: 52, color: 'var(--coral-text)' }}>
                            {n.type === 'clause' ? `句#${n.clauseIdx}` : '画面'}
                          </span>
                          <span className="rv-kv-v">
                            {n.tags.length > 0 ? `[${n.tags.join('/')}] ` : ''}
                            {n.note || '待调整'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>未选中分镜</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
