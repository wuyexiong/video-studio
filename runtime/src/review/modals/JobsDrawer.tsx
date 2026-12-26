import React, { useEffect, useState } from 'react';
import { getDesktopBridge, type JobInfo } from '../desktopBridge';
import { IconActivity, IconAlert, IconCheck, IconStop } from '../Icons';

export interface JobsDrawerProps {
  jobs: JobInfo[];
  logsByJob: Record<string, string[]>;
  onClose: () => void;
  onCancelJob: (jobId: string) => void;
}

export const JobsDrawer: React.FC<JobsDrawerProps> = ({ jobs, logsByJob, onClose, onCancelJob }) => {
  const desktop = getDesktopBridge();
  const [expandedJobId, setExpandedJobId] = useState<string>(jobs[0]?.id || '');
  const latestJobId = jobs[0]?.id || '';
  useEffect(() => {
    if (latestJobId && jobs[0]?.status === 'running') {
      setExpandedJobId(latestJobId);
    }
  }, [latestJobId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="vs-jobs-drawer">
      <div className="vs-modal-hdr" style={{ padding: '10px 14px', fontSize: 12.5 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
          <IconActivity size={13} />
          后台构建与导出任务 ({jobs.length})
        </span>
        <button className="rv-mini" onClick={onClose}>
          收起
        </button>
      </div>
      <div style={{ padding: 10, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {jobs.length === 0 ? (
          <div style={{ fontSize: 12, color: '#777777', padding: 14, textAlign: 'center' }}>暂无后台任务</div>
        ) : (
          jobs.map((job) => {
            const isOpen = expandedJobId === job.id;
            const logs = logsByJob[job.id] || job.logs || [];
            return (
              <div key={job.id} className="vs-me-card" style={{ gap: 6, padding: '9px 11px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: '#EDEDED',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {job.status === 'running' ? (
                      <span className="rv-live-dot" style={{ background: '#FFFFFF' }} />
                    ) : job.status === 'done' ? (
                      <span style={{ color: 'var(--emerald-text)', display: 'inline-flex' }}>
                        <IconCheck size={13} />
                      </span>
                    ) : job.status === 'cancelled' ? (
                      <span style={{ color: '#888888', display: 'inline-flex' }}>
                        <IconStop size={11} />
                      </span>
                    ) : (
                      <span style={{ color: 'var(--coral-text)', display: 'inline-flex' }}>
                        <IconAlert size={13} />
                      </span>
                    )}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{job.label}</span>
                  </span>
                  <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                    {job.status === 'running' && (
                      <button className="rv-mini" style={{ color: 'var(--coral-text)' }} onClick={() => onCancelJob(job.id)}>
                        停止
                      </button>
                    )}
                    {job.status === 'done' && job.outputPath && desktop && (
                      <button className="rv-mini ok" onClick={() => desktop.revealInFinder(job.outputPath!)}>
                        Finder
                      </button>
                    )}
                    <button className="rv-mini" onClick={() => setExpandedJobId(isOpen ? '' : job.id)}>
                      {isOpen ? '隐藏日志' : '日志'}
                    </button>
                  </div>
                </div>
                <div className="vs-prog-bar">
                  <div
                    className={`vs-prog-fill ${job.status === 'done' ? 'done' : job.status === 'error' ? 'error' : ''}`}
                    style={{ width: `${Math.max(4, Math.min(100, job.progress))}%` }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#888888' }}>
                  <span>{job.stage}</span>
                  <span style={{ fontFamily: '"SF Mono", Menlo, monospace' }}>{job.progress}%</span>
                </div>
                {isOpen && (
                  <pre className="vs-job-log">
                    {logs.length > 0 ? logs.slice(-80).join('\n') : job.error || '(等待日志输出...)'}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
