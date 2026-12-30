import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatBytes,
  getDesktopBridge,
  workspaceApi,
  type HyperframesPreviewEntry,
  type HyperframesStatusResponse,
  type LiveStudioEntry,
  type ProjectSummary,
  type WorkspaceEnvironment,
} from './desktopBridge';
import {
  IconAlert,
  IconArrowLeft,
  IconBrandMark,
  IconCheck,
  IconExternalLink,
  IconFilm,
  IconFolder,
  IconPlay,
  IconRefresh,
  IconStop,
  IconTrash,
  IconX,
} from './Icons';
import { formatTimecode } from './timelineIndex';
import { CacheCleanModal, RemoveRecentModal, StopAllHyperframesModal, StopAllStudiosModal } from './ExportAndJobsModal';

function compactHfLabel(name: string): string {
  const cleaned = name.replace(/^(?:hyperframes|hf)[_-]+/i, '');
  return cleaned || name;
}

interface ProjectHubProps {
  recentProjects: ProjectSummary[];
  environment: WorkspaceEnvironment | null;
  hasActiveProject: boolean;
  onOpenProject: (targetPath: string, editionId?: string) => Promise<void>;
  onReturnToActive: () => void;
  onRefreshStatus: () => Promise<void>;
  onActiveProjectCacheCleaned?: (projectDir: string, closedActive: boolean) => Promise<void>;
  onToast: (msg: string) => void;
}

export const ProjectHub: React.FC<ProjectHubProps> = ({
  recentProjects,
  environment,
  hasActiveProject,
  onOpenProject,
  onReturnToActive,
  onRefreshStatus,
  onActiveProjectCacheCleaned,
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
  const [hfStatus, setHfStatus] = useState<HyperframesStatusResponse | null>(null);
  const [hfRunningExpanded, setHfRunningExpanded] = useState(false);
  const [hfStoppedExpanded, setHfStoppedExpanded] = useState(false);
  const [hfBusyKey, setHfBusyKey] = useState('');
  const [hfStoppingAll, setHfStoppingAll] = useState(false);
  const [showStopAllHfModal, setShowStopAllHfModal] = useState(false);
  const [showStopAllStudiosModal, setShowStopAllStudiosModal] = useState(false);
  const [cleanTarget, setCleanTarget] = useState<ProjectSummary | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ProjectSummary | null>(null);
  const [unloadingMlx, setUnloadingMlx] = useState(false);
  const [unloadingTts, setUnloadingTts] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const hfPollInFlightRef = useRef(false);

  const loadLiveStudios = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const res = await workspaceApi.getLiveStudios();
      if (res.ok) setLiveStudios(res.studios || []);
    } catch {
      // ignore
    }
  }, []);

  const loadHyperframes = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (hfPollInFlightRef.current) return;
    hfPollInFlightRef.current = true;
    try {
      const res = await workspaceApi.getHyperframes();
      if (res.ok) setHfStatus(res);
    } catch {
      // ignore
    } finally {
      hfPollInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    void onRefreshStatus();
    loadLiveStudios();
    loadHyperframes();
    const timer = window.setInterval(() => {
      loadLiveStudios();
      loadHyperframes();
    }, 4000);
    const onVis = () => {
      if (!document.hidden) {
        loadLiveStudios();
        loadHyperframes();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [loadHyperframes, loadLiveStudios, onRefreshStatus]);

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
        if (onActiveProjectCacheCleaned) {
          await onActiveProjectCacheCleaned(proj.projectDir, Boolean(res.closedActiveProject));
        }
      } catch (err) {
        onToast(`清理失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [onActiveProjectCacheCleaned, onRefreshStatus, onToast]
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

  const handleUnloadMlx = useCallback(async () => {
    setUnloadingMlx(true);
    try {
      const res = await workspaceApi.unloadMlx();
      const cnt = res.unloaded?.length || 0;
      onToast(cnt > 0 ? `已释放 ${cnt} 个 MLX 音频模型显存` : 'MLX 模型已处于空闲卸载状态');
      await onRefreshStatus();
    } catch (err) {
      onToast(`释放 MLX 显存失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUnloadingMlx(false);
    }
  }, [onRefreshStatus, onToast]);

  const handleUnloadTts = useCallback(async () => {
    setUnloadingTts(true);
    try {
      const res = await workspaceApi.unloadTts();
      if (res.action === 'stopped') {
        onToast('已停止空闲 TTS 服务释放统一内存（下次配音会自动重新启动）');
      } else if (res.action === 'unloaded') {
        const freed = res.rssBefore && res.rssBefore > 0 ? `（原占 ${formatBytes(res.rssBefore)}）` : '';
        onToast(`已释放 TTS 模型显存${freed}，下次配音会自动按需重载`);
      } else {
        onToast('TTS 服务已处于待机或空载状态');
      }
      await onRefreshStatus();
    } catch (err) {
      onToast(`释放 TTS 显存失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUnloadingTts(false);
    }
  }, [onRefreshStatus, onToast]);

  const handleStopHyperframes = useCallback(
    async (opts: { pid?: number; port?: number; projectDir?: string; label?: string }) => {
      const busyKey = opts.projectDir || String(opts.pid || opts.port || '');
      setHfBusyKey(busyKey);
      try {
        const res = await workspaceApi.stopHyperframes({
          pid: opts.pid,
          port: opts.port,
          projectDir: opts.projectDir,
        });
        if (res.status?.ok) setHfStatus(res.status);
        const stoppedName = opts.label || res.stopped?.[0]?.projectName || 'HyperFrames Preview';
        const freed = res.reclaimedBytes > 0 ? `，释放 ${formatBytes(res.reclaimedBytes)}` : '';
        onToast(`已关闭 ${stoppedName}${freed}（随时可按需重启）`);
      } catch (err) {
        onToast(`停止 HyperFrames 失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setHfBusyKey('');
      }
    },
    [onToast]
  );

  const handleConfirmStopAllHyperframes = useCallback(async () => {
    setHfStoppingAll(true);
    try {
      const res = await workspaceApi.stopHyperframes({ all: true });
      if (res.status?.ok) setHfStatus(res.status);
      const cnt = res.stopped?.length || 0;
      const freed = res.reclaimedBytes > 0 ? `，释放 ${formatBytes(res.reclaimedBytes)}` : '';
      onToast(`已关闭全部 ${cnt} 个 HyperFrames Preview${freed}`);
    } catch (err) {
      onToast(`批量停止 HyperFrames 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setHfStoppingAll(false);
    }
  }, [onToast]);

  const handleStartHyperframes = useCallback(
    async (projectDir: string, label?: string) => {
      setHfBusyKey(projectDir);
      try {
        const res = await workspaceApi.startHyperframes(projectDir, false);
        if (res.status?.ok) setHfStatus(res.status);
        const name = label || res.started?.projectName || 'HyperFrames';
        const portTag = res.started?.port ? ` (:${res.started.port})` : '';
        onToast(res.started?.reused ? `${name} 已在运行${portTag}` : `已启动 ${name}${portTag}，点击即可在浏览器打开`);
      } catch (err) {
        onToast(`启动 HyperFrames 失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setHfBusyKey('');
      }
    },
    [onToast]
  );

  const handleOpenHyperframes = useCallback(
    async (item: HyperframesPreviewEntry) => {
      try {
        const res = await workspaceApi.openHyperframes({ port: item.port, projectDir: item.projectDir });
        if (res.ok) {
          onToast(`已在浏览器打开 ${item.projectName} (:${item.port})`);
        }
      } catch (err) {
        onToast(`打开 HyperFrames 失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [onToast]
  );

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([onRefreshStatus(), loadLiveStudios(), loadHyperframes()]);
  }, [loadHyperframes, loadLiveStudios, onRefreshStatus]);

  const validStudios = liveStudios.filter((s) => Boolean(s.projectDir && s.projectDir.trim()));
  const orphanCount = liveStudios.length - validStudios.length;
  const visibleStudios = liveExpanded ? validStudios : validStudios.slice(0, 6);

  const hfRunning = hfStatus?.running || [];
  const hfStopped = hfStatus?.stopped || [];
  const hfSummary = hfStatus?.summary || {
    runningCount: 0,
    totalProcessCount: 0,
    totalNodeProcessCount: 0,
    totalChromeProcessCount: 0,
    totalRssBytes: 0,
    totalNodeRssBytes: 0,
    totalChromeRssBytes: 0,
    stoppedCount: 0,
  };
  const visibleHfRunning = hfRunningExpanded ? hfRunning : hfRunning.slice(0, 6);

  const liveHfByDir = useMemo(() => {
    const m = new Map<string, HyperframesPreviewEntry>();
    for (const it of hfRunning) {
      if (it.projectDir && !m.has(it.projectDir)) m.set(it.projectDir, it);
    }
    return m;
  }, [hfRunning]);

  const liveHfByParent = useMemo(() => {
    const m = new Map<string, HyperframesPreviewEntry[]>();
    for (const it of hfRunning) {
      if (it.parentProjectDir) {
        const arr = m.get(it.parentProjectDir) || [];
        arr.push(it);
        m.set(it.parentProjectDir, arr);
      }
    }
    return m;
  }, [hfRunning]);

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
            <button
              className="rv-btn secondary-strong"
              style={{ padding: '7px 14px', fontSize: 12.5 }}
              onClick={handleBrowse}
              disabled={Boolean(openingPath)}
            >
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
            <button className="rv-btn secondary-strong" type="submit" disabled={!manualPath.trim() || Boolean(openingPath)}>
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
            <button className="rv-mini" onClick={handleRefreshAll}>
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
                const cardHfMap = new Map<string, { projectDir: string; projectName: string }>();
                for (const d of proj.hyperframesDirs || []) {
                  cardHfMap.set(d.projectDir, d);
                }
                for (const liveIt of liveHfByParent.get(proj.projectDir) || []) {
                  if (liveIt.projectDir && !cardHfMap.has(liveIt.projectDir)) {
                    cardHfMap.set(liveIt.projectDir, {
                      projectDir: liveIt.projectDir,
                      projectName: liveIt.projectName,
                    });
                  }
                }
                const cardHfItems = Array.from(cardHfMap.values());

                return (
                  <div
                    key={proj.projectDir}
                    className="vs-proj-card"
                    onClick={() => triggerOpen(proj.projectDir, proj.lastEditionId || proj.defaultEditionId)}
                  >
                    <div className="vs-proj-thumb">
                      {thumbUrl ? (
                        <>
                          <img src={thumbUrl} alt={proj.projectName} loading="lazy" decoding="async" />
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
                      <div
                        className="vs-proj-path"
                        title={`点击复制完整路径：${proj.projectDir}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (navigator.clipboard && window.isSecureContext) {
                            navigator.clipboard.writeText(proj.projectDir).catch(() => {});
                          }
                          onToast(`已复制工程路径：${proj.folderName}`);
                        }}
                      >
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

                      {cardHfItems.length > 0 && (
                        <div className="vs-hf-card-row" onClick={(e) => e.stopPropagation()}>
                          {cardHfItems.map((hf) => {
                            const live = liveHfByDir.get(hf.projectDir);
                            const isBusy = hfBusyKey === hf.projectDir || hfStoppingAll;
                            return (
                              <div key={hf.projectDir} className={`vs-hf-chip ${live ? 'running' : ''}`}>
                                <button
                                  type="button"
                                  className="vs-hf-chip-main"
                                  disabled={isBusy || (!live && !hfStatus?.cliAvailable)}
                                  onClick={() =>
                                    live
                                      ? handleOpenHyperframes(live)
                                      : handleStartHyperframes(hf.projectDir, hf.projectName)
                                  }
                                  title={
                                    live
                                      ? `运行中 · ${hf.projectName} (:${live.port} · ${formatBytes(live.rssBytes)}) — 点击在浏览器打开`
                                      : hfStatus?.cliAvailable
                                      ? `未启动 · ${hf.projectName} — 点击按需启动 HyperFrames Preview`
                                      : '未检测到本机 hyperframes CLI'
                                  }
                                >
                                  <span className={`vs-hf-dot ${live ? 'running' : ''}`} />
                                  <span className="vs-hf-name">HF · {compactHfLabel(hf.projectName)}</span>
                                  {live && <span className="vs-hf-port">:{live.port}</span>}
                                </button>
                                {live ? (
                                  <button
                                    type="button"
                                    className="vs-hf-chip-act stop"
                                    disabled={isBusy}
                                    onClick={() =>
                                      handleStopHyperframes({
                                        pid: live.pid,
                                        port: live.port,
                                        projectDir: live.projectDir,
                                        label: hf.projectName,
                                      })
                                    }
                                    title={`关闭 ${hf.projectName} (:${live.port})，释放 ${formatBytes(live.rssBytes)}`}
                                  >
                                    <IconStop size={9} />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="vs-hf-chip-act start"
                                    disabled={isBusy || !hfStatus?.cliAvailable}
                                    onClick={() => handleStartHyperframes(hf.projectDir, hf.projectName)}
                                    title={`按需启动 ${hf.projectName} HyperFrames Preview`}
                                  >
                                    <IconPlay size={9} />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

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

        {/* 2. HyperFrames Preview Background Services (Detect + Stop + On-Demand Start) */}
        {(hfRunning.length > 0 || hfStopped.length > 0) && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="vs-hub-section-title" style={{ flexWrap: 'wrap', gap: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                <span
                  className="rv-live-dot"
                  style={{ background: hfRunning.length > 0 ? 'var(--emerald)' : '#555555' }}
                />
                <span>
                  HyperFrames Preview 服务 (
                  {hfRunning.length > 0
                    ? `${hfRunning.length} 运行中`
                    : `待机 · ${hfStopped.length} 个可按需启动`}
                  )
                </span>
                {hfRunning.length > 0 && (
                  <span
                    className="vs-hf-stat-pill"
                    title={`Node ${formatBytes(hfSummary.totalNodeRssBytes)} (${hfSummary.totalNodeProcessCount} 进程) + Headless Chrome ${formatBytes(hfSummary.totalChromeRssBytes)} (${hfSummary.totalChromeProcessCount} 进程)`}
                  >
                    {hfSummary.totalProcessCount} 进程 · {formatBytes(hfSummary.totalRssBytes)}
                  </span>
                )}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {hfStopped.length > 0 && (
                  <button className="rv-mini" onClick={() => setHfStoppedExpanded((v) => !v)}>
                    <IconPlay size={10} />
                    {hfStoppedExpanded ? '收起可启动列表' : `按需启动 (${hfStopped.length})`}
                  </button>
                )}
                {hfRunning.length > 6 && (
                  <button className="rv-mini" onClick={() => setHfRunningExpanded((v) => !v)}>
                    {hfRunningExpanded ? '收起' : `展开全部 (${hfRunning.length})`}
                  </button>
                )}
                {hfRunning.length > 0 && (
                  <button
                    className="rv-mini"
                    style={{ color: 'var(--coral-text)', borderColor: 'rgba(229, 72, 77, 0.35)' }}
                    disabled={hfStoppingAll || Boolean(hfBusyKey)}
                    onClick={() => setShowStopAllHfModal(true)}
                    title="停止后台全部 HyperFrames Preview 及对应子监控/Headless Chrome 进程（需二次确认，不删任何工程文件）"
                  >
                    <IconStop size={10} />
                    {hfStoppingAll ? '正在关闭…' : `停止全部 (${hfRunning.length})`}
                  </button>
                )}
              </div>
            </div>

            {hfRunning.length > 0 ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))', gap: 8 }}>
                {visibleHfRunning.map((hf) => {
                  const isBusy = hfBusyKey === (hf.projectDir || String(hf.pid)) || hfStoppingAll;
                  return (
                    <div
                      key={`${hf.pid}_${hf.port}`}
                      className="vs-me-card"
                      style={{ padding: '9px 12px', gap: 5, cursor: 'pointer' }}
                      onClick={() => handleOpenHyperframes(hf)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 12.5,
                            minWidth: 0,
                            overflow: 'hidden',
                          }}
                          title={`${hf.projectName}${hf.parentProjectName ? ` · ${hf.parentProjectName}` : ''}`}
                        >
                          <span className="rv-live-dot" style={{ flexShrink: 0 }} />
                          <span style={{ fontWeight: 600, color: '#EDEDED', whiteSpace: 'nowrap', flexShrink: 0 }}>
                            {hf.projectName}
                          </span>
                          {hf.parentProjectName && (
                            <span
                              style={{
                                color: '#777777',
                                fontWeight: 400,
                                fontSize: 11.5,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                minWidth: 0,
                              }}
                            >
                              · {hf.parentProjectName}
                            </span>
                          )}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                          <span
                            style={{
                              fontSize: 10.5,
                              color: '#888888',
                              fontFamily: '"SF Mono", Menlo, monospace',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                            title={`共 ${hf.processCount} 进程：Node ${formatBytes(hf.nodeRssBytes)} (${hf.nodeProcessCount}) + Chrome ${formatBytes(hf.chromeRssBytes)} (${hf.chromeProcessCount}) · 运行 ${hf.uptime}`}
                          >
                            {formatBytes(hf.rssBytes)}
                          </span>
                          {hf.port > 0 && (
                            <span style={{ fontSize: 11, color: '#888888', fontFamily: '"SF Mono", Menlo, monospace' }}>
                              :{hf.port}
                            </span>
                          )}
                          <button
                            className="rv-mini"
                            disabled={isBusy}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenHyperframes(hf);
                            }}
                            title={`在浏览器打开 ${hf.studioUrl || hf.projectName}`}
                          >
                            <IconExternalLink size={11} />
                          </button>
                          <button
                            className="rv-mini"
                            style={{ color: 'var(--coral-text)' }}
                            disabled={isBusy}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleStopHyperframes({
                                pid: hf.pid,
                                port: hf.port,
                                projectDir: hf.projectDir,
                                label: hf.projectName,
                              });
                            }}
                            title={`停止 ${hf.projectName} (PID ${hf.pid} · 释放 ${formatBytes(hf.rssBytes)})`}
                          >
                            <IconStop size={10} />
                          </button>
                        </div>
                      </div>
                      <div className="vs-live-path">{hf.projectDir}</div>
                    </div>
                  );
                })}
              </div>
            ) : (
              !hfStoppedExpanded && (
                <div
                  className="vs-me-card"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '9px 12px',
                    gap: 12,
                  }}
                >
                  <span style={{ fontSize: 12, color: '#888888' }}>
                    当前无运行中的 HyperFrames Preview（零常驻内存占用）；需要重置优化开场第一幕时，可在上方工程卡片或右侧按需启动。
                  </span>
                  <button
                    className="rv-mini"
                    style={{ flexShrink: 0 }}
                    onClick={() => setHfStoppedExpanded(true)}
                  >
                    <IconPlay size={10} />
                    查看可启动 ({hfStopped.length})
                  </button>
                </div>
              )
            )}

            {hfStoppedExpanded && hfStopped.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {hfRunning.length > 0 && (
                  <div style={{ fontSize: 11, color: '#777777', fontWeight: 500 }}>
                    已停止 · 可按需重新启动 ({hfStopped.length})
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))', gap: 8 }}>
                  {hfStopped.map((st) => {
                    const isBusy = hfBusyKey === st.projectDir || hfStoppingAll;
                    return (
                      <div
                        key={st.projectDir}
                        className="vs-me-card"
                        style={{ padding: '9px 12px', gap: 5, borderColor: '#1C1C1C', background: '#080808' }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              fontSize: 12.5,
                              minWidth: 0,
                              overflow: 'hidden',
                            }}
                            title={`${st.projectName}${st.parentProjectName ? ` · ${st.parentProjectName}` : ''}`}
                          >
                            <span
                              className="rv-live-dot"
                              style={{ background: '#444444', flexShrink: 0 }}
                            />
                            <span style={{ fontWeight: 500, color: '#D4D4D4', whiteSpace: 'nowrap', flexShrink: 0 }}>
                              {st.projectName}
                            </span>
                            {st.parentProjectName && (
                              <span
                                style={{
                                  color: '#666666',
                                  fontSize: 11.5,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  minWidth: 0,
                                }}
                              >
                                · {st.parentProjectName}
                              </span>
                            )}
                          </span>
                          <button
                            className="rv-mini"
                            style={{ flexShrink: 0 }}
                            disabled={isBusy || !hfStatus?.cliAvailable}
                            onClick={() => handleStartHyperframes(st.projectDir, st.projectName)}
                            title={
                              hfStatus?.cliAvailable
                                ? `按需后台启动 ${st.projectName} HyperFrames Preview`
                                : '未检测到本机 hyperframes CLI'
                            }
                          >
                            <IconPlay size={10} />
                            {hfBusyKey === st.projectDir ? '启动中…' : '启动'}
                          </button>
                        </div>
                        <div className="vs-live-path">{st.projectDir}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {/* 3. Agent Background Preview Servers (BELOW Recent Projects + One-Click Stop All) */}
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
                  onClick={() => setShowStopAllStudiosModal(true)}
                  title="关闭后台全部旧的 localhost:3310+ 网页预览服务进程（需二次确认，不删任何工程文件）"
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
                MLX {environment.mlxDaemonOnline ? ((environment.mlxLoadedModels?.length || 0) > 0 ? `已载入 ${environment.mlxLoadedModels!.length} 模型` : '在线(空载)') : '按需启动'}
                {environment.mlxDaemonOnline && (environment.mlxLoadedModels?.length || 0) > 0 && (
                  <button
                    className="rv-mini"
                    style={{ marginLeft: 4, padding: '1px 6px', fontSize: 10.5 }}
                    onClick={handleUnloadMlx}
                    disabled={unloadingMlx}
                    title="卸载常驻的 Align/ASR 模型以立即释放约 3.3GB 统一内存（下次配音会自动重新加载）"
                  >
                    {unloadingMlx ? '释放中…' : '释放显存'}
                  </button>
                )}
              </span>
              <span
                style={{ color: '#888888', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                title={environment.ttsModelName || 'Local TTS Service'}
              >
                <span
                  className="rv-live-dot"
                  style={{ background: environment.ttsServerOnline ? 'var(--emerald)' : '#444444' }}
                />
                TTS{' '}
                {environment.ttsServerOnline
                  ? environment.ttsModelLoaded
                    ? `已载入${environment.ttsRssBytes && environment.ttsRssBytes > 0 ? ` (${formatBytes(environment.ttsRssBytes)})` : ''}`
                    : `在线(空载${environment.ttsRssBytes && environment.ttsRssBytes > 0 ? ` · ${formatBytes(environment.ttsRssBytes)}` : ''})`
                  : '按需启动'}
                {environment.ttsServerOnline &&
                  (environment.ttsModelLoaded || (environment.ttsRssBytes || 0) >= 512 * 1024 * 1024) && (
                    <button
                      className="rv-mini"
                      style={{ marginLeft: 4, padding: '1px 6px', fontSize: 10.5 }}
                      onClick={handleUnloadTts}
                      disabled={unloadingTts}
                      title="卸载常驻 TTS 语音克隆模型权重以释放约 4-5GB 统一内存（下次配音会自动重新加载）"
                    >
                      {unloadingTts ? '释放中…' : '释放显存'}
                    </button>
                  )}
              </span>
              {hfStatus && (
                <span
                  style={{ color: '#888888', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  title={hfStatus.cliPath || 'hyperframes CLI'}
                >
                  <span
                    className="rv-live-dot"
                    style={{ background: hfSummary.runningCount > 0 ? 'var(--emerald)' : '#444444' }}
                  />
                  HyperFrames{' '}
                  {hfSummary.runningCount > 0
                    ? `${hfSummary.runningCount} 运行中 (${formatBytes(hfSummary.totalRssBytes)})`
                    : hfStatus.cliAvailable
                    ? '待机'
                    : '未安装'}
                  {hfSummary.runningCount > 0 && (
                    <button
                      className="rv-mini"
                      style={{ marginLeft: 4, padding: '1px 6px', fontSize: 10.5, color: 'var(--coral-text)' }}
                      onClick={() => setShowStopAllHfModal(true)}
                      disabled={hfStoppingAll}
                      title="一键关闭全部常驻 HyperFrames Preview 进程（需二次确认）"
                    >
                      {hfStoppingAll ? '关闭中…' : '全部关闭'}
                    </button>
                  )}
                </span>
              )}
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
      {showStopAllHfModal && hfSummary.runningCount > 0 && (
        <StopAllHyperframesModal
          summary={hfSummary}
          onClose={() => setShowStopAllHfModal(false)}
          onConfirm={handleConfirmStopAllHyperframes}
        />
      )}
      {showStopAllStudiosModal && liveStudios.length > 0 && (
        <StopAllStudiosModal
          count={liveStudios.length}
          onClose={() => setShowStopAllStudiosModal(false)}
          onConfirm={() => handleStopStudios({ all: true })}
        />
      )}
    </div>
  );
};
