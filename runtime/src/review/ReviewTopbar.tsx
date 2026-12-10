import React from 'react';
import type { ReviewSubtitleMode } from '../core/types';
import type { EditionSummary, ProjectSummary } from './desktopBridge';
import {
  IconActivity,
  IconArrowLeft,
  IconBrandMark,
  IconCheck,
  IconDiff,
  IconDownload,
  IconFileText,
  IconFolder,
  IconGrid,
  IconPlay,
} from './Icons';
import { ReviewSubModeToggle } from './ReviewControls';
import { formatTimecode } from './timelineIndex';

interface ReviewTopbarProps {
  wsMode: boolean;
  projectTitle: string;
  slug: string;
  totalDurationSec: number;
  activeProject: ProjectSummary | null;
  activeEdition: EditionSummary | null;
  viewMode: 'full' | 'diff' | 'storyboard';
  changedSceneCount: number;
  previewHud: boolean;
  effectiveReviewSubMode: ReviewSubtitleMode;
  hasReviewText: boolean;
  exportSubtitlesEnabled: boolean;
  approvedCount: number;
  totalScenes: number;
  flaggedSceneCount: number;
  runningJobsCount: number;
  onOpenHub: () => void;
  onSwitchEdition: (editionId: string) => void;
  onSelectViewMode: (mode: 'full' | 'diff' | 'storyboard') => void;
  onToggleHud: () => void;
  onSelectSubMode: (mode: ReviewSubtitleMode) => void;
  onOpenProjectDir: () => void;
  onOpenPublishGuide: () => void;
  onToggleJobs: () => void;
  onOpenExport: () => void;
}

export const ReviewTopbar: React.FC<ReviewTopbarProps> = React.memo(({
  wsMode,
  projectTitle,
  slug,
  totalDurationSec,
  activeProject,
  activeEdition,
  viewMode,
  changedSceneCount,
  previewHud,
  effectiveReviewSubMode,
  hasReviewText,
  exportSubtitlesEnabled,
  approvedCount,
  totalScenes,
  flaggedSceneCount,
  runningJobsCount,
  onOpenHub,
  onSwitchEdition,
  onSelectViewMode,
  onToggleHud,
  onSelectSubMode,
  onOpenProjectDir,
  onOpenPublishGuide,
  onToggleJobs,
  onOpenExport,
}) => {
  const denom = Math.max(1, totalScenes);
  const approvedPct = (approvedCount / denom) * 100;
  const flaggedPct = (flaggedSceneCount / denom) * 100;
  const hasPublishGuide = Boolean(activeEdition?.publishGuideHtmlPath);
  const publishGuideName = activeEdition?.publishGuideHtmlName || '';

  return (
    <header className="rv-topbar">
      <div className="rv-topbar-left">
        <div className="rv-brand">
          {wsMode && (
            <button className="rv-mini" onClick={onOpenHub} title="返回项目工程库 (⇧⌘O)" style={{ flexShrink: 0 }}>
              <IconArrowLeft size={12} />
              工程库
            </button>
          )}
          {!wsMode && <IconBrandMark size={14} />}
          <span className="rv-title-compact" title={projectTitle || slug}>
            {projectTitle || slug}
          </span>
          {wsMode && activeProject && activeProject.editions.length > 1 && (
            <div className="vs-edition-pills" title="快速切换工程双语版本">
              {activeProject.editions.map((ed) => (
                <button
                  key={ed.editionId}
                  className={`vs-ed-pill ${activeEdition?.editionId === ed.editionId ? 'active' : ''}`}
                  onClick={() => onSwitchEdition(ed.editionId)}
                >
                  {ed.editionId.toUpperCase()}
                </button>
              ))}
            </div>
          )}
          <span className="rv-meta-chip">
            <span className="rv-live-dot" />
            {formatTimecode(totalDurationSec)}
          </span>
        </div>

        <div className="rv-mode-tabs">
          <button className={`rv-mode-btn ${viewMode === 'full' ? 'active' : ''}`} onClick={() => onSelectViewMode('full')}>
            <IconPlay size={10} />
            全片
          </button>
          <button className={`rv-mode-btn ${viewMode === 'diff' ? 'active' : ''}`} onClick={() => onSelectViewMode('diff')}>
            <IconDiff size={12} />
            变更
            {changedSceneCount > 0 && <span className="rv-badge-mini">{changedSceneCount}</span>}
          </button>
          <button
            className={`rv-mode-btn ${viewMode === 'storyboard' ? 'active' : ''}`}
            onClick={() => onSelectViewMode('storyboard')}
          >
            <IconGrid size={12} />
            分镜
          </button>
        </div>

        <div className="rv-player-controls-top">
          <button
            className={`rv-btn ${previewHud ? 'active' : ''}`}
            onClick={onToggleHud}
            title="切换视频画面内的定位角标和 TTS 注音叠层（导出 MP4 时永远隐藏）"
          >
            HUD:{previewHud ? '开' : '关'}
          </button>
          <ReviewSubModeToggle
            mode={effectiveReviewSubMode}
            hasReviewText={hasReviewText}
            exportSubtitlesEnabled={exportSubtitlesEnabled}
            onSelect={onSelectSubMode}
          />
        </div>
      </div>

      <div className="rv-topbar-right">
        <div className="rv-approval-wrap">
          <div className="rv-approval-text">
            <span style={{ color: 'var(--emerald-text)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <IconCheck size={12} />
              通过 {approvedCount}/{totalScenes}
            </span>
            {flaggedSceneCount > 0 && <span style={{ color: 'var(--coral-text)' }}>· 待改 {flaggedSceneCount}</span>}
          </div>
          <div className="rv-approval-track" title={`已验收 ${approvedCount} 幕 · 待修改 ${flaggedSceneCount} 幕`}>
            <div className="rv-approval-ok" style={{ width: `${approvedPct.toFixed(1)}%` }} />
            <div className="rv-approval-todo" style={{ width: `${flaggedPct.toFixed(1)}%` }} />
          </div>
        </div>
        {wsMode ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            <button
              className="rv-btn"
              onClick={onOpenProjectDir}
              title={
                activeProject?.projectDir
                  ? `打开当前项目目录 (⇧⌘F)：${activeProject.projectDir}`
                  : '打开当前项目目录 (⇧⌘F)'
              }
            >
              <IconFolder size={13} />
              目录
            </button>
            <button
              className={`rv-btn ${hasPublishGuide ? '' : 'muted'}`}
              onClick={onOpenPublishGuide}
              title={
                publishGuideName
                  ? `打开发布指导 HTML (⇧⌘P)：${publishGuideName}`
                  : '当前版本未检测到发布指导 HTML，点击重新扫描 (⇧⌘P)'
              }
            >
              <IconFileText size={13} />
              发布指导
            </button>
            <button
              className={`rv-btn ${runningJobsCount > 0 ? 'active' : ''}`}
              onClick={onToggleJobs}
              title="查看后台构建、配音与导出任务日志 (⌘J)"
            >
              <IconActivity size={13} />
              {runningJobsCount > 0 ? `任务 (${runningJobsCount})` : '任务'}
            </button>
            <button
              className="rv-btn amber"
              onClick={onOpenExport}
              title="导出 1080p / 4K60 MP4、刷新真实配音预览或导出 SRT (⌘E)"
            >
              <IconDownload size={13} />
              导出
            </button>
          </div>
        ) : (
          <span style={{ fontSize: 11, color: '#666666', fontFamily: '"SF Mono", Menlo, monospace', whiteSpace: 'nowrap' }}>
            {hasReviewText ? 'J/K/L · [/] · Shift+A/C/M/T' : 'J/K/L · [/] · Shift+A/C/M'}
          </span>
        )}
      </div>
    </header>
  );
});
