# 5 Content Archetypes & 3–15 Minute Long-Form Director Guide

## 1. Archetype Routing Matrix (5 Video Genres)

| Archetype ID | Use Case | Scene Mix (Live : Diagram : Breathing) | Signature Sequence Pattern |
| :--- | :--- | :---: | :--- |
| **`teardown`** | 海外 SaaS / 独立开发商业拆解 | `30% : 40% : 30%` | `focus_hud_demo` (痛点钩子) &rarr; `live_web_showcase` (官网/定价实录) &rarr; `evidence_clip` (条款底牌) &rarr; `flow_3node` / `row_permission_table` &rarr; `matrix_compare` (竞品与差评) &rarr; `chapter_card` (微创新结论) |
| **`yt-explainer`** | YouTube 深度演讲 / 外文长视频精讲 | `20% : 50% : 30%` | `persona_quote` (原作者+暴论) &rarr; `dot_matrix_stat` (反常识数据) &rarr; `acronym_token_slot` (猜词/缩写展开) &rarr; `metaphor_canvas` (参数阵列) &rarr; `defense_boundary_flow` / `ranked_bars` &rarr; `chapter_card` |
| **`science`** | AI / 编程 / 商业底层原理动画科普 | `15% : 60% : 25%` | `focus_hud_demo` (具象困惑) &rarr; `defense_boundary_flow` (信任边界) &rarr; `row_permission_table` (权限表) &rarr; `pipeline_timeline_flow` (错误传染) &rarr; `skill_editor_spotlight` &rarr; `chapter_card` |
| **`github`** | GitHub 开源项目拆解与跑通实战 | `35% : 40% : 25%` | `chapter_card` (`heroUnderlineMode` 大字钩子) &rarr; `skill_editor_spotlight` (源码/Prompt 拆解) &rarr; `stack_slice_builder` (垂直切片堆叠) &rarr; `deep_module_box` / `org_tree_radiate` &rarr; `pipeline_timeline_flow` |
| **`hands-on`** | 新产品 / 新模型第一时间上手实测 | `50% : 25% : 25%` | `chapter_card` (实测悬念) &rarr; `annotated_ui_tour` (`① ② ③` 分区导览) &rarr; `spotlight_window_tour` (聚光推镜+取证卡) &rarr; `split_tree_chat_dispatch` &rarr; `matrix_compare` |

---

## 2. Scaling to 3–15 Minute Videos (`~345 CPM` Golden Cadence)

- **60–90s Short**: `350 ~ 520` units &rarr; **2 Chapters** (`6 ~ 9` scenes)
- **3–5 Min Mid-Form**: `1,050 ~ 1,750` units &rarr; **4 ~ 6 Chapters** (`45~55s` each, `22 ~ 36` scenes)
- **8–12 Min Deep-Dive**: `2,750 ~ 4,150` units &rarr; **8 ~ 12 Chapters** (`50~60s` each, `50 ~ 75` scenes)

### Mandatory Long-Form Pacing Rules
1. **Diverse Cold Open (`ch1_s1`) + Macro Chapter Reset Every `45~60s`**:
   - Never reuse the same cold-open primitive mechanically; match `ch1_s1` to the sharpest hook (`dot_matrix_stat`, `live_web_showcase`, `evidence_clip`, `persona_quote`, `focus_hud_demo`, or `chapter_card`).
   - Open Chapter 2+ with a high-whitespace `chapter_card`, `persona_quote`, or `evidence_clip` posing a conversational question, paired with `chapter_tail_pause_ms: 600` on the preceding chapter.
2. **Consistent `"chat"` Voice Flow (Zero Per-Clause Preset Ping-Pong)**:
   - Keep `"default_preset": "chat"` consistent across chapters so speaker timbre and pitch stay 100% unified like a real podcast host (`build_video.py` groups contiguous Chinese and normal bilingual clauses into smooth `cut0` passes, verified by whole-group Whisper English checks + per-clause partial-salvage & Layer-4 `"mix"` fallback).
3. **Multi-Clip Capture Pool**:
   - For `5+` minute videos, define `3 ~ 5` distinct `4.5s` entries in `captures[]` targeting different URLs or page sections (Hero, Pricing slider, Docs diagram, GitHub Issues) rather than replaying one clip.

---

## 3. Conversational Scriptwriting & Prosody Checklist

- **Short Breath Clauses (`8 ~ 16` units, median `12`, hard cap `19`)**:
  - End mid-thought continuation clauses with `，` and reserve `。` / `？` for completed thoughts (`build_video.py` injects `~205ms` micro-breaths on commas, `~530ms` resets on periods, and `750~875ms` studio-black suspense pauses on questions / `"但/不过/最关键"` pivots).
- **Zero Throat-Clearing Openers**: Never open with *"大家好，今天我们来聊一聊..."*. Start at `0.0s` with a concrete conflict, counter-intuitive metric, or sharp visual.
- **Rhetorical Questions & Contrast Pivots (`≥ 6%` of clauses)**: Drop short conversational questions (`"问题出在哪？"`, `"为什么差这么多？"`) before unveiling key insights.
- **Mandatory Bilingual Two-Beat Outro Closure (`[Outro Hook Policy]`, enforced by `--lint-only`)**:
  - **Penultimate Beat (Comment Question Hook)**: Close the final scene's takeaway with a sharp, topic-specific binary choice or personal-stakes question ending in `？` / `?`. Split `20+` char Chinese binary questions across 2 short breath clauses (`<= 18` units each, e.g. `"换作是你，你会先花七天做网页验真，"` + `"还是直接写原生 iOS？"`; EN `<= 16` words & `<= 90` chars, e.g. `"Would you validate on the web in seven days, or ship straight to iOS?"`) so subtitles never wrap — strictly ban hollow generic prompts (*"大家怎么看？"*, *"欢迎留言"*, *"What do you think?"*).
  - **Final Beat (Fixed Sign-Off Slogan)**: Immediately follow the question hook with the exact fixed closing clause:
    - **Chinese (`video_project_zh.json` / ZH)**: `"点个关注吧，下个视频见。"` (optional `avatarMood: "hello"` or `"approve"`).
    - **English (`video_project_en.json`)**: `{ "text": "Subscribe, and see you in the next video.", "zh_text": "点个关注吧，下个视频见。" }`.
