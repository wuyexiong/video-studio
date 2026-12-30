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
_UNIVERSAL_FIELD_SPECS: dict[str, dict[str, Any]] = dict(_RAW_SPEC.get("universalFieldSpecs") or {})
PRIMITIVE_FIELD_SPECS: dict[str, dict[str, dict[str, Any]]] = {
    prim: {**_UNIVERSAL_FIELD_SPECS, **(meta.get("specificFieldSpecs") or {})}
    for prim, meta in (_RAW_SPEC.get("primitives") or {}).items()
}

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


def _is_int(val: Any) -> bool:
    return isinstance(val, int) and not isinstance(val, bool)


def _validate_value_spec(
    sc_id: str,
    prim: str,
    path_str: str,
    field_key: str,
    val: Any,
    spec: dict[str, Any],
    issues: list[str],
) -> bool:
    kind = spec.get("kind")
    if kind == "any":
        return True
    if kind == "null":
        if val is None:
            return True
        issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str} must be null, got {type(val).__name__}.")
        return False
    if kind == "literal":
        expected = spec.get("value")
        if val == expected and type(val) is type(expected):
            return True
        issues.append(f"[Schema Invalid Enum] Scene '{sc_id}' ({prim}) {path_str}={val!r} must equal {expected!r}.")
        return False
    if kind == "string":
        if isinstance(val, str):
            return True
        issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str} must be a string, got {type(val).__name__}.")
        return False
    if kind == "boolean":
        if isinstance(val, bool):
            return True
        issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str} must be a boolean, got {type(val).__name__}.")
        return False
    if kind == "number":
        if not _is_num(val):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str} must be a number, got {type(val).__name__}.")
            return False
        if spec.get("int") and not _is_int(val):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str}={val!r} must be an integer.")
            return False
        min_v = spec.get("min")
        if min_v is not None and (val <= min_v if spec.get("minExclusive") else val < min_v):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str}={val!r} must be >= {min_v}.")
            return False
        max_v = spec.get("max")
        if max_v is not None and (val >= max_v if spec.get("maxExclusive") else val > max_v):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str}={val!r} must be <= {max_v}.")
            return False
        return True
    if kind == "enum":
        values = list(spec.get("values") or ())
        if isinstance(val, str) and val in values:
            return True
        tag = "[Schema Invalid Mode]" if field_key == "mode" else "[Schema Invalid Enum]"
        issues.append(f"{tag} Scene '{sc_id}' ({prim}) {path_str}={val!r} must be one of {sorted(values)}.")
        return False
    if kind == "array":
        if not isinstance(val, list):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str} must be an array, got {type(val).__name__}.")
            return False
        item_spec = spec.get("items") or {"kind": "any"}
        before = len(issues)
        for idx, item in enumerate(val):
            sub_issues: list[str] = []
            if not _validate_value_spec(sc_id, prim, f"{path_str}[{idx}]", field_key, item, item_spec, sub_issues):
                issues.extend(sub_issues[:1])
                break
        return len(issues) == before
    if kind == "tuple":
        items_specs = list(spec.get("items") or ())
        if not isinstance(val, list) or len(val) != len(items_specs):
            issues.append(
                f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str} must be a {len(items_specs)}-element tuple array."
            )
            return False
        for idx, (sub_v, sub_spec) in enumerate(zip(val, items_specs)):
            if not _validate_value_spec(sc_id, prim, f"{path_str}[{idx}]", field_key, sub_v, sub_spec, issues):
                return False
        return True
    if kind == "union":
        opts = list(spec.get("options") or ())
        for opt_spec in opts:
            probe: list[str] = []
            if _validate_value_spec(sc_id, prim, path_str, field_key, val, opt_spec, probe):
                return True
        issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str} does not match any allowed schema variant.")
        return False
    if kind == "object":
        if not isinstance(val, dict):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str} must be a JSON object, got {type(val).__name__}.")
            return False
        props: dict[str, dict[str, Any]] = spec.get("properties") or {}
        req_keys = set(spec.get("required") or ())
        ok = True
        if spec.get("strict", True):
            allowed_sub = set(props.keys())
            for sub_k in val:
                if sub_k not in allowed_sub:
                    close = difflib.get_close_matches(str(sub_k), sorted(allowed_sub), n=1, cutoff=0.6)
                    sug = f"; did you mean '{close[0]}'?" if close else ""
                    issues.append(f"[Schema Unknown Key] Scene '{sc_id}' ({prim}) {path_str}.{sub_k} is not supported{sug}")
                    ok = False
        for rk in sorted(req_keys):
            if rk not in val or val[rk] is None:
                issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) {path_str}.{rk} is required.")
                ok = False
        for sub_k, sub_v in val.items():
            if sub_k in props and sub_v is not None:
                if not _validate_value_spec(sc_id, prim, f"{path_str}.{sub_k}", sub_k, sub_v, props[sub_k], issues):
                    ok = False
        return ok
    return True


def validate_scene_data_schema(sc_id: str, prim: str, sc_data: Any, strict: bool = False) -> list[str]:
    """Validate scene.data against the canonical 40-primitive contract, catching unknown keys and nested type mismatches."""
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

    field_specs = PRIMITIVE_FIELD_SPECS.get(prim) or {}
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

        if val is None:
            continue

        fspec = field_specs.get(k)
        if fspec:
            _validate_value_spec(sc_id, prim, f"data.{k}", k, val, fspec, issues)
        elif (k in _NUMERIC_KEYS or k.endswith("Clause")) and not _is_num(val):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) data.{k} must be a number, got {type(val).__name__}.")
        elif k in _LIST_KEYS and not isinstance(val, list):
            issues.append(f"[Schema Type Error] Scene '{sc_id}' ({prim}) data.{k} must be an array, got {type(val).__name__}.")

    if strict and issues:
        raise ValueError("\n".join(issues))
    return issues
