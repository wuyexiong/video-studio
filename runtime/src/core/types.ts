import type { Tone } from '../theme/tokens';

export type { Tone };

export type PrimitiveType =
  | 'chapter_card'
  | 'persona_quote'
  | 'dot_matrix_stat'
  | 'flow_3node'
  | 'matrix_compare'
  | 'focus_hud_demo'
  | 'live_web_showcase'
  | 'terminal_code_live'
  | 'ranked_bars'
  | 'evidence_clip'
  | 'skill_editor_spotlight'
  | 'stack_slice_builder'
  | 'traffic_gate_box'
  | 'deep_module_box'
  | 'split_tree_chat_dispatch'
  | 'annotated_ui_tour'
  | 'org_tree_radiate'
  | 'pipeline_timeline_flow'
  | 'defense_boundary_flow'
  | 'row_permission_table'
  | 'acronym_token_slot'
  | 'metaphor_canvas'
  | 'before_after_transformer'
  | 'synergy_puzzle_pair'
  | 'multi_perspective_ring'
  | 'convergent_hub_bus'
  | 'arc_gauge_audit'
  | 'idle_waste_vs_event_wake'
  | 'binary_decision_tree'
  | 'spotlight_window_tour'
  | 'vignette_metaphor_stage'
  | 'surface_vs_background_iceberg'
  | 'git_branch_merge_graph'
  | 'pr_checks_gate_card'
  | 'slot_validation_and_stopwatch'
  | 'autonomous_bot_ui_tester'
  | 'env_isolation_compare'
  | 'swiss_cheese_defense_layers'
  | 'regression_loop_stage'
  | 'dual_track_pipeline_race';

export interface CharTiming {
  text: string;
  start: number; // chapter-relative seconds
  end: number;
}

export type ReviewSubtitleMode = 'off' | 'orig' | 'bilingual' | 'zh';

export interface ClauseTiming {
  sceneId: string;
  clauseIndex: number;
  voice?: string;
  preset?: string;
  displayText: string;
  ttsText: string;
  reviewText?: string;
  start: number; // chapter-relative seconds
  end: number;
  chars: CharTiming[];
  avatarMood?: string;
}

export type SceneDataPayload = Record<string, any>;

export type SceneDiffStatus = 'added' | 'modified' | 'unchanged';

export interface StudioScene<P extends PrimitiveType = PrimitiveType> {
  id: string;
  primitive: P;
  start: number; // chapter-relative seconds
  end: number;
  duration: number;
  clauses: ClauseTiming[];
  data: SceneDataPayload;
  diffStatus?: SceneDiffStatus;
  avatar?: boolean;
  avatarMood?: string;
  avatarMoodDurationSec?: number;
}

export interface DiffSceneWindow {
  id: string;
  chapterIndex: number;
  chapterTitle: string;
  sceneIds: string[];
  primitives: PrimitiveType[];
  status: 'added' | 'modified';
  clipStartSec: number; // chapter-relative start (includes pre-context)
  clipEndSec: number; // chapter-relative end (includes post-context)
  focusStartSec: number; // exact first changed scene start
  focusEndSec: number; // exact last changed scene end
}

export type WaveformStyle = 'bars' | 'silk_ribbon' | 'silk_prism';

export type AvatarShape = 'sticker' | 'circle' | 'rounded';
export type AvatarGlowMode = 'amber' | 'white' | 'mood' | 'none';
export type AvatarMotion = 'editorial' | 'bouncy' | 'still';
export type AvatarPosition = 'bottom_left' | 'bottom_right';
export type AvatarSensitivity = 'calm' | 'balanced' | 'lively';

export interface AvatarRenderConfig {
  enabled?: boolean;
  packName?: string;
  sizePx?: number;
  shape?: AvatarShape;
  glowMode?: AvatarGlowMode;
  motion?: AvatarMotion;
  position?: AvatarPosition;
  sensitivity?: AvatarSensitivity;
  reactionDurationSec?: number;
  hideOnChapterCards?: boolean;
  sprites: Record<string, string>;
}

export interface ChapterRenderPayload {
  fps: number;
  chapterIndex: number;
  totalChapters: number;
  chapterTitle: string;
  chapterStartOffsetSec: number;
  chapterDurationSec: number;
  globalTotalDurationSec: number;
  chapterDurationsSec?: number[];
  chapterFlexWeights?: number[];
  audioFile: string; // filename inside runtime/public/render_job/
  showWaveform?: boolean;
  waveformStyle?: WaveformStyle | string;
  showSubtitles?: boolean;
  subtitleFontSize?: number;
  chapterHudFontSize?: number;
  waveform?: number[][];
  avatar?: AvatarRenderConfig;
  scenes: StudioScene[];
  captions: ClauseTiming[];
}

export function isSceneFullBleed(primitive: string, data?: SceneDataPayload | null): boolean {
  const d = data && typeof data === 'object' ? data : {};
  const wantsFramed = d.mode === 'framed' || d.mode === 'window' || d.fullBleed === false;
  if (primitive === 'live_web_showcase') {
    return !wantsFramed;
  }
  if (primitive === 'spotlight_window_tour') {
    if (d.mode === 'dual_phone_compare') return false;
    const hasRealMedia = Boolean(d.videoFile || d.imageFile);
    const hasTreeItems = Array.isArray(d.treeItems) && d.treeItems.length > 0;
    return (
      d.mode === 'full_bleed_evidence' ||
      d.fullBleed === true ||
      (hasRealMedia && !hasTreeItems && !wantsFramed)
    );
  }
  return false;
}
