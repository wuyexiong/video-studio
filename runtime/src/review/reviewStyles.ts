export const APP_STYLES = `
:root {
  --bg: #000000;
  --surface: #0A0A0A;
  --card: #111111;
  --card-hover: #161616;
  --card-deep: #050505;
  --border: #222222;
  --border-strong: #333333;
  --text: #EDEDED;
  --text-strong: #FFFFFF;
  --muted: #909090;
  --dim: #737373;
  --active-bg: #222222;
  --active-border: #3D3D3D;
  --amber: #FFFFFF;
  --amber-soft: rgba(255, 255, 255, 0.08);
  --amber-border: rgba(255, 255, 255, 0.28);
  --emerald: #46A758;
  --emerald-text: #62C073;
  --emerald-soft: rgba(70, 167, 88, 0.12);
  --coral: #E5484D;
  --coral-text: #FF6166;
  --coral-soft: rgba(229, 72, 77, 0.12);
  --tts-text: #DDA862;
  --tts-bg: rgba(254, 138, 0, 0.08);
  --tts-border: rgba(254, 138, 0, 0.22);
  --zh-text: #8E9FAF;
  --en-hl-text: #93C5FD;
  --en-hl-bg: rgba(59, 130, 246, 0.14);
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body, #root {
  height: 100%; width: 100%; overflow: hidden;
  background: var(--bg); color: var(--text);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", sans-serif;
  -webkit-font-smoothing: antialiased;
  font-feature-settings: "cv02", "cv03", "cv04", "cv11";
}
button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible, [tabindex]:focus-visible {
  outline: 1.5px solid rgba(255, 255, 255, 0.72);
  outline-offset: 1px;
}
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: #262626; border-radius: 999px; }
::-webkit-scrollbar-thumb:hover { background: #424242; }

.rv-shell { display: flex; flex-direction: column; height: 100vh; width: 100vw; background: var(--bg); }

/* Minimal Monochrome Brand Loading Screen */
.rv-loading-screen {
  height: 100vh; width: 100vw;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
  background: #000000; color: var(--muted);
}
.rv-loading-bar {
  width: 140px; height: 2px; border-radius: 999px; background: #1A1A1A; overflow: hidden; position: relative;
}
.rv-loading-bar::after {
  content: ""; position: absolute; inset: 0; width: 42%;
  background: linear-gradient(90deg, transparent, #FFFFFF, transparent);
  animation: rvPulseSlide 1.2s ease-in-out infinite;
}
@keyframes rvPulseSlide {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(260%); }
}

/* Decoupled Adaptive 3-Zone Vercel Monochrome Topbar */
.rv-topbar {
  flex: 0 0 auto;
  height: 46px;
  background: #000000;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 12px;
  min-width: 0;
}
.rv-topbar-left {
  display: flex; align-items: center; gap: 8px;
  min-width: 0; flex: 1 1 220px; overflow: hidden;
}
.rv-topbar-center {
  display: flex; align-items: center; gap: 6px;
  flex: 0 0 auto;
}
.rv-topbar-right {
  display: flex; align-items: center; justify-content: flex-end; gap: 8px;
  flex: 0 1 auto; min-width: 0;
}
.rv-topbar-sep {
  width: 1px; height: 18px; background: var(--border); flex-shrink: 0;
}
.rv-brand { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; overflow: hidden; }
.rv-title-compact {
  font-size: 12.5px; font-weight: 600; color: var(--text-strong);
  letter-spacing: -0.01em;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  min-width: 64px;
}
.rv-meta-chip {
  font-size: 11px; color: var(--muted);
  font-family: "SF Mono", "Geist Mono", Menlo, monospace;
  font-variant-numeric: tabular-nums;
  display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0;
}
.rv-live-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--emerald); display: inline-block; }

/* Unified Geist Segmented Controls (Muted Surface Active — Never Competes with White Primary CTA) */
.rv-mode-tabs, .rv-sub-group {
  display: inline-flex; align-items: center; gap: 2px;
  background: #0A0A0A; border: 1px solid var(--border); border-radius: 7px; padding: 2px;
  flex-shrink: 0;
}
.rv-mode-btn, .rv-sub-pill {
  border: 0; background: transparent; color: var(--muted);
  padding: 3.5px 8px; border-radius: 5px; font-size: 11.5px; font-weight: 500;
  cursor: pointer; display: inline-flex; align-items: center; gap: 4px;
  transition: color 0.12s ease, background 0.12s ease, box-shadow 0.12s ease;
  white-space: nowrap;
}
.rv-sub-pill { padding: 3.5px 7px; font-size: 11px; }
.rv-mode-btn:hover, .rv-sub-pill:hover { color: var(--text-strong); background: #141414; }
.rv-mode-btn.active, .rv-sub-pill.active {
  background: var(--active-bg); color: #FFFFFF; font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--active-border);
}
.rv-badge-mini {
  font-size: 10.5px; font-weight: 600; padding: 0 5px; border-radius: 999px;
  background: rgba(255, 255, 255, 0.12); color: #EDEDED;
  font-family: "SF Mono", Menlo, monospace;
}
.rv-mode-btn.active .rv-badge-mini { background: rgba(255, 255, 255, 0.18); color: #FFFFFF; }

.rv-player-controls-top {
  display: flex; align-items: center; gap: 6px; flex-shrink: 0;
}

/* Approval Progress Widget in Top-Right */
.rv-approval-wrap {
  display: flex; align-items: center; gap: 8px; flex: 0 1 auto; min-width: 0;
}
.rv-approval-text {
  font-size: 11.5px; font-weight: 500; display: flex; align-items: center; gap: 6px;
  white-space: nowrap; font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums;
  color: var(--muted);
}
.rv-approval-track {
  width: 72px; height: 4px;
  background: #1C1C1C; border-radius: 999px; overflow: hidden;
  display: flex; flex-shrink: 0;
}
.rv-approval-ok { height: 100%; background: var(--emerald); transition: width 0.2s ease; }
.rv-approval-todo { height: 100%; background: var(--coral); transition: width 0.2s ease; }

/* Geist Buttons */
.rv-btn {
  background: #0A0A0A; color: var(--text); border: 1px solid #2A2A2A;
  padding: 4.5px 9px; border-radius: 6px; font-size: 11.5px; font-weight: 500;
  cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
  white-space: nowrap;
}
.rv-btn:hover:not(:disabled) { background: #161616; border-color: #4A4A4A; color: #FFFFFF; }
.rv-btn:disabled { opacity: 0.42; cursor: not-allowed; }
.rv-btn.active { background: var(--active-bg); color: #FFFFFF; border-color: #4A4A4A; font-weight: 600; }
.rv-btn.loop-active { background: #1B1B1B; color: #FFFFFF; border-color: #FFFFFF; font-weight: 600; }
.rv-btn.ghost { background: transparent; border-color: transparent; color: var(--muted); padding: 4.5px 7px; }
.rv-btn.ghost:hover:not(:disabled) { background: #141414; border-color: #2A2A2A; color: #FFFFFF; }
.rv-btn.ghost.active { background: var(--active-bg); border-color: var(--active-border); color: #FFFFFF; }
.rv-btn.secondary-strong { background: #141414; color: #FFFFFF; border-color: #3D3D3D; font-weight: 600; }
.rv-btn.secondary-strong:hover:not(:disabled) { background: #1F1F1F; border-color: #666666; color: #FFFFFF; }
/* Strictly ONE Pure-White Primary CTA per region */
.rv-btn.amber { background: #FFFFFF; color: #000000; border-color: #FFFFFF; font-weight: 600; }
.rv-btn.amber:hover:not(:disabled) { background: #E4E4E4; border-color: #E4E4E4; color: #000000; }
.rv-btn.emerald { background: #0A0A0A; color: var(--emerald-text); border-color: rgba(70, 167, 88, 0.38); }
.rv-btn.emerald:hover:not(:disabled) { background: var(--emerald-soft); border-color: var(--emerald); }
.rv-btn.emerald-solid { background: var(--emerald); color: #000000; border-color: var(--emerald); font-weight: 600; }
.rv-btn.coral { background: #0A0A0A; color: var(--coral-text); border-color: rgba(229, 72, 77, 0.36); }
.rv-btn.coral:hover:not(:disabled) { background: var(--coral-soft); border-color: var(--coral); }
.rv-btn.copied { background: var(--emerald-soft); color: var(--emerald-text); border-color: rgba(70, 167, 88, 0.5); font-weight: 600; }
.rv-btn.muted { opacity: 0.58; color: var(--muted); }
.rv-btn.muted:hover:not(:disabled) { opacity: 1; color: #FFFFFF; }
.rv-btn.icon-only { padding: 4.5px 6px; }

/* Resizable Split Main Workspace */
.rv-main {
  flex: 1 1 auto;
  display: flex;
  min-height: 0;
  overflow: hidden;
  position: relative;
}
.rv-stage {
  width: var(--split-left, 55%);
  min-width: 440px;
  max-width: 72%;
  flex: 0 0 auto;
  display: flex; flex-direction: column;
  background: #000000;
  min-height: 0;
  overflow: hidden;
  container-type: inline-size;
  container-name: stage;
}
.rv-splitter {
  width: 5px;
  margin: 0 -2px;
  cursor: col-resize;
  position: relative;
  z-index: 20;
  flex: 0 0 5px;
  user-select: none;
  touch-action: none;
}
.rv-splitter::before {
  content: "";
  position: absolute;
  top: 0; bottom: 0; left: 2px; width: 1px;
  background: var(--border);
  transition: background 0.14s ease, width 0.14s ease, left 0.14s ease;
}
.rv-splitter:hover::before, .rv-splitter.dragging::before {
  left: 1.5px; width: 2px; background: #666666;
}
.rv-splitter.dragging::before { background: #FFFFFF; }

.rv-player-area {
  flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  padding: 10px 12px;
  background: #000000;
  border-bottom: 1px solid var(--border);
}
.rv-player-frame {
  width: min(100%, calc(min(54vh, 100vh - 405px) * 16 / 9));
  aspect-ratio: 16 / 9;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid #222222;
  box-shadow: 0 14px 44px rgba(0, 0, 0, 0.85);
  background: #0D0D0D;
  position: relative;
}

/* Refined Two-Tier Director Transport & Review Dock */
.rv-playhead-bar {
  flex: 0 0 auto;
  background: #080808;
  border-bottom: 1px solid var(--border);
  display: flex; flex-direction: column;
}
.rv-ph-row {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 5px 12px;
  min-height: 34px;
  flex-wrap: nowrap;
}
.rv-ph-review-row {
  border-top: 1px solid #161616;
  padding: 4px 12px;
  min-height: 32px;
}
.rv-ph-left {
  display: flex; align-items: center; gap: 6px; flex-shrink: 0;
}
.rv-ph-right {
  display: flex; align-items: center; gap: 5px; flex-shrink: 0;
}
.rv-ph-meta {
  min-width: 0;
  flex: 1 1 auto;
  display: flex; align-items: center; justify-content: flex-start; gap: 6px;
  font-family: "SF Mono", Menlo, monospace; font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  overflow: hidden;
}
.rv-ph-id {
  color: #FFFFFF; font-weight: 600;
  background: #161616; border: 1px solid #2A2A2A;
  padding: 1px 6px; border-radius: 4px;
  white-space: nowrap; flex-shrink: 0;
}
.rv-ph-cl {
  color: #D0D0D0; font-weight: 500;
  white-space: nowrap; flex-shrink: 0;
}
.rv-ph-prim {
  color: var(--dim);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  min-width: 0;
}
.rv-ph-ts {
  color: #D4D4D4;
  font-family: "SF Mono", Menlo, monospace; font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap; flex-shrink: 0;
  padding: 0 4px;
}
.rv-ph-ts-total { color: var(--dim); }
.rv-ph-actions {
  display: flex; align-items: center; gap: 5px; flex-shrink: 0;
}
.rv-step-group {
  display: inline-flex; align-items: center; gap: 1px;
  background: #050505; border: 1px solid var(--border); border-radius: 6px; padding: 2px;
}
.rv-step-btn {
  border: 0; background: transparent; color: #CCCCCC;
  padding: 3px 6px; border-radius: 4px; font-size: 11px; font-weight: 500;
  font-family: "SF Mono", Menlo, monospace; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; gap: 3px;
  transition: background 0.1s ease, color 0.1s ease;
}
.rv-step-btn:hover { background: #1B1B1B; color: #FFFFFF; }
.rv-step-btn.play-toggle {
  background: #1A1A1A; color: #FFFFFF; padding: 3px 8px;
}
.rv-step-btn.play-toggle:hover { background: #2A2A2A; }

/* Flat Segmented Playback Speed Control */
.rv-speed-group {
  display: inline-grid; grid-auto-flow: column; grid-auto-columns: 1fr; align-items: center; gap: 1px;
  background: #050505; border: 1px solid var(--border); border-radius: 6px; padding: 2px;
  flex-shrink: 0;
}
.rv-speed-pill {
  border: 0; background: transparent; color: var(--muted);
  padding: 3px 6px; border-radius: 4px; font-size: 11px; font-weight: 500;
  font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums;
  cursor: pointer; white-space: nowrap; text-align: center;
  transition: color 0.12s ease, background 0.12s ease, box-shadow 0.12s ease;
}
.rv-speed-pill:hover { color: var(--text-strong); background: #141414; }
.rv-speed-pill.active {
  background: var(--active-bg); color: #FFFFFF; font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--active-border);
}

@container stage (max-width: 580px) {
  .rv-ph-row { padding: 4px 8px; gap: 6px; }
  .rv-ph-ts-total { display: none; }
  .rv-step-btn.rv-step-sec { display: none; }
  .rv-speed-pill { padding: 2.5px 4.5px; font-size: 10.5px; }
  .rv-ph-actions .rv-btn { padding: 4px 7px; font-size: 11px; gap: 4px; }
}
@container stage (max-width: 480px) {
  .rv-ph-prim { display: none; }
  .rv-ph-loop-lbl { display: none; }
}

/* Expanded Lower Half Deck */
.rv-lower-deck {
  flex: 1 1 auto;
  min-height: 0;
  display: flex; flex-direction: column;
  background: #050505;
  overflow: hidden;
}
.rv-timeline-rack {
  flex: 0 0 auto;
  padding: 8px 12px 8px;
  background: #0A0A0A;
  border-bottom: 1px solid var(--border);
  display: flex; flex-direction: column; gap: 6px;
}
.rv-ch-track {
  position: relative;
  display: flex; gap: 3px; height: 22px; width: 100%;
}
.rv-ch-seg {
  position: relative;
  height: 100%; min-width: 34px;
  border-radius: 4px;
  background: #111111;
  border: 1px solid #222222;
  padding: 0 7px;
  display: flex; align-items: center; justify-content: space-between; gap: 5px;
  cursor: pointer; overflow: hidden;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.rv-ch-seg:hover { border-color: #444444; background: #181818; }
.rv-ch-seg.active { border-color: #666666; background: #1C1C1C; }
.rv-ch-seg-lbl {
  font-size: 10.5px; font-weight: 600; color: #EDEDED;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.rv-ch-seg-ts {
  font-size: 10.5px; color: var(--dim);
  font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; flex-shrink: 0;
}
.rv-tl-needle {
  position: absolute; top: -2px; bottom: -2px; width: 1.5px;
  background: #FFFFFF; box-shadow: 0 0 6px rgba(255, 255, 255, 0.55);
  pointer-events: none; z-index: 10; border-radius: 1px;
}

/* Interactive Real Audio Waveform Review Situation Bar */
.rv-wf-wrap {
  position: relative;
  width: 100%; height: 44px;
  background: #050505;
  border: 1px solid #202020;
  border-radius: 6px;
  overflow: visible;
  cursor: ew-resize;
  touch-action: none;
}
.rv-wf-inner {
  position: relative; width: 100%; height: 100%; border-radius: 5px; overflow: hidden;
}
.rv-wf-canvas { width: 100%; height: 100%; display: block; }
.rv-wf-tag {
  position: absolute; bottom: 3px; left: 6px;
  font-size: 10.5px; font-weight: 500; color: #737373;
  font-family: "SF Mono", Menlo, monospace; pointer-events: none;
  background: rgba(5, 5, 5, 0.78); padding: 0 5px; border-radius: 3px;
  transition: opacity 0.12s ease;
}
.rv-wf-wrap:hover .rv-wf-tag { opacity: 0; }
.rv-wf-loop-badge {
  position: absolute; top: 5px; right: 6px;
  font-size: 10.5px; font-weight: 600; color: #FFFFFF;
  font-family: "SF Mono", Menlo, monospace; pointer-events: none;
  background: #1A1A1A; border: 1px solid #555555;
  padding: 0 6px; border-radius: 4px;
}
.rv-wf-hover-line {
  position: absolute; top: 0; bottom: 0; width: 1px;
  border-left: 1px dashed rgba(255, 255, 255, 0.45);
  pointer-events: none; z-index: 12;
}
.rv-wf-hover-tip {
  position: absolute; bottom: calc(100% + 6px);
  transform: translateX(-50%);
  background: #111111; color: #EDEDED; border: 1px solid #3A3A3A;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.85);
  padding: 3px 8px; border-radius: 5px;
  font-size: 11px; font-weight: 500;
  font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums;
  white-space: nowrap; pointer-events: none; z-index: 30;
  display: inline-flex; align-items: center; gap: 6px;
}
.rv-wf-hover-dot {
  width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0;
}

.rv-deck-tabs {
  flex: 0 0 auto;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 6px 12px;
  background: #0A0A0A;
  border-bottom: 1px solid var(--border);
}
.rv-deck-tab-group { display: flex; gap: 4px; align-items: center; }
.rv-deck-legend {
  font-size: 11px; color: var(--dim); font-family: "SF Mono", Menlo, monospace;
  display: inline-flex; align-items: center; gap: 10px;
}
.rv-legend-item { display: inline-flex; align-items: center; gap: 4px; }
.rv-legend-swatch { width: 7px; height: 7px; border-radius: 2px; display: inline-block; }
.rv-deck-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px 14px;
}

/* Proportional NLE Rhythm Timeline inside Lower Deck (Complements Right Script View) */
.rv-nle-list {
  display: flex; flex-direction: column; gap: 10px;
}
.rv-nle-ch-group {
  display: flex; flex-direction: column; gap: 5px;
}
.rv-nle-ch-hdr {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 11px; color: var(--muted);
  font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums;
}
.rv-nle-ch-name { font-weight: 600; color: #D4D4D4; font-family: inherit; }
.rv-nle-track {
  display: flex; gap: 3px; width: 100%; min-height: 46px;
}
.rv-nle-block {
  position: relative;
  min-width: 34px;
  background: #101010;
  border: 1px solid #222222;
  border-radius: 6px;
  padding: 5px 7px 7px;
  cursor: pointer;
  overflow: hidden;
  display: flex; flex-direction: column; justify-content: space-between; gap: 2px;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.rv-nle-block:hover { border-color: #4A4A4A; background: #161616; }
.rv-nle-block.active { border-color: #FFFFFF; background: #1A1A1A; }
.rv-nle-block.approved { border-top: 2.5px solid var(--emerald); }
.rv-nle-block.has-note { border-top: 2.5px solid var(--coral); }
.rv-nle-top {
  display: flex; align-items: center; justify-content: space-between; gap: 4px;
  font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums;
  font-size: 10.5px;
}
.rv-nle-id { color: #FFFFFF; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rv-nle-dur { color: var(--dim); flex-shrink: 0; }
.rv-nle-prim {
  font-size: 10.5px; color: var(--muted);
  font-family: "SF Mono", Menlo, monospace;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

/* Readable Multi-Scene Block Grid inside Lower Deck (Alternative Card View) */
.rv-scene-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(186px, 1fr));
  gap: 8px;
}
.rv-sg-card {
  position: relative;
  background: #101010;
  border: 1px solid #222222;
  border-radius: 7px;
  padding: 8px 10px 10px;
  cursor: pointer;
  display: flex; flex-direction: column; gap: 5px;
  overflow: hidden;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.rv-sg-card:hover { border-color: #444444; background: #161616; }
.rv-sg-card.active { border-color: #FFFFFF; background: #181818; }
.rv-sg-card.approved { border-left: 2.5px solid var(--emerald); }
.rv-sg-card.has-note { border-left: 2.5px solid var(--coral); }
.rv-sg-top {
  display: flex; align-items: center; justify-content: space-between; gap: 4px;
  font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums;
}
.rv-sg-id { font-size: 11.5px; font-weight: 600; color: #FFFFFF; display: inline-flex; align-items: center; gap: 4px; }
.rv-sg-time { font-size: 10.5px; color: var(--dim); }
.rv-sg-mid {
  display: flex; align-items: center; justify-content: space-between; gap: 5px;
}
.rv-sg-prim {
  font-size: 10.5px; color: var(--muted);
  font-family: "SF Mono", Menlo, monospace;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 120px;
}
.rv-sg-acts {
  display: flex; gap: 3px; opacity: 0.28; transition: opacity 0.12s ease;
}
.rv-sg-card:hover .rv-sg-acts, .rv-sg-card.active .rv-sg-acts, .rv-sg-card.approved .rv-sg-acts { opacity: 1; }
.rv-sg-lead {
  font-size: 11.5px; color: #CCCCCC; line-height: 1.4;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.rv-sg-prog {
  position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: #1A1A1A;
}
.rv-sg-prog-fill { height: 100%; background: #FFFFFF; transition: width 0.08s linear; }

/* Active Scene Detail Inspector inside Lower Deck (Zero Script Duplication) */
.rv-detail-grid { display: grid; grid-template-columns: 1.35fr 1fr; gap: 10px; }
.rv-detail-box {
  background: #0E0E0E; border: 1px solid #222222; border-radius: 8px;
  padding: 10px 12px; display: flex; flex-direction: column; gap: 7px;
}
.rv-detail-title {
  font-size: 11.5px; font-weight: 600; color: #FFFFFF;
  display: flex; align-items: center; justify-content: space-between;
  border-bottom: 1px solid #202020; padding-bottom: 6px;
}
.rv-kv-row {
  display: flex; gap: 8px; font-size: 12px; line-height: 1.42;
  padding: 5px 7px; border-radius: 5px; background: #090909; border: 1px solid #1B1B1B;
  cursor: pointer; transition: background 0.12s ease, border-color 0.12s ease;
}
.rv-kv-row:hover { background: #161616; border-color: #333333; }
.rv-kv-k { color: var(--muted); font-family: "SF Mono", Menlo, monospace; flex-shrink: 0; min-width: 78px; font-size: 11px; }
.rv-kv-v { color: #EDEDED; font-weight: 500; word-break: break-word; }
.rv-stat-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px;
}
.rv-stat-cell {
  background: #090909; border: 1px solid #1C1C1C; border-radius: 6px;
  padding: 7px 9px; display: flex; flex-direction: column; gap: 2px;
}
.rv-stat-lbl { font-size: 10.5px; color: var(--dim); font-family: "SF Mono", Menlo, monospace; }
.rv-stat-val { font-size: 13px; font-weight: 600; color: #FFFFFF; font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; }

/* Storyboard Wall View */
.rv-sb-view {
  flex: 1 1 auto; overflow-y: auto; padding: 16px 20px;
  display: flex; flex-direction: column; gap: 14px; background: #000000;
}
.rv-sb-img { width: 100%; border-radius: 8px; border: 1px solid var(--border); cursor: zoom-in; }
.rv-sb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(215px, 1fr)); gap: 10px; }
.rv-sb-card {
  background: var(--card); border: 1px solid var(--border); border-radius: 8px;
  padding: 10px 12px; cursor: pointer; display: flex; flex-direction: column; gap: 6px;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.rv-sb-card:hover { border-color: #444444; background: #161616; }
.rv-sb-card.active { border-color: #FFFFFF; background: #1A1A1A; }

/* Right Inspector */
.rv-inspector {
  flex: 1 1 auto;
  min-width: 340px;
  display: flex; flex-direction: column; min-height: 0;
  background: var(--surface);
}
.rv-filters {
  flex: 0 0 auto;
  padding: 8px 12px;
  background: #0A0A0A;
  border-bottom: 1px solid var(--border);
  display: flex; flex-direction: column; gap: 6px;
}
.rv-filter-row { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; }
.rv-filter-drawer {
  display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
  padding-top: 2px;
}
.rv-search {
  flex: 1 1 120px; min-width: 0;
  background: #000000; color: #FFFFFF; border: 1px solid #2A2A2A;
  border-radius: 6px; padding: 5px 9px; font-size: 12px; outline: none;
  transition: border-color 0.12s ease;
}
.rv-search:focus { border-color: #666666; }
.rv-search::placeholder { color: #666666; }

/* Single-Row Horizontal Scrollable Chapter Strip (Never Eats Vertical Reading Height) */
.rv-ch-pills {
  display: flex; gap: 5px; flex-wrap: nowrap;
  overflow-x: auto; scrollbar-width: none;
  padding-bottom: 1px;
}
.rv-ch-pills::-webkit-scrollbar { display: none; }
.rv-ch-pill {
  flex-shrink: 0;
  background: #0F0F0F; color: var(--muted); border: 1px solid #222222;
  padding: 2.5px 9px; border-radius: 999px; font-size: 11px; font-weight: 500; cursor: pointer;
  font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums;
  transition: all 0.12s ease;
}
.rv-ch-pill:hover { color: #FFFFFF; border-color: #444444; background: #161616; }
.rv-ch-pill.active {
  background: var(--active-bg); color: #FFFFFF; border-color: #4E4E4E; font-weight: 600;
}

.rv-list { flex: 1 1 auto; overflow-y: auto; padding: 10px 12px 36vh; position: relative; background: #050505; }
.rv-ch-banner {
  display: flex; align-items: center; justify-content: space-between;
  margin: 14px 0 8px; padding: 6px 10px;
  background: #0D0D0D; border: 1px solid #1F1F1F; border-left: 2px solid #FFFFFF; border-radius: 6px;
  cursor: pointer; transition: background 0.12s ease, border-color 0.12s ease;
}
.rv-ch-banner:first-child { margin-top: 0; }
.rv-ch-banner:hover { background: #141414; border-color: #333333; }
.rv-ch-name { font-size: 12px; font-weight: 600; color: #FFFFFF; }
.rv-ch-meta { font-size: 11px; color: var(--dim); font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; }

/* De-Cluttered Scene Card */
.rv-scene-card {
  background: #0E0E0E; border: 1px solid #1F1F1F; border-radius: 8px;
  margin-bottom: 10px; overflow: hidden;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.rv-scene-card.playing-now { border-color: #555555; background: #111111; }
.rv-scene-card.approved { border-left: 2.5px solid var(--emerald); }
.rv-scene-card.approved:not(.playing-now) .rv-cl-main { opacity: 0.68; }
.rv-scene-card.approved:hover .rv-cl-main,
.rv-scene-card.approved.playing-now .rv-cl-main { opacity: 1; }
.rv-scene-card.has-note { border-left: 2.5px solid var(--coral); }
.rv-scene-head {
  display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
  padding: 7px 10px; background: #0A0A0A; border-bottom: 1px solid #1A1A1A;
}
.rv-scene-left { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; cursor: pointer; min-width: 0; }
.rv-sc-num { font-size: 11px; color: var(--dim); font-family: "SF Mono", Menlo, monospace; font-weight: 500; }
.rv-sc-id {
  font-size: 12px; font-weight: 600; color: #FFFFFF; font-family: "SF Mono", Menlo, monospace;
  background: #181818; border: 1px solid #2A2A2A; padding: 1px 6px; border-radius: 4px;
}
.rv-sc-prim {
  font-size: 11px; color: var(--muted);
  font-family: "SF Mono", Menlo, monospace;
}
.rv-sc-diff {
  font-size: 10.5px; font-weight: 700; background: #262626; color: #FFFFFF;
  border: 1px solid #4A4A4A;
  padding: 0.5px 5px; border-radius: 4px; font-family: "SF Mono", Menlo, monospace;
}
.rv-sc-ts { font-size: 11px; color: var(--dim); font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; }
.rv-sc-btns { display: flex; align-items: center; gap: 4px; }

.rv-mini {
  background: #0A0A0A; color: #CCCCCC; border: 1px solid #2A2A2A;
  padding: 3px 7px; border-radius: 5px; font-size: 11px; font-weight: 500;
  cursor: pointer; display: inline-flex; align-items: center; gap: 4px;
  transition: all 0.12s ease; white-space: nowrap;
}
.rv-mini:hover:not(:disabled) { border-color: #505050; color: #FFFFFF; background: #1A1A1A; }
.rv-mini:disabled { opacity: 0.4; cursor: not-allowed; }
.rv-mini.active { background: var(--active-bg); color: #FFFFFF; border-color: #555555; font-weight: 600; }
.rv-mini.amber { background: #FFFFFF; color: #000000; border-color: #FFFFFF; font-weight: 600; }
.rv-mini.amber:hover:not(:disabled) { background: #E4E4E4; color: #000000; }
.rv-mini.ok { background: transparent; color: var(--emerald-text); border-color: rgba(70, 167, 88, 0.32); }
.rv-mini.ok:hover:not(:disabled) { background: var(--emerald-soft); border-color: var(--emerald); }
.rv-mini.ok-solid { background: var(--emerald); color: #000000; border-color: var(--emerald); font-weight: 600; }
.rv-mini.coral-active { background: var(--coral-soft); color: var(--coral-text); border-color: rgba(229, 72, 77, 0.45); font-weight: 600; }
.rv-mini.ghost { background: transparent; border-color: transparent; color: var(--muted); padding: 3px 5px; }
.rv-mini.ghost:hover:not(:disabled) { background: #1C1C1C; border-color: #333333; color: #FFFFFF; }

.rv-note-editor {
  padding: 8px 10px; background: #0B0B0B; border-bottom: 1px solid var(--border);
  display: flex; flex-direction: column; gap: 6px;
}
.rv-chip-row { display: flex; flex-wrap: wrap; gap: 5px; }
.rv-chip {
  background: #141414; color: var(--muted); border: 1px solid #2A2A2A;
  padding: 2.5px 8px; border-radius: 999px; font-size: 11px; font-weight: 500; cursor: pointer;
  transition: all 0.12s ease;
}
.rv-chip:hover { border-color: #555555; color: #FFFFFF; }
.rv-chip.selected { background: var(--coral-soft); color: var(--coral-text); border-color: rgba(229, 72, 77, 0.55); font-weight: 600; }
.rv-input {
  width: 100%; background: #000000; color: #FFFFFF; border: 1px solid var(--border-strong);
  border-radius: 6px; padding: 6px 9px; font-size: 12.5px; outline: none;
}
.rv-input:focus { border-color: #888888; }
.rv-note-hint {
  font-size: 10.5px; color: var(--dim); font-family: "SF Mono", Menlo, monospace;
}

/* Clause Rows: Ghost Hover Actions Eliminate Border Fatigue */
.rv-clause-row {
  padding: 7px 10px; border-bottom: 1px solid #181818;
  display: flex; flex-direction: column; gap: 5px;
  transition: background 0.12s ease;
}
.rv-clause-row:last-child { border-bottom: none; }
.rv-clause-row:hover { background: rgba(255, 255, 255, 0.025); }
.rv-clause-row.playing-now {
  background: rgba(255, 255, 255, 0.065);
  box-shadow: inset 2.5px 0 0 #FFFFFF;
}
.rv-clause-row.has-note { background: rgba(229, 72, 77, 0.07); }
.rv-cl-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.rv-cl-main { flex: 1 1 auto; min-width: 0; cursor: pointer; transition: opacity 0.14s ease; }
.rv-cl-line { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.rv-cl-idx {
  font-size: 10.5px; font-weight: 600; color: #8A8A8A; font-family: "SF Mono", Menlo, monospace;
  flex-shrink: 0; transition: color 0.12s ease;
}
.rv-cl-ts { font-size: 10.5px; color: var(--dim); font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; flex-shrink: 0; }
.rv-cl-text { font-size: 13px; font-weight: 500; color: #CCCCCC; line-height: 1.5; transition: color 0.12s ease; }
.rv-cl-main:hover .rv-cl-text { color: #FFFFFF; }
.rv-clause-row.playing-now .rv-cl-text { color: #FFFFFF; font-weight: 600; }
.rv-clause-row.playing-now .rv-cl-idx { color: #FFFFFF; }
.rv-clause-row.playing-now .rv-cl-ts { color: #A6A6A6; }
.rv-cl-tts {
  margin-top: 4px; font-size: 11px; color: var(--tts-text);
  background: var(--tts-bg); border: 1px solid var(--tts-border);
  padding: 1.5px 7px; border-radius: 4px; display: inline-block;
  font-family: "SF Mono", Menlo, monospace;
}
.rv-cl-zh { margin-top: 3px; font-size: 12px; font-weight: 400; color: var(--zh-text); line-height: 1.46; }
.rv-en-hl {
  background: var(--en-hl-bg);
  color: var(--en-hl-text);
  border-radius: 3px;
  padding: 0 3.5px;
  font-family: "SF Mono", Menlo, monospace;
  font-weight: 500;
}
.rv-cl-acts {
  display: flex; align-items: center; gap: 2px; flex-shrink: 0;
  opacity: 0.22; transition: opacity 0.12s ease;
}
.rv-clause-row:hover .rv-cl-acts,
.rv-clause-row.playing-now .rv-cl-acts,
.rv-clause-row.has-note .rv-cl-acts,
.rv-clause-row:focus-within .rv-cl-acts {
  opacity: 1;
}
.rv-empty-state {
  margin-top: 28px; padding: 24px 16px;
  border: 1px dashed var(--border-strong); border-radius: 8px;
  background: #0A0A0A; color: var(--muted);
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  font-size: 12.5px; text-align: center;
}
.rv-list-end {
  margin-top: 18px;
  padding: 10px 0 4px;
  text-align: center;
  font-size: 11px;
  color: var(--dim);
  font-family: "SF Mono", Menlo, monospace;
  letter-spacing: 0.04em;
}

/* Sticky Interactive Feedback Basket (Auto-Compact When Empty) */
.rv-basket {
  flex: 0 0 auto;
  background: #0A0A0A; border-top: 1px solid var(--border-strong);
  padding: 8px 12px 10px;
  display: flex; flex-direction: column; gap: 7px;
}
.rv-basket.empty {
  padding: 7px 12px;
  gap: 0;
}
.rv-basket-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
.rv-basket-title { font-size: 12px; font-weight: 600; color: #FFFFFF; display: flex; align-items: center; gap: 6px; }
.rv-basket-empty-hint {
  font-size: 11px; color: var(--dim); font-family: "SF Mono", Menlo, monospace;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.rv-count-pill {
  background: #1E1E1E; color: #EDEDED; border: 1px solid #333333;
  font-size: 10.5px; font-weight: 600; font-family: "SF Mono", Menlo, monospace;
  padding: 0.5px 7px; border-radius: 999px;
}
.rv-count-pill.has-items {
  background: var(--coral-soft); color: var(--coral-text); border-color: rgba(229, 72, 77, 0.42);
}
.rv-basket-list {
  max-height: 118px;
  overflow-y: auto;
  background: #050505;
  border: 1px solid #202020;
  border-radius: 6px;
  display: flex; flex-direction: column;
}
.rv-basket-item {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 5px 8px;
  border-bottom: 1px solid #161616;
  cursor: pointer;
  transition: background 0.1s ease;
}
.rv-basket-item:last-child { border-bottom: none; }
.rv-basket-item:hover { background: #141414; }
.rv-basket-item-main {
  display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto;
  font-size: 11.5px; color: #D4D4D4;
}
.rv-basket-loc {
  font-family: "SF Mono", Menlo, monospace; font-size: 10.5px; font-weight: 600;
  color: #FFFFFF; background: #1A1A1A; border: 1px solid #2C2C2C;
  padding: 0.5px 5px; border-radius: 4px; flex-shrink: 0;
}
.rv-basket-tags {
  color: var(--coral-text); font-size: 11px; flex-shrink: 0;
}
.rv-basket-note {
  color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0;
}
.rv-basket-area {
  width: 100%; height: 92px;
  background: #000000; color: #D4D4D4; border: 1px solid var(--border);
  border-radius: 6px; padding: 7px 9px; font-size: 11.5px; line-height: 1.5;
  resize: vertical; font-family: "SF Mono", "PingFang SC", monospace;
}
.rv-toast {
  position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%) translateY(10px);
  background: #FFFFFF; color: #000000; border: 1px solid #FFFFFF;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.7);
  padding: 7px 16px; border-radius: 8px; font-size: 12px; font-weight: 600;
  opacity: 0; pointer-events: none; transition: all 0.16s ease; z-index: 999;
}
.rv-toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }

@media (max-width: 1480px) {
  .rv-approval-track { display: none; }
  .rv-meta-chip { display: none; }
}

@media (max-width: 1200px) {
  .rv-topbar { gap: 5px; padding: 0 8px; }
  .rv-topbar-center { gap: 4px; }
  .rv-player-controls-top { gap: 4px; }
  .rv-topbar-right { gap: 5px; flex-shrink: 0; }
  .rv-topbar-right > .rv-approval-wrap,
  .rv-topbar-right > .rv-topbar-sep { display: none; }
  .rv-topbar .rv-btn { padding: 4px 6px; font-size: 11px; gap: 3.5px; }
  .rv-mode-btn { padding: 3px 6px; font-size: 11px; }
  .rv-sub-pill { padding: 3px 5px; font-size: 10.5px; }
  .rv-hide-compact { display: none; }
}

@media (max-width: 1140px) {
  .rv-hide-tight { display: none; }
  .rv-title-compact { max-width: 132px; }
  .rv-topbar-center > .rv-topbar-sep { display: none; }
  .rv-topbar .rv-btn { padding: 4px 5px; font-size: 10.5px; gap: 3px; }
  .rv-sub-pill { padding: 3px 4.5px; font-size: 10px; }
}

@media (max-width: 920px) {
  .rv-topbar { height: auto; flex-wrap: wrap; padding: 6px 10px; }
  .rv-main { flex-direction: column; }
  .rv-stage { width: 100% !important; min-width: 0; max-width: none; height: 54%; border-bottom: 1px solid var(--border); }
  .rv-splitter { display: none; }
  .rv-inspector { width: 100%; min-width: 0; height: 46%; }
}
`;
