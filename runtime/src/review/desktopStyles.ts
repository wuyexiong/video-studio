export const DESKTOP_EXTRA_STYLES = `
/* macOS Native Titlebar Drag Region & Traffic Lights Inset */
.vs-macos-inset .rv-topbar {
  padding-left: 78px;
  -webkit-app-region: drag;
}
.vs-macos-inset .rv-topbar button,
.vs-macos-inset .rv-topbar input,
.vs-macos-inset .rv-topbar select,
.vs-macos-inset .rv-topbar .rv-mode-tabs,
.vs-macos-inset .rv-topbar .rv-sub-group,
.vs-macos-inset .rv-topbar .vs-edition-pills {
  -webkit-app-region: no-drag;
}

/* Edition Switcher Pills (Unified Geist Segmented Control) */
.vs-edition-pills {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  background: #0A0A0A;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 2px;
  flex-shrink: 0;
}
.vs-ed-pill {
  border: 0;
  background: transparent;
  color: var(--muted);
  padding: 2.5px 7px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  font-family: "SF Mono", Menlo, monospace;
  transition: all 0.12s ease;
}
.vs-ed-pill:hover { color: #FFFFFF; background: #141414; }
.vs-ed-pill.active {
  background: var(--active-bg);
  color: #FFFFFF;
  font-weight: 700;
  box-shadow: inset 0 0 0 1px var(--active-border);
}

/* Project Hub (Vercel Monochrome Dashboard) */
.vs-hub {
  height: 100vh;
  width: 100vw;
  display: flex;
  flex-direction: column;
  background: #000000;
  color: var(--text);
}
.vs-hub-topbar {
  height: 50px;
  flex: 0 0 auto;
  background: #000000;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 20px;
  -webkit-app-region: drag;
}
.vs-macos-inset .vs-hub-topbar { padding-left: 84px; }
.vs-hub-topbar button, .vs-hub-topbar input { -webkit-app-region: no-drag; }
.vs-hub-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 24px 28px 36px;
  max-width: 1560px;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.vs-dropzone {
  border: 1px dashed #2E2E2E;
  background: #080808;
  border-radius: 10px;
  padding: 20px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  transition: border-color 0.14s ease, background 0.14s ease;
}
.vs-dropzone:hover { border-color: #444444; background: #0C0C0C; }
.vs-dropzone.dragging {
  border-color: #FFFFFF;
  background: #121212;
  box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.1);
}
.vs-hub-section-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--muted);
  letter-spacing: 0.03em;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.vs-hub-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
@media (max-width: 1359px) {
  .vs-hub-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 900px) {
  .vs-hub-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 600px) {
  .vs-hub-grid {
    grid-template-columns: 1fr;
  }
}
.vs-proj-card {
  background: #0A0A0A;
  border: 1px solid #222222;
  border-radius: 10px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  transition: border-color 0.14s ease, background 0.14s ease;
  cursor: pointer;
}
.vs-proj-card:hover {
  border-color: #4A4A4A;
  background: #0F0F0F;
}
.vs-proj-thumb {
  width: 100%;
  aspect-ratio: 16 / 9;
  background: #050505;
  border-bottom: 1px solid #1E1E1E;
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}
.vs-proj-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.96;
}
.vs-thumb-badge {
  position: absolute;
  top: 8px;
  right: 8px;
  padding: 2px 8px;
  border-radius: 5px;
  font-size: 10.5px;
  font-weight: 600;
  background: rgba(0, 0, 0, 0.82);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #EDEDED;
  backdrop-filter: blur(6px);
}
.vs-thumb-badge.cover {
  background: rgba(255, 255, 255, 0.92);
  color: #000000;
  border-color: #FFFFFF;
}
.vs-proj-thumb-fallback {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  color: #555555;
  font-size: 12px;
  font-weight: 500;
}
.vs-proj-card-body {
  flex: 1 1 auto;
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.vs-proj-title {
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  letter-spacing: -0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vs-proj-path {
  font-size: 10.5px;
  color: #8E8E8E;
  font-family: "SF Mono", Menlo, monospace;
  white-space: normal;
  word-break: break-all;
  line-height: 1.42;
  background: #050505;
  border: 1px solid #1C1C1C;
  border-radius: 6px;
  padding: 4px 7px;
  transition: border-color 0.12s ease, color 0.12s ease;
}
.vs-proj-path:hover {
  border-color: #363636;
  color: #CCCCCC;
}
.vs-live-path {
  font-size: 11px;
  color: #7A7A7A;
  font-family: "SF Mono", Menlo, monospace;
  white-space: normal;
  word-break: break-all;
  line-height: 1.38;
}
.vs-ed-row { display: flex; flex-wrap: wrap; gap: 5px; }
.vs-ed-chip {
  border: 1px solid #2A2A2A;
  background: #111111;
  color: #D4D4D4;
  border-radius: 6px;
  padding: 3.5px 7px;
  font-size: 10.5px;
  font-weight: 500;
  font-family: "SF Mono", Menlo, monospace;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  transition: all 0.12s ease;
}
.vs-ed-chip:hover { border-color: #FFFFFF; color: #FFFFFF; background: #1A1A1A; }
.vs-hf-card-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.vs-hf-chip {
  display: inline-flex;
  align-items: stretch;
  border: 1px solid #242424;
  background: #080808;
  border-radius: 6px;
  overflow: hidden;
  max-width: 100%;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.vs-hf-chip.running {
  border-color: rgba(70, 167, 88, 0.34);
  background: rgba(70, 167, 88, 0.06);
}
.vs-hf-chip:hover {
  border-color: #444444;
}
.vs-hf-chip.running:hover {
  border-color: rgba(70, 167, 88, 0.6);
}
.vs-hf-chip-main {
  border: 0;
  background: transparent;
  color: #BDBDBD;
  padding: 3px 6px;
  font-size: 10px;
  font-weight: 500;
  font-family: "SF Mono", Menlo, monospace;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  min-width: 0;
}
.vs-hf-chip-main:hover:not(:disabled) {
  color: #FFFFFF;
}
.vs-hf-chip-main:disabled {
  opacity: 0.55;
  cursor: wait;
}
.vs-hf-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 120px;
}
.vs-hf-port {
  color: var(--emerald-text);
  font-weight: 600;
  flex-shrink: 0;
}
.vs-hf-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #555555;
  flex-shrink: 0;
}
.vs-hf-dot.running {
  background: var(--emerald);
}
.vs-hf-chip-act {
  border: 0;
  border-left: 1px solid #222222;
  background: transparent;
  color: #888888;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.vs-hf-chip-act.stop {
  color: var(--coral-text);
}
.vs-hf-chip-act.stop:hover:not(:disabled) {
  background: var(--coral-soft);
}
.vs-hf-chip-act.start:hover:not(:disabled) {
  background: #1A1A1A;
  color: #FFFFFF;
}
.vs-hf-chip-act:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.vs-hf-stat-pill {
  font-size: 10.5px;
  font-weight: 500;
  color: #A0A0A0;
  background: #0A0A0A;
  border: 1px solid #222222;
  border-radius: 999px;
  padding: 1.5px 8px;
  font-family: "SF Mono", Menlo, monospace;
  font-variant-numeric: tabular-nums;
}
.vs-proj-footer {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid #1C1C1C;
  font-size: 11px;
  color: #666666;
  font-family: "SF Mono", Menlo, monospace;
}

/* Advanced Micro-Edit Inspector Panel */
.vs-me-wrap {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  background: #050505;
}
.vs-me-toolbar {
  padding: 8px 12px;
  background: #0A0A0A;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.vs-me-scroll {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 12px 12px 24px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.vs-me-banner {
  padding: 8px 10px;
  border-radius: 7px;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.vs-me-banner.amber {
  background: #141414;
  border: 1px solid #3A3A3A;
  color: #EDEDED;
}
.vs-me-banner.coral {
  background: var(--coral-soft);
  border: 1px solid rgba(229, 72, 77, 0.42);
  color: var(--coral-text);
}
.vs-me-card {
  background: #0C0C0C;
  border: 1px solid #222222;
  border-radius: 8px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.vs-me-card-hdr {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: #FFFFFF;
}
.vs-me-field { display: flex; flex-direction: column; gap: 4px; }
.vs-me-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  color: var(--muted);
  font-family: "SF Mono", Menlo, monospace;
}
.vs-budget-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  background: #1A1A1A;
  border: 1px solid #2A2A2A;
  color: #888888;
  font-family: "SF Mono", Menlo, monospace;
}
.vs-budget-pill.ok { color: var(--emerald-text); border-color: rgba(70, 167, 88, 0.35); background: var(--emerald-soft); }
.vs-budget-pill.warn { color: #EDEDED; border-color: #555555; background: #1F1F1F; }
.vs-budget-pill.over { color: var(--coral-text); border-color: rgba(229, 72, 77, 0.4); background: var(--coral-soft); }

.vs-input, .vs-textarea, .vs-select {
  width: 100%;
  background: #000000;
  border: 1px solid #2C2C2C;
  border-radius: 6px;
  color: var(--text);
  padding: 6px 9px;
  font-size: 12.5px;
  font-family: inherit;
  outline: none;
  transition: border-color 0.12s ease;
}
.vs-input:focus, .vs-textarea:focus, .vs-select:focus { border-color: #888888; }
.vs-textarea { resize: vertical; min-height: 54px; line-height: 1.45; }
.vs-textarea.mono { font-family: "SF Mono", Menlo, monospace; font-size: 11.5px; min-height: 92px; }
.vs-media-drop {
  border: 1px dashed #333333;
  background: #050505;
  border-radius: 7px;
  padding: 7px 9px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  color: var(--muted);
}
.vs-media-drop.over { border-color: #FFFFFF; background: #141414; }
.vs-clause-edit-card {
  background: #080808;
  border: 1px solid #222222;
  border-left: 2px solid transparent;
  border-radius: 7px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.vs-clause-edit-card.active { border-left-color: #FFFFFF; background: #101010; }
.vs-clause-edit-card.dirty { border-color: #555555; }

/* Modal & Job Drawer (Vercel Dialog) */
.vs-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.78);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 900;
}
.vs-modal {
  width: 520px;
  max-width: 92vw;
  max-height: 86vh;
  background: #0A0A0A;
  border: 1px solid #2E2E2E;
  border-radius: 12px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.85);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.vs-modal-hdr {
  flex-shrink: 0;
  padding: 13px 18px;
  border-bottom: 1px solid #1F1F1F;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13.5px;
  font-weight: 600;
  color: #FFFFFF;
}
.vs-modal-body {
  flex: 1 1 auto;
  min-height: 0;
  padding: 14px 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.vs-modal-footer {
  flex-shrink: 0;
  padding: 11px 18px 13px;
  border-top: 1px solid #1F1F1F;
  background: #0A0A0A;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.vs-preset-card {
  border: 1px solid #242424;
  background: #0F0F0F;
  border-radius: 8px;
  padding: 11px 13px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.vs-preset-card:hover { border-color: #444444; background: #141414; }
.vs-preset-card.active {
  border-color: #FFFFFF;
  background: #161616;
}
.vs-jobs-drawer {
  position: fixed;
  right: 16px;
  bottom: 16px;
  width: 440px;
  max-width: 92vw;
  max-height: 62vh;
  background: #0A0A0A;
  border: 1px solid #2E2E2E;
  border-radius: 10px;
  box-shadow: 0 20px 56px rgba(0, 0, 0, 0.85);
  display: flex;
  flex-direction: column;
  z-index: 850;
  overflow: hidden;
}
.vs-job-log {
  background: #000000;
  border: 1px solid #1E1E1E;
  border-radius: 6px;
  padding: 8px;
  max-height: 180px;
  overflow-y: auto;
  font-family: "SF Mono", Menlo, monospace;
  font-size: 10.5px;
  line-height: 1.5;
  color: #CCCCCC;
  white-space: pre-wrap;
  word-break: break-all;
}
.vs-prog-bar {
  height: 3px;
  background: #222222;
  border-radius: 999px;
  overflow: hidden;
}
.vs-prog-fill {
  height: 100%;
  background: #FFFFFF;
  transition: width 0.25s ease;
}
.vs-prog-fill.done { background: var(--emerald); }
.vs-prog-fill.error { background: var(--coral); }

/* Monochrome Custom Checkboxes (No Browser Default Blue) */
.vs-modal input[type="checkbox"],
.vs-me-wrap input[type="checkbox"] {
  appearance: none;
  -webkit-appearance: none;
  width: 15px;
  height: 15px;
  border-radius: 4px;
  border: 1px solid #444444;
  background: #000000;
  cursor: pointer;
  display: inline-grid;
  place-content: center;
  flex-shrink: 0;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.vs-modal input[type="checkbox"]:hover,
.vs-me-wrap input[type="checkbox"]:hover {
  border-color: #777777;
}
.vs-modal input[type="checkbox"]:checked,
.vs-me-wrap input[type="checkbox"]:checked {
  background: #FFFFFF;
  border-color: #FFFFFF;
}
.vs-modal input[type="checkbox"]:checked::after,
.vs-me-wrap input[type="checkbox"]:checked::after {
  content: "";
  width: 8px;
  height: 4.5px;
  border-left: 1.8px solid #000000;
  border-bottom: 1.8px solid #000000;
  transform: rotate(-45deg) translateY(-1px);
}

/* Keyboard Shortcuts Reference Modal */
.vs-shortcut-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 560px) {
  .vs-shortcut-grid { grid-template-columns: 1fr; }
}
.vs-shortcut-sec {
  background: #0E0E0E;
  border: 1px solid #202020;
  border-radius: 8px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.vs-shortcut-sec-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  letter-spacing: 0.03em;
  border-bottom: 1px solid #1C1C1C;
  padding-bottom: 5px;
}
.vs-shortcut-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: #D4D4D4;
}
.vs-kbd {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-family: "SF Mono", Menlo, monospace;
  font-size: 10.5px;
  font-weight: 600;
  color: #EDEDED;
  background: #171717;
  border: 1px solid #323232;
  border-bottom-width: 2px;
  border-radius: 4px;
  padding: 1px 6px;
  white-space: nowrap;
}

/* Monochrome BGM Studio Panel Controls */
.vs-bgm-track-list {
  max-height: 168px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-right: 2px;
}
.vs-bgm-track-row {
  background: #070707;
  border: 1px solid #202020;
  border-radius: 6px;
  padding: 6px 8px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.vs-bgm-track-row:hover {
  border-color: #3E3E3E;
  background: #111111;
}
.vs-bgm-track-row.selected {
  border-color: #FFFFFF;
  background: #141414;
}
.vs-bgm-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 4px;
  border-radius: 999px;
  background: #262626;
  outline: none;
  cursor: pointer;
}
.vs-bgm-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #FFFFFF;
  border: 1.5px solid #000000;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.65);
  cursor: pointer;
}
.vs-bgm-scene-chips {
  max-height: 86px;
  overflow-y: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.vs-bgm-scene-chip {
  border: 1px solid #262626;
  background: #070707;
  color: #9A9A9A;
  border-radius: 5px;
  padding: 2.5px 7px;
  font-size: 10.5px;
  font-weight: 500;
  font-family: "SF Mono", Menlo, monospace;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: all 0.12s ease;
}
.vs-bgm-scene-chip:hover:not(:disabled) {
  border-color: #555555;
  color: #FFFFFF;
  background: #141414;
}
.vs-bgm-scene-chip.selected {
  border-color: #FFFFFF;
  background: #1D1D1D;
  color: #FFFFFF;
  font-weight: 600;
}
.vs-bgm-chip-tag {
  font-size: 9.5px;
  padding: 0 3.5px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.12);
  color: #D4D4D4;
}

.vs-bgm-seg-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.vs-bgm-seg-card {
  border: 1px solid #222222;
  border-left: 2px solid #2E2E2E;
  background: #070707;
  border-radius: 7px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.vs-bgm-seg-card:hover {
  border-color: #3A3A3A;
  background: #0D0D0D;
}
.vs-bgm-seg-card.active {
  border-color: #444444;
  border-left-color: #FFFFFF;
  background: #111111;
}
.vs-bgm-seg-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.vs-bgm-seg-badge {
  font-size: 10.5px;
  font-weight: 600;
  font-family: "SF Mono", "Geist Mono", Menlo, monospace;
  padding: 2px 6px;
  border-radius: 4px;
  background: #1A1A1A;
  border: 1px solid #303030;
  color: #EDEDED;
  flex-shrink: 0;
}
.vs-bgm-seg-card.active .vs-bgm-seg-badge {
  background: #FFFFFF;
  border-color: #FFFFFF;
  color: #000000;
}
.vs-bgm-ch-select {
  background: #000000;
  border: 1px solid #2A2A2A;
  color: #EDEDED;
  border-radius: 5px;
  padding: 3px 6px;
  font-size: 11px;
  font-family: "SF Mono", "Geist Mono", Menlo, monospace;
  outline: none;
}
.vs-bgm-ch-select:focus {
  border-color: #666666;
}
.vs-bgm-cov-strip {
  display: flex;
  align-items: stretch;
  gap: 3px;
  width: 100%;
}
.vs-bgm-cov-cell {
  flex: 1 1 0;
  min-width: 0;
  padding: 3px 5px;
  border-radius: 4px;
  border: 1px solid #222222;
  background: #080808;
  color: #666666;
  font-size: 10px;
  font-family: "SF Mono", "Geist Mono", Menlo, monospace;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
  overflow: hidden;
}
.vs-bgm-cov-cell.covered-0 {
  background: #141414;
  border-color: #3D3D3D;
  color: #EDEDED;
}
.vs-bgm-cov-cell.covered-1 {
  background: #1C1C1C;
  border-color: #555555;
  color: #FFFFFF;
}
.vs-bgm-cov-cell.covered-2 {
  background: #111111;
  border-color: #484848;
  color: #D4D4D4;
}
.vs-bgm-cov-cell.overlap {
  border-color: rgba(229, 72, 77, 0.55);
  color: var(--coral-text);
}
.vs-bgm-track-seg-pill {
  font-size: 9.5px;
  font-weight: 600;
  font-family: "SF Mono", "Geist Mono", Menlo, monospace;
  padding: 1px 5px;
  border-radius: 4px;
  background: #FFFFFF;
  color: #000000;
  flex-shrink: 0;
}

@keyframes vsSpin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}
@keyframes vsProgressShimmer {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(260%); }
}
.vs-spin {
  animation: vsSpin 0.72s linear infinite;
  transform-origin: center;
}
.rv-btn.is-loading:disabled,
.rv-mini.is-loading:disabled {
  opacity: 1;
  cursor: progress;
}
.rv-btn.amber.is-loading:disabled {
  background: #FFFFFF;
  color: #000000;
  border-color: #FFFFFF;
}
.rv-btn.is-done:disabled {
  opacity: 1;
  background: var(--emerald);
  color: #000000;
  border-color: var(--emerald);
  font-weight: 600;
}

.vs-bgm-progress-card {
  margin: 0 16px 10px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid #333333;
  background: #0D0D0D;
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
}
.vs-bgm-progress-card.done {
  border-color: rgba(70, 167, 88, 0.55);
  background: rgba(70, 167, 88, 0.08);
}
.vs-bgm-progress-hdr {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
}
.vs-bgm-progress-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: #FFFFFF;
  font-weight: 600;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vs-bgm-progress-card.done .vs-bgm-progress-title {
  color: var(--emerald-text);
}
.vs-bgm-progress-meta {
  font-size: 11px;
  color: #B4B4B4;
  font-family: "SF Mono", "Geist Mono", Menlo, monospace;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.vs-bgm-progress-track {
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background: #1E1E1E;
  overflow: hidden;
  position: relative;
}
.vs-bgm-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: #FFFFFF;
  transition: width 0.22s ease, background 0.2s ease;
  position: relative;
  overflow: hidden;
}
.vs-bgm-progress-card.done .vs-bgm-progress-fill {
  background: var(--emerald);
}
.vs-bgm-progress-fill.shimmer::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 45%;
  background: linear-gradient(90deg, rgba(0,0,0,0), rgba(0,0,0,0.28), rgba(0,0,0,0));
  animation: vsProgressShimmer 1.05s ease-in-out infinite;
}
.vs-bgm-steps {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.vs-bgm-step-pill {
  font-size: 10.5px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid #242424;
  background: #080808;
  color: #707070;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-variant-numeric: tabular-nums;
  transition: all 0.16s ease;
}
.vs-bgm-step-pill.active {
  border-color: #FFFFFF;
  background: #1B1B1B;
  color: #FFFFFF;
  font-weight: 600;
}
.vs-bgm-step-pill.done {
  border-color: rgba(70, 167, 88, 0.42);
  background: rgba(70, 167, 88, 0.1);
  color: var(--emerald-text);
}
`;
