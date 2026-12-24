import React, { useEffect, useState } from 'react';
import {
  formatBytes,
  getDesktopBridge,
  workspaceApi,
  type BgmTrackItem,
  type EditionSummary,
  type HyperframesStatusResponse,
  type JobInfo,
  type ProjectSummary,
} from './desktopBridge';
import {
  IconActivity,
  IconAlert,
  IconCheck,
  IconDiff,
  IconFileText,
  IconFilm,
  IconGrid,
  IconKeyboard,
  IconMic,
  IconStop,
  IconTrash,
  IconX,
} from './Icons';

interface ExportModalProps {
  edition: EditionSummary;
  waveformEnabled?: boolean;
  onClose: () => void;
  onJobStarted: (job: JobInfo) => void;
  onToast: (msg: string) => void;
}

type ExportPreset = 'export-4k60' | 'export-4k30' | 'export-1080p60' | 'export-1080p' | 'preview' | 'dry-preview' | 'export-srt';
type X264Preset = 'veryfast' | 'faster' | 'medium';

export const ExportModal: React.FC<ExportModalProps> = ({ edition, waveformEnabled = true, onClose, onJobStarted, onToast }) => {
  const desktop = getDesktopBridge();
  const isEnEdition = String(edition.lang || '').toLowerCase().startsWith('en') || String(edition.editionId || '').toLowerCase() === 'en';
  const defaultRuleSummary = isEnEdition
    ? '默认规则（英文版）：关闭小熊 IP · 关闭烧录字幕（仍导出 SRT）'
    : '默认规则（中文版）：开启小熊 IP · 烧录中文字幕';

  const [preset, setPreset] = useState<ExportPreset>('export-4k60');
  const [subtitlesOpt, setSubtitlesOpt] = useState<'default' | 'on' | 'off'>('default');
  const [avatarOpt, setAvatarOpt] = useState<'default' | 'on' | 'off'>('default');
  const [waveformOpt, setWaveformOpt] = useState<'default' | 'on' | 'off'>('default');
  const [bgmOpt, setBgmOpt] = useState<'default' | 'off' | 'custom'>('default');
  const [bgmTracks, setBgmTracks] = useState<BgmTrackItem[]>([]);
  const [customBgmFile, setCustomBgmFile] = useState<string>('');
  const [projBgmEnabled, setProjBgmEnabled] = useState<boolean | null>(null);
  const [crfOpt, setCrfOpt] = useState<'auto' | 17 | 21 | 23>('auto');
  const [x264Preset, setX264Preset] = useState<X264Preset>('veryfast');
  const [noQaSheet, setNoQaSheet] = useState(false);
  const [noSceneCache, setNoSceneCache] = useState(false);
  const [forceRender, setForceRender] = useState(false);
  const [hardwareEncoding, setHardwareEncoding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');

  const isVideoExport =
    preset === 'export-4k60' || preset === 'export-4k30' || preset === 'export-1080p60' || preset === 'export-1080p';

  useEffect(() => {
    let cancelled = false;
    workspaceApi
      .getBgmLibrary()
      .then((res) => {
        if (cancelled || !res.ok) return;
        const list = res.tracks || [];
        setBgmTracks(list);
        setProjBgmEnabled(Boolean(res.currentBgm?.enabled));
        if (res.currentBgm?.file) {
          setCustomBgmFile(res.currentBgm.file);
        } else if (list.length > 0) {
          setCustomBgmFile(list[0].file);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [submitting, onClose]);

  const handleRun = async () => {
    if (preset !== 'export-srt' && bgmOpt === 'custom' && !customBgmFile.trim()) {
      setErr('请选择要临时覆盖导出的 BGM 曲目，或切换为跟随工程配置 / 强制关闭');
      return;
    }
    setSubmitting(true);
    setErr('');
    try {
      const payload: Parameters<typeof workspaceApi.startJob>[0] = {
        kind: preset,
        noQaSheet,
        noSceneCache,
        forceRender,
        hardwareEncoding,
      };
      if (subtitlesOpt === 'on') payload.subtitles = true;
      else if (subtitlesOpt === 'off') payload.subtitles = false;

      if (waveformOpt === 'on') payload.waveform = true;
      else if (waveformOpt === 'off') payload.waveform = false;

      if (avatarOpt === 'on') payload.avatar = 'default';
      else if (avatarOpt === 'off') {
        payload.avatar = 'none';
        payload.noAvatar = true;
      }

      if (bgmOpt === 'off') {
        payload.noBgm = true;
        payload.bgm = false;
      } else if (bgmOpt === 'custom') {
        payload.bgm = customBgmFile.trim();
      }

      if (isVideoExport) {
        if (crfOpt !== 'auto') payload.crf = crfOpt;
        payload.x264Preset = x264Preset;
      }

      const res = await workspaceApi.startJob(payload);
      if (res.instant && res.srtPath) {
        onToast(`已导出字幕：${res.srtPath.split('/').pop()}`);
        if (desktop) {
          desktop.notify('字幕导出完成', res.srtPath, res.srtPath);
        }
        onClose();
        return;
      }
      if (res.job) {
        onJobStarted(res.job);
        onClose();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const presets: Array<{ id: ExportPreset; icon: React.ReactNode; title: string; desc: string; tag: string }> = [
    {
      id: 'export-4k60',
      icon: <IconFilm size={14} />,
      title: '4K60 终版高帧母带 MP4 + SRT',
      desc: '3840×2160 · 60fps · CRF 21 · 60帧网页录屏拆解首选（体积直降 55%）',
      tag: '60fps',
    },
    {
      id: 'export-4k30',
      icon: <IconFilm size={14} />,
      title: '4K30 终版母带 MP4 + SRT',
      desc: '3840×2160 · 30fps · CRF 21 · Remake/纪实首选，耗时与体积双减半',
      tag: '推荐',
    },
    {
      id: 'export-1080p60',
      icon: <IconDiff size={14} />,
      title: '1080p60 流畅成片 MP4 + SRT',
      desc: '1920×1080 · 60fps · CRF 21 · 兼顾高帧流畅与轻量体积',
      tag: '轻量60帧',
    },
    {
      id: 'export-1080p',
      icon: <IconDiff size={14} />,
      title: '1080p30 快速成片 MP4 + SRT',
      desc: '1920×1080 · 30fps · CRF 21 · 适合极速发群审片',
      tag: '极速',
    },
    {
      id: 'preview',
      icon: <IconMic size={14} />,
      title: '刷新真实配音与 60fps 录屏预览 (--preview)',
      desc: '仅重合成改动过的口播句，不编码 MP4，完成后自动热重载',
      tag: '增量缓存',
    },
    {
      id: 'dry-preview',
      icon: <IconGrid size={14} />,
      title: '刷新无声排版与分镜图 (--dry-preview)',
      desc: '零 TTS / 零 GPU，快速更新静帧分镜表与排版时间轴',
      tag: '秒级',
    },
    {
      id: 'export-srt',
      icon: <IconFileText size={14} />,
      title: '仅导出字幕文件 (.srt / .zh.srt)',
      desc: '从当前已对齐时间轴直接落盘，瞬间完成',
      tag: '零耗时',
    },
  ];

  return (
    <div className="vs-modal-backdrop" onClick={onClose}>
      <div className="vs-modal" onClick={(e) => e.stopPropagation()}>
        <div className="vs-modal-hdr">
          <span>
            导出与构建 · {edition.title} ({edition.editionId.toUpperCase()})
          </span>
          <button className="rv-mini" onClick={onClose}>
            <IconX size={12} />
          </button>
        </div>
        <div className="vs-modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {presets.map((p) => (
              <div
                key={p.id}
                className={`vs-preset-card ${preset === p.id ? 'active' : ''}`}
                onClick={() => setPreset(p.id)}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    {p.icon}
                    {p.title}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#888888' }}>{p.desc}</div>
                </div>
                <span className="vs-budget-pill">{p.tag}</span>
              </div>
            ))}
          </div>

          {preset !== 'export-srt' && (
            <div className="vs-me-card" style={{ gap: 10 }}>
              <div className="vs-me-card-hdr" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span>导出参数覆盖</span>
                <span style={{ fontSize: 11, fontWeight: 500, color: '#FE8A00' }}>{defaultRuleSummary}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: '#CCCCCC' }}>小熊 IP 形象 (PNGTuber)</span>
                <div className="vs-edition-pills">
                  {(['default', 'on', 'off'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={`vs-ed-pill ${avatarOpt === opt ? 'active' : ''}`}
                      onClick={() => setAvatarOpt(opt)}
                    >
                      {opt === 'default'
                        ? `默认(${isEnEdition ? '关' : '开'})`
                        : opt === 'on'
                          ? '强制显示'
                          : '强制隐藏'}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: '#CCCCCC' }}>画面烧录字幕</span>
                <div className="vs-edition-pills">
                  {(['default', 'on', 'off'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={`vs-ed-pill ${subtitlesOpt === opt ? 'active' : ''}`}
                      onClick={() => setSubtitlesOpt(opt)}
                    >
                      {opt === 'default'
                        ? `默认(${isEnEdition ? '关' : '开'})`
                        : opt === 'on'
                          ? '强制烧录'
                          : '关闭烧录'}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: '#CCCCCC' }}>右下角声纹波纹</span>
                <div className="vs-edition-pills">
                  {(['default', 'on', 'off'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={`vs-ed-pill ${waveformOpt === opt ? 'active' : ''}`}
                      onClick={() => setWaveformOpt(opt)}
                    >
                      {opt === 'default'
                        ? `跟随工程(${waveformEnabled ? '开' : '关'})`
                        : opt === 'on'
                          ? '强制显示'
                          : '强制隐藏'}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                  <span style={{ color: '#CCCCCC' }}>背景音乐 (BGM · 仅本次任务)</span>
                  <div className="vs-edition-pills">
                    {(['default', 'off', 'custom'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        className={`vs-ed-pill ${bgmOpt === opt ? 'active' : ''}`}
                        onClick={() => setBgmOpt(opt)}
                      >
                        {opt === 'default'
                          ? `跟随工程${projBgmEnabled === null ? '' : `(${projBgmEnabled ? '开' : '关'})`}`
                          : opt === 'off'
                            ? '强制关闭 (--no-bgm)'
                            : '临时指定曲目'}
                      </button>
                    ))}
                  </div>
                </div>
                {bgmOpt === 'custom' && (
                  <select
                    className="vs-select"
                    style={{ fontSize: 12, padding: '5px 8px' }}
                    value={customBgmFile}
                    onChange={(e) => setCustomBgmFile(e.target.value)}
                  >
                    <option value="">— 选择本次导出使用的曲目（不修改原工程 JSON） —</option>
                    {bgmTracks.map((t) => (
                      <option key={t.id} value={t.file}>
                        [{t.scope === 'project' ? '工程' : '全局'}] {t.fileName}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {isVideoExport && (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: '#CCCCCC' }}>视频画质 (CRF)</span>
                    <div className="vs-edition-pills">
                      {(['auto', 17, 21, 23] as const).map((val) => (
                        <button
                          key={String(val)}
                          type="button"
                          className={`vs-ed-pill ${crfOpt === val ? 'active' : ''}`}
                          onClick={() => setCrfOpt(val)}
                        >
                          {val === 'auto' ? '默认(21)' : val === 17 ? '17 母带' : val === 21 ? '21 均衡' : '23 轻量'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: '#CCCCCC' }}>编码速度 (x264)</span>
                    <div className="vs-edition-pills">
                      {(['veryfast', 'faster', 'medium'] as const).map((val) => (
                        <button
                          key={val}
                          type="button"
                          className={`vs-ed-pill ${x264Preset === val ? 'active' : ''}`}
                          onClick={() => setX264Preset(val)}
                        >
                          {val === 'veryfast' ? '极速' : val === 'faster' ? '均衡' : '高压缩'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#CCCCCC', cursor: 'pointer' }}>
                    <input type="checkbox" checked={hardwareEncoding} onChange={(e) => setHardwareEncoding(e.target.checked)} />
                    启用 Apple 硬件编码（--hardware-encoding，释放 CPU 给多核渲染）
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#CCCCCC', cursor: 'pointer' }}>
                    <input type="checkbox" checked={noQaSheet} onChange={(e) => setNoQaSheet(e.target.checked)} />
                    跳过导出后 2×3 QA 抽帧图（--no-qa-sheet）
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#CCCCCC', cursor: 'pointer' }}>
                    <input type="checkbox" checked={forceRender} onChange={(e) => setForceRender(e.target.checked)} />
                    忽略章节渲染缓存强制重渲（--force-render）
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#CCCCCC', cursor: 'pointer' }}>
                    <input type="checkbox" checked={noSceneCache} onChange={(e) => setNoSceneCache(e.target.checked)} />
                    关闭场景级增量缓存按整章渲染（--no-scene-cache）
                  </label>
                </>
              )}
            </div>
          )}

          {err && (
            <div className="vs-me-banner coral">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <IconAlert size={13} />
                {err}
              </span>
            </div>
          )}
        </div>
        <div className="vs-modal-footer">
          <div
            style={{
              fontSize: 11,
              color: '#777777',
              fontFamily: '"SF Mono", Menlo, monospace',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={edition.outDir}
          >
            输出目录：{edition.outDir}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button className="rv-btn" onClick={onClose}>
              取消
            </button>
            <button className="rv-btn amber" style={{ padding: '6px 14px' }} onClick={handleRun} disabled={submitting}>
              {submitting ? '正在启动...' : '开始执行'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface JobsDrawerProps {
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

interface CacheCleanModalProps {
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

interface RemoveRecentModalProps {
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

interface StopAllHyperframesModalProps {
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

interface PreviewRebuildBannerProps {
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

interface ClearNotesModalProps {
  noteCount: number;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const ClearNotesModal: React.FC<ClearNotesModalProps> = ({ noteCount, onClose, onConfirm }) => {
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !clearing) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearing, onClose]);

  const handleConfirm = async () => {
    setClearing(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="vs-modal-backdrop" onClick={() => !clearing && onClose()}>
      <div className="vs-modal" style={{ width: 'min(460px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="vs-modal-hdr">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconTrash size={14} />
            清空审片修改单
          </span>
          <button className="rv-mini" onClick={onClose} disabled={clearing}>
            <IconX size={12} />
          </button>
        </div>

        <div className="vs-modal-body">
          <div style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF', lineHeight: 1.45 }}>
            确定要清空当前全部 {noteCount} 条审片修改批注吗？
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.55 }}>
            将清空本轮修改意见列表并同步更新工作区 <code>review_notes.md</code>；不会删除已勾选的「验收通过」进度、不会修改工程源文件或已导出的成片。
          </div>
        </div>

        <div
          className="vs-modal-footer"
          style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}
        >
          <button className="rv-btn" onClick={onClose} disabled={clearing}>
            取消
          </button>
          <button
            className="rv-btn coral"
            style={{ padding: '6px 14px' }}
            onClick={handleConfirm}
            disabled={clearing}
          >
            {clearing ? '清空中…' : `确认清空 (${noteCount} 条)`}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ShortcutHelpModalProps {
  wsMode: boolean;
  hasReviewText: boolean;
  onClose: () => void;
}

export const ShortcutHelpModal: React.FC<ShortcutHelpModalProps> = ({ wsMode, hasReviewText, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="vs-modal-backdrop" onClick={onClose}>
      <div className="vs-modal" style={{ width: 'min(620px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="vs-modal-hdr">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconKeyboard size={14} />
            键盘快捷键速查
          </span>
          <button className="rv-mini" onClick={onClose}>
            <IconX size={12} />
          </button>
        </div>

        <div className="vs-modal-body">
          <div className="vs-shortcut-grid">
            <div className="vs-shortcut-sec">
              <div className="vs-shortcut-sec-title">播控与帧步进</div>
              <div className="vs-shortcut-row">
                <span>播放 / 暂停</span>
                <span className="vs-kbd">Space / K</span>
              </div>
              <div className="vs-shortcut-row">
                <span>快进播片 / 提速</span>
                <span className="vs-kbd">L</span>
              </div>
              <div className="vs-shortcut-row">
                <span>后退 2 秒</span>
                <span className="vs-kbd">J</span>
              </div>
              <div className="vs-shortcut-row">
                <span>上一幕 / 下一幕</span>
                <span className="vs-kbd">[ / ]</span>
              </div>
              <div className="vs-shortcut-row">
                <span>步进 ±0.5 秒</span>
                <span className="vs-kbd">← / →</span>
              </div>
              <div className="vs-shortcut-row">
                <span>精准逐帧 ±1 帧</span>
                <span className="vs-kbd">Shift + ← / →</span>
              </div>
              <div className="vs-shortcut-row">
                <span>静音切换</span>
                <span className="vs-kbd">M</span>
              </div>
            </div>

            <div className="vs-shortcut-sec">
              <div className="vs-shortcut-sec-title">审片标注与画布</div>
              <div className="vs-shortcut-row">
                <span>标记当前幕验收通过</span>
                <span className="vs-kbd">Shift + A</span>
              </div>
              <div className="vs-shortcut-row">
                <span>暂停并标注当前句修改</span>
                <span className="vs-kbd">Shift + M</span>
              </div>
              <div className="vs-shortcut-row">
                <span>复制当前句定位</span>
                <span className="vs-kbd">Shift + C</span>
              </div>
              <div className="vs-shortcut-row">
                <span>{hasReviewText ? '切换双语/原文/中文/无字幕' : '切换预览字幕开关'}</span>
                <span className="vs-kbd">Shift + T</span>
              </div>
              <div className="vs-shortcut-row">
                <span>确认批注并回到播片</span>
                <span className="vs-kbd">Enter / Esc</span>
              </div>
              <div className="vs-shortcut-row">
                <span>显示 / 隐藏本速查表</span>
                <span className="vs-kbd">?</span>
              </div>
            </div>

            {wsMode && (
              <div className="vs-shortcut-sec" style={{ gridColumn: '1 / -1' }}>
                <div className="vs-shortcut-sec-title">macOS 桌面工作台</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px 16px' }}>
                  <div className="vs-shortcut-row">
                    <span>打开工程文件夹</span>
                    <span className="vs-kbd">⌘ O</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>返回工程库 (Hub)</span>
                    <span className="vs-kbd">⇧ ⌘ O</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>导出 MP4 / 刷新预览</span>
                    <span className="vs-kbd">⌘ E</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>后台任务日志抽屉</span>
                    <span className="vs-kbd">⌘ J</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>打开工程目录 (Finder)</span>
                    <span className="vs-kbd">⇧ ⌘ F</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>打开发布指导 HTML</span>
                    <span className="vs-kbd">⇧ ⌘ P</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>切换高级微剪面板</span>
                    <span className="vs-kbd">⌘ \</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>全片 / 变更 / 分镜 / 多轨时间线</span>
                    <span className="vs-kbd">⌘ 1 / 2 / 3 / 4</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>多轨：素材库 / 磁吸 / 适配全片</span>
                    <span className="vs-kbd">B / N / ⇧Z</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>多轨：时间线缩放</span>
                    <span className="vs-kbd">= / - / ⌘滚轮</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div
          className="vs-modal-footer"
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <span style={{ fontSize: 11, color: 'var(--dim)' }}>提示：双击左右分栏分隔线可重置 55 / 45 比例</span>
          <button className="rv-btn" onClick={onClose}>
            关闭 (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
