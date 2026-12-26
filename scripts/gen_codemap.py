#!/usr/bin/env python3
"""Auto-generate `docs/CODE_MAP.md` — Zero-Exploration Feature, API & Symbol Line-Number Index.

Allows AI agents and developers to jump directly to exact files and line ranges (`StartLine`/`EndLine`)
without running multi-turn `grep` sweeps or reading 1,000-line files.

Usage:
  python scripts/gen_codemap.py           # write/update docs/CODE_MAP.md
  python scripts/gen_codemap.py --check   # exit 1 if docs/CODE_MAP.md is stale
"""

from __future__ import annotations

import argparse
import ast
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
OUT_PATH = REPO_ROOT / "docs" / "CODE_MAP.md"

TS_SYMBOL_RE = re.compile(
    r"^\s*export\s+(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z0-9_]+)"
)
API_ROUTE_RE = re.compile(r'(["\'])(/api/[A-Za-z0-9_./*-]+)\1')

INTENT_ROUTES: list[tuple[str, str, str]] = [
    (
        "【工程库首页 Hub】最近工程卡片 / 16:9封面优先级 / Live Studios / HyperFrames 启停",
        "`runtime/src/review/ProjectHub.tsx`, `runtime/src/review/modals/HubConfirmModals.tsx`",
        "`scripts/vstudio/api/workspace_routes.py`, `scripts/vstudio/project_discovery.py`, `scripts/vstudio/hyperframes_manager.py`",
    ),
    (
        "【导出弹窗】分辨率与帧率预设 / CRF / 硬件编码 / 临时覆盖 BGM 或字幕",
        "`runtime/src/review/modals/ExportModal.tsx`, `runtime/src/review/api/client.ts` (`jobsApi`)",
        "`scripts/vstudio/api/jobs_routes.py`, `scripts/vstudio/workspace_jobs.py` (`build_job_command`), `scripts/vstudio/exporter.py`",
    ),
    (
        "【后台任务抽屉 & 进度流】SSE 实时日志 / 停止任务组 / Finder 定位",
        "`runtime/src/review/modals/JobsDrawer.tsx`, `runtime/src/review/useDesktopWorkspace.ts`",
        "`scripts/vstudio/api/jobs_routes.py` (`serve_sse_job`), `scripts/vstudio/workspace_jobs.py` (`JobManager`)",
    ),
    (
        "【审片播控 & 循环模式】全片/变更/分镜视图切换 / 单幕单句循环 / 帧步进",
        "`runtime/src/review/hooks/useReviewPlaybackAndLoop.ts`, `runtime/src/review/ReviewTransportBar.tsx`",
        "—",
    ),
    (
        "【快捷键 & macOS 菜单】Space/J/K/L/Shift+M/⌘1~4 / 快捷键速查弹窗",
        "`runtime/src/review/hooks/useReviewKeyboardAndMenu.ts`, `runtime/src/review/modals/ReviewConfirmAndHelpModals.tsx`",
        "`desktop/src/macMenu.ts`, `desktop/src/main.ts`",
    ),
    (
        "【审片筛选 & 自动滚屏 & 波形态势条】英文句/注音差/未验收筛选 / 波形悬停标记",
        "`runtime/src/review/hooks/useReviewFiltersAndScroll.ts`, `runtime/src/review/ReviewFilterBar.tsx`, `runtime/src/review/WaveformScrubBar.tsx`",
        "—",
    ),
    (
        "【审片批注 & 复制给 Agent】批注自动保存 / 清空确认 / Agent 指令生成",
        "`runtime/src/review/hooks/useReviewNotesController.ts`, `runtime/src/review/useNotesAutosave.ts`, `runtime/src/review/ReviewBasket.tsx`",
        "`scripts/vstudio/api/editor_and_review_routes.py` (`/api/notes`)",
    ),
    (
        "【高级微剪面板 (⌘\\)】逐句改词 / 撤销重做 / 脏句重配音 / 素材拖拽替换",
        "`runtime/src/review/MicroEditPanel.tsx`, `runtime/src/review/api/client.ts` (`editorApi`)",
        "`scripts/vstudio/api/editor_and_review_routes.py`, `scripts/vstudio/project_editor.py` (`apply_project_patch`)",
    ),
    (
        "【BGM 工作台】曲库试听 / 多段章节接力 / 自动人声闪避 / 热混音刷新",
        "`runtime/src/review/BgmStudioPanel.tsx`, `runtime/src/review/api/client.ts` (`mediaAndOverlayApi`)",
        "`scripts/vstudio/bgm_library.py`, `scripts/vstudio/bgm_segments.py`, `scripts/vstudio/audio_fx.py`",
    ),
    (
        "【画布叠加层】PNGTuber 小熊 IP / 右下角声纹波纹 / 双语审片字幕胶囊",
        "`runtime/src/review/useCanvasOverlayToggles.ts`, `runtime/src/core/AvatarOverlay.tsx`, `runtime/src/core/VoiceWaveformHud.tsx`, `runtime/src/core/reviewHud.tsx`",
        "`scripts/vstudio/avatar.py`, `scripts/vstudio/project_editor.py` (`set_project_avatar_visibility`)",
    ),
    (
        "【NLE 8轨时间线】模型构建 / 标尺刻度与磁吸 / 轨道画布 / 属性检查器 / 素材池",
        "`runtime/src/review/timeline/{nleBuilder,nleSceneExtractor,nleRulerAndSnap,nleSfxAndText,nleBgmModel,nleTypes}.ts`, `TimelineStudioPage.tsx`, `TimelineMultiTrack.tsx`, `TimelineClipInspector.tsx`, `TimelineMediaPool.tsx`",
        "—",
    ),
    (
        "【40 视觉原语 Primitive & Schema】新增或修改组件 / 子模式分发 / Schema 单源同步",
        "`runtime/src/primitives/*.tsx`, `runtime/src/primitives/registry.ts`, `runtime/src/core/schemas.ts`",
        "运行 `node runtime/scripts/export-primitives-schema.mjs` 自动同步 `resources/primitives_schema.json` → `scripts/vstudio/schema_validator.py`",
    ),
    (
        "【TTS 配音 / 中英混排正则 / 强制对齐 / 音频质检】",
        "—",
        "`scripts/vstudio/{tts_synth,text_norm,en_num_norm,audio_guards,mlx_audio_daemon,voice_registry,chapter_builders}.py`",
    ),
    (
        "【Electron 桌面壳 & 离线打包】Finder PATH 解析 / vstudio:// 唤醒 / Apple Silicon 签名",
        "`desktop/src/{main,preload,engineResolver,macMenu}.ts`, `desktop/scripts/*.mjs`",
        "`scripts/vstudio/studio_daemon.py`, `scripts/vstudio/config.py`",
    ),
]


def _extract_ts_symbols(path: Path) -> tuple[int, list[str]]:
    lines = path.read_text(encoding="utf-8").splitlines()
    syms: list[str] = []
    for idx, line in enumerate(lines, 1):
        m = TS_SYMBOL_RE.match(line)
        if m:
            syms.append(f"{m.group(1)}@L{idx}")
    return len(lines), syms


def _extract_py_symbols(path: Path) -> tuple[int, list[str]]:
    src = path.read_text(encoding="utf-8")
    lines = src.splitlines()
    tree = ast.parse(src, filename=str(path))
    syms: list[str] = []
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            if not node.name.startswith("_") or node.name in {"_WorkspaceHTTPServer"}:
                syms.append(f"{node.name}@L{node.lineno}")
    return len(lines), syms


def _extract_api_routes() -> list[tuple[str, str, int]]:
    route_files = [
        REPO_ROOT / "scripts/vstudio/workspace_server.py",
        *sorted((REPO_ROOT / "scripts/vstudio/api").glob("*.py")),
        REPO_ROOT / "scripts/vstudio/bgm_library.py",
        REPO_ROOT / "scripts/vstudio/hyperframes_manager.py",
    ]
    seen: set[tuple[str, str]] = set()
    routes: list[tuple[str, str, int]] = []
    for fp in route_files:
        if not fp.is_file():
            continue
        rel = fp.relative_to(REPO_ROOT).as_posix()
        for idx, line in enumerate(fp.read_text(encoding="utf-8").splitlines(), 1):
            for _, r in API_ROUTE_RE.findall(line):
                key = (r, rel)
                if key not in seen:
                    seen.add(key)
                    routes.append((r, rel, idx))
    return sorted(routes, key=lambda x: (x[0], x[1], x[2]))


def build_codemap_markdown() -> str:
    out: list[str] = [
        "# Video Studio — Zero-Exploration Code & Symbol Map",
        "",
        "> Auto-generated by `python scripts/gen_codemap.py`. **Do not hand-edit.**",
        "> Workflow: locate target file + `@L<line>` anchor below, then call `read_file` with `StartLine`/`EndLine` (~120 lines) instead of reading whole files.",
        "",
        "## 1. Feature Intent → Modification Anchors",
        "",
        "| Feature / Iteration Intent | Frontend / Electron Anchors | Python Backend / Sync Anchors |",
        "| :--- | :--- | :--- |",
    ]
    for intent, fe, be in INTENT_ROUTES:
        out.append(f"| {intent} | {fe} | {be} |")

    out.extend([
        "",
        "## 2. Backend HTTP / SSE API Route Index",
        "",
    ])
    for route, rel, lineno in _extract_api_routes():
        out.append(f"- `{route}` → `{rel}:L{lineno}`")

    sections: list[tuple[str, list[Path], bool]] = [
        (
            "3. Frontend Review, Modals, Hooks, API & NLE (`runtime/src/review/`)",
            sorted((REPO_ROOT / "runtime/src/review").rglob("*.ts*")),
            False,
        ),
        (
            "4. Remotion Video Canvas, Core & 40 Primitives (`runtime/src/`)",
            [
                REPO_ROOT / "runtime/src/Root.tsx",
                REPO_ROOT / "runtime/src/StudioVideo.tsx",
                *sorted((REPO_ROOT / "runtime/src/core").glob("*.ts*")),
                *sorted((REPO_ROOT / "runtime/src/primitives").glob("*.ts*")),
                *sorted((REPO_ROOT / "runtime/src/theme").glob("*.ts*")),
            ],
            False,
        ),
        (
            "5. Electron macOS Shell (`desktop/src/`)",
            sorted((REPO_ROOT / "desktop/src").glob("*.ts")),
            False,
        ),
        (
            "6. Python Engine & Workspace Daemon (`scripts/vstudio/`)",
            [
                *sorted((REPO_ROOT / "scripts/vstudio").glob("*.py")),
                *sorted((REPO_ROOT / "scripts/vstudio/api").glob("*.py")),
            ],
            True,
        ),
    ]

    for title, files, is_py in sections:
        out.extend(["", f"## {title}", ""])
        for fp in files:
            if not fp.is_file() or fp.name.endswith(".d.ts"):
                continue
            rel = fp.relative_to(REPO_ROOT).as_posix()
            total_lines, syms = _extract_py_symbols(fp) if is_py else _extract_ts_symbols(fp)
            sym_str = ", ".join(syms[:18]) + (f", ... (+{len(syms) - 18})" if len(syms) > 18 else "")
            if sym_str:
                out.append(f"- `{rel}` ({total_lines}L): {sym_str}")
            else:
                out.append(f"- `{rel}` ({total_lines}L)")

    out.extend([
        "",
        "## 7. Targeted Verification Suites (Zero Log Noise)",
        "",
        "- **All architectural & UI contracts (<0.4s)**: `python scripts/check_contracts.py`",
        "- **Frontend targeted suite (<260ms)**: `node runtime/scripts/run-tests.mjs --suite=nle --quiet` (`primitives` | `review` | `browser` | `nle`)",
        "- **Python targeted module**: `<python_bin> scripts/run_tests_quiet.py test_desktop_workspace`",
        "",
    ])
    return "\n".join(out)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generate or verify docs/CODE_MAP.md")
    parser.add_argument("--check", action="store_true", help="Verify docs/CODE_MAP.md is up to date without writing")
    parser.add_argument("--quiet", action="store_true", help="Suppress output when up to date")
    args = parser.parse_args(argv)

    rendered = build_codemap_markdown()
    existing = OUT_PATH.read_text(encoding="utf-8") if OUT_PATH.is_file() else ""

    if args.check:
        if existing != rendered:
            print("docs/CODE_MAP.md is stale. Run: python scripts/gen_codemap.py", file=sys.stderr)
            return 1
        if not args.quiet:
            print(f"OK · docs/CODE_MAP.md is up to date ({len(rendered.splitlines())} lines)")
        return 0

    if existing != rendered:
        OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        OUT_PATH.write_text(rendered, encoding="utf-8")
        if not args.quiet:
            print(f"Updated docs/CODE_MAP.md ({len(rendered.splitlines())} lines)")
    elif not args.quiet:
        print(f"docs/CODE_MAP.md already up to date ({len(rendered.splitlines())} lines)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
