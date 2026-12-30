import React, { useEffect, useState } from 'react';
import {
  formatBytes,
  type HyperframesStatusResponse,
  type ProjectSummary,
} from '../desktopBridge';
import { IconAlert, IconStop, IconTrash, IconX } from '../Icons';

export interface CacheCleanModalProps {
  project: ProjectSummary;
  onClose: () => void;
  onConfirm: (mode: 'render' | 'all') => Promise<void>;
}

export const CacheCleanModal: React.FC<CacheCleanModalProps> = ({ project, onClose, onConfirm }) => {
  const renderBytes = Number(project.renderCacheBytes || 0);
  const totalBytes = Number(project.totalCacheBytes || 0);
  const hasRenderCache = renderBytes > 0;
  const [mode, setMode] = useState<'render' | 'all'>(hasRenderCache ? 'render' : 'all');
  const [cleaning, setCleaning] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !cleaning) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cleaning, onClose]);

  const handleConfirm = async () => {
    setCleaning(true);
    try {
      await onConfirm(mode);
      onClose();
    } finally {
      setCleaning(false);
    }
  };

  const targetBytes = mode === 'render' ? renderBytes : totalBytes;

  return (
    <div className="vs-modal-backdrop" onClick={() => !cleaning && onClose()}>
      <div className="vs-modal" style={{ width: 'min(540px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="vs-modal-hdr">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconTrash size={14} />
            清理工程缓存 · {project.projectName}
          </span>
          <button className="rv-mini" onClick={onClose} disabled={cleaning}>
            <IconX size={12} />
          </button>
        </div>

        <div className="vs-modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div
              className={`vs-preset-card ${mode === 'render' ? 'active' : ''}`}
              style={!hasRenderCache ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
              onClick={() => hasRenderCache && setMode('render')}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF' }}>
                  仅清理渲染与临时缓存（推荐）
                </div>
                <div style={{ fontSize: 11.5, color: '#888888', lineHeight: 1.45 }}>
                  删除章节 MP4 渲染缓存、导出母带、过期历史章节音频与临时包；保留当前真声预览、配音与录屏缓存及审片记录，清理后仍可直接播片。
                </div>
              </div>
              <span className="vs-budget-pill" style={{ flexShrink: 0 }}>
                {formatBytes(renderBytes)}
              </span>
            </div>

            <div
              className={`vs-preset-card ${mode === 'all' ? 'active' : ''}`}
              onClick={() => setMode('all')}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF' }}>
                  彻底清空全部缓存（含配音与预览）
                </div>
                <div style={{ fontSize: 11.5, color: '#888888', lineHeight: 1.45 }}>
                  额外清除已合成的配音 WAV 与真声预览包；保留工程 JSON、已导出的成片 MP4/SRT 与审片修改记录。
                </div>
              </div>
              <span className="vs-budget-pill" style={{ flexShrink: 0 }}>
                {formatBytes(totalBytes)}
              </span>
            </div>
          </div>

          {mode === 'all' ? (
            <div className="vs-me-banner coral" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <IconAlert size={14} />
                清空后将移除当前真声预览音频；重新打开工程后会先显示无声排版预览，可一键重新生成真声预览。
              </span>
            </div>
          ) : (
            <div style={{ fontSize: 11.5, color: '#888888', lineHeight: 1.45 }}>
              安全模式：不删工程源文件、不删已导出成片、不影响当前真声预览与审片进度。
            </div>
          )}
        </div>
        <div
          className="vs-modal-footer"
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
        >
          <span
            style={{
              fontSize: 11,
              color: '#777777',
              fontFamily: '"SF Mono", Menlo, monospace',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={project.projectDir}
          >
            {project.folderName}
          </span>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            <button className="rv-btn" onClick={onClose} disabled={cleaning}>
              取消
            </button>
            <button
              className={`rv-btn ${mode === 'all' ? 'coral' : 'amber'}`}
              style={{ padding: '6px 14px' }}
              onClick={handleConfirm}
              disabled={cleaning || targetBytes <= 0}
            >
              {cleaning
                ? '清理中…'
                : mode === 'all'
                ? `确认彻底清空 (${formatBytes(targetBytes)})`
                : `确认清理 (${formatBytes(targetBytes)})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export interface RemoveRecentModalProps {
  project: ProjectSummary;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const RemoveRecentModal: React.FC<RemoveRecentModalProps> = ({ project, onClose, onConfirm }) => {
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !removing) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [removing, onClose]);

  const handleConfirm = async () => {
    setRemoving(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="vs-modal-backdrop" onClick={() => !removing && onClose()}>
      <div className="vs-modal" style={{ width: 'min(480px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="vs-modal-hdr">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconTrash size={14} />
            移出最近工程列表
          </span>
          <button className="rv-mini" onClick={onClose} disabled={removing}>
            <IconX size={12} />
          </button>
        </div>

        <div className="vs-modal-body">
          <div style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF', lineHeight: 1.45 }}>
            确定要将「{project.projectName}」从最近打开的工程中移出吗？
          </div>
          <div
            className="vs-proj-path"
            style={{ background: '#050505', border: '1px solid #1E1E1E', borderRadius: 6, padding: '7px 9px' }}
          >
            {project.projectDir}
          </div>
          <div style={{ fontSize: 11.5, color: '#888888', lineHeight: 1.5 }}>
            仅从工程库快捷列表中隐藏，不会删除磁盘上的任何工程文件、配音缓存或导出成片；随时可再次拖入打开。
          </div>
        </div>

        <div
          className="vs-modal-footer"
          style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}
        >
          <button className="rv-btn" onClick={onClose} disabled={removing}>
            取消
          </button>
          <button
            className="rv-btn coral"
            style={{ padding: '6px 14px' }}
            onClick={handleConfirm}
            disabled={removing}
          >
            {removing ? '移出中…' : '确认移出'}
          </button>
        </div>
      </div>
    </div>
  );
};

export interface StopAllHyperframesModalProps {
  summary: HyperframesStatusResponse['summary'];
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const StopAllHyperframesModal: React.FC<StopAllHyperframesModalProps> = ({
  summary,
  onClose,
  onConfirm,
}) => {
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !stopping) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stopping, onClose]);

  const handleConfirm = async () => {
    setStopping(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setStopping(false);
    }
  };

  return (
    <div className="vs-modal-backdrop" onClick={() => !stopping && onClose()}>
      <div className="vs-modal" style={{ width: 'min(500px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="vs-modal-hdr">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconStop size={12} />
            停止全部 HyperFrames Preview ({summary.runningCount})
          </span>
          <button className="rv-mini" onClick={onClose} disabled={stopping}>
            <IconX size={12} />
          </button>
        </div>

        <div className="vs-modal-body">
          <div style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF', lineHeight: 1.45 }}>
            确定要关闭当前全部 {summary.runningCount} 个 HyperFrames Preview 后台服务吗？
          </div>
          <div
            style={{
              background: '#050505',
              border: '1px solid #1E1E1E',
              borderRadius: 6,
              padding: '9px 11px',
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
              fontSize: 11.5,
              fontFamily: '"SF Mono", Menlo, monospace',
              color: '#CCCCCC',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#888888' }}>预计释放内存</span>
              <span style={{ color: '#FFFFFF', fontWeight: 600 }}>{formatBytes(summary.totalRssBytes)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#888888' }}>待终止进程树</span>
              <span>
                共 {summary.totalProcessCount} 进程（{summary.totalNodeProcessCount} Node
                {summary.totalChromeProcessCount > 0 ? ` + ${summary.totalChromeProcessCount} Headless Chrome` : ''}）
              </span>
            </div>
          </div>
          <div style={{ fontSize: 11.5, color: '#888888', lineHeight: 1.5 }}>
            仅关闭常驻预览服务与子监控进程，不删除磁盘上的任何 HyperFrames 源码、素材或成片；后续需要优化视频开场第一幕时，可随时在工程主页一键重新启动。
          </div>
        </div>

        <div
          className="vs-modal-footer"
          style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}
        >
          <button className="rv-btn" onClick={onClose} disabled={stopping}>
            取消
          </button>
          <button
            className="rv-btn coral"
            style={{ padding: '6px 14px' }}
            onClick={handleConfirm}
            disabled={stopping}
          >
            {stopping ? '正在关闭…' : `确认停止全部 (${summary.runningCount})`}
          </button>
        </div>
      </div>
    </div>
  );
};

export interface StopAllStudiosModalProps {
  count: number;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const StopAllStudiosModal: React.FC<StopAllStudiosModalProps> = ({ count, onClose, onConfirm }) => {
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !stopping) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stopping, onClose]);

  const handleConfirm = async () => {
    setStopping(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setStopping(false);
    }
  };

  return (
    <div className="vs-modal-backdrop" onClick={() => !stopping && onClose()}>
      <div className="vs-modal" style={{ width: 'min(480px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="vs-modal-hdr">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconStop size={12} />
            停止全部旧网页预览端口 ({count})
          </span>
          <button className="rv-mini" onClick={onClose} disabled={stopping}>
            <IconX size={12} />
          </button>
        </div>

        <div className="vs-modal-body">
          <div style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF', lineHeight: 1.45 }}>
            确定要关闭后台全部 {count} 个 `localhost:3310+` 网页预览服务进程吗？
          </div>
          <div style={{ fontSize: 11.5, color: '#888888', lineHeight: 1.5 }}>
            仅释放占用的后台预览端口与进程，不删除本地磁盘上的任何工程 JSON、配音缓存或导出视频；需要时可直接在桌面工作台零端口打开任意工程。
          </div>
        </div>

        <div
          className="vs-modal-footer"
          style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}
        >
          <button className="rv-btn" onClick={onClose} disabled={stopping}>
            取消
          </button>
          <button className="rv-btn coral" style={{ padding: '6px 14px' }} onClick={handleConfirm} disabled={stopping}>
            {stopping ? '正在关闭…' : `确认停止全部 (${count})`}
          </button>
        </div>
      </div>
    </div>
  );
};
