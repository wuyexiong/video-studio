import assert from 'node:assert/strict';
import {
  React,
  ReactDOMServer,
  assertCleanRenderedHtml,
  designTokens,
  makeTestPayload,
  parseCatalogExamples,
  renderPayloadAtFrame,
  runtime,
} from './harness.mjs';

export function registerPrimitivesTests(test) {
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
      const sparsePayload = makeTestPayload({
        primitive: prim,
        duration: undefined,
        clauses: [{ sceneId: 's1', clauseIndex: 0, displayText: '单句无时长', ttsText: '单句无时长。', start: 0, end: 1.5, chars: [] }],
        data: {},
      });
      for (const f of [0, 20, 60]) {
        assertCleanRenderedHtml(renderPayloadAtFrame(sparsePayload, f), `${prim}[empty,no-duration]@f${f}`);
      }

      const zeroClausePayload = makeTestPayload({ primitive: prim, clauses: [], data: {} });
      assertCleanRenderedHtml(renderPayloadAtFrame(zeroClausePayload, 15), `${prim}[zero-clauses]@f15`);
    }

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
    assert.equal(runtime.resolveFocusedTarget(2, 3, 3, [0, 1, -1]), 'overview');
    assert.equal(runtime.resolveFocusedTarget(0, 3, 3, [0, 1, -1]), 0);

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
      120
    );
    assertCleanRenderedHtml(termHtml, 'terminal_code_live[clauseFocus=-1]');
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
      65
    );
    assert.ok(matrix1D.includes('opacity:0.58'), 'Expected documented 1D itemFocus to dim non-focused row to 0.58');

    const chartSvg = ReactDOMServer.renderToStaticMarkup(React.createElement(runtime.StudioVectorIcon, { name: 'chart' }));
    const layersSvg = ReactDOMServer.renderToStaticMarkup(React.createElement(runtime.StudioVectorIcon, { name: 'layers' }));
    assert.notEqual(chartSvg, layersSvg, "'chart' icon must not fall back to 'layers'");
    assert.ok(chartSvg.includes('<rect'), "'chart' icon must render ascending vector bars");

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
    assert.equal((renderPayloadAtFrame(evPayload, 10).match(/4px solid rgba\(254, 138, 0, 0\.000\)/g) || []).length, 2);
    assert.equal((renderPayloadAtFrame(evPayload, 70).match(/4px solid rgba\(254, 138, 0, 0\.000\)/g) || []).length, 1);
    assert.equal((renderPayloadAtFrame(evPayload, 125).match(/4px solid rgba\(254, 138, 0, 0\.450\)/g) || []).length, 1);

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
    assert.equal((ringHtml.match(/scale\(1\.1\)/g) || []).length, 1);

    const spotPayload = makeTestPayload({
      primitive: 'spotlight_window_tour',
      data: {
        focusSequence: [
          { xPct: 10, yPct: 10, wPct: 30, hPct: 20, zoomScale: 1.1, stepClause: 0 },
          { xPct: 50, yPct: 40, wPct: 30, hPct: 20, zoomScale: 1.3, stepClause: 1 },
        ],
      },
    });
    assert.ok(!renderPayloadAtFrame(spotPayload, 52).includes('left:50%'));
    assert.ok(renderPayloadAtFrame(spotPayload, 95).includes('left:50%'));

    assert.equal(runtime.TOKENS.amber, designTokens.amber_brand);
    assert.equal(runtime.TOKENS.subtitleFontSizeDefault, designTokens.subtitle_font_size_px);
    assert.equal(runtime.TOKENS.chapterHudFontSizeDefault, designTokens.chapter_hud_font_size_px);
    assert.equal(designTokens.chapter_hud_font_size_px, 40);
    assert.ok(runtime.TOKENS.subtitleBg.startsWith('rgba(9, 9, 9,'));

    assert.ok(renderPayloadAtFrame(makeTestPayload({ primitive: 'chapter_card', data: { headline: '默认章节角标' } }), 30).includes('font-size:40px'));
    assert.ok(
      renderPayloadAtFrame(
        makeTestPayload({ primitive: 'chapter_card', data: { headline: '自定义章节角标' } }, { chapterHudFontSize: 48 }),
        30
      ).includes('font-size:48px')
    );

    const tallHtml = renderPayloadAtFrame(
      makeTestPayload({
        primitive: 'live_web_showcase',
        data: {
          stepper: ['第1步', '第2步', '第3步', '第4步'],
          topPill: '核心架构拆解',
          topTitle: '四步全链路端到端验证',
          placeholderLabel: '60fps Demo',
        },
      }),
      30
    );
    assert.ok(tallHtml.includes('scale(0.94)'));

    const badDot = runtime.validatePrimitiveSceneData('dot_matrix_stat', { statValue: '60%' });
    assert.equal(badDot.ok, false);
    assert.ok(badDot.issues[0].includes('statValue'));
  });

  test('5. live_web_showcase & spotlight_window_tour full-bleed default + framed opt-out (schema + SSR + fade-only)', () => {
    const schema = runtime.PRIMITIVE_DATA_SCHEMAS.live_web_showcase;
    assert.ok(schema.safeParse({ mode: 'full_bleed', videoFile: 'assets/hf_intro.mp4' }).success);
    assert.ok(schema.safeParse({ mode: 'framed', videoFile: 'assets/web_demo.mp4' }).success);
    assert.ok(schema.safeParse({ fullBleed: true, objectFit: 'contain', videoFile: 'assets/hf_intro.mp4', footnote: 'HyperFrames 1080p' }).success);
    assert.equal(schema.safeParse({ mode: 'invalid_mode', videoFile: 'assets/hf_intro.mp4' }).success, false);
    assert.ok(runtime.PRIMITIVE_DATA_SCHEMAS.spotlight_window_tour.safeParse({ mode: 'framed', imageFile: 'assets/shot.png' }).success);

    const htmlDefaultFullBleed = renderPayloadAtFrame(
      makeTestPayload({ id: 'fb_default_s1', primitive: 'live_web_showcase', data: { videoFile: 'assets/hf_intro.mp4' } }),
      45
    );
    assert.ok(htmlDefaultFullBleed.includes('data-full-bleed="true"'));
    assert.ok(htmlDefaultFullBleed.includes('object-fit:cover'));
    assert.ok(!htmlDefaultFullBleed.includes('border-radius:16px'));
    assert.ok(!htmlDefaultFullBleed.includes('width:1160px'));

    const htmlFramed = renderPayloadAtFrame(
      makeTestPayload({ id: 'framed_s1', primitive: 'live_web_showcase', data: { mode: 'framed', videoFile: 'assets/web_demo.mp4' } }),
      45
    );
    assert.ok(!htmlFramed.includes('data-full-bleed="true"'));
    assert.ok(htmlFramed.includes('border-radius:16px'));

    const htmlSwDefault = renderPayloadAtFrame(
      makeTestPayload({ id: 'sw_default_s1', primitive: 'spotlight_window_tour', data: { imageFile: 'assets/evidence.png' } }),
      45
    );
    assert.ok(htmlSwDefault.includes('data-full-bleed="true"'));

    const htmlSwFramed = renderPayloadAtFrame(
      makeTestPayload({ id: 'sw_framed_s1', primitive: 'spotlight_window_tour', data: { mode: 'framed', imageFile: 'assets/evidence.png' } }),
      45
    );
    assert.ok(!htmlSwFramed.includes('data-full-bleed="true"'));

    // Declarative PRIMITIVE_SPECS modeOverrides dispatch parity
    assert.equal(
      runtime.resolvePrimitiveComponent({ id: 't1', primitive: 'traffic_gate_box', clauses: [], data: { mode: 'github_pr_checks' } }),
      runtime.PRIMITIVE_REGISTRY.pr_checks_gate_card
    );
    assert.equal(
      runtime.resolvePrimitiveComponent({ id: 't2', primitive: 'pipeline_timeline_flow', clauses: [], data: { mode: 'dual_track_race' } }),
      runtime.PRIMITIVE_REGISTRY.dual_track_pipeline_race
    );
    assert.equal(
      runtime.resolvePrimitiveComponent({ id: 't3', primitive: 'before_after_transformer', clauses: [], data: { mode: 'regression_loop' } }),
      runtime.PRIMITIVE_REGISTRY.regression_loop_stage
    );
  });
}
