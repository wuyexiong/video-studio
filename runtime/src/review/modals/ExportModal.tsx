import React, { useEffect, useState } from 'react';
import {
  getDesktopBridge,
  workspaceApi,
  type BgmTrackItem,
  type EditionSummary,
  type JobInfo,
} from '../desktopBridge';
import {
  IconAlert,
  IconDiff,
  IconFileText,
  IconFilm,
  IconGrid,
  IconMic,
  IconX,
} from '../Icons';

export interface ExportModalProps {
  edition: EditionSummary;
  waveformEnabled?: boolean;
  onClose: () => void;
  onJobStarted: (job: JobInfo) => void;
  onToast: (msg: string) => void;
}

type ExportPreset = 'export-4k60' | 'export-4k30' | 'export-1080p60' | 'export-1080p' | 'preview' | 'dry-preview' | 'export-srt';
type VideoCodec = 'h264' | 'h265';
type EncoderPreset = 'auto' | 'veryfast' | 'faster' | 'medium';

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
  const [codec, setCodec] = useState<VideoCodec>('h265');
  const [crfOpt, setCrfOpt] = useState<'auto' | 17 | 21 | 23>('auto');
  const [x264Preset, setX264Preset] = useState<EncoderPreset>('auto');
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
        payload.codec = codec;
        if (crfOpt !== 'auto') payload.crf = crfOpt;
        if (x264Preset !== 'auto') payload.x264Preset = x264Preset;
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

  const qualitySummary = codec === 'h265' ? 'H.265 CRF 20 · JPEG95 · BT.709' : 'H.264 CRF 19 · JPEG95 · BT.709';
  const presets: Array<{ id: ExportPreset; icon: React.ReactNode; title: string; desc: string; tag: string }> = [
    {
      id: 'export-4k60',
      icon: <IconFilm size={14} />,
      title: '4K60 终版高帧母带 MP4 + SRT',
      desc: `3840×2160 · 60fps · ${qualitySummary} · 60帧网页录屏拆解首选`,
      tag: '60fps',
    },
    {
      id: 'export-4k30',
      icon: <IconFilm size={14} />,
      title: '4K30 终版母带 MP4 + SRT',
      desc: `3840×2160 · 30fps · ${qualitySummary} · Remake/纪实首选，耗时与体积双减半`,
      tag: '推荐',
    },
    {
      id: 'export-1080p60',
      icon: <IconDiff size={14} />,
      title: '1080p60 流畅成片 MP4 + SRT',
      desc: `1920×1080 · 60fps · ${qualitySummary} · 兼顾高帧流畅与轻量体积`,
      tag: '轻量60帧',
    },
    {
      id: 'export-1080p',
      icon: <IconDiff size={14} />,
      title: '1080p30 快速成片 MP4 + SRT',
      desc: `1920×1080 · 30fps · ${qualitySummary} · 适合极速发群审片`,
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
    <div className="vs-modal-backdrop" onClick={() => !submitting && onClose()}>
      <div className="vs-modal" onClick={(e) => e.stopPropagation()}>
        <div className="vs-modal-hdr">
          <span>
            导出与构建 · {edition.title} ({edition.editionId.toUpperCase()})
          </span>
          <button className="rv-mini" onClick={onClose} disabled={submitting}>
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
                <span style={{ fontSize: 11, fontWeight: 500, color: '#A0A0A0' }}>{defaultRuleSummary}</span>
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
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                      <span style={{ color: '#CCCCCC' }}>视频编码 (Codec)</span>
                      <div className="vs-edition-pills">
                        {(['h265', 'h264'] as const).map((val) => (
                          <button
                            key={val}
                            type="button"
                            className={`vs-ed-pill ${codec === val ? 'active' : ''}`}
                            onClick={() => setCodec(val)}
                          >
                            {val === 'h265' ? 'H.265 4K高压缩 (默认)' : 'H.264 兼容兜底'}
                          </button>
                        ))}
                      </div>
                    </div>
                    {codec === 'h265' && (
                      <div style={{ fontSize: 11, color: '#888888', lineHeight: 1.45 }}>
                        输出 *_h265.mp4（NEON 加速 · hvc1 + no-sao + BT.709，体积省 ~30%）；若遇个别网页端上传异常可一键切回 H.264。
                      </div>
                    )}
                  </div>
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
                          {val === 'auto'
                            ? `默认(${codec === 'h265' ? '20' : '19'})`
                            : val === 17
                              ? '17 母带'
                              : val === 21
                                ? '21 轻量'
                                : '23 极小'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: '#CCCCCC' }}>编码速度 ({codec === 'h265' ? 'x265' : 'x264'})</span>
                    <div className="vs-edition-pills">
                      {(['auto', 'veryfast', 'faster', 'medium'] as const).map((val) => (
                        <button
                          key={val}
                          type="button"
                          className={`vs-ed-pill ${x264Preset === val ? 'active' : ''}`}
                          onClick={() => setX264Preset(val)}
                        >
                          {val === 'auto'
                            ? `默认(${codec === 'h265' ? 'fast' : 'medium'})`
                            : val === 'veryfast'
                              ? '极速'
                              : val === 'faster'
                                ? '均衡'
                                : '高压缩'}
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
            <button className="rv-btn" onClick={onClose} disabled={submitting}>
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
