import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  formatBytes,
  getDesktopBridge,
  workspaceApi,
  type BgmChapterOption,
  type BgmNormalizedConfig,
  type BgmRemixProgressResponse,
  type BgmSceneOption,
  type BgmTrackItem,
  type SaveProjectBgmResponse,
} from './desktopBridge';
import {
  IconAlert,
  IconCheck,
  IconFolder,
  IconMusic,
  IconPause,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconSpinner,
  IconVolume,
  IconX,
} from './Icons';

interface BgmStudioPanelProps {
  isOpen: boolean;
  projectContextKey?: string;
  isDryPreview: boolean;
  mainPlayerIsPlaying: boolean;
  onClose: () => void;
  onPauseMainPlayer: () => void;
  onBgmSaved: (res: SaveProjectBgmResponse) => Promise<void>;
  onBgmStatusChange?: (enabled: boolean) => void;
  onRemixingChange?: (active: boolean) => void;
  onToast: (msg: string) => void;
}

interface DraftBgmSegment {
  file: string;
  from_chapter: number;
  to_chapter: number;
  gain_db: number;
}

const GAIN_PRESETS: Array<{ value: number; label: string }> = [
  { value: -31, label: '-31 极轻' },
  { value: -28, label: '-28 纪录片标准' },
  { value: -25, label: '-25 动感' },
];

const CROSSFADE_PRESETS: Array<{ value: number; label: string }> = [
  { value: 0.8, label: '0.8s' },
  { value: 1.6, label: '1.6s 标准' },
  { value: 2.4, label: '2.4s 柔缓' },
];

function formatAudioSec(sec: number): string {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function clampGain(v: number): number {
  return Math.round(Math.max(-48, Math.min(-12, v)) * 2) / 2;
}

function computeDefaultTwoSplit(totalChapters: number): [number, number] {
  const n = Math.max(1, totalChapters);
  if (n <= 1) return [1, 1];
  const splitAt = Math.max(1, Math.min(n - 1, Math.round(n * 0.67)));
  return [splitAt, splitAt + 1];
}

function findDefaultPianoTrack(loadedTracks: BgmTrackItem[]): BgmTrackItem | null {
  return loadedTracks.find((t) => /temperature of the air on the bow of the kaleetan/i.test(t.fileName)) || null;
}

function findDefaultDuoTracks(loadedTracks: BgmTrackItem[]): [BgmTrackItem, BgmTrackItem] | null {
  const first = loadedTracks.find((t) => /is that you or are you you/i.test(t.fileName));
  const second = findDefaultPianoTrack(loadedTracks);
  if (first && second) return [first, second];
  return null;
}

function deriveChaptersList(rawChapters: BgmChapterOption[] | undefined, scenes: BgmSceneOption[]): BgmChapterOption[] {
  if (Array.isArray(rawChapters) && rawChapters.length > 0) return rawChapters;
  const maxCh = scenes.reduce((acc, sc) => Math.max(acc, Number(sc.chapterIndex) || 1), 1);
  return Array.from({ length: maxCh }, (_, idx) => ({
    index: idx + 1,
    title: `Chapter ${idx + 1}`,
    sceneCount: scenes.filter((s) => s.chapterIndex === idx + 1).length,
  }));
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed reading audio file'));
    reader.readAsDataURL(file);
  });
}

export const BgmStudioPanel: React.FC<BgmStudioPanelProps> = ({
  isOpen,
  projectContextKey = '',
  isDryPreview,
  mainPlayerIsPlaying,
  onClose,
  onPauseMainPlayer,
  onBgmSaved,
  onBgmStatusChange,
  onRemixingChange,
  onToast,
}) => {
  const desktop = getDesktopBridge();

  const [loadingLib, setLoadingLib] = useState<boolean>(false);
  const [tracks, setTracks] = useState<BgmTrackItem[]>([]);
  const [chapters, setChapters] = useState<BgmChapterOption[]>([]);
  const [scenes, setScenes] = useState<BgmSceneOption[]>([]);
  const [sharedDir, setSharedDir] = useState<string>('');
  const [hadInitialBgmFile, setHadInitialBgmFile] = useState<boolean>(false);

  const [enabled, setEnabled] = useState<boolean>(false);
  const [bgmMode, setBgmMode] = useState<'single' | 'segments'>('single');
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [segments, setSegments] = useState<DraftBgmSegment[]>([]);
  const [activeSegIdx, setActiveSegIdx] = useState<number>(0);
  const [crossfadeSec, setCrossfadeSec] = useState<number>(1.6);
  const [gainDb, setGainDb] = useState<number>(-28.0);
  const [duckDb, setDuckDb] = useState<number>(-7.0);
  const [muteScenes, setMuteScenes] = useState<string[]>([]);
  const [importScope, setImportScope] = useState<'shared' | 'project'>('shared');

  const [importing, setImporting] = useState<boolean>(false);
  const [savingOnly, setSavingOnly] = useState<boolean>(false);
  const [remixing, setRemixing] = useState<boolean>(false);
  const [remixStage, setRemixStage] = useState<'idle' | 'working' | 'reloading' | 'done'>('idle');
  const [remixElapsedSec, setRemixElapsedSec] = useState<number>(0);
  const [remixSnap, setRemixSnap] = useState<BgmRemixProgressResponse | null>(null);
  const [remixDoneText, setRemixDoneText] = useState<string>('');
  const [errMsg, setErrMsg] = useState<string>('');

  // Inline track audition state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onBgmStatusChangeRef = useRef(onBgmStatusChange);
  onBgmStatusChangeRef.current = onBgmStatusChange;
  const prevIsOpenRef = useRef<boolean>(false);
  const prevContextKeyRef = useRef<string>(projectContextKey);
  const latestContextKeyRef = useRef<string>(projectContextKey);
  latestContextKeyRef.current = projectContextKey;
  const [auditionTrackId, setAuditionTrackId] = useState<string>('');
  const [auditionPlaying, setAuditionPlaying] = useState<boolean>(false);
  const [auditionCurSec, setAuditionCurSec] = useState<number>(0);
  const [auditionDurSec, setAuditionDurSec] = useState<number>(0);

  const totalChapters = Math.max(1, chapters.length);

  const stopAudition = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      try {
        el.pause();
      } catch {
        // ignore
      }
    }
    setAuditionPlaying(false);
  }, []);

  const buildInitialTwoSegments = useCallback(
    (
      loadedTracks: BgmTrackItem[],
      nChapters: number,
      baseGain: number,
      preferredFirst?: string
    ): DraftBgmSegment[] => {
      const [splitEnd, splitNext] = computeDefaultTwoSplit(nChapters);
      const duo = findDefaultDuoTracks(loadedTracks);
      if (duo && (!preferredFirst || preferredFirst === duo[0].file || preferredFirst === duo[0].fileName)) {
        return [
          { file: duo[0].file, from_chapter: 1, to_chapter: splitEnd, gain_db: -28.0 },
          { file: duo[1].file, from_chapter: splitNext, to_chapter: Math.max(1, nChapters), gain_db: -29.5 },
        ];
      }
      const firstFile = preferredFirst || duo?.[0].file || loadedTracks[0]?.file || '';
      const secondCandidate =
        (duo && duo[1].file !== firstFile ? duo[1] : undefined) ||
        loadedTracks.find((t) => t.file !== firstFile && t.fileName !== firstFile) ||
        loadedTracks[0];
      const secondFile = secondCandidate?.file || firstFile;
      return [
        { file: firstFile, from_chapter: 1, to_chapter: splitEnd, gain_db: baseGain },
        {
          file: secondFile,
          from_chapter: splitNext,
          to_chapter: Math.max(1, nChapters),
          gain_db: /kaleetan/i.test(secondFile) ? -29.5 : baseGain,
        },
      ];
    },
    []
  );

  const applyLoadedConfig = useCallback(
    (
      cfg: BgmNormalizedConfig,
      loadedTracks: BgmTrackItem[],
      loadedChapters: BgmChapterOption[],
      loadedScenes: BgmSceneOption[]
    ) => {
      const nCh = Math.max(1, loadedChapters.length);
      const loadedSegs = Array.isArray(cfg.segments) ? cfg.segments.filter((s) => Boolean(s?.file)) : [];
      const hasSegs = loadedSegs.length > 0;
      const hasFile = Boolean(cfg.file) || hasSegs;
      setEnabled(Boolean(cfg.enabled));
      setHadInitialBgmFile(hasFile);
      const baseGain = Number.isFinite(cfg.gain_db) ? cfg.gain_db : -28.0;
      const baseDuck = Number.isFinite(cfg.duck_db) ? cfg.duck_db : -7.0;
      setGainDb(baseGain);
      setDuckDb(baseDuck);
      setCrossfadeSec(Number.isFinite(cfg.crossfade_sec) ? Number(cfg.crossfade_sec) : 1.6);

      if (hasSegs) {
        setBgmMode('segments');
        setSegments(
          loadedSegs.map((s) => ({
            file: s.file,
            from_chapter: Math.max(1, Math.min(nCh, Number(s.from_chapter) || 1)),
            to_chapter: Math.max(1, Math.min(nCh, Number(s.to_chapter) || nCh)),
            gain_db: Number.isFinite(s.gain_db) ? s.gain_db : baseGain,
          }))
        );
        setActiveSegIdx(0);
        setSelectedFile(loadedSegs[0].file);
      } else {
        setBgmMode('single');
        const piano = findDefaultPianoTrack(loadedTracks);
        if (cfg.file) {
          setSelectedFile(cfg.file);
        } else if (piano) {
          setSelectedFile(piano.file);
          if (!Number.isFinite(cfg.gain_db)) setGainDb(-29.5);
        } else if (loadedTracks.length > 0) {
          setSelectedFile(loadedTracks[0].file);
        } else {
          setSelectedFile('');
        }
        setSegments([]);
        setActiveSegIdx(0);
      }

      if (hasFile || (Array.isArray(cfg.mute_scenes) && cfg.mute_scenes.length > 0)) {
        setMuteScenes(Array.isArray(cfg.mute_scenes) ? cfg.mute_scenes : []);
      } else {
        const chapterCardIds = loadedScenes.filter((s) => s.primitive === 'chapter_card').map((s) => s.id);
        setMuteScenes(chapterCardIds);
      }
      onBgmStatusChangeRef.current?.(Boolean(cfg.enabled));
    },
    []
  );

  const loadLibrary = useCallback(
    async (keepDraft = false) => {
      setLoadingLib(true);
      setErrMsg('');
      try {
        const res = await workspaceApi.getBgmLibrary();
        if (res.ok) {
          const loadedTracks = res.tracks || [];
          const loadedScenes = res.scenes || [];
          const loadedChapters = deriveChaptersList(res.chapters, loadedScenes);
          setTracks(loadedTracks);
          setScenes(loadedScenes);
          setChapters(loadedChapters);
          setSharedDir(res.sharedDir || '');
          if (!keepDraft) {
            applyLoadedConfig(res.currentBgm, loadedTracks, loadedChapters, loadedScenes);
          }
        }
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        setErrMsg(
          raw === 'Not Found' || raw.includes('404')
            ? '当前后台服务进程为旧版本（尚未加载 BGM API），请按 ⌘Q 重启一次 Video Studio.app 即可生效'
            : raw
        );
      } finally {
        setLoadingLib(false);
      }
    },
    [applyLoadedConfig]
  );

  useEffect(() => {
    const wasOpen = prevIsOpenRef.current;
    const contextChanged = prevContextKeyRef.current !== projectContextKey;
    prevIsOpenRef.current = isOpen;
    prevContextKeyRef.current = projectContextKey;
    if (isOpen && (!wasOpen || contextChanged)) {
      stopAudition();
      setRemixStage('idle');
      setRemixSnap(null);
      setRemixDoneText('');
      setRemixElapsedSec(0);
      setErrMsg('');
      void loadLibrary(false);
    } else if (!isOpen && wasOpen) {
      stopAudition();
    }
  }, [isOpen, projectContextKey, loadLibrary, stopAudition]);

  useEffect(() => {
    if (!remixing) return;
    const t0 = performance.now();
    setRemixElapsedSec(0);
    const tickTimer = window.setInterval(() => {
      setRemixElapsedSec((performance.now() - t0) / 1000);
    }, 100);

    let cancelled = false;
    const pollProgress = async () => {
      try {
        const snap = await workspaceApi.getBgmRemixProgress();
        if (!cancelled && snap && snap.ok && (snap.active || snap.percent > 0)) {
          setRemixSnap(snap);
        }
      } catch {
        // Older daemon fallback
      }
    };
    void pollProgress();
    const pollTimer = window.setInterval(() => {
      void pollProgress();
    }, 160);

    return () => {
      cancelled = true;
      window.clearInterval(tickTimer);
      window.clearInterval(pollTimer);
    };
  }, [remixing]);

  useEffect(() => {
    if (mainPlayerIsPlaying && auditionPlaying) {
      stopAudition();
    }
  }, [mainPlayerIsPlaying, auditionPlaying, stopAudition]);

  // Synchronous pre-unmount cleanup: pause & detach <audio> BEFORE React 18 nulls `audioRef.current`
  useLayoutEffect(() => {
    if (!isOpen) return;
    return () => {
      const el = audioRef.current;
      if (el) {
        try {
          el.pause();
          el.removeAttribute('src');
          el.load();
        } catch {
          // ignore
        }
      }
      setAuditionPlaying(false);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !remixing && !savingOnly && !importing) {
        e.preventDefault();
        stopAudition();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, remixing, savingOnly, importing, onClose, stopAudition]);

  const defaultPiano = useMemo(() => findDefaultPianoTrack(tracks), [tracks]);
  const defaultDuo = useMemo(() => findDefaultDuoTracks(tracks), [tracks]);

  const handleToggleEnabled = (nextVal: boolean) => {
    setEnabled(nextVal);
    if (nextVal) {
      if (bgmMode === 'single' && !selectedFile && tracks.length > 0) {
        setSelectedFile((defaultPiano || tracks[0]).file);
      }
      if (bgmMode === 'segments' && segments.length === 0) {
        setSegments(buildInitialTwoSegments(tracks, totalChapters, gainDb, selectedFile));
        setActiveSegIdx(0);
      }
      if (!hadInitialBgmFile && muteScenes.length === 0) {
        const chapterCards = scenes.filter((s) => s.primitive === 'chapter_card').map((s) => s.id);
        if (chapterCards.length > 0) setMuteScenes(chapterCards);
      }
    }
  };

  const handleSwitchMode = (nextMode: 'single' | 'segments') => {
    setBgmMode(nextMode);
    if (nextMode === 'segments') {
      if (segments.length === 0) {
        setSegments(buildInitialTwoSegments(tracks, totalChapters, gainDb, selectedFile));
        setActiveSegIdx(0);
      }
      setEnabled(true);
    } else {
      if (!selectedFile && segments[0]?.file) {
        setSelectedFile(segments[0].file);
      }
    }
  };

  const handleApplyDefaultPiano = () => {
    if (!defaultPiano) return;
    setBgmMode('single');
    setEnabled(true);
    setSelectedFile(defaultPiano.file);
    setGainDb(-29.5);
    setDuckDb(-7.0);
    setMuteScenes([]);
    setSegments([]);
    setActiveSegIdx(0);
    onToast('已套用默认全片钢琴曲（Kaleetan · -29.5dB）');
  };

  const updateSegment = (idx: number, patch: Partial<DraftBgmSegment>) => {
    setSegments((prev) =>
      prev.map((seg, i) => {
        if (i !== idx) return seg;
        const next = { ...seg, ...patch };
        next.from_chapter = Math.max(1, Math.min(totalChapters, next.from_chapter));
        next.to_chapter = Math.max(1, Math.min(totalChapters, next.to_chapter));
        if (patch.from_chapter !== undefined && next.to_chapter < next.from_chapter) {
          next.to_chapter = next.from_chapter;
        } else if (patch.to_chapter !== undefined && next.from_chapter > next.to_chapter) {
          next.from_chapter = next.to_chapter;
        }
        next.gain_db = clampGain(next.gain_db);
        return next;
      })
    );
  };

  const handleAddSegment = () => {
    const maxSegs = Math.max(2, totalChapters);
    if (segments.length >= maxSegs) return;
    const last = segments[segments.length - 1];
    const nextFrom = last ? Math.min(totalChapters, last.to_chapter + 1) : 1;
    const usedFiles = new Set(segments.map((s) => s.file));
    const nextTrack =
      tracks.find((t) => !usedFiles.has(t.file) && !usedFiles.has(t.fileName)) ||
      defaultDuo?.[1] ||
      tracks[0];
    const nextFile = nextTrack?.file || '';
    const nextSeg: DraftBgmSegment = {
      file: nextFile,
      from_chapter: nextFrom,
      to_chapter: totalChapters,
      gain_db: /kaleetan/i.test(nextFile) ? -29.5 : gainDb,
    };
    setSegments((prev) => [...prev, nextSeg]);
    setActiveSegIdx(segments.length);
    setEnabled(true);
  };

  const handleRemoveSegment = (idx: number) => {
    if (segments.length <= 1) return;
    setSegments((prev) => prev.filter((_, i) => i !== idx));
    setActiveSegIdx((cur) => Math.max(0, Math.min(cur >= idx ? cur - 1 : cur, segments.length - 2)));
  };

  const assignTrackFromLibrary = (track: BgmTrackItem) => {
    setEnabled(true);
    if (bgmMode === 'segments') {
      if (segments.length === 0) {
        const init = buildInitialTwoSegments(tracks, totalChapters, gainDb, track.file);
        init[0].file = track.file;
        setSegments(init);
        setActiveSegIdx(0);
      } else {
        const targetIdx = Math.max(0, Math.min(activeSegIdx, segments.length - 1));
        updateSegment(targetIdx, { file: track.file });
      }
    } else {
      setSelectedFile(track.file);
    }
  };

  const handleToggleAudition = (track: BgmTrackItem) => {
    const el = audioRef.current;
    if (!el) return;
    if (auditionTrackId === track.id && auditionPlaying) {
      el.pause();
      setAuditionPlaying(false);
      return;
    }
    onPauseMainPlayer();
    if (auditionTrackId !== track.id) {
      setAuditionTrackId(track.id);
      setAuditionCurSec(0);
      setAuditionDurSec(track.durationSec || 0);
      el.src = track.streamUrl;
      el.currentTime = 0;
    }
    el.play()
      .then(() => setAuditionPlaying(true))
      .catch((err) => {
        setAuditionPlaying(false);
        onToast(`试听播放失败：${err instanceof Error ? err.message : String(err)}`);
      });
  };

  const handleScrubAudition = (nextSec: number) => {
    const el = audioRef.current;
    setAuditionCurSec(nextSec);
    if (el && Number.isFinite(nextSec)) {
      try {
        el.currentTime = nextSec;
      } catch {
        // ignore
      }
    }
  };

  const handleOpenSharedDir = async () => {
    try {
      if (desktop?.openSharedBgmDir) {
        const res = await desktop.openSharedBgmDir();
        if (res.dir) setSharedDir(res.dir);
        if (res.error) {
          onToast(`打开共享曲库失败：${res.error}`);
        } else {
          onToast('已在 Finder 打开全局共享 BGM 目录');
        }
        return;
      }
      let targetDir = sharedDir;
      try {
        const ensured = await workspaceApi.ensureSharedBgmDir();
        if (ensured.sharedDir) targetDir = ensured.sharedDir;
      } catch (e) {
        if (!targetDir) throw e;
      }
      setSharedDir(targetDir);
      if (desktop && targetDir) {
        const openErr = await desktop.openPath(targetDir);
        if (typeof openErr === 'string' && openErr.trim()) {
          onToast(`打开共享曲库失败：${openErr}`);
        } else {
          onToast('已在 Finder 打开全局共享 BGM 目录');
        }
        return;
      }
      if (targetDir && navigator.clipboard) {
        await navigator.clipboard.writeText(targetDir);
        onToast(`已复制共享曲库目录：${targetDir}`);
      } else {
        onToast(`共享曲库目录：${targetDir}`);
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      onToast(
        raw === 'Not Found' || raw.includes('404')
          ? '后台进程尚未重启，请按 ⌘Q 重启一次 Video Studio.app'
          : `打开共享曲库失败：${raw}`
      );
    }
  };

  const applyImportedTrack = (imported: BgmTrackItem, nextTracks: BgmTrackItem[]) => {
    setTracks(nextTracks);
    setEnabled(true);
    if (bgmMode === 'segments' && segments.length > 0) {
      const targetIdx = Math.max(0, Math.min(activeSegIdx, segments.length - 1));
      updateSegment(targetIdx, { file: imported.file });
    } else {
      setSelectedFile(imported.file);
    }
    onToast(`已导入曲库：${imported.fileName}`);
  };

  const handleImportClick = async () => {
    setErrMsg('');
    if (desktop) {
      try {
        const picked = await desktop.pickAssetDialog('audio');
        if (!picked) return;
        setImporting(true);
        const res = await workspaceApi.importBgmPath(picked, importScope);
        if (res.ok && res.imported) {
          applyImportedTrack(res.imported, res.tracks || []);
        }
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        setErrMsg(
          raw === 'Not Found' || raw.includes('404')
            ? '当前后台服务进程为旧版本（尚未加载 BGM API），请按 ⌘Q 重启一次 Video Studio.app 即可生效'
            : raw
        );
      } finally {
        setImporting(false);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleBrowserFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setImporting(true);
    setErrMsg('');
    try {
      const nativePath = desktop?.getPathForFile ? desktop.getPathForFile(f) : '';
      const res = nativePath
        ? await workspaceApi.importBgmPath(nativePath, importScope)
        : await workspaceApi.importBgmBase64(f.name, await fileToBase64(f), importScope);
      if (res.ok && res.imported) {
        applyImportedTrack(res.imported, res.tracks || []);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  const toggleMuteScene = (sceneId: string) => {
    setMuteScenes((prev) => (prev.includes(sceneId) ? prev.filter((id) => id !== sceneId) : [...prev, sceneId]));
  };

  const selectChapterCardMutes = () => {
    setMuteScenes(scenes.filter((s) => s.primitive === 'chapter_card').map((s) => s.id));
  };

  const handleSubmit = async (remixPreview: boolean) => {
    const cleanSegments = segments
      .map((s) => ({
        file: s.file.trim(),
        from_chapter: Math.max(1, Math.min(totalChapters, s.from_chapter)),
        to_chapter: Math.max(1, Math.min(totalChapters, Math.max(s.from_chapter, s.to_chapter))),
        gain_db: clampGain(s.gain_db),
      }))
      .filter((s) => Boolean(s.file));

    if (enabled) {
      if (bgmMode === 'segments' && cleanSegments.length === 0) {
        setErrMsg('请至少为 1 个分段选择背景音乐曲目，或将 BGM 开关设为关闭');
        return;
      }
      if (bgmMode === 'single' && !selectedFile.trim()) {
        setErrMsg('请先选择或导入一首背景音乐曲目，或将 BGM 开关设为关闭');
        return;
      }
    }
    stopAudition();
    setErrMsg('');
    const tStart = performance.now();
    if (remixPreview) {
      setRemixSnap(null);
      setRemixDoneText('');
      setRemixStage('working');
      setRemixing(true);
      onRemixingChange?.(true);
    } else {
      setSavingOnly(true);
    }
    try {
      const payload =
        bgmMode === 'segments'
          ? {
              enabled,
              mode: 'segments' as const,
              file: cleanSegments[0]?.file || '',
              gain_db: cleanSegments[0]?.gain_db ?? gainDb,
              duck_db: duckDb,
              crossfade_sec: crossfadeSec,
              segments: cleanSegments,
              mute_scenes: muteScenes,
              remixPreview,
            }
          : {
              enabled,
              mode: 'single' as const,
              file: selectedFile.trim(),
              gain_db: gainDb,
              duck_db: duckDb,
              mute_scenes: muteScenes,
              remixPreview,
            };
      const submitContext = latestContextKeyRef.current;
      const res = await workspaceApi.saveProjectBgm(payload);
      if (latestContextKeyRef.current !== submitContext) {
        return;
      }
      onBgmStatusChange?.(Boolean(res.bgm?.enabled));
      if (remixPreview) {
        setRemixStage('reloading');
      }
      await onBgmSaved(res);
      if (remixPreview) {
        const totalSec = ((res.elapsedMs || performance.now() - tStart) / 1000).toFixed(1);
        setRemixElapsedSec(Number(totalSec));
        setRemixDoneText(
          res.remixed
            ? `预览音频重混完成，已无缝热刷新至当前播放位置 (${totalSec}s)`
            : res.message || `BGM 配置已保存 (${totalSec}s)`
        );
        setRemixStage('done');
        onRemixingChange?.(false);
        await new Promise<void>((resolve) => window.setTimeout(resolve, 560));
        onClose();
      }
    } catch (err) {
      setRemixStage('idle');
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      onRemixingChange?.(false);
      setRemixing(false);
      setSavingOnly(false);
    }
  };

  const projectTracks = useMemo(() => tracks.filter((t) => t.scope === 'project'), [tracks]);
  const sharedTracks = useMemo(() => tracks.filter((t) => t.scope === 'shared'), [tracks]);
  const hasCustomUnlistedFile = useMemo(
    () => Boolean(selectedFile && !tracks.some((t) => t.file === selectedFile || t.fileName === selectedFile)),
    [selectedFile, tracks]
  );

  // Chapter coverage diagnostics for multi-segment mode
  const chapterCoverage = useMemo(() => {
    if (bgmMode !== 'segments') return { cells: [], coveredCount: 0, overlapChapters: [] as number[], uncoveredChapters: [] as number[] };
    const cells = chapters.map((ch) => {
      const owners: number[] = [];
      segments.forEach((seg, sIdx) => {
        if (seg.file && ch.index >= seg.from_chapter && ch.index <= seg.to_chapter) {
          owners.push(sIdx);
        }
      });
      return { chapterIndex: ch.index, title: ch.title, owners };
    });
    const coveredCount = cells.filter((c) => c.owners.length > 0).length;
    const overlapChapters = cells.filter((c) => c.owners.length > 1).map((c) => c.chapterIndex);
    const uncoveredChapters = cells.filter((c) => c.owners.length === 0).map((c) => c.chapterIndex);
    return { cells, coveredCount, overlapChapters, uncoveredChapters };
  }, [bgmMode, chapters, segments]);

  if (!isOpen) return null;

  const busy = remixing || savingOnly || importing || remixStage === 'done';

  const fallbackPct = Math.min(84, Math.round(14 + 70 * (1 - Math.exp(-remixElapsedSec / 2.2))));
  const backendPct = remixSnap?.percent || 0;
  const displayPct =
    remixStage === 'done'
      ? 100
      : remixStage === 'reloading'
      ? 94
      : Math.max(12, backendPct, fallbackPct);

  const activeStepIdx =
    remixStage === 'done'
      ? 5
      : remixStage === 'reloading'
      ? 4
      : remixSnap?.phase === 'mastering_bundle' || displayPct >= 82
      ? 3
      : remixSnap?.phase === 'mixing_chapter' || remixSnap?.phase === 'loading_engine' || displayPct >= 20
      ? 2
      : 1;

  const chapterBadge =
    remixSnap && remixSnap.chapterTotal > 0
      ? ` (${Math.min(remixSnap.chapterTotal, Math.max(1, remixSnap.chapterCurrent || 1))}/${remixSnap.chapterTotal})`
      : '';

  const liveStepTitle =
    remixStage === 'done'
      ? remixDoneText || '预览音频已热刷新'
      : remixStage === 'reloading'
      ? '正在将新混音热加载至播放器并恢复播放进度…'
      : remixSnap?.stepLabel
      ? remixSnap.stepLabel
      : activeStepIdx === 1
      ? '正在校验并原子写入工程 BGM 配置…'
      : activeStepIdx === 2
      ? '正在复用配音缓存并重混章节闪避音轨…'
      : '正在封装连续预览主音轨 (M4A)…';

  const renderTrackOptions = (currentVal: string) => {
    const unlisted = Boolean(currentVal && !tracks.some((t) => t.file === currentVal || t.fileName === currentVal));
    return (
      <>
        <option value="">— 请选择 BGM 曲目 —</option>
        {unlisted && <option value={currentVal}>{currentVal} (工程当前引用)</option>}
        {projectTracks.length > 0 && (
          <optgroup label="当前工程曲库 (assets/bgm)">
            {projectTracks.map((t) => (
              <option key={t.id} value={t.file}>
                {t.fileName} ({formatAudioSec(t.durationSec)})
              </option>
            ))}
          </optgroup>
        )}
        {sharedTracks.length > 0 && (
          <optgroup label="全局共享曲库 (_shared_audio/bgm)">
            {sharedTracks.map((t) => (
              <option key={t.id} value={t.file}>
                {t.fileName} ({formatAudioSec(t.durationSec)})
              </option>
            ))}
          </optgroup>
        )}
      </>
    );
  };

  return (
    <div className="vs-modal-backdrop" onClick={() => !busy && (stopAudition(), onClose())}>
      <div
        className="vs-modal"
        style={{ width: 'min(620px, 94vw)', maxHeight: 'min(700px, 88vh)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <audio
          ref={audioRef}
          preload="metadata"
          onTimeUpdate={(e) => setAuditionCurSec(e.currentTarget.currentTime || 0)}
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
              setAuditionDurSec(e.currentTarget.duration);
            }
          }}
          onEnded={() => setAuditionPlaying(false)}
          onPause={() => setAuditionPlaying(false)}
          onPlay={() => setAuditionPlaying(true)}
          style={{ display: 'none' }}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept=".mp3,.wav,.m4a,.ogg,.flac,audio/*"
          onChange={handleBrowserFileChange}
          style={{ display: 'none' }}
        />

        <div className="vs-modal-hdr">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconMusic size={14} />
            背景音乐与闪避混音 (BGM)
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="rv-mini"
              onClick={() => void loadLibrary(true)}
              disabled={loadingLib || busy}
              title="重新扫描全局共享库与当前工程 assets/bgm 目录"
            >
              <IconRefresh size={11} />
              刷新曲库
            </button>
            <button
              type="button"
              className="rv-mini"
              onClick={() => {
                stopAudition();
                onClose();
              }}
              disabled={busy}
            >
              <IconX size={12} />
            </button>
          </div>
        </div>

        <div
          className="vs-modal-body"
          style={{
            gap: 11,
            opacity: remixing || remixStage === 'done' ? 0.56 : 1,
            pointerEvents: busy ? 'none' : 'auto',
            transition: 'opacity 0.16s ease',
          }}
        >
          {/* 1. Master Enable Toggle + Single vs Multi-Segment Relay Mode */}
          <div className="vs-me-card" style={{ gap: 9, padding: '9px 12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: '#FFFFFF' }}>启用工程背景音乐 (bgm.enabled)</span>
                <span style={{ fontSize: 11, color: '#888888' }}>
                  开关、切歌或双曲接力仅重混章节音轨，100% 复用现有配音与录屏缓存
                </span>
              </div>
              <div className="vs-edition-pills">
                <button
                  type="button"
                  className={`vs-ed-pill ${enabled ? 'active' : ''}`}
                  onClick={() => handleToggleEnabled(true)}
                  disabled={busy}
                >
                  开启 BGM
                </button>
                <button
                  type="button"
                  className={`vs-ed-pill ${!enabled ? 'active' : ''}`}
                  onClick={() => handleToggleEnabled(false)}
                  disabled={busy}
                >
                  关闭
                </button>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                paddingTop: 8,
                borderTop: '1px solid #1C1C1C',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11.5, color: '#A0A0A0' }}>编排模式</span>
                <div className="vs-edition-pills">
                  <button
                    type="button"
                    className={`vs-ed-pill ${bgmMode === 'single' ? 'active' : ''}`}
                    onClick={() => handleSwitchMode('single')}
                    disabled={busy}
                  >
                    单曲全片
                  </button>
                  <button
                    type="button"
                    className={`vs-ed-pill ${bgmMode === 'segments' ? 'active' : ''}`}
                    onClick={() => handleSwitchMode('segments')}
                    disabled={busy}
                  >
                    多曲分章接力
                  </button>
                </div>
              </div>
              {defaultPiano && (
                <button
                  type="button"
                  className="rv-mini"
                  onClick={handleApplyDefaultPiano}
                  disabled={busy}
                  title="自动配置默认全片单曲钢琴 BGM：The Temperature of the Air On the Bow of the Kaleetan (-29.5dB, duck -7dB)"
                >
                  <IconMusic size={10} />
                  一键默认钢琴曲
                </button>
              )}
            </div>
          </div>

          {/* 2. Multi-Track Chapter-Relay Segment Builder (segments mode) */}
          {bgmMode === 'segments' && (
            <div className="vs-me-card" style={{ gap: 9, opacity: enabled ? 1 : 0.62 }}>
              <div className="vs-me-card-hdr" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <IconMusic size={13} />
                  分章接力段落 ({segments.length} 段 · 覆盖 {chapterCoverage.coveredCount}/{totalChapters} 章)
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ fontSize: 10.5, color: '#888888' }}>段间过渡</span>
                  <div className="vs-edition-pills">
                    {CROSSFADE_PRESETS.map((cp) => (
                      <button
                        key={cp.value}
                        type="button"
                        className={`vs-ed-pill ${Math.abs(crossfadeSec - cp.value) < 0.05 ? 'active' : ''}`}
                        onClick={() => setCrossfadeSec(cp.value)}
                        disabled={busy}
                      >
                        {cp.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="rv-mini"
                    onClick={handleAddSegment}
                    disabled={busy || segments.length >= Math.max(2, totalChapters)}
                    title="新增一段 BGM 接力曲目"
                  >
                    <IconPlus size={10} />
                    添加段落
                  </button>
                </div>
              </div>

              {totalChapters > 1 && (
                <div className="vs-bgm-cov-strip" title="各章节当前生效的 BGM 段落映射">
                  {chapterCoverage.cells.map((cell) => {
                    const isOverlap = cell.owners.length > 1;
                    const primary = cell.owners[0];
                    const cls = isOverlap
                      ? 'overlap'
                      : primary !== undefined
                      ? `covered-${primary % 3}`
                      : '';
                    return (
                      <div
                        key={cell.chapterIndex}
                        className={`vs-bgm-cov-cell ${cls}`}
                        title={`Ch${String(cell.chapterIndex).padStart(2, '0')} · ${cell.title} (${
                          isOverlap
                            ? `重叠: 段${cell.owners.map((o) => o + 1).join('/')}`
                            : primary !== undefined
                            ? `段${primary + 1}`
                            : '无 BGM'
                        })`}
                      >
                        <span>Ch{cell.chapterIndex}</span>
                        <span>{isOverlap ? '重叠' : primary !== undefined ? `段${primary + 1}` : '静'}</span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="vs-bgm-seg-list">
                {segments.map((seg, idx) => {
                  const isFocused = activeSegIdx === idx;
                  return (
                    <div
                      key={`seg_${idx}`}
                      className={`vs-bgm-seg-card ${isFocused ? 'active' : ''}`}
                      onClick={() => setActiveSegIdx(idx)}
                    >
                      <div className="vs-bgm-seg-row">
                        <span className="vs-bgm-seg-badge">段{idx + 1}</span>
                        <select
                          className="vs-select"
                          style={{ flex: '1 1 220px', minWidth: 0 }}
                          value={seg.file}
                          onChange={(e) => {
                            updateSegment(idx, { file: e.target.value });
                            if (e.target.value) setEnabled(true);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          disabled={busy}
                        >
                          {renderTrackOptions(seg.file)}
                        </select>
                        {segments.length > 1 && (
                          <button
                            type="button"
                            className="rv-mini"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveSegment(idx);
                            }}
                            disabled={busy}
                            title="移除该段落"
                          >
                            <IconX size={10} />
                          </button>
                        )}
                      </div>

                      <div
                        className="vs-bgm-seg-row"
                        style={{ justifyContent: 'space-between' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          {totalChapters > 1 ? (
                            <>
                              <span style={{ fontSize: 11, color: '#888888' }}>章节范围</span>
                              <select
                                className="vs-bgm-ch-select"
                                value={seg.from_chapter}
                                onChange={(e) => updateSegment(idx, { from_chapter: Number(e.target.value) })}
                                disabled={busy}
                              >
                                {chapters.map((ch) => (
                                  <option key={ch.index} value={ch.index}>
                                    Ch{String(ch.index).padStart(2, '0')}
                                  </option>
                                ))}
                              </select>
                              <span style={{ fontSize: 11, color: '#666666' }}>—</span>
                              <select
                                className="vs-bgm-ch-select"
                                value={seg.to_chapter}
                                onChange={(e) => updateSegment(idx, { to_chapter: Number(e.target.value) })}
                                disabled={busy}
                              >
                                {chapters.map((ch) => (
                                  <option key={ch.index} value={ch.index}>
                                    Ch{String(ch.index).padStart(2, '0')}
                                  </option>
                                ))}
                              </select>
                            </>
                          ) : (
                            <span className="vs-budget-pill">单章工程：自动按段均分并平滑过渡</span>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          <span style={{ fontSize: 11, color: '#888888' }}>音量</span>
                          <button
                            type="button"
                            className="rv-mini"
                            style={{ padding: '1px 6px' }}
                            onClick={() => updateSegment(idx, { gain_db: seg.gain_db - 0.5 })}
                            disabled={busy || seg.gain_db <= -48}
                            title="降低 0.5 dB"
                          >
                            -
                          </button>
                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: '#FFFFFF',
                              fontFamily: '"SF Mono", Menlo, monospace',
                              minWidth: 54,
                              textAlign: 'center',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {seg.gain_db.toFixed(1)} dB
                          </span>
                          <button
                            type="button"
                            className="rv-mini"
                            style={{ padding: '1px 6px' }}
                            onClick={() => updateSegment(idx, { gain_db: seg.gain_db + 0.5 })}
                            disabled={busy || seg.gain_db >= -12}
                            title="提高 0.5 dB"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {(chapterCoverage.overlapChapters.length > 0 || chapterCoverage.uncoveredChapters.length > 0) &&
                totalChapters > 1 && (
                  <div style={{ fontSize: 11, color: '#A0A0A0', display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    {chapterCoverage.overlapChapters.length > 0 && (
                      <span style={{ color: 'var(--amber)' }}>
                        章节重叠：Ch{chapterCoverage.overlapChapters.join(', Ch')}（按靠前段落生效）
                      </span>
                    )}
                    {chapterCoverage.uncoveredChapters.length > 0 && (
                      <span>未覆盖章节：Ch{chapterCoverage.uncoveredChapters.join(', Ch')}（保持纯人声）</span>
                    )}
                  </div>
                )}
            </div>
          )}

          {/* 3. Track Library + Inline Audition + Local Import */}
          <div className="vs-me-card" style={{ gap: 9 }}>
            <div className="vs-me-card-hdr">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <IconVolume size={13} />
                曲库选择与原曲试听 ({tracks.length})
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <div className="vs-edition-pills" title="选择导入本地音乐的目标曲库位置">
                  <button
                    type="button"
                    className={`vs-ed-pill ${importScope === 'shared' ? 'active' : ''}`}
                    onClick={() => setImportScope('shared')}
                    disabled={busy}
                  >
                    导入全局
                  </button>
                  <button
                    type="button"
                    className={`vs-ed-pill ${importScope === 'project' ? 'active' : ''}`}
                    onClick={() => setImportScope('project')}
                    disabled={busy}
                  >
                    导入工程
                  </button>
                </div>
                <button
                  type="button"
                  className={`rv-mini ${importing ? 'is-loading' : ''}`}
                  onClick={handleImportClick}
                  disabled={busy}
                >
                  {importing ? <IconSpinner size={11} /> : <IconPlus size={11} />}
                  {importing ? '导入中…' : '导入本地音乐'}
                </button>
                <button
                  type="button"
                  className="rv-mini"
                  onClick={handleOpenSharedDir}
                  disabled={busy}
                  title={sharedDir ? `打开全局共享曲库：${sharedDir}` : '打开全局共享曲库目录'}
                >
                  <IconFolder size={11} />
                  共享目录
                </button>
              </div>
            </div>

            {bgmMode === 'single' ? (
              <select
                className="vs-select"
                value={selectedFile}
                onChange={(e) => {
                  setSelectedFile(e.target.value);
                  if (e.target.value) setEnabled(true);
                }}
                disabled={busy}
              >
                {hasCustomUnlistedFile ? renderTrackOptions(selectedFile) : renderTrackOptions('')}
              </select>
            ) : (
              <div style={{ fontSize: 11, color: '#888888' }}>
                点击下方曲目将直接指派给当前选中的「段{Math.min(activeSegIdx + 1, Math.max(1, segments.length))}」；点击播放键试听原曲
              </div>
            )}

            {tracks.length === 0 ? (
              <div
                style={{
                  padding: '12px 10px',
                  borderRadius: 6,
                  border: '1px dashed #2A2A2A',
                  background: '#050505',
                  fontSize: 11.5,
                  color: '#888888',
                  textAlign: 'center',
                }}
              >
                {loadingLib
                  ? '正在扫描全局与工程曲库…'
                  : '曲库暂无音频文件，点击上方「导入本地音乐」可将无版权 MP3/WAV 一键拷入曲库'}
              </div>
            ) : (
              <div className="vs-bgm-track-list">
                {tracks.map((track) => {
                  const assignedSegNums =
                    bgmMode === 'segments'
                      ? segments
                          .map((s, idx) =>
                            s.file === track.file || (track.scope === 'shared' && s.file === track.fileName)
                              ? idx + 1
                              : 0
                          )
                          .filter((n) => n > 0)
                      : [];
                  const isSelected =
                    bgmMode === 'segments'
                      ? assignedSegNums.length > 0
                      : selectedFile === track.file || (track.scope === 'shared' && selectedFile === track.fileName);
                  const isThisAudition = auditionTrackId === track.id;
                  const effDur = Math.max(
                    1,
                    isThisAudition && auditionDurSec > 0 ? auditionDurSec : track.durationSec || 1
                  );

                  return (
                    <div
                      key={track.id}
                      className={`vs-bgm-track-row ${isSelected ? 'selected' : ''}`}
                      onClick={() => assignTrackFromLibrary(track)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: '1 1 auto' }}>
                          <button
                            type="button"
                            className={`rv-mini ${isThisAudition && auditionPlaying ? 'active' : ''}`}
                            style={{ padding: '3px 6px', flexShrink: 0 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleAudition(track);
                            }}
                            title="试听原曲（自动暂停主视频播放器）"
                          >
                            {isThisAudition && auditionPlaying ? <IconPause size={10} /> : <IconPlay size={10} />}
                          </button>
                          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: isSelected ? 600 : 500,
                                color: isSelected ? '#FFFFFF' : '#D4D4D4',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                              title={track.fileName}
                            >
                              {track.fileName}
                            </span>
                            {track.note && (
                              <span
                                style={{
                                  fontSize: 10.5,
                                  color: '#7A7A7A',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                                title={track.note}
                              >
                                {track.note}
                              </span>
                            )}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                          {assignedSegNums.map((sn) => (
                            <span key={sn} className="vs-bgm-track-seg-pill">
                              段{sn}
                            </span>
                          ))}
                          <span className="vs-budget-pill">{track.scope === 'project' ? '工程' : '全局'}</span>
                          <span
                            style={{
                              fontSize: 11,
                              color: '#888888',
                              fontFamily: '"SF Mono", Menlo, monospace',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {formatAudioSec(track.durationSec)} · {formatBytes(track.sizeBytes)}
                          </span>
                          {bgmMode === 'single' && isSelected && (
                            <span style={{ color: 'var(--emerald-text)', display: 'inline-flex' }}>
                              <IconCheck size={12} />
                            </span>
                          )}
                        </div>
                      </div>

                      {isThisAudition && (
                        <div
                          style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 4 }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="range"
                            className="vs-bgm-range"
                            min={0}
                            max={effDur}
                            step={0.2}
                            value={Math.min(effDur, auditionCurSec)}
                            onChange={(e) => handleScrubAudition(Number(e.target.value))}
                          />
                          <span
                            style={{
                              fontSize: 10.5,
                              color: '#A0A0A0',
                              fontFamily: '"SF Mono", Menlo, monospace',
                              fontVariantNumeric: 'tabular-nums',
                              flexShrink: 0,
                            }}
                          >
                            {formatAudioSec(auditionCurSec)} / {formatAudioSec(effDur)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. Gain (single mode), Voice Ducking & Twist Mute Scenes */}
          <div className="vs-me-card" style={{ gap: 10, opacity: enabled ? 1 : 0.62 }}>
            {bgmMode === 'single' && (
              <div className="vs-me-field">
                <div className="vs-me-label-row">
                  <span>基准音量 (gain_db)</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    {GAIN_PRESETS.map((gp) => (
                      <button
                        key={gp.value}
                        type="button"
                        className={`vs-ed-pill ${Math.abs(gainDb - gp.value) < 0.26 ? 'active' : ''}`}
                        style={{ border: '1px solid #262626' }}
                        onClick={() => setGainDb(gp.value)}
                        disabled={busy}
                      >
                        {gp.label}
                      </button>
                    ))}
                    <span style={{ color: '#FFFFFF', fontWeight: 600, minWidth: 54, textAlign: 'right' }}>
                      {gainDb.toFixed(1)} dB
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  className="vs-bgm-range"
                  min={-48}
                  max={-12}
                  step={0.5}
                  value={gainDb}
                  onChange={(e) => setGainDb(Number(e.target.value))}
                  disabled={busy}
                />
              </div>
            )}

            <div className="vs-me-field">
              <div className="vs-me-label-row">
                <span>人声闪避压低 (duck_db · 口播时自动避让人声)</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  {([-10, -7, -4, 0] as const).map((dv) => (
                    <button
                      key={dv}
                      type="button"
                      className={`vs-ed-pill ${Math.abs(duckDb - dv) < 0.26 ? 'active' : ''}`}
                      style={{ border: '1px solid #262626' }}
                      onClick={() => setDuckDb(dv)}
                      disabled={busy}
                    >
                      {dv === -7 ? '-7 标准' : `${dv} dB`}
                    </button>
                  ))}
                  <span style={{ color: '#FFFFFF', fontWeight: 600, minWidth: 54, textAlign: 'right' }}>
                    {duckDb.toFixed(1)} dB
                  </span>
                </div>
              </div>
              <input
                type="range"
                className="vs-bgm-range"
                min={-24}
                max={0}
                step={0.5}
                value={duckDb}
                onChange={(e) => setDuckDb(Number(e.target.value))}
                disabled={busy}
              />
            </div>

            {scenes.length > 0 && (
              <div className="vs-me-field" style={{ gap: 6 }}>
                <div className="vs-me-label-row">
                  <span>反转静音幕 (mute_scenes · 已选 {muteScenes.length} 幕)</span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button type="button" className="rv-mini" onClick={selectChapterCardMutes} disabled={busy}>
                      默认章节卡
                    </button>
                    <button
                      type="button"
                      className="rv-mini"
                      onClick={() => setMuteScenes([])}
                      disabled={busy || muteScenes.length === 0}
                    >
                      清空
                    </button>
                  </div>
                </div>
                <div className="vs-bgm-scene-chips">
                  {scenes.map((sc) => {
                    const checked = muteScenes.includes(sc.id);
                    const isCard = sc.primitive === 'chapter_card';
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        className={`vs-bgm-scene-chip ${checked ? 'selected' : ''}`}
                        onClick={() => toggleMuteScene(sc.id)}
                        disabled={busy}
                        title={`Ch${String(sc.chapterIndex).padStart(2, '0')} · ${sc.id} (${sc.primitive}) ${sc.label}`}
                      >
                        <span>{sc.id}</span>
                        {isCard && <span className="vs-bgm-chip-tag">卡</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {isDryPreview && (
            <div className="vs-me-banner amber" style={{ fontSize: 11.5 }}>
              <span>当前为无声排版预览 (--dry-preview)：保存后将在生成真声预览 (--preview) 或导出成片时自动混入 BGM。</span>
            </div>
          )}

          {errMsg && (
            <div className="vs-me-banner coral">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <IconAlert size={13} />
                {errMsg}
              </span>
            </div>
          )}
        </div>

        {remixStage !== 'idle' && (
          <div
            className={`vs-bgm-progress-card ${remixStage === 'done' ? 'done' : ''}`}
            role="status"
            aria-live="polite"
          >
            <div className="vs-bgm-progress-hdr">
              <span className="vs-bgm-progress-title" title={liveStepTitle}>
                {remixStage === 'done' ? <IconCheck size={13} /> : <IconSpinner size={13} />}
                <span>{liveStepTitle}</span>
              </span>
              <span className="vs-bgm-progress-meta">
                {displayPct}% · {remixElapsedSec.toFixed(1)}s
              </span>
            </div>
            <div className="vs-bgm-progress-track">
              <div
                className={`vs-bgm-progress-fill ${remixStage === 'done' ? '' : 'shimmer'}`}
                style={{ width: `${displayPct}%` }}
              />
            </div>
            <div className="vs-bgm-steps">
              {(
                [
                  { idx: 1, label: '1. 写入配置' },
                  { idx: 2, label: `2. 章节闪避混音${chapterBadge}` },
                  { idx: 3, label: '3. 封装主音轨' },
                  { idx: 4, label: '4. 热刷新播放器' },
                ] as const
              ).map((st) => {
                const isStepDone = activeStepIdx > st.idx;
                const isStepActive = activeStepIdx === st.idx;
                return (
                  <span
                    key={st.idx}
                    className={`vs-bgm-step-pill ${isStepDone ? 'done' : isStepActive ? 'active' : ''}`}
                  >
                    {isStepDone ? <IconCheck size={10} /> : isStepActive ? <IconSpinner size={10} /> : null}
                    {st.label}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        <div
          className="vs-modal-footer"
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
        >
          <button
            type="button"
            className="rv-btn"
            onClick={() => {
              stopAudition();
              onClose();
            }}
            disabled={busy}
          >
            取消
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className={`rv-btn ${savingOnly ? 'is-loading' : ''}`}
              onClick={() => void handleSubmit(false)}
              disabled={busy}
              title="仅将 BGM 配置原子写入 video_project.json，不立即重混预览音频"
            >
              {savingOnly && <IconSpinner size={12} />}
              {savingOnly ? '正在保存…' : '仅保存配置'}
            </button>
            <button
              type="button"
              className={`rv-btn amber ${remixing ? 'is-loading' : ''} ${remixStage === 'done' ? 'is-done' : ''}`}
              style={{ padding: '6px 14px', minWidth: 214 }}
              onClick={() => void handleSubmit(true)}
              disabled={busy}
            >
              {remixStage === 'done' ? (
                <>
                  <IconCheck size={12} />
                  已应用到预览 ({remixElapsedSec.toFixed(1)}s)
                </>
              ) : remixing ? (
                <>
                  <IconSpinner size={12} />
                  {remixStage === 'reloading'
                    ? `正在热刷新播放器 (${remixElapsedSec.toFixed(1)}s)…`
                    : `正在重混音轨 (${remixElapsedSec.toFixed(1)}s)…`}
                </>
              ) : (
                '应用到预览（仅重混音频）'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
