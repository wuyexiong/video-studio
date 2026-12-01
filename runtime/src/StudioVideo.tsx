import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  SceneStageTransition,
  SceneThesisHeader,
  computeSceneHeaderSafeTop,
  safeStaticSrc,
} from './core/motion';
import {
  PreviewBurnInHud,
  PreviewPhoneticSubPill,
  hasDistinctPhoneticTts,
} from './core/reviewHud';
import type {
  ChapterRenderPayload,
  CharTiming,
  ClauseTiming,
  PrimitiveType,
  StudioScene,
  Tone,
} from './core/types';
import {
  PrimitiveAcronymTokenSlot,
  PrimitiveAnnotatedUiTour,
  PrimitiveArcGaugeAudit,
  PrimitiveAutonomousBotUiTester,
  PrimitiveBeforeAfterTransformer,
  PrimitiveBinaryDecisionTree,
  PrimitiveChapterCard,
  PrimitiveConvergentHubBus,
  PrimitiveDeepModuleBox,
  PrimitiveDefenseBoundaryFlow,
  PrimitiveDotMatrixStat,
  PrimitiveDualTrackPipelineRace,
  PrimitiveEnvIsolationCompare,
  PrimitiveEvidenceClip,
  PrimitiveFlow3Node,
  PrimitiveFocusHudDemo,
  PrimitiveGitBranchMergeGraph,
  PrimitiveIdleWasteVsEventWake,
  PrimitiveLiveWebShowcase,
  PrimitiveMatrixCompare,
  PrimitiveMetaphorCanvas,
  PrimitiveMultiPerspectiveRing,
  PrimitiveOrgTreeRadiate,
  PrimitivePersonaQuote,
  PrimitivePipelineTimelineFlow,
  PrimitivePrChecksGateCard,
  PrimitiveRankedBars,
  PrimitiveRegressionLoopStage,
  PrimitiveRowPermissionTable,
  PrimitiveSkillEditorSpotlight,
  PrimitiveSlotValidationAndStopwatch,
  PrimitiveSplitTreeChatDispatch,
  PrimitiveSpotlightWindowTour,
  PrimitiveStackSliceBuilder,
  PrimitiveSurfaceVsBackgroundIceberg,
  PrimitiveSwissCheeseDefenseLayers,
  PrimitiveSynergyPuzzlePair,
  PrimitiveTerminalCodeLive,
  PrimitiveTrafficGateBox,
  PrimitiveVignetteMetaphorStage,
} from './primitives';
import { SPRING_SILKY, TOKENS, settle } from './theme/tokens';

export type {
  ChapterRenderPayload,
  CharTiming,
  ClauseTiming,
  PrimitiveType,
  StudioScene,
  Tone,
};

export const PRIMITIVE_REGISTRY: Record<PrimitiveType, React.FC<{ scene: StudioScene }>> = {
  chapter_card: PrimitiveChapterCard,
  persona_quote: PrimitivePersonaQuote,
  dot_matrix_stat: PrimitiveDotMatrixStat,
  flow_3node: PrimitiveFlow3Node,
  matrix_compare: PrimitiveMatrixCompare,
  focus_hud_demo: PrimitiveFocusHudDemo,
  live_web_showcase: PrimitiveLiveWebShowcase,
  terminal_code_live: PrimitiveTerminalCodeLive,
  ranked_bars: PrimitiveRankedBars,
  evidence_clip: PrimitiveEvidenceClip,
  skill_editor_spotlight: PrimitiveSkillEditorSpotlight,
  stack_slice_builder: PrimitiveStackSliceBuilder,
  traffic_gate_box: PrimitiveTrafficGateBox,
  deep_module_box: PrimitiveDeepModuleBox,
  split_tree_chat_dispatch: PrimitiveSplitTreeChatDispatch,
  annotated_ui_tour: PrimitiveAnnotatedUiTour,
  org_tree_radiate: PrimitiveOrgTreeRadiate,
  pipeline_timeline_flow: PrimitivePipelineTimelineFlow,
  defense_boundary_flow: PrimitiveDefenseBoundaryFlow,
  row_permission_table: PrimitiveRowPermissionTable,
  acronym_token_slot: PrimitiveAcronymTokenSlot,
  metaphor_canvas: PrimitiveMetaphorCanvas,
  before_after_transformer: PrimitiveBeforeAfterTransformer,
  synergy_puzzle_pair: PrimitiveSynergyPuzzlePair,
  multi_perspective_ring: PrimitiveMultiPerspectiveRing,
  convergent_hub_bus: PrimitiveConvergentHubBus,
  arc_gauge_audit: PrimitiveArcGaugeAudit,
  idle_waste_vs_event_wake: PrimitiveIdleWasteVsEventWake,
  binary_decision_tree: PrimitiveBinaryDecisionTree,
  spotlight_window_tour: PrimitiveSpotlightWindowTour,
  vignette_metaphor_stage: PrimitiveVignetteMetaphorStage,
  surface_vs_background_iceberg: PrimitiveSurfaceVsBackgroundIceberg,
  git_branch_merge_graph: PrimitiveGitBranchMergeGraph,
  pr_checks_gate_card: PrimitivePrChecksGateCard,
  slot_validation_and_stopwatch: PrimitiveSlotValidationAndStopwatch,
  autonomous_bot_ui_tester: PrimitiveAutonomousBotUiTester,
  env_isolation_compare: PrimitiveEnvIsolationCompare,
  swiss_cheese_defense_layers: PrimitiveSwissCheeseDefenseLayers,
  regression_loop_stage: PrimitiveRegressionLoopStage,
  dual_track_pipeline_race: PrimitiveDualTrackPipelineRace,
};

const SELF_HEADER_AWARE_PRIMITIVES = new Set<PrimitiveType>([
  'focus_hud_demo',
  'skill_editor_spotlight',
  'stack_slice_builder',
  'traffic_gate_box',
  'deep_module_box',
  'split_tree_chat_dispatch',
  'annotated_ui_tour',
  'org_tree_radiate',
  'pipeline_timeline_flow',
  'defense_boundary_flow',
  'row_permission_table',
  'acronym_token_slot',
  'metaphor_canvas',
  'vignette_metaphor_stage',
  'git_branch_merge_graph',
  'pr_checks_gate_card',
  'dual_track_pipeline_race',
]);

export function resolvePrimitiveComponent(scene: StudioScene): React.FC<{ scene: StudioScene }> {
  const mode = scene.data?.mode;
  if (scene.primitive === 'traffic_gate_box' && (mode === 'github_pr_checks' || mode === 'checks_gate')) {
    return PrimitivePrChecksGateCard;
  }
  if (
    (scene.primitive === 'pipeline_timeline_flow' || scene.primitive === 'idle_waste_vs_event_wake') &&
    mode === 'dual_track_race'
  ) {
    return PrimitiveDualTrackPipelineRace;
  }
  if (
    (scene.primitive === 'metaphor_canvas' || scene.primitive === 'before_after_transformer') &&
    mode === 'regression_loop'
  ) {
    return PrimitiveRegressionLoopStage;
  }
  return PRIMITIVE_REGISTRY[scene.primitive] || PrimitiveChapterCard;
}

export { hasDistinctPhoneticTts };

export const StudioVideo: React.FC<{
  payload: ChapterRenderPayload;
  previewHud?: boolean;
  muteAudio?: boolean;
}> = ({ payload, previewHud = false, muteAudio = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const curSec = frame / fps;

  const captions = Array.isArray(payload?.captions) ? payload.captions : [];
  const scenes = Array.isArray(payload?.scenes) ? payload.scenes : [];
  const globalCurSec = (payload?.chapterStartOffsetSec || 0) + curSec;
  const globalPct = Math.min(100, (globalCurSec / Math.max(0.1, payload?.globalTotalDurationSec || 5)) * 100);

  // Prefer the most recently started caption; bridge short <0.38s breath pauses so the dark pill never flickers off/on between sentences!
  let activeCaption: ClauseTiming | undefined;
  for (let i = captions.length - 1; i >= 0; i--) {
    const c = captions[i];
    if (!c) continue;
    const nextC = captions[i + 1];
    const gapToNext = nextC ? nextC.start - c.end : 999;
    const holdEnd = gapToNext > 0 && gapToNext <= 0.38 ? nextC.start : c.end + 0.14;
    if (curSec >= c.start - 0.02 && curSec <= holdEnd) {
      activeCaption = c;
      break;
    }
  }

  let activeScene: StudioScene | undefined;
  for (let i = scenes.length - 1; i >= 0; i--) {
    const s = scenes[i];
    if (s && curSec >= (s.start || 0) - 0.02) {
      activeScene = s;
      break;
    }
  }
  if (!activeScene && scenes.length > 0) {
    activeScene = scenes[0];
  }

  const chapIdxStr = `${String(payload?.chapterIndex || 1).padStart(2, '0')} / ${String(payload?.totalChapters || 1).padStart(2, '0')}`;
  const chapHudEnter = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const segWeights =
    Array.isArray(payload?.chapterFlexWeights) && payload.chapterFlexWeights.length > 1
      ? payload.chapterFlexWeights
      : Array.isArray(payload?.chapterDurationsSec) && payload.chapterDurationsSec.length > 1
      ? payload.chapterDurationsSec
      : null;
  const showSegmentedBar = TOKENS.segmentedTopBarDefault !== false && segWeights !== null;
  const showWaveform = payload?.showWaveform ?? TOKENS.showWaveformDefault;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: TOKENS.canvas,
        fontFamily: TOKENS.fontSans,
        color: TOKENS.ink,
        fontVariantNumeric: 'tabular-nums',
        WebkitFontSmoothing: 'antialiased',
        textRendering: 'geometricPrecision',
      }}
    >
      {!muteAudio && payload?.audioFile ? <Audio src={safeStaticSrc(payload.audioFile)} /> : null}

      {/* Proportional Chapter-Segmented 4px Top Amber Progress Bar */}
      {showSegmentedBar && segWeights ? (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 4,
            background: TOKENS.canvas,
            display: 'flex',
            gap: 3,
            zIndex: 50,
          }}
        >
          {segWeights.map((chWeight, idx) => {
            const cNum = idx + 1;
            const segPct =
              cNum < payload.chapterIndex
                ? 100
                : cNum > payload.chapterIndex
                ? 0
                : Math.min(100, Math.max(0, (curSec / Math.max(0.1, payload.chapterDurationSec)) * 100));
            return (
              <div
                key={idx}
                style={{
                  flex: Math.max(1, chWeight),
                  height: '100%',
                  background: '#363636',
                  overflow: 'hidden',
                }}
              >
                <div style={{ width: `${segPct.toFixed(2)}%`, height: '100%', background: TOKENS.amber }} />
              </div>
            );
          })}
        </div>
      ) : (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 4,
            background: '#363636',
            zIndex: 50,
          }}
        >
          <div style={{ width: `${globalPct}%`, height: '100%', background: TOKENS.amber }} />
        </div>
      )}

      {/* Top-Left Chapter HUD with Smooth Entrance */}
      <div
        style={{
          position: 'absolute',
          top: 22,
          left: 40,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          zIndex: 50,
          opacity: chapHudEnter,
          transform: chapHudEnter === 1 ? 'none' : `translate3d(${interpolate(chapHudEnter, [0, 1], [-16, 0]).toFixed(2)}px, 0, 0)`,
        }}
      >
        <span style={{ fontFamily: TOKENS.fontMono, fontSize: 21, fontWeight: 800, color: TOKENS.amber }}>
          {chapIdxStr}
        </span>
        <span style={{ fontSize: 21, fontWeight: 700, color: TOKENS.inkSecondary }}>
          {payload?.chapterTitle || ''}
        </span>
      </div>

      {/* Preview-Only Timecode & Scene/Clause Burn-in Locator HUD (Hidden on --export) */}
      {previewHud && (
        <PreviewBurnInHud
          chapterIndex={payload?.chapterIndex}
          activeScene={activeScene}
          activeCaption={activeCaption}
          globalCurSec={globalCurSec}
        />
      )}

      {/* Data-Driven 40-Primitive Registry Router + Safe-Area Stage + Silky Transition */}
      {scenes.map((sc) => {
        const fromF = Math.round((sc.start || 0) * fps);
        const endF = Math.round((sc.end || 0) * fps);
        const durF = Math.max(1, endF - fromF);
        const leadCaption = (sc.clauses?.[0]?.displayText || '').slice(0, 16);
        const diffPrefix =
          sc.diffStatus === 'added' ? '[NEW] ' : sc.diffStatus === 'modified' ? '[DIFF] ' : '';
        const durTag = `${(sc.duration || (endF - fromF) / fps).toFixed(1)}s`;
        const seqTrackName = `${diffPrefix}${sc.id} · ${sc.primitive} (${durTag})${leadCaption ? ` · ${leadCaption}` : ''}`;
        const PrimComp = resolvePrimitiveComponent(sc);
        const headerSafeTop = computeSceneHeaderSafeTop(sc.data);
        const needsAutoSafeShift = headerSafeTop > 0 && !SELF_HEADER_AWARE_PRIMITIVES.has(sc.primitive);
        const extraY = needsAutoSafeShift ? Math.min(54, Math.round(headerSafeTop * 0.22)) : 0;
        const safeScale = headerSafeTop >= 250 ? 0.94 : 1;

        return (
          <Sequence key={sc.id} name={seqTrackName} from={fromF} durationInFrames={durF}>
            <SceneStageTransition durationInFrames={durF}>
              <SceneThesisHeader scene={sc} />
              {extraY > 0 || safeScale < 1 ? (
                <AbsoluteFill
                  style={{
                    transform: `translate3d(0, ${extraY}px, 0)${safeScale < 1 ? ` scale(${safeScale})` : ''}`,
                  }}
                >
                  <PrimComp scene={sc} />
                </AbsoluteFill>
              ) : (
                <PrimComp scene={sc} />
              )}
            </SceneStageTransition>
          </Sequence>
        );
      })}

      {/* Forensic Locked #090909 Borderless Subtitle Capsule */}
      {activeCaption && (() => {
        const subFontSize = payload?.subtitleFontSize || TOKENS.subtitleFontSizeDefault || 56;
        const isXlSub = subFontSize >= 54;
        const isLargeSub = subFontSize > 44;
        const capLocalFrame = Math.max(0, frame - Math.round(activeCaption.start * fps));
        const capFade = interpolate(capLocalFrame, [0, 5], [0.62, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        const showTtsHint =
          previewHud && hasDistinctPhoneticTts(activeCaption.displayText, activeCaption.ttsText);
        return (
          <>
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: isXlSub ? 48 : isLargeSub ? 54 : 61,
                display: 'flex',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: 60,
              }}
            >
              <div
                style={{
                  background: TOKENS.subtitleBg,
                  borderRadius: 14,
                  padding: isXlSub ? '16px 42px' : '16px 38px',
                  fontSize: subFontSize,
                  fontWeight: 800,
                  color: TOKENS.ink,
                  letterSpacing: '0.015em',
                  boxShadow: '0 12px 32px rgba(0,0,0,0.46)',
                  maxWidth: isXlSub ? '78%' : '76%',
                  textAlign: 'center',
                  opacity: capFade,
                  transform: 'none',
                }}
              >
                {activeCaption.displayText}
              </div>
            </div>
            {showTtsHint && (
              <PreviewPhoneticSubPill ttsText={activeCaption.ttsText} opacity={capFade} />
            )}
          </>
        );
      })()}

      {/* Bottom-Right Real-Time Voice Waveform HUD */}
      {showWaveform !== false && Array.isArray(payload?.waveform) && payload.waveform.length > 0 && (() => {
        const wfIdx = Math.min(payload.waveform.length - 1, Math.max(0, frame));
        const bars = payload.waveform[wfIdx] || [];
        const avgEnergy = bars.length > 0 ? bars.reduce((a, b) => a + b, 0) / bars.length : 0;
        const isSpeaking = avgEnergy > 0.045;
        return (
          <div
            style={{
              position: 'absolute',
              right: 36,
              bottom: 58,
              height: 58,
              padding: '0 18px',
              borderRadius: 999,
              background: 'rgba(18, 18, 20, 0.86)',
              border: `1px solid ${isSpeaking ? TOKENS.amberBorder : 'rgba(69, 69, 72, 0.75)'}`,
              boxShadow: '0 8px 24px rgba(0,0,0,0.32)',
              display: 'flex',
              alignItems: 'center',
              gap: 11,
              pointerEvents: 'none',
              zIndex: 65,
            }}
          >
            <div
              style={{
                width: 8,
                height: 8,
                borderRadius: 999,
                background: isSpeaking ? TOKENS.amber : TOKENS.inkMuted,
                boxShadow: isSpeaking ? `0 0 ${Math.round(6 + avgEnergy * 10)}px ${TOKENS.amber}` : 'none',
                opacity: isSpeaking ? 0.95 : 0.4,
                transform: `scale(${isSpeaking ? 1 + avgEnergy * 0.25 : 0.9})`,
              }}
            />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 3.5,
                height: 36,
              }}
            >
              {bars.map((v, bIdx) => {
                const clamped = Math.max(0, Math.min(1, v));
                const barH = Math.round(4 + Math.pow(clamped, 0.82) * 30);
                const isCenterPeak = clamped > 0.48;
                const isMidVoice = clamped > 0.14;
                const barColor = isCenterPeak
                  ? TOKENS.amber
                  : isMidVoice
                  ? TOKENS.ink
                  : 'rgba(161, 161, 170, 0.38)';
                return (
                  <div
                    key={bIdx}
                    style={{
                      width: 3.5,
                      height: barH,
                      borderRadius: 999,
                      background: barColor,
                      opacity: isCenterPeak ? 1 : isMidVoice ? 0.88 : 0.5,
                    }}
                  />
                );
              })}
            </div>
          </div>
        );
      })()}
    </AbsoluteFill>
  );
};
