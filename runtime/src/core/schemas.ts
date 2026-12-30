import { z } from 'zod';
import type { PrimitiveType } from './types';

export const ToneSchema = z.enum(['neutral', 'amber', 'emerald', 'coral']);

export const FocusTargetSchema = z.union([z.number(), z.literal('all'), z.literal('overview')]);

export const StepperStepSchema = z.union([
  z.string(),
  z.object({
    label: z.string(),
    status: z.enum(['done', 'active', 'pending']).optional(),
  }).strict(),
]);

export const StepperBracketSchema = z.object({
  startIndex: z.number(),
  endIndex: z.number(),
  label: z.string(),
}).strict();

export const UniversalHeaderFields = {
  topPill: z.string().optional(),
  topPillTag: z.string().optional(),
  topTitle: z.string().optional(),
  topAccentWord: z.string().optional(),
  topAccentTone: ToneSchema.optional(),
  stepper: z.array(StepperStepSchema).optional(),
  stepperStyle: z.enum(['pills', 'circles']).optional(),
  stepperBracket: StepperBracketSchema.optional(),
  stepperBrackets: z.array(StepperBracketSchema).optional(),
  activeStepIndex: z.number().optional(),
  subStepper: z.array(z.string()).optional(),
  activeSubStepIndex: z.number().optional(),
  clauseFocus: z.array(FocusTargetSchema).optional(),
};

const CalloutSchema = z.object({
  tone: ToneSchema.optional(),
  badge: z.string().optional(),
  title: z.string().optional(),
  bigMetric: z.union([z.string(), z.number()]).optional(),
  note: z.string().optional(),
  items: z.array(z.string()).optional(),
}).strict();

const BoxPctSchema = z.object({
  xPct: z.number(),
  yPct: z.number(),
  wPct: z.number(),
  hPct: z.number(),
}).strict();

const FocusSeqItemSchema = z.object({
  xPct: z.number(),
  yPct: z.number(),
  wPct: z.number(),
  hPct: z.number(),
  zoomScale: z.number().optional(),
  tag: z.string().optional(),
  stepClause: z.number().optional(),
}).strict();

const RegressionLoopFields = {
  positiveLabel: z.string().optional(),
  negativeLabel: z.string().optional(),
};

const DualTrackRaceFields = {
  topTrack: z.object({
    title: z.string().optional(),
    subtitle: z.string().optional(),
    gateLabel: z.string().optional(),
    endTitle: z.string().optional(),
    endStatus: z.string().optional(),
  }).strict().optional(),
  bottomTrack: z.object({
    title: z.string().optional(),
    subtitle: z.string().optional(),
    engineLabel: z.string().optional(),
    autoBadge: z.string().optional(),
    endTitle: z.string().optional(),
    unlockedFeatureLabel: z.string().optional(),
  }).strict().optional(),
  autoClause: z.number().optional(),
};

const PrChecksGateFields = {
  cardTitle: z.string().optional(),
  cardIdTag: z.string().optional(),
  statusBadge: z.string().optional(),
  routeLabel: z.string().optional(),
  pendingHeading: z.string().optional(),
  passedHeading: z.string().optional(),
  failedHeading: z.string().optional(),
  checks: z.array(
    z.union([
      z.string(),
      z.object({ label: z.string(), status: z.enum(['pass', 'fail']).optional() }).strict(),
    ])
  ).optional(),
  actionButtonLabel: z.string().optional(),
  clickedButtonLabel: z.string().optional(),
  passClause: z.number().optional(),
  clickClause: z.number().optional(),
};

const DeepModuleFields = {
  callerLabel: z.string().optional(),
  doorFunction: z.string().optional(),
  rooms: z.array(
    z.union([
      z.string(),
      z.object({ title: z.string().optional(), label: z.string().optional(), sub: z.string().optional() }).strict(),
    ])
  ).optional(),
  bottomCaption: z.string().optional(),
  gateClause: z.number().optional(),
  innerClause: z.number().optional(),
};

export const PRIMITIVE_DATA_SCHEMAS: Record<PrimitiveType, z.ZodObject<any>> = {
  chapter_card: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'flash_stamp']).optional(),
    eyebrow: z.string().optional(),
    headline: z.string().optional(),
    subheadline: z.string().optional(),
    tone: ToneSchema.optional(),
    pills: z.array(z.string()).optional(),
    heroUnderlineMode: z.boolean().optional(),
    underlineWidthPct: z.number().optional(),
  }).strict(),

  persona_quote: z.object({
    ...UniversalHeaderFields,
    name: z.string().optional(),
    avatarMonogram: z.string().optional(),
    avatarFile: z.string().optional(),
    role: z.string().optional(),
    badges: z.array(z.string()).optional(),
    quote: z.string().optional(),
    source: z.string().optional(),
  }).strict(),

  dot_matrix_stat: z.object({
    ...UniversalHeaderFields,
    gridCaption: z.string().optional(),
    totalDots: z.number().int().min(1).max(600).optional(),
    cols: z.number().int().min(1).max(40).optional(),
    rows: z.number().int().min(1).max(25).optional(),
    highlightDots: z.number().min(0).max(600).optional(),
    tone: ToneSchema.optional(),
    metricValue: z.union([z.string(), z.number()]).optional(),
    metricLabel: z.string().optional(),
    badges: z.array(z.string()).optional(),
  }).strict(),

  flow_3node: z.object({
    ...UniversalHeaderFields,
    nodes: z.array(
      z.object({
        tag: z.string().optional(),
        title: z.string(),
        subtitle: z.string().optional(),
        bigValue: z.union([z.string(), z.number()]).optional(),
        badge: z.string().optional(),
        tone: ToneSchema.optional(),
      }).strict()
    ).optional(),
  }).strict(),

  matrix_compare: z.object({
    ...UniversalHeaderFields,
    itemFocus: z.array(
      z.union([z.number(), z.tuple([z.number(), z.number()]), z.null()])
    ).optional(),
    columns: z.array(
      z.object({
        header: z.string(),
        tone: ToneSchema.optional(),
        items: z.array(
          z.object({
            title: z.string(),
            detail: z.string().optional(),
            badge: z.string().optional(),
          }).strict()
        ).optional(),
      }).strict()
    ).optional(),
  }).strict(),

  focus_hud_demo: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'blur_handoff', 'blur_strikethrough']).optional(),
    backdropCards: z.array(
      z.object({
        title: z.string(),
        detail: z.string().optional(),
        code: z.string().optional(),
        status: z.string().optional(),
        tone: ToneSchema.optional(),
      }).strict()
    ).optional(),
    hudEyebrow: z.string().optional(),
    hudTitle: z.string().optional(),
    hudBadge: z.string().optional(),
    metaPills: z.array(z.string()).optional(),
    promptText: z.string().optional(),
    monoPrompt: z.boolean().optional(),
    hudSubtext: z.string().optional(),
    primaryAction: z.string().optional(),
    clickedLabel: z.string().optional(),
    secondaryAction: z.string().optional(),
    // blur_handoff / blur_strikethrough fields
    handoffClause: z.number().optional(),
    replyClause: z.number().optional(),
    rawTitle: z.string().optional(),
    rawLines: z.array(
      z.union([z.string(), z.object({ text: z.string(), isError: z.boolean().optional() }).strict()])
    ).optional(),
    skipBadgeLabel: z.string().optional(),
    connectorLabel: z.string().optional(),
    agentWindowTitle: z.string().optional(),
    agentPrompt: z.string().optional(),
    agentReply: z.string().optional(),
    agentSubTree: z.string().optional(),
  }).strict(),

  live_web_showcase: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'full_bleed', 'framed']).optional(),
    fullBleed: z.boolean().optional(),
    objectFit: z.enum(['cover', 'contain']).optional(),
    videoFile: z.string().optional(),
    placeholderLabel: z.string().optional(),
    footnote: z.string().optional(),
    callout: CalloutSchema.optional(),
  }).strict(),

  terminal_code_live: z.object({
    ...UniversalHeaderFields,
    windowTitle: z.string().optional(),
    badge: z.string().optional(),
    lines: z.array(
      z.object({
        text: z.string(),
        kind: z.enum(['cmd', 'out', 'comment', 'bullet', 'tree', 'input']).optional(),
        highlight: z.boolean().optional(),
        circleWord: z.string().optional(),
        stepClause: z.number().optional(),
      }).strict()
    ).optional(),
  }).strict(),

  ranked_bars: z.object({
    ...UniversalHeaderFields,
    heading: z.string().optional(),
    heroStat: z.union([z.string(), z.number()]).optional(),
    bars: z.array(
      z.object({
        label: z.string(),
        pct: z.number(),
        valueText: z.union([z.string(), z.number()]),
        tone: ToneSchema.optional(),
      }).strict()
    ).optional(),
  }).strict(),

  evidence_clip: z.object({
    ...UniversalHeaderFields,
    docType: z.string().optional(),
    docMeta: z.string().optional(),
    docTitle: z.string().optional(),
    excerpts: z.array(
      z.object({
        text: z.string(),
        highlight: z.boolean().optional(),
      }).strict()
    ).optional(),
  }).strict(),

  skill_editor_spotlight: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'lint_cleanup']).optional(),
    filePath: z.string().optional(),
    rightBadge: z.string().optional(),
    statusLeft: z.string().optional(),
    statusRight: z.string().optional(),
    items: z.array(
      z.object({
        code: z.string(),
        translation: z.string().optional(),
        badge: z.string().optional(),
        tone: ToneSchema.optional(),
        stepClause: z.number().optional(),
      }).strict()
    ).optional(),
    // lint_cleanup sub-mode fields
    cleanClause: z.number().optional(),
    stampClause: z.number().optional(),
    ruleFile: z.string().optional(),
    rules: z.array(z.string()).optional(),
    highlightLastRule: z.boolean().optional(),
    rejectStamp: z.string().optional(),
    sidePreview: z.object({
      title: z.string().optional(),
      caption: z.string().optional(),
    }).strict().optional(),
    codeLines: z.array(
      z.object({
        code: z.string(),
        flagLabel: z.string().optional(),
        flagTone: ToneSchema.optional(),
        flagIcon: z.string().optional(),
        removeOnClean: z.boolean().optional(),
        stepNumber: z.number().optional(),
        highlightClause: z.number().optional(),
      }).strict()
    ).optional(),
  }).strict(),

  stack_slice_builder: z.object({
    ...UniversalHeaderFields,
    columns: z.array(
      z.object({
        badge: z.string().optional(),
        title: z.string(),
        stepClause: z.number().optional(),
        footerBadge: z.string().optional(),
        footerClause: z.number().optional(),
        layers: z.array(
          z.object({
            label: z.string(),
            sub: z.string().optional(),
            color: z.enum(['blue', 'slate', 'purple', 'violet', 'amber', 'emerald', 'coral', 'neutral']).optional(),
            stepClause: z.number().optional(),
          }).strict()
        ).optional(),
      }).strict()
    ).optional(),
  }).strict(),

  traffic_gate_box: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'github_pr_checks', 'checks_gate', 'deep_module']).optional(),
    lockTitle: z.string().optional(),
    ruleLeft: z.string().optional(),
    ruleRight: z.string().optional(),
    lockNote: z.string().optional(),
    redTitle: z.string().optional(),
    redSub: z.string().optional(),
    greenTitle: z.string().optional(),
    greenSub: z.string().optional(),
    redClause: z.number().optional(),
    greenClause: z.number().optional(),
    ...PrChecksGateFields,
    ...DeepModuleFields,
  }).strict(),

  deep_module_box: z.object({
    ...UniversalHeaderFields,
    ...DeepModuleFields,
  }).strict(),

  split_tree_chat_dispatch: z.object({
    ...UniversalHeaderFields,
    rootLabel: z.string().optional(),
    workspaceName: z.string().optional(),
    folders: z.array(
      z.object({
        name: z.string(),
        files: z.string(),
        stepClause: z.number().optional(),
        highlight: z.boolean().optional(),
      }).strict()
    ).optional(),
    highlightFolderIndex: z.number().optional(),
    shiftClause: z.number().optional(),
    typeClause: z.number().optional(),
    sourceNode: z.string().optional(),
    fromBot: z.string().optional(),
    targetNode: z.string().optional(),
    toBot: z.string().optional(),
    sourceIcon: z.string().optional(),
    targetIcon: z.string().optional(),
    dispatchBadge: z.string().optional(),
    dispatchText: z.string().optional(),
    chatPrompt: z.string().optional(),
  }).strict(),

  annotated_ui_tour: z.object({
    ...UniversalHeaderFields,
    countdownSec: z.number().optional(),
    zones: z.array(
      z.object({
        badge: z.string().optional(),
        title: z.string(),
        subtitle: z.string().optional(),
        heroValue: z.union([z.string(), z.number()]).optional(),
        heroLabel: z.string().optional(),
        items: z.array(z.string()).optional(),
        stepClause: z.number().optional(),
      }).strict()
    ).optional(),
  }).strict(),

  org_tree_radiate: z.object({
    ...UniversalHeaderFields,
    centerTitle: z.string().optional(),
    tone: ToneSchema.optional(),
    spokes: z.array(z.string()).optional(),
    leafNodes: z.array(z.string()).optional(),
  }).strict(),

  pipeline_timeline_flow: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'dual_track_race']).optional(),
    steps: z.array(z.string()).optional(),
    failClause: z.number().optional(),
    failStartIndex: z.number().optional(),
    failBanner: z.string().optional(),
    ...DualTrackRaceFields,
  }).strict(),

  defense_boundary_flow: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['two_arches', 'trust_boundary']).optional(),
    leftZoneTitle: z.string().optional(),
    leftCardTitle: z.string().optional(),
    leftCardDetail: z.string().optional(),
    leftItems: z.array(
      z.union([z.string(), z.object({ title: z.string(), detail: z.string().optional() }).strict()])
    ).optional(),
    leftFooter: z.string().optional(),
    boundaryLabel: z.string().optional(),
    rightZoneTitle: z.string().optional(),
    rightItems: z.array(
      z.union([z.string(), z.object({ title: z.string(), detail: z.string().optional() }).strict()])
    ).optional(),
    rightFooter: z.string().optional(),
    rightClause: z.number().optional(),
    arch1Title: z.string().optional(),
    arch1En: z.string().optional(),
    arch1Desc: z.string().optional(),
    arch1Footer: z.string().optional(),
    arch2Title: z.string().optional(),
    arch2En: z.string().optional(),
    arch2Desc: z.string().optional(),
    arch2Footer: z.string().optional(),
  }).strict(),

  row_permission_table: z.object({
    ...UniversalHeaderFields,
    col1Header: z.string().optional(),
    col2Header: z.string().optional(),
    col3Header: z.string().optional(),
    rows: z.array(
      z.object({
        icon: z.string().optional(),
        role: z.string(),
        sub: z.string().optional(),
        allowed: z.array(z.string()).optional(),
        blocked: z.array(z.string()).optional(),
        stepClause: z.number().optional(),
      }).strict()
    ).optional(),
  }).strict(),

  acronym_token_slot: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['token_slot', 'acronym_cards']).optional(),
    paramTitle: z.string().optional(),
    tokens: z.array(z.string()).optional(),
    candidates: z.array(z.object({ word: z.string(), pct: z.number() }).strict()).optional(),
    letters: z.array(
      z.object({
        char: z.string(),
        full: z.string(),
        zh: z.string(),
        stepClause: z.number().optional(),
        highlight: z.boolean().optional(),
      }).strict()
    ).optional(),
  }).strict(),

  metaphor_canvas: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'regression_loop']).optional(),
    cols: z.number().optional(),
    rows: z.number().optional(),
    caption: z.string().optional(),
    ...RegressionLoopFields,
  }).strict(),

  before_after_transformer: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'regression_loop']).optional(),
    subjectBadge: z.string().optional(),
    beforeLabel: z.string().optional(),
    beforeText: z.string().optional(),
    afterLabel: z.string().optional(),
    afterText: z.string().optional(),
    outcomeTitle: z.string().optional(),
    beforeMetric: z.string().optional(),
    afterMetric: z.string().optional(),
    beforeItems: z.array(z.string()).optional(),
    afterItems: z.array(z.object({ text: z.string(), badge: z.string().optional() }).strict()).optional(),
    transformClause: z.number().optional(),
    compressClause: z.number().optional(),
    ...RegressionLoopFields,
  }).strict(),

  synergy_puzzle_pair: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'n_piece_mismatch', 'bundler_funnel']).optional(),
    leftTag: z.string().optional(),
    leftTitle: z.string().optional(),
    leftSub: z.string().optional(),
    leftPill: z.string().optional(),
    rightTag: z.string().optional(),
    rightTitle: z.string().optional(),
    rightSub: z.string().optional(),
    rightPill: z.string().optional(),
    snapClause: z.number().optional(),
    fragmentExts: z.array(z.string()).optional(),
    bundlerLabel: z.string().optional(),
    outputArtifacts: z.array(z.string()).optional(),
    finalPackageLabel: z.string().optional(),
    pieces: z.array(z.string()).optional(),
    mismatchJoints: z.array(z.number()).optional(),
  }).strict(),

  multi_perspective_ring: z.object({
    ...UniversalHeaderFields,
    nodes: z.array(
      z.object({
        label: z.string(),
        icon: z.string().optional(),
        color: z.string().optional(),
      }).strict()
    ).optional(),
    messages: z.array(
      z.object({
        speaker: z.string(),
        text: z.string(),
        stepClause: z.number().optional(),
      }).strict()
    ).optional(),
  }).strict(),

  convergent_hub_bus: z.object({
    ...UniversalHeaderFields,
    topNodes: z.array(
      z.object({
        title: z.string(),
        sub: z.string().optional(),
        color: z.string().optional(),
      }).strict()
    ).optional(),
    baseTitle: z.string().optional(),
    baseSub: z.string().optional(),
    syncPills: z.array(z.string()).optional(),
    convergeClause: z.number().optional(),
  }).strict(),

  arc_gauge_audit: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['dual_compare', 'speed_scan', 'threshold_tripwire']).optional(),
    leftTitle: z.string().optional(),
    leftTag: z.string().optional(),
    leftPct: z.number().optional(),
    leftIcon: z.string().optional(),
    leftValueText: z.string().optional(),
    rightTitle: z.string().optional(),
    rightTag: z.string().optional(),
    rightPct: z.number().optional(),
    rightIcon: z.string().optional(),
    rightValueText: z.string().optional(),
    // speed_scan fields
    gaugePct: z.number().optional(),
    gaugeValue: z.union([z.string(), z.number()]).optional(),
    gaugeIcon: z.string().optional(),
    gaugeLabel: z.string().optional(),
    scanTitle: z.string().optional(),
    scanItems: z.array(
      z.union([z.string(), z.object({ label: z.string(), meta: z.string().optional() }).strict()])
    ).optional(),
    // threshold_tripwire fields
    tripClause: z.number().optional(),
    initialPct: z.number().optional(),
    scorePct: z.number().optional(),
    finalPct: z.number().optional(),
    thresholdPct: z.number().optional(),
    thresholdLabel: z.string().optional(),
    criteria: z.array(z.string()).optional(),
    criteriaIcon: z.string().optional(),
    criteriaTitle: z.string().optional(),
    metricLabel: z.string().optional(),
    failBadge: z.string().optional(),
    passBadge: z.string().optional(),
  }).strict(),

  idle_waste_vs_event_wake: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'dual_track_race']).optional(),
    wasteTitle: z.string().optional(),
    wasteInterval: z.string().optional(),
    sleepLabel: z.string().optional(),
    triggerLabel: z.string().optional(),
    wakeLabel: z.string().optional(),
    wakeClause: z.number().optional(),
    ...DualTrackRaceFields,
  }).strict(),

  binary_decision_tree: z.object({
    ...UniversalHeaderFields,
    question: z.string().optional(),
    leftBranchLabel: z.string().optional(),
    leftTitle: z.string().optional(),
    leftDetail: z.string().optional(),
    rightBranchLabel: z.string().optional(),
    rightTitle: z.string().optional(),
    rightDetail: z.string().optional(),
    rightClause: z.number().optional(),
    footerWarning: z.string().optional(),
  }).strict(),

  spotlight_window_tour: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['default', 'full_bleed_evidence', 'dual_phone_compare', 'framed']).optional(),
    fullBleed: z.boolean().optional(),
    objectFit: z.enum(['cover', 'contain']).optional(),
    windowTitle: z.string().optional(),
    videoFile: z.string().optional(),
    imageFile: z.string().optional(),
    secondaryImageFile: z.string().optional(),
    leftLabel: z.string().optional(),
    rightLabel: z.string().optional(),
    leftTag: z.string().optional(),
    rightTag: z.string().optional(),
    leftTone: ToneSchema.optional(),
    rightTone: ToneSchema.optional(),
    vsLabel: z.string().optional(),
    heroText: z.string().optional(),
    subText: z.string().optional(),
    blurZones: z.array(BoxPctSchema).optional(),
    focusBox: BoxPctSchema.optional(),
    showFocusBox: z.boolean().optional(),
    focusTag: z.string().optional(),
    focusClause: z.number().optional(),
    focusSequence: z.array(FocusSeqItemSchema).optional(),
    treeItems: z.array(
      z.object({
        depth: z.number().optional(),
        name: z.string(),
        kind: z.enum(['folder', 'file']).optional(),
        focusStep: z.number().optional(),
        sideTag: z.string().optional(),
      }).strict()
    ).optional(),
    zoomScale: z.number().optional(),
    footnote: z.string().optional(),
    pills: z.array(z.string()).optional(),
    calloutClause: z.number().optional(),
    callout: CalloutSchema.optional(),
  }).strict(),

  vignette_metaphor_stage: z.object({
    ...UniversalHeaderFields,
    imageFile: z.string().optional(),
    leftCallout: z.string().optional(),
    leftLabel: z.string().optional(),
    leftSub: z.string().optional(),
    rightCallout: z.string().optional(),
    rightLabel: z.string().optional(),
    checklist: z.array(z.string()).optional(),
  }).strict(),

  surface_vs_background_iceberg: z.object({
    ...UniversalHeaderFields,
    surfaceHeading: z.string().optional(),
    surfaceSteps: z.array(
      z.object({
        title: z.string(),
        subtitle: z.string().optional(),
        icon: z.string().optional(),
      }).strict()
    ).optional(),
    backgroundLabel: z.string().optional(),
    systemBadge: z.string().optional(),
    hiddenChecklist: z.array(z.string()).optional(),
    leftCaption: z.string().optional(),
    hiddenRightFlow: z.array(
      z.object({
        label: z.string(),
        icon: z.string().optional(),
      }).strict()
    ).optional(),
    rightCaption: z.string().optional(),
    revealClause: z.number().optional(),
    groupClause: z.number().optional(),
  }).strict(),

  git_branch_merge_graph: z.object({
    ...UniversalHeaderFields,
    actorLabel: z.string().optional(),
    taskCardTitle: z.string().optional(),
    taskIcon: z.string().optional(),
    trunkLabel: z.string().optional(),
    showTrunkLock: z.boolean().optional(),
    branchLabel: z.string().optional(),
    prTitle: z.string().optional(),
    prNumber: z.string().optional(),
    openStatusLabel: z.string().optional(),
    mergedStatusLabel: z.string().optional(),
    gateLabel: z.string().optional(),
    gateChecks: z.array(z.string()).optional(),
    prClause: z.number().optional(),
    fenceClause: z.number().optional(),
    mergeClause: z.number().optional(),
  }).strict(),

  pr_checks_gate_card: z.object({
    ...UniversalHeaderFields,
    ...PrChecksGateFields,
  }).strict(),

  slot_validation_and_stopwatch: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['slot_check', 'formula_nan', 'static_stopwatch']).optional(),
    // slot_check
    slots: z.array(
      z.object({
        label: z.string(),
        typeHint: z.string(),
        placeholder: z.string().optional(),
        inputValue: z.string(),
        isValid: z.boolean(),
        errorTag: z.string().optional(),
        stepClause: z.number().optional(),
      }).strict()
    ).optional(),
    // formula_nan
    formulaTitle: z.string().optional(),
    typeBadge: z.string().optional(),
    operands: z.array(
      z.object({
        value: z.string(),
        invalid: z.boolean().optional(),
      }).strict()
    ).optional(),
    errorOutput: z.string().optional(),
    corruptedOutput: z.string().optional(),
    // static_stopwatch
    commandText: z.string().optional(),
    fileName: z.string().optional(),
    codeLines: z.array(
      z.object({
        text: z.string(),
        isError: z.boolean().optional(),
      }).strict()
    ).optional(),
    errorBadge: z.string().optional(),
    scanDurationSec: z.number().optional(),
    skipRuntimeLabel: z.string().optional(),
  }).strict(),

  autonomous_bot_ui_tester: z.object({
    ...UniversalHeaderFields,
    specTitle: z.string().optional(),
    specItems: z.array(z.string()).optional(),
    appTitle: z.string().optional(),
    showRecIndicator: z.boolean().optional(),
    appRows: z.array(
      z.object({
        label: z.string(),
        value: z.string(),
      }).strict()
    ).optional(),
    summaryRow: z.object({
      label: z.string(),
      value: z.string(),
    }).strict().optional(),
    primaryButtonLabel: z.string().optional(),
    cursorIcon: z.string().optional(),
    cursorLabel: z.string().optional(),
    verificationPills: z.array(
      z.object({
        tag: z.string().optional(),
        label: z.string(),
        status: z.enum(['pass', 'fail']).optional(),
      }).strict()
    ).optional(),
    approvalStamp: z.string().optional(),
  }).strict(),

  env_isolation_compare: z.object({
    ...UniversalHeaderFields,
    requirementLabel: z.string().optional(),
    missingItem: z.string().optional(),
    localHostLabel: z.string().optional(),
    localCacheHint: z.string().optional(),
    manifestTitle: z.string().optional(),
    listedItems: z.array(z.string()).optional(),
    missingManifestNote: z.string().optional(),
    prodTitle: z.string().optional(),
    prodCrashLabel: z.string().optional(),
    cleanVmTitle: z.string().optional(),
    cleanAccuracyBadge: z.string().optional(),
    crashClause: z.number().optional(),
    cleanClause: z.number().optional(),
  }).strict(),

  swiss_cheese_defense_layers: z.object({
    ...UniversalHeaderFields,
    mode: z.enum(['swiss_cheese', 'script_vs_chaos']).optional(),
    layers: z.array(
      z.object({
        label: z.string(),
        gapXPct: z.number().optional(),
      }).strict()
    ).optional(),
    blockedLabel: z.string().optional(),
    leakedLabel: z.string().optional(),
    imageFile: z.string().optional(),
    contextPill: z.string().optional(),
    scriptSteps: z.array(z.string()).optional(),
    scriptLabel: z.string().optional(),
  }).strict(),

  regression_loop_stage: z.object({
    ...UniversalHeaderFields,
    ...RegressionLoopFields,
  }).strict(),

  dual_track_pipeline_race: z.object({
    ...UniversalHeaderFields,
    ...DualTrackRaceFields,
  }).strict(),
};

export type PrimitiveDataMap = {
  [K in PrimitiveType]: z.infer<(typeof PRIMITIVE_DATA_SCHEMAS)[K]>;
};

export function validatePrimitiveSceneData(
  primitive: PrimitiveType,
  data: unknown
): { ok: boolean; issues: string[] } {
  const schema = PRIMITIVE_DATA_SCHEMAS[primitive];
  if (!schema) {
    return { ok: false, issues: [`Unknown primitive '${String(primitive)}'`] };
  }
  const parsed = schema.safeParse(data ?? {});
  if (parsed.success) {
    return { ok: true, issues: [] };
  }
  const issues = parsed.error.issues.map((iss) => {
    const p = iss.path.length > 0 ? `data.${iss.path.join('.')}` : 'data';
    return `${p}: ${iss.message}`;
  });
  return { ok: false, issues };
}

export function getAllowedTopLevelKeysByPrimitive(): Record<PrimitiveType, string[]> {
  const out = {} as Record<PrimitiveType, string[]>;
  for (const [prim, schema] of Object.entries(PRIMITIVE_DATA_SCHEMAS) as Array<[PrimitiveType, z.ZodObject<any>]>) {
    out[prim] = Object.keys(schema.shape).sort();
  }
  return out;
}
