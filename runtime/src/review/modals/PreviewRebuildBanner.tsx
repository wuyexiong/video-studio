import React from 'react';
import type { JobInfo } from '../desktopBridge';
import { IconActivity, IconAlert, IconGrid, IconMic } from '../Icons';

export interface PreviewRebuildBannerProps {
  missingBundle?: boolean;
  missingError?: string;
  runningJob?: JobInfo | null;
  onRebuildPreview: (kind: 'preview' | 'dry-preview') => void;
  onOpenJobs: () => void;
}

export const PreviewRebuildBanner: React.FC<PreviewRebuildBannerProps> = ({
  missingBundle,
  missingError,
  runningJob,
  onRebuildPreview,
  onOpenJobs,
}) => (
  <div
    className="vs-preview-notice"
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      padding: '7px 12px',
      borderRadius: 6,
      background: missingBundle ? 'rgba(229, 72, 77, 0.08)' : '#0A0A0A',
      border: missingBundle ? '1px solid rgba(229, 72, 77, 0.35)' : '1px solid #222222',
      fontSize: 12,
      color: missingBundle ? 'var(--coral-text)' : '#CCCCCC',
      flexShrink: 0,
    }}
  >
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0, overflow: 'hidden' }}>
      {runningJob ? (
        <>
          <span className="rv-live-dot" style={{ background: '#FFFFFF' }} />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            正在生成预览：{runningJob.stage} ({runningJob.progress}%)
          </span>
        </>
      ) : missingBundle ? (
        <>
          <IconAlert size={13} />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {missingError || '预览缓存已清空，点击右侧一键重新生成预览'}
          </span>
        </>
      ) : (
        <>
          <IconMic size={13} />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            当前为无声排版预览（缓存已清理或尚未配音），可一键生成真声预览
          </span>
        </>
      )}
    </span>
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
      {runningJob ? (
        <button className="rv-btn" onClick={onOpenJobs}>
          <IconActivity size={12} />
          查看日志
        </button>
      ) : (
        <>
          <button className="rv-btn" onClick={() => onRebuildPreview('dry-preview')}>
            <IconGrid size={12} />
            刷新分镜
          </button>
          <button className="rv-btn amber" onClick={() => onRebuildPreview('preview')}>
            <IconMic size={12} />
            生成真声预览
          </button>
        </>
      )}
    </div>
  </div>
);
