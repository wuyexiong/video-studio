#!/usr/bin/env python3
"""
AGY Global `video-studio` Master Production Engine — CLI Entrypoint & Public API Facade.

Implementation is modularized across `scripts/vstudio/` while re-exporting 100% of
public and internal symbols here for seamless CLI and unit-test compatibility.
"""

import json
import os
import sys
from pathlib import Path

_SCRIPTS_DIR = str(Path(__file__).resolve().parent)
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)

if __name__ == "__main__":
    try:
        import numpy  # noqa: F401
    except ModuleNotFoundError:
        _root = Path(__file__).resolve().parent.parent
        _cand_py = os.environ.get("VSTUDIO_PYTHON")
        if not _cand_py:
            _local_cfg_p = _root / ".vstudio.local.json"
            if _local_cfg_p.is_file():
                try:
                    _cand_py = json.loads(_local_cfg_p.read_text(encoding="utf-8")).get("python_bin")
                except Exception:
                    _cand_py = None
        if not _cand_py and (_root / ".venv" / "bin" / "python").is_file():
            _cand_py = str(_root / ".venv" / "bin" / "python")
        if _cand_py and Path(_cand_py).is_file() and Path(_cand_py).resolve() != Path(sys.executable).resolve():
            os.execv(_cand_py, [_cand_py, *sys.argv])

from vstudio.config import (
    SKILL_ROOT,
    RUNTIME_DIR,
    CAPTURE_SCRIPT,
    REMOTION_BIN,
    CHROME_PATH,
    FFMPEG,
    DEFAULT_VOICE_ID, DEFAULT_AVATAR_DIR, AVATAR_DEFAULTS, TTS_API_URL,
    VOICE_CLONE_ROOT,
    VOICE_REGISTRY_PATH,
    PROMPT_DIR,
    VOICE_PRESETS,
    VALID_PRIMITIVES,
    EMOJI_RE,
    NUMBER_CHARS,
    detect_binary,
    detect_chrome_executable,
    load_local_config,
    sha256_str,
    compute_runtime_source_hash,
)
from vstudio.avatar import (
    discover_avatar_sprites,
    extract_clause_avatar_mood,
    extract_scene_avatar_fields,
    is_chinese_video_project,
    resolve_avatar_config,
    resolve_default_show_subtitles,
    stage_avatar_pack,
)
from vstudio.voice_registry import (
    _ACTIVE_SERVER_WEIGHTS,
    resolve_voice_aux_refs,
    load_voice_registry,
    resolve_voice_entry,
    resolve_voice_preset,
    ensure_voice_weights_on_server,
    normalize_clause_rms,
    ensure_tts_server,
)
from vstudio.text_norm import (
    count_units,
    count_cjk,
    derive_display_text_from_tts,
    normalize_clause_entry,
    normalize_project_clauses,
    _LETTER_ACRONYMS,
    _HOT_WHOLE_WORDS,
    _PRESERVE_EXACT_CASE,
    _fmt_num_str,
    verbalize_zh_cardinal, verbalize_en_cardinal,
    normalize_tts_text,
)
from vstudio.linter import (
    describe_primitives, audit_scene_canvas_copy, audit_evidence_ratio, format_evidence_telemetry,
    OUTRO_SIGNOFF_ZH, OUTRO_SIGNOFF_EN, is_outro_signoff_clause, audit_outro_closure,
    _KNOWN_EN_VOCAB_CACHE, _WHISPER_EN_EQUIVALENTS, _get_known_english_vocab, _is_known_english_word,
    audit_bilingual_prosody, lint_project,
)
from vstudio.handoff import parse_script_review_timeline, generate_handoff_markdown, write_stage2_handoff
from vstudio.schema_validator import (
    PRIMITIVE_ALLOWED_KEYS,
    PRIMITIVE_ALLOWED_MODES,
    UNIVERSAL_HEADER_KEYS,
    validate_scene_data_schema,
)
from vstudio.audio_guards import (
    onset_safe_trim_48k,
    _has_punct_between_tokens,
    compact_intra_clause_silences,
    _max_silent_mid_gap,
    _verify_english_tokens_in_asr,
    _num_str_to_zh_approx,
    _count_asr_spoken_units,
    is_healthy_clause_audio,
)
from vstudio.tts_synth import (
    PODCAST_MASTER_AF,
    KINETIC_SFX_PRIMITIVES,
    compute_semantic_pause_ms,
    _bilingual_preset_guard,
    _join_group_clauses,
    _clause_has_bilingual_en,
    _plan_scene_clause_groups,
    synth_and_align_clause,
    synth_and_align_group,
    make_warm_sfx,
    _LazyTTSRuntime,
)
from vstudio.chapter_builders import (
    build_chapters_clone_mode,
    _ffmpeg_concat_escape,
    _partition_aligned_segments,
    build_chapters_passthrough_mode,
    export_review_srt,
    export_srt,
    build_qa_sheet_ffmpeg_cmd,
    generate_qa_contact_sheet,
    compute_voice_waveform_frames,
    compute_synthetic_waveform_frames,
    build_chapters_dry_preview_mode,
)
from vstudio.studio_daemon import (
    PREVIEW_BASE_PORT,
    PREVIEW_MAX_SCAN,
    PREVIEW_LOCK_PATH,
    PREVIEW_REGISTRY_PATH,
    _REMOTION_INPUT_PROPS_RE,
    _NO_PROXY_OPENER,
    is_port_listening,
    atomic_write_json,
    parse_remotion_studio_html,
    inspect_studio_port,
    _port_matches_project,
    resolve_preview_key,
    _load_preview_registry,
    _save_preview_registry,
    choose_studio_port_from_states,
    list_active_studios,
    print_chapter_timeline_summary,
    resolve_project_public_root,
    stage_preview_bundle,
    _kill_port_listeners,
    stop_project_studio,
    launch_or_refresh_studio,
)
from vstudio.exporter import (
    build_chapter_render_cache_key,
    build_remotion_render_cmd,
    main,
    quantize_chapter_flex_weights,
    stage_scene_media_files,
)
from vstudio.preview_review import (
    build_storyboard_still_cmd,
    compute_and_apply_preview_diff,
    compute_scene_content_hash,
    has_distinct_phonetic_tts,
    render_storyboard_sheet_jpg,
    write_script_review_sheet,
)

__all__ = [
    "SKILL_ROOT",
    "RUNTIME_DIR",
    "CAPTURE_SCRIPT",
    "REMOTION_BIN",
    "CHROME_PATH",
    "FFMPEG",
    "DEFAULT_VOICE_ID", "DEFAULT_AVATAR_DIR", "AVATAR_DEFAULTS", "TTS_API_URL",
    "discover_avatar_sprites", "extract_clause_avatar_mood", "extract_scene_avatar_fields", "is_chinese_video_project", "resolve_avatar_config", "resolve_default_show_subtitles", "stage_avatar_pack",
    "detect_binary",
    "detect_chrome_executable",
    "load_local_config",
    "VOICE_CLONE_ROOT",
    "VOICE_REGISTRY_PATH",
    "PROMPT_DIR",
    "VOICE_PRESETS",
    "_ACTIVE_SERVER_WEIGHTS",
    "resolve_voice_aux_refs",
    "load_voice_registry",
    "resolve_voice_entry",
    "resolve_voice_preset",
    "ensure_voice_weights_on_server",
    "normalize_clause_rms",
    "VALID_PRIMITIVES",
    "EMOJI_RE",
    "count_units",
    "count_cjk",
    "derive_display_text_from_tts",
    "normalize_clause_entry",
    "normalize_project_clauses",
    "describe_primitives",
    "_LETTER_ACRONYMS",
    "_HOT_WHOLE_WORDS",
    "_PRESERVE_EXACT_CASE",
    "_fmt_num_str",
    "verbalize_zh_cardinal", "verbalize_en_cardinal",
    "normalize_tts_text",
    "audit_scene_canvas_copy", "audit_evidence_ratio", "format_evidence_telemetry",
    "OUTRO_SIGNOFF_ZH", "OUTRO_SIGNOFF_EN", "is_outro_signoff_clause", "audit_outro_closure",
    "parse_script_review_timeline", "generate_handoff_markdown", "write_stage2_handoff",
    "sha256_str",
    "compute_runtime_source_hash",
    "NUMBER_CHARS",
    "_KNOWN_EN_VOCAB_CACHE",
    "_WHISPER_EN_EQUIVALENTS",
    "_get_known_english_vocab",
    "_is_known_english_word",
    "audit_bilingual_prosody",
    "lint_project",
    "PRIMITIVE_ALLOWED_KEYS",
    "PRIMITIVE_ALLOWED_MODES",
    "UNIVERSAL_HEADER_KEYS",
    "validate_scene_data_schema",
    "ensure_tts_server",
    "onset_safe_trim_48k",
    "_has_punct_between_tokens",
    "compact_intra_clause_silences",
    "_max_silent_mid_gap",
    "_verify_english_tokens_in_asr",
    "_num_str_to_zh_approx",
    "_count_asr_spoken_units",
    "is_healthy_clause_audio",
    "PODCAST_MASTER_AF",
    "KINETIC_SFX_PRIMITIVES",
    "compute_semantic_pause_ms",
    "_bilingual_preset_guard",
    "_join_group_clauses",
    "_clause_has_bilingual_en",
    "_plan_scene_clause_groups",
    "synth_and_align_clause",
    "synth_and_align_group",
    "make_warm_sfx",
    "_LazyTTSRuntime",
    "build_chapters_clone_mode",
    "_ffmpeg_concat_escape",
    "_partition_aligned_segments",
    "build_chapters_passthrough_mode",
    "export_review_srt",
    "export_srt",
    "build_qa_sheet_ffmpeg_cmd",
    "generate_qa_contact_sheet",
    "compute_voice_waveform_frames",
    "compute_synthetic_waveform_frames",
    "build_chapters_dry_preview_mode",
    "PREVIEW_BASE_PORT",
    "PREVIEW_MAX_SCAN",
    "PREVIEW_LOCK_PATH",
    "PREVIEW_REGISTRY_PATH",
    "_REMOTION_INPUT_PROPS_RE",
    "_NO_PROXY_OPENER",
    "is_port_listening",
    "atomic_write_json",
    "parse_remotion_studio_html",
    "inspect_studio_port",
    "_port_matches_project",
    "resolve_preview_key",
    "_load_preview_registry",
    "_save_preview_registry",
    "choose_studio_port_from_states",
    "list_active_studios",
    "print_chapter_timeline_summary",
    "resolve_project_public_root",
    "stage_preview_bundle",
    "_kill_port_listeners",
    "stop_project_studio",
    "launch_or_refresh_studio",
    "quantize_chapter_flex_weights",
    "build_chapter_render_cache_key",
    "stage_scene_media_files",
    "build_remotion_render_cmd",
    "has_distinct_phonetic_tts",
    "compute_scene_content_hash",
    "compute_and_apply_preview_diff",
    "write_script_review_sheet",
    "build_storyboard_still_cmd",
    "render_storyboard_sheet_jpg",
    "main",
]


if __name__ == "__main__":
    main()
