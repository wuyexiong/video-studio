import React, { useEffect } from 'react';
import { AbsoluteFill, Audio, Composition, Freeze, Sequence, staticFile } from 'remotion';
import type { DiffSceneWindow, ReviewSubtitleMode, StudioScene } from './core/types';
import { safeStaticSrc } from './core/motion';
import { ChapterRenderPayload, StudioVideo, hasDistinctPhoneticTts } from './StudioVideo';
import { TOKENS } from './theme/tokens';

const DEFAULT_PAYLOAD: ChapterRenderPayload = {
  fps: 30,
  chapterIndex: 1,
  totalChapters: 1,
  chapterTitle: '章节预览',
  chapterStartOffsetSec: 0,
  chapterDurationSec: 5,
  globalTotalDurationSec: 5,
  audioFile: '',
  scenes: [],
  captions: [],
};

export interface DiffSummaryMeta {
  round?: number;
  changedCount?: number;
  addedCount?: number;
  modifiedCount?: number;
  removedSceneKeys?: string[];
}

export interface StudioPreviewProps {
  [key: string]: unknown;
  projectTitle?: string;
  slug?: string;
  previewKey?: string;
  projectDir?: string;
  publicRoot?: string;
  bundleVersion?: string;
  mode?: 'dry-preview' | 'preview' | 'export';
  previewHud?: boolean;
  reviewSubMode?: ReviewSubtitleMode;
  masterAudioFile?: string;
  chapters?: ChapterRenderPayload[];
  payload?: ChapterRenderPayload;
  diffWindows?: DiffSceneWindow[];
  diffSummary?: DiffSummaryMeta;
}

const isPlaceholderChapters = (chapters?: ChapterRenderPayload[]): boolean => {
  return (
    !Array.isArray(chapters) ||
    chapters.length === 0 ||
    (chapters.length === 1 &&
      chapters[0].scenes.length === 0 &&
      chapters[0].chapterTitle === '章节预览')
  );
};

export function deriveDiffWindowsFromChapters(
  chapters: ChapterRenderPayload[],
  contextSec = 2.0
): DiffSceneWindow[] {
  const out: DiffSceneWindow[] = [];
  for (const ch of chapters) {
    const chDur = Math.max(0.5, ch.chapterDurationSec || 5);
    const scenes = Array.isArray(ch.scenes) ? ch.scenes : [];
    for (const sc of scenes) {
      if (sc.diffStatus !== 'added' && sc.diffStatus !== 'modified') continue;
      const wStart = Math.max(0, (sc.start || 0) - contextSec);
      const wEnd = Math.min(chDur, (sc.end || (sc.start || 0) + (sc.duration || 3)) + contextSec);
      const prev = out.length > 0 ? out[out.length - 1] : undefined;
      if (prev && prev.chapterIndex === ch.chapterIndex && wStart <= prev.clipEndSec + 0.25) {
        prev.clipEndSec = Math.max(prev.clipEndSec, wEnd);
        prev.focusEndSec = Math.max(prev.focusEndSec, sc.end || wEnd);
        prev.sceneIds.push(sc.id);
        prev.primitives.push(sc.primitive);
        if (sc.diffStatus === 'modified') {
          prev.status = 'modified';
        }
        prev.id = `ch${ch.chapterIndex}_${prev.sceneIds.join('_')}`;
      } else {
        out.push({
          id: `ch${ch.chapterIndex}_${sc.id}`,
          chapterIndex: ch.chapterIndex,
          chapterTitle: ch.chapterTitle,
          sceneIds: [sc.id],
          primitives: [sc.primitive],
          status: sc.diffStatus,
          clipStartSec: Number(wStart.toFixed(3)),
          clipEndSec: Number(wEnd.toFixed(3)),
          focusStartSec: sc.start || 0,
          focusEndSec: sc.end || wEnd,
        });
      }
    }
  }
  return out;
}

async function resolvePreviewBundle(props?: StudioPreviewProps): Promise<{
  resolvedList: ChapterRenderPayload[];
  resolvedTitle?: string;
  resolvedSlug?: string;
  resolvedMasterAudio?: string;
  previewKey?: string;
  diffWindows: DiffSceneWindow[];
  diffSummary?: DiffSummaryMeta;
}> {
  const typedProps = (props || {}) as StudioPreviewProps;
  let activeChapters: ChapterRenderPayload[] | null = null;
  let resolvedTitle = typedProps.projectTitle;
  let resolvedSlug = typedProps.slug;
  let resolvedMasterAudio = typedProps.masterAudioFile || '';
  let resolvedDiffWindows: DiffSceneWindow[] | undefined = typedProps.diffWindows;
  let resolvedDiffSummary: DiffSummaryMeta | undefined = typedProps.diffSummary;

  const previewKey =
    typedProps.previewKey || (typedProps.slug ? `preview_${typedProps.slug}` : null);

  // 1. If full chapters were already passed directly via CLI --props (e.g. `remotion still` with preview_<slug>_props.json),
  //    use them directly when no bundleVersion hot-reload fetch is needed; in Studio mode, studio_props.json omits chapters
  //    so we fetch the watched per-project preview_bundle.json.
  if (previewKey && isPlaceholderChapters(typedProps.chapters)) {
    try {
      const ver = typedProps.bundleVersion
        ? `?v=${encodeURIComponent(typedProps.bundleVersion)}`
        : '';
      const res = await fetch(`${staticFile(`${previewKey}/preview_bundle.json`)}${ver}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const diskData = (await res.json()) as StudioPreviewProps;
        if (!isPlaceholderChapters(diskData?.chapters)) {
          activeChapters = diskData.chapters!;
          resolvedTitle = diskData.projectTitle || resolvedTitle;
          resolvedSlug = diskData.slug || resolvedSlug;
          resolvedMasterAudio = diskData.masterAudioFile || resolvedMasterAudio;
          resolvedDiffWindows = diskData.diffWindows || resolvedDiffWindows;
          resolvedDiffSummary = diskData.diffSummary || resolvedDiffSummary;
        }
      }
    } catch {
      // Fall back to CLI --props below
    }
  }

  // 2. Direct CLI --props chapters fallback
  if (!activeChapters && !isPlaceholderChapters(typedProps.chapters)) {
    activeChapters = typedProps.chapters!;
  }

  // 3. Last-resort fallback for manual `npx remotion studio` runs without --props
  if (!activeChapters && !previewKey) {
    try {
      const res = await fetch(staticFile('preview_active.json'));
      if (res.ok) {
        const diskData = (await res.json()) as StudioPreviewProps;
        if (!isPlaceholderChapters(diskData?.chapters)) {
          activeChapters = diskData.chapters!;
          resolvedTitle = diskData.projectTitle || resolvedTitle;
          resolvedSlug = diskData.slug || resolvedSlug;
          resolvedMasterAudio = diskData.masterAudioFile || resolvedMasterAudio;
          resolvedDiffWindows = diskData.diffWindows || resolvedDiffWindows;
          resolvedDiffSummary = diskData.diffSummary || resolvedDiffSummary;
        }
      }
    } catch {
      // Fallback to default placeholder payload
    }
  }

  const resolvedList: ChapterRenderPayload[] =
    activeChapters && activeChapters.length > 0
      ? activeChapters
      : typedProps.payload
      ? [typedProps.payload]
      : [DEFAULT_PAYLOAD];

  const finalDiffWindows =
    Array.isArray(resolvedDiffWindows) && resolvedDiffWindows.length > 0
      ? resolvedDiffWindows
      : deriveDiffWindowsFromChapters(resolvedList);

  return {
    resolvedList,
    resolvedTitle,
    resolvedSlug,
    resolvedMasterAudio,
    previewKey: previewKey || undefined,
    diffWindows: finalDiffWindows,
    diffSummary: resolvedDiffSummary,
  };
}

function useStudioDocumentTitle(slug?: string, projectTitle?: string, suffix = 'Video Studio') {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (slug && projectTitle && projectTitle !== slug) {
        document.title = `[${slug}] ${projectTitle} · ${suffix}`;
      } else {
        const label = projectTitle || slug;
        if (label) {
          document.title = `${label} · ${suffix}`;
        }
      }
    }
  }, [projectTitle, slug, suffix]);
}

export const StudioFullVideo: React.FC<StudioPreviewProps> = ({
  projectTitle,
  slug,
  masterAudioFile,
  chapters,
  payload,
  previewHud = true,
  reviewSubMode,
}) => {
  useStudioDocumentTitle(slug, projectTitle);

  const list =
    Array.isArray(chapters) && chapters.length > 0
      ? chapters
      : payload
      ? [payload]
      : [DEFAULT_PAYLOAD];

  const useMasterAudio = Boolean(masterAudioFile && list.length > 1);
  let cursorFrame = 0;

  return (
    <AbsoluteFill>
      {useMasterAudio ? <Audio src={safeStaticSrc(masterAudioFile!)} /> : null}
      {list.map((ch, idx) => {
        const chFps = ch.fps || 30;
        const chFrames = Math.max(30, Math.round((ch.chapterDurationSec || 5) * chFps));
        const fromFrame = cursorFrame;
        cursorFrame += chFrames;
        const premountFrames = idx > 0 ? Math.min(Math.round(chFps * 2), fromFrame) : 0;
        const chNum = String(ch.chapterIndex || idx + 1).padStart(2, '0');
        const nScenes = Array.isArray(ch.scenes) ? ch.scenes.length : 0;
        const hasDiff = Array.isArray(ch.scenes)
          ? ch.scenes.some((s) => s.diffStatus === 'added' || s.diffStatus === 'modified')
          : false;
        const chLabel = `${hasDiff ? '[DIFF] ' : ''}Ch${chNum} · ${ch.chapterTitle || `Chapter ${idx + 1}`} (${nScenes}幕)`;
        return (
          <Sequence
            key={`ch-${ch.chapterIndex || idx + 1}-${idx}`}
            from={fromFrame}
            durationInFrames={chFrames}
            premountFor={premountFrames}
            name={chLabel}
          >
            <StudioVideo
              payload={ch}
              previewHud={previewHud}
              reviewSubMode={reviewSubMode}
              muteAudio={useMasterAudio}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

export const StudioDiffVideo: React.FC<StudioPreviewProps> = ({
  projectTitle,
  slug,
  chapters,
  diffWindows,
  diffSummary,
  previewHud = true,
  reviewSubMode,
}) => {
  useStudioDocumentTitle(slug, projectTitle, 'Diff Review');

  const list = Array.isArray(chapters) && chapters.length > 0 ? chapters : [DEFAULT_PAYLOAD];
  const windows =
    Array.isArray(diffWindows) && diffWindows.length > 0
      ? diffWindows
      : deriveDiffWindowsFromChapters(list);

  if (windows.length === 0) {
    const roundNum = diffSummary?.round || 1;
    return (
      <AbsoluteFill
        style={{
          backgroundColor: TOKENS.canvas,
          fontFamily: TOKENS.fontSans,
          color: TOKENS.ink,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 20,
          padding: 80,
        }}
      >
        <div
          style={{
            padding: '6px 18px',
            borderRadius: 999,
            background: TOKENS.amberSoft,
            border: `1px solid ${TOKENS.amberBorder}`,
            fontFamily: TOKENS.fontMono,
            fontSize: 20,
            fontWeight: 800,
            color: TOKENS.amber,
          }}
        >
          ROUND {String(roundNum).padStart(2, '0')} · NO DELTA SCENES YET
        </div>
        <div style={{ fontSize: 44, fontWeight: 800, color: TOKENS.ink }}>
          当前为首轮基线版本（暂无增量变更分镜）
        </div>
        <div
          style={{
            fontSize: 24,
            color: TOKENS.inkSecondary,
            maxWidth: 960,
            textAlign: 'center',
            lineHeight: 1.6,
          }}
        >
          请在左侧选择 StudioFullPreview 审阅全片，或查看 StudioStoryboardSheet 全分镜总览墙。当修改工程重新运行预览后，此处将仅串联播放变更分镜（自动含前后 2 秒上下文）。
        </div>
      </AbsoluteFill>
    );
  }

  let cursorFrame = 0;

  return (
    <AbsoluteFill>
      {windows.map((win, idx) => {
        const ch =
          list.find((c) => c.chapterIndex === win.chapterIndex) || list[0] || DEFAULT_PAYLOAD;
        const chFps = ch.fps || 30;
        const chTotalFrames = Math.max(30, Math.round((ch.chapterDurationSec || 5) * chFps));
        const startFrame = Math.max(0, Math.round(win.clipStartSec * chFps));
        const endFrame = Math.min(
          chTotalFrames,
          Math.max(startFrame + 15, Math.round(win.clipEndSec * chFps))
        );
        const clipFrames = Math.max(15, endFrame - startFrame);
        const fromFrame = cursorFrame;
        cursorFrame += clipFrames;
        const premountFrames = idx > 0 ? Math.min(Math.round(chFps * 3), fromFrame) : 0;
        const chTag = `Ch${String(win.chapterIndex).padStart(2, '0')}`;
        const label = `[${win.status === 'added' ? 'NEW' : 'DIFF'}] ${chTag} · ${win.sceneIds.join('+')} (${(clipFrames / chFps).toFixed(1)}s)`;

        return (
          <Sequence
            key={`${win.id}-${idx}`}
            from={fromFrame}
            durationInFrames={clipFrames}
            premountFor={premountFrames}
            name={label}
          >
            <Sequence from={-startFrame} durationInFrames={chTotalFrames}>
              <StudioVideo payload={ch} previewHud={previewHud} reviewSubMode={reviewSubMode} />
            </Sequence>
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

interface StoryboardTileItem {
  globalIdx: number;
  ch: ChapterRenderPayload;
  sc: StudioScene;
  settleFrame: number;
  globalStartSec: number;
}

function collectStoryboardTiles(chapters: ChapterRenderPayload[]): StoryboardTileItem[] {
  const items: StoryboardTileItem[] = [];
  let seq = 1;
  for (const ch of chapters) {
    const chFps = ch.fps || 30;
    const scenes = Array.isArray(ch.scenes) ? ch.scenes : [];
    for (const sc of scenes) {
      const scFromF = Math.round((sc.start || 0) * chFps);
      const scEndF = Math.round(
        (sc.end || (sc.start || 0) + Math.max(0.5, sc.duration || 3)) * chFps
      );
      const scDurF = Math.max(1, scEndF - scFromF);
      const rawOffsetF = Math.round(scDurF * 0.65);
      // Avoid landing inside SceneStageTransition's final 8-frame exit fade
      const safeLocalF =
        scDurF > 20 ? Math.min(rawOffsetF, scDurF - 10) : Math.floor(scDurF * 0.5);
      const settleFrame = scFromF + Math.max(0, safeLocalF);
      items.push({
        globalIdx: seq++,
        ch,
        sc,
        settleFrame,
        globalStartSec: (ch.chapterStartOffsetSec || 0) + (sc.start || 0),
      });
    }
  }
  return items;
}

export function computeStoryboardSheetGeometry(totalScenes: number) {
  const count = Math.max(1, totalScenes);
  const cols = count === 1 ? 1 : count === 2 ? 2 : count <= 18 ? 3 : 4;
  const tileW = cols === 4 ? 480 : 600;
  const scale = tileW / 1920;
  const tileH = Math.round(1080 * scale);
  const metaH = 60;
  const gap = 22;
  const pad = 28;
  const headerH = 84;
  const rows = Math.max(1, Math.ceil(count / cols));
  const width = pad * 2 + cols * tileW + (cols - 1) * gap;
  const height = headerH + rows * (tileH + metaH) + (rows - 1) * gap + pad;
  return { cols, rows, tileW, tileH, scale, metaH, gap, pad, headerH, width, height };
}

const StudioStoryboardSheetView: React.FC<StudioPreviewProps> = ({
  projectTitle,
  slug,
  mode,
  chapters,
  diffSummary,
}) => {
  const list = Array.isArray(chapters) && chapters.length > 0 ? chapters : [DEFAULT_PAYLOAD];
  const tiles = collectStoryboardTiles(list);
  const geo = computeStoryboardSheetGeometry(tiles.length);
  const totalSec = list[0]?.globalTotalDurationSec || 0;
  const totalMm = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const totalSs = String(Math.round(totalSec % 60)).padStart(2, '0');
  const changedCount = tiles.filter(
    (t) => t.sc.diffStatus === 'added' || t.sc.diffStatus === 'modified'
  ).length;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#1B1B1D',
        fontFamily: TOKENS.fontSans,
        color: TOKENS.ink,
        padding: `0 ${geo.pad}px ${geo.pad}px ${geo.pad}px`,
        boxSizing: 'border-box',
      }}
    >
      {/* Top Editorial Header Strip */}
      <div
        style={{
          height: geo.headerH,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid #343438',
          marginBottom: 18,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span
            style={{
              padding: '4px 12px',
              borderRadius: 6,
              background: TOKENS.amberSoft,
              border: `1px solid ${TOKENS.amberBorder}`,
              fontFamily: TOKENS.fontMono,
              fontSize: 16,
              fontWeight: 800,
              color: TOKENS.amber,
            }}
          >
            STORYBOARD · 65% SETTLE
          </span>
          <span style={{ fontSize: 26, fontWeight: 800, color: TOKENS.ink }}>
            {projectTitle || slug || 'Video Studio'}
          </span>
          {slug && projectTitle && projectTitle !== slug && (
            <span style={{ fontFamily: TOKENS.fontMono, fontSize: 18, color: TOKENS.inkMuted }}>
              [{slug}]
            </span>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            fontFamily: TOKENS.fontMono,
            fontSize: 17,
            color: TOKENS.inkSecondary,
          }}
        >
          {changedCount > 0 && (
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 6,
                background: TOKENS.amber,
                color: '#141416',
                fontWeight: 900,
              }}
            >
              ROUND {diffSummary?.round || 2} · {changedCount} 幕变更
            </span>
          )}
          <span>
            {list.length} 章 · {tiles.length} 幕 · {totalMm}:{totalSs}
          </span>
          {mode && <span style={{ color: TOKENS.inkMuted }}>{mode.toUpperCase()}</span>}
        </div>
      </div>

      {/* Scene Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${geo.cols}, ${geo.tileW}px)`,
          gap: `${geo.gap}px`,
        }}
      >
        {tiles.map((item) => {
          const { globalIdx, ch, sc, settleFrame, globalStartSec } = item;
          const isDiff = sc.diffStatus === 'added' || sc.diffStatus === 'modified';
          const mm = String(Math.floor(globalStartSec / 60)).padStart(2, '0');
          const ss = String(Math.floor(globalStartSec % 60)).padStart(2, '0');
          const firstClause = sc.clauses?.[0];
          const hasPhonetic = (sc.clauses || []).some((c) =>
            hasDistinctPhoneticTts(c.displayText, c.ttsText)
          );

          return (
            <div
              key={`tile-${ch.chapterIndex}-${sc.id}-${globalIdx}`}
              style={{
                width: geo.tileW,
                borderRadius: 10,
                overflow: 'hidden',
                background: '#262626',
                border: isDiff ? `2px solid ${TOKENS.amber}` : '1px solid #3A3A3E',
                boxShadow: isDiff
                  ? '0 8px 24px rgba(254, 138, 0, 0.22)'
                  : '0 6px 18px rgba(0, 0, 0, 0.32)',
                boxSizing: 'border-box',
              }}
            >
              {/* Scaled 1920x1080 Scene Viewport */}
              <div
                style={{
                  width: geo.tileW,
                  height: geo.tileH,
                  position: 'relative',
                  overflow: 'hidden',
                  backgroundColor: TOKENS.canvas,
                }}
              >
                <div
                  style={{
                    width: 1920,
                    height: 1080,
                    transform: `scale(${geo.scale})`,
                    transformOrigin: 'top left',
                    position: 'relative',
                  }}
                >
                  <Freeze frame={settleFrame}>
                    <StudioVideo payload={ch} previewHud={false} muteAudio />
                  </Freeze>
                </div>
              </div>

              {/* Crisp Native-Resolution Locator Footer */}
              <div
                style={{
                  height: geo.metaH,
                  padding: '7px 12px',
                  background: '#202023',
                  borderTop: '1px solid #323236',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  boxSizing: 'border-box',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontFamily: TOKENS.fontMono,
                    fontSize: 13.5,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, overflow: 'hidden' }}>
                    <span style={{ color: TOKENS.inkMuted }}>
                      #{String(globalIdx).padStart(2, '0')}
                    </span>
                    <span style={{ color: '#71717A' }}>·</span>
                    <span style={{ color: '#D4D4D8' }}>
                      Ch{String(ch.chapterIndex).padStart(2, '0')}
                    </span>
                    <span style={{ color: TOKENS.amber, fontWeight: 800 }}>{sc.id}</span>
                    <span
                      style={{
                        padding: '1px 6px',
                        borderRadius: 4,
                        background: '#2E2E33',
                        color: '#E4E4E7',
                        fontSize: 12,
                      }}
                    >
                      {sc.primitive}
                    </span>
                    {isDiff && (
                      <span
                        style={{
                          padding: '1px 6px',
                          borderRadius: 4,
                          background: TOKENS.amber,
                          color: '#141416',
                          fontSize: 11,
                          fontWeight: 900,
                        }}
                      >
                        {sc.diffStatus === 'added' ? 'NEW' : 'DIFF'}
                      </span>
                    )}
                  </div>
                  <span style={{ color: TOKENS.inkMuted, flexShrink: 0 }}>
                    {(sc.duration || 0).toFixed(1)}s · @{mm}:{ss}
                  </span>
                </div>

                <div
                  style={{
                    fontSize: 13,
                    color: TOKENS.inkSecondary,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {hasPhonetic && (
                    <span
                      style={{
                        fontFamily: TOKENS.fontMono,
                        color: '#FDBA74',
                        marginRight: 6,
                        fontWeight: 700,
                      }}
                    >
                      [TTS注音]
                    </span>
                  )}
                  {firstClause?.displayText || '(无字幕)'}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const StudioSingleChapterEntry: React.FC<StudioPreviewProps> = ({ payload, chapters }) => {
  const effectivePayload =
    payload && Array.isArray(payload.scenes)
      ? payload
      : Array.isArray(chapters) && chapters.length > 0
      ? chapters[0]
      : DEFAULT_PAYLOAD;
  return <StudioVideo payload={effectivePayload} previewHud={false} />;
};

export const StudioRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="StudioFullPreview"
        component={StudioFullVideo}
        fps={30}
        width={1920}
        height={1080}
        durationInFrames={150}
        defaultProps={
          {
            chapters: [DEFAULT_PAYLOAD],
            payload: DEFAULT_PAYLOAD,
          } as StudioPreviewProps
        }
        calculateMetadata={async ({ props }) => {
          const typedProps = (props || {}) as StudioPreviewProps;
          const {
            resolvedList,
            resolvedTitle,
            resolvedSlug,
            resolvedMasterAudio,
            previewKey,
            diffWindows,
            diffSummary,
          } = await resolvePreviewBundle(typedProps);

          const fps = resolvedList[0]?.fps || 30;
          const totalFrames = resolvedList.reduce(
            (acc: number, ch: ChapterRenderPayload) =>
              acc + Math.max(30, Math.round((ch.chapterDurationSec || 5) * (ch.fps || fps))),
            0
          );

          return {
            durationInFrames: Math.max(30, totalFrames),
            fps,
            width: 1920,
            height: 1080,
            props: {
              ...typedProps,
              projectTitle: resolvedTitle,
              slug: resolvedSlug,
              masterAudioFile: resolvedMasterAudio,
              previewKey,
              chapters: resolvedList,
              payload: resolvedList[0],
              diffWindows,
              diffSummary,
            },
          };
        }}
      />

      <Composition
        id="StudioDiffPreview"
        component={StudioDiffVideo}
        fps={30}
        width={1920}
        height={1080}
        durationInFrames={90}
        defaultProps={
          {
            chapters: [DEFAULT_PAYLOAD],
            payload: DEFAULT_PAYLOAD,
          } as StudioPreviewProps
        }
        calculateMetadata={async ({ props }) => {
          const typedProps = (props || {}) as StudioPreviewProps;
          const {
            resolvedList,
            resolvedTitle,
            resolvedSlug,
            previewKey,
            diffWindows,
            diffSummary,
          } = await resolvePreviewBundle(typedProps);

          const fps = resolvedList[0]?.fps || 30;
          const diffFrames =
            diffWindows.length > 0
              ? diffWindows.reduce((acc, win) => {
                  const ch =
                    resolvedList.find((c) => c.chapterIndex === win.chapterIndex) || resolvedList[0];
                  const chFps = ch?.fps || fps;
                  const chTotalFrames = Math.max(15, Math.round((ch?.chapterDurationSec || 1) * chFps));
                  const startFrame = Math.max(0, Math.round(win.clipStartSec * chFps));
                  const endFrame = Math.min(chTotalFrames, Math.max(startFrame + 15, Math.round(win.clipEndSec * chFps)));
                  return acc + Math.max(15, endFrame - startFrame);
                }, 0)
              : Math.round(3 * fps);

          return {
            durationInFrames: Math.max(30, diffFrames),
            fps,
            width: 1920,
            height: 1080,
            props: {
              ...typedProps,
              projectTitle: resolvedTitle,
              slug: resolvedSlug,
              previewKey,
              chapters: resolvedList,
              payload: resolvedList[0],
              diffWindows,
              diffSummary,
            },
          };
        }}
      />

      <Composition
        id="StudioStoryboardSheet"
        component={StudioStoryboardSheetView}
        fps={30}
        width={1896}
        height={600}
        durationInFrames={1}
        defaultProps={
          {
            chapters: [DEFAULT_PAYLOAD],
            payload: DEFAULT_PAYLOAD,
          } as StudioPreviewProps
        }
        calculateMetadata={async ({ props }) => {
          const typedProps = (props || {}) as StudioPreviewProps;
          const {
            resolvedList,
            resolvedTitle,
            resolvedSlug,
            previewKey,
            diffWindows,
            diffSummary,
          } = await resolvePreviewBundle(typedProps);

          const totalScenes = resolvedList.reduce(
            (acc, ch) => acc + (Array.isArray(ch.scenes) ? ch.scenes.length : 0),
            0
          );
          const geo = computeStoryboardSheetGeometry(totalScenes);
          const baseFps = resolvedList[0]?.fps || 30;
          // Remotion's useTimelinePosition() clamps <Freeze frame={F}> to `durationInFrames - 1`,
          // so durationInFrames MUST exceed the longest chapter's frame count while `remotion still` captures frame 0!
          const maxChapFrames = resolvedList.reduce((acc, ch) => {
            const cFps = ch.fps || baseFps;
            return Math.max(acc, Math.ceil(((ch.chapterDurationSec || 5) + 2) * cFps));
          }, 300);

          return {
            durationInFrames: maxChapFrames,
            fps: baseFps,
            width: geo.width,
            height: geo.height,
            props: {
              ...typedProps,
              projectTitle: resolvedTitle,
              slug: resolvedSlug,
              previewKey,
              chapters: resolvedList,
              payload: resolvedList[0],
              diffWindows,
              diffSummary,
            },
          };
        }}
      />

      <Composition
        id="Studio16x9"
        component={StudioSingleChapterEntry}
        fps={30}
        width={1920}
        height={1080}
        durationInFrames={150}
        defaultProps={
          {
            payload: DEFAULT_PAYLOAD,
            chapters: [DEFAULT_PAYLOAD],
          } as StudioPreviewProps
        }
        calculateMetadata={({ props }) => {
          const typed = props as StudioPreviewProps;
          const p =
            typed?.payload && Array.isArray(typed.payload.scenes)
              ? typed.payload
              : Array.isArray(typed?.chapters) && typed.chapters.length > 0
              ? typed.chapters[0]
              : DEFAULT_PAYLOAD;
          const fps = p.fps || 30;
          const frames = Math.max(30, Math.round((p.chapterDurationSec || 5) * fps));
          return { durationInFrames: frames, fps, width: 1920, height: 1080 };
        }}
      />
    </>
  );
};
