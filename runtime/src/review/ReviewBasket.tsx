import React, { useMemo, useState } from 'react';
import { IconCheck, IconCode, IconCopy, IconSave, IconTerminal, IconX } from './Icons';
import type { ReviewNoteEntry } from './timelineIndex';

interface ReviewBasketProps {
  wsMode: boolean;
  notes: Record<string, ReviewNoteEntry>;
  notesMarkdown: string;
  saveState: 'idle' | 'saving' | 'saved';
  hasActiveEdition: boolean;
  onJumpToNote: (entry: ReviewNoteEntry) => void;
  onDeleteNote: (key: string) => void;
  onRequestClearNotes: () => void;
  onSaveNotes: () => void;
  onCopyForAgent: () => void;
  onCopyMarkdown: () => void;
}

export const ReviewBasket: React.FC<ReviewBasketProps> = React.memo(({
  wsMode,
  notes,
  notesMarkdown,
  saveState,
  hasActiveEdition,
  onJumpToNote,
  onDeleteNote,
  onRequestClearNotes,
  onSaveNotes,
  onCopyForAgent,
  onCopyMarkdown,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [viewRaw, setViewRaw] = useState(false);

  const sortedEntries = useMemo(() => {
    const entries = Object.values(notes).filter(
      (e) => (e.tags && e.tags.length > 0) || Boolean((e.note || '').trim())
    );
    entries.sort((a, b) => {
      if (a.chapterIndex !== b.chapterIndex) return a.chapterIndex - b.chapterIndex;
      const sa = parseInt((a.sceneId.match(/_s(\d+)/) || [])[1] || '0', 10);
      const sb = parseInt((b.sceneId.match(/_s(\d+)/) || [])[1] || '0', 10);
      if (sa !== sb) return sa - sb;
      if (a.sceneId !== b.sceneId) return a.sceneId.localeCompare(b.sceneId);
      return (a.clauseIdx || 0) - (b.clauseIdx || 0);
    });
    return entries;
  }, [notes]);

  const noteCount = sortedEntries.length;

  // Compact single-row idle state when no notes exist (frees ~85px for script reading)
  if (noteCount === 0) {
    return (
      <div className="rv-basket empty">
        <div className="rv-basket-head">
          <div className="rv-basket-title">
            <span>审片修改单</span>
            <span className="rv-count-pill">0 条</span>
          </div>
          <span className="rv-basket-empty-hint">Shift+M 记一笔修改 · Shift+A 验收通过 · ? 查看快捷键</span>
        </div>
      </div>
    );
  }

  return (
    <div className="rv-basket">
      <div className="rv-basket-head">
        <div className="rv-basket-title">
          <span>审片修改单</span>
          <span className="rv-count-pill has-items">{noteCount} 条</span>
          <button
            className={`rv-mini ${viewRaw ? 'active' : 'ghost'}`}
            onClick={() => {
              setCollapsed(false);
              setViewRaw((v) => !v);
            }}
            title={viewRaw ? '切回可点击定位条目列表' : '查看 Markdown 原文'}
          >
            <IconCode size={11} />
            {viewRaw ? '列表' : 'MD'}
          </button>
          <button className="rv-mini ghost" onClick={() => setCollapsed((v) => !v)}>
            {collapsed ? '展开' : '收起'}
          </button>
        </div>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <button
            className="rv-btn ghost"
            style={{ color: 'var(--coral-text)' }}
            onClick={onRequestClearNotes}
            title="清空全部批注（需二次确认，保留验收打勾）"
          >
            清空
          </button>
          <button
            className={`rv-btn ${saveState === 'saved' ? 'copied' : ''}`}
            onClick={onSaveNotes}
            disabled={saveState === 'saving'}
            title="保存到当前项目的 video_output/<slug>_review_notes.md"
          >
            {saveState === 'saving' ? (
              '保存中…'
            ) : saveState === 'saved' ? (
              <>
                <IconCheck size={12} /> 已存
              </>
            ) : (
              <>
                <IconSave size={12} /> 保存
              </>
            )}
          </button>
          <button
            className={`rv-btn ${!wsMode || !hasActiveEdition ? 'amber' : ''}`}
            onClick={onCopyMarkdown}
            title="复制完整 Markdown 审片修改单"
          >
            <IconCopy size={12} /> 复制全文
          </button>
          {wsMode && hasActiveEdition && (
            <button
              className="rv-btn amber"
              onClick={onCopyForAgent}
              title="自动落盘保存并复制精简指令直接发给 Agent 执行"
            >
              <IconTerminal size={12} /> 复制给 Agent
            </button>
          )}
        </div>
      </div>

      {!collapsed &&
        (viewRaw ? (
          <textarea className="rv-basket-area" readOnly value={notesMarkdown} />
        ) : (
          <div className="rv-basket-list">
            {sortedEntries.map((entry) => (
              <div
                key={entry.key}
                className="rv-basket-item"
                onClick={() => onJumpToNote(entry)}
                title="点击跳回该帧并展开批注"
              >
                <div className="rv-basket-item-main">
                  <span className="rv-basket-loc">
                    {entry.sceneId}
                    {entry.type === 'clause' && entry.clauseIdx ? ` #${entry.clauseIdx}` : ' 画面'}
                  </span>
                  <span style={{ fontSize: 10.5, color: 'var(--dim)', fontFamily: '"SF Mono", Menlo, monospace', flexShrink: 0 }}>
                    {entry.ts}
                  </span>
                  {entry.tags.length > 0 && (
                    <span className="rv-basket-tags">[{entry.tags.join('/')}]</span>
                  )}
                  <span className="rv-basket-note">{entry.note || entry.text || '需要调整'}</span>
                </div>
                <button
                  className="rv-mini ghost"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteNote(entry.key);
                  }}
                  title="移除该条批注"
                >
                  <IconX size={11} />
                </button>
              </div>
            ))}
          </div>
        ))}
    </div>
  );
});
