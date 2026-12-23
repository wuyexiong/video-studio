"""Strict 40-primitive scene.data schema validator (1:1 synchronized with runtime/src/core/schemas.ts)."""

import difflib
from typing import Any


VALID_TONES = {"neutral", "amber", "emerald", "coral"}

UNIVERSAL_HEADER_KEYS = {
    "topPill",
    "topPillTag",
    "topTitle",
    "topAccentWord",
    "topAccentTone",
    "stepper",
    "stepperStyle",
    "stepperBracket",
    "stepperBrackets",
    "activeStepIndex",
    "subStepper",
    "activeSubStepIndex",
    "clauseFocus",
}

_REGRESSION_LOOP_KEYS = {"positiveLabel", "negativeLabel"}
_DUAL_TRACK_RACE_KEYS = {"topTrack", "bottomTrack", "autoClause"}
_PR_CHECKS_GATE_KEYS = {
    "cardTitle",
    "cardIdTag",
    "statusBadge",
    "routeLabel",
    "pendingHeading",
    "passedHeading",
    "failedHeading",
    "checks",
    "actionButtonLabel",
    "clickedButtonLabel",
    "passClause",
    "clickClause",
}
_DEEP_MODULE_KEYS = {
    "callerLabel",
    "doorFunction",
    "rooms",
    "bottomCaption",
    "gateClause",
    "innerClause",
}

PRIMITIVE_SPECIFIC_KEYS: dict[str, set[str]] = {
    "chapter_card": {"mode", "eyebrow", "headline", "subheadline", "tone", "pills", "heroUnderlineMode", "underlineWidthPct"},
    "persona_quote": {"name", "avatarMonogram", "avatarFile", "role", "badges", "quote", "source"},
    "dot_matrix_stat": {
        "gridCaption",
        "totalDots",
        "cols",
        "rows",
        "highlightDots",
        "tone",
        "metricValue",
        "metricLabel",
        "badges",
    },
    "flow_3node": {"nodes"},
    "matrix_compare": {"itemFocus", "columns"},
    "focus_hud_demo": {
        "mode",
        "backdropCards",
        "hudEyebrow",
        "hudTitle",
        "hudBadge",
        "metaPills",
        "promptText",
        "monoPrompt",
        "hudSubtext",
        "primaryAction",
        "clickedLabel",
        "secondaryAction",
        "handoffClause",
        "replyClause",
        "rawTitle",
        "rawLines",
        "skipBadgeLabel",
        "connectorLabel",
        "agentWindowTitle",
        "agentPrompt",
        "agentReply",
        "agentSubTree",
    },
    "live_web_showcase": {"mode", "fullBleed", "objectFit", "videoFile", "placeholderLabel", "footnote", "callout"},
    "terminal_code_live": {"windowTitle", "badge", "lines"},
    "ranked_bars": {"heading", "heroStat", "bars"},
    "evidence_clip": {"docType", "docMeta", "docTitle", "excerpts"},
    "skill_editor_spotlight": {
        "mode",
        "filePath",
        "rightBadge",
        "statusLeft",
        "statusRight",
        "items",
        "cleanClause",
        "stampClause",
        "ruleFile",
        "rules",
        "highlightLastRule",
        "rejectStamp",
        "sidePreview",
        "codeLines",
    },
    "stack_slice_builder": {"columns"},
    "traffic_gate_box": {
        "mode",
        "lockTitle",
        "ruleLeft",
        "ruleRight",
        "lockNote",
        "redTitle",
        "redSub",
        "greenTitle",
        "greenSub",
        "bottomCaption",
        "redClause",
        "greenClause",
        *_PR_CHECKS_GATE_KEYS,
        *_DEEP_MODULE_KEYS,
    },
    "deep_module_box": set(_DEEP_MODULE_KEYS),
    "split_tree_chat_dispatch": {
        "rootLabel",
        "workspaceName",
        "folders",
        "highlightFolderIndex",
        "shiftClause",
        "typeClause",
        "sourceNode",
        "fromBot",
        "targetNode",
        "toBot",
        "sourceIcon",
        "targetIcon",
        "dispatchBadge",
        "dispatchText",
        "chatPrompt",
    },
    "annotated_ui_tour": {"countdownSec", "zones"},
    "org_tree_radiate": {"centerTitle", "tone", "spokes", "leafNodes"},
    "pipeline_timeline_flow": {"mode", "steps", "failClause", "failStartIndex", "failBanner", *_DUAL_TRACK_RACE_KEYS},
    "defense_boundary_flow": {
        "mode",
        "leftZoneTitle",
        "leftCardTitle",
        "leftCardDetail",
        "leftItems",
        "leftFooter",
        "boundaryLabel",
        "rightZoneTitle",
        "rightItems",
        "rightFooter",
        "rightClause",
        "arch1Title",
        "arch1En",
        "arch1Desc",
        "arch1Footer",
        "arch2Title",
        "arch2En",
        "arch2Desc",
        "arch2Footer",
    },
    "row_permission_table": {"col1Header", "col2Header", "col3Header", "rows"},
    "acronym_token_slot": {"mode", "paramTitle", "tokens", "candidates", "letters"},
    "metaphor_canvas": {"mode", "cols", "rows", "caption", *_REGRESSION_LOOP_KEYS},
    "before_after_transformer": {
        "mode",
        "subjectBadge",
        "beforeLabel",
        "beforeText",
        "afterLabel",
        "afterText",
        "outcomeTitle",
        "beforeMetric",
        "afterMetric",
        "beforeItems",
        "afterItems",
        "transformClause",
        "compressClause",
        *_REGRESSION_LOOP_KEYS,
    },
    "synergy_puzzle_pair": {
        "mode",
        "leftTag",
        "leftTitle",
        "leftSub",
        "leftPill",
        "rightTag",
        "rightTitle",
        "rightSub",
        "rightPill",
        "snapClause",
        "fragmentExts",
        "bundlerLabel",
        "outputArtifacts",
        "finalPackageLabel",
        "pieces",
        "mismatchJoints",
    },
    "multi_perspective_ring": {"nodes", "messages"},
    "convergent_hub_bus": {"topNodes", "baseTitle", "baseSub", "syncPills", "convergeClause"},
    "arc_gauge_audit": {
        "mode",
        "leftTitle",
        "leftTag",
        "leftPct",
        "leftIcon",
        "leftValueText",
        "rightTitle",
        "rightTag",
        "rightPct",
        "rightIcon",
        "rightValueText",
        "gaugePct",
        "gaugeValue",
        "gaugeIcon",
        "gaugeLabel",
        "scanTitle",
        "scanItems",
        "tripClause",
        "initialPct",
        "scorePct",
        "finalPct",
        "thresholdPct",
        "thresholdLabel",
        "criteria",
        "criteriaIcon",
        "criteriaTitle",
        "metricLabel",
        "failBadge",
        "passBadge",
    },
    "idle_waste_vs_event_wake": {
        "mode",
        "wasteTitle",
        "wasteInterval",
        "sleepLabel",
        "triggerLabel",
        "wakeLabel",
        "wakeClause",
        *_DUAL_TRACK_RACE_KEYS,
    },
    "binary_decision_tree": {
        "question",
        "leftBranchLabel",
        "leftTitle",
        "leftDetail",
        "rightBranchLabel",
        "rightTitle",
        "rightDetail",
        "rightClause",
        "footerWarning",
    },
    "spotlight_window_tour": {
        "mode",
        "fullBleed",
        "objectFit",
        "windowTitle",
        "videoFile",
        "imageFile",
        "secondaryImageFile",
        "leftLabel",
        "rightLabel",
        "leftTag",
        "rightTag",
        "leftTone",
        "rightTone",
        "vsLabel",
        "heroText",
        "subText",
        "blurZones",
        "focusBox",
        "showFocusBox",
        "focusTag",
        "focusClause",
        "focusSequence",
        "treeItems",
        "zoomScale",
        "footnote",
        "pills",
        "calloutClause",
        "callout",
    },
    "vignette_metaphor_stage": {
        "imageFile",
        "leftCallout",
        "leftLabel",
        "leftSub",
        "rightCallout",
        "rightLabel",
        "checklist",
    },
    "surface_vs_background_iceberg": {
        "surfaceHeading",
        "surfaceSteps",
        "backgroundLabel",
        "systemBadge",
        "hiddenChecklist",
        "leftCaption",
        "hiddenRightFlow",
        "rightCaption",
        "revealClause",
        "groupClause",
    },
    "git_branch_merge_graph": {
        "actorLabel",
        "taskCardTitle",
        "taskIcon",
        "trunkLabel",
        "showTrunkLock",
        "branchLabel",
        "prTitle",
        "prNumber",
        "openStatusLabel",
        "mergedStatusLabel",
        "gateLabel",
        "gateChecks",
        "prClause",
        "fenceClause",
        "mergeClause",
    },
    "pr_checks_gate_card": set(_PR_CHECKS_GATE_KEYS),
    "slot_validation_and_stopwatch": {
        "mode",
        "slots",
        "formulaTitle",
        "typeBadge",
        "operands",
        "errorOutput",
        "corruptedOutput",
        "commandText",
        "fileName",
        "codeLines",
        "errorBadge",
        "scanDurationSec",
        "skipRuntimeLabel",
    },
    "autonomous_bot_ui_tester": {
        "specTitle",
        "specItems",
        "appTitle",
        "showRecIndicator",
        "appRows",
        "summaryRow",
        "primaryButtonLabel",
        "cursorIcon",
        "cursorLabel",
        "verificationPills",
        "approvalStamp",
    },
    "env_isolation_compare": {
        "requirementLabel",
        "missingItem",
        "localHostLabel",
        "localCacheHint",
        "manifestTitle",
        "listedItems",
        "missingManifestNote",
        "prodTitle",
        "prodCrashLabel",
        "cleanVmTitle",
        "cleanAccuracyBadge",
        "crashClause",
        "cleanClause",
    },
    "swiss_cheese_defense_layers": {
        "mode",
        "layers",
        "blockedLabel",
        "leakedLabel",
        "imageFile",
        "contextPill",
        "scriptSteps",
        "scriptLabel",
    },
    "regression_loop_stage": set(_REGRESSION_LOOP_KEYS),
    "dual_track_pipeline_race": set(_DUAL_TRACK_RACE_KEYS),
}

PRIMITIVE_ALLOWED_KEYS: dict[str, set[str]] = {
    prim: (UNIVERSAL_HEADER_KEYS | spec_keys) for prim, spec_keys in PRIMITIVE_SPECIFIC_KEYS.items()
}

PRIMITIVE_ALLOWED_MODES: dict[str, set[str]] = {
    "chapter_card": {"default", "flash_stamp"},
    "focus_hud_demo": {"default", "blur_handoff", "blur_strikethrough"},
    "live_web_showcase": {"default", "full_bleed", "framed"},
    "spotlight_window_tour": {"default", "full_bleed_evidence", "dual_phone_compare", "framed"},
    "skill_editor_spotlight": {"default", "lint_cleanup"},
    "traffic_gate_box": {"default", "github_pr_checks", "checks_gate", "deep_module"},
    "pipeline_timeline_flow": {"default", "dual_track_race"},
    "defense_boundary_flow": {"two_arches", "trust_boundary"},
    "acronym_token_slot": {"token_slot", "acronym_cards"},
    "metaphor_canvas": {"default", "regression_loop"},
    "before_after_transformer": {"default", "regression_loop"},
    "synergy_puzzle_pair": {"default", "n_piece_mismatch", "bundler_funnel"},
    "arc_gauge_audit": {"dual_compare", "speed_scan", "threshold_tripwire"},
    "idle_waste_vs_event_wake": {"default", "dual_track_race"},
    "slot_validation_and_stopwatch": {"slot_check", "formula_nan", "static_stopwatch"},
    "swiss_cheese_defense_layers": {"swiss_cheese", "script_vs_chaos"},
}

_COMMON_TYPO_HINTS: dict[str, str] = {
    "statValue": "metricValue",
    "statLabel": "metricLabel",
    "value": "metricValue",
    "label": "metricLabel",
    "subtitle": "subheadline",
    "title": "headline",
}

_NUMERIC_KEYS = {
    "totalDots",
    "cols",
    "highlightDots",
    "underlineWidthPct",
    "countdownSec",
    "zoomScale",
    "scanDurationSec",
    "leftPct",
    "rightPct",
    "gaugePct",
    "initialPct",
    "scorePct",
    "finalPct",
    "thresholdPct",
    "activeStepIndex",
    "activeSubStepIndex",
    "failStartIndex",
    "highlightFolderIndex",
}

_LIST_KEYS = {
    "pills",
    "badges",
    "nodes",
    "columns",
    "backdropCards",
    "metaPills",
    "rawLines",
    "lines",
    "bars",
    "excerpts",
    "items",
    "rules",
    "codeLines",
    "rooms",
    "folders",
    "zones",
    "spokes",
    "leafNodes",
    "steps",
    "leftItems",
    "rightItems",
    "tokens",
    "candidates",
    "letters",
    "beforeItems",
    "afterItems",
    "fragmentExts",
    "outputArtifacts",
    "pieces",
    "mismatchJoints",
    "messages",
    "topNodes",
    "syncPills",
    "scanItems",
    "criteria",
    "blurZones",
    "focusSequence",
    "treeItems",
    "checklist",
    "surfaceSteps",
    "hiddenChecklist",
    "hiddenRightFlow",
    "gateChecks",
    "checks",
    "slots",
    "operands",
    "specItems",
    "appRows",
    "verificationPills",
    "listedItems",
    "layers",
    "scriptSteps",
    "stepper",
    "subStepper",
    "stepperBrackets",
}


def _is_num(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool)


def validate_scene_data_schema(sc_id: str, prim: str, sc_data: Any, strict: bool = False) -> list[str]:
    """Validate scene.data against the canonical 40-primitive contract, catching unknown keys and wrong types."""
    if sc_data is None:
        return []
    if not isinstance(sc_data, dict):
        msg = f"[Schema Type Error] Scene '{sc_id}' ({prim}) scene.data must be a JSON object, got {type(sc_data).__name__}."
        if strict:
            raise ValueError(msg)
        return [msg]

    allowed = PRIMITIVE_ALLOWED_KEYS.get(prim)
    if not allowed:
        return []

    issues: list[str] = []
    for k, val in sc_data.items():
        if k not in allowed:
            hint_target = _COMMON_TYPO_HINTS.get(k)
            if hint_target and hint_target in allowed:
                suggestion = f"; did you mean '{hint_target}'?"
            else:
                close = difflib.get_close_matches(k, sorted(allowed), n=1, cutoff=0.6)
                suggestion = f"; did you mean '{close[0]}'?" if close else ""
            issues.append(f"[Schema Unknown Key] Scene '{sc_id}' ({prim}) data.{k} is not supported{suggestion}")
            continue

        if k in {"tone", "topAccentTone"} and val is not None and val not in VALID_TONES:
            issues.append(f"[Schema Invalid Enum] Scene '{sc_id}' ({prim}) data.{k}={val!r} must be one of {sorted(VALID_TONES)}.")
        elif k == "mode" and val is not None:
            valid_modes = PRIMITIVE_ALLOWED_MODES.get(prim)
            if valid_modes and val not in valid_modes:
                issues.append(f"[Schema Invalid Mode] Scene '{sc_id}' ({prim}) data.mode={val!r} must be one of {sorted(valid_modes)}.")
        elif k == "objectFit" and val is not None and val not in {"cover", "contain"}:
            issues.append(f"[Schema Invalid Enum] Scene '{sc_id}' ({prim}) data.objectFit={val!r} must be one of ['contain', 'cover'].")
        elif k == "fullBleed" and val is not None and not isinstance(val, bool):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) data.fullBleed must be a boolean, got {type(val).__name__}.")
        elif k == "rows" and val is not None:
            if prim == "row_permission_table":
                if not isinstance(val, list):
                    issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) data.rows must be an array, got {type(val).__name__}.")
            elif not _is_num(val):
                issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) data.rows must be a number, got {type(val).__name__}.")
        elif (k in _NUMERIC_KEYS or k.endswith("Clause")) and val is not None and not _is_num(val):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) data.{k} must be a number, got {type(val).__name__}.")
        elif k in _LIST_KEYS and val is not None and not isinstance(val, list):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) data.{k} must be an array, got {type(val).__name__}.")
        elif k == "clauseFocus" and val is not None:
            if not isinstance(val, list) or not all((isinstance(x, int) and not isinstance(x, bool)) or x in {"all", "overview"} for x in val):
                issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) data.clauseFocus must be an array of integers or 'all'/'overview'.")
        elif k == "itemFocus" and val is not None:
            if not isinstance(val, list) or not all(
                x is None
                or (isinstance(x, int) and not isinstance(x, bool))
                or (isinstance(x, list) and len(x) == 2 and all(isinstance(n, int) and not isinstance(n, bool) for n in x))
                for x in val
            ):
                issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) data.itemFocus must be an array of row ints, [col, row] pairs, or null.")

    if strict and issues:
        raise ValueError("\n".join(issues))
    return issues
