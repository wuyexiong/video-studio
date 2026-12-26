---
name: video-studio
description: >-
  End-to-end 16:9 widescreen Remotion video production studio (15s shorts to 30m
  deep-dives) with cloned/human voiceover, forced alignment, 60fps web capture,
  and 40 vector primitives across 5 archetypes (teardowns, YouTube explainers,
  tech/science, GitHub repos, hands-on reviews). Use when the user invokes
  /video-studio or asks to turn a report, URL, repo, YouTube video/SRT, or
  script into an MP4 + SRT video.
---

# Video Studio (`video-studio`)

Turn any research artifact, product teardown HTML, YouTube transcript, GitHub repository, technical concept, or rough voice/text draft into a broadcast-ready `16:9` (`1920×1080`, YouTube / Bilibili / X / 小红书横屏 / 视频号横屏) video using the user's signature **Warm Matte Editorial (`#262626`)** visual language and personal cloned voice.

---

## 1. Non-Negotiable Redlines & Machine Environment

1. **System Safety Redlines**:
   - NEVER modify or uninstall system or package-manager Python installations (e.g. `/usr/bin/python3` or Homebrew `python3`).
   - NEVER delete, rename, or overwrite trained model weights or reference prompts inside `VSTUDIO_VOICE_ROOT` (configured via `.vstudio.local.json`, `~/.config/video-studio/config.json`, or `~/VoiceClone/`).
   - Resolve `<SKILL_ROOT>` to the real directory containing this `SKILL.md`. Always invoke `<SKILL_ROOT>/scripts/build_video.py` directly (it automatically dispatches to `python_bin` in `.vstudio.local.json` / `$VSTUDIO_PYTHON` / `.venv`, uses local Chrome/Chromium and system FFmpeg, and never downloads duplicate browser/FFmpeg binaries).
2. **5 Visual, Copy & Vocal Anti-Patterns (Strictly Banned)**:
   - **NO `#0f172a` cyber-blue neon glassmorphism cards**: Canvas is locked to neutral warm charcoal `#262626` (`≥72%` whitespace) + `#323232` `1px` `#3D3D3D` hairline cards + `≤4%` `#FE8A00` warm amber accent + `#090909` borderless subtitle capsule (`show_waveform: true`, `subtitle_font_size: 56`).
   - **NO verbose prose paragraphs on Remotion cards (`6-8-12 Minimal Copy Diet`) & NO fake `.sh` terminals**: Spoken `clauses` carry causal prose; on-screen `scene.data` carries **only distilled keywords, contrast tags, and hard metrics** (`badge / pill / stepper / rooms <= 6` CJK chars, `title <= 8` CJK chars, `subtitle / detail / note <= 12` CJK chars, total canvas `<= 45` CJK chars/scene — enforced by `--lint-only`). Reserve `terminal_code_live` and `skill_editor_spotlight` strictly for real CLI commands, code, configs, or `SKILL.md` prompts.
   - **NO boxed/shrunken real media or static screenshots pretending to be video**: Every real-media `live_web_showcase` and `spotlight_window_tour` renders **edge-to-edge `1920×1080` full-bleed by default** (`mode: "full_bleed"` / `"full_bleed_evidence"`, keeping floating right-side `callout` & `footnote` cleanly overlaid; keep screenshots clean and unblurred — do NOT add `blurZones[]` unless the user explicitly asks to mask something; reserve `dual_phone_compare` strictly for portrait mobile UIs, and NEVER shrink landscape web recordings/screenshots into tiny framed boxes!). Record real `60fps` Chrome streams via [capture_web.mjs](./scripts/capture_web.mjs) at native **16:9** (`1280×720` with `deviceScaleFactor: 1.5` = `1920×1080`; bind `captures[].sceneId` so duration auto-matches spoken narration).
   - **NO adjacent primitive repeats (multi-mode real-evidence exception), NO emoji icons, & NO drone/glitch/buzzer audio spam**: Never repeat the same `primitive` in two consecutive scenes (`scene[i].primitive != scene[i-1].primitive`), **except** adjacent `spotlight_window_tour` scenes using distinct visual modes & media (e.g. `full_bleed_evidence` -> `dual_phone_compare`) so documentaries can hit `65%–70%` real-evidence weight without artificial PPT fillers (`--lint-only` prints `[Evidence Telemetry]` per-chapter ratios and warns on `<60%` overall / `<45%` chapter / consecutive non-evidence abstract runs; pass `--write-handoff` after preview finalization to deterministically generate `./stage2_handoff.md`). Never use raw emoji in `scene.data` — pass vector icon keys rendered by `<StudioVectorIcon />`. Keep `ambient_bed: false` (use real ducked `"bgm"` + clean whitelisted `"sfx"` such as `whoosh-short` / `impact-bass-1` / `riser` / `click-soft` / `ping` / `chime` — **strictly ban `glitch-1/2/3`, `error`, electric static, white-noise bursts, and harsh buzzers**, enforced as a hard error by `--lint-only`; keep `speed_factor: 1.05~1.08` for Chinese, or `speed_factor: 1.0` + `"pause_scale": 0.55` for snappy native-paced English).
   - **NO robotic long sentences, unnatural `"1 个"` numerals, or unrespawned coined brand names**: Keep each clause `8~16` spoken units (median `12`, hard cap `19`), ending continuation clauses with `，` and completed thoughts with `。` / `？`. Use Arabic digits for concrete metrics (`$9.99`, `84.5%`, `3 分钟`) and Chinese characters in idioms/quantifiers (`一个`, `一遍`, `第三方`, `一人公司`). Use **plain-string `clauses` shorthand** by default; only use `{ "display_text": "...", "tts_text": "..." }` when respelling coined English brand names (`Beehiiv` -> `Beehive`, `LnkFlow` -> `Link Flow`, `Ahrefs` -> `H refs`, `iZYREC` -> `easy rec` — Chinese characters must still match 1:1 verbatim!).

---

## 2. Step-by-Step Production Workflow

### Bilingual Default Policy (EN-First Dual-Language Output & Hard Isolation)
Unless the user explicitly requests single-language only, **every `video-studio` project produces both English and Chinese editions — always authoring, previewing, and exporting English FIRST, then Chinese**. Enforce hard per-language directory isolation so caches, diff manifests (`prev_preview_manifest_<slug>.json`), review notes (`review_notes_<slug>.json`), web captures, covers, and final MP4s never mix:
- **English Edition (Primary · Build & Export FIRST)**:
  - Project: `./video_project_en.json` (`slug: "<topic>_en"`, `"default_voice": "english"`, `"default_preset": "en"`, `"speed_factor": 1.0`, `"pause_scale": 0.55`, every clause carries `"zh_text"` for bilingual preview & `<slug>.zh.srt` YouTube CC).
  - **Default Export Rule (EN)**: **`"avatar": false` (NO Little Bear IP)** AND **`"show_subtitles": false` (NO burned-in subtitles; `.srt` & `.zh.srt` sidecars still export)** — enforced automatically by `resolve_avatar_config` + `resolve_default_show_subtitles` even if omitted in JSON, and always overridable via CLI (`--avatar default` / `--subtitles`) or `Video Studio.app` export parameters.
  - **Mandatory Two-Beat Outro Closure (EN)**: End the final scene with **(1)** a concrete binary-choice or personal-stakes debate question (`?`, never generic `"What do you think?"` filler, with matching `zh_text` ending in `？`) to spark comments, followed immediately by **(2)** `{ "text": "Subscribe, and see you in the next video.", "zh_text": "点个关注吧，下个视频见。" }` — verified by `--lint-only` (`[Outro Hook Policy]`).
  - Outputs & Assets: `--out-dir ./video_output_en`, language-specific captures/assets under `./assets/en/`, covers under `./covers/` (`cover_en_yt_16x9.png` or `./covers/en/`), bilingual publish kit at `./publish_kit_and_covers.md` (auto-discovered by `vpub`).
- **Chinese Edition (Secondary · `/video-publisher` `vpub` Compatible)**:
  - Project: `./video_project_zh.json` (`slug: "<topic>_zh"`; legacy `./video_project.json` + `./video_output` remains supported), `"default_voice": "default"`, `"default_preset": "mix_crisp"` (or `"chat"` for pure conversational scripts; optionally override opening cold-open & core mid-twist scenes with scene-level `"preset": "hook"` for higher vocal energy), `"speed_factor": 1.05~1.08`.
  - **Default Export Rule (ZH)**: **`"avatar": "default"` (Little Bear IP ON)** AND **`"show_subtitles": true` (burned-in Chinese subtitles ON)** — enforced automatically by `resolve_avatar_config` + `resolve_default_show_subtitles` even if omitted in JSON; **NEVER copy `"avatar": false` or `"show_subtitles": false` from `video_project_en.json` when deriving `video_project_zh.json`** (`--lint-only` explicitly warns on `[ZH Avatar Disabled]`). Pair key beats with scene/clause `avatarMood` tags, and always overridable via CLI (`--no-avatar` / `--no-subtitles`) or `Video Studio.app` export parameters.
  - **Mandatory Two-Beat Outro Closure (ZH)**: End the final scene with **(1)** a concrete binary-choice or personal-stakes debate question (`？`, never generic `"大家怎么看？"` / `"欢迎评论区留言"` filler) to spark comments, followed immediately by **(2)** the exact fixed sign-off clause `"点个关注吧，下个视频见。"` (optional `avatarMood: "hello"` / `"approve"`) — verified by `--lint-only` (`[Outro Hook Policy]`).
  - Outputs & Assets: `--out-dir ./video_output_zh` (or legacy `./video_output`), language-specific captures/assets under `./assets/zh/`, bilingual/4-platform covers under `./covers/`, publish kit at `./publish_kit_and_covers.md`.
- **Source-Matched 4K30 / 4K60 Master Export Cadence (Tier A Default: `H.264 · CRF 19 · medium · JPEG 95 · BT.709`, optional `--codec h265`)**: Keep `fps: 30` in JSON for snappy `1080p` preview loops; at final export, render **serially** (English first, then Chinese):
  - **YouTube Remakes & 24/30fps Source Videos (`yt-explainer` or `<=30fps` source footage)**: default to **`4K30`** (`--export --resolution 4k --fps 30` -> `<slug>_4k_30fps.mp4`, `JPEG 95` + accurate `BT.709` + `libx264 CRF 19 medium`, 2× faster render; pass `--fps 60` whenever source footage is native `60fps` or the user asks for `4K60`).
  - **60fps Live Web-Capture Teardowns (`teardown`, `hands-on`, `github` with `60fps` `captures[]`)**: default to **`4K60`** (`--export --resolution 4k --fps 60` -> `<slug>_4k60.mp4`, `JPEG 95` + accurate `BT.709` + `libx264 CRF 19 medium`).
  - **High-Compression Archive / Long-Form Option (`--codec h265`)**: pass `--codec h265` (defaults to `libx265 CRF 20 fast`, `no-sao=1`, `-tag:v hvc1` -> `<slug>_4k60_h265.mp4`, `~35–45%` smaller files; best for YouTube/Bilibili or 20m+ local archives; prefer H.264 default for Xiaohongshu/WeChat Channels web uploaders).

### Step 1: Route Content Archetype & Target Duration
Read [archetypes-and-longform.md](./references/archetypes-and-longform.md) to select the matching archetype (`teardown`, `yt-explainer`, `science`, `github`, `hands-on`) and chapter cadence (`35~65s` / `5~8 scenes` per chapter at `~345 CPM`).
- **Approval Gate (`> 60s` videos)**: Unless the user explicitly says "直接直出全片", present the **Chapter Outline + Opening Sample / Script** for quick confirmation before synthesizing 10 minutes of audio.

### Step 2: Author `video_project.json` (On-Demand Schema Lookup)
1. Read [primitives-and-schema.md](./references/primitives-and-schema.md) (~180 lines) for top-level JSON structure, compact `clauses` shorthand, universal scene header (`topTitle` / `stepper`), and the **40-Primitive Semantic Index Table**.
2. Query **only** the exact `scene.data` JSON schemas for the primitives you selected (avoiding loading all 40 schemas into context):
   ```bash
   python3 <SKILL_ROOT>/scripts/build_video.py \
     --describe-primitives chapter_card,focus_hud_demo,flow_3node,matrix_compare
   ```
3. **Voice & Preset Discipline**:
   - **Chinese editions**: Use `"default_preset": "mix_crisp"` (or `"chat"` for pure conversational narration) as the consistent project baseline; optionally set scene-level `"preset": "hook"` on the opening cold-open (`ch1_s1`) and mid-video twist beats for higher vocal energy (keep body scenes on one baseline preset to avoid jarring timbre shifts; note pure-Chinese `"zh"` auto-routes to `"chat"` on clauses containing English terms). The user's global PNGTuber IP pack (`default_avatar` in `.vstudio.local.json`, e.g. Little Bear IP) is enabled by default unless `"avatar": false` / `--no-avatar` is requested; pair key beats with optional `avatarMood` tags (`"hello"`, `"idea"`, `"emphasize"`, `"inspect"`, `"approve"`, `"question"`, `"awkward"`, `"wait"`, `"alert"`).
   - **English editions**: Set `"default_voice": "english"` (resolves to the dedicated English voice slot in `voices/registry.json`), `"default_preset": "en"`, `"speed_factor": 1.0`, and `"pause_scale": 0.55` (do NOT apply Chinese `1.05~1.14` speedups to native-paced English, and do NOT pass `--voice default` on the CLI or it will override `default_voice`). Attach `"zh_text"` (preview-only Chinese reference gloss; 100% excluded from `--export` MP4 & `.srt`) on every clause so Review Studio enables `原文 | 双语 | 中文` switching, Chinese reverse-search, and `<slug>.zh.srt` export for YouTube CC.
   - Write plain strings inside `clauses[]` unless brand phonetic respelling or speaker/preset/mood override is needed, and lint before rendering:
   ```bash
   python3 <SKILL_ROOT>/scripts/build_video.py \
     --project ./video_project.json \
     --lint-only
   ```

### Step 3: Three-Stage Progressive Preview & Master Export Engine
Unless the user asks to "直接直出全片 / 直接导出 MP4", **prefer previewing in the isolated Two-Way Review Studio (`@remotion/player`, `http://localhost:3310+`) or the macOS `Video Studio.app` desktop screening room (`desktop/`) before encoding H.264 MP4s**. Each project auto-stages into `./video_output/.vstudio_cache/studio_public/preview_<slug>/` and binds a dedicated port (`3310+`) — or, when `"prefer_desktop_app": true` is configured in `.vstudio.local.json` with `/Applications/Video Studio.app` installed, hands off directly via `vstudio://open?...` with **zero background web ports spawned**. *(Pass `--classic-studio` if you ever want the legacy Remotion CLI Webpack Studio.)*

- **Built-in Two-Way Review Suite (Auto-Generated on `--dry-preview` & `--preview`)**:
  1. **Interactive `@remotion/player` Two-Way Workbench**: Left stage plays full video / delta diff / clickable storyboard wall with live HUD toggle (`previewHud` 100% hidden on `--export`), preview subtitle toggle (`无字幕 | 原文 | 双语 | 中文`, shortcut `Shift+T`; set `"show_subtitles": false` in `video_project.json` or pass `--no-subtitles` / `--subtitles` on CLI to control burned-in subtitles on `--export` while always exporting `.srt` & `.zh.srt`), speed control, and a proportional clickable scene scrub bar; right panel syncs 1:1 with the playhead (including Chinese gloss search), clicking any scene or sentence seeks straight to that frame, `Shift+C` copies the active `sceneId + 句#N` locator, `Shift+M` records an edit note, and the sticky basket supports one-click copy OR saving straight to `./video_output/<slug>_review_notes.md`.
  2. **3 Switchable Review Modes**: `全片审阅 (Full)`, `仅看变更 (Diff)` (round 2+ delta playlist with `±2s` context), and `分镜总览墙 (Storyboard)` (click any scene card to jump & play).
  3. **Human + Agent Storyboard & Script Sheets (Low-Context QA Guardrail)**: Every preview run writes `./video_output/<slug>_storyboard_sheet.jpg` (pass `--no-storyboard` only if skipping headless still render) and `./video_output/<slug>_script_review.md`. **Before handing the preview to the user, inspect `<slug>_storyboard_sheet.jpg` (`MediaResolution: "medium"`, or via `invoke_subagent` during deep audits) to self-fix text overflow, focus-box drift, or burned-in subtitle occlusion (`yPct > 75` when `show_subtitles: true`)**; pre-screen TTS alignment via Python on `.vstudio_cache/group_*.json` (`duration - last_char_end >= 0.08s`) and **NEVER `read_file` full `voice_master_*.wav` or `.mp4` files in the main conversation context**. Report the actual `[Desktop App]` / `[Studio Ready]` / `[Live Reload]` preview target alongside clickable `file://` links to both review files.

- **Stage 3A — Instant Silent Layout & Pacing Check (`--dry-preview`, zero TTS/GPU)**:
  ```bash
  python3 <SKILL_ROOT>/scripts/build_video.py \
    --project ./video_project.json \
    --out-dir ./video_output \
    --dry-preview \
    --no-open
  ```
- **Stage 3B — Full Real-Voice & 60fps Capture Browser Preview (`--preview`, `~1 min`, skips MP4 encoding)**:
  ```bash
  python3 <SKILL_ROOT>/scripts/build_video.py \
    --project ./video_project.json \
    --out-dir ./video_output \
    --preview \
    --no-open
  ```
  *(Omit `--voice` to honor `default_voice` in `video_project.json`, or pass `--voice default` / `--voice english` to override; pass `--list-studios` to inspect active ports or `--stop-studio` to stop this project's server.)*
- **Stage 3C — Final Master MP4 Export (`--export` or default, 100% cache reuse + auto QA contact sheet)**:
  ```bash
  python3 <SKILL_ROOT>/scripts/build_video.py \
    --project ./video_project.json \
    --out-dir ./video_output \
    --export
  ```
  *(For raw human voice passthrough Mode B, pass `--voice-file ./my_raw_recording.m4a`.)*

### Step 4: Post-Render Audio-Visual QA Verification
1. Inspect the single auto-generated `2×3` contact sheet `./video_output/<slug>_qa_sheet.jpg` (`MediaResolution: "medium"`, 1 image read covering 6 evenly spaced frames; delegate any deep multi-file/audio slice audit to `invoke_subagent` — never read full `.mp4`/`.wav` in main context) to verify zero text overflow, `≥72%` whitespace, and proper `16:9` safe-zone alignment (alongside the duration/stream summary printed by `--export`).
2. Deliver clickable `file://` links to `<slug>_16x9.mp4` and `<slug>.srt`.
