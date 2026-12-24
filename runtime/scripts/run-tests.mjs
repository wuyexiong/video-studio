#!/usr/bin/env node
/**
 * Zero-Network Closed-Loop Test Runner for `video-studio` Remotion Runtime:
 * Bundles TypeScript/TSX in-memory via local `esbuild` with a deterministic Remotion frame harness,
 * then executes `node:test` suites covering:
 *  1. All 40 primitives extracted live from `references/primitives-catalog.md` (Zod strict schema + multi-frame SSR)
 *  2. All 40 primitives + 16 extended sub-modes with empty `{}` data, empty clauses, and omitted `scene.duration`
 *  3. P0/P1 regressions: `clauseFocus: -1`, `matrix_compare.itemFocus` (1D & 2D), `StudioVectorIcon` ("chart"),
 *     `evidence_clip`/`terminal_code_live` `highlight: true`, `multi_perspective_ring` speaker isolation,
 *     `spotlight_window_tour.focusSequence` smooth camera interpolation, token sync, and safe-area header stage.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  detectRemotionHeadlessShell,
  isMacOsStableChromePath,
  resolveCaptureBrowser,
  resolveRemotionStillBrowser,
} from './resolve-browser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(RUNTIME_DIR, '..');
const require = createRequire(path.join(RUNTIME_DIR, 'package.json'));

const esbuild = require('esbuild');
const React = require('react');
const ReactDOMServer = require('react-dom/server');
const realRemotion = require('remotion');
const designTokens = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'resources/design_tokens.json'), 'utf-8'));

// Deterministic frame state controlled per render call
let mockState = { frame: 0, fps: 30, width: 1920, height: 1080, durationInFrames: 180 };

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
    React.createElement('div', { 'data-remotion': 'AbsoluteFill', style: { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', ...style }, ...rest }, children),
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

// Compile TypeScript runtime bundle once in memory (<150ms)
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
const evaluator = new Function('exports', 'require', 'module', '__filename', '__dirname', compiledJs);
evaluator(modExports, customRequire, modObj, path.join(RUNTIME_DIR, 'test-bundle.cjs'), RUNTIME_DIR);
const runtime = modObj.exports;

// Export schema keys helper when invoked with `--dump-schema-keys` (for Python <-> TS 1:1 parity test)
if (process.argv.includes('--dump-schema-keys')) {
  process.stdout.write(JSON.stringify(runtime.getAllowedTopLevelKeysByPrimitive(), null, 2));
  process.exit(0);
}

function renderPayloadAtFrame(payload, frame, fps = 30) {
  mockState = {
    frame,
    fps,
    width: 1920,
    height: 1080,
    durationInFrames: Math.max(30, Math.round((payload.chapterDurationSec || 6) * fps)),
  };
  return ReactDOMServer.renderToStaticMarkup(React.createElement(runtime.StudioVideo, { payload }));
}

function makeTestPayload(sceneOverrides, chapterOverrides = {}) {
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

function parseCatalogExamples() {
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
    if (inJson) {
      jsonBuf.push(line);
    }
  }
  return blocks;
}

function assertCleanRenderedHtml(html, label) {
  assert.ok(html && html.length > 80, `${label}: expected non-empty rendered markup`);
  assert.ok(!html.includes('NaN'), `${label}: rendered HTML contains NaN!\n${html.slice(0, 600)}`);
  assert.ok(!/M\s+undefined|translate\([^)]*undefined/.test(html), `${label}: rendered SVG contains undefined coordinates!`);
}

test('1. Catalog 40-Primitive Zod Schema & Multi-Frame SSR Smoke Suite', () => {
  const catalogExamples = parseCatalogExamples();
  const registeredPrims = Object.keys(runtime.PRIMITIVE_REGISTRY);
  assert.equal(registeredPrims.length, 40, 'Expected exactly 40 registered primitives');
  assert.equal(catalogExamples.size, 40, 'Expected 40 JSON examples parsed from primitives-catalog.md');

  for (const prim of registeredPrims) {
    assert.ok(catalogExamples.has(prim), `Missing catalog JSON example for ${prim}`);
    const data = catalogExamples.get(prim);
    const validation = runtime.validatePrimitiveSceneData(prim, data);
    assert.equal(
      validation.ok,
      true,
      `Catalog example for '${prim}' failed Zod strict schema: ${validation.issues.join('; ')}`
    );

    const payload = makeTestPayload({ primitive: prim, data });
    for (const frame of [0, 18, 52, 110]) {
      const html = renderPayloadAtFrame(payload, frame);
      assertCleanRenderedHtml(html, `${prim}@f${frame}`);
    }
  }
});

test('2. Empty Data, Omitted Duration & Edge Sub-Modes Crash-Immunity Fuzz Suite', () => {
  const allPrims = Object.keys(runtime.PRIMITIVE_REGISTRY);
  for (const prim of allPrims) {
    // 2a. Completely empty data + omitted duration + single clause (classic getBeatFrame NaN trigger)
    const sparsePayload = makeTestPayload({
      primitive: prim,
      duration: undefined,
      clauses: [{ sceneId: 's1', clauseIndex: 0, displayText: '单句无时长', ttsText: '单句无时长。', start: 0, end: 1.5, chars: [] }],
      data: {},
    });
    for (const f of [0, 20, 60]) {
      assertCleanRenderedHtml(renderPayloadAtFrame(sparsePayload, f), `${prim}[empty,no-duration]@f${f}`);
    }

    // 2b. Empty clauses array
    const zeroClausePayload = makeTestPayload({ primitive: prim, clauses: [], data: {} });
    assertCleanRenderedHtml(renderPayloadAtFrame(zeroClausePayload, 15), `${prim}[zero-clauses]@f15`);
  }

  // 2c. All 17 sub-modes and tricky edge inputs
  const subModeCases = [
    ['chapter_card', { heroUnderlineMode: true, tone: 'coral', headline: 'Zero Drift' }],
    ['focus_hud_demo', { mode: 'blur_handoff' }],
    ['focus_hud_demo', { mode: 'blur_strikethrough' }],
    ['skill_editor_spotlight', { mode: 'lint_cleanup', codeLines: [{ code: 'const x = 1;', removeOnClean: true, flagLabel: 'Dead' }], sidePreview: { title: 'App' }, rejectStamp: 'BLOCKED' }],
    ['synergy_puzzle_pair', { mode: 'bundler_funnel' }],
    ['synergy_puzzle_pair', { mode: 'n_piece_mismatch' }],
    ['arc_gauge_audit', { mode: 'speed_scan' }],
    ['arc_gauge_audit', { mode: 'threshold_tripwire' }],
    ['traffic_gate_box', { mode: 'github_pr_checks' }],
    ['traffic_gate_box', { mode: 'deep_module', rooms: [{ label: 'MissingTitleField' }] }],
    ['pipeline_timeline_flow', { mode: 'dual_track_race' }],
    ['idle_waste_vs_event_wake', { mode: 'dual_track_race' }],
    ['metaphor_canvas', { mode: 'regression_loop' }],
    ['before_after_transformer', { mode: 'regression_loop' }],
    ['defense_boundary_flow', { mode: 'two_arches' }],
    ['acronym_token_slot', { mode: 'acronym_cards', letters: [{ char: 'G', full: 'Generative', zh: '生成' }, { char: 'P', full: 'Pre-trained', zh: '预训练' }, { char: 'T', full: 'Transformer', zh: '变换器' }] }],
    ['slot_validation_and_stopwatch', { mode: 'slot_check' }],
    ['slot_validation_and_stopwatch', { mode: 'formula_nan' }],
    ['slot_validation_and_stopwatch', { mode: 'static_stopwatch' }],
    ['swiss_cheese_defense_layers', { mode: 'script_vs_chaos' }],
    ['swiss_cheese_defense_layers', { mode: 'swiss_cheese', layers: [] }],
    ['ranked_bars', { bars: [{ label: 'Missing valueText', pct: 80 }, { label: 'Numeric valueText', pct: 40, valueText: 1234 }] }],
    ['stack_slice_builder', { columns: [{ title: 'No layers array' }, { title: 'Custom colors', layers: [{ label: 'A', color: 'violet' }, { label: 'B', color: 'unknown_color' }] }] }],
    ['org_tree_radiate', { spokes: [], tone: 'emerald' }],
  ];

  for (const [prim, data] of subModeCases) {
    const payload = makeTestPayload({ primitive: prim, data });
    for (const f of [5, 45, 95]) {
      assertCleanRenderedHtml(renderPayloadAtFrame(payload, f), `${prim}[submode]@f${f}`);
    }
  }
});

test('3. P0/P1 Contract Regressions: clauseFocus -1, itemFocus 1D/2D, chart icon, highlight props & token sync', () => {
  // 3a. resolveFocusedTarget normalizes negative indices (-1) to 'overview'
  assert.equal(runtime.resolveFocusedTarget(2, 3, 3, [0, 1, -1]), 'overview');
  assert.equal(runtime.resolveFocusedTarget(0, 3, 3, [0, 1, -1]), 0);

  // 3b. clauseFocus works on terminal_code_live & skill_editor_spotlight & matrix_compare
  const termHtml = renderPayloadAtFrame(
    makeTestPayload({
      primitive: 'terminal_code_live',
      data: {
        clauseFocus: [0, 1, -1],
        lines: [
          { kind: 'cmd', text: 'npm test', highlight: true },
          { kind: 'out', text: 'All 40 primitives passed' },
        ],
      },
    }),
    120 // Clause 2 (-1 overview)
  );
  assertCleanRenderedHtml(termHtml, 'terminal_code_live[clauseFocus=-1]');
  // Highlighted line retains amber border/tint even during overview beat
  assert.ok(termHtml.includes('rgba(254, 138, 0,'), 'Expected terminal_code_live highlight:true to render brand amber highlight');

  const skillHtml = renderPayloadAtFrame(
    makeTestPayload({
      primitive: 'skill_editor_spotlight',
      data: {
        clauseFocus: [1, 0, -1],
        items: [
          { code: 'Rule 1', translation: '规则一', badge: 'CORE' },
          { code: 'Rule 2', translation: '规则二' },
        ],
      },
    }),
    20
  );
  assert.ok(skillHtml.includes('CORE'), 'Expected skill_editor_spotlight items[].badge to render');

  // 3c. matrix_compare itemFocus supports documented 1D number[] AND 2D [col, row] tuples
  const matrix1D = renderPayloadAtFrame(
    makeTestPayload({
      primitive: 'matrix_compare',
      data: {
        clauseFocus: [0, 0, 1],
        itemFocus: [-1, 1, 0],
        columns: [
          { header: 'Col A', tone: 'coral', items: [{ title: 'A0' }, { title: 'A1' }] },
          { header: 'Col B', tone: 'emerald', items: [{ title: 'B0' }, { title: 'B1' }] },
        ],
      },
    }),
    65 // Clause 1 -> Col 0, Row 1 focused -> Row 0 dimmed to 0.58
  );
  assert.ok(matrix1D.includes('opacity:0.58'), 'Expected documented 1D itemFocus to dim non-focused row to 0.58');

  // 3d. StudioVectorIcon 'chart' renders distinct bar-chart <rect> elements, NOT fallback 'layers' <polygon>
  const chartSvg = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVectorIcon, { name: 'chart' })
  );
  const layersSvg = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVectorIcon, { name: 'layers' })
  );
  assert.notEqual(chartSvg, layersSvg, "'chart' icon must not fall back to 'layers'");
  assert.ok(chartSvg.includes('<rect'), "'chart' icon must render ascending vector bars");

  // 3e. evidence_clip excerpts[].highlight stays unhighlighted before its clause is spoken, then remains pinned at 0.45
  const evPayload = makeTestPayload({
    primitive: 'evidence_clip',
    data: {
      docTitle: 'Forensic Proof',
      excerpts: [
        { text: 'Pinned clause one evidence', highlight: true },
        { text: 'Future pinned evidence', highlight: true },
      ],
    },
  });
  // Clause 0 (0.0-1.4s) is Title intro beat -> neither excerpt reached yet (zero premature highlights)
  const evClause0Html = renderPayloadAtFrame(evPayload, 10);
  assert.equal(
    (evClause0Html.match(/4px solid rgba\(254, 138, 0, 0\.000\)/g) || []).length,
    2,
    'Unspoken excerpts with highlight:true must stay unhighlighted during Title intro beat'
  );
  // Clause 1 (1.6-3.1s) focuses excerpt 0 -> excerpt 1 still unspoken stays at 0.000
  const evClause1Html = renderPayloadAtFrame(evPayload, 70);
  assert.equal(
    (evClause1Html.match(/4px solid rgba\(254, 138, 0, 0\.000\)/g) || []).length,
    1,
    'Unspoken excerpt 1 with highlight:true must remain unhighlighted during Clause 1'
  );
  // Clause 2 (3.3-4.8s) focuses excerpt 1 -> already-spoken excerpt 0 stays persistently pinned at 0.450
  const evClause2Html = renderPayloadAtFrame(evPayload, 125);
  assert.equal(
    (evClause2Html.match(/4px solid rgba\(254, 138, 0, 0\.450\)/g) || []).length,
    1,
    'Already-spoken excerpt 0 with highlight:true must remain pinned with 0.450 amber border on Clause 2'
  );

  // 3f. multi_perspective_ring lights ONLY the matching speaker node when order differs
  const ringHtml = renderPayloadAtFrame(
    makeTestPayload({
      primitive: 'multi_perspective_ring',
      data: {
        nodes: [
          { label: '商业决策', icon: 'scale' },
          { label: '产品体验', icon: 'eye' },
          { label: '工程架构', icon: 'cog' },
        ],
        messages: [{ speaker: '产品体验', text: '首屏三秒跑通', stepClause: 0 }],
      },
    }),
    15
  );
  const activeScales = ringHtml.match(/scale\(1\.1\)/g) || [];
  assert.equal(activeScales.length, 1, 'Expected exactly 1 active speaker node scaled to 1.1');

  // 3g. spotlight_window_tour focusSequence smoothly interpolates camera coordinates between clauses
  const spotPayload = makeTestPayload({
    primitive: 'spotlight_window_tour',
    data: {
      focusSequence: [
        { xPct: 10, yPct: 10, wPct: 30, hPct: 20, zoomScale: 1.1, stepClause: 0 },
        { xPct: 50, yPct: 40, wPct: 30, hPct: 20, zoomScale: 1.3, stepClause: 1 },
      ],
    },
  });
  const spotMidHtml = renderPayloadAtFrame(spotPayload, 52); // ~3 frames into clause 1 spring transition
  assert.ok(!spotMidHtml.includes('left:50%'), 'focusSequence should smoothly spring rather than teleporting to 50% in 1 frame');
  const spotSettledHtml = renderPayloadAtFrame(spotPayload, 95);
  assert.ok(spotSettledHtml.includes('left:50%'), 'focusSequence should settle cleanly at target xPct=50%');

  // 3h. Design token synchronization & Safe-Area Header Stage
  assert.equal(runtime.TOKENS.amber, designTokens.amber_brand);
  assert.equal(runtime.TOKENS.subtitleFontSizeDefault, designTokens.subtitle_font_size_px);
  assert.equal(runtime.TOKENS.chapterHudFontSizeDefault, designTokens.chapter_hud_font_size_px);
  assert.equal(designTokens.chapter_hud_font_size_px, 40);
  assert.ok(runtime.TOKENS.subtitleBg.startsWith('rgba(9, 9, 9,'));

  const defaultHudHtml = renderPayloadAtFrame(makeTestPayload({ primitive: 'chapter_card', data: { headline: '默认章节角标' } }), 30);
  assert.ok(defaultHudHtml.includes('font-size:40px'), 'Expected default Chapter HUD font size to be 40px');
  const customHudHtml = renderPayloadAtFrame(
    makeTestPayload({ primitive: 'chapter_card', data: { headline: '自定义章节角标' } }, { chapterHudFontSize: 48 }),
    30
  );
  assert.ok(customHudHtml.includes('font-size:48px'), 'Expected custom chapterHudFontSize override (48px) to take effect');

  const tallHeaderPayload = makeTestPayload({
    primitive: 'live_web_showcase',
    data: {
      stepper: ['第1步', '第2步', '第3步', '第4步'],
      topPill: '核心架构拆解',
      topTitle: '四步全链路端到端验证',
      placeholderLabel: '60fps Demo',
    },
  });
  const tallHtml = renderPayloadAtFrame(tallHeaderPayload, 30);
  assert.ok(tallHtml.includes('scale(0.94)'), 'Expected tall multi-row header to engage 0.94 safe-area stage scaling');

  // 3i. Zod strict validator catches typos like statValue on dot_matrix_stat
  const badDot = runtime.validatePrimitiveSceneData('dot_matrix_stat', { statValue: '60%' });
  assert.equal(badDot.ok, false);
  assert.ok(badDot.issues[0].includes('statValue'));
});

test('4. Built-in Review Trio: Preview Burn-in HUD, Export Cleanliness, Phonetic Sub-Pill & Diff Windows', () => {
  // 4a. hasDistinctPhoneticTts ignores trailing punctuation / case-only diffs, catches brand respellings
  assert.equal(runtime.hasDistinctPhoneticTts('为什么 90% 工具活不过首周？', '为什么 90% 工具活不过首周。'), false);
  assert.equal(runtime.hasDistinctPhoneticTts('SaaS 变现漏斗', 'saas 变现漏斗，'), false);
  assert.equal(runtime.hasDistinctPhoneticTts('像 Beehiiv 分成达 60%', '像 Beehive 分成达百分之六十，'), true);
  assert.equal(runtime.hasDistinctPhoneticTts('支持 LnkFlow 短链', '支持 Link Flow 短链'), true);

  const reviewPayload = makeTestPayload(
    {
      id: 'ch2_s3',
      primitive: 'ranked_bars',
      diffStatus: 'modified',
      clauses: [
        {
          sceneId: 'ch2_s3',
          clauseIndex: 0,
          displayText: '普通中文无注音差异',
          ttsText: '普通中文无注音差异，',
          start: 0.0,
          end: 1.5,
          chars: [],
        },
        {
          sceneId: 'ch2_s3',
          clauseIndex: 1,
          displayText: '像 Beehiiv 分成达 60%',
          ttsText: '像 Beehive 分成达百分之六十。',
          start: 1.7,
          end: 3.8,
          chars: [],
        },
      ],
      data: {
        items: [
          { label: '联盟分成', value: '60%' },
          { label: '自然搜索', value: '40%' },
        ],
      },
    },
    { chapterIndex: 2, totalChapters: 3, chapterStartOffsetSec: 65 }
  );

  // 4b. Master Export mode (previewHud default false): ZERO burn-in locator & ZERO TTS sub-pill & audio active
  mockState = { frame: 60, fps: 30, width: 1920, height: 1080, durationInFrames: 160 };
  const exportHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVideo, { payload: reviewPayload })
  );
  assert.ok(!exportHtml.includes('句#2/2'), 'Export mode must NEVER leak preview burn-in clause locator');
  assert.ok(!exportHtml.includes('TTS ·'), 'Export mode must NEVER leak TTS phonetic sub-pill');
  assert.ok(exportHtml.includes('<audio'), 'Export mode must mount chapter audio');

  // 4c. Preview mode on Clause 0 (no phonetic diff): shows burn-in locator + DIFF badge, hides TTS sub-pill
  mockState = { frame: 15, fps: 30, width: 1920, height: 1080, durationInFrames: 160 };
  const previewClause0Html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVideo, { payload: reviewPayload, previewHud: true })
  );
  assert.ok(previewClause0Html.includes('DIFF'), 'Preview HUD must show DIFF badge on modified scene');
  assert.ok(previewClause0Html.includes('Ch02'), 'Preview HUD must show chapter tag');
  assert.ok(previewClause0Html.includes('ch2_s3'), 'Preview HUD must show exact sceneId');
  assert.ok(previewClause0Html.includes('句#1/2'), 'Preview HUD must show 1-based clause index');
  assert.ok(!previewClause0Html.includes('TTS ·'), 'Clause without phonetic diff must omit TTS sub-pill');

  // 4d. Preview mode on Clause 1 (Beehiiv -> Beehive): shows BOTH burn-in locator AND TTS sub-pill
  mockState = { frame: 60, fps: 30, width: 1920, height: 1080, durationInFrames: 160 };
  const previewClause1Html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVideo, { payload: reviewPayload, previewHud: true })
  );
  assert.ok(previewClause1Html.includes('句#2/2'), 'Preview HUD must advance to 句#2/2');
  assert.ok(previewClause1Html.includes('TTS · 像 Beehive 分成达百分之六十。'), 'Preview HUD must render phonetic TTS sub-pill');

  // 4e. muteAudio=true (used inside Storyboard tiles) suppresses <audio> mount
  const mutedTileHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVideo, { payload: reviewPayload, previewHud: false, muteAudio: true })
  );
  assert.ok(!mutedTileHtml.includes('<audio'), 'Storyboard tile muteAudio must suppress <audio> element');

  // 4e2. Bilingual review subtitle switcher (orig / bilingual / zh) + strict export isolation
  const bilingualPayload = makeTestPayload({
    id: 'ch1_en',
    primitive: 'chapter_card',
    clauses: [
      {
        sceneId: 'ch1_en',
        clauseIndex: 0,
        displayText: 'Only 141 US ratings total',
        ttsText: 'Only 141 US ratings total,',
        reviewText: '美区一共只有 141 条评分',
        start: 0.0,
        end: 2.5,
        chars: [],
      },
    ],
    data: { headline: 'East Asia Giant' },
  });
  mockState = { frame: 20, fps: 30, width: 1920, height: 1080, durationInFrames: 90 };
  const enExportHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVideo, { payload: bilingualPayload })
  );
  assert.ok(enExportHtml.includes('Only 141 US ratings total'), 'Export mode must render original displayText');
  assert.ok(!enExportHtml.includes('美区一共只有 141 条评分'), 'Export mode must NEVER leak reviewText');

  const enBilingualHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVideo, { payload: bilingualPayload, previewHud: true, reviewSubMode: 'bilingual' })
  );
  assert.ok(enBilingualHtml.includes('Only 141 US ratings total') && enBilingualHtml.includes('美区一共只有 141 条评分'), 'Bilingual mode must render both displayText and reviewText');

  const enZhOnlyHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVideo, { payload: bilingualPayload, previewHud: true, reviewSubMode: 'zh' })
  );
  assert.ok(enZhOnlyHtml.includes('美区一共只有 141 条评分'), 'ZH mode must render reviewText in main caption');
  assert.ok(!enZhOnlyHtml.includes('Only 141 US ratings total'), 'ZH mode must replace displayText with reviewText');

  const noSubExportHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVideo, { payload: { ...bilingualPayload, showSubtitles: false } })
  );
  assert.ok(!noSubExportHtml.includes('Only 141 US ratings total'), 'showSubtitles=false must hide burned-in subtitles on export');
  const offReviewHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVideo, { payload: bilingualPayload, previewHud: true, reviewSubMode: 'off' })
  );
  assert.ok(!offReviewHtml.includes('Only 141 US ratings total'), 'reviewSubMode=off must hide subtitles in Review Studio');
  const overrideReviewHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(runtime.StudioVideo, { payload: { ...bilingualPayload, showSubtitles: false }, previewHud: true, reviewSubMode: 'bilingual' })
  );
  assert.ok(
    overrideReviewHtml.includes('Only 141 US ratings total') && overrideReviewHtml.includes('美区一共只有 141 条评分'),
    'Review Studio bilingual toggle must still preview subtitles even when export showSubtitles=false'
  );

  const enIdx = runtime.buildFullTimelineIndex([bilingualPayload]);
  assert.equal(enIdx.clauses[0].hasReviewText, true);
  const zhSearch = runtime.filterTimelineChapters(enIdx.chapters, { searchQuery: '141 条评分' });
  assert.equal(zhSearch.length, 1, 'Inspector search must match Chinese reviewText glosses');

  // 4f. deriveDiffWindowsFromChapters coalesces adjacent changed scenes with +/-2s context & computeStoryboardSheetGeometry scales cols
  const chForDiff = {
    ...reviewPayload,
    chapterDurationSec: 30,
    scenes: [
      { id: 's1', primitive: 'chapter_card', start: 0, end: 6, duration: 6, clauses: [], data: {}, diffStatus: 'unchanged' },
      { id: 's2', primitive: 'ranked_bars', start: 6, end: 12, duration: 6, clauses: [], data: {}, diffStatus: 'modified' },
      { id: 's3', primitive: 'flow_3node', start: 13, end: 18, duration: 5, clauses: [], data: {}, diffStatus: 'added' },
      { id: 's4', primitive: 'matrix_compare', start: 24, end: 30, duration: 6, clauses: [], data: {}, diffStatus: 'modified' },
    ],
  };
  const wins = runtime.deriveDiffWindowsFromChapters([chForDiff], 2.0);
  assert.equal(wins.length, 2, 'Adjacent changed scenes (s2 & s3 within 2s context) must coalesce into 1 window while distant s4 forms window 2');
  assert.deepEqual(wins[0].sceneIds, ['s2', 's3']);
  assert.equal(wins[0].clipStartSec, 4.0);
  assert.equal(wins[0].clipEndSec, 20.0);
  assert.deepEqual(wins[1].sceneIds, ['s4']);
  assert.equal(wins[1].clipStartSec, 22.0);
  assert.equal(wins[1].clipEndSec, 30.0);

  assert.equal(runtime.computeStoryboardSheetGeometry(1).cols, 1);
  assert.equal(runtime.computeStoryboardSheetGeometry(6).cols, 3);
  assert.equal(runtime.computeStoryboardSheetGeometry(24).cols, 4);

  // 4g. Two-Way Review Player timelineIndex: frame <-> scene/clause lookup, Diff mapping & note markdown export
  const ch1 = makeTestPayload(
    {
      id: 'ch1_s1',
      primitive: 'chapter_card',
      start: 0,
      end: 5.0,
      duration: 5.0,
      clauses: [
        { sceneId: 'ch1_s1', clauseIndex: 0, displayText: '首句钩子', ttsText: '首句钩子，', start: 0.2, end: 1.8, chars: [] },
        { sceneId: 'ch1_s1', clauseIndex: 1, displayText: '第二句展开', ttsText: '第二句展开。', start: 2.0, end: 4.2, chars: [] },
      ],
    },
    { chapterIndex: 1, chapterDurationSec: 5.0, chapterStartOffsetSec: 0 }
  );
  const ch2 = makeTestPayload(
    {
      id: 'ch2_s1',
      primitive: 'ranked_bars',
      diffStatus: 'modified',
      start: 0,
      end: 6.0,
      duration: 6.0,
      clauses: [
        { sceneId: 'ch2_s1', clauseIndex: 0, displayText: '像 Beehiiv 分成 60%', ttsText: '像 Beehive 分成百分之六十。', start: 0.5, end: 3.0, chars: [] },
      ],
    },
    { chapterIndex: 2, chapterDurationSec: 6.0, chapterStartOffsetSec: 5.0 }
  );
  const idx = runtime.buildFullTimelineIndex([ch1, ch2]);
  assert.equal(idx.totalFrames, 330);
  assert.equal(idx.scenes.length, 2);
  assert.equal(idx.clauses.length, 3);
  assert.equal(idx.clauses[2].hasTtsDiff, true);

  const locAtCh2 = runtime.resolveActivePlayhead(idx, 150 + 30); // 1s into ch2
  assert.equal(locAtCh2.chapter.chapterIndex, 2);
  assert.equal(locAtCh2.scene.sceneId, 'ch2_s1');
  assert.equal(locAtCh2.clause.clauseIdx1, 1);

  const locatorStr = runtime.formatSingleLocator(locAtCh2.scene, locAtCh2.clause);
  assert.ok(locatorStr.includes('ch2_s1 句#1') && locatorStr.includes('Beehiiv'));

  const diffIdx = runtime.buildDiffTimelineIndex(idx, runtime.deriveDiffWindowsFromChapters([ch1, ch2], 2.0));
  assert.equal(diffIdx.segments.length, 1);
  assert.equal(runtime.mapDiffFrameToFullFrame(diffIdx, 15), 165);

  const mdNotes = runtime.formatReviewNotesMarkdown('demo_slug', '演示视频', {
    ch2_s1_c1: {
      key: 'ch2_s1_c1',
      type: 'clause',
      chapterIndex: 2,
      sceneId: 'ch2_s1',
      clauseIdx: 1,
      ts: '00:05',
      text: '像 Beehiiv 分成 60%',
      ttsText: '像 Beehive 分成百分之六十。',
      tags: ['读音不自然'],
      note: 'Beehiiv 再读清晰点',
    },
  });
  assert.ok(mdNotes.includes('ch2_s1 句#1') && mdNotes.includes('[读音不自然]') && mdNotes.includes('Beehive'));

  const wfBins = runtime.buildWaveformTimelineSamples([ch1, ch2], 64);
  assert.equal(wfBins.length, 64);
  assert.ok(wfBins.every((v) => v >= 0 && v <= 1));
  assert.ok(Math.max(...wfBins) >= 0.99);
  assert.equal(runtime.getAdjacentScene(idx, 'ch1_s1', 1).sceneId, 'ch2_s1');
  assert.equal(runtime.getAdjacentScene(idx, 'ch2_s1', -1).sceneId, 'ch1_s1');

  // 4h. English-only filter detection & inspector chapter filtering
  assert.equal(runtime.hasEnglishText('为什么 90% 工具活不过首周？', '为什么百分之九十工具活不过首周？'), false);
  assert.equal(runtime.hasEnglishText('2026 年月流水破 40 万', '二零二六年月流水破四十万'), false);
  assert.equal(runtime.hasEnglishText('挂三个终端跑 Claude Code', '挂三个终端跑 Claude Code，'), true);
  assert.equal(runtime.hasEnglishText('像 Beehiiv 分成 60%', '像 比嗨夫 分成百分之六十。'), true);
  assert.equal(runtime.hasEnglishText('企业采购链路', 'B to B 企业采购链路'), true);
  assert.equal(runtime.hasEnglishText('体积仅 1.7MB', '体积仅一点七兆'), true);
  assert.equal(runtime.hasEnglishText('全角ＡＩ标识', ''), true);

  assert.equal(idx.clauses[0].hasEnglish, false);
  assert.equal(idx.clauses[1].hasEnglish, false);
  assert.equal(idx.clauses[2].hasEnglish, true);
  assert.equal(idx.scenes[0].hasEnglish, false);
  assert.equal(idx.scenes[1].hasEnglish, true);

  const chMixed = makeTestPayload(
    {
      id: 'ch1_s2',
      primitive: 'flow_3node',
      start: 0,
      end: 6.0,
      duration: 6.0,
      clauses: [
        { sceneId: 'ch1_s2', clauseIndex: 0, displayText: '纯中文铺垫句', ttsText: '纯中文铺垫句，', start: 0.1, end: 1.8, chars: [] },
        { sceneId: 'ch1_s2', clauseIndex: 1, displayText: '直接接入 Claude Code 终端', ttsText: '直接接入 Claude Code 终端。', start: 2.0, end: 4.5, chars: [] },
      ],
    },
    { chapterIndex: 1, chapterDurationSec: 6.0, chapterStartOffsetSec: 0 }
  );
  // Combine pure-Chinese scene ch1_s1 + mixed scene ch1_s2 in Chapter 1, plus English+TTS-diff scene ch2_s1 in Chapter 2
  const ch1Combined = {
    ...ch1,
    chapterDurationSec: 11.0,
    scenes: [
      ch1.scenes[0],
      { ...chMixed.scenes[0], start: 5.0, end: 11.0, duration: 6.0 },
    ],
  };
  const multiIdx = runtime.buildFullTimelineIndex([ch1Combined, ch2]);
  const enGroups = runtime.filterTimelineChapters(multiIdx.chapters, { englishOnly: true });
  assert.equal(enGroups.length, 2, 'Both chapters contain at least one English scene');
  assert.equal(enGroups[0].visibleScenes.length, 1, 'Pure-Chinese scene ch1_s1 must be filtered out');
  assert.equal(enGroups[0].visibleScenes[0].sc.sceneId, 'ch1_s2');
  assert.equal(enGroups[0].visibleScenes[0].clausesToRender.length, 1, 'Pure-Chinese clause inside ch1_s2 must be filtered out');
  assert.equal(enGroups[0].visibleScenes[0].clausesToRender[0].displayText, '直接接入 Claude Code 终端');

  // Combining englishOnly + ttsOnly keeps only ch2_s1 (which has both English and distinct phonetic TTS)
  const enAndTtsGroups = runtime.filterTimelineChapters(multiIdx.chapters, { englishOnly: true, ttsOnly: true });
  assert.equal(enAndTtsGroups.length, 1);
  assert.equal(enAndTtsGroups[0].visibleScenes[0].sc.sceneId, 'ch2_s1');

  // Combining englishOnly + unapprovedOnly hides approved scenes
  const enUnapprovedGroups = runtime.filterTimelineChapters(multiIdx.chapters, {
    englishOnly: true,
    unapprovedOnly: true,
    approvedScenes: { ch1_s2: true },
  });
  assert.equal(enUnapprovedGroups.length, 1);
  assert.equal(enUnapprovedGroups[0].visibleScenes[0].sc.sceneId, 'ch2_s1');
});

test('5. live_web_showcase & spotlight_window_tour full-bleed default + framed opt-out (schema + SSR + fade-only)', () => {
  const schema = runtime.PRIMITIVE_DATA_SCHEMAS.live_web_showcase;
  assert.ok(schema.safeParse({ mode: 'full_bleed', videoFile: 'assets/hf_intro.mp4' }).success);
  assert.ok(schema.safeParse({ mode: 'framed', videoFile: 'assets/web_demo.mp4' }).success);
  assert.ok(schema.safeParse({ fullBleed: true, objectFit: 'contain', videoFile: 'assets/hf_intro.mp4', footnote: 'HyperFrames 1080p' }).success);
  assert.equal(schema.safeParse({ mode: 'invalid_mode', videoFile: 'assets/hf_intro.mp4' }).success, false);
  const swSchema = runtime.PRIMITIVE_DATA_SCHEMAS.spotlight_window_tour;
  assert.ok(swSchema.safeParse({ mode: 'framed', imageFile: 'assets/shot.png' }).success);

  // Default live_web_showcase (no mode) now renders full-bleed 1920x1080
  const payloadDefaultFullBleed = makeTestPayload({
    id: 'fb_default_s1',
    primitive: 'live_web_showcase',
    data: { videoFile: 'assets/hf_intro.mp4' },
  });
  const htmlDefaultFullBleed = renderPayloadAtFrame(payloadDefaultFullBleed, 45);
  assert.ok(htmlDefaultFullBleed.includes('data-full-bleed="true"'), 'default live_web_showcase must render frameless full-bleed stage');
  assert.ok(htmlDefaultFullBleed.includes('object-fit:cover'), 'full-bleed mode defaults to edge-to-edge cover');
  assert.ok(!htmlDefaultFullBleed.includes('border-radius:16px'), 'full-bleed mode must not wrap video in framed 16px card');
  assert.ok(!htmlDefaultFullBleed.includes('width:1160px'), 'full-bleed mode must not shrink video into 1160px box');

  // Explicit mode: 'framed' or fullBleed: false opts back into framed card
  const payloadFramed = makeTestPayload({
    id: 'framed_s1',
    primitive: 'live_web_showcase',
    data: { mode: 'framed', videoFile: 'assets/web_demo.mp4' },
  });
  const htmlFramed = renderPayloadAtFrame(payloadFramed, 45);
  assert.ok(!htmlFramed.includes('data-full-bleed="true"'), 'explicit framed live_web_showcase disables full-bleed');
  assert.ok(htmlFramed.includes('border-radius:16px'), 'explicit framed live_web_showcase keeps rounded card frame');

  // Default spotlight_window_tour with real image renders full-bleed evidence; explicit framed opts out
  const payloadSwDefault = makeTestPayload({
    id: 'sw_default_s1',
    primitive: 'spotlight_window_tour',
    data: { imageFile: 'assets/evidence.png' },
  });
  const htmlSwDefault = renderPayloadAtFrame(payloadSwDefault, 45);
  assert.ok(htmlSwDefault.includes('data-full-bleed="true"'), 'default spotlight_window_tour with imageFile renders full-bleed');

  const payloadSwFramed = makeTestPayload({
    id: 'sw_framed_s1',
    primitive: 'spotlight_window_tour',
    data: { mode: 'framed', imageFile: 'assets/evidence.png' },
  });
  const htmlSwFramed = renderPayloadAtFrame(payloadSwFramed, 45);
  assert.ok(!htmlSwFramed.includes('data-full-bleed="true"'), 'explicit framed spotlight_window_tour disables full-bleed');
});

test('6. PNGTuber AvatarOverlay (200px default, lip-sync, blink, mood pop-in, zero green glow, subtitle safety)', () => {
  const avatarCfg = {
    enabled: true,
    packName: 'brown_bear_default',
    sizePx: 200,
    shape: 'sticker',
    glowMode: 'amber',
    motion: 'editorial',
    position: 'bottom_left',
    sensitivity: 'balanced',
    reactionDurationSec: 2.0,
    sprites: {
      idle: 'preview_test/avatar_idle.png',
      blink: 'preview_test/avatar_blink.png',
      talk: 'preview_test/avatar_talk.png',
      talk_blink: 'preview_test/avatar_talk_blink.png',
      question: 'preview_test/avatar_question.png',
      inspect: 'preview_test/avatar_inspect.png',
      alert: 'preview_test/avatar_alert.png',
    },
  };

  // Waveform: quiet frames 0..19, loud frames 20..120
  const wf = Array.from({ length: 180 }, (_, f) => Array(16).fill(f >= 20 && f <= 120 ? 0.65 : 0.01));
  const payload = makeTestPayload(
    {
      id: 'av_s1',
      primitive: 'flow_3node',
      avatarMood: 'inspect',
      avatarMoodDurationSec: 1.5,
      clauses: [
        { sceneId: 'av_s1', clauseIndex: 0, displayText: '先扒一下底层源码', ttsText: '先扒一下底层源码，', start: 0.0, end: 1.6, chars: [] },
        { sceneId: 'av_s1', clauseIndex: 1, displayText: '正常张嘴继续讲', ttsText: '正常张嘴继续讲，', start: 1.7, end: 3.1, chars: [] },
        { sceneId: 'av_s1', clauseIndex: 2, displayText: '最崩溃的瞬间是什么？', ttsText: '最崩溃的瞬间是什么？', start: 3.2, end: 4.8, chars: [], avatarMood: 'question' },
      ],
      data: { nodes: [{ title: '入口' }, { title: '内核' }] },
    },
    { avatar: avatarCfg, waveform: wf }
  );

  // Frame 10 (0.33s): scene-level avatarMood 'inspect' pops in at 200px & narrows subtitle max-width
  const htmlInspect = renderPayloadAtFrame(payload, 10);
  assert.ok(htmlInspect.includes('data-avatar-overlay="true"'), 'Avatar overlay must render');
  assert.ok(htmlInspect.includes('data-avatar-sprite="inspect"'), 'Scene mood must pop in during reaction window');
  assert.ok(htmlInspect.includes('data-avatar-size="200"'), 'Default sticker size must be 200px');
  assert.ok(htmlInspect.includes('max-width:68%'), 'Subtitle max-width must narrow to avoid avatar overlap');
  assert.ok(!htmlInspect.includes('#10B981') && !htmlInspect.includes('16, 185, 129'), 'Avatar must never emit green glow');

  // Frame 75 (2.5s): past 1.5s reaction window -> returns to voice-synced talk sprite
  const htmlTalk = renderPayloadAtFrame(payload, 75);
  assert.ok(htmlTalk.includes('data-avatar-sprite="talk"'), 'After scene mood duration, must return to waveform-driven talk sprite');

  // Frame 102 (3.4s): clause 2 has explicit avatarMood='question'
  const htmlClauseMood = renderPayloadAtFrame(payload, 102);
  assert.ok(htmlClauseMood.includes('data-avatar-sprite="question"'), 'Clause-level avatarMood must trigger during clause');

  // Frame 153 (5.1s, past clause 2's 0.14s caption hold & quiet tail): mouth closes cleanly back to idle/blink
  const htmlQuiet = renderPayloadAtFrame(payload, 153);
  assert.ok(
    htmlQuiet.includes('data-avatar-sprite="idle"') || htmlQuiet.includes('data-avatar-sprite="blink"'),
    'Quiet tail must close mouth cleanly'
  );

  // Scene with avatar: false hides avatar and restores wide 78% subtitle max-width
  const hiddenPayload = makeTestPayload(
    { id: 'av_hide', primitive: 'chapter_card', avatar: false, data: { headline: 'Hidden Avatar' } },
    { avatar: avatarCfg, waveform: wf }
  );
  const htmlHidden = renderPayloadAtFrame(hiddenPayload, 30);
  assert.ok(!htmlHidden.includes('data-avatar-overlay="true"'), 'scene.avatar=false must hide avatar');
  assert.ok(htmlHidden.includes('max-width:78%'), 'Hidden avatar must restore full 78% subtitle width');

  // Verify ALL mood glow modes emit zero green
  for (const mode of ['amber', 'white', 'mood', 'none']) {
    for (const mood of ['normal', 'hello', 'idea', 'emphasize', 'inspect', 'approve', 'question', 'awkward', 'wait', 'alert']) {
      const st = runtime.resolveAvatarGlowStyle(mode, mood, true, 0.7);
      assert.ok(!/10b981|139f6b|17b7a6|1ec286|16,\s*185,\s*129/i.test(`${st.ringColor} ${st.glowColor}`), `Green glow forbidden (${mode}/${mood})`);
    }
  }

  // Skia Graphite flicker guards:
  // 1) Sticker mode must NEVER emit CSS filter:drop-shadow or translate3d layers inside AvatarOverlay
  const avatarSlice = htmlTalk.slice(htmlTalk.indexOf('data-avatar-overlay="true"'));
  assert.ok(!avatarSlice.includes('drop-shadow'), 'Sticker avatar must not use CSS filter:drop-shadow (prevents 4K Skia Graphite 1-frame vanishes)');
  assert.ok(!avatarSlice.includes('translate3d'), 'AvatarOverlay must not force nested translate3d compositor layers');
  // 2) Single active <img decoding="sync"> instead of stacking 8+ hidden opacity:0 images
  const imgTags = avatarSlice.match(/<img\b[^>]*>/g) || [];
  assert.equal(imgTags.length, 1, `Expected single active avatar <img>, got ${imgTags.length}`);
  assert.ok(imgTags[0].includes('decoding="sync"'), 'Avatar <img> must specify decoding="sync"');
  // 3) Native smooth per-frame animation at 60fps (consecutive frames interpolate tilt continuously)
  const html60a = renderPayloadAtFrame(payload, 140, 60);
  const html60b = renderPayloadAtFrame(payload, 141, 60);
  assert.notEqual(
    html60a.slice(html60a.indexOf('data-avatar-overlay="true"')),
    html60b.slice(html60b.indexOf('data-avatar-overlay="true"')),
    'Avatar motion should update smoothly at native 60fps'
  );
});

test('Isolated macOS headless browser resolver prevents com.google.Chrome LaunchServices collisions', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vstudio_browser_res_'));
  try {
    const repoDir = path.join(tmpRoot, 'repo');
    const rtDir = path.join(repoDir, 'runtime');
    const pwCache = path.join(tmpRoot, 'ms-playwright');
    fs.mkdirSync(rtDir, { recursive: true });
    fs.mkdirSync(pwCache, { recursive: true });

    const macStable = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const macCanary = '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary';
    assert.equal(isMacOsStableChromePath(macStable), true);
    assert.equal(isMacOsStableChromePath(macCanary), false);
    assert.equal(isMacOsStableChromePath('/Applications/Chromium.app/Contents/MacOS/Chromium'), false);

    // 1. When nothing isolated exists on macOS, capture flags needsEnsureRemotion and keeps Google Chrome.app only as last-resort fallback
    const onlyStable = resolveCaptureBrowser({
      localCfg: {},
      runtimeDir: rtDir,
      repoRoot: repoDir,
      platform: 'darwin',
      env: { PLAYWRIGHT_BROWSERS_PATH: pwCache },
      homeDir: tmpRoot,
      whichFn: () => '',
      existsFn: (p) => p === macStable,
    });
    assert.equal(onlyStable.needsEnsureRemotion, true);
    assert.equal(onlyStable.executablePath, macStable);
    assert.equal(onlyStable.isMacStableChrome, true);
    assert.equal(onlyStable.source, 'macos-stable-fallback');

    // 2. Standalone macOS apps (Canary / Chromium) beat stable Google Chrome.app with zero collision
    const canaryPicked = resolveCaptureBrowser({
      localCfg: {},
      runtimeDir: rtDir,
      repoRoot: repoDir,
      platform: 'darwin',
      env: { PLAYWRIGHT_BROWSERS_PATH: pwCache },
      homeDir: tmpRoot,
      whichFn: () => '',
      existsFn: (p) => p === macStable || p === macCanary,
    });
    assert.equal(canaryPicked.executablePath, macCanary);
    assert.equal(canaryPicked.isMacStableChrome, false);
    assert.equal(canaryPicked.needsEnsureRemotion, false);

    // 3. Repo-root `<repo>/.remotion/chrome-headless-shell` fallback is detected for both capture & Remotion still
    const repoHs = path.join(repoDir, '.remotion', 'chrome-headless-shell', 'mac-arm64', 'chrome-headless-shell');
    fs.mkdirSync(path.dirname(repoHs), { recursive: true });
    fs.writeFileSync(repoHs, '#!/bin/sh\n');
    assert.equal(detectRemotionHeadlessShell({ runtimeDir: rtDir, repoRoot: repoDir }), repoHs);

    const capFromRepoHs = resolveCaptureBrowser({
      localCfg: {},
      runtimeDir: rtDir,
      repoRoot: repoDir,
      platform: 'darwin',
      env: { PLAYWRIGHT_BROWSERS_PATH: pwCache },
      homeDir: tmpRoot,
      whichFn: () => '',
      existsFn: (p) => p === macStable || fs.existsSync(p),
    });
    assert.equal(capFromRepoHs.executablePath, repoHs);
    assert.equal(capFromRepoHs.label, 'chrome-headless-shell');
    assert.equal(capFromRepoHs.isMacStableChrome, false);

    const stillFromRepoHs = resolveRemotionStillBrowser({
      localCfg: {},
      runtimeDir: rtDir,
      repoRoot: repoDir,
      platform: 'darwin',
      env: {},
      homeDir: tmpRoot,
      whichFn: () => '',
      existsFn: (p) => p === macStable,
    });
    assert.equal(stillFromRepoHs.browserExecutable, repoHs);
    assert.equal(stillFromRepoHs.gl, 'angle');
    assert.equal(stillFromRepoHs.isMacStableChrome, false);

    // 4. Playwright-managed chromium_headless_shell takes top priority for capture_web.mjs when present
    const pwHs = path.join(pwCache, 'chromium_headless_shell-1255', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell');
    fs.mkdirSync(path.dirname(pwHs), { recursive: true });
    fs.writeFileSync(pwHs, '#!/bin/sh\n');
    const capFromPw = resolveCaptureBrowser({
      localCfg: {},
      runtimeDir: rtDir,
      repoRoot: repoDir,
      platform: 'darwin',
      env: { PLAYWRIGHT_BROWSERS_PATH: pwCache },
      homeDir: tmpRoot,
      whichFn: () => '',
      existsFn: (p) => p === macStable || fs.existsSync(p),
    });
    assert.equal(capFromPw.executablePath, pwHs);
    assert.equal(capFromPw.label, 'playwright-chromium');
    assert.equal(capFromPw.isMacStableChrome, false);

    // 5. Runtime default `runtime/node_modules/.remotion/chrome-headless-shell` returns browserExecutable=undefined for Remotion still
    const rtHs = path.join(rtDir, 'node_modules', '.remotion', 'chrome-headless-shell', 'mac-arm64', 'chrome-headless-shell');
    fs.mkdirSync(path.dirname(rtHs), { recursive: true });
    fs.writeFileSync(rtHs, '#!/bin/sh\n');
    const stillFromRtHs = resolveRemotionStillBrowser({
      localCfg: {},
      runtimeDir: rtDir,
      repoRoot: repoDir,
      platform: 'darwin',
      env: {},
      homeDir: tmpRoot,
      whichFn: () => '',
      existsFn: (p) => p === macStable,
    });
    assert.equal(stillFromRtHs.browserExecutable, undefined);
    assert.equal(stillFromRtHs.label, 'chrome-headless-shell');
    assert.equal(stillFromRtHs.isMacStableChrome, false);

    // 6. Explicit VSTUDIO_CHROME_PATH=chrome still allows opting into system Chrome with macOS warning flag
    const explicitSystem = resolveCaptureBrowser({
      localCfg: {},
      runtimeDir: rtDir,
      repoRoot: repoDir,
      platform: 'darwin',
      env: { VSTUDIO_CHROME_PATH: 'chrome', PLAYWRIGHT_BROWSERS_PATH: pwCache },
      homeDir: tmpRoot,
      whichFn: () => '',
      existsFn: (p) => p === macStable,
    });
    assert.equal(explicitSystem.executablePath, macStable);
    assert.equal(explicitSystem.label, 'chrome-system');
    assert.equal(explicitSystem.isMacStableChrome, true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('NLE multi-track timeline model builds all 8 tracks, SFX cues, pauses, BGM, media assets, and snap points', () => {
  const chapters = [
    {
      fps: 30,
      chapterIndex: 1,
      totalChapters: 1,
      chapterTitle: '开场拆解',
      chapterStartOffsetSec: 0,
      chapterDurationSec: 10,
      globalTotalDurationSec: 10,
      audioFile: 'preview_demo/chap_01.wav',
      showWaveform: true,
      waveformStyle: 'silk_prism',
      showSubtitles: true,
      waveform: Array.from({ length: 300 }, (_, i) => [Math.abs(Math.sin(i / 10)), 0.4]),
      scenes: [
        {
          id: 'ch1_s1',
          primitive: 'live_web_showcase',
          start: 0,
          end: 5.5,
          duration: 5.5,
          diffStatus: 'modified',
          data: {
            videoFile: './assets/demo.mp4',
            mode: 'full_bleed',
            focusSequence: [{ x: 0.5, y: 0.5, scale: 1.4 }],
            blurZones: [{ x: 0, y: 0, w: 0.1, h: 0.1 }],
          },
          clauses: [
            {
              sceneId: 'ch1_s1',
              clauseIndex: 0,
              voice: 'hahaxiong_en',
              preset: 'en',
              displayText: 'Hello world.',
              ttsText: 'Hello world.',
              reviewText: '你好世界。',
              start: 0.2,
              end: 2.1,
              chars: [
                { text: 'Hello', start: 0.2, end: 1.0 },
                { text: 'world.', start: 1.0, end: 2.1 },
              ],
            },
            {
              sceneId: 'ch1_s1',
              clauseIndex: 1,
              voice: 'hahaxiong_en',
              preset: 'hook',
              displayText: 'Second sentence!',
              ttsText: 'Second sentence!',
              start: 2.6,
              end: 4.8,
              chars: [],
            },
          ],
        },
        {
          id: 'ch1_s2',
          primitive: 'focus_hud_demo',
          start: 5.5,
          end: 10,
          duration: 4.5,
          data: { imageFile: './assets/screen.png' },
          clauses: [
            {
              sceneId: 'ch1_s2',
              clauseIndex: 0,
              displayText: 'Closing shot.',
              ttsText: 'Closing shot.',
              start: 5.7,
              end: 9.2,
              chars: [],
            },
          ],
        },
      ],
      captions: [],
    },
  ];

  const rawProject = {
    slug: 'demo',
    fps: 30,
    speed_factor: 1.05,
    pause_scale: 0.8,
    default_voice: 'hahaxiong',
    default_preset: 'chat',
    bgm: { file: 'assets/bgm/soft_bed.mp3', gain_db: -22, duck_db: -10 },
    chapters: [
      {
        title: '开场拆解',
        scenes: [
          {
            id: 'ch1_s1',
            primitive: 'live_web_showcase',
            sfx: 'impact-bass-1',
            clauses: [
              { display_text: 'Hello world.' },
              { display_text: 'Second sentence!', sfx: 'whoosh-short' },
            ],
          },
          {
            id: 'ch1_s2',
            primitive: 'focus_hud_demo',
            clauses: [{ display_text: 'Closing shot.' }],
          },
          {
            id: 'ch1_s3_old',
            primitive: 'ranked_bars',
            disabled: true,
            clauses: [{ display_text: 'Disabled scene' }],
          },
        ],
      },
    ],
  };

  const notes = {
    ch1_s1_c2: {
      key: 'ch1_s1_c2',
      type: 'clause',
      chapterIndex: 1,
      sceneId: 'ch1_s1',
      clauseIdx: 2,
      ts: '00:02',
      text: 'Second sentence!',
      tags: ['节奏'],
      note: '停顿略长',
    },
  };

  const model = runtime.buildNleTimelineModel(chapters, rawProject, notes, { ch1_s2: true }, 'preview_demo/master.wav');
  assert.equal(model.fps, 30);
  assert.equal(model.totalFrames, 300);
  assert.equal(model.chapters.length, 1);
  assert.equal(model.videoClips.length, 2);
  assert.equal(model.videoClips[0].transitionKind, 'fade_only_full_bleed');
  assert.equal(model.videoClips[0].approvalStatus, 'flagged');
  assert.equal(model.videoClips[1].approvalStatus, 'approved');
  assert.equal(model.mediaClips.length, 2);
  assert.equal(model.mediaClips[0].focusKeyframeCount, 1);
  assert.equal(model.mediaClips[0].blurZoneCount, 1);
  assert.equal(model.overlayClips.length, 1); // HUD fallback when avatar disabled
  assert.equal(model.subtitleClips.length, 3);
  assert.equal(model.subtitleClips[0].chars.length, 2);
  assert.ok(model.pauseGaps.length >= 2);
  assert.equal(model.voiceClips.length, 3);
  assert.equal(model.voiceClips[0].voice, 'hahaxiong_en');
  assert.equal(model.sfxClips.length, 3); // scene explicit + clause explicit + kinetic auto on ch1_s2
  assert.equal(model.bgmClips.length, 1);
  assert.equal(model.bgmClips[0].gainDb, -22);
  assert.equal(model.disabledScenes.length, 1);
  assert.equal(model.noteMarkers.length, 1);
  assert.equal(model.frameEnergies.length, 300);

  assert.equal(runtime.formatSmpteTimecode(65.5, 30, true), '00:01:05:15');
  assert.equal(runtime.formatSmpteTimecode(5, 30, false), '00:05:00');
  const ticks = runtime.computeRulerTicks(20, 10, 30);
  assert.ok(ticks.length > 5 && ticks.some((t) => t.major && t.label === '00:00'));

  const snaps = runtime.collectSnapFrames(model);
  assert.equal(runtime.snapFrameIfNear(164, snaps, 30, 30, 7), 165);
});

test('NLE Batch 1 regressions: sticky waveform overflow:clip, safe rawData formatting, and Player sync on edition switch/hot-reload', () => {
  // 1. Sticky waveform / BGM guard: .nle-lane and .nle-clip-bgm must use overflow: clip (not overflow: hidden)
  const laneRuleMatch = runtime.TIMELINE_STUDIO_STYLES.match(/\.nle-lane\s*\{[^}]*\}/);
  assert.ok(laneRuleMatch, '.nle-lane CSS rule should exist');
  assert.ok(/overflow:\s*clip\s*;/.test(laneRuleMatch[0]), '.nle-lane must use overflow: clip for sticky waveform canvases');
  assert.ok(!/overflow:\s*hidden\s*;/.test(laneRuleMatch[0]), '.nle-lane must not use overflow: hidden');

  const bgmRuleMatch = runtime.TIMELINE_STUDIO_STYLES.match(/\.nle-clip-bgm\s*\{[^}]*\}/);
  assert.ok(bgmRuleMatch, '.nle-clip-bgm CSS rule should exist');
  assert.ok(/overflow:\s*clip\s*;/.test(bgmRuleMatch[0]), '.nle-clip-bgm must use overflow: clip for sticky label');

  // 2. Inspector rawData safe formatting must never throw on undefined, symbol, function, or circular objects
  assert.equal(runtime.formatInspectorRawValue(undefined), 'undefined');
  assert.equal(runtime.formatInspectorRawValue(null), 'null');
  assert.equal(runtime.formatInspectorRawValue(42), '42');
  assert.equal(runtime.formatInspectorRawValue(false), 'false');
  assert.equal(runtime.formatInspectorRawValue('hello'), 'hello');
  assert.equal(runtime.formatInspectorRawValue(() => {}), '() => {}');
  const circular = { a: 1 };
  circular.self = circular;
  assert.equal(runtime.formatInspectorRawValue(circular), '[Unserializable]');
  assert.equal(runtime.formatInspectorRawJson(circular), '[Unserializable]');
  assert.equal(runtime.formatInspectorRawJson(undefined), 'undefined');
  const longObj = { text: 'x'.repeat(200) };
  const formattedLong = runtime.formatInspectorRawValue(longObj, 40);
  assert.equal(formattedLong.length, 41);
  assert.ok(formattedLong.endsWith('…'));

  // 3. Timeline Player sync state transitions
  assert.deepEqual(
    runtime.resolveTimelinePlayerSync({
      isInitialMount: true,
      contextChanged: false,
      initialFrame: 420,
      previousFrame: 0,
      totalFrames: 900,
    }),
    { targetFrame: 420, resetPlaybackState: true, clearTransientUi: false }
  );

  // Edition / project switch resets to frame 0, paused, and clears selection/loop/notes UI
  assert.deepEqual(
    runtime.resolveTimelinePlayerSync({
      isInitialMount: false,
      contextChanged: true,
      initialFrame: 420,
      previousFrame: 500,
      totalFrames: 1000,
    }),
    { targetFrame: 0, resetPlaybackState: true, clearTransientUi: true }
  );

  // Hot-reload on same project/edition preserves and clamps currentFrame while resetting playback state
  assert.deepEqual(
    runtime.resolveTimelinePlayerSync({
      isInitialMount: false,
      contextChanged: false,
      initialFrame: 420,
      previousFrame: 850,
      totalFrames: 600,
    }),
    { targetFrame: 599, resetPlaybackState: true, clearTransientUi: false }
  );

  // Sticky waveform canvas rule should not carry redundant top: 0
  const waveCanvasRule = runtime.TIMELINE_STUDIO_STYLES.match(/\.nle-wave-canvas-sticky\s*\{[^}]*\}/);
  assert.ok(waveCanvasRule && /position:\s*sticky/.test(waveCanvasRule[0]) && !/top:\s*0/.test(waveCanvasRule[0]));
});

test('Notes autosave controller: debounced save, immediate pre-switch flush, edit-during-inflight re-flush, retry, cancel & beacon', async () => {
  const states = [];
  const persisted = [];
  let shouldFailNext = false;
  let resolveSlow = null;

  const ctrl = runtime.createNotesAutosaveController({
    persist: async (snap) => {
      if (resolveSlow) {
        await new Promise((r) => {
          const prev = resolveSlow;
          resolveSlow = null;
          prev(r);
        });
      }
      if (shouldFailNext) {
        shouldFailNext = false;
        return false;
      }
      persisted.push({ slug: snap.slug, md: snap.notesMarkdown });
      return true;
    },
    onStateChange: (s) => states.push(s),
  });

  // 1. Debounced auto-save fires automatically
  ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v1' } }, approvedScenes: {}, notesMarkdown: 'md_v1' });
  ctrl.markDirty();
  ctrl.scheduleDebounced(20);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].md, 'md_v1');
  assert.equal(ctrl.isDirty(), false);
  assert.equal(states[states.length - 1], 'saved');

  // 2. Immediate pre-switch flush cancels debounce and persists synchronously before caller proceeds
  ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v2' } }, approvedScenes: {}, notesMarkdown: 'md_v2' });
  ctrl.markDirty();
  ctrl.scheduleDebounced(5000); // long timer
  const ok2 = await ctrl.flush();
  assert.equal(ok2, true);
  assert.equal(persisted.length, 2);
  assert.equal(persisted[1].md, 'md_v2');
  assert.equal(ctrl.isDirty(), false);

  // 3. Edit occurring while POST is in-flight triggers a follow-up flush with latest snapshot
  let releaseFirst;
  resolveSlow = (done) => {
    releaseFirst = done;
  };
  ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v3a' } }, approvedScenes: {}, notesMarkdown: 'md_v3a' });
  ctrl.markDirty();
  const flushP = ctrl.flush();
  await new Promise((r) => setTimeout(r, 10));
  ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v3b' } }, approvedScenes: {}, notesMarkdown: 'md_v3b' });
  ctrl.markDirty();
  releaseFirst();
  await flushP;
  assert.equal(persisted.length, 4);
  assert.equal(persisted[2].md, 'md_v3a');
  assert.equal(persisted[3].md, 'md_v3b');
  assert.equal(ctrl.isDirty(), false);

  // 4. Failed persist keeps dirty=true so next flush retries
  shouldFailNext = true;
  ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v4' } }, approvedScenes: {}, notesMarkdown: 'md_v4' });
  ctrl.markDirty();
  assert.equal(await ctrl.flush(), false);
  assert.equal(ctrl.isDirty(), true);
  assert.equal(await ctrl.flush(), true);
  assert.equal(ctrl.isDirty(), false);
  assert.equal(persisted[persisted.length - 1].md, 'md_v4');

  // 5. Cancel aborts pending debounce so edition switch never writes old data
  ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v5' } }, approvedScenes: {}, notesMarkdown: 'md_v5' });
  ctrl.markDirty();
  ctrl.scheduleDebounced(15);
  ctrl.cancel();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(ctrl.isDirty(), false);
  assert.equal(persisted[persisted.length - 1].md, 'md_v4');

  // 6. Beacon fallback sends JSON payload on window close and clears dirty flag
  const beacons = [];
  ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v6' } }, approvedScenes: {}, notesMarkdown: 'md_v6' });
  ctrl.markDirty();
  const sent = ctrl.flushBeacon((url, blob) => {
    beacons.push({ url, size: blob.size });
    return true;
  });
  assert.equal(sent, true);
  assert.equal(ctrl.isDirty(), false);
  assert.equal(beacons.length, 1);
  assert.equal(beacons[0].url, '/api/notes');
  assert.ok(beacons[0].size > 10);
});

test('NLE Batch 2 regressions: backend/renderer parity (SFX align:end, BGM/mute_scenes, Avatar, banned SFX, ruler rollover, rawProject fallback, long-video zoom & loop)', () => {
  // 1. formatRulerTime rollover must never emit 00:60 or 00:60.0
  assert.equal(runtime.formatRulerTime(59.995), '01:00');
  assert.equal(runtime.formatRulerTime(59.96), '01:00');
  assert.equal(runtime.formatRulerTime(59.94), '00:59.9');
  assert.equal(runtime.formatRulerTime(119.99), '02:00');

  // 2. Banned SFX matcher mirrors scripts/vstudio/config.py (word boundaries + distortion/crackle/harsh-noise/electric-shock)
  assert.equal(runtime.isBannedSfxName('ecstatic-chime.mp3'), false);
  assert.equal(runtime.isBannedSfxName('terror-boom.wav'), false);
  assert.equal(runtime.isBannedSfxName('whoosh-short'), false);
  assert.equal(runtime.isBannedSfxName('glitch-2'), true);
  assert.equal(runtime.isBannedSfxName('distortion-hit.wav'), true);
  assert.equal(runtime.isBannedSfxName('vinyl-crackle.mp3'), true);
  assert.equal(runtime.isBannedSfxName('harsh-noise'), true);
  assert.equal(runtime.isBannedSfxName('electric-shock.wav'), true);

  // 3. align:'end' SFX anchors tail to scene/clause START (matching chapter_builders.py & audio_fx.py) and sorts chronologically
  const chapters = [
    {
      fps: 30,
      chapterIndex: 1,
      totalChapters: 1,
      chapterTitle: 'Ch1',
      chapterStartOffsetSec: 0,
      chapterDurationSec: 12,
      globalTotalDurationSec: 12,
      audioFile: 'preview_x/chap_01.wav',
      showWaveform: true,
      showSubtitles: true,
      avatar: {
        enabled: true,
        packName: 'Hero',
        sprites: { idle: 'idle.png', talk: 'talk.png' },
        // hideOnChapterCards omitted -> matches AvatarOverlay (visible on chapter_card)
      },
      waveform: Array.from({ length: 360 }, () => [0.3, 0.3]),
      scenes: [
        {
          id: 's1',
          primitive: 'chapter_card',
          start: 0,
          end: 5.5,
          duration: 5.5,
          data: {},
          clauses: [
            { sceneId: 's1', clauseIndex: 0, displayText: 'Intro', ttsText: 'Intro', start: 0.2, end: 4.5, chars: [] },
          ],
        },
        {
          id: 's2',
          primitive: 'live_web_showcase',
          start: 5.5,
          end: 12,
          duration: 6.5,
          data: { videoFile: './assets/demo.mp4' }, // default full-bleed without explicit mode
          clauses: [
            { sceneId: 's2', clauseIndex: 0, displayText: 'Body A', ttsText: 'Body A', start: 5.8, end: 7.4, chars: [] },
            { sceneId: 's2', clauseIndex: 1, displayText: 'Body B', ttsText: 'Body B', start: 7.8, end: 10.6, chars: [] },
          ],
        },
      ],
      captions: [],
    },
  ];

  const rawProject = {
    slug: 'demo2',
    fps: 30,
    voice: 'fallback_voice',
    bgm: { file: 'assets/bgm/bed.mp3', mute_scenes: ['s2'], gain_db: 'bad', duck_db: undefined },
    chapters: [
      {
        title: 'Ch1',
        chapter_tail_pause_ms: 950,
        scenes: [
          { id: 's1', primitive: 'chapter_card', sfx: false, clauses: [{ display_text: 'Intro' }] },
          {
            id: 's2',
            primitive: 'live_web_showcase',
            sfx: 'riser', // align='end' -> tail lands at s2 start (5.5s), NOT s2 end (12.0s)
            clauses: [
              { display_text: 'Body A' },
              { display_text: 'Body B', sfx: 'whoosh-cinematic' }, // align='end' -> tail lands at 7.8s
            ],
          },
        ],
      },
    ],
  };

  const m = runtime.buildNleTimelineModel(chapters, rawProject, {}, {}, '');
  assert.equal(m.hasRawProject, true);
  assert.equal(m.isPassthroughMode, false);
  // Default full-bleed live_web_showcase
  assert.equal(m.videoClips[1].isFullBleed, true);
  assert.equal(m.videoClips[1].transitionKind, 'fade_only_full_bleed');
  // Avatar visible on chapter_card when hideOnChapterCards is undefined (matches AvatarOverlay)
  assert.equal(m.overlayClips.filter((o) => o.overlayKind === 'avatar').length, 2);
  // Fallback voice from rawProject.voice
  assert.equal(m.voiceClips[0].voice, 'fallback_voice');
  // align:'end' scene riser anchored at 5.5s (not 12.0s)
  const riser = m.sfxClips.find((s) => s.name === 'riser');
  assert.ok(riser, 'riser SFX clip should exist');
  assert.equal(riser.align, 'end');
  assert.equal(riser.triggerSec, 5.5);
  assert.ok(riser.startSec < 5.5 && riser.endSec <= 5.55, `riser should swell into 5.5s, got ${riser.startSec}..${riser.endSec}`);
  // align:'end' clause whoosh-cinematic anchored at 7.8s (not 10.6s)
  const clSfx = m.sfxClips.find((s) => s.name === 'whoosh-cinematic');
  assert.ok(clSfx, 'clause whoosh-cinematic should exist');
  assert.equal(clSfx.triggerSec, 7.8);
  assert.ok(clSfx.startSec < 7.8 && clSfx.endSec <= 7.85);
  // SFX clips sorted chronologically
  for (let i = 1; i < m.sfxClips.length; i++) {
    assert.ok(m.sfxClips[i].startFrame >= m.sfxClips[i - 1].startFrame);
  }
  // BGM defaults match audio_fx.py (-28 / -7 / 0.8 / 1.2), no NaN in media asset detail, mute_scenes spans resolved
  assert.equal(m.bgmClips.length, 1);
  assert.equal(m.bgmClips[0].gainDb, -28);
  assert.equal(m.bgmClips[0].duckDb, -7);
  assert.equal(m.bgmClips[0].fadeInSec, 0.8);
  assert.equal(m.bgmClips[0].fadeOutSec, 1.2);
  assert.deepEqual(m.bgmClips[0].muteScenes, ['s2']);
  assert.equal(m.bgmClips[0].muteFrameSpans.length, 1);
  assert.ok(m.bgmClips[0].muteFrameSpans[0].startFrame < m.videoClips[1].startFrame);
  const bgmAsset = m.mediaAssets.find((a) => a.key === 'bgm:assets/bgm/bed.mp3');
  assert.ok(bgmAsset && !bgmAsset.detail.includes('NaN'), `BGM asset detail must not contain NaN: ${bgmAsset?.detail}`);
  // chapter_tail_pause_ms populates chapter-end pause overrideMs
  const tailPause = m.pauseGaps.find((g) => g.afterClauseKey === 's2_c2');
  assert.ok(tailPause && tailPause.overrideMs === 950, 'chapter_tail_pause_ms should surface on chapter-end pause');

  // 4. BGM disabled -> falls back to ambient_bed; bgm:true / empty {} does not fabricate BGM
  const mDisabledBgm = runtime.buildNleTimelineModel(
    chapters,
    { ...rawProject, bgm: { enabled: false, file: 'assets/bgm/bed.mp3' }, ambient_bed: true },
    {},
    {},
    ''
  );
  assert.equal(mDisabledBgm.bgmClips.length, 1);
  assert.equal(mDisabledBgm.bgmClips[0].kind, 'ambient_bed');

  const mEmptyBgm = runtime.buildNleTimelineModel(chapters, { ...rawProject, bgm: true }, {}, {}, '');
  assert.equal(mEmptyBgm.bgmClips.length, 0);

  // 5. No rawProject (standalone review_server) & passthrough mode skip fabricated SFX/BGM
  const mNoRaw = runtime.buildNleTimelineModel(chapters, undefined, {}, {}, '');
  assert.equal(mNoRaw.hasRawProject, false);
  assert.equal(mNoRaw.sfxClips.length, 0);
  assert.equal(mNoRaw.bgmClips.length, 0);

  const mPassthrough = runtime.buildNleTimelineModel(
    chapters,
    { ...rawProject, voice_mode: 'passthrough' },
    {},
    {},
    ''
  );
  assert.equal(mPassthrough.isPassthroughMode, true);
  assert.equal(mPassthrough.sfxClips.length, 0);
  assert.equal(mPassthrough.bgmClips.length, 0);

  // 6. Avatar without sprites.idle falls back to HUD (matching AvatarOverlay)
  const chNoIdle = [{ ...chapters[0], avatar: { enabled: true, packName: 'Broken', sprites: { talk: 'talk.png' } } }];
  const mNoIdle = runtime.buildNleTimelineModel(chNoIdle, rawProject, {}, {}, '');
  assert.equal(mNoIdle.overlayClips.filter((o) => o.overlayKind === 'avatar').length, 0);
  assert.equal(mNoIdle.overlayClips.filter((o) => o.overlayKind === 'hud').length, 1);

  // 7. Long-video fitAll zoom math (30 min = 1800s) & 15s short & slider round-trip
  const fit30m = runtime.computeFitPxPerSec(920, 1800);
  assert.ok(fit30m < 1.0 && fit30m * 1800 <= 920, `30m video must fit in 920px viewport, got ${fit30m} px/s`);
  const min30m = runtime.computeEffectiveMinPx(fit30m);
  const slider30m = runtime.pxPerSecToSliderValue(fit30m, min30m);
  const back30m = runtime.sliderValueToPxPerSec(slider30m, min30m);
  assert.ok(Math.abs(back30m - fit30m) / fit30m < 0.08, `Slider round-trip drifted: ${fit30m} vs ${back30m}`);
  const ticks30m = runtime.computeRulerTicks(fit30m, 1800, 30);
  assert.ok(ticks30m.length >= 6 && ticks30m.some((t) => t.major && t.label === '10:00'));

  const fit15s = runtime.computeFitPxPerSec(1280, 15);
  assert.ok(fit15s > 75 && fit15s <= 120, `15s short should fill wide viewport, got ${fit15s} px/s`);

  // 8. Safe loop range clamping for short tail clips
  const tailLoop = runtime.computeSafeLoopRange(296, 300, 300, 'tail_sfx');
  assert.equal(tailLoop.endFrame, 299);
  assert.ok(tailLoop.startFrame < tailLoop.endFrame);
  const lastFrameLoop = runtime.computeSafeLoopRange(299, 300, 300, 'tiny');
  assert.equal(lastFrameLoop.endFrame, 299);
  assert.equal(lastFrameLoop.startFrame, 297);
});

test('NLE Batch 3 regressions: windowed ruler ticks, 16:9 fit box, audio asset clipIds, unused avatar pruning, and monochrome/responsive CSS contracts', () => {
  // 1. Windowed computeRulerTicks generates O(visible) ticks on 30-min video at max zoom (180 px/s)
  const winTicks = runtime.computeRulerTicks(180, 1800, 30, 600, 608);
  assert.ok(winTicks.length > 5 && winTicks.length < 60, `Expected small O(visible) tick slice, got ${winTicks.length}`);
  assert.ok(winTicks[0].sec >= 599.5 && winTicks[winTicks.length - 1].sec <= 608.5);
  assert.ok(winTicks.some((t) => t.major && t.label === '10:00'));

  // 2. Exact 16:9 monitor framing box under narrow/tall and wide/short containers
  const narrowBox = runtime.computeFitBox16x9(568, 475);
  assert.ok(narrowBox.width <= 568 && narrowBox.height <= 475);
  assert.ok(Math.abs(narrowBox.width / narrowBox.height - 16 / 9) < 0.02, `Expected 16:9, got ${narrowBox.width}x${narrowBox.height}`);
  const wideBox = runtime.computeFitBox16x9(900, 240);
  assert.ok(wideBox.width <= 900 && wideBox.height <= 240);
  assert.ok(Math.abs(wideBox.width / wideBox.height - 16 / 9) < 0.02, `Expected 16:9, got ${wideBox.width}x${wideBox.height}`);
  assert.deepEqual(runtime.computeFitBox16x9(0, 200), { width: 0, height: 0 });

  // 3. Chapter & Master audio assets bind A1 voice clipIds; unused avatar pack (all scenes avatar:false) is pruned
  const chapters = [
    {
      fps: 30,
      chapterIndex: 1,
      totalChapters: 1,
      chapterTitle: 'Ch1',
      chapterStartOffsetSec: 0,
      chapterDurationSec: 6,
      globalTotalDurationSec: 6,
      audioFile: 'preview_b3/chap_01.wav',
      avatar: { enabled: true, packName: 'HiddenPack', sprites: { idle: 'idle.png' } },
      waveform: Array.from({ length: 180 }, () => [0.4]),
      scenes: [
        {
          id: 's1',
          primitive: 'chapter_card',
          avatar: false,
          start: 0,
          end: 6,
          duration: 6,
          data: {},
          clauses: [
            { sceneId: 's1', clauseIndex: 0, displayText: 'Hi', ttsText: 'Hi', start: 0.2, end: 2.0, chars: [] },
            { sceneId: 's1', clauseIndex: 1, displayText: 'Bye', ttsText: 'Bye', start: 2.5, end: 5.0, chars: [] },
          ],
        },
      ],
      captions: [],
    },
  ];
  const m = runtime.buildNleTimelineModel(chapters, { slug: 'b3', chapters: [{ scenes: [{ id: 's1', primitive: 'chapter_card', clauses: ['Hi', 'Bye'] }] }] }, {}, {}, 'preview_b3/master.m4a');
  const chAudio = m.mediaAssets.find((a) => a.key === 'audio:preview_b3/chap_01.wav');
  const masterAudio = m.mediaAssets.find((a) => a.key === 'audio_master:preview_b3/master.m4a');
  assert.ok(chAudio && chAudio.clipIds.length === 2, 'Chapter audio asset must bind its A1 voice clipIds');
  assert.ok(masterAudio && masterAudio.clipIds.length === 2, 'Master audio asset must bind all A1 voice clipIds');
  assert.equal(m.mediaAssets.some((a) => a.category === 'avatar'), false, 'Unused x0 avatar pack must be pruned from Media Pool');

  // 4. Monochrome Geist outer chrome + dual-layer waveform + <= 920px responsive CSS contracts
  assert.ok(runtime.TIMELINE_STUDIO_STYLES.includes('.nle-wave-canvas-played'), 'Dual-layer played waveform canvas style must exist');
  assert.ok(runtime.TIMELINE_STUDIO_STYLES.includes('@media (max-width: 920px)'), 'Must include <= 920px responsive collapse rule');
  assert.ok(runtime.TIMELINE_STUDIO_STYLES.includes('background: var(--surface);'), 'Outer chrome must use Geist CSS variables');
  const loopBandRule = runtime.TIMELINE_STUDIO_STYLES.match(/\.nle-loop-band\s*\{[^}]*\}/);
  assert.ok(loopBandRule && /#FFFFFF/i.test(loopBandRule[0]), '.nle-loop-band must use monochrome white accent');
});

test('NLE multi-segment BGM chapter-relay builds per-segment clips, chapter-aligned spans, scoped mute spans, and single-chapter split', () => {
  const mkCh = (idx, startSec, durSec, sceneId) => ({
    fps: 30,
    chapterIndex: idx,
    totalChapters: 3,
    chapterTitle: `Chapter ${idx}`,
    chapterStartOffsetSec: startSec,
    chapterDurationSec: durSec,
    globalTotalDurationSec: 30,
    audioFile: `preview_bgm/chap_0${idx}.wav`,
    waveform: Array.from({ length: durSec * 30 }, () => [0.35]),
    scenes: [
      {
        id: sceneId,
        primitive: 'chapter_card',
        start: 0,
        end: durSec,
        duration: durSec,
        data: {},
        clauses: [{ sceneId, clauseIndex: 0, displayText: `Ch ${idx}`, ttsText: `Ch ${idx}`, start: 0.2, end: durSec - 0.5, chars: [] }],
      },
    ],
    captions: [],
  });
  const chapters3 = [mkCh(1, 0, 10, 'ch1_s1'), mkCh(2, 10, 10, 'ch2_s1'), mkCh(3, 20, 10, 'ch3_s1')];
  const rawMulti = {
    slug: 'bgm_multi_nle',
    bgm: {
      enabled: true,
      gain_db: -28,
      duck_db: -7,
      crossfade_sec: 1.6,
      mute_scenes: ['ch2_s1'],
      segments: [
        { file: 'Chris Zabriskie - Is That You or Are You You.mp3', from_chapter: 1, to_chapter: 2, gain_db: -28 },
        { file: 'Chris Zabriskie - The Temperature of the Air On the Bow of the Kaleetan.mp3', from_chapter: 3, to_chapter: 3, gain_db: -29.5 },
      ],
    },
    chapters: [
      { title: 'Ch1', scenes: [{ id: 'ch1_s1', primitive: 'chapter_card', clauses: ['Ch 1'] }] },
      { title: 'Ch2', scenes: [{ id: 'ch2_s1', primitive: 'chapter_card', clauses: ['Ch 2'] }] },
      { title: 'Ch3', scenes: [{ id: 'ch3_s1', primitive: 'chapter_card', clauses: ['Ch 3'] }] },
    ],
  };

  const m3 = runtime.buildNleTimelineModel(chapters3, rawMulti, {}, {}, '');
  assert.equal(m3.bgmClips.length, 2);
  assert.equal(m3.bgmClips[0].segmentIndex, 1);
  assert.equal(m3.bgmClips[0].fromChapter, 1);
  assert.equal(m3.bgmClips[0].toChapter, 2);
  assert.equal(m3.bgmClips[0].startFrame, 0);
  assert.equal(m3.bgmClips[0].endFrame, 600);
  assert.equal(m3.bgmClips[0].gainDb, -28);
  assert.equal(m3.bgmClips[0].muteFrameSpans.length, 1);

  assert.equal(m3.bgmClips[1].segmentIndex, 2);
  assert.equal(m3.bgmClips[1].fromChapter, 3);
  assert.equal(m3.bgmClips[1].toChapter, 3);
  assert.equal(m3.bgmClips[1].startFrame, 600);
  assert.equal(m3.bgmClips[1].endFrame, 900);
  assert.equal(m3.bgmClips[1].gainDb, -29.5);
  assert.equal(m3.bgmClips[1].crossfadeSec, 1.6);
  assert.equal(m3.bgmClips[1].muteFrameSpans.length, 0);
  assert.ok(m3.mediaAssets.some((a) => a.key.includes('Is That You or Are You You')));
  assert.ok(m3.mediaAssets.some((a) => a.key.includes('Kaleetan')));

  // Single-chapter 2-track split evenly spans 0..150 and 150..300
  const m1 = runtime.buildNleTimelineModel(
    [mkCh(1, 0, 10, 'ch1_s1')],
    {
      ...rawMulti,
      bgm: {
        enabled: true,
        segments: [
          { file: 'track_a.mp3', gain_db: -28 },
          { file: 'track_b.mp3', gain_db: -29.5 },
        ],
      },
      chapters: [{ title: 'Only', scenes: [{ id: 'ch1_s1', primitive: 'chapter_card', clauses: ['Only'] }] }],
    },
    {},
    {},
    ''
  );
  assert.equal(m1.bgmClips.length, 2);
  assert.equal(m1.bgmClips[0].startFrame, 0);
  assert.equal(m1.bgmClips[0].endFrame, 150);
  assert.equal(m1.bgmClips[1].startFrame, 150);
  assert.equal(m1.bgmClips[1].endFrame, 300);
});

test('VoiceWaveformHud visibility toggle & applyCanvasOverlayOverrides parity', () => {
  const wfOnPayload = makeTestPayload({ primitive: 'chapter_card', data: { headline: 'Waveform On' } }, { showWaveform: true });
  const wfOffPayload = makeTestPayload({ primitive: 'chapter_card', data: { headline: 'Waveform Off' } }, { showWaveform: false });

  const htmlOn = renderPayloadAtFrame(wfOnPayload, 30);
  assert.ok(htmlOn.includes('data-voice-waveform-hud="silk_prism"'), 'showWaveform=true must render bottom-right VoiceWaveformHud');

  const htmlOff = renderPayloadAtFrame(wfOffPayload, 30);
  assert.ok(!htmlOff.includes('data-voice-waveform-hud='), 'showWaveform=false must completely omit bottom-right VoiceWaveformHud');

  const overriddenOff = runtime.applyCanvasOverlayOverrides([wfOnPayload], null, false);
  assert.equal(overriddenOff[0].showWaveform, false);
  assert.equal(wfOnPayload.showWaveform, true, 'Original chapter payload must not be mutated');

  const overriddenOn = runtime.applyCanvasOverlayOverrides([wfOffPayload], null, true);
  assert.equal(overriddenOn[0].showWaveform, true);

  const nleOff = runtime.buildNleTimelineModel(overriddenOff, null, {}, {}, '');
  assert.equal(nleOff.overlayClips[0].showWaveform, false);
  const nleOn = runtime.buildNleTimelineModel(overriddenOn, null, {}, {}, '');
  assert.equal(nleOn.overlayClips[0].showWaveform, true);
});
