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
   - NEVER modify or uninstall `/opt/homebrew/bin/python3`.
   - NEVER delete, rename, or overwrite weights or reference prompts inside `/Users/hahaxiong/Toos/VoiceClone/`.
   - Skill root is `/Users/hahaxiong/development/opensource/video-studio`. Always run scripts from this real path via `/opt/homebrew/opt/rapid-mlx/libexec/bin/python` (needs local permissions for Apple Metal GPU, localhost `9880` TTS, and `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`; never download duplicate Chromium/FFmpeg binaries).
2. **5 Visual, Copy & Vocal Anti-Patterns (Strictly Banned)**:
   - **NO `#0f172a` cyber-blue neon glassmorphism cards**: Canvas is locked to neutral warm charcoal `#262626` (`≥72%` whitespace) + `#323232` `1px` `#3D3D3D` hairline cards + `≤4%` `#FE8A00` warm amber accent + `#090909` borderless subtitle capsule (`show_waveform: true`, `subtitle_font_size: 56`).
   - **NO verbose prose paragraphs on Remotion cards (`6-8-12 Minimal Copy Diet`) & NO fake `.sh` terminals**: Spoken `clauses` carry causal prose; on-screen `scene.data` carries **only distilled keywords, contrast tags, and hard metrics** (`badge / pill / stepper / rooms <= 6` CJK chars, `title <= 8` CJK chars, `subtitle / detail / note <= 12` CJK chars, total canvas `<= 45` CJK chars/scene — enforced by `--lint-only`). Reserve `terminal_code_live` and `skill_editor_spotlight` strictly for real CLI commands, code, configs, or `SKILL.md` prompts.
   - **NO unframed raw desktop screen captures or static screenshots pretending to be video**: Wrap app/web visuals inside `spotlight_window_tour` or `live_web_showcase` (with `blurZones[]`), or record real `60fps` Chrome streams via [capture_web.mjs](./scripts/capture_web.mjs) (bind `captures[].sceneId` so duration auto-matches spoken narration).
   - **NO adjacent primitive repeats, NO emoji icons, & NO drone/pop audio spam**: Never repeat the same `primitive` in two consecutive scenes (`scene[i].primitive != scene[i-1].primitive`). Never use raw emoji in `scene.data` — pass vector icon keys rendered by `<StudioVectorIcon />`. Keep `ambient_bed: false` (`-65 dBFS` pause floor, `LRA ~ 3.5 LU`).
   - **NO robotic long sentences, unnatural `"1 个"` numerals, or unrespawned coined brand names**: Keep each clause `8~16` spoken units (median `12`, hard cap `19`), ending continuation clauses with `，` and completed thoughts with `。` / `？`. Use Arabic digits for concrete metrics (`$9.99`, `84.5%`, `3 分钟`) and Chinese characters in idioms/quantifiers (`一个`, `一遍`, `第三方`, `一人公司`). Use **plain-string `clauses` shorthand** by default; only use `{ "display_text": "...", "tts_text": "..." }` when respelling coined English brand names (`Beehiiv` -> `Beehive`, `LnkFlow` -> `Link Flow`, `Ahrefs` -> `H refs`, `iZYREC` -> `easy rec` — Chinese characters must still match 1:1 verbatim!).

---

## 2. Step-by-Step Production Workflow

### Step 1: Route Content Archetype & Target Duration
Read [archetypes-and-longform.md](./references/archetypes-and-longform.md) to select the matching archetype (`teardown`, `yt-explainer`, `science`, `github`, `hands-on`) and chapter cadence (`35~65s` / `5~8 scenes` per chapter at `~345 CPM`).
- **Approval Gate (`> 60s` videos)**: Unless the user explicitly says "直接直出全片", present the **Chapter Outline + Opening Sample / Script** for quick confirmation before synthesizing 10 minutes of audio.

### Step 2: Author `video_project.json` (On-Demand Schema Lookup)
1. Read [primitives-and-schema.md](./references/primitives-and-schema.md) (~180 lines) for top-level JSON structure, compact `clauses` shorthand, universal scene header (`topTitle` / `stepper`), and the **40-Primitive Semantic Index Table**.
2. Query **only** the exact `scene.data` JSON schemas for the primitives you selected (avoiding loading all 40 schemas into context):
   ```bash
   /opt/homebrew/opt/rapid-mlx/libexec/bin/python \
     /Users/hahaxiong/development/opensource/video-studio/scripts/build_video.py \
     --describe-primitives chapter_card,focus_hud_demo,flow_3node,matrix_compare
   ```
3. Keep `"default_preset": "chat"` consistent across scenes, write plain strings inside `clauses[]` unless brand phonetic respelling or speaker override is needed, and lint before rendering:
   ```bash
   /opt/homebrew/opt/rapid-mlx/libexec/bin/python \
     /Users/hahaxiong/development/opensource/video-studio/scripts/build_video.py \
     --project ./video_project.json \
     --out-dir ./video_output \
     --lint-only
   ```

### Step 3: Three-Stage Progressive Preview & Master Export Engine
Unless the user asks to "直接直出全片 / 直接导出 MP4", **prefer previewing in isolated `Remotion Studio` (`http://localhost:3310+`) before encoding H.264 MP4s**. Each project auto-stages into `./video_output/.vstudio_cache/studio_public/preview_<slug>/` and binds a dedicated port (`3310+`); always report the actual `[Studio Ready]` / `[Live Reload]` URL printed by `build_video.py`.

- **Stage 3A — Instant Silent Layout & Pacing Check (`--dry-preview`, `< 2s`, zero TTS/GPU)**:
  ```bash
  /opt/homebrew/opt/rapid-mlx/libexec/bin/python \
    /Users/hahaxiong/development/opensource/video-studio/scripts/build_video.py \
    --project ./video_project.json \
    --out-dir ./video_output \
    --dry-preview \
    --no-open
  ```
- **Stage 3B — Full Real-Voice & 60fps Capture Browser Preview (`--preview`, `~1 min`, skips MP4 encoding)**:
  ```bash
  /opt/homebrew/opt/rapid-mlx/libexec/bin/python \
    /Users/hahaxiong/development/opensource/video-studio/scripts/build_video.py \
    --project ./video_project.json \
    --out-dir ./video_output \
    --voice hahaxiong \
    --preview \
    --no-open
  ```
  *(Pass `--list-studios` to inspect active ports or `--stop-studio` to stop this project's server.)*
- **Stage 3C — Final Master MP4 Export (`--export` or default, 100% cache reuse + auto QA contact sheet)**:
  ```bash
  /opt/homebrew/opt/rapid-mlx/libexec/bin/python \
    /Users/hahaxiong/development/opensource/video-studio/scripts/build_video.py \
    --project ./video_project.json \
    --out-dir ./video_output \
    --voice hahaxiong \
    --export
  ```
  *(For raw human voice passthrough Mode B, pass `--voice-file ./my_raw_recording.m4a`.)*

### Step 4: Post-Render Audio-Visual QA Verification
1. Inspect the single auto-generated `2×3` contact sheet `./video_output/<slug>_qa_sheet.jpg` (1 image read covering 6 evenly spaced frames across chapters) to verify zero text overflow, `≥72%` whitespace, and proper `16:9` safe-zone alignment (alongside the duration/stream summary printed by `--export`).
2. Deliver clickable `file://` links to `<slug>_16x9.mp4` and `<slug>.srt`.
