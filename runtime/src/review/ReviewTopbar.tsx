import React from 'react';
import type { ReviewSubtitleMode } from '../core/types';
import type { EditionSummary, ProjectSummary } from './desktopBridge';
import {
  IconActivity,
  IconArrowLeft,
  IconAvatarBear,
  IconBrandMark,
  IconCheck,
  IconDiff,
  IconDownload,
  IconFileText,
  IconFolder,
  IconGrid,
  IconKeyboard,
  IconLayers,
  IconMusic,
  IconPlay,
  IconSpinner,
  IconWaveform,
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
  avatarEnabled: boolean;
  avatarToggling?: boolean;
  waveformEnabled: boolean;
  waveformToggling?: boolean;
  bgmEnabled: boolean;
  bgmPanelOpen: boolean;
  bgmRemixing?: boolean;
  effectiveReviewSubMode: ReviewSubtitleMode;
  hasReviewText: boolean;
  exportSubtitlesEnabled: boolean;
  approvedCount: number;
  totalScenes: number;
  flaggedSceneCount: number;
  runningJobsCount: number;
  onOpenHub: () => void;
  onOpenTimelineStudio: () => void;
  onSwitchEdition: (editionId: string) => void;
  onSelectViewMode: (mode: 'full' | 'diff' | 'storyboard') => void;
  onToggleHud: () => void;
  onToggleAvatar: () => void;
  onToggleWaveform: () => void;
  onToggleBgmPanel: () => void;
  onSelectSubMode: (mode: ReviewSubtitleMode) => void;
  onOpenProjectDir: () => void;
  onOpenPublishGuide: () => void;
  onToggleJobs: () => void;
  onOpenShortcuts: () => void;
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
  avatarEnabled,
  avatarToggling = false,
  waveformEnabled,
  waveformToggling = false,
  bgmEnabled,
  bgmPanelOpen,
  bgmRemixing = false,
  effectiveReviewSubMode,
  hasReviewText,
  exportSubtitlesEnabled,
  approvedCount,
  totalScenes,
  flaggedSceneCount,
  runningJobsCount,
  onOpenHub,
  onOpenTimelineStudio,
  onSwitchEdition,
  onSelectViewMode,
  onToggleHud,
  onToggleAvatar,
  onToggleWaveform,
  onToggleBgmPanel,
  onSelectSubMode,
  onOpenProjectDir,
  onOpenPublishGuide,
  onToggleJobs,
  onOpenShortcuts,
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
              <span className="rv-hide-compact">工程库</span>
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
      </div>

      <div className="rv-topbar-center">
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

        <button
          type="button"
          className="rv-btn ghost"
          onClick={onOpenTimelineStudio}
          title="跳转至独立的多轨剪辑时间线视图，查看视频、音频、字幕、音效与完整片段参数 (⌘4)"
        >
          <IconLayers size={12} />
          <span className="rv-hide-compact">时间线</span>
        </button>

        <span className="rv-topbar-sep" aria-hidden="true" />

        <div className="rv-player-controls-top">
          <button
            className={`rv-btn ${previewHud ? 'active' : 'ghost'}`}
            onClick={onToggleHud}
            title="切换视频画面内的定位角标和 TTS 注音叠层（导出 MP4 时永远隐藏）"
          >
            HUD:{previewHud ? '开' : '关'}
          </button>
          <button
            type="button"
            className={`rv-btn ${avatarToggling || avatarEnabled ? 'active' : 'ghost'} ${avatarToggling ? 'is-loading' : ''}`}
            onClick={onToggleAvatar}
            disabled={avatarToggling}
            title="一键显示 / 隐藏画面中的小熊 IP 形象（同步写回工程配置并即时热刷新预览）"
          >
            {avatarToggling ? <IconSpinner size={12} /> : <IconAvatarBear size={12} />}
            <span className="rv-hide-tight">小熊:</span>{avatarEnabled ? '开' : '关'}
          </button>
          <button
            type="button"
            className={`rv-btn ${waveformToggling || waveformEnabled ? 'active' : 'ghost'} ${waveformToggling ? 'is-loading' : ''}`}
            onClick={onToggleWaveform}
            disabled={waveformToggling}
            title="一键显示 / 隐藏画面右下角的声纹波纹（同步写回工程配置并即时热刷新预览）"
          >
            {waveformToggling ? <IconSpinner size={12} /> : <IconWaveform size={12} />}
            <span className="rv-hide-tight">声纹:</span>{waveformEnabled ? '开' : '关'}
          </button>
          <button
            type="button"
            className={`rv-btn ${bgmRemixing || bgmPanelOpen || bgmEnabled ? 'active' : 'ghost'}`}
            onClick={onToggleBgmPanel}
            title="打开 BGM 曲库试听、音量闪避调节与秒级预览重混面板"
          >
            {bgmRemixing ? <IconSpinner size={12} /> : <IconMusic size={12} />}
            {bgmRemixing ? 'BGM:重混' : <><span className="rv-hide-tight">BGM:</span>{bgmEnabled ? '开' : '关'}</>}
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
            <span style={{ color: 'var(--emerald-text)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <IconCheck size={12} />
              {approvedCount}/{totalScenes}
            </span>
            {flaggedSceneCount > 0 && <span style={{ color: 'var(--coral-text)' }}>· {flaggedSceneCount}待改</span>}
          </div>
          <div className="rv-approval-track" title={`已验收 ${approvedCount} 幕 · 待修改 ${flaggedSceneCount} 幕`}>
            <div className="rv-approval-ok" style={{ width: `${approvedPct.toFixed(1)}%` }} />
            <div className="rv-approval-todo" style={{ width: `${flaggedPct.toFixed(1)}%` }} />
          </div>
        </div>

        <span className="rv-topbar-sep" aria-hidden="true" />

        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          {wsMode && (
            <>
              <button
                className="rv-btn ghost"
                onClick={onOpenProjectDir}
                title={
                  activeProject?.projectDir
                    ? `打开当前项目目录 (⇧⌘F)：${activeProject.projectDir}`
                    : '打开当前项目目录 (⇧⌘F)'
                }
              >
                <IconFolder size={13} />
                <span className="rv-hide-compact">目录</span>
              </button>
              <button
                className={`rv-btn ghost ${hasPublishGuide ? '' : 'muted'}`}
                onClick={onOpenPublishGuide}
                title={
                  publishGuideName
                    ? `打开发布指导 HTML (⇧⌘P)：${publishGuideName}`
                    : '当前版本未检测到发布指导 HTML，点击重新扫描 (⇧⌘P)'
                }
              >
                <IconFileText size={13} />
                <span className="rv-hide-compact">发布指导</span>
              </button>
              <button
                className={`rv-btn ${runningJobsCount > 0 ? 'active' : 'ghost'}`}
                onClick={onToggleJobs}
                title="查看后台构建、配音与导出任务日志 (⌘J)"
              >
                <IconActivity size={13} />
                <span className={runningJobsCount > 0 ? '' : 'rv-hide-compact'}>
                  {runningJobsCount > 0 ? `任务 (${runningJobsCount})` : '任务'}
                </span>
              </button>
            </>
          )}
          <button
            className="rv-btn ghost icon-only"
            onClick={onOpenShortcuts}
            title="键盘快捷键速查 (?)"
            aria-label="键盘快捷键速查"
          >
            <IconKeyboard size={14} />
          </button>
          {wsMode && (
            <button
              className="rv-btn amber"
              onClick={onOpenExport}
              title="导出 1080p / 4K30 / 4K60 MP4、刷新真实配音预览或导出 SRT (⌘E)"
            >
              <IconDownload size={13} />
              导出
            </button>
          )}
        </div>
      </div>
    </header>
  );
});
