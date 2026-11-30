import React, { useEffect } from 'react';
import { Composition, Series, staticFile } from 'remotion';
import { ChapterRenderPayload, StudioVideo } from './StudioVideo';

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

export interface StudioPreviewProps {
  projectTitle?: string;
  slug?: string;
  previewKey?: string;
  projectDir?: string;
  publicRoot?: string;
  bundleVersion?: string;
  mode?: 'dry-preview' | 'preview' | 'export';
  chapters?: ChapterRenderPayload[];
  payload?: ChapterRenderPayload;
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

const StudioFullVideo: React.FC<StudioPreviewProps> = ({
  projectTitle,
  slug,
  chapters,
  payload,
}) => {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (slug && projectTitle && projectTitle !== slug) {
        document.title = `[${slug}] ${projectTitle} · Video Studio`;
      } else {
        const label = projectTitle || slug;
        if (label) {
          document.title = `${label} · Video Studio`;
        }
      }
    }
  }, [projectTitle, slug]);

  const list =
    Array.isArray(chapters) && chapters.length > 0
      ? chapters
      : payload
      ? [payload]
      : [DEFAULT_PAYLOAD];

  return (
    <Series>
      {list.map((ch, idx) => {
        const chFps = ch.fps || 30;
        const chFrames = Math.max(30, Math.round((ch.chapterDurationSec || 5) * chFps));
        const chNum = String(ch.chapterIndex || idx + 1).padStart(2, '0');
        const chLabel = `Ch${chNum} · ${ch.chapterTitle || `Chapter ${idx + 1}`}`;
        return (
          <Series.Sequence
            key={`ch-${ch.chapterIndex || idx + 1}-${idx}`}
            durationInFrames={chFrames}
            name={chLabel}
          >
            <StudioVideo payload={ch} />
          </Series.Sequence>
        );
      })}
    </Series>
  );
};

const StudioSingleChapterEntry: React.FC<StudioPreviewProps> = ({ payload, chapters }) => {
  const effectivePayload =
    payload && Array.isArray(payload.scenes)
      ? payload
      : Array.isArray(chapters) && chapters.length > 0
      ? chapters[0]
      : DEFAULT_PAYLOAD;
  return <StudioVideo payload={effectivePayload} />;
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
          let activeChapters: ChapterRenderPayload[] | null = null;
          let resolvedTitle = typedProps.projectTitle;
          let resolvedSlug = typedProps.slug;

          const previewKey =
            typedProps.previewKey ||
            (typedProps.slug ? `preview_${typedProps.slug}` : null);

          // 1. Prefer per-project watched bundle inside public/<previewKey>/preview_bundle.json
          //    (paired with bundleVersion in studio_props.json for instant <200ms un-cached hot-reload)
          if (previewKey) {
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
                }
              }
            } catch {
              // Fall back to startup CLI --props below
            }
          }

          // 2. Fallback to CLI --props passed at server startup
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
              previewKey: previewKey || undefined,
              chapters: resolvedList,
              payload: resolvedList[0],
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
