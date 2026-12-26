import assert from 'node:assert/strict';
import { runtime } from './harness.mjs';

export function registerNleTimelineTests(test) {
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
            clauses: [{ sceneId: 'ch1_s2', clauseIndex: 0, displayText: 'Closing shot.', ttsText: 'Closing shot.', start: 5.7, end: 9.2, chars: [] }],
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
              clauses: [{ display_text: 'Hello world.' }, { display_text: 'Second sentence!', sfx: 'whoosh-short' }],
            },
            { id: 'ch1_s2', primitive: 'focus_hud_demo', clauses: [{ display_text: 'Closing shot.' }] },
            { id: 'ch1_s3_old', primitive: 'ranked_bars', disabled: true, clauses: [{ display_text: 'Disabled scene' }] },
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
    assert.equal(model.overlayClips.length, 1);
    assert.equal(model.subtitleClips.length, 3);
    assert.ok(model.pauseGaps.length >= 2);
    assert.equal(model.voiceClips.length, 3);
    assert.equal(model.sfxClips.length, 3);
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
    const laneRuleMatch = runtime.TIMELINE_STUDIO_STYLES.match(/\.nle-lane\s*\{[^}]*\}/);
    assert.ok(laneRuleMatch && /overflow:\s*clip\s*;/.test(laneRuleMatch[0]) && !/overflow:\s*hidden\s*;/.test(laneRuleMatch[0]));
    const bgmRuleMatch = runtime.TIMELINE_STUDIO_STYLES.match(/\.nle-clip-bgm\s*\{[^}]*\}/);
    assert.ok(bgmRuleMatch && /overflow:\s*clip\s*;/.test(bgmRuleMatch[0]));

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
    const formattedLong = runtime.formatInspectorRawValue({ text: 'x'.repeat(200) }, 40);
    assert.equal(formattedLong.length, 41);
    assert.ok(formattedLong.endsWith('…'));

    assert.deepEqual(
      runtime.resolveTimelinePlayerSync({ isInitialMount: true, contextChanged: false, initialFrame: 420, previousFrame: 0, totalFrames: 900 }),
      { targetFrame: 420, resetPlaybackState: true, clearTransientUi: false }
    );
    assert.deepEqual(
      runtime.resolveTimelinePlayerSync({ isInitialMount: false, contextChanged: true, initialFrame: 420, previousFrame: 500, totalFrames: 1000 }),
      { targetFrame: 0, resetPlaybackState: true, clearTransientUi: true }
    );
    assert.deepEqual(
      runtime.resolveTimelinePlayerSync({ isInitialMount: false, contextChanged: false, initialFrame: 420, previousFrame: 850, totalFrames: 600 }),
      { targetFrame: 599, resetPlaybackState: true, clearTransientUi: false }
    );

    const waveCanvasRule = runtime.TIMELINE_STUDIO_STYLES.match(/\.nle-wave-canvas-sticky\s*\{[^}]*\}/);
    assert.ok(waveCanvasRule && /position:\s*sticky/.test(waveCanvasRule[0]) && !/top:\s*0/.test(waveCanvasRule[0]));
  });

  test('NLE Batch 2 regressions: backend/renderer parity (SFX align:end, BGM/mute_scenes, Avatar, banned SFX, ruler rollover, rawProject fallback, long-video zoom & loop)', () => {
    assert.equal(runtime.formatRulerTime(59.995), '01:00');
    assert.equal(runtime.formatRulerTime(59.96), '01:00');
    assert.equal(runtime.formatRulerTime(59.94), '00:59.9');
    assert.equal(runtime.formatRulerTime(119.99), '02:00');

    assert.equal(runtime.isBannedSfxName('ecstatic-chime.mp3'), false);
    assert.equal(runtime.isBannedSfxName('terror-boom.wav'), false);
    assert.equal(runtime.isBannedSfxName('whoosh-short'), false);
    assert.equal(runtime.isBannedSfxName('glitch-2'), true);
    assert.equal(runtime.isBannedSfxName('distortion-hit.wav'), true);
    assert.equal(runtime.isBannedSfxName('vinyl-crackle.mp3'), true);
    assert.equal(runtime.isBannedSfxName('harsh-noise'), true);
    assert.equal(runtime.isBannedSfxName('electric-shock.wav'), true);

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
        avatar: { enabled: true, packName: 'Hero', sprites: { idle: 'idle.png', talk: 'talk.png' } },
        waveform: Array.from({ length: 360 }, () => [0.3, 0.3]),
        scenes: [
          {
            id: 's1',
            primitive: 'chapter_card',
            start: 0,
            end: 5.5,
            duration: 5.5,
            data: {},
            clauses: [{ sceneId: 's1', clauseIndex: 0, displayText: 'Intro', ttsText: 'Intro', start: 0.2, end: 4.5, chars: [] }],
          },
          {
            id: 's2',
            primitive: 'live_web_showcase',
            start: 5.5,
            end: 12,
            duration: 6.5,
            data: { videoFile: './assets/demo.mp4' },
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
              sfx: 'riser',
              clauses: [{ display_text: 'Body A' }, { display_text: 'Body B', sfx: 'whoosh-cinematic' }],
            },
          ],
        },
      ],
    };

    const m = runtime.buildNleTimelineModel(chapters, rawProject, {}, {}, '');
    assert.equal(m.hasRawProject, true);
    assert.equal(m.videoClips[1].isFullBleed, true);
    assert.equal(m.overlayClips.filter((o) => o.overlayKind === 'avatar').length, 2);
    assert.equal(m.voiceClips[0].voice, 'fallback_voice');

    const riser = m.sfxClips.find((s) => s.name === 'riser');
    assert.ok(riser && riser.align === 'end' && riser.triggerSec === 5.5 && riser.startSec < 5.5 && riser.endSec <= 5.55);
    const clSfx = m.sfxClips.find((s) => s.name === 'whoosh-cinematic');
    assert.ok(clSfx && clSfx.triggerSec === 7.8 && clSfx.startSec < 7.8 && clSfx.endSec <= 7.85);

    assert.equal(m.bgmClips[0].gainDb, -28);
    assert.equal(m.bgmClips[0].duckDb, -7);
    assert.deepEqual(m.bgmClips[0].muteScenes, ['s2']);
    assert.equal(m.bgmClips[0].muteFrameSpans.length, 1);
    const bgmAsset = m.mediaAssets.find((a) => a.key === 'bgm:assets/bgm/bed.mp3');
    assert.ok(bgmAsset && !bgmAsset.detail.includes('NaN'));
    assert.equal(m.pauseGaps.find((g) => g.afterClauseKey === 's2_c2')?.overrideMs, 950);

    const mDisabledBgm = runtime.buildNleTimelineModel(
      chapters,
      { ...rawProject, bgm: { enabled: false, file: 'assets/bgm/bed.mp3' }, ambient_bed: true },
      {},
      {},
      ''
    );
    assert.equal(mDisabledBgm.bgmClips[0].kind, 'ambient_bed');
    assert.equal(runtime.buildNleTimelineModel(chapters, { ...rawProject, bgm: true }, {}, {}, '').bgmClips.length, 0);
    assert.equal(runtime.buildNleTimelineModel(chapters, undefined, {}, {}, '').sfxClips.length, 0);
    assert.equal(runtime.buildNleTimelineModel(chapters, { ...rawProject, voice_mode: 'passthrough' }, {}, {}, '').sfxClips.length, 0);

    const chNoIdle = [{ ...chapters[0], avatar: { enabled: true, packName: 'Broken', sprites: { talk: 'talk.png' } } }];
    const mNoIdle = runtime.buildNleTimelineModel(chNoIdle, rawProject, {}, {}, '');
    assert.equal(mNoIdle.overlayClips.filter((o) => o.overlayKind === 'avatar').length, 0);
    assert.equal(mNoIdle.overlayClips.filter((o) => o.overlayKind === 'hud').length, 1);

    const fit30m = runtime.computeFitPxPerSec(920, 1800);
    assert.ok(fit30m < 1.0 && fit30m * 1800 <= 920);
    const min30m = runtime.computeEffectiveMinPx(fit30m);
    const back30m = runtime.sliderValueToPxPerSec(runtime.pxPerSecToSliderValue(fit30m, min30m), min30m);
    assert.ok(Math.abs(back30m - fit30m) / fit30m < 0.08);
    assert.ok(runtime.computeRulerTicks(fit30m, 1800, 30).some((t) => t.major && t.label === '10:00'));

    const fit15s = runtime.computeFitPxPerSec(1280, 15);
    assert.ok(fit15s > 75 && fit15s <= 120);

    const tailLoop = runtime.computeSafeLoopRange(296, 300, 300, 'tail_sfx');
    assert.equal(tailLoop.endFrame, 299);
    assert.equal(runtime.computeSafeLoopRange(299, 300, 300, 'tiny').startFrame, 297);
  });

  test('NLE Batch 3 regressions: windowed ruler ticks, 16:9 fit box, audio asset clipIds, unused avatar pruning, and monochrome/responsive CSS contracts', () => {
    const winTicks = runtime.computeRulerTicks(180, 1800, 30, 600, 608);
    assert.ok(winTicks.length > 5 && winTicks.length < 60 && winTicks.some((t) => t.major && t.label === '10:00'));

    const narrowBox = runtime.computeFitBox16x9(568, 475);
    assert.ok(Math.abs(narrowBox.width / narrowBox.height - 16 / 9) < 0.02);
    const wideBox = runtime.computeFitBox16x9(900, 240);
    assert.ok(Math.abs(wideBox.width / wideBox.height - 16 / 9) < 0.02);
    assert.deepEqual(runtime.computeFitBox16x9(0, 200), { width: 0, height: 0 });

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
    const m = runtime.buildNleTimelineModel(
      chapters,
      { slug: 'b3', chapters: [{ scenes: [{ id: 's1', primitive: 'chapter_card', clauses: ['Hi', 'Bye'] }] }] },
      {},
      {},
      'preview_b3/master.m4a'
    );
    assert.equal(m.mediaAssets.find((a) => a.key === 'audio:preview_b3/chap_01.wav')?.clipIds.length, 2);
    assert.equal(m.mediaAssets.find((a) => a.key === 'audio_master:preview_b3/master.m4a')?.clipIds.length, 2);
    assert.equal(m.mediaAssets.some((a) => a.category === 'avatar'), false);

    assert.ok(runtime.TIMELINE_STUDIO_STYLES.includes('.nle-wave-canvas-played'));
    assert.ok(runtime.TIMELINE_STUDIO_STYLES.includes('@media (max-width: 920px)'));
    assert.ok(runtime.TIMELINE_STUDIO_STYLES.includes('background: var(--surface);'));
    const loopBandRule = runtime.TIMELINE_STUDIO_STYLES.match(/\.nle-loop-band\s*\{[^}]*\}/);
    assert.ok(loopBandRule && /#FFFFFF/i.test(loopBandRule[0]));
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
    assert.equal(m3.bgmClips[0].startFrame, 0);
    assert.equal(m3.bgmClips[0].endFrame, 600);
    assert.equal(m3.bgmClips[0].muteFrameSpans.length, 1);
    assert.equal(m3.bgmClips[1].startFrame, 600);
    assert.equal(m3.bgmClips[1].endFrame, 900);
    assert.equal(m3.bgmClips[1].gainDb, -29.5);
    assert.equal(m3.bgmClips[1].crossfadeSec, 1.6);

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
    assert.equal(m1.bgmClips[0].endFrame, 150);
    assert.equal(m1.bgmClips[1].startFrame, 150);
    assert.equal(m1.bgmClips[1].endFrame, 300);
  });
}
