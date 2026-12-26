import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const RUNTIME_DIR = path.resolve(__dirname, '../..');
export const REPO_ROOT = path.resolve(RUNTIME_DIR, '..');
const require = createRequire(path.join(RUNTIME_DIR, 'package.json'));

const esbuild = require('esbuild');
export const React = require('react');
export const ReactDOMServer = require('react-dom/server');
const realRemotion = require('remotion');
export const designTokens = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'resources/design_tokens.json'), 'utf-8'));

let mockState = { frame: 0, fps: 30, width: 1920, height: 1080, durationInFrames: 180 };

export function setMockState(next) {
  mockState = next;
}

const remotionHarnessModule = {
  ...realRemotion,
  useCurrentFrame: () => mockState.frame,
  useVideoConfig: () => ({
    fps: mockState.fps,
    width: mockState.width,
    height: mockState.height,
    durationInFrames: mockState.durationInFrames,
    id: 'TestComp',
    defaultProps: {},
    props: {},
    defaultCodec: 'h264',
  }),
  staticFile: (p) => `/public/${String(p || '').replace(/^\//, '')}`,
  AbsoluteFill: ({ children, style, ...rest }) =>
    React.createElement(
      'div',
      { 'data-remotion': 'AbsoluteFill', style: { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', ...style }, ...rest },
      children
    ),
  Sequence: ({ children, from = 0, durationInFrames = Infinity, name }) => {
    const localFrame = mockState.frame - from;
    if (localFrame < 0 || localFrame >= durationInFrames) return null;
    const prevFrame = mockState.frame;
    const prevDur = mockState.durationInFrames;
    mockState.frame = localFrame;
    if (Number.isFinite(durationInFrames)) mockState.durationInFrames = durationInFrames;
    try {
      const html = ReactDOMServer.renderToStaticMarkup(React.createElement(React.Fragment, null, children));
      return React.createElement('div', { 'data-sequence': name || '', dangerouslySetInnerHTML: { __html: html } });
    } finally {
      mockState.frame = prevFrame;
      mockState.durationInFrames = prevDur;
    }
  },
  Audio: ({ src }) => React.createElement('audio', { src }),
  Img: ({ src, style, ...rest }) => React.createElement('img', { src, style, ...rest }),
  Video: ({ src, style }) => React.createElement('video', { src, style }),
  OffthreadVideo: ({ src, style }) => React.createElement('video', { src, style }),
  Freeze: ({ frame: frozenFrame, children }) => {
    const prevFrame = mockState.frame;
    mockState.frame = frozenFrame;
    try {
      const html = ReactDOMServer.renderToStaticMarkup(React.createElement(React.Fragment, null, children));
      return React.createElement('div', { 'data-freeze-frame': String(frozenFrame), dangerouslySetInnerHTML: { __html: html } });
    } finally {
      mockState.frame = prevFrame;
    }
  },
  Series: Object.assign(
    ({ children }) => React.createElement('div', { 'data-series': 'root' }, children),
    {
      Sequence: ({ children, name, durationInFrames }) =>
        React.createElement('div', { 'data-series-seq': name || '', 'data-dur': String(durationInFrames || 0) }, children),
    }
  ),
};

const entryCode = `
  export * from './src/StudioVideo';
  export * from './src/Root';
  export * from './src/core/reviewHud';
  export * from './src/core/schemas';
  export * from './src/core/motion';
  export * from './src/core/icons';
  export * from './src/core/AvatarOverlay';
  export * from './src/theme/tokens';
  export * from './src/review/timelineIndex';
  export * from './src/review/useNotesAutosave';
  export * from './src/review/useCanvasOverlayToggles';
  export * from './src/review/timeline/nleModel';
  export * from './src/review/timeline/timelineStudioStyles';
`;

const buildResult = await esbuild.build({
  stdin: {
    contents: entryCode,
    resolveDir: RUNTIME_DIR,
    sourcefile: 'test-entry.ts',
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  external: ['react', 'react-dom', 'zod', '__remotion_harness__'],
  plugins: [
    {
      name: 'remotion-harness-redirect',
      setup(build) {
        build.onResolve({ filter: /^remotion$/ }, () => ({
          path: '__remotion_harness__',
          external: true,
        }));
      },
    },
  ],
});

const compiledJs = buildResult.outputFiles[0].text;
const modExports = {};
const modObj = { exports: modExports };
const customRequire = (id) => {
  if (id === '__remotion_harness__') return remotionHarnessModule;
  return require(id);
};
new Function('exports', 'require', 'module', '__filename', '__dirname', compiledJs)(
  modExports,
  customRequire,
  modObj,
  path.join(RUNTIME_DIR, 'test-bundle.cjs'),
  RUNTIME_DIR
);
export const runtime = modObj.exports;

export function renderPayloadAtFrame(payload, frame, fps = 30) {
  mockState = {
    frame,
    fps,
    width: 1920,
    height: 1080,
    durationInFrames: Math.max(30, Math.round((payload.chapterDurationSec || 6) * fps)),
  };
  return ReactDOMServer.renderToStaticMarkup(React.createElement(runtime.StudioVideo, { payload }));
}

export function makeTestPayload(sceneOverrides, chapterOverrides = {}) {
  const defaultClauses = [
    { sceneId: 's1', clauseIndex: 0, displayText: '第一拍核心痛点切入', ttsText: '第一拍核心痛点切入，', start: 0.0, end: 1.4, chars: [] },
    { sceneId: 's1', clauseIndex: 1, displayText: '第二拍展开机制细节', ttsText: '第二拍展开机制细节，', start: 1.6, end: 3.1, chars: [] },
    { sceneId: 's1', clauseIndex: 2, displayText: '第三拍给出量化结论', ttsText: '第三拍给出量化结论。', start: 3.3, end: 4.8, chars: [] },
  ];
  const scene = {
    id: 's1',
    primitive: 'chapter_card',
    start: 0,
    end: 5.2,
    duration: 5.2,
    clauses: defaultClauses,
    data: {},
    ...sceneOverrides,
  };
  return {
    fps: 30,
    chapterIndex: 1,
    totalChapters: 2,
    chapterTitle: '测试章节',
    chapterStartOffsetSec: 0,
    chapterDurationSec: 5.2,
    globalTotalDurationSec: 10.4,
    chapterFlexWeights: [12, 12],
    audioFile: 'job_test/chap_01.wav',
    showWaveform: true,
    subtitleFontSize: 56,
    waveform: Array.from({ length: 160 }, (_, i) => Array.from({ length: 16 }, (__, b) => ((i + b) % 10) / 10)),
    scenes: [scene],
    captions: Array.isArray(scene.clauses) ? scene.clauses : [],
    ...chapterOverrides,
  };
}

export function parseCatalogExamples() {
  const md = fs.readFileSync(path.join(REPO_ROOT, 'references/primitives-catalog.md'), 'utf-8');
  const blocks = new Map();
  const lines = md.split('\n');
  let curPrim = null;
  let inJson = false;
  let jsonBuf = [];

  for (const line of lines) {
    const hdr = line.match(/^###\s+.*?`([a-z0-9_]+)`/);
    if (hdr) {
      curPrim = hdr[1];
      inJson = false;
      jsonBuf = [];
      continue;
    }
    if (curPrim && line.trim().startsWith('```json')) {
      inJson = true;
      jsonBuf = [];
      continue;
    }
    if (curPrim && inJson && line.trim().startsWith('```')) {
      inJson = false;
      const wrapped = `{\n${jsonBuf.join('\n')}\n}`;
      const parsed = JSON.parse(wrapped);
      blocks.set(curPrim, parsed.data || {});
      curPrim = null;
      continue;
    }
    if (inJson) jsonBuf.push(line);
  }
  return blocks;
}

export function assertCleanRenderedHtml(html, label) {
  assert.ok(html && html.length > 80, `${label}: expected non-empty rendered markup`);
  assert.ok(!html.includes('NaN'), `${label}: rendered HTML contains NaN!\n${html.slice(0, 600)}`);
  assert.ok(!/M\s+undefined|translate\([^)]*undefined/.test(html), `${label}: rendered SVG contains undefined coordinates!`);
}
