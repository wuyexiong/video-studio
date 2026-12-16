import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatBytes,
  getDesktopBridge,
  workspaceApi,
  type BgmNormalizedConfig,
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
  IconVolume,
  IconX,
} from './Icons';

interface BgmStudioPanelProps {
  isOpen: boolean;
  isDryPreview: boolean;
  mainPlayerIsPlaying: boolean;
  onClose: () => void;
  onPauseMainPlayer: () => void;
  onBgmSaved: (res: SaveProjectBgmResponse) => Promise<void>;
  onBgmStatusChange?: (enabled: boolean) => void;
  onToast: (msg: string) => void;
}

const GAIN_PRESETS: Array<{ value: number; label: string }> = [
  { value: -31, label: '-31 极轻' },
  { value: -28, label: '-28 纪录片标准' },
  { value: -25, label: '-25 动感' },
];

function formatAudioSec(sec: number): string {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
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
  isDryPreview,
  mainPlayerIsPlaying,
  onClose,
  onPauseMainPlayer,
  onBgmSaved,
  onBgmStatusChange,
  onToast,
}) => {
  const desktop = getDesktopBridge();

  const [loadingLib, setLoadingLib] = useState<boolean>(false);
  const [tracks, setTracks] = useState<BgmTrackItem[]>([]);
  const [scenes, setScenes] = useState<BgmSceneOption[]>([]);
  const [sharedDir, setSharedDir] = useState<string>('');
  const [hadInitialBgmFile, setHadInitialBgmFile] = useState<boolean>(false);

  const [enabled, setEnabled] = useState<boolean>(false);
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [gainDb, setGainDb] = useState<number>(-28.0);
  const [duckDb, setDuckDb] = useState<number>(-7.0);
  const [muteScenes, setMuteScenes] = useState<string[]>([]);
  const [importScope, setImportScope] = useState<'shared' | 'project'>('shared');

  const [importing, setImporting] = useState<boolean>(false);
  const [savingOnly, setSavingOnly] = useState<boolean>(false);
  const [remixing, setRemixing] = useState<boolean>(false);
  const [errMsg, setErrMsg] = useState<string>('');

  // Inline track audition state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [auditionTrackId, setAuditionTrackId] = useState<string>('');
  const [auditionPlaying, setAuditionPlaying] = useState<boolean>(false);
  const [auditionCurSec, setAuditionCurSec] = useState<number>(0);
  const [auditionDurSec, setAuditionDurSec] = useState<number>(0);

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

  const applyLoadedConfig = useCallback(
    (cfg: BgmNormalizedConfig, loadedTracks: BgmTrackItem[], loadedScenes: BgmSceneOption[]) => {
      setEnabled(Boolean(cfg.enabled));
      const hasFile = Boolean(cfg.file);
      setHadInitialBgmFile(hasFile);
      if (hasFile) {
        setSelectedFile(cfg.file);
      } else if (loadedTracks.length > 0) {
        setSelectedFile(loadedTracks[0].file);
      } else {
        setSelectedFile('');
      }
      setGainDb(Number.isFinite(cfg.gain_db) ? cfg.gain_db : -28.0);
      setDuckDb(Number.isFinite(cfg.duck_db) ? cfg.duck_db : -7.0);
      if (hasFile || (Array.isArray(cfg.mute_scenes) && cfg.mute_scenes.length > 0)) {
        setMuteScenes(Array.isArray(cfg.mute_scenes) ? cfg.mute_scenes : []);
      } else {
        const chapterCardIds = loadedScenes.filter((s) => s.primitive === 'chapter_card').map((s) => s.id);
        setMuteScenes(chapterCardIds);
      }
      onBgmStatusChange?.(Boolean(cfg.enabled));
    },
    [onBgmStatusChange]
  );

  const loadLibrary = useCallback(
    async (keepDraft = false) => {
      setLoadingLib(true);
      setErrMsg('');
      try {
        const res = await workspaceApi.getBgmLibrary();
        if (res.ok) {
          setTracks(res.tracks || []);
          setScenes(res.scenes || []);
          setSharedDir(res.sharedDir || '');
          if (!keepDraft) {
            applyLoadedConfig(res.currentBgm, res.tracks || [], res.scenes || []);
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
    if (isOpen) {
      void loadLibrary(false);
    } else {
      stopAudition();
    }
  }, [isOpen, loadLibrary, stopAudition]);

  // Pause inline BGM audition immediately if user resumes the main Remotion video player
  useEffect(() => {
    if (mainPlayerIsPlaying && auditionPlaying) {
      stopAudition();
    }
  }, [mainPlayerIsPlaying, auditionPlaying, stopAudition]);

  useEffect(() => {
    return () => {
      stopAudition();
    };
  }, [stopAudition]);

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

  const handleToggleEnabled = (nextVal: boolean) => {
    setEnabled(nextVal);
    if (nextVal) {
      if (!selectedFile && tracks.length > 0) {
        setSelectedFile(tracks[0].file);
      }
      if (!hadInitialBgmFile && muteScenes.length === 0) {
        const chapterCards = scenes.filter((s) => s.primitive === 'chapter_card').map((s) => s.id);
        if (chapterCards.length > 0) setMuteScenes(chapterCards);
      }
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

  const handleImportClick = async () => {
    setErrMsg('');
    if (desktop) {
      try {
        const picked = await desktop.pickAssetDialog('audio');
        if (!picked) return;
        setImporting(true);
        const res = await workspaceApi.importBgmPath(picked, importScope);
        if (res.ok && res.imported) {
          setTracks(res.tracks || []);
          setSelectedFile(res.imported.file);
          setEnabled(true);
          onToast(`已导入曲库：${res.imported.fileName}`);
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
        setTracks(res.tracks || []);
        setSelectedFile(res.imported.file);
        setEnabled(true);
        onToast(`已导入曲库：${res.imported.fileName}`);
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
    if (enabled && !selectedFile.trim()) {
      setErrMsg('请先选择或导入一首背景音乐曲目，或将 BGM 开关设为关闭');
      return;
    }
    stopAudition();
    setErrMsg('');
    if (remixPreview) setRemixing(true);
    else setSavingOnly(true);
    try {
      const res = await workspaceApi.saveProjectBgm({
        enabled,
        file: selectedFile.trim(),
        gain_db: gainDb,
        duck_db: duckDb,
        mute_scenes: muteScenes,
        remixPreview,
      });
      onBgmStatusChange?.(Boolean(res.bgm?.enabled));
      await onBgmSaved(res);
      if (remixPreview) {
        onClose();
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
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

  if (!isOpen) return null;

  const busy = remixing || savingOnly || importing;

  return (
    <div className="vs-modal-backdrop" onClick={() => !busy && (stopAudition(), onClose())}>
      <div
        className="vs-modal"
        style={{ width: 'min(580px, 94vw)', maxHeight: 'min(680px, 88vh)' }}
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

        <div className="vs-modal-body" style={{ gap: 12 }}>
          {/* 1. Master Enable Toggle */}
          <div
            className="vs-me-card"
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '9px 12px' }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: '#FFFFFF' }}>启用工程背景音乐 (bgm.enabled)</span>
              <span style={{ fontSize: 11, color: '#888888' }}>
                开关或切歌仅重混章节音轨，100% 复用现有配音与录屏缓存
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

          {/* 2. Track Selector + Audition List + Local Import */}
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
                <button type="button" className="rv-mini" onClick={handleImportClick} disabled={busy}>
                  <IconPlus size={11} />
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

            <select
              className="vs-select"
              value={selectedFile}
              onChange={(e) => {
                setSelectedFile(e.target.value);
                if (e.target.value) setEnabled(true);
              }}
              disabled={busy}
            >
              <option value="">— 请选择 BGM 曲目 —</option>
              {hasCustomUnlistedFile && <option value={selectedFile}>{selectedFile} (工程当前引用)</option>}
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
            </select>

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
                  const isSelected =
                    selectedFile === track.file ||
                    (track.scope === 'shared' && selectedFile === track.fileName);
                  const isThisAudition = auditionTrackId === track.id;
                  const effDur = Math.max(1, isThisAudition && auditionDurSec > 0 ? auditionDurSec : track.durationSec || 1);

                  return (
                    <div
                      key={track.id}
                      className={`vs-bgm-track-row ${isSelected ? 'selected' : ''}`}
                      onClick={() => {
                        setSelectedFile(track.file);
                        setEnabled(true);
                      }}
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
                          {isSelected && (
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

          {/* 3. Gain, Voice Ducking & Twist Mute Scenes */}
          <div className="vs-me-card" style={{ gap: 10, opacity: enabled ? 1 : 0.62 }}>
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
              className="rv-btn"
              onClick={() => void handleSubmit(false)}
              disabled={busy}
              title="仅将 BGM 配置原子写入 video_project.json，不立即重混预览音频"
            >
              {savingOnly ? '保存中…' : '仅保存配置'}
            </button>
            <button
              type="button"
              className="rv-btn amber"
              style={{ padding: '6px 14px' }}
              onClick={() => void handleSubmit(true)}
              disabled={busy}
            >
              {remixing ? '正在重混音频…' : '应用到预览（仅重混音频，~3 秒）'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
