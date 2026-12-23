# `video_project.json` Schema & 40-Primitive Semantic Index

All renders in `video-studio` are 100% data-driven via a single `video_project.json` manifest placed in the user's active workspace. Do NOT copy `node_modules` or scaffold a React project in the user's workspace.

> **Zero-Emoji & 100% Domain-Agnostic Rule**: Never put raw emoji inside `scene.data`. Pass semantic vector icon keys rendered by `<StudioVectorIcon />`: `"check"`, `"x"`, `"lock"`, `"git-branch"`, `"git-pr"`, `"trash"`, `"alert"`, `"sparkles"`, `"bot"`, `"eye"`, `"stopwatch"`, `"globe"`, `"globe-off"`, `"package"`, `"cog"`, `"scale"`, `"link"`, `"zap"`, `"user"`, `"shield"`, `"bug"`, `"cloud"`, `"monitor"`, `"folder"`, `"file"`, `"file-code"`, `"infinity"`, `"layers"`, `"chart"`, `"key"`, `"bell"`, `"moon"`.

---

## 0. Top Progress Bar, Stepper Header & `6-8-12` Copy Diet

- **Proportional Chapter-Segmented Top Progress Bar (`y = 0..4px`)**: Automatically divides the 1920px top bar into proportional chapter segments (`#363636` track, `#FE8A00` fill) whenever a project has 2+ chapters.
- **Optional Universal Top Scene Header (`scene.data`)**:
  - `stepper`: String array of steps. `2–3` steps render pills (`stepperStyle: "pills"`); `4+` steps (or `stepperStyle: "circles"` / `stepperBracket`) render **Two-Tier Circle (`1..N` -> vector `check`) + Below-Capsule + Arrow Connectors**.
  - `stepperBracket` (or `stepperBrackets[]`): Optional range bracket `┌── label ──┐`, e.g. `{ "startIndex": 2, "endIndex": 2, "label": "CORE GATE" }`.
  - `activeStepIndex`: Zero-based index of the active step (e.g. `1`).
  - `subStepper` / `activeSubStepIndex`: Optional second-row sub-step pills.
  - `topPill` / `topPillTag`: Top-center rounded capsule label (e.g. `"同一題 · 垂直功能切片"`, tag `"解法"`).
  - `topTitle` / `topAccentWord` / `topAccentTone`: Top-center bold thesis equation/question + highlighted substring (`"amber"` | `"emerald"` | `"coral"`).
- **Minimal Visual Copy Diet (`6-8-12` Law, enforced by `--lint-only`)**:
  - Spoken `clauses` carry prose; `scene.data` carries **distilled keywords & hard metrics only**:
    - `badge` / `pill` / `stepper` / `rooms`: `<= 6` CJK chars
    - Card / Node / Zone `title`: `<= 8` CJK chars
    - `subtitle` / `detail` / `note` / `metricLabel`: `<= 12` CJK chars
    - **Total Canvas Budget**: `<= 45` CJK chars per scene (excluding code/evidence quotes).
  - **No Fake `.sh` Scripts**: Never disguise GTM/marketing/ops checklists as `.sh` commands inside `terminal_code_live` or `skill_editor_spotlight`.
  - **Natural Chinese Numerals**: Use Arabic digits for concrete metrics/prices/durations (`$9.99`, `84.5%`, `3 分钟`), and Chinese characters for idioms/general quantifiers (`一个`, `一遍`, `第三方`, `一人公司` — NEVER `"1 个"` or `"第 3 方"`).

---

## 1. Top-Level `video_project.json` & Compact Clause Shorthand

```json
{
  "slug": "adanotch_deepdive",
  "title": "Adanotch 深度拆解",
  "archetype": "teardown",
  "voice_mode": "clone",
  "default_voice": "default",
  "default_preset": "chat",
  "speed_factor": 1.08,
  "pause_scale": 1.0,
  "fps": 30,
  "show_waveform": true,
  "avatar": "default",
  "bgm": {
    "file": "~/Movies/videoStudio/_shared_audio/bgm/Chris Zabriskie - The Temperature of the Air On the Bow of the Kaleetan.mp3",
    "gain_db": -29,
    "duck_db": -7
  },
  "sfx_gain_db": -16,
  "subtitle_font_size": 56,
  "chapter_hud_font_size": 40,
  "captures": [
    {
      "sceneId": "ch1_s2",
      "url": "https://example.com",
      "output": "./assets/web_demo.mp4",
      "durationSec": 4.5,
      "fps": 60,
      "viewport": { "width": 1280, "height": 720 },
      "deviceScaleFactor": 1.5,
      "startScrollY": 0,
      "endScrollY": 850,
      "sliderActions": [{ "selector": "#simUv", "from": 3000, "to": 22000, "step": 500, "startRatio": 0.55, "endRatio": 0.90 }],
      "clickSelectors": [{ "selector": "#pricing-tab", "atRatio": 0.30 }]
    }
  ],
  "chapters": [
    {
      "title": "痛点钩子",
      "chapter_tail_pause_ms": 560,
      "scenes": [
        {
          "id": "ch1_s1",
          "primitive": "focus_hud_demo",
          "clauses": [
            "挂三个终端跑 Claude Code，",
            "最烦来回切窗口点 Allow？",
            {
              "display_text": "像 Beehiiv 分成高达 60%",
              "tts_text": "像 Beehive 分成高达 60%。"
            }
          ],
          "data": { ... }
        }
      ]
    }
  ]
}
```

### Clause Authoring Rules (Token-Minimal Shorthand)
- **Default — Plain String `"..."` (Use for ~90% of clauses)**:
  Write `"挂三个终端跑 Claude Code，"` directly inside `clauses[]`! `build_video.py` automatically keeps the trailing `，` / `。` / `？` for `cut0` prosody & 3-tier semantic pauses, strips trailing `，,。；;、` for clean screen subtitles (`display_text`), and expands `$1,000` / `$22M` / `3.2x` / `50ms` / `Next.js` / `SKILL.md` for TTS automatically.
- **Explicit Object `{ "display_text": "...", "tts_text": "..." }` (Use ONLY when needed)**:
  1. **Coined English Brand Phonetic Respelling**: Keep official spelling in `display_text` and write dictionary-friendly phonetic words in `tts_text` (`Beehiiv` -> `Beehive`, `LnkFlow` -> `Link Flow`, `Ahrefs` -> `H refs`, `iZYREC` -> `easy rec`). Chinese characters must still match 1:1 verbatim!
  2. **Per-Clause Speaker / Timing Override**: `{ "text": "第三句切换副播提问？", "voice": "female_01", "pause_after_ms": 450 }`.

### PNGTuber Companion IP Avatar (`"avatar"`)
- **Zero External Software**: Rendered natively inside Remotion from local transparent PNGs + precomputed 30fps `waveform` (`idle`, `blink`, `talk`, `talk_blink` + any dynamically discovered `<mood>.png` reaction stickers inside the pack folder).
- **Chinese Default Policy & Top-Level Activation**:
  - **Chinese videos default ON**: Chinese-language projects automatically load the user's configured global `default_avatar` pack (from `$VSTUDIO_DEFAULT_AVATAR`, `.vstudio.local.json`, or `~/.config/video-studio/avatar`) even when `"avatar"` is omitted in `video_project.json` (gracefully no-op if no global pack is installed; set `"avatar_auto_zh": false` or `VSTUDIO_AVATAR_AUTO_ZH=0` to disable globally). English / non-Chinese videos remain off by default unless explicitly enabled.
  - Explicit opt-out: `"avatar": false`, `"avatar": "none"`, `"avatar": {"enabled": false}`, or CLI `--no-avatar` / `--avatar none`.
  - Explicit opt-in / override: `"avatar": "default"` (or `true`), or `"avatar": { "pack": "default", "size_px": 200, "shape": "sticker", "glow_mode": "amber", "motion": "editorial", "reaction_duration_sec": 2.8, "hide_on_chapter_cards": false }` (`glow_mode`: `"amber" | "white" | "mood" | "none"` — strictly zero green; automatically narrows subtitle `maxWidth` to prevent collision).
  - CLI override: `--avatar default` / `--avatar /path/to/pack` / `--no-avatar`.
- **Per-Scene & Per-Clause Mood Triggers**:
  - Scene-level: `"avatar": false` hides the mascot on a single scene; `"avatarMood": "inspect"` pops in `<mood>.png` for `reaction_duration_sec` (default `2.8s`, or `"avatarMoodDurationSec": 0` / `"scene"` to hold for the full scene) before smoothly returning to lip-synced talking.
  - Clause-level: `{ "text": "最崩溃的瞬间是什么？", "avatarMood": "question" }` triggers that reaction sticker for the exact clause window.

- **Pause Scaling (`"pause_scale"`), Ducking BGM (`"bgm"`), & Named SFX (`"sfx"`)**:
  - `"pause_scale"` (`0.25..2.0`, default `1.0`; also overridable per chapter/scene): compresses or expands inter-clause dead air **independently of `speed_factor`** (e.g., keep English narration at `"speed_factor": 1.0` while setting `"pause_scale": 0.55` for snappy YouTube pacing).
  - `"bgm"`: optional real music track (default single-track full-video piano bed: `{ "enabled": true, "file": "Chris Zabriskie - The Temperature of the Air On the Bow of the Kaleetan.mp3", "gain_db": -29.5, "duck_db": -7, "mute_scenes": [] }`; also supports multi-track chapter-relay `segments[]` when explicitly requested). Looped seamlessly with voice-envelope sidechain ducking and smooth cosine transitions. **Keep `mute_scenes` omitted / `[]` by default** so BGM never cuts out mid-video (never put long multi-clause narrative scenes in `mute_scenes`; if `mute_scenes` is used for a short beat drop, runtime caps `mute_max_sec` at `3.5s` by default so long scenes never suffer 20–30s BGM blackouts). Resolves project-relative paths or `~/Movies/videoStudio/_shared_audio/bgm/`.
  - `"sfx"` (scene-level or clause-level): accepts `bool`, clean whitelisted cue string (`"whoosh-short"`, `"whoosh"`, `"whoosh-cinematic"`, `"impact-bass-1"`, `"impact-bass-2"`, `"riser"`, `"click-soft"`, `"click"`, `"pop"`, `"ping"`, `"chime"`, `"sparkle"`, `"notification"`, `"key-press"`, `"typing"`), or `{ "name", "gain_db", "offset_sec", "align": "start" | "end" }` (`"riser"` / `"whoosh-cinematic"` default to `"end"` alignment so their peak lands right on the reveal!). Auto-resolves from `~/Movies/videoStudio/_shared_audio/sfx/` and the bundled `media-use` SFX library. **Hard-banned by linter & mixer**: `"glitch-1"`, `"glitch-2"`, `"glitch-3"`, `"error"`, and any electric-static / white-noise / harsh-buzzer cues (use `"whoosh-short"`, `"impact-bass-1"`, or `"click-soft"` for negative/critical turns instead).

### Multi-Voice & Preset Rules (`voices/registry.json`)
- **Voices**: Default `"default"` (aliases `"narrator"`, `"男声"`, `"我"`, mapped via `voices/registry.json` or `.vstudio.local.json`). For **English editions**, use `"default_voice": "english"` (aliases `"en_main"`, `"英文"`, resolving to the dedicated English voice slot in `voices/registry.json`) with `"default_preset": "en"` and `"speed_factor": 1.0`. Secondary voices (e.g. `"female_01"`, alias `"女声"`) can be set via `"default_voice"`, `--voice`, `chapter.voice`, `scene.voice`, or `clause.voice`.
- **Presets**:
  - `"chat"` (Default): Calibrated conversational explainer tone (`-19.28dBFS / >2kHz=0.0173`) paired with coherent bilingual `cut0` prosody (groups contiguous Chinese and normal bilingual clauses seamlessly, verified by whole-group Whisper English checks + per-clause partial-salvage & Layer-4 `"mix"` fallback). Keep `"chat"` consistent across scenes!
  - `"mix"`: Crisp bilingual CJK + English explanation.
  - `"zh"`: Deep pure-Chinese narrative voice (optional for macro openings/closings).
  - `"en"`: Pure English narration (`text_lang: "en"`). Pair with `"default_voice": "english"` and `"speed_factor": 1.0` (avoid applying Chinese `1.05~1.14` speedups).

---

## 2. Complete 40-Primitive Semantic Index & On-Demand Schema Lookup

Never repeat the same `primitive` in two adjacent scenes (`scene[i].primitive != scene[i-1].primitive`). Pick the best-fit primitives for your script from the complete 40-primitive table below, then fetch **only those chosen primitives' exact `scene.data` JSON schemas** in `< 20ms`:

```bash
python3 scripts/build_video.py \
  --describe-primitives chapter_card,focus_hud_demo,flow_3node,matrix_compare
```
*(Full static catalog if ever needed: [primitives-catalog.md](./primitives-catalog.md))*

| # | Primitive Name | Visual Form & Sub-Modes | Best-Fit Rhetorical Intent / Scene Role |
| :-: | :--- | :--- | :--- |
| ① | `chapter_card` | 琥珀竖线章节卡 (`heroUnderlineMode` / `mode: "flash_stamp"` 2-3s 快切章标) | 章节开场、极速章标、核心暴论、终章总结 |
| ② | `persona_quote` | 圆头像 + 身份胶囊 + 原话金句卡 | 原作者/创始人背书、名言引入 (如 Karpathy) |
| ③ | `dot_matrix_stat` | 100/200 格比例点阵高亮 + 巨型等宽数字 | 反常识百分比、幸存率、悬殊比例冲击 |
| ④ | `flow_3node` | SVG 路径生长 2–4 节点横向机制流 | 业务转化漏斗、三步核心链路、输入到输出 |
| ⑤ | `matrix_compare` | 2–3 列红/绿/琥珀语义对比矩阵 (`itemFocus` 行级聚光) | 竞品优劣对比、新旧方案对照、差评与解法 |
| ⑥ | `focus_hud_demo` | 景深虚化背景卡 + 前景确认 HUD (`blur_handoff` / `blur_strikethrough`) | 开场痛点钩子、一键拦截开关、虚化报错交由 AI 修复 |
| ⑦ | `live_web_showcase` | **默认满屏 `1920×1080` 无框直出 (`full_bleed`)** + 浮层取证卡（仅 `mode: "framed"` 回退旧小窗） | 官网/定价实录、60fps 16:9 网页录屏、HyperFrames 全屏视频 |
| ⑧ | `terminal_code_live` | 极简终端/代码逐行生长 (`bullet`/`tree`/`input` + `circleWord`) | 真实 CLI 命令流、源码关键行圈重点 |
| ⑨ | `ranked_bars` | 动态水平进度条 / 成本跑分排行 | Token/算力成本对比、跑分权重榜、延迟对比 |
| ⑩ | `evidence_clip` | 暖白纸感文献/条款剪报 + 荧光笔逐条高亮 | 论文摘要、隐私条款底牌、README 铁证 |
| ⑪ | `skill_editor_spotlight` | 源码/Prompt 逐行打字 + 聚光白话翻译卡 (`lint_cleanup` 排雷模式) | `SKILL.md`/配置文件拆解、烂代码清理与死循环排障 |
| ⑫ | `stack_slice_builder` | 并排模块化容器垂直切片积木堆叠 | 垂直功能切片 (Vertical Slice)、分层架构演进 |
| ⑬ | `traffic_gate_box` | 不变量规则锁卡 + 红绿灯校验门禁 | 安全准入守卫、硬上限熔断、合规红绿灯 |
| ⑭ | `deep_module_box` | 极简窄接口大门封装复杂内部实现 | 深模块 (Deep Module / Facade) 架构哲学 |
| ⑮ | `split_tree_chat_dispatch` | 左树居中生长左移 + 右侧跨模块派工流 | 共享目录树 (`specs/dist`) + 多 Agent 交接协同 |
| ⑯ | `annotated_ui_tour` | 三栏界面暗化聚光移动 + `① ② ③` 导览 (`heroValue` / `countdownSec`) | 30 秒看懂软件左中右分区、核心指标海报导览 |
| ⑰ | `org_tree_radiate` | 无碰撞椭圆星型耦合放射导图 | 牵一发而动全身的高耦合爆炸半径、组织派发 |
| ⑱ | `pipeline_timeline_flow` | 多步流水线「错误多米诺骨牌传染」画布 | 上游小错沿流水线逐级放大崩溃 |
| ⑲ | `defense_boundary_flow` | 两扇圆拱门 (`two_arches`) 或 参数化信任边界 (`trust_boundary`) | 双重防线过滤、内外网/沙盒信任边界隔离 |
| ⑳ | `row_permission_table` | 横向行级角色权限矩阵 (`✓ 可以碰` / `✗ 不能碰`) | Agent/角色读写权限边界、能力白名单表 |
| ㉑ | `acronym_token_slot` | 完形填空猜词概率联动 或 缩写逐字母展开 | LLM 下一个词概率预测、技术缩写词源拆解 |
| ㉒ | `metaphor_canvas` | 神经网络权重参数旋钮微调阵列 | 模型超参数微调、多维权重平衡隐喻 |
| ㉓ | `before_after_transformer` | 反面做法划除 ➔ 翡翠绿解法 + 底部数值收敛压缩 (`128 -> 3`) | 常见笨办法 vs 降维打击解法与数量级压缩 |
| ㉔ | `synergy_puzzle_pair` | 双拼图咬合锁定 (`n_piece_mismatch` 接口错位 / `bundler_funnel` 打包漏斗) | 模块强强互补、单测全过但集成错位、碎片打包 |
| ㉕ | `multi_perspective_ring` | 左屏观点聚光降噪 + 右侧多视角环形联动 | 产品/工程/商业/风控多角色会诊抓盲点 |
| ㉖ | `convergent_hub_bus` | 上排多端独立入口 ➔ 底层单一共享底座汇聚 | 多端套壳共用同一中台/数据库/记忆总线 |
| ㉗ | `arc_gauge_audit` | 240° 双圆弧反差表盘 / 极速核验清单 / `threshold_tripwire` 红线熔断 | 读宽写严反差 (`88% vs 15%`)、低于及格线自动退货 |
| ㉘ | `idle_waste_vs_event_wake` | 周期轮询空转损耗条 vs 休眠零消耗事件秒醒 | Cron 轮询烧钱 vs Webhook/事件驱动按需唤醒 |
| ㉙ | `binary_decision_tree` | 顶部设问 ➔ 正交二分法决策树与代价提示条 | 什么时候选 A 什么时候选 B 的一刀切判断标准 |
| ㉚ | `spotlight_window_tour` | **默认满屏 `full_bleed_evidence` 推镜** / `dual_phone_compare` 双竖屏真机对照（仅 `treeItems` 或 `mode: "framed"` 用暗窗） | 网页/App 满屏实盘取证、双竖屏真机 UI 对比、目录树定位 |
| ㉛ | `vignette_metaphor_stage` | 径向暗角羽化隐喻剧场 或 双栏矢量对照台 | 具象视觉比喻金句锚点 (如本机过载 vs 云端安稳) |
| ㉜ | `surface_vs_background_iceberg` | 表象极简 3 步 ➔ 水下展开庞大自动机制冰山 | 表面一键傻瓜操作、底层默默跑完整套脏活 |
| ㉝ | `git_branch_merge_graph` | 主干保护锁 · 分支分叉 · 栅栏校验合并图 | Git 分支隔离开发、PR 门禁拦截与无损合入主线 |
| ㉞ | `pr_checks_gate_card` | 多重检查转圈 ➔ 逐项绿勾 ➔ 解锁核心按钮 | CI/CD 自动化验收清单全绿后放行 |
| ㉟ | `slot_validation_and_stopwatch` | 槽位类型塞错报红 / `NaN` 污染 / 秒表免开站静态扫描 | 类型检查拦截脏数据、毫秒级静态 Lint 完胜人工点测 |
| ㊱ | `autonomous_bot_ui_tester` | 验收规范清单 + 自主游标点按仿真窗 + `REC` 录影盖章 | AI Agent / Playwright 像真人进界面自动点测验收 |
| ㊲ | `env_isolation_compare` | 本机残留缓存假阳性 vs 纯净云端容器抓漏对比 | “我电脑上明明能跑” vs 干净隔离环境真实复现 |
| ㊳ | `swiss_cheese_defense_layers` | 瑞士奶酪四层孔洞防线 + 理想直线 vs 真实混乱轨迹 | 单靠静态关卡拦不住未知边缘漏洞、多层纵深防御 |
| ㊴ | `regression_loop_stage` | `修好 A ⇄ 壞了 B` 双态死循环 + 矢量打地鼠舞台 | 缺乏回归测试导致改东坏西的打地鼠死循环 |
| ㊵ | `dual_track_pipeline_race` | 上轨人工卡点等待 vs 下轨全自动闪电直达竞速 | 半自动人工审批瓶颈 vs 端到端零接触自动化 |

---

## 3. Clause-Synchronized Smooth Focus & Motion Hygiene (`scene.data`)

1. **Explicit Clause-to-Element Mapping (`clauseFocus`)**:
   - Supported on `flow_3node`, `matrix_compare`, `terminal_code_live`, `ranked_bars`, `evidence_clip`, and `skill_editor_spotlight`.
   - Pass `"clauseFocus": [0, 1, 2, -1]` (one integer per clause) whenever `clauses.length !== items.length`: `0..N-1` spotlights that item; `-1` keeps balanced overview visibility.
2. **Row-Level Focus in `matrix_compare` (`itemFocus`)**:
   - Optional `"itemFocus": [-1, 0, 1, 0, 1]` paired with `clauseFocus` highlights a specific row inside the active column on each spoken beat.
3. **`evidence_clip` Title Intro Beat**:
   - When `clauses.length === excerpts.length + 1` (and `clauseFocus` is omitted), Clause `0` shows the header overview (`focusedIdx = -1`), and Clauses `1..N` highlight Excerpts `0..N-1` one by one.
4. **Proportional `dot_matrix_stat` Ratios**:
   - Match `highlightDots` proportionally to `totalDots` and the spoken percentage (e.g. `"88%"` with `"totalDots": 200` -> `"highlightDots": 176`).
5. **Compact `focus_hud_demo` Buttons**:
   - Keep `primaryAction`, `clickedLabel`, and `secondaryAction` `<= 6` CJK chars (`<= 14` ASCII chars) so buttons never wrap.
