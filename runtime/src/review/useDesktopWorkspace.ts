import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getDesktopBridge,
  isWorkspaceMode,
  workspaceApi,
  type EditionSummary,
  type EditorSourceResponse,
  type JobInfo,
  type PatchResponse,
  type ProjectSummary,
  type WorkspaceEnvironment,
} from './desktopBridge';

export type InspectorTab = 'review' | 'edit';

interface UseDesktopWorkspaceParams {
  bundleVersionRef: React.MutableRefObject<string>;
  modalOrBusyRef?: React.MutableRefObject<boolean>;
  onFetchBundle: (isReload?: boolean, silentToast?: boolean) => Promise<void>;
  onBeforeContextSwitch?: () => Promise<void>;
  onResetEditionUi: () => void;
  onSetLoadErr: (err: string) => void;
  onToast: (msg: string) => void;
  onMenuNavigate: (action: string) => void;
}

export function useDesktopWorkspace({
  bundleVersionRef,
  modalOrBusyRef,
  onFetchBundle,
  onBeforeContextSwitch,
  onResetEditionUi,
  onSetLoadErr,
  onToast,
  onMenuNavigate,
}: UseDesktopWorkspaceParams) {
  const wsMode = useMemo(() => isWorkspaceMode(), []);
  const desktop = useMemo(() => getDesktopBridge(), []);
  const isMacDesktop = Boolean(desktop && desktop.platform === 'darwin');

  const [wsReady, setWsReady] = useState<boolean>(!wsMode);
  const [showHub, setShowHub] = useState<boolean>(false);
  const [activeProject, setActiveProject] = useState<ProjectSummary | null>(null);
  const [activeEdition, setActiveEdition] = useState<EditionSummary | null>(null);
  const [recentProjects, setRecentProjects] = useState<ProjectSummary[]>([]);
  const [wsEnv, setWsEnv] = useState<WorkspaceEnvironment | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('review');
  const [editorState, setEditorState] = useState<EditorSourceResponse | null>(null);
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [showJobsDrawer, setShowJobsDrawer] = useState<boolean>(false);
  const [jobs, setJobs] = useState<JobInfo[]>([]);
  const [logsByJob, setLogsByJob] = useState<Record<string, string[]>>({});
  const activeEventSourcesRef = useRef<Record<string, EventSource>>({});
  const sourceHashRef = useRef<string>('');
  const editorFetchSeqRef = useRef<number>(0);
  const activeProjectDirRef = useRef<string>('');
  activeProjectDirRef.current = activeProject?.projectDir || '';

  const fetchEditorSource = useCallback(async () => {
    if (!wsMode) return;
    const seq = ++editorFetchSeqRef.current;
    try {
      const res = await workspaceApi.getEditorSource();
      if (seq !== editorFetchSeqRef.current) return;
      if (res.ok) {
        setEditorState(res);
        sourceHashRef.current = res.sourceHash;
      }
    } catch {
      // ignore if no active project
    }
  }, [wsMode]);

  const subscribeJobEvents = useCallback(
    (job: JobInfo) => {
      if (!wsMode || activeEventSourcesRef.current[job.id]) return;
      const es = new EventSource(`/api/jobs/${encodeURIComponent(job.id)}/events`);
      activeEventSourcesRef.current[job.id] = es;
      es.onmessage = (ev) => {
        try {
          const snap = JSON.parse(ev.data) as JobInfo;
          setJobs((prev) => {
            const exists = prev.some((j) => j.id === snap.id);
            return exists ? prev.map((j) => (j.id === snap.id ? snap : j)) : [snap, ...prev];
          });
          if (Array.isArray(snap.newLogs) && snap.newLogs.length > 0) {
            setLogsByJob((prev) => ({
              ...prev,
              [snap.id]: [...(prev[snap.id] || []), ...snap.newLogs!].slice(-300),
            }));
          }
          if (snap.status === 'done' || snap.status === 'error' || snap.status === 'cancelled') {
            es.close();
            delete activeEventSourcesRef.current[job.id];
            if (snap.status === 'done') {
              onToast(`${snap.label} 完成`);
              if (desktop) {
                desktop.notify('Video Studio 任务完成', snap.label, snap.outputPath || snap.outDir);
              }
              if (!snap.projectDir || !activeProjectDirRef.current || snap.projectDir === activeProjectDirRef.current) {
                onFetchBundle(true, true);
                fetchEditorSource();
              }
              workspaceApi
                .getStatus()
                .then((st) => {
                  if (st.ok) {
                    setActiveProject(st.activeProject);
                    setActiveEdition(st.activeEdition);
                    setRecentProjects(st.recentProjects || []);
                  }
                })
                .catch(() => {});
            } else if (snap.status === 'error') {
              onToast(`${snap.label} 失败`);
              setShowJobsDrawer(true);
            }
          }
        } catch {
          // ignore
        }
      };
      es.onerror = () => {
        es.close();
        delete activeEventSourcesRef.current[job.id];
      };
    },
    [desktop, fetchEditorSource, onFetchBundle, onToast, wsMode]
  );

  const refreshHubOnly = useCallback(async () => {
    if (!wsMode) return;
    try {
      const st = await workspaceApi.getStatus();
      if (st.ok) {
        setActiveProject(st.activeProject);
        setActiveEdition(st.activeEdition);
        setRecentProjects(st.recentProjects || []);
        setWsEnv(st.environment || null);
        setJobs(st.jobs || []);
        for (const j of st.jobs || []) {
          if (j.status === 'running') subscribeJobEvents(j);
        }
      }
    } catch {
      // ignore
    }
  }, [subscribeJobEvents, wsMode]);

  const refreshWorkspaceStatus = useCallback(async () => {
    if (!wsMode) return;
    try {
      const pending = desktop?.consumePendingOpen ? await desktop.consumePendingOpen() : null;
      if (pending?.targetPath) {
        try {
          const opened = await workspaceApi.openProject(pending.targetPath, pending.editionId, true);
          if (opened.ok) {
            onResetEditionUi();
            setActiveProject(opened.project);
            setActiveEdition(opened.activeEdition);
            setShowHub(false);
            await Promise.all([onFetchBundle(false, true), fetchEditorSource()]);
          }
        } catch {
          // fall through to normal status load
        }
      }
      const st = await workspaceApi.getStatus();
      if (st.ok) {
        setActiveProject(st.activeProject);
        setActiveEdition(st.activeEdition);
        setRecentProjects(st.recentProjects || []);
        setWsEnv(st.environment || null);
        setJobs(st.jobs || []);
        for (const j of st.jobs || []) {
          if (j.status === 'running') subscribeJobEvents(j);
        }
        if (st.activeProject && st.activeEdition) {
          await Promise.all([onFetchBundle(false, true), fetchEditorSource()]);
        } else {
          setShowHub(true);
        }
      }
    } catch (err) {
      onSetLoadErr(String(err));
    } finally {
      setWsReady(true);
    }
  }, [desktop, fetchEditorSource, onFetchBundle, onResetEditionUi, onSetLoadErr, subscribeJobEvents, wsMode]);

  const handleOpenProject = useCallback(
    async (targetPath: string, editionId?: string) => {
      if (onBeforeContextSwitch) await onBeforeContextSwitch().catch(() => {});
      const res = await workspaceApi.openProject(targetPath, editionId, true);
      if (res.ok) {
        onResetEditionUi();
        setActiveProject(res.project);
        setActiveEdition(res.activeEdition);
        setShowHub(false);
        await Promise.all([onFetchBundle(false, true), fetchEditorSource()]);
        const st = await workspaceApi.getStatus();
        if (st.ok) setRecentProjects(st.recentProjects || []);
        onToast(`已打开 ${res.activeEdition.title} (${res.activeEdition.editionId.toUpperCase()})`);
      }
    },
    [fetchEditorSource, onBeforeContextSwitch, onFetchBundle, onResetEditionUi, onToast]
  );

  const handleSwitchEdition = useCallback(
    async (editionId: string) => {
      if (!activeEdition || editionId === activeEdition.editionId) return;
      try {
        if (onBeforeContextSwitch) await onBeforeContextSwitch().catch(() => {});
        const res = await workspaceApi.switchEdition(editionId);
        if (res.ok) {
          onResetEditionUi();
          setActiveProject(res.project);
          setActiveEdition(res.activeEdition);
          await Promise.all([onFetchBundle(false, true), fetchEditorSource()]);
          onToast(`已切换至 ${res.activeEdition.label}`);
        }
      } catch (err) {
        onToast(`切换版本失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [activeEdition, fetchEditorSource, onBeforeContextSwitch, onFetchBundle, onResetEditionUi, onToast]
  );

  const handleApplyPatchSuccess = useCallback(
    (res: PatchResponse) => {
      if (res.sourceHash) sourceHashRef.current = res.sourceHash;
      setEditorState((prev) =>
        prev
          ? {
              ...prev,
              sourceHash: res.sourceHash || prev.sourceHash,
              source: res.source || prev.source,
              lintWarnings: res.lintWarnings || prev.lintWarnings,
              schemaError: '',
              history: res.history || prev.history,
              dirtyTts: res.dirtyTts || prev.dirtyTts,
            }
          : prev
      );
      if (res.bundleVersion && res.bundleVersion !== bundleVersionRef.current) {
        onFetchBundle(true, true);
      }
    },
    [bundleVersionRef, onFetchBundle]
  );

  const handleTriggerPreviewRebuild = useCallback(
    async (kind: 'preview' | 'dry-preview') => {
      try {
        const res = await workspaceApi.startJob({ kind });
        if (res.job) {
          setJobs((prev) => [res.job!, ...prev]);
          subscribeJobEvents(res.job);
          setShowJobsDrawer(true);
          onToast(kind === 'preview' ? '已启动真声预览生成，完成后将自动刷新画面' : '已启动无声排版与分镜刷新');
        }
      } catch (err) {
        onToast(`预览生成启动失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [onToast, subscribeJobEvents]
  );

  const handleTriggerResynth = useCallback(async () => {
    try {
      const res = await workspaceApi.startJob({ kind: 'preview', noStoryboard: true });
      if (res.job) {
        setJobs((prev) => [res.job!, ...prev]);
        subscribeJobEvents(res.job);
        setShowJobsDrawer(true);
        onToast('已启动单句增量重合成（命中现有缓存）');
      }
    } catch (err) {
      onToast(`重合成启动失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [onToast, subscribeJobEvents]);

  const handleCancelJob = useCallback(
    async (jobId: string) => {
      try {
        await workspaceApi.cancelJob(jobId);
        onToast('正在停止任务…');
      } catch {
        // ignore
      }
    },
    [onToast]
  );

  const handleJobStarted = useCallback(
    (job: JobInfo) => {
      setJobs((prev) => [job, ...prev]);
      subscribeJobEvents(job);
      setShowJobsDrawer(true);
      onToast(`已启动：${job.label}`);
    },
    [onToast, subscribeJobEvents]
  );

  const runUndo = useCallback(() => {
    workspaceApi
      .undo()
      .then((r) => {
        if (r.ok) {
          handleApplyPatchSuccess(r);
          onToast(`已撤销：${r.label || '修改'}`);
        }
      })
      .catch(() => {});
  }, [handleApplyPatchSuccess, onToast]);

  const runRedo = useCallback(() => {
    workspaceApi
      .redo()
      .then((r) => {
        if (r.ok) {
          handleApplyPatchSuccess(r);
          onToast(`已重做：${r.label || '修改'}`);
        }
      })
      .catch(() => {});
  }, [handleApplyPatchSuccess, onToast]);

  const handleOpenProjectDir = useCallback(async () => {
    const projDir = activeProject?.projectDir || activeEdition?.projectDir || '';
    if (!projDir) {
      onToast('当前没有打开的工程目录');
      return;
    }
    if (desktop) {
      try {
        if (projDir.toLowerCase().endsWith('.app') && activeEdition?.projectFile) {
          await desktop.revealInFinder(activeEdition.projectFile);
        } else {
          const openErr = await desktop.openPath(projDir);
          if (typeof openErr === 'string' && openErr.trim()) {
            await desktop.revealInFinder(activeEdition?.projectFile || projDir);
          }
        }
        onToast(`已打开项目目录：${activeProject?.folderName || projDir.split('/').pop()}`);
      } catch (err) {
        onToast(`打开项目目录失败：${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }
    try {
      await navigator.clipboard?.writeText(projDir);
      onToast(`已复制工程目录路径：${projDir}`);
    } catch {
      onToast(`工程目录：${projDir}`);
    }
  }, [activeEdition?.projectDir, activeEdition?.projectFile, activeProject?.folderName, activeProject?.projectDir, desktop, onToast]);

  const handleOpenPublishGuide = useCallback(async () => {
    let targetEdition = activeEdition;
    let guidePath = targetEdition?.publishGuideHtmlPath || '';
    let guideRel = targetEdition?.publishGuideHtmlRelPath || '';
    let guideName = targetEdition?.publishGuideHtmlName || '';

    if (!guidePath && wsMode) {
      try {
        const st = await workspaceApi.getStatus();
        if (st.ok) {
          setActiveProject(st.activeProject);
          setActiveEdition(st.activeEdition);
          setRecentProjects(st.recentProjects || []);
          targetEdition = st.activeEdition;
          guidePath = targetEdition?.publishGuideHtmlPath || '';
          guideRel = targetEdition?.publishGuideHtmlRelPath || '';
          guideName = targetEdition?.publishGuideHtmlName || '';
        }
      } catch {
        // ignore refresh failure and show not-found message below
      }
    }

    if (!guidePath) {
      onToast('当前工程未找到发布指导 HTML（如 publish_kit_and_covers.html / publish_kit_en.html）');
      return;
    }

    const displayName = guideName || guidePath.split('/').pop() || '发布指导.html';
    if (desktop) {
      try {
        let openErr = await desktop.openPath(guidePath);
        if (typeof openErr === 'string' && openErr.trim() && wsMode) {
          // Re-scan disk once in case the publish guide HTML was renamed or recreated
          const st = await workspaceApi.getStatus().catch(() => null);
          if (st?.ok) {
            setActiveProject(st.activeProject);
            setActiveEdition(st.activeEdition);
            setRecentProjects(st.recentProjects || []);
            const freshPath = st.activeEdition?.publishGuideHtmlPath || '';
            const freshName = st.activeEdition?.publishGuideHtmlName || freshPath.split('/').pop() || displayName;
            if (freshPath && freshPath !== guidePath) {
              openErr = await desktop.openPath(freshPath);
              if (!openErr || !openErr.trim()) {
                onToast(`已打开发布指导：${freshName}`);
                return;
              }
            }
          }
        }
        if (typeof openErr === 'string' && openErr.trim()) {
          onToast(`打开发布指导失败：${openErr}`);
          return;
        }
        onToast(`已打开发布指导：${displayName}`);
      } catch (err) {
        onToast(`打开发布指导失败：${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    if (guideRel) {
      const encodedRel = guideRel
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      window.open(`/api/workspace/project-files/${encodedRel}`, '_blank', 'noopener');
      onToast(`已打开发布指导：${displayName}`);
    } else {
      onToast(`发布指导路径：${guidePath}`);
    }
  }, [activeEdition, desktop, onToast, wsMode]);

  useEffect(() => {
    if (wsMode) {
      refreshWorkspaceStatus();
    } else {
      onFetchBundle(false);
    }
    return () => {
      Object.values(activeEventSourcesRef.current).forEach((es) => es.close());
      activeEventSourcesRef.current = {};
    };
  }, [wsMode, refreshWorkspaceStatus, onFetchBundle]);

  // Workspace Cmd/Ctrl shortcuts (browser fallback + non-menu shortcuts)
  useEffect(() => {
    if (!wsMode) return;
    const onWorkspaceKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (modalOrBusyRef?.current) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const lower = e.key.toLowerCase();
      if (lower === 'o' && e.shiftKey) {
        e.preventDefault();
        setShowHub((v) => !v);
      } else if (lower === 'o' && !e.shiftKey) {
        e.preventDefault();
        if (desktop) {
          desktop.openProjectDialog().then((p) => {
            if (p) void handleOpenProject(p);
          });
        } else {
          setShowHub(true);
        }
      } else if (lower === 'e' && activeEdition && !showHub) {
        e.preventDefault();
        setShowExportModal(true);
      } else if (lower === 'f' && e.shiftKey && activeProject && !showHub) {
        e.preventDefault();
        void handleOpenProjectDir();
      } else if (lower === 'p' && e.shiftKey && activeEdition && !showHub) {
        e.preventDefault();
        void handleOpenPublishGuide();
      } else if (lower === 'z' && !isEditable && activeEdition && !showHub) {
        e.preventDefault();
        if (e.shiftKey) runRedo();
        else runUndo();
      }
    };
    window.addEventListener('keydown', onWorkspaceKeyDown);
    return () => window.removeEventListener('keydown', onWorkspaceKeyDown);
  }, [wsMode, desktop, activeProject, activeEdition, showHub, handleOpenProject, handleOpenProjectDir, handleOpenPublishGuide, runUndo, runRedo]);

  // Electron macOS native menu & external Dock/URL open listener
  useEffect(() => {
    if (!desktop) return;
    const offMenu = desktop.onMenuAction((action) => {
      if (modalOrBusyRef?.current && action !== 'toggle-jobs') {
        return;
      }
      if (action === 'open-project') {
        desktop.openProjectDialog().then((p) => {
          if (p) void handleOpenProject(p);
        });
      } else if (action === 'open-hub') {
        setShowHub(true);
      } else if (action === 'open-project-dir' && activeProject) {
        void handleOpenProjectDir();
      } else if (action === 'open-publish-guide' && activeEdition) {
        void handleOpenPublishGuide();
      } else if (action === 'export' && activeEdition) {
        setShowExportModal(true);
      } else if (action === 'undo' && activeEdition) {
        runUndo();
      } else if (action === 'redo' && activeEdition) {
        runRedo();
      } else if (action === 'toggle-edit-tab') {
        setInspectorTab((t) => (t === 'edit' ? 'review' : 'edit'));
      } else if (action === 'toggle-jobs') {
        setShowJobsDrawer((v) => !v);
      } else {
        onMenuNavigate(action);
      }
    });
    const offExt = desktop.onOpenExternalProject((targetPath, editionId) => {
      if (targetPath) void handleOpenProject(targetPath, editionId);
    });
    return () => {
      offMenu();
      offExt();
    };
  }, [activeEdition, activeProject, desktop, handleOpenProject, handleOpenProjectDir, handleOpenPublishGuide, onMenuNavigate, runRedo, runUndo]);

  return {
    wsMode,
    desktop,
    isMacDesktop,
    wsReady,
    showHub,
    setShowHub,
    activeProject,
    activeEdition,
    recentProjects,
    wsEnv,
    inspectorTab,
    setInspectorTab,
    editorState,
    showExportModal,
    setShowExportModal,
    showJobsDrawer,
    setShowJobsDrawer,
    jobs,
    logsByJob,
    sourceHashRef,
    fetchEditorSource,
    refreshHubOnly,
    refreshWorkspaceStatus,
    handleOpenProject,
    handleOpenProjectDir,
    handleOpenPublishGuide,
    handleSwitchEdition,
    handleApplyPatchSuccess,
    handleTriggerPreviewRebuild,
    handleTriggerResynth,
    handleCancelJob,
    handleJobStarted,
    runUndo,
    runRedo,
  };
}
