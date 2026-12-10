import React, { useState } from 'react';
import { IconCrosshair, IconFilter } from './Icons';
import { formatTimecode, type IndexedChapter } from './timelineIndex';

interface ReviewFilterBarProps {
  chapters: IndexedChapter[];
  hasReviewText: boolean;
  searchQuery: string;
  chapterFilter: string;
  autoFollow: boolean;
  unapprovedOnly: boolean;
  englishOnly: boolean;
  ttsOnly: boolean;
  diffOnly: boolean;
  markedOnly: boolean;
  unapprovedCount: number;
  englishClauseCount: number;
  changedSceneCount: number;
  noteCount: number;
  hasAnyActiveFilter: boolean;
  onSearchChange: (q: string) => void;
  onToggleAutoFollow: () => void;
  onToggleUnapproved: () => void;
  onToggleEnglish: () => void;
  onToggleTts: () => void;
  onToggleDiff: () => void;
  onToggleMarked: () => void;
  onResetFilters: () => void;
  onSelectChapter: (chapterFilter: string, startFrame?: number) => void;
}

export const ReviewFilterBar: React.FC<ReviewFilterBarProps> = React.memo(({
  chapters,
  hasReviewText,
  searchQuery,
  chapterFilter,
  autoFollow,
  unapprovedOnly,
  englishOnly,
  ttsOnly,
  diffOnly,
  markedOnly,
  unapprovedCount,
  englishClauseCount,
  changedSceneCount,
  noteCount,
  hasAnyActiveFilter,
  onSearchChange,
  onToggleAutoFollow,
  onToggleUnapproved,
  onToggleEnglish,
  onToggleTts,
  onToggleDiff,
  onToggleMarked,
  onResetFilters,
  onSelectChapter,
}) => {
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  const activeSecondaryCount =
    (unapprovedOnly ? 1 : 0) +
    (englishOnly ? 1 : 0) +
    (ttsOnly ? 1 : 0) +
    (diffOnly ? 1 : 0) +
    (markedOnly ? 1 : 0);

  return (
    <div className="rv-filters">
      <div className="rv-filter-row">
        <input
          className="rv-search"
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={
            hasReviewText
              ? '搜英文/中文译文、ch2_s3 或原语...'
              : '搜台词、ch2_s3、品牌或原语...'
          }
        />
        <button
          className={`rv-btn ${filtersExpanded || activeSecondaryCount > 0 ? 'active' : 'ghost'}`}
          onClick={() => setFiltersExpanded((v) => !v)}
          title="展开或收起条件筛选（未验收 / 含英文 / 注音 / 变更 / 已标）"
        >
          <IconFilter size={12} />
          筛选{activeSecondaryCount > 0 ? ` (${activeSecondaryCount})` : ''}
        </button>
        <button
          className={`rv-btn ${autoFollow ? 'active' : 'ghost'}`}
          onClick={onToggleAutoFollow}
          title="播放或拖动时自动将当前幕置顶"
        >
          <IconCrosshair size={12} />
          跟随
        </button>
      </div>

      {(filtersExpanded || activeSecondaryCount > 0) && (
        <div className="rv-filter-drawer">
          <button
            className={`rv-mini ${unapprovedOnly ? 'active' : ''}`}
            onClick={onToggleUnapproved}
            title="只看尚未勾选「通过」的幕"
          >
            未验收 ({unapprovedCount})
          </button>
          <button
            className={`rv-mini ${englishOnly ? 'active' : ''}`}
            onClick={onToggleEnglish}
            title="只看有英文的台词句（方便集中核对中英混排读音与字幕）"
          >
            含英文 ({englishClauseCount})
          </button>
          <button
            className={`rv-mini ${ttsOnly ? 'active' : ''}`}
            onClick={onToggleTts}
            title="只看有独立 TTS 注音改写的台词句"
          >
            注音
          </button>
          {changedSceneCount > 0 && (
            <button
              className={`rv-mini ${diffOnly ? 'active' : ''}`}
              onClick={onToggleDiff}
            >
              变更 ({changedSceneCount})
            </button>
          )}
          <button
            className={`rv-mini ${markedOnly ? 'active' : ''}`}
            onClick={onToggleMarked}
          >
            已标 ({noteCount})
          </button>
          {hasAnyActiveFilter && (
            <button className="rv-mini ghost" onClick={onResetFilters}>
              重置
            </button>
          )}
        </div>
      )}

      <div className="rv-ch-pills">
        <button
          className={`rv-ch-pill ${chapterFilter === 'all' ? 'active' : ''}`}
          onClick={() => onSelectChapter('all')}
        >
          全部 {chapters.length} 章
        </button>
        {chapters.map((ch) => (
          <button
            key={ch.chapterIndex}
            className={`rv-ch-pill ${chapterFilter === String(ch.chapterIndex) ? 'active' : ''}`}
            onClick={() => onSelectChapter(String(ch.chapterIndex), ch.startFrame)}
          >
            Ch{String(ch.chapterIndex).padStart(2, '0')} · {formatTimecode(ch.startSec)}
          </button>
        ))}
      </div>
    </div>
  );
});
