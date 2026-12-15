---
description: Engineering, Vercel monochrome UI, packaging, and QA guardrails for developing Video Studio.app in this repository.
---

# Video Studio.app Development Guidelines

When modifying the macOS desktop app (`Video Studio.app`), follow these rules strictly:

## 1. Repository Map
- **Review & Hub UI (`runtime/src/review/`)**: `ProjectHub.tsx`, `ReviewApp.tsx`, `ReviewTopbar.tsx`, `LowerTimelineDeck.tsx`, `WaveformScrubBar.tsx`, `ReviewControls.tsx`, `ExportAndJobsModal.tsx` (`ExportModal`, `JobsDrawer`, `CacheCleanModal`, `RemoveRecentModal`, `PreviewRebuildBanner`), `MicroEditPanel.tsx`, `Icons.tsx`, `reviewStyles.ts`, `desktopStyles.ts`, `desktopBridge.ts`, `useDesktopWorkspace.ts`, `useNotesAutosave.ts`, and `timeline/` (`TimelineStudioPage.tsx`, `TimelineMultiTrack.tsx`, `TimelineClipInspector.tsx`, `TimelineMediaPool.tsx`, `nleModel.ts`, `timelineStudioStyles.ts`).
- **Electron Shell (`desktop/`)**: `desktop/src/{main.ts,preload.ts,macMenu.ts,engineResolver.ts}`, `desktop/scripts/{write-engine-hint.mjs,sign-adhoc-mac.mjs,generate-icon.mjs}`.
- **Workspace Daemon (`scripts/vstudio/`)**: `workspace_server.py`, `workspace_jobs.py`, `project_discovery.py`, `project_editor.py`, `studio_daemon.py`, `config.py`.

## 2. UI & Product Guardrails
- **Vercel / Geist Pure Monochrome Chrome**: Use pure CSS tokens (`#000000` canvas, `#0A0A0A` cards, `#111111` hover, `1px solid #222222` borders, `#EDEDED` text, `#888888` muted). Keep **one** pure-white (`#FFFFFF` bg / `#000000` text) primary CTA per region (Topbar `导出`, Basket `复制给 Agent`, Hub `打开工程`), with subtle green/red strictly for status/danger semantics. **NLE Track Exception**: inside `timeline/`'s 8-track lanes (`M`, `T1`, `V3`, `V2`, `V1`, `A1`, `A2`, `A3`), semantic NLE clip/track-accent colors are permitted for track legibility while all surrounding outer chrome (topbar, media pool, monitor, inspector, toolbar, ruler) stays strictly pure monochrome Geist tokens.
- **Icons & Canvas Boundary**: Zero external UI frameworks (no Tailwind/shadcn/MUI) and zero UI emojis — use 1.5px monochrome SVGs in `runtime/src/review/Icons.tsx`. Never alter the 16:9 Remotion video canvas palette (`Warm Matte Editorial`).
- **Director Screening Room Safety**: Keep the Workbench strictly read-only by default (Review + Notes + `复制给 Agent`); keep Micro-Edit hidden behind macOS menu `视图 → 高级微剪面板 (⌘\)`. Every destructive or list-removing action (`清缓存`, `×` 移出最近工程, etc.) requires a monochrome two-step confirmation modal (`Esc` cancels) explaining local files are preserved.
- **Layout Invariants**: Project Hub renders Recent Projects (16:9 cover priority + full path) **above** Agent Live Studios. Maintain clip-free two-column layout and pinned `.vs-modal-footer` down to `1080×700` minimum window size (single-column collapse `<= 920px`).

## 3. Architecture & Runtime Invariants
- Keep every `scripts/vstudio/*.py` file `< 850` lines and `runtime/src/review/ReviewApp.tsx` `< 1650` lines.
- **Zero hardcoded personal paths** (no `/Users/...`) in any tracked source file.
- Preserve Finder/Dock stripped-`PATH` Node resolution (`fnm`/`nvm`/`volta`/`mise`/`homebrew` in `desktop/src/engineResolver.ts` & `scripts/vstudio/config.py`), POSIX process-group cancellation (`start_new_session=True` + `os.killpg` in `workspace_jobs.py`), `--parent-pid` watchdog in `workspace_server.py`, and zero-port `prefer_desktop_app` `vstudio://` handoff in `studio_daemon.py`.

## 4. Build, Sign & Verification Workflow
Run only the tier(s) matching the files changed:
1. **UI-only (`runtime/src/review/*`)** — `/Applications/Video Studio.app` hot-loads `runtime/.vstudio_review_dist/review_app.js` on `⌘R`:
   ```bash
   node runtime/node_modules/typescript/bin/tsc -p runtime/tsconfig.json --noEmit
   node runtime/scripts/build-review-app.mjs --force
   node runtime/scripts/run-tests.mjs
   ```
2. **Electron shell (`desktop/src/*` or packaging)** — repackage offline, ad-hoc sign for Apple Silicon, and reinstall:
   ```bash
   cd desktop
   ./node_modules/.bin/tsc -p tsconfig.json
   node scripts/write-engine-hint.mjs
   ./node_modules/.bin/electron-builder --mac dir -c.electronDist=node_modules/electron/dist
   node scripts/sign-adhoc-mac.mjs
   rm -rf "/Applications/Video Studio.app" && ditto "release/mac-arm64/Video Studio.app" "/Applications/Video Studio.app"
   codesign --verify --deep --strict "/Applications/Video Studio.app"
   /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "/Applications/Video Studio.app"
   ```
3. **Python backend (`scripts/vstudio/*`)**: Run `python -m unittest discover -s tests -v` (using `python_bin` from `.vstudio.local.json`) and restart `Video Studio.app` (`⌘Q`).
4. **E2E & Visual QA**: Drive `/Applications/Video Studio.app` via Playwright `_electron` with isolated `--user-data-dir`, `VSTUDIO_DESKTOP_STATE`, and Finder `PATH=/usr/bin:/bin:/usr/sbin:/sbin`; inspect screenshots at `1440×900` and `1080×700` via `read_file`.
