import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { SceneStageTransition, SceneThesisHeader } from './core/motion';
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

export const StudioVideo: React.FC<{
  payload: ChapterRenderPayload;
}> = ({ payload }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const curSec = frame / fps;

  const globalCurSec = payload.chapterStartOffsetSec + curSec;
  const globalPct = Math.min(100, (globalCurSec / Math.max(0.1, payload.globalTotalDurationSec)) * 100);

  // Prefer the most recently started caption; bridge short <0.38s breath pauses so the dark pill never flickers off/on between sentences!
  let activeCaption: ClauseTiming | undefined;
  for (let i = payload.captions.length - 1; i >= 0; i--) {
    const c = payload.captions[i];
    const nextC = payload.captions[i + 1];
    const gapToNext = nextC ? nextC.start - c.end : 999;
    const holdEnd = gapToNext > 0 && gapToNext <= 0.38 ? nextC.start : c.end + 0.14;
    if (curSec >= c.start - 0.02 && curSec <= holdEnd) {
      activeCaption = c;
      break;
    }
  }

  const chapIdxStr = `${String(payload.chapterIndex).padStart(2, '0')} / ${String(payload.totalChapters).padStart(2, '0')}`;
  const chapHudEnter = settle(spring({ frame, fps, config: SPRING_SILKY }));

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
      {payload.audioFile ? <Audio src={staticFile(payload.audioFile)} /> : null}

      {/* Proportional Chapter-Segmented 4px Top Amber Progress Bar */}
      {Array.isArray(payload.chapterDurationsSec) && payload.chapterDurationsSec.length > 1 ? (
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
          {payload.chapterDurationsSec.map((chDur, idx) => {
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
                  flex: Math.max(1, chDur),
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
          {payload.chapterTitle}
        </span>
      </div>

      {/* Data-Driven 31-Primitive Scene Router + Universal Stepper/Thesis Header + Silky Stage Transition */}
      {payload.scenes.map((sc) => {
        const fromF = Math.round(sc.start * fps);
        const endF = Math.round(sc.end * fps);
        const durF = Math.max(1, endF - fromF);
        const leadCaption = (sc.clauses?.[0]?.displayText || '').slice(0, 16);
        const seqTrackName = `${sc.id} [${sc.primitive}]${leadCaption ? ` ${leadCaption}` : ''}`;
        return (
          <Sequence key={sc.id} name={seqTrackName} from={fromF} durationInFrames={durF}>
            <SceneStageTransition durationInFrames={durF}>
              <SceneThesisHeader scene={sc} />
              {sc.primitive === 'chapter_card' && <PrimitiveChapterCard scene={sc} />}
              {sc.primitive === 'persona_quote' && <PrimitivePersonaQuote scene={sc} />}
              {sc.primitive === 'dot_matrix_stat' && <PrimitiveDotMatrixStat scene={sc} />}
              {sc.primitive === 'flow_3node' && <PrimitiveFlow3Node scene={sc} />}
              {sc.primitive === 'matrix_compare' && <PrimitiveMatrixCompare scene={sc} />}
              {sc.primitive === 'focus_hud_demo' && <PrimitiveFocusHudDemo scene={sc} />}
              {sc.primitive === 'live_web_showcase' && <PrimitiveLiveWebShowcase scene={sc} />}
              {sc.primitive === 'terminal_code_live' && <PrimitiveTerminalCodeLive scene={sc} />}
              {sc.primitive === 'ranked_bars' && <PrimitiveRankedBars scene={sc} />}
              {sc.primitive === 'evidence_clip' && <PrimitiveEvidenceClip scene={sc} />}
              {sc.primitive === 'skill_editor_spotlight' && <PrimitiveSkillEditorSpotlight scene={sc} />}
              {sc.primitive === 'stack_slice_builder' && <PrimitiveStackSliceBuilder scene={sc} />}
              {sc.primitive === 'traffic_gate_box' &&
                (sc.data?.mode === 'github_pr_checks' || sc.data?.mode === 'checks_gate' ? (
                  <PrimitivePrChecksGateCard scene={sc} />
                ) : (
                  <PrimitiveTrafficGateBox scene={sc} />
                ))}
              {sc.primitive === 'deep_module_box' && <PrimitiveDeepModuleBox scene={sc} />}
              {sc.primitive === 'split_tree_chat_dispatch' && <PrimitiveSplitTreeChatDispatch scene={sc} />}
              {sc.primitive === 'annotated_ui_tour' && <PrimitiveAnnotatedUiTour scene={sc} />}
              {sc.primitive === 'org_tree_radiate' && <PrimitiveOrgTreeRadiate scene={sc} />}
              {sc.primitive === 'pipeline_timeline_flow' &&
                (sc.data?.mode === 'dual_track_race' ? (
                  <PrimitiveDualTrackPipelineRace scene={sc} />
                ) : (
                  <PrimitivePipelineTimelineFlow scene={sc} />
                ))}
              {sc.primitive === 'defense_boundary_flow' && <PrimitiveDefenseBoundaryFlow scene={sc} />}
              {sc.primitive === 'row_permission_table' && <PrimitiveRowPermissionTable scene={sc} />}
              {sc.primitive === 'acronym_token_slot' && <PrimitiveAcronymTokenSlot scene={sc} />}
              {sc.primitive === 'metaphor_canvas' &&
                (sc.data?.mode === 'regression_loop' ? (
                  <PrimitiveRegressionLoopStage scene={sc} />
                ) : (
                  <PrimitiveMetaphorCanvas scene={sc} />
                ))}
              {sc.primitive === 'before_after_transformer' &&
                (sc.data?.mode === 'regression_loop' ? (
                  <PrimitiveRegressionLoopStage scene={sc} />
                ) : (
                  <PrimitiveBeforeAfterTransformer scene={sc} />
                ))}
              {sc.primitive === 'synergy_puzzle_pair' && <PrimitiveSynergyPuzzlePair scene={sc} />}
              {sc.primitive === 'multi_perspective_ring' && <PrimitiveMultiPerspectiveRing scene={sc} />}
              {sc.primitive === 'convergent_hub_bus' && <PrimitiveConvergentHubBus scene={sc} />}
              {sc.primitive === 'arc_gauge_audit' && <PrimitiveArcGaugeAudit scene={sc} />}
              {sc.primitive === 'idle_waste_vs_event_wake' &&
                (sc.data?.mode === 'dual_track_race' ? (
                  <PrimitiveDualTrackPipelineRace scene={sc} />
                ) : (
                  <PrimitiveIdleWasteVsEventWake scene={sc} />
                ))}
              {sc.primitive === 'binary_decision_tree' && <PrimitiveBinaryDecisionTree scene={sc} />}
              {sc.primitive === 'spotlight_window_tour' && <PrimitiveSpotlightWindowTour scene={sc} />}
              {sc.primitive === 'vignette_metaphor_stage' && <PrimitiveVignetteMetaphorStage scene={sc} />}
              {sc.primitive === 'surface_vs_background_iceberg' && <PrimitiveSurfaceVsBackgroundIceberg scene={sc} />}
              {sc.primitive === 'git_branch_merge_graph' && <PrimitiveGitBranchMergeGraph scene={sc} />}
              {sc.primitive === 'pr_checks_gate_card' && <PrimitivePrChecksGateCard scene={sc} />}
              {sc.primitive === 'slot_validation_and_stopwatch' && <PrimitiveSlotValidationAndStopwatch scene={sc} />}
              {sc.primitive === 'autonomous_bot_ui_tester' && <PrimitiveAutonomousBotUiTester scene={sc} />}
              {sc.primitive === 'env_isolation_compare' && <PrimitiveEnvIsolationCompare scene={sc} />}
              {sc.primitive === 'swiss_cheese_defense_layers' && <PrimitiveSwissCheeseDefenseLayers scene={sc} />}
              {sc.primitive === 'regression_loop_stage' && <PrimitiveRegressionLoopStage scene={sc} />}
              {sc.primitive === 'dual_track_pipeline_race' && <PrimitiveDualTrackPipelineRace scene={sc} />}
            </SceneStageTransition>
          </Sequence>
        );
      })}

      {/* Forensic Locked #090909 Borderless Subtitle Capsule (bottom: 61px standard, fontWeight: 800) */}
      {activeCaption && (() => {
        const subFontSize = payload.subtitleFontSize || 56;
        const isXlSub = subFontSize >= 54;
        const isLargeSub = subFontSize > 44;
        const capLocalFrame = Math.max(0, frame - Math.round(activeCaption.start * fps));
        const capFade = interpolate(capLocalFrame, [0, 5], [0.62, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        return (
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
        );
      })()}

      {/* Bottom-Right Real-Time Voice Waveform HUD */}
      {payload.showWaveform !== false && Array.isArray(payload.waveform) && payload.waveform.length > 0 && (() => {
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
              border: `1px solid ${isSpeaking ? 'rgba(245, 158, 11, 0.42)' : 'rgba(69, 69, 72, 0.75)'}`,
              boxShadow: '0 8px 24px rgba(0,0,0,0.32)',
              display: 'flex',
              alignItems: 'center',
              gap: 11,
              pointerEvents: 'none',
              zIndex: 65,
            }}
          >
            {/* Amber Vocal Activity Pulse Dot */}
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
            {/* 16 Symmetric Multi-Band Vocal Bars */}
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
