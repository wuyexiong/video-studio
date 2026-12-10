# Video Studio.app (macOS Desktop Shell)

Isolated Electron (Chromium) macOS desktop app for [`video-studio`](../README.md).  
Keeps `runtime/node_modules` 100% Electron-free for CLI / headless / Agent Skill users while giving macOS creators a native review & millisecond micro-editing workbench.

## Features (M1 + M2)
- **Project Hub**: Open any folder (`⌘O`), drag-and-drop project folders or `video_project.json`, recent projects library, EN / ZH dual-edition one-click switcher, and live Agent preview discovery.
- **Native macOS Studio**: Integrated `hiddenInset` titlebar, macOS menu bar & keyboard shortcuts (`Space`, `J/K/L`, `[/]`, `←/→`, `⌘Z`, `⌘E`), Finder integration, and native export completion notifications.
- **Millisecond WYSIWYG Micro-Editing**: Edit `scene.data` with live 6-8-12 CJK character counters, edit `display_text` / `zh_text` without re-running TTS, adjust `avatar` / `avatarMood`, toggle `disabled` scenes, tune `pause_ms`, drag-and-drop local image/video assets into `./assets/`, persistent 50-step Undo/Redo, and external Agent change detection.
- **Managed Build & Export**: Run `--dry-preview`, `--preview` (incremental cache re-synth), `1080p30`, `4K60`, or instant `.srt` export right inside the app with live SSE progress and logs.

## Quick Start

```bash
cd desktop
npm install

# Run in development mode
npm run dev

# Build unsigned macOS arm64 Video Studio.app -> desktop/release/mac-arm64/Video Studio.app
npm run build:app

# Build distributable .dmg
npm run build:dmg
```

## Optional CLI Integration
After copying `Video Studio.app` to `/Applications/`, you can add `"prefer_desktop_app": true` in `.vstudio.local.json` (or `~/.config/video-studio/config.json`) so `build_video.py --preview` automatically focuses `Video Studio.app` via `vstudio://open?...` instead of opening a browser tab.
