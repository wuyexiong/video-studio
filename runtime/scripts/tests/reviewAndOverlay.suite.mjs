import assert from 'node:assert/strict';
import {
  React,
  ReactDOMServer,
  makeTestPayload,
  renderPayloadAtFrame,
  runtime,
  setMockState,
} from './harness.mjs';

export function registerReviewAndOverlayTests(test) {
  test('4. Built-in Review Trio: Preview Burn-in HUD, Export Cleanliness, Phonetic Sub-Pill & Diff Windows', () => {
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
          { sceneId: 'ch2_s3', clauseIndex: 0, displayText: '普通中文无注音差异', ttsText: '普通中文无注音差异，', start: 0.0, end: 1.5, chars: [] },
          { sceneId: 'ch2_s3', clauseIndex: 1, displayText: '像 Beehiiv 分成达 60%', ttsText: '像 Beehive 分成达百分之六十。', start: 1.7, end: 3.8, chars: [] },
        ],
        data: { items: [{ label: '联盟分成', value: '60%' }, { label: '自然搜索', value: '40%' }] },
      },
      { chapterIndex: 2, totalChapters: 3, chapterStartOffsetSec: 65 }
    );

    setMockState({ frame: 60, fps: 30, width: 1920, height: 1080, durationInFrames: 160 });
    const exportHtml = ReactDOMServer.renderToStaticMarkup(React.createElement(runtime.StudioVideo, { payload: reviewPayload }));
    assert.ok(!exportHtml.includes('句#2/2'));
    assert.ok(!exportHtml.includes('TTS ·'));
    assert.ok(exportHtml.includes('<audio'));

    setMockState({ frame: 15, fps: 30, width: 1920, height: 1080, durationInFrames: 160 });
    const previewClause0Html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(runtime.StudioVideo, { payload: reviewPayload, previewHud: true })
    );
    assert.ok(previewClause0Html.includes('DIFF') && previewClause0Html.includes('Ch02') && previewClause0Html.includes('ch2_s3') && previewClause0Html.includes('句#1/2'));
    assert.ok(!previewClause0Html.includes('TTS ·'));

    setMockState({ frame: 60, fps: 30, width: 1920, height: 1080, durationInFrames: 160 });
    const previewClause1Html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(runtime.StudioVideo, { payload: reviewPayload, previewHud: true })
    );
    assert.ok(previewClause1Html.includes('句#2/2'));
    assert.ok(previewClause1Html.includes('TTS · 像 Beehive 分成达百分之六十。'));

    const mutedTileHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(runtime.StudioVideo, { payload: reviewPayload, previewHud: false, muteAudio: true })
    );
    assert.ok(!mutedTileHtml.includes('<audio'));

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
    setMockState({ frame: 20, fps: 30, width: 1920, height: 1080, durationInFrames: 90 });
    const enExportHtml = ReactDOMServer.renderToStaticMarkup(React.createElement(runtime.StudioVideo, { payload: bilingualPayload }));
    assert.ok(enExportHtml.includes('Only 141 US ratings total') && !enExportHtml.includes('美区一共只有 141 条评分'));

    const enBilingualHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(runtime.StudioVideo, { payload: bilingualPayload, previewHud: true, reviewSubMode: 'bilingual' })
    );
    assert.ok(enBilingualHtml.includes('Only 141 US ratings total') && enBilingualHtml.includes('美区一共只有 141 条评分'));

    const enZhOnlyHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(runtime.StudioVideo, { payload: bilingualPayload, previewHud: true, reviewSubMode: 'zh' })
    );
    assert.ok(enZhOnlyHtml.includes('美区一共只有 141 条评分') && !enZhOnlyHtml.includes('Only 141 US ratings total'));

    const noSubExportHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(runtime.StudioVideo, { payload: { ...bilingualPayload, showSubtitles: false } })
    );
    assert.ok(!noSubExportHtml.includes('Only 141 US ratings total'));
    const offReviewHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(runtime.StudioVideo, { payload: bilingualPayload, previewHud: true, reviewSubMode: 'off' })
    );
    assert.ok(!offReviewHtml.includes('Only 141 US ratings total'));
    const overrideReviewHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(runtime.StudioVideo, { payload: { ...bilingualPayload, showSubtitles: false }, previewHud: true, reviewSubMode: 'bilingual' })
    );
    assert.ok(overrideReviewHtml.includes('Only 141 US ratings total') && overrideReviewHtml.includes('美区一共只有 141 条评分'));

    const enIdx = runtime.buildFullTimelineIndex([bilingualPayload]);
    assert.equal(enIdx.clauses[0].hasReviewText, true);
    assert.equal(runtime.filterTimelineChapters(enIdx.chapters, { searchQuery: '141 条评分' }).length, 1);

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
    assert.equal(wins.length, 2);
    assert.deepEqual(wins[0].sceneIds, ['s2', 's3']);
    assert.equal(wins[0].clipStartSec, 4.0);
    assert.equal(wins[0].clipEndSec, 20.0);
    assert.deepEqual(wins[1].sceneIds, ['s4']);
    assert.equal(wins[1].clipStartSec, 22.0);
    assert.equal(wins[1].clipEndSec, 30.0);

    assert.equal(runtime.computeStoryboardSheetGeometry(1).cols, 1);
    assert.equal(runtime.computeStoryboardSheetGeometry(6).cols, 3);
    assert.equal(runtime.computeStoryboardSheetGeometry(24).cols, 4);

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

    const locAtCh2 = runtime.resolveActivePlayhead(idx, 180);
    assert.equal(locAtCh2.chapter.chapterIndex, 2);
    assert.equal(locAtCh2.scene.sceneId, 'ch2_s1');
    assert.equal(locAtCh2.clause.clauseIdx1, 1);
    assert.ok(runtime.formatSingleLocator(locAtCh2.scene, locAtCh2.clause).includes('ch2_s1 句#1'));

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
    assert.ok(wfBins.every((v) => v >= 0 && v <= 1) && Math.max(...wfBins) >= 0.99);
    assert.equal(runtime.getAdjacentScene(idx, 'ch1_s1', 1).sceneId, 'ch2_s1');
    assert.equal(runtime.getAdjacentScene(idx, 'ch2_s1', -1).sceneId, 'ch1_s1');

    assert.equal(runtime.hasEnglishText('为什么 90% 工具活不过首周？', '为什么百分之九十工具活不过首周？'), false);
    assert.equal(runtime.hasEnglishText('2026 年月流水破 40 万', '二零二六年月流水破四十万'), false);
    assert.equal(runtime.hasEnglishText('挂三个终端跑 Claude Code', '挂三个终端跑 Claude Code，'), true);
    assert.equal(runtime.hasEnglishText('像 Beehiiv 分成 60%', '像 比嗨夫 分成百分之六十。'), true);
    assert.equal(runtime.hasEnglishText('企业采购链路', 'B to B 企业采购链路'), true);
    assert.equal(runtime.hasEnglishText('体积仅 1.7MB', '体积仅一点七兆'), true);
    assert.equal(runtime.hasEnglishText('全角ＡＩ标识', ''), true);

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
    const ch1Combined = {
      ...ch1,
      chapterDurationSec: 11.0,
      scenes: [ch1.scenes[0], { ...chMixed.scenes[0], start: 5.0, end: 11.0, duration: 6.0 }],
    };
    const multiIdx = runtime.buildFullTimelineIndex([ch1Combined, ch2]);
    const enGroups = runtime.filterTimelineChapters(multiIdx.chapters, { englishOnly: true });
    assert.equal(enGroups.length, 2);
    assert.equal(enGroups[0].visibleScenes.length, 1);
    assert.equal(enGroups[0].visibleScenes[0].sc.sceneId, 'ch1_s2');
    assert.equal(enGroups[0].visibleScenes[0].clausesToRender.length, 1);

    const enAndTtsGroups = runtime.filterTimelineChapters(multiIdx.chapters, { englishOnly: true, ttsOnly: true });
    assert.equal(enAndTtsGroups.length, 1);
    assert.equal(enAndTtsGroups[0].visibleScenes[0].sc.sceneId, 'ch2_s1');

    const enUnapprovedGroups = runtime.filterTimelineChapters(multiIdx.chapters, {
      englishOnly: true,
      unapprovedOnly: true,
      approvedScenes: { ch1_s2: true },
    });
    assert.equal(enUnapprovedGroups.length, 1);
    assert.equal(enUnapprovedGroups[0].visibleScenes[0].sc.sceneId, 'ch2_s1');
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

    const htmlInspect = renderPayloadAtFrame(payload, 10);
    assert.ok(htmlInspect.includes('data-avatar-overlay="true"') && htmlInspect.includes('data-avatar-sprite="inspect"'));
    assert.ok(htmlInspect.includes('data-avatar-size="200"') && htmlInspect.includes('max-width:68%'));
    assert.ok(!htmlInspect.includes('#10B981') && !htmlInspect.includes('16, 185, 129'));

    const htmlTalk = renderPayloadAtFrame(payload, 75);
    assert.ok(htmlTalk.includes('data-avatar-sprite="talk"'));
    assert.ok(renderPayloadAtFrame(payload, 102).includes('data-avatar-sprite="question"'));

    const htmlQuiet = renderPayloadAtFrame(payload, 153);
    assert.ok(htmlQuiet.includes('data-avatar-sprite="idle"') || htmlQuiet.includes('data-avatar-sprite="blink"'));

    const htmlHidden = renderPayloadAtFrame(
      makeTestPayload({ id: 'av_hide', primitive: 'chapter_card', avatar: false, data: { headline: 'Hidden Avatar' } }, { avatar: avatarCfg, waveform: wf }),
      30
    );
    assert.ok(!htmlHidden.includes('data-avatar-overlay="true"') && htmlHidden.includes('max-width:78%'));

    for (const mode of ['amber', 'white', 'mood', 'none']) {
      for (const mood of ['normal', 'hello', 'idea', 'emphasize', 'inspect', 'approve', 'question', 'awkward', 'wait', 'alert']) {
        const st = runtime.resolveAvatarGlowStyle(mode, mood, true, 0.7);
        assert.ok(!/10b981|139f6b|17b7a6|1ec286|16,\s*185,\s*129/i.test(`${st.ringColor} ${st.glowColor}`));
      }
    }

    const avatarSlice = htmlTalk.slice(htmlTalk.indexOf('data-avatar-overlay="true"'));
    assert.ok(!avatarSlice.includes('drop-shadow') && !avatarSlice.includes('translate3d'));
    const imgTags = avatarSlice.match(/<img\b[^>]*>/g) || [];
    assert.equal(imgTags.length, 1);
    assert.ok(imgTags[0].includes('decoding="sync"'));
    const html60a = renderPayloadAtFrame(payload, 140, 60);
    const html60b = renderPayloadAtFrame(payload, 141, 60);
    assert.notEqual(html60a.slice(html60a.indexOf('data-avatar-overlay="true"')), html60b.slice(html60b.indexOf('data-avatar-overlay="true"')));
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

    ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v1' } }, approvedScenes: {}, notesMarkdown: 'md_v1' });
    ctrl.markDirty();
    ctrl.scheduleDebounced(20);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0].md, 'md_v1');
    assert.equal(ctrl.isDirty(), false);
    assert.equal(states[states.length - 1], 'saved');

    ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v2' } }, approvedScenes: {}, notesMarkdown: 'md_v2' });
    ctrl.markDirty();
    ctrl.scheduleDebounced(5000);
    assert.equal(await ctrl.flush(), true);
    assert.equal(persisted.length, 2);
    assert.equal(persisted[1].md, 'md_v2');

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

    shouldFailNext = true;
    ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v4' } }, approvedScenes: {}, notesMarkdown: 'md_v4' });
    ctrl.markDirty();
    assert.equal(await ctrl.flush(), false);
    assert.equal(ctrl.isDirty(), true);
    assert.equal(await ctrl.flush(), true);
    assert.equal(ctrl.isDirty(), false);

    ctrl.updateSnapshot({ slug: 'demo_zh', notes: { s1: { note: 'v5' } }, approvedScenes: {}, notesMarkdown: 'md_v5' });
    ctrl.markDirty();
    ctrl.scheduleDebounced(15);
    ctrl.cancel();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(persisted[persisted.length - 1].md, 'md_v4');

    const beacons = [];
    ctrl.updateSnapshot({ slug: 'demo_zh', editionId: 'zh', notes: { s1: { note: 'v6' } }, approvedScenes: {}, notesMarkdown: 'md_v6' });
    ctrl.markDirty();
    const sent = ctrl.flushBeacon((url, blob) => {
      beacons.push({ url, blob });
      return true;
    });
    assert.equal(sent, true);
    assert.equal(ctrl.isDirty(), false);
    assert.equal(beacons[0].url, '/api/notes');
    const beaconBody = JSON.parse(await beacons[0].blob.text());
    assert.equal(beaconBody.slug, 'demo_zh');
    assert.equal(beaconBody.editionId, 'zh');
    assert.equal(beaconBody.markdown, 'md_v6');

    assert.equal(
      await ctrl.commitImmediate({ slug: 'demo_zh', editionId: 'zh', notes: { s1: { note: 'v7' } }, approvedScenes: {}, notesMarkdown: 'md_v7' }),
      true
    );
    assert.equal(persisted[persisted.length - 1].md, 'md_v7');
  });

  test('Self-header-aware extended modes & empty/oversized primitive safety guards', () => {
    const focusPayload = makeTestPayload({
      id: 's_focus',
      primitive: 'focus_hud_card',
      data: {
        mode: 'blur_handoff',
        topTitle: 'UNIQUE_TOP_HEADER_FOCUS',
        title: 'Focus Handoff',
        items: [{ label: 'Step 1', value: 'Active' }],
      },
    });
    const focusHtml = renderPayloadAtFrame(focusPayload, 30);
    assert.equal(focusHtml.split('UNIQUE_TOP_HEADER_FOCUS').length - 1, 1, 'focus_hud_card blur_handoff must render topTitle exactly once');

    const skillPayload = makeTestPayload({
      id: 's_skill',
      primitive: 'skill_editor_card',
      data: {
        mode: 'lint_cleanup',
        topTitle: 'UNIQUE_TOP_HEADER_SKILL',
        title: 'SKILL.md',
      },
    });
    const skillHtml = renderPayloadAtFrame(skillPayload, 30);
    assert.equal(skillHtml.split('UNIQUE_TOP_HEADER_SKILL').length - 1, 1, 'skill_editor_card lint_cleanup must render topTitle exactly once');

    const emptyMatrixPayload = makeTestPayload({
      id: 's_ci_empty',
      primitive: 'build_ci_matrix',
      data: { topTitle: 'Empty Matrix', matrix: [] },
    });
    const emptyMatrixHtml = renderPayloadAtFrame(emptyMatrixPayload, 30);
    assert.ok(emptyMatrixHtml.includes('Empty Matrix'));

    const hugeDotsPayload = makeTestPayload({
      id: 's_dots_clamp',
      primitive: 'dot_matrix_stat',
      data: { metricLabel: '99%', totalDots: 50000, highlightDots: 49500, cols: 500 },
    });
    const hugeDotsHtml = renderPayloadAtFrame(hugeDotsPayload, 30);
    assert.ok(hugeDotsHtml.includes('99%'));
    assert.ok(hugeDotsHtml.length < 400000, 'dot_matrix_stat must clamp oversized dot counts safely');
  });

  test('VoiceWaveformHud visibility toggle & applyCanvasOverlayOverrides parity', () => {
    const wfOnPayload = makeTestPayload({ primitive: 'chapter_card', data: { headline: 'Waveform On' } }, { showWaveform: true });
    const wfOffPayload = makeTestPayload({ primitive: 'chapter_card', data: { headline: 'Waveform Off' } }, { showWaveform: false });

    assert.ok(renderPayloadAtFrame(wfOnPayload, 30).includes('data-voice-waveform-hud="silk_prism"'));
    assert.ok(!renderPayloadAtFrame(wfOffPayload, 30).includes('data-voice-waveform-hud='));

    const overriddenOff = runtime.applyCanvasOverlayOverrides([wfOnPayload], null, false);
    assert.equal(overriddenOff[0].showWaveform, false);
    assert.equal(wfOnPayload.showWaveform, true);

    const overriddenOn = runtime.applyCanvasOverlayOverrides([wfOffPayload], null, true);
    assert.equal(overriddenOn[0].showWaveform, true);

    assert.equal(runtime.buildNleTimelineModel(overriddenOff, null, {}, {}, '').overlayClips[0].showWaveform, false);
    assert.equal(runtime.buildNleTimelineModel(overriddenOn, null, {}, {}, '').overlayClips[0].showWaveform, true);
  });
}
