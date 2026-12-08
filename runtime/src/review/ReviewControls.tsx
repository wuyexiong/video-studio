import React from 'react';
import type { ReviewSubtitleMode } from '../core/types';
import { formatTimecode, type IndexedScene } from './timelineIndex';

export const SCENE_TAGS = ['换画面原语', '画面溢出/裁切', '字太密/放大', '节奏调整', '删减本幕'];
export const CLAUSE_TAGS = ['读音不自然', '语速慢一点', '停顿加长', '改台词文案', '删掉这句'];
export const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];

const ENGLISH_TOKEN_SPLIT_RE =
  /(\$?\d+(?:\.\d+)?[A-Za-z]+|[A-Za-z\uFF21-\uFF3A\uFF41-\uFF5A][A-Za-z0-9\uFF21-\uFF3A\uFF41-\uFF5A]*(?:[._/-][A-Za-z0-9\uFF21-\uFF3A\uFF41-\uFF5A]+|\+)*)/g;

export function renderClauseDisplayText(text: string, highlightEnglish: boolean): React.ReactNode {
  if (!highlightEnglish || !text) return text;
  const parts = text.split(ENGLISH_TOKEN_SPLIT_RE);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="rv-en-hl">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

export const SUB_MODE_OPTIONS: Array<{ value: ReviewSubtitleMode; label: string; toast: string }> = [
  { value: 'off', label: '无字幕', toast: '审片字幕：已隐藏（预览纯净无字幕画面）' },
  { value: 'orig', label: '原文', toast: '审片字幕：仅原文（与开启字幕导出一致）' },
  { value: 'bilingual', label: '双语', toast: '审片字幕：中英双语对照（仅预览可见）' },
  { value: 'zh', label: '中文', toast: '审片字幕：仅中文译文（仅预览可见）' },
];

export const SUB_MODE_LS_KEY = 'vstudio_review_sub_mode';

export function loadInitialSubMode(): ReviewSubtitleMode {
  try {
    const saved = localStorage.getItem(SUB_MODE_LS_KEY);
    if (saved === 'off' || saved === 'orig' || saved === 'bilingual' || saved === 'zh') return saved;
  } catch {
    // ignore
  }
  return 'bilingual';
}

export const ReviewSubModeToggle: React.FC<{
  mode: ReviewSubtitleMode;
  hasReviewText: boolean;
  exportSubtitlesEnabled?: boolean;
  onSelect: (mode: ReviewSubtitleMode) => void;
}> = ({ mode, hasReviewText, exportSubtitlesEnabled = true, onSelect }) => {
  const options = hasReviewText
    ? SUB_MODE_OPTIONS
    : [
        { value: 'off' as ReviewSubtitleMode, label: '无字幕', toast: SUB_MODE_OPTIONS[0].toast },
        { value: 'orig' as ReviewSubtitleMode, label: '字幕', toast: SUB_MODE_OPTIONS[1].toast },
      ];
  return (
    <div
      className="rv-sub-group"
      role="group"
      aria-label="审片画面字幕显示模式"
      title={
        exportSubtitlesEnabled
          ? '切换预览字幕显示（快捷键 Shift+T；当前导出配置：开启硬字幕）'
          : '切换预览字幕显示（快捷键 Shift+T；当前导出配置：无硬字幕，仅导出 SRT）'
      }
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          className={`rv-sub-pill ${mode === opt.value ? 'active' : ''}`}
          onClick={() => onSelect(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
};

export const StoryboardContactView: React.FC<{
  hasStoryboard?: boolean;
  sbCacheBust: number;
  scenes: IndexedScene[];
  activeSceneKey?: string;
  onSelectScene: (frame: number) => void;
}> = ({ hasStoryboard, sbCacheBust, scenes, activeSceneKey, onSelectScene }) => (
  <div className="rv-sb-view">
    {hasStoryboard && (
      <img
        className="rv-sb-img"
        src={`/api/storyboard.jpg?t=${sbCacheBust}`}
        alt="Storyboard Contact Sheet"
        onClick={() => window.open(`/api/storyboard.jpg?t=${sbCacheBust}`, '_blank')}
        title="点击在新标签页放大查看原图"
      />
    )}
    <div style={{ fontSize: 12.5, color: '#A1A1AA', fontWeight: 700 }}>
      点击下方任意分镜卡片，立即跳播该幕画面与真声：
    </div>
    <div className="rv-sb-grid">
      {scenes.map((sc) => (
        <div
          key={sc.key}
          className={`rv-sb-card ${activeSceneKey === sc.key ? 'active' : ''}`}
          onClick={() => onSelectScene(sc.globalStartFrame)}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="rv-sc-id">{sc.sceneId}</span>
            <span className="rv-sc-ts">
              @{formatTimecode(sc.globalStartSec)} · {sc.durationSec}s
            </span>
          </div>
          <div className="rv-sc-prim" style={{ alignSelf: 'flex-start' }}>
            {sc.primitive}
          </div>
          <div style={{ fontSize: 12.5, color: '#E4E4E7', lineHeight: 1.4 }}>
            {sc.clauses[0]?.displayText || '(无字幕)'}
          </div>
          {sc.clauses[0]?.reviewText && (
            <div className="rv-cl-zh">中 · {sc.clauses[0].reviewText}</div>
          )}
        </div>
      ))}
    </div>
  </div>
);
