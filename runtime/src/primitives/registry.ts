import type React from 'react';
import type { PrimitiveType, StudioScene } from '../core/types';
import {
  PrimitiveBeforeAfterTransformer,
  PrimitiveChapterCard,
  PrimitiveEvidenceClip,
  PrimitivePersonaQuote,
  PrimitiveSynergyPuzzlePair,
  PrimitiveVignetteMetaphorStage,
} from './editorial';
import {
  PrimitiveAcronymTokenSlot,
  PrimitiveArcGaugeAudit,
  PrimitiveDotMatrixStat,
  PrimitiveMatrixCompare,
  PrimitiveMetaphorCanvas,
  PrimitiveRankedBars,
  PrimitiveRowPermissionTable,
} from './metricsAndTables';
import {
  PrimitiveBinaryDecisionTree,
  PrimitiveConvergentHubBus,
  PrimitiveDeepModuleBox,
  PrimitiveDefenseBoundaryFlow,
  PrimitiveFlow3Node,
  PrimitiveIdleWasteVsEventWake,
  PrimitiveMultiPerspectiveRing,
  PrimitiveOrgTreeRadiate,
  PrimitivePipelineTimelineFlow,
  PrimitiveStackSliceBuilder,
  PrimitiveTrafficGateBox,
} from './flowsAndArch';
import {
  PrimitiveAnnotatedUiTour,
  PrimitiveFocusHudDemo,
  PrimitiveLiveWebShowcase,
  PrimitiveSkillEditorSpotlight,
  PrimitiveSplitTreeChatDispatch,
  PrimitiveSpotlightWindowTour,
  PrimitiveTerminalCodeLive,
} from './uiAndCodeTours';
import {
  PrimitiveDualTrackPipelineRace,
  PrimitiveGitBranchMergeGraph,
  PrimitivePrChecksGateCard,
  PrimitiveRegressionLoopStage,
  PrimitiveSurfaceVsBackgroundIceberg,
} from './cicdPipelines';
import {
  PrimitiveAutonomousBotUiTester,
  PrimitiveEnvIsolationCompare,
  PrimitiveSlotValidationAndStopwatch,
  PrimitiveSwissCheeseDefenseLayers,
} from './testingAndSafety';

export type PrimitiveComponent = React.FC<{ scene: StudioScene }>;

export interface PrimitiveRegistration {
  component: PrimitiveComponent;
  selfHeaderAware?: boolean;
  modeOverrides?: Record<string, PrimitiveComponent>;
}

/**
 * Canonical 40-Primitive Registry (Single Source of Truth for component dispatch,
 * sub-mode component delegation, and self-header-aware staging).
 */
export const PRIMITIVE_SPECS: Record<PrimitiveType, PrimitiveRegistration> = {
  chapter_card: { component: PrimitiveChapterCard },
  persona_quote: { component: PrimitivePersonaQuote },
  dot_matrix_stat: { component: PrimitiveDotMatrixStat },
  flow_3node: { component: PrimitiveFlow3Node },
  matrix_compare: { component: PrimitiveMatrixCompare },
  focus_hud_demo: { component: PrimitiveFocusHudDemo, selfHeaderAware: true },
  live_web_showcase: { component: PrimitiveLiveWebShowcase },
  terminal_code_live: { component: PrimitiveTerminalCodeLive },
  ranked_bars: { component: PrimitiveRankedBars },
  evidence_clip: { component: PrimitiveEvidenceClip },
  skill_editor_spotlight: { component: PrimitiveSkillEditorSpotlight, selfHeaderAware: true },
  stack_slice_builder: { component: PrimitiveStackSliceBuilder, selfHeaderAware: true },
  traffic_gate_box: {
    component: PrimitiveTrafficGateBox,
    selfHeaderAware: true,
    modeOverrides: {
      github_pr_checks: PrimitivePrChecksGateCard,
      checks_gate: PrimitivePrChecksGateCard,
    },
  },
  deep_module_box: { component: PrimitiveDeepModuleBox, selfHeaderAware: true },
  split_tree_chat_dispatch: { component: PrimitiveSplitTreeChatDispatch, selfHeaderAware: true },
  annotated_ui_tour: { component: PrimitiveAnnotatedUiTour, selfHeaderAware: true },
  org_tree_radiate: { component: PrimitiveOrgTreeRadiate, selfHeaderAware: true },
  pipeline_timeline_flow: {
    component: PrimitivePipelineTimelineFlow,
    selfHeaderAware: true,
    modeOverrides: { dual_track_race: PrimitiveDualTrackPipelineRace },
  },
  defense_boundary_flow: { component: PrimitiveDefenseBoundaryFlow, selfHeaderAware: true },
  row_permission_table: { component: PrimitiveRowPermissionTable, selfHeaderAware: true },
  acronym_token_slot: { component: PrimitiveAcronymTokenSlot, selfHeaderAware: true },
  metaphor_canvas: {
    component: PrimitiveMetaphorCanvas,
    selfHeaderAware: true,
    modeOverrides: { regression_loop: PrimitiveRegressionLoopStage },
  },
  before_after_transformer: {
    component: PrimitiveBeforeAfterTransformer,
    modeOverrides: { regression_loop: PrimitiveRegressionLoopStage },
  },
  synergy_puzzle_pair: { component: PrimitiveSynergyPuzzlePair },
  multi_perspective_ring: { component: PrimitiveMultiPerspectiveRing },
  convergent_hub_bus: { component: PrimitiveConvergentHubBus },
  arc_gauge_audit: { component: PrimitiveArcGaugeAudit },
  idle_waste_vs_event_wake: {
    component: PrimitiveIdleWasteVsEventWake,
    modeOverrides: { dual_track_race: PrimitiveDualTrackPipelineRace },
  },
  binary_decision_tree: { component: PrimitiveBinaryDecisionTree },
  spotlight_window_tour: { component: PrimitiveSpotlightWindowTour },
  vignette_metaphor_stage: { component: PrimitiveVignetteMetaphorStage, selfHeaderAware: true },
  surface_vs_background_iceberg: { component: PrimitiveSurfaceVsBackgroundIceberg },
  git_branch_merge_graph: { component: PrimitiveGitBranchMergeGraph, selfHeaderAware: true },
  pr_checks_gate_card: { component: PrimitivePrChecksGateCard, selfHeaderAware: true },
  slot_validation_and_stopwatch: { component: PrimitiveSlotValidationAndStopwatch },
  autonomous_bot_ui_tester: { component: PrimitiveAutonomousBotUiTester },
  env_isolation_compare: { component: PrimitiveEnvIsolationCompare },
  swiss_cheese_defense_layers: { component: PrimitiveSwissCheeseDefenseLayers },
  regression_loop_stage: { component: PrimitiveRegressionLoopStage },
  dual_track_pipeline_race: { component: PrimitiveDualTrackPipelineRace, selfHeaderAware: true },
};

export const PRIMITIVE_REGISTRY: Record<PrimitiveType, PrimitiveComponent> = Object.fromEntries(
  Object.entries(PRIMITIVE_SPECS).map(([k, spec]) => [k, spec.component])
) as Record<PrimitiveType, PrimitiveComponent>;

export const SELF_HEADER_AWARE_PRIMITIVES = new Set<PrimitiveType>(
  (Object.entries(PRIMITIVE_SPECS) as Array<[PrimitiveType, PrimitiveRegistration]>)
    .filter(([, spec]) => Boolean(spec.selfHeaderAware))
    .map(([k]) => k)
);

export const SELF_HEADER_AWARE_COMPONENTS = new Set<PrimitiveComponent>(
  (Object.values(PRIMITIVE_SPECS) as PrimitiveRegistration[])
    .filter((spec) => Boolean(spec.selfHeaderAware))
    .map((spec) => spec.component)
);

export function resolvePrimitiveComponent(scene: StudioScene): PrimitiveComponent {
  const spec = PRIMITIVE_SPECS[scene.primitive];
  if (!spec) return PrimitiveChapterCard;
  const mode = typeof scene.data?.mode === 'string' ? scene.data.mode : '';
  if (mode && spec.modeOverrides && spec.modeOverrides[mode]) {
    return spec.modeOverrides[mode];
  }
  return spec.component;
}
