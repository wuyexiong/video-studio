import React, { useCallback, useEffect, useState } from 'react';
import {
  formatBytes,
  getDesktopBridge,
  workspaceApi,
  type LiveStudioEntry,
  type ProjectSummary,
  type WorkspaceEnvironment,
} from './desktopBridge';
import {
  IconAlert,
  IconArrowLeft,
  IconBrandMark,
  IconCheck,
  IconFilm,
  IconFolder,
  IconRefresh,
  IconStop,
  IconTrash,
  IconX,
} from './Icons';
import { formatTimecode } from './timelineIndex';
import { CacheCleanModal, RemoveRecentModal } from './ExportAndJobsModal';

interface ProjectHubProps {
  recentProjects: ProjectSummary[];
  environment: WorkspaceEnvironment | null;
  hasActiveProject: boolean;
  onOpenProject: (targetPath: string, editionId?: string) => Promise<void>;
  onReturnToActive: () => void;
  onRefreshStatus: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const ProjectHub: React.FC<ProjectHubProps> = ({
  recentProjects,
  environment,
  hasActiveProject,
  onOpenProject,
  onReturnToActive,
  onRefreshStatus,
  onToast,
}) => {
  const desktop = getDesktopBridge();
  const [dragging, setDragging] = useState(false);
  const [openingPath, setOpeningPath] = useState('');
  const [manualPath, setManualPath] = useState('');
  const [showManualInput, setShowManualInput] = useState(!desktop);
  const [liveStudios, setLiveStudios] = useState<LiveStudioEntry[]>([]);
  const [liveExpanded, setLiveExpanded] = useState(false);
  const [stoppingPort, setStoppingPort] = useState<number | 'all' | null>(null);
  const [cleanTarget, setCleanTarget] = useState<ProjectSummary | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ProjectSummary | null>(null);
  const [errMsg, setErrMsg] = useState('');

  const loadLiveStudios = useCallback(async () => {
    try {
      const res = await workspaceApi.getLiveStudios();
      if (res.ok) setLiveStudios(res.studios || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void onRefreshStatus();
    loadLiveStudios();
    const timer = window.setInterval(loadLiveStudios, 4000);
    return () => window.clearInterval(timer);
  }, [loadLiveStudios, onRefreshStatus]);

  const triggerOpen = useCallback(
    async (targetPath: string, editionId?: string) => {
      if (!targetPath.trim()) return;
      setErrMsg('');
      setOpeningPath(targetPath);
      try {
        await onOpenProject(targetPath.trim(), editionId);
      } catch (err) {
        setErrMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setOpeningPath('');
      }
    },
    [onOpenProject]
  );

  const handleBrowse = useCallback(async () => {
    if (desktop) {
      const picked = await desktop.openProjectDialog();
      if (picked) await triggerOpen(picked);
      return;
    }
    setShowManualInput(true);
  }, [desktop, triggerOpen]);

  const handleDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setDragging(false);
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length === 0) return;
      const first = files[0];
      const absPath =
        (desktop?.getPathForFile && desktop.getPathForFile(first)) ||
        ((first as unknown as { path?: string }).path || '');
      if (!absPath) {
        setErrMsg('未能读取拖入目录的本机路径，请点击「选择工程文件夹」打开。');
        return;
      }
      await triggerOpen(absPath);
    },
    [desktop, triggerOpen]
  );

  const handleConfirmCleanCache = useCallback(
    async (proj: ProjectSummary, mode: 'render' | 'all') => {
      try {
        const res = await workspaceApi.cleanCache(proj.projectDir, mode);
        onToast(
          mode === 'all'
            ? `已彻底清空 ${formatBytes(res.reclaimedBytes)} 缓存（打开工程后可一键重新生成真声预览）`
            : `已释放 ${formatBytes(res.reclaimedBytes)} 渲染缓存（保留真声预览与配音）`
        );
        await onRefreshStatus();
      } catch (err) {
        onToast(`清理失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [onRefreshStatus, onToast]
  );

  const handleConfirmRemoveRecent = useCallback(
    async (proj: ProjectSummary) => {
      try {
        await workspaceApi.removeRecent(proj.projectDir);
        onToast(`已从最近工程移出「${proj.projectName}」（磁盘文件未删除）`);
        await onRefreshStatus();
      } catch (err) {
        onToast(`移出失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [onRefreshStatus, onToast]
  );

  const handleStopStudios = useCallback(
    async (opts: { port?: number; all?: boolean }) => {
      setStoppingPort(opts.all ? 'all' : opts.port ?? null);
      try {
        const res = await workspaceApi.stopLiveStudios(opts);
        if (res.ok) {
          setLiveStudios(res.remaining || []);
          const cnt = res.stoppedPorts?.length || 0;
          onToast(opts.all ? `已停止全部 ${cnt} 个旧网页预览端口` : `已关闭端口 :${opts.port}`);
        }
      } catch (err) {
        onToast(`停止失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setStoppingPort(null);
      }
    },
    [onToast]
  );

  const validStudios = liveStudios.filter((s) => Boolean(s.projectDir && s.projectDir.trim()));
  const orphanCount = liveStudios.length - validStudios.length;
  const visibleStudios = liveExpanded ? validStudios : validStudios.slice(0, 6);

  return (
    <div className="vs-hub">
      <header className="vs-hub-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <IconBrandMark size={16} />
          <span style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: '-0.02em', color: '#FFFFFF' }}>
            Video Studio
          </span>
          <span
            style={{
              fontSize: 10.5,
              color: '#888888',
              background: '#0A0A0A',
              border: '1px solid #222222',
              borderRadius: 5,
              padding: '2px 7px',
              fontFamily: '"SF Mono", Menlo, monospace',
            }}
          >
            Director Screening Room
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {hasActiveProject && (
            <button className="rv-btn" onClick={onReturnToActive}>
              <IconArrowLeft size={13} />
              返回当前工程
            </button>
          )}
          <button className="rv-btn amber" onClick={handleBrowse} disabled={Boolean(openingPath)}>
            <IconFolder size={13} />
            打开工程 (⌘O)
          </button>
        </div>
      </header>

      <main className="vs-hub-body">
        {/* Dropzone Hero */}
        <div
          className={`vs-dropzone ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: '#FFFFFF', letterSpacing: '-0.01em' }}>
              {openingPath ? `正在加载工程：${openingPath}` : '拖入工程文件夹或 video_project.json 直接开片'}
            </div>
            <div style={{ fontSize: 12.5, color: '#888888' }}>
              默认纯只读安全阅片，零误改风险；自动识别中英文双版本（EN / ZH），标完批注一键发给 Agent 修改并自动热重载。
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <button className="rv-btn amber" style={{ padding: '7px 14px', fontSize: 12.5 }} onClick={handleBrowse}>
              <IconFolder size={14} />
              选择工程文件夹
            </button>
            <button
              className="rv-btn"
              style={{ padding: '7px 11px' }}
              onClick={() => setShowManualInput((v) => !v)}
              title="直接粘贴本机绝对路径打开"
            >
              路径直达
            </button>
          </div>
        </div>

        {showManualInput && (
          <form
            style={{ display: 'flex', gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              triggerOpen(manualPath);
            }}
          >
            <input
              className="vs-input"
              placeholder="~/videos/my-project 或 ./video_project_en.json"
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
            />
            <button className="rv-btn amber" type="submit" disabled={!manualPath.trim() || Boolean(openingPath)}>
              打开
            </button>
          </form>
        )}

        {errMsg && (
          <div className="vs-me-banner coral">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconAlert size={14} />
              {errMsg}
            </span>
            <button className="rv-mini" onClick={() => setErrMsg('')}>
              <IconX size={12} />
            </button>
          </div>
        )}

        {/* 1. Recent Projects Grid (FIRST — Cover Image priority + Full Uncropped Path) */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="vs-hub-section-title">
            <span>最近打开的工程 ({recentProjects.length})</span>
            <button className="rv-mini" onClick={onRefreshStatus}>
              <IconRefresh size={12} />
              刷新状态
            </button>
          </div>

          {recentProjects.length === 0 ? (
            <div
              className="vs-me-card"
              style={{ alignItems: 'center', padding: '40px 20px', color: '#888888', gap: 10 }}
            >
              <IconFilm size={24} />
              <div style={{ fontSize: 13.5, fontWeight: 600, color: '#EDEDED' }}>还没有打开过的视频工程</div>
              <div style={{ fontSize: 12 }}>
                点击上方「选择工程文件夹」，或直接把包含 <code>video_project.json</code> 的目录拖进窗口即可开始阅片。
              </div>
            </div>
          ) : (
            <div className="vs-hub-grid">
              {recentProjects.map((proj) => {
                const thumbEd =
                  proj.editions.find((e) => e.hasCover) ||
                  proj.editions.find((e) => Boolean(e.coverPath || e.hasStoryboard)) ||
                  proj.editions[0];
                const hasThumb = Boolean(thumbEd?.coverPath || thumbEd?.hasStoryboard);
                const thumbUrl = hasThumb
                  ? `/api/workspace/thumb?dir=${encodeURIComponent(proj.projectDir)}&edition=${encodeURIComponent(
                      thumbEd.editionId
                    )}&t=${Math.floor(proj.updatedAt)}`
                  : '';
                const kindLabel =
                  thumbEd?.thumbKind === 'cover'
                    ? '封面'
                    : thumbEd?.thumbKind === 'qa'
                    ? '抽帧'
                    : thumbEd?.thumbKind === 'storyboard'
                    ? '分镜'
                    : '';

                return (
                  <div
                    key={proj.projectDir}
                    className="vs-proj-card"
                    onClick={() => triggerOpen(proj.projectDir, proj.lastEditionId || proj.defaultEditionId)}
                  >
                    <div className="vs-proj-thumb">
                      {thumbUrl ? (
                        <>
                          <img src={thumbUrl} alt={proj.projectName} />
                          {kindLabel && (
                            <span className={`vs-thumb-badge ${thumbEd?.thumbKind === 'cover' ? 'cover' : ''}`}>
                              {kindLabel}
                            </span>
                          )}
                        </>
                      ) : (
                        <div className="vs-proj-thumb-fallback">
                          <IconFilm size={20} />
                          <span>{proj.folderName}</span>
                        </div>
                      )}
                    </div>
                    <div className="vs-proj-card-body">
                      <div className="vs-proj-title" title={proj.projectName}>
                        {proj.projectName}
                      </div>
                      <div className="vs-proj-path" title={proj.projectDir}>
                        {proj.projectDir}
                      </div>

                      <div className="vs-ed-row">
                        {proj.editions.map((ed) => (
                          <button
                            key={ed.editionId}
                            className="vs-ed-chip"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerOpen(proj.projectDir, ed.editionId);
                            }}
                            title={`直接打开 ${ed.label} (${ed.projectFileName})`}
                          >
                            <span style={{ color: '#FFFFFF', fontWeight: 700 }}>{ed.editionId.toUpperCase()}</span>
                            <span>{ed.durationSec > 0 ? formatTimecode(ed.durationSec) : `${ed.sceneCount}幕`}</span>
                            {!ed.hasPreviewBundle ? (
                              <span style={{ color: '#777777' }}>· 待预览</span>
                            ) : ed.previewMode === 'dry-preview' ? (
                              <span style={{ color: '#888888' }}>· 无声</span>
                            ) : null}
                            {ed.approvedCount > 0 && (
                              <span style={{ color: 'var(--emerald-text)', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                                <IconCheck size={11} />
                                {ed.approvedCount}/{ed.enabledSceneCount}
                              </span>
                            )}
                            {ed.noteCount > 0 && <span style={{ color: 'var(--coral-text)' }}>· {ed.noteCount}待改</span>}
                            {ed.hasMasterMp4 && <span style={{ color: 'var(--emerald-text)' }}>MP4</span>}
                          </button>
                        ))}
                      </div>

                      <div className="vs-proj-footer">
                        <span>缓存 {formatBytes(proj.totalCacheBytes)}</span>
                        <div style={{ display: 'flex', gap: 5 }}>
                          {desktop && (
                            <button
                              className="rv-mini"
                              onClick={(e) => {
                                e.stopPropagation();
                                desktop.revealInFinder(proj.projectDir);
                              }}
                              title="在 Finder 中显示工程目录"
                            >
                              Finder
                            </button>
                          )}
                          {proj.totalCacheBytes > 0 && (
                            <button
                              className="rv-mini"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCleanTarget(proj);
                              }}
                              title="选择清理渲染缓存或彻底清空缓存（需二次确认）"
                            >
                              清缓存
                            </button>
                          )}
                          <button
                            className="rv-mini"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRemoveTarget(proj);
                            }}
                            title="从最近列表中移出（需二次确认，不删本地文件）"
                          >
                            <IconX size={11} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 2. Agent Background Preview Servers (BELOW Recent Projects + One-Click Stop All) */}
        {liveStudios.length > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="vs-hub-section-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <span className="rv-live-dot" />
                Agent 后台运行中的网页预览端口 ({liveStudios.length}
                {orphanCount > 0 ? `，含 ${orphanCount} 个无路径旧端口` : ''})
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {validStudios.length > 6 && (
                  <button className="rv-mini" onClick={() => setLiveExpanded((v) => !v)}>
                    {liveExpanded ? '收起' : `展开全部 (${validStudios.length})`}
                  </button>
                )}
                <button
                  className="rv-mini"
                  style={{ color: 'var(--coral-text)', borderColor: 'rgba(229, 72, 77, 0.35)' }}
                  disabled={stoppingPort !== null}
                  onClick={() => handleStopStudios({ all: true })}
                  title="关闭后台全部旧的 localhost:3310+ 网页预览服务进程（不删任何工程文件）"
                >
                  <IconTrash size={11} />
                  {stoppingPort === 'all' ? '正在关闭…' : `停止全部旧端口 (${liveStudios.length})`}
                </button>
              </div>
            </div>

            {validStudios.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 8 }}>
                {visibleStudios.map((st) => (
                  <div
                    key={`${st.port}_${st.slug}`}
                    className="vs-me-card"
                    style={{
                      padding: '9px 12px',
                      gap: 5,
                      cursor: 'pointer',
                    }}
                    onClick={() => triggerOpen(st.projectDir)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: 12.5,
                          color: '#EDEDED',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                        title={st.projectTitle || st.slug}
                      >
                        <span className="rv-live-dot" style={{ marginRight: 7 }} />
                        {st.projectTitle || st.slug}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                        <span style={{ fontSize: 11, color: '#888888', fontFamily: '"SF Mono", Menlo, monospace' }}>
                          :{st.port}
                        </span>
                        <button
                          className="rv-mini"
                          style={{ color: 'var(--coral-text)' }}
                          disabled={stoppingPort !== null}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleStopStudios({ port: st.port });
                          }}
                          title={`停止端口 :${st.port} 的后台网页预览服务`}
                        >
                          <IconStop size={10} />
                        </button>
                      </div>
                    </div>
                    <div className="vs-live-path">{st.projectDir}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Environment Health Bar */}
        {environment && (
          <footer
            style={{
              marginTop: 'auto',
              paddingTop: 14,
              borderTop: '1px solid #1C1C1C',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              fontSize: 11,
              color: '#666666',
              fontFamily: '"SF Mono", Menlo, monospace',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
              <span style={{ color: '#888888', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span className="rv-live-dot" /> Python
              </span>
              <span
                style={{
                  color: environment.nodeReady === false ? 'var(--coral-text)' : '#888888',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
                title={environment.nodeBin || 'node'}
              >
                <span
                  className="rv-live-dot"
                  style={{ background: environment.nodeReady === false ? 'var(--coral)' : 'var(--emerald)' }}
                />
                Node
              </span>
              <span style={{ color: environment.ffmpegReady ? '#888888' : 'var(--coral-text)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span className="rv-live-dot" style={{ background: environment.ffmpegReady ? 'var(--emerald)' : 'var(--coral)' }} />
                FFmpeg
              </span>
              <span style={{ color: environment.chromeReady ? '#888888' : 'var(--coral-text)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span className="rv-live-dot" style={{ background: environment.chromeReady ? 'var(--emerald)' : 'var(--coral)' }} />
                Chrome
              </span>
              <span style={{ color: '#888888', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span className="rv-live-dot" style={{ background: environment.mlxDaemonOnline ? 'var(--emerald)' : '#444444' }} />
                MLX {environment.mlxDaemonOnline ? '在线' : '按需启动'}
              </span>
            </div>
            <span title={environment.skillRoot}>{environment.skillRoot}</span>
          </footer>
        )}
      </main>
      {cleanTarget && (
        <CacheCleanModal
          project={cleanTarget}
          onClose={() => setCleanTarget(null)}
          onConfirm={(mode) => handleConfirmCleanCache(cleanTarget, mode)}
        />
      )}
      {removeTarget && (
        <RemoveRecentModal
          project={removeTarget}
          onClose={() => setRemoveTarget(null)}
          onConfirm={() => handleConfirmRemoveRecent(removeTarget)}
        />
      )}
    </div>
  );
};
