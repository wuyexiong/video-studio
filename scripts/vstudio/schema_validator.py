"""Strict 40-primitive scene.data schema validator (Single Source of Truth: `resources/primitives_schema.json`,
auto-exported from `runtime/src/core/schemas.ts` via `node runtime/scripts/export-primitives-schema.mjs`).
"""

from __future__ import annotations

import difflib
import json
from pathlib import Path
from typing import Any

_SCHEMA_JSON_PATH = Path(__file__).resolve().parents[2] / "resources" / "primitives_schema.json"
_RAW_SPEC: dict[str, Any] = json.loads(_SCHEMA_JSON_PATH.read_text(encoding="utf-8"))

VALID_TONES: set[str] = set(_RAW_SPEC["validTones"])
UNIVERSAL_HEADER_KEYS: set[str] = set(_RAW_SPEC["universalHeaderKeys"])

PRIMITIVE_SPECIFIC_KEYS: dict[str, set[str]] = {
    prim: set(meta.get("specificKeys") or ())
    for prim, meta in (_RAW_SPEC.get("primitives") or {}).items()
}

PRIMITIVE_ALLOWED_KEYS: dict[str, set[str]] = {
    prim: (UNIVERSAL_HEADER_KEYS | spec_keys)
    for prim, spec_keys in PRIMITIVE_SPECIFIC_KEYS.items()
}

PRIMITIVE_ALLOWED_MODES: dict[str, set[str]] = {
    prim: set(meta["modes"])
    for prim, meta in (_RAW_SPEC.get("primitives") or {}).items()
    if meta.get("modes")
}

_NUMERIC_KEYS: set[str] = set(_RAW_SPEC["numericKeys"])
_LIST_KEYS: set[str] = set(_RAW_SPEC["listKeys"])

_COMMON_TYPO_HINTS: dict[str, str] = {
    "statValue": "metricValue",
    "statLabel": "metricLabel",
    "value": "metricValue",
    "label": "metricLabel",
    "subtitle": "subheadline",
    "title": "headline",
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
