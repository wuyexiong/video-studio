import React from 'react';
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
  mode?: 'dry-preview' | 'preview' | 'export';
  chapters?: ChapterRenderPayload[];
  payload?: ChapterRenderPayload;
}

const StudioFullVideo: React.FC<StudioPreviewProps> = ({ chapters, payload }) => {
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
        defaultProps={{
          chapters: [DEFAULT_PAYLOAD],
          payload: DEFAULT_PAYLOAD,
        }}
        calculateMetadata={async ({ props }) => {
          let activeChapters =
            Array.isArray(props?.chapters) &&
            props.chapters.length > 0 &&
            !(props.chapters.length === 1 && props.chapters[0].scenes.length === 0 && props.chapters[0].chapterTitle === '章节预览')
              ? props.chapters
              : null;

          if (!activeChapters) {
            try {
              const res = await fetch(staticFile('preview_active.json'));
              if (res.ok) {
                const diskData = (await res.json()) as StudioPreviewProps;
                if (Array.isArray(diskData?.chapters) && diskData.chapters.length > 0) {
                  activeChapters = diskData.chapters;
                }
              }
            } catch {
              // Fallback to props or default payload when no active preview exists yet
            }
          }

          const resolvedList =
            activeChapters && activeChapters.length > 0
              ? activeChapters
              : props?.payload
              ? [props.payload]
              : [DEFAULT_PAYLOAD];

          const fps = resolvedList[0]?.fps || 30;
          const totalFrames = resolvedList.reduce(
            (acc, ch) => acc + Math.max(30, Math.round((ch.chapterDurationSec || 5) * (ch.fps || fps))),
            0
          );

          return {
            durationInFrames: Math.max(30, totalFrames),
            fps,
            width: 1920,
            height: 1080,
            props: {
              ...props,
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
