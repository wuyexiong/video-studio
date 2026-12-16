"""Modular `video-studio` Python engine package with PEP 562 lazy submodule exports."""

from __future__ import annotations

import importlib
from typing import Any

_SUBMODULES = {
    "audio_fx",
    "audio_guards",
    "avatar",
    "bgm_library",
    "capture_runner",
    "chapter_builders",
    "config",
    "en_num_norm",
    "exporter",
    "linter",
    "mlx_audio_daemon",
    "preview_review",
    "project_discovery",
    "project_editor",
    "render_planner",
    "review_server",
    "schema_validator",
    "studio_daemon",
    "text_norm",
    "tts_synth",
    "voice_registry",
    "workspace_jobs",
    "workspace_server",
}

_LAZY_GROUPS: dict[str, tuple[str, ...]] = {
    "config": (
        "SKILL_ROOT",
        "RUNTIME_DIR",
        "CAPTURE_SCRIPT",
        "REMOTION_BIN",
        "CHROME_PATH",
        "FFMPEG",
        "DEFAULT_VOICE_ID",
        "TTS_API_URL",
        "VOICE_CLONE_ROOT",
        "VOICE_REGISTRY_PATH",
        "PROMPT_DIR",
        "VOICE_PRESETS",
        "VALID_PRIMITIVES",
        "EMOJI_RE",
        "NUMBER_CHARS",
        "detect_binary",
        "detect_chrome_executable",
        "detect_remotion_headless_shell",
        "detect_system_chrome_executable",
        "is_macos_stable_chrome_path",
        "resolve_render_browser_config",
        "load_local_config",
        "sha256_str",
        "compute_runtime_source_hash",
    ),
    "avatar": (
        "discover_avatar_sprites",
        "extract_clause_avatar_mood",
        "extract_scene_avatar_fields",
        "is_chinese_video_project",
        "resolve_avatar_config",
        "stage_avatar_pack",
    ),
    "voice_registry": (
        "_ACTIVE_SERVER_WEIGHTS",
        "resolve_voice_aux_refs",
        "load_voice_registry",
        "resolve_voice_entry",
        "resolve_voice_preset",
        "ensure_voice_weights_on_server",
        "normalize_clause_rms",
        "ensure_tts_server",
    ),
    "text_norm": (
        "count_units",
        "count_cjk",
        "derive_display_text_from_tts",
        "normalize_clause_entry",
        "normalize_project_clauses",
        "_LETTER_ACRONYMS",
        "_HOT_WHOLE_WORDS",
        "_PRESERVE_EXACT_CASE",
        "_fmt_num_str",
        "verbalize_zh_cardinal",
        "verbalize_en_cardinal",
        "normalize_tts_text",
    ),
    "linter": (
        "describe_primitives",
        "audit_scene_canvas_copy",
        "_KNOWN_EN_VOCAB_CACHE",
        "_WHISPER_EN_EQUIVALENTS",
        "_get_known_english_vocab",
        "_is_known_english_word",
        "audit_bilingual_prosody",
        "lint_project",
    ),
    "schema_validator": (
        "PRIMITIVE_ALLOWED_KEYS",
        "PRIMITIVE_ALLOWED_MODES",
        "UNIVERSAL_HEADER_KEYS",
        "validate_scene_data_schema",
    ),
    "audio_guards": (
        "onset_safe_trim_48k",
        "resample_mono_audio",
        "_has_punct_between_tokens",
        "compact_intra_clause_silences",
        "_max_silent_mid_gap",
        "_verify_english_tokens_in_asr",
        "_num_str_to_zh_approx",
        "_count_asr_spoken_units",
        "is_healthy_clause_audio",
        "verify_group_audio_asr",
    ),
    "tts_synth": (
        "PODCAST_MASTER_AF",
        "KINETIC_SFX_PRIMITIVES",
        "decode_and_resample_tts_wav",
        "compute_semantic_pause_ms",
        "_bilingual_preset_guard",
        "_join_group_clauses",
        "_clause_has_bilingual_en",
        "_plan_scene_clause_groups",
        "synth_and_align_clause",
        "synth_and_align_group",
        "make_warm_sfx",
        "_LazyTTSRuntime",
    ),
    "chapter_builders": (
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
    ),
    "studio_daemon": (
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
    ),
    "preview_review": (
        "has_distinct_phonetic_tts",
        "compute_scene_content_hash",
        "compute_and_apply_preview_diff",
        "write_script_review_sheet",
        "build_storyboard_still_cmd",
        "render_storyboard_sheet_jpg",
    ),
    "capture_runner": (
        "CaptureScheduler",
        "resolve_capture_spec",
        "run_capture_if_needed",
    ),
    "mlx_audio_daemon": (
        "DEFAULT_ALIGNER_MODEL",
        "DEFAULT_ASR_MODEL",
        "MLXAudioModelPool",
        "RemoteSTTEngineClient",
        "RemoteSTTResult",
        "create_local_stt_engine",
        "create_mlx_http_server",
        "ensure_mlx_audio_daemon",
        "get_mlx_audio_daemon_status",
        "is_mlx_daemon_enabled",
        "stop_mlx_audio_daemon",
        "unload_mlx_audio_daemon_models",
    ),
    "render_planner": (
        "compute_chapter_frame_count",
        "split_frame_range",
        "plan_render_tasks",
        "concat_video_chunks_lossless",
    ),
    "exporter": (
        "DEFAULT_X264_PRESET",
        "VALID_X264_PRESETS",
        "assemble_job_bundle_dir",
        "build_chapter_render_cache_key",
        "build_remotion_render_cmd",
        "ensure_cached_remotion_bundle",
        "ensure_remotion_headless_shell",
        "main",
        "quantize_chapter_flex_weights",
        "resolve_chapter_render_plan",
        "resolve_default_render_concurrency",
        "stage_scene_media_files",
    ),
}

_LAZY_EXPORTS: dict[str, str] = {
    sym: mod for mod, syms in _LAZY_GROUPS.items() for sym in syms
}

__all__ = list(_LAZY_EXPORTS.keys())


def __getattr__(name: str) -> Any:
    if name in _LAZY_EXPORTS:
        mod = importlib.import_module(f".{_LAZY_EXPORTS[name]}", __name__)
        val = getattr(mod, name)
        globals()[name] = val
        return val
    if name in _SUBMODULES:
        mod = importlib.import_module(f".{name}", __name__)
        globals()[name] = mod
        return mod
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


def __dir__() -> list[str]:
    return sorted(set(globals()) | set(__all__) | _SUBMODULES)
