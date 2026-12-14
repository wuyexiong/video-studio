# Video Studio (`video-studio`)

An end-to-end **16:9 Widescreen (`1920×1080` / `4K`) Programmatic Video Production Studio** built on **Remotion 4 + Python Audio Mastering + Playwright 60fps Web Capture**.

Designed both as a standalone CLI engine (`vstudio` / `scripts/build_video.py`) and as an **AI Agent Skill** (`SKILL.md`), it turns product teardowns, technical deep-dives, GitHub repositories, YouTube transcripts, or raw voice recordings into broadcast-ready MP4 + SRT videos in a cohesive **Warm Matte Editorial (`#262626`)** visual language.

---

## Highlights

- **40 Domain-Agnostic Vector Primitives**: Strictly typed across TypeScript (`Zod`) and Python (`schema_validator.py`) with 1:1 field parity, zero raw emoji (`<StudioVectorIcon />`), `6-8-12` minimal copy diet enforcement, and automatic header safe-area staging.
- **Dual Audio Pipelines**:
  - **Mode A — Cloned Voice (`GPT-SoVITS` + Forced Alignment)**: Smart hybrid `cut0` clause grouping, CJK/English G2P normalization (`$22M`, `3.2x`, `Next.js`, coined SaaS brand phonetic respelling), Whisper bilingual ASR verification, and `-16.5 LUFS` podcast mastering.
  - **Mode B — Human Voice Passthrough (`--voice-file`)**: Silences trimmed, mastered, force-aligned to script clauses, and synced frame-accurately to visual beats without TTS synthesis.
- **Three-Stage Progressive Workflow**:
  1. `--dry-preview` (`< 2s`, zero GPU/TTS): Instant silent pacing & layout check in isolated multi-port Remotion Studio (`3310+`).
  2. `--preview` (`~1 min`): Full voiceover + 60fps Retina web captures in live browser preview before video encoding.
  3. `--export`: Decoupled per-chapter MP4 cache, shared Remotion bundle, lossless FFmpeg concat (`+faststart`), `.srt` subtitles, and an auto-generated `2×3` QA contact sheet (`<slug>_qa_sheet.jpg`).

---

## Architecture

```mermaid
flowchart LR
  JSON["video_project.json"] --> LINT["Strict Schema & Copy Linter\n(schema_validator.py + Zod)"]
  LINT --> AUDIO["Audio & Forced Alignment\n(Clone TTS / Human Passthrough)"]
  AUDIO --> CAP["60fps Retina Web Capture\n(capture_web.mjs + Playwright)"]
  AUDIO --> STAGE["Isolated Chapter Staging\n& Decoupled Cache Key"]
  CAP --> STAGE
  TOKENS["resources/design_tokens.json"] --> RUNTIME["Remotion 4 Runtime\n(40 Typed Vector Primitives)"]
  STAGE --> RUNTIME
  RUNTIME --> OUT["Master 16:9 MP4 + SRT\n+ 2x3 QA Contact Sheet"]
```

---

## Quick Start

### 1. Prerequisites

- **Node.js** `>= 22` (`24 LTS` recommended)
- **Python** `>= 3.10`
- **FFmpeg** (`ffmpeg` in `PATH` or `/opt/homebrew/bin/ffmpeg`)
- **Chrome / Chromium** (auto-detected across macOS, Linux, and Windows for 60fps web capture and Remotion rendering)
- *(Optional, Apple Silicon Cloned-Voice Mode)*: Local `GPT-SoVITS` API server (`127.0.0.1:9880`) + `mlx-audio` (`Qwen3-ForcedAligner`) + `mlx-whisper`

### 2. Install Dependencies

```bash
# Install Remotion runtime dependencies
cd runtime && npm install && cd ..

# Install Python package (editable mode)
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
# Optional on Apple Silicon for local forced alignment & Whisper ASR guard:
# pip install -e ".[apple-silicon]"
```

### 3. Inspect Primitives, Lint & Dry-Preview (`Zero TTS / Zero GPU`)

```bash
# Query exact JSON schemas on demand (< 20ms)
python3 scripts/build_video.py \
  --describe-primitives chapter_card,dot_matrix_stat,flow_3node,matrix_compare

# Validate project schema, 6-8-12 copy diet, and bilingual sync
python3 scripts/build_video.py \
  --project examples/sample_project.json \
  --lint-only

# Stage a silent layout & pacing preview bundle (remove --no-studio to open Remotion Studio on localhost:3310+)
python3 scripts/build_video.py \
  --project examples/sample_project.json \
  --out-dir ./video_output \
  --dry-preview \
  --no-studio
```

### 4. Render with Human Voice or Cloned Voice

```bash
# Option A: Raw human voice recording passthrough (.wav / .m4a)
python3 scripts/build_video.py \
  --project ./video_project.json \
  --out-dir ./video_output \
  --voice-file ./raw_recording.m4a \
  --export

# Option B: Local cloned voice (configured via .vstudio.local.json or VSTUDIO_VOICE_ROOT)
python3 scripts/build_video.py \
  --project ./video_project.json \
  --out-dir ./video_output \
  --voice default \
  --export
```

---

## Configuration & Portability

Zero machine-specific paths are hardcoded in source. Override paths via environment variables, a gitignored `.vstudio.local.json` in the repo root (copy from [examples/local_config.example.json](examples/local_config.example.json)), or `~/.config/video-studio/config.json`:

| Environment Variable | Config JSON Key | Default | Description |
| :--- | :--- | :--- | :--- |
| `VSTUDIO_CONFIG` | — | `.vstudio.local.json` | Path to local JSON config override |
| `VSTUDIO_PYTHON` | `python_bin` | `.venv/bin/python` | Preferred Python interpreter for CLI auto-dispatch |
| `VSTUDIO_VOICE_ROOT` | `voice_clone_root` | `~/VoiceClone` | Root directory containing `voices/registry.json` & weights |
| `VSTUDIO_VOICE_REGISTRY` | `voice_registry_path` | `$VSTUDIO_VOICE_ROOT/voices/registry.json` | Explicit voice registry JSON path |
| `VSTUDIO_DEFAULT_VOICE` | `default_voice` | `default` | Default voice ID when `--voice` is omitted |
| `VSTUDIO_DEFAULT_AVATAR` | `default_avatar` | `~/.config/video-studio/avatar` | Global PNGTuber IP avatar pack directory (auto-enabled by default for Chinese videos when present) |
| `VSTUDIO_AVATAR_AUTO_ZH` | `avatar_auto_zh` | `true` | Auto-enable `default_avatar` on Chinese video projects when `"avatar"` is omitted (`false` / `0` to opt out globally) |
| `VSTUDIO_TTS_URL` | `tts_api_url` | `http://127.0.0.1:9880` | Local GPT-SoVITS HTTP endpoint (bypasses system proxy) |
| `VSTUDIO_CHROME_PATH` | `chrome_path` | Isolated `chrome-headless-shell` | Explicit Chrome/Chromium override (on macOS, default avoids `/Applications/Google Chrome.app` to prevent LaunchServices Dock lockups) |
| `VSTUDIO_RENDER_BROWSER` | — | `auto` (`chrome-headless-shell`) | Remotion render/storyboard browser override: `auto`, `headless-shell`, `chrome`, or binary path |
| `VSTUDIO_CAPTURE_BROWSER` | — | `auto` (Playwright / `chrome-headless-shell`) | `capture_web.mjs` browser override: `auto`, `headless-shell`, `chrome`, or binary path |
| `VSTUDIO_FFMPEG` | `ffmpeg_path` | Auto-detected (`PATH`) | FFmpeg binary path |

---

## 40 Vector Primitives Overview

All 40 primitives live under `runtime/src/primitives/` and share the Warm Matte Editorial (`#262626`) design system defined in [resources/design_tokens.json](resources/design_tokens.json):

| Category | Module | Primitives |
| :--- | :--- | :--- |
| **Editorial & Evidence** | `editorial.tsx` | `chapter_card`, `persona_quote`, `evidence_clip`, `metaphor_canvas`, `before_after_transformer`, `synergy_puzzle_pair`, `vignette_metaphor_stage` |
| **Metrics & Comparisons** | `metricsAndTables.tsx` | `dot_matrix_stat`, `matrix_compare`, `ranked_bars`, `row_permission_table`, `acronym_token_slot`, `arc_gauge_audit` |
| **UI, Code & Web Tours** | `uiAndCodeTours.tsx` | `focus_hud_demo`, `live_web_showcase`, `terminal_code_live`, `skill_editor_spotlight`, `split_tree_chat_dispatch`, `annotated_ui_tour`, `spotlight_window_tour` |
| **Flows & Architecture** | `flowsAndArch.tsx` | `flow_3node`, `stack_slice_builder`, `traffic_gate_box`, `deep_module_box`, `org_tree_radiate`, `pipeline_timeline_flow`, `defense_boundary_flow`, `multi_perspective_ring`, `convergent_hub_bus`, `idle_waste_vs_event_wake`, `binary_decision_tree` |
| **CI/CD Pipelines** | `cicdPipelines.tsx` | `surface_vs_background_iceberg`, `git_branch_merge_graph`, `pr_checks_gate_card`, `regression_loop_stage`, `dual_track_pipeline_race` |
| **Testing & Safety** | `testingAndSafety.tsx` | `slot_validation_and_stopwatch`, `autonomous_bot_ui_tester`, `env_isolation_compare`, `swiss_cheese_defense_layers` |

See [references/primitives-and-schema.md](references/primitives-and-schema.md) for the semantic index and [references/primitives-catalog.md](references/primitives-catalog.md) for full copy-pasteable JSON examples.

---

## Verification & Testing

```bash
# 1. TypeScript strict typecheck
./runtime/node_modules/.bin/tsc -p runtime/tsconfig.json --noEmit

# 2. Fast 40-primitive Catalog Zod + Multi-Frame SSR + Fuzz suite (~100ms, zero browser overhead)
node runtime/scripts/run-tests.mjs

# 3. Real headless Chromium pixel-level still-frame smoke test across all 40 catalog primitives
node runtime/scripts/smoke-render-still.mjs

# 4. Full Python unit, contract parity, cache isolation & CLI integration suite
python3 -m unittest discover -s tests -v
```

---

## License

Released under the [MIT License](LICENSE).
