import React from 'react';
import { IconCheck, IconCopy, IconEdit, IconPlus } from './Icons';
import { CLAUSE_TAGS, SCENE_TAGS, renderClauseDisplayText } from './ReviewControls';
import {
  formatSingleLocator,
  formatTimecode,
  type FilteredChapterGroup,
  type ReviewNoteEntry,
} from './timelineIndex';

interface ReviewScriptListProps {
  listScrollRef: React.RefObject<HTMLDivElement>;
  filteredChapters: FilteredChapterGroup[];
  hasAnyActiveFilter: boolean;
  activeSceneKey?: string;
  activeClauseKey?: string;
  englishOnly: boolean;
  notes: Record<string, ReviewNoteEntry>;
  openBoxes: Record<string, boolean>;
  onResetFilters: () => void;
  onSeekFullAndPlay: (frame: number, shouldPlay?: boolean) => void;
  onToggleSceneApproval: (sceneId: string) => void;
  onCopyToClipboard: (text: string) => void;
  onToggleOpenBox: (key: string, focusInput?: boolean) => void;
  onDismissEmptyBox: (key: string) => void;
  onToggleTag: (key: string, base: Omit<ReviewNoteEntry, 'tags' | 'note'>, tag: string) => void;
  onUpdateNoteText: (key: string, base: Omit<ReviewNoteEntry, 'tags' | 'note'>, text: string) => void;
}

/**
 * Memoized right-hand chapter/scene/clause inspector list.
 * Subscribes only to discrete `activeSceneKey` / `activeClauseKey` rather than 30/60fps `currentFrame`,
 * avoiding dozens of full-list reconciliations per second during playback.
 */
export const ReviewScriptList: React.FC<ReviewScriptListProps> = React.memo(
  ({
    listScrollRef,
    filteredChapters,
    hasAnyActiveFilter,
    activeSceneKey,
    activeClauseKey,
    englishOnly,
    notes,
    openBoxes,
    onResetFilters,
    onSeekFullAndPlay,
    onToggleSceneApproval,
    onCopyToClipboard,
    onToggleOpenBox,
    onDismissEmptyBox,
    onToggleTag,
    onUpdateNoteText,
  }) => {
    const visibleSceneCount = filteredChapters.reduce((acc, g) => acc + g.visibleScenes.length, 0);
    const visibleClauseCount = filteredChapters.reduce(
      (acc, g) => acc + g.visibleScenes.reduce((sAcc, item) => sAcc + item.clausesToRender.length, 0),
      0
    );

    const handleNoteKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, key: string) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.currentTarget.blur();
        onDismissEmptyBox(key);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.currentTarget.blur();
        onDismissEmptyBox(key);
      }
    };

    return (
      <div className="rv-list" ref={listScrollRef}>
        {filteredChapters.length === 0 ? (
          <div className="rv-empty-state">
            <span>当前筛选条件下没有匹配的台词或分镜</span>
            {hasAnyActiveFilter && (
              <button className="rv-btn" onClick={onResetFilters}>
                重置筛选条件
              </button>
            )}
          </div>
        ) : (
          <>
            {filteredChapters.map(({ ch, visibleScenes }) => (
              <div key={ch.chapterIndex}>
                <div
                  className="rv-ch-banner"
                  onClick={() => onSeekFullAndPlay(ch.startFrame, true)}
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
                  const isScPlaying = activeSceneKey === sc.key;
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
                          onClick={() => onSeekFullAndPlay(sc.globalStartFrame, true)}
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
                            {formatTimecode(sc.globalStartSec)} · {sc.durationSec}s
                          </span>
                        </div>
                        <div className="rv-sc-btns">
                          <button
                            className={`rv-mini ${isOk ? 'ok-solid' : 'ok'}`}
                            onClick={() => onToggleSceneApproval(sc.sceneId)}
                            title="标记本幕验收通过 (Shift+A)"
                          >
                            <IconCheck size={11} /> {isOk ? '已通过' : '通过'}
                          </button>
                          <button
                            className="rv-mini ghost"
                            onClick={() => onCopyToClipboard(formatSingleLocator(sc))}
                            title="复制本幕定位"
                          >
                            <IconCopy size={11} />
                          </button>
                          <button
                            className={`rv-mini ${scHasNote ? 'coral-active' : 'ghost'}`}
                            onClick={() => onToggleOpenBox(sc.key, true)}
                            title="为本幕画面或原语添加修改意见"
                          >
                            {scHasNote ? (
                              <>
                                <IconEdit size={11} /> 画面
                              </>
                            ) : (
                              <>
                                <IconPlus size={11} /> 画面
                              </>
                            )}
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
                                onClick={() => onToggleTag(sc.key, scBase, tag)}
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
                            onChange={(e) => onUpdateNoteText(sc.key, scBase, e.target.value)}
                            onKeyDown={(e) => handleNoteKeyDown(e, sc.key)}
                          />
                          <div className="rv-note-hint">Enter 确认 · Esc 退回键盘播片 (Space / J / K / L)</div>
                        </div>
                      )}

                      <div>
                        {clausesToRender.map((cl) => {
                          const isClPlaying = activeClauseKey === cl.key;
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
                                  onClick={() => onSeekFullAndPlay(cl.globalStartFrame, true)}
                                  title="点击句子直接跳到该帧播放"
                                >
                                  <div className="rv-cl-line">
                                    <span className="rv-cl-idx">句#{cl.clauseIdx1}</span>
                                    <span className="rv-cl-ts">{formatTimecode(cl.globalStartSec)}</span>
                                    <span className="rv-cl-text">
                                      {renderClauseDisplayText(cl.displayText, englishOnly)}
                                    </span>
                                  </div>
                                  {cl.reviewText && <div className="rv-cl-zh">中 · {cl.reviewText}</div>}
                                  {cl.hasTtsDiff && <div className="rv-cl-tts">TTS · {cl.ttsText}</div>}
                                </div>
                                <div className="rv-cl-acts">
                                  <button
                                    className="rv-mini ghost"
                                    onClick={() => onCopyToClipboard(formatSingleLocator(sc, cl))}
                                    title="一键复制本句定位 (Shift+C)"
                                  >
                                    <IconCopy size={11} />
                                  </button>
                                  <button
                                    className={`rv-mini ${clHasNote ? 'coral-active' : 'ghost'}`}
                                    onClick={() => onToggleOpenBox(cl.key, true)}
                                    title="标注本句修改意见 (Shift+M)"
                                  >
                                    {clHasNote ? (
                                      <IconEdit size={11} />
                                    ) : (
                                      <>
                                        <IconPlus size={11} /> 改
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>

                              {clOpen && (
                                <div
                                  className="rv-note-editor"
                                  style={{ borderRadius: 6, border: '1px solid var(--border-strong)' }}
                                >
                                  <div className="rv-chip-row">
                                    {CLAUSE_TAGS.map((tag) => (
                                      <button
                                        key={tag}
                                        className={`rv-chip ${clFb?.tags.includes(tag) ? 'selected' : ''}`}
                                        onClick={() => onToggleTag(cl.key, clBase, tag)}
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
                                    onChange={(e) => onUpdateNoteText(cl.key, clBase, e.target.value)}
                                    onKeyDown={(e) => handleNoteKeyDown(e, cl.key)}
                                  />
                                  <div className="rv-note-hint">Enter 确认 · Esc 退回键盘播片 (Space / J / K / L)</div>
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
            ))}
            <div className="rv-list-end">
              — {hasAnyActiveFilter ? '筛选结果完' : '全片完'} · 共 {visibleSceneCount} 幕 · {visibleClauseCount} 句 —
            </div>
          </>
        )}
      </div>
    );
  }
);
