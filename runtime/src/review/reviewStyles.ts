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
  --muted: #888888;
  --dim: #555555;
  --amber: #FFFFFF;
  --amber-soft: rgba(255, 255, 255, 0.08);
  --amber-border: rgba(255, 255, 255, 0.28);
  --emerald: #46A758;
  --emerald-text: #62C073;
  --emerald-soft: rgba(70, 167, 88, 0.12);
  --coral: #E5484D;
  --coral-text: #FF6166;
  --coral-soft: rgba(229, 72, 77, 0.12);
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body, #root {
  height: 100%; width: 100%; overflow: hidden;
  background: var(--bg); color: var(--text);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", sans-serif;
  -webkit-font-smoothing: antialiased;
  font-feature-settings: "cv02", "cv03", "cv04", "cv11";
}
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: #262626; border-radius: 999px; }
::-webkit-scrollbar-thumb:hover { background: #3E3E3E; }

.rv-shell { display: flex; flex-direction: column; height: 100vh; width: 100vw; background: var(--bg); }

/* Integrated 2-Zone 55/45 Vercel Monochrome Topbar */
.rv-topbar {
  flex: 0 0 auto;
  min-height: 46px;
  background: #000000;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 11fr) minmax(0, 9fr);
  align-items: stretch;
}
.rv-topbar-left {
  width: 100%;
  padding: 0 12px;
  border-right: 1px solid var(--border);
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  min-width: 0;
  flex-wrap: nowrap;
  overflow: hidden;
}
.rv-topbar-right {
  width: 100%;
  padding: 5px 14px;
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  min-width: 0;
}
.rv-brand { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; overflow: hidden; }
.rv-brand-bar { width: 3px; height: 14px; border-radius: 1px; background: #FFFFFF; flex-shrink: 0; }
.rv-title-compact {
  font-size: 12.5px; font-weight: 600; color: var(--text-strong);
  letter-spacing: -0.01em;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0;
}
.rv-meta-chip {
  font-size: 11px; color: var(--muted);
  font-family: "SF Mono", "Geist Mono", Menlo, monospace;
  font-variant-numeric: tabular-nums;
  display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0;
}
.rv-live-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--emerald); display: inline-block; }

.rv-mode-tabs {
  display: flex; align-items: center; gap: 1px;
  background: #0A0A0A; border: 1px solid var(--border); border-radius: 7px; padding: 2px;
  flex-shrink: 0;
}
.rv-mode-btn {
  border: 0; background: transparent; color: var(--muted);
  padding: 4px 9px; border-radius: 5px; font-size: 11.5px; font-weight: 500;
  cursor: pointer; display: inline-flex; align-items: center; gap: 5px;
  transition: color 0.12s ease, background 0.12s ease; white-space: nowrap;
}
.rv-mode-btn:hover { color: var(--text-strong); }
.rv-mode-btn.active { background: #EDEDED; color: #000000; font-weight: 600; }
.rv-badge-mini {
  font-size: 10px; font-weight: 700; padding: 0 5px; border-radius: 999px;
  background: rgba(255, 255, 255, 0.14); color: #EDEDED;
  font-family: "SF Mono", Menlo, monospace;
}
.rv-mode-btn.active .rv-badge-mini { background: rgba(0, 0, 0, 0.16); color: #000000; }

.rv-player-controls-top {
  display: flex; align-items: center; gap: 6px; flex-shrink: 0;
}
.rv-speed-group {
  display: inline-flex; align-items: center; gap: 1px;
  background: #0A0A0A; border: 1px solid var(--border); border-radius: 7px; padding: 2px;
}
.rv-speed-pill {
  border: 0; background: transparent; color: var(--muted);
  padding: 3px 7px; border-radius: 5px; font-size: 11px; font-weight: 500;
  font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums;
  cursor: pointer; transition: all 0.12s ease;
}
.rv-speed-pill:hover { background: #1A1A1A; color: #FFFFFF; }
.rv-speed-pill.active { background: #EDEDED; color: #000000; font-weight: 700; }

.rv-sub-group {
  display: inline-flex; align-items: center; gap: 1px;
  background: #0A0A0A; border: 1px solid var(--border); border-radius: 7px; padding: 2px;
}
.rv-sub-pill {
  border: 0; background: transparent; color: var(--muted);
  padding: 3px 7px; border-radius: 5px; font-size: 11px; font-weight: 500;
  cursor: pointer; transition: all 0.12s ease; white-space: nowrap;
}
.rv-sub-pill:hover { background: #1A1A1A; color: #FFFFFF; }
.rv-sub-pill.active { background: #262626; color: #FFFFFF; font-weight: 600; }

/* Approval Progress Widget in Top-Right */
.rv-approval-wrap {
  display: flex; align-items: center; gap: 10px; flex: 1 1 auto; min-width: 0;
}
.rv-approval-text {
  font-size: 11.5px; font-weight: 500; display: flex; align-items: center; gap: 6px;
  white-space: nowrap; font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums;
  color: var(--muted);
}
.rv-approval-track {
  flex: 1 1 80px; max-width: 180px; height: 4px;
  background: #1C1C1C; border-radius: 999px; overflow: hidden;
  display: flex;
}
.rv-approval-ok { height: 100%; background: var(--emerald); transition: width 0.2s ease; }
.rv-approval-todo { height: 100%; background: var(--coral); transition: width 0.2s ease; }

/* Geist Buttons */
.rv-btn {
  background: #0A0A0A; color: var(--text); border: 1px solid var(--border-strong);
  padding: 5px 10px; border-radius: 6px; font-size: 11.5px; font-weight: 500;
  cursor: pointer; display: inline-flex; align-items: center; gap: 5px;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
  white-space: nowrap;
}
.rv-btn:hover { background: #1A1A1A; border-color: #555555; color: #FFFFFF; }
.rv-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.rv-btn.active { background: #1E1E1E; color: #FFFFFF; border-color: #555555; font-weight: 600; }
.rv-btn.amber { background: #FFFFFF; color: #000000; border-color: #FFFFFF; font-weight: 600; }
.rv-btn.amber:hover { background: #E4E4E4; border-color: #E4E4E4; color: #000000; }
.rv-btn.emerald { background: #0A0A0A; color: var(--emerald-text); border-color: rgba(70, 167, 88, 0.42); }
.rv-btn.emerald:hover { background: var(--emerald-soft); border-color: var(--emerald); }
.rv-btn.emerald-solid { background: var(--emerald); color: #000000; border-color: var(--emerald); font-weight: 600; }
.rv-btn.coral { background: #0A0A0A; color: var(--coral-text); border-color: rgba(229, 72, 77, 0.38); }
.rv-btn.coral:hover { background: var(--coral-soft); border-color: var(--coral); }
.rv-btn.copied { background: #EDEDED; color: #000000; border-color: #EDEDED; font-weight: 600; }
.rv-btn.muted { opacity: 0.62; color: var(--muted); }
.rv-btn.muted:hover { opacity: 1; color: #FFFFFF; }

.rv-main {
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: minmax(0, 11fr) minmax(0, 9fr);
  min-height: 0;
  overflow: hidden;
}

/* Left Stage: True OLED Black Monitor Framing */
.rv-stage {
  width: 100%; min-width: 0;
  display: flex; flex-direction: column;
  background: #000000;
  border-right: 1px solid var(--border);
  min-height: 0;
  overflow: hidden;
}
.rv-player-area {
  flex: 0 0 auto;
  min-height: 55%;
  display: flex; align-items: center; justify-content: center;
  padding: 8px 10px;
  background: #000000;
  border-bottom: 1px solid var(--border);
}
.rv-player-frame {
  width: min(100%, calc(64vh * 16 / 9));
  aspect-ratio: 16 / 9;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid #222222;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.85);
  background: #262626;
}

/* Current Playhead Action Dock */
.rv-playhead-bar {
  flex: 0 0 auto;
  padding: 7px 12px;
  background: #0A0A0A;
  border-bottom: 1px solid var(--border);
  display: flex; align-items: center; justify-content: space-between; gap: 6px 10px; flex-wrap: wrap;
}
.rv-ph-meta {
  min-width: 0;
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  font-family: "SF Mono", Menlo, monospace; font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}
.rv-ph-id { color: #FFFFFF; font-weight: 600; background: #1C1C1C; border: 1px solid #2E2E2E; padding: 1px 6px; border-radius: 4px; }
.rv-ph-cl { color: #D4D4D4; font-weight: 500; background: #141414; border: 1px solid #262626; padding: 1px 6px; border-radius: 4px; }
.rv-ph-prim { color: var(--muted); background: #111111; border: 1px solid #222222; padding: 1px 6px; border-radius: 4px; }
.rv-ph-ts { color: var(--muted); }
.rv-ph-actions { display: flex; align-items: center; gap: 5px; flex: 1 1 auto; min-width: 0; max-width: 100%; flex-wrap: wrap; }
.rv-step-group {
  display: inline-flex; align-items: center; gap: 1px;
  background: #050505; border: 1px solid var(--border); border-radius: 6px; padding: 2px;
}
.rv-step-btn {
  border: 0; background: transparent; color: #CCCCCC;
  padding: 3px 6px; border-radius: 4px; font-size: 11px; font-weight: 500;
  font-family: "SF Mono", Menlo, monospace; cursor: pointer;
  display: inline-flex; align-items: center; gap: 3px;
}
.rv-step-btn:hover { background: #1D1D1D; color: #FFFFFF; }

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
  padding: 8px 12px 7px;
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
  height: 100%; min-width: 40px;
  border-radius: 4px;
  background: #121212;
  border: 1px solid #242424;
  padding: 0 8px;
  display: flex; align-items: center; justify-content: space-between; gap: 5px;
  cursor: pointer; overflow: hidden;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.rv-ch-seg:hover { border-color: #444444; background: #181818; }
.rv-ch-seg.active { border-color: #FFFFFF; background: #1C1C1C; }
.rv-ch-seg-lbl {
  font-size: 10.5px; font-weight: 600; color: #EDEDED;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.rv-ch-seg-ts { font-size: 10px; color: var(--muted); font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; flex-shrink: 0; }
.rv-tl-needle {
  position: absolute; top: -2px; bottom: -2px; width: 1.5px;
  background: #FFFFFF; box-shadow: 0 0 6px rgba(255, 255, 255, 0.55);
  pointer-events: none; z-index: 10; border-radius: 1px;
}

/* Interactive Real Audio Waveform Canvas Bar */
.rv-wf-wrap {
  position: relative;
  width: 100%; height: 38px;
  background: #050505;
  border: 1px solid #202020;
  border-radius: 6px;
  overflow: hidden;
  cursor: ew-resize;
  touch-action: none;
}
.rv-wf-canvas { width: 100%; height: 100%; display: block; }
.rv-wf-tag {
  position: absolute; top: 3px; left: 6px;
  font-size: 9.5px; font-weight: 500; color: rgba(255, 255, 255, 0.42);
  font-family: "SF Mono", Menlo, monospace; pointer-events: none;
  background: rgba(0, 0, 0, 0.72); padding: 0 5px; border-radius: 3px;
}
.rv-wf-loop-badge {
  position: absolute; top: 3px; right: 6px;
  font-size: 10px; font-weight: 600; color: #FFFFFF;
  font-family: "SF Mono", Menlo, monospace; pointer-events: none;
  background: #1A1A1A; border: 1px solid #444444;
  padding: 0 6px; border-radius: 4px;
}

.rv-deck-tabs {
  flex: 0 0 auto;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 6px 12px;
  background: #0A0A0A;
  border-bottom: 1px solid var(--border);
}
.rv-deck-tab-group { display: flex; gap: 6px; align-items: center; }
.rv-deck-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px 14px;
}

/* Readable Multi-Scene Block Grid inside Lower Deck */
.rv-scene-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 8px;
}
.rv-sg-card {
  position: relative;
  background: #111111;
  border: 1px solid #222222;
  border-radius: 7px;
  padding: 8px 10px 10px;
  cursor: pointer;
  display: flex; flex-direction: column; gap: 5px;
  overflow: hidden;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.rv-sg-card:hover { border-color: #444444; background: #161616; }
.rv-sg-card.active {
  border-color: #FFFFFF;
  background: #181818;
}
.rv-sg-card.approved { border-left: 2.5px solid var(--emerald); }
.rv-sg-card.has-note { border-left: 2.5px solid var(--coral); }
.rv-sg-top {
  display: flex; align-items: center; justify-content: space-between; gap: 4px;
  font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums;
}
.rv-sg-id { font-size: 11.5px; font-weight: 600; color: #FFFFFF; display: inline-flex; align-items: center; gap: 4px; }
.rv-sg-time { font-size: 10px; color: var(--muted); }
.rv-sg-mid {
  display: flex; align-items: center; justify-content: space-between; gap: 5px;
}
.rv-sg-prim {
  font-size: 10px; color: var(--muted); background: #0A0A0A; border: 1px solid #222222;
  padding: 1px 5px; border-radius: 4px; font-family: "SF Mono", Menlo, monospace;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 118px;
}
.rv-sg-lead {
  font-size: 11.5px; color: #CCCCCC; line-height: 1.38;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.rv-sg-prog {
  position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: #1A1A1A;
}
.rv-sg-prog-fill { height: 100%; background: #FFFFFF; transition: width 0.08s linear; }

/* Active Scene Detail Inspector inside Lower Deck */
.rv-detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.rv-detail-box {
  background: #0F0F0F; border: 1px solid #222222; border-radius: 8px;
  padding: 10px 12px; display: flex; flex-direction: column; gap: 6px;
}
.rv-detail-title {
  font-size: 11.5px; font-weight: 600; color: #FFFFFF;
  display: flex; align-items: center; justify-content: space-between;
  border-bottom: 1px solid #222222; padding-bottom: 6px;
}
.rv-kv-row {
  display: flex; gap: 8px; font-size: 12px; line-height: 1.4;
  padding: 5px 7px; border-radius: 5px; background: #0A0A0A; border: 1px solid #1B1B1B;
  cursor: pointer;
}
.rv-kv-row:hover { background: #171717; border-color: #333333; }
.rv-kv-k { color: var(--muted); font-family: "SF Mono", Menlo, monospace; flex-shrink: 0; min-width: 80px; }
.rv-kv-v { color: #EDEDED; font-weight: 500; word-break: break-word; }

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
  width: 100%; min-width: 0;
  display: flex; flex-direction: column; min-height: 0;
  background: var(--surface);
}
.rv-filters {
  flex: 0 0 auto;
  padding: 9px 12px;
  background: #0A0A0A;
  border-bottom: 1px solid var(--border);
  display: flex; flex-direction: column; gap: 7px;
}
.rv-filter-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.rv-search {
  flex: 1 1 140px;
  background: #000000; color: #FFFFFF; border: 1px solid var(--border-strong);
  border-radius: 6px; padding: 5px 10px; font-size: 12px; outline: none;
  transition: border-color 0.12s ease;
}
.rv-search:focus { border-color: #888888; }
.rv-search::placeholder { color: #555555; }
.rv-ch-pills { display: flex; gap: 5px; flex-wrap: wrap; }
.rv-ch-pill {
  background: #111111; color: var(--muted); border: 1px solid var(--border);
  padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 500; cursor: pointer;
  transition: all 0.12s ease;
}
.rv-ch-pill:hover { color: #FFFFFF; border-color: #444444; }
.rv-ch-pill.active { background: #EDEDED; color: #000000; border-color: #EDEDED; font-weight: 600; }

.rv-list { flex: 1 1 auto; overflow-y: auto; padding: 12px 12px 58vh; position: relative; background: #050505; }
.rv-ch-banner {
  display: flex; align-items: center; justify-content: space-between;
  margin: 14px 0 8px; padding: 6px 10px;
  background: #0E0E0E; border: 1px solid var(--border); border-left: 2px solid #FFFFFF; border-radius: 6px;
  cursor: pointer;
}
.rv-ch-banner:first-child { margin-top: 0; }
.rv-ch-banner:hover { background: #151515; border-color: #333333; }
.rv-ch-name { font-size: 12px; font-weight: 600; color: #FFFFFF; }
.rv-ch-meta { font-size: 11px; color: var(--muted); font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; }

.rv-scene-card {
  background: var(--card); border: 1px solid var(--border); border-radius: 8px;
  margin-bottom: 10px; overflow: hidden;
  transition: border-color 0.12s ease;
}
.rv-scene-card.playing-now { border-color: #666666; }
.rv-scene-card.approved { border-left: 2.5px solid var(--emerald); }
.rv-scene-card.has-note { border-left: 2.5px solid var(--coral); }
.rv-scene-head {
  display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
  padding: 7px 10px; background: #0C0C0C; border-bottom: 1px solid var(--border);
}
.rv-scene-left { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; cursor: pointer; }
.rv-sc-num { font-size: 11px; color: var(--dim); font-family: "SF Mono", Menlo, monospace; font-weight: 500; }
.rv-sc-id {
  font-size: 12px; font-weight: 600; color: #FFFFFF; font-family: "SF Mono", Menlo, monospace;
  background: #1B1B1B; border: 1px solid #2C2C2C; padding: 1px 6px; border-radius: 4px;
}
.rv-sc-prim {
  font-size: 10.5px; color: var(--muted); background: #0A0A0A; border: 1px solid #222222;
  padding: 1px 6px; border-radius: 4px; font-family: "SF Mono", Menlo, monospace;
}
.rv-sc-diff {
  font-size: 9.5px; font-weight: 700; background: #FFFFFF; color: #000000;
  padding: 1px 5px; border-radius: 3px; font-family: "SF Mono", Menlo, monospace;
}
.rv-sc-ts { font-size: 10.5px; color: var(--dim); font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; }
.rv-sc-btns { display: flex; align-items: center; gap: 4px; }

.rv-mini {
  background: #0A0A0A; color: #CCCCCC; border: 1px solid #2C2C2C;
  padding: 3px 7px; border-radius: 5px; font-size: 11px; font-weight: 500;
  cursor: pointer; display: inline-flex; align-items: center; gap: 4px;
  transition: all 0.12s ease; white-space: nowrap;
}
.rv-mini:hover { border-color: #555555; color: #FFFFFF; background: #1A1A1A; }
.rv-mini:disabled { opacity: 0.4; cursor: not-allowed; }
.rv-mini.active { background: #EDEDED; color: #000000; border-color: #EDEDED; font-weight: 600; }
.rv-mini.amber { background: #FFFFFF; color: #000000; border-color: #FFFFFF; font-weight: 600; }
.rv-mini.amber:hover { background: #E4E4E4; color: #000000; }
.rv-mini.ok { background: #0A0A0A; color: var(--emerald-text); border-color: rgba(70, 167, 88, 0.4); }
.rv-mini.ok:hover { background: var(--emerald-soft); }
.rv-mini.ok-solid { background: var(--emerald); color: #000000; border-color: var(--emerald); font-weight: 600; }

.rv-note-editor {
  padding: 8px 10px; background: #0B0B0B; border-bottom: 1px solid var(--border);
  display: flex; flex-direction: column; gap: 6px;
}
.rv-chip-row { display: flex; flex-wrap: wrap; gap: 5px; }
.rv-chip {
  background: #141414; color: var(--muted); border: 1px solid #2A2A2A;
  padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 500; cursor: pointer;
}
.rv-chip:hover { border-color: #555555; color: #FFFFFF; }
.rv-chip.selected { background: #FFFFFF; color: #000000; border-color: #FFFFFF; font-weight: 600; }
.rv-input {
  width: 100%; background: #000000; color: #FFFFFF; border: 1px solid var(--border-strong);
  border-radius: 6px; padding: 6px 9px; font-size: 12.5px; outline: none;
}
.rv-input:focus { border-color: #888888; }

.rv-clause-row {
  padding: 7px 10px; border-bottom: 1px solid #1A1A1A;
  display: flex; flex-direction: column; gap: 5px;
  transition: background 0.12s ease;
}
.rv-clause-row:last-child { border-bottom: none; }
.rv-clause-row.playing-now {
  background: rgba(255, 255, 255, 0.055);
  box-shadow: inset 2px 0 0 #FFFFFF;
}
.rv-clause-row.has-note { background: rgba(229, 72, 77, 0.07); }
.rv-cl-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.rv-cl-main { flex: 1 1 auto; min-width: 0; cursor: pointer; }
.rv-cl-line { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.rv-cl-idx {
  font-size: 10.5px; font-weight: 600; color: #B4B4B4; font-family: "SF Mono", Menlo, monospace;
  background: #1A1A1A; border: 1px solid #2A2A2A; padding: 0.5px 5px; border-radius: 4px; flex-shrink: 0;
}
.rv-cl-ts { font-size: 10.5px; color: var(--dim); font-family: "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; flex-shrink: 0; }
.rv-cl-text { font-size: 13px; font-weight: 500; color: #EDEDED; line-height: 1.48; }
.rv-cl-main:hover .rv-cl-text { color: #FFFFFF; }
.rv-cl-tts {
  margin-top: 3px; font-size: 11px; color: #B4B4B4;
  background: #141414; border: 1px solid #2A2A2A;
  padding: 1px 6px; border-radius: 4px; display: inline-block;
  font-family: "SF Mono", Menlo, monospace;
}
.rv-cl-zh { margin-top: 3px; font-size: 12px; font-weight: 400; color: #888888; line-height: 1.45; }
.rv-en-hl {
  background: rgba(255, 255, 255, 0.1);
  color: #FFFFFF;
  border-radius: 3px;
  padding: 0 4px;
  font-family: "SF Mono", Menlo, monospace;
  font-weight: 500;
}
.rv-empty-state {
  margin-top: 28px; padding: 24px 16px;
  border: 1px dashed var(--border-strong); border-radius: 8px;
  background: #0A0A0A; color: var(--muted);
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  font-size: 12.5px; text-align: center;
}
.rv-cl-acts { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }

/* Sticky Basket */
.rv-basket {
  flex: 0 0 auto;
  background: #0A0A0A; border-top: 1px solid var(--border-strong);
  padding: 9px 12px 11px;
  display: flex; flex-direction: column; gap: 7px;
}
.rv-basket-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
.rv-basket-title { font-size: 12px; font-weight: 600; color: #FFFFFF; display: flex; align-items: center; gap: 6px; }
.rv-count-pill {
  background: #222222; color: #EDEDED; border: 1px solid #333333;
  font-size: 10.5px; font-weight: 600; font-family: "SF Mono", Menlo, monospace;
  padding: 0.5px 7px; border-radius: 999px;
}
.rv-basket-area {
  width: 100%; height: 78px;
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

@media (max-width: 1280px) {
  .rv-topbar-left { gap: 5px; padding: 0 8px; }
  .rv-topbar-right { gap: 6px; padding: 4px 10px; }
  .rv-topbar-right .rv-btn { padding: 4px 7px; font-size: 11px; gap: 4px; }
  .rv-mode-btn { padding: 3px 6px; font-size: 11px; gap: 3px; }
  .rv-sub-pill { padding: 3px 5px; font-size: 10.5px; }
  .rv-meta-chip { display: none; }
  .rv-approval-track { display: none; }
}

@media (max-width: 920px) {
  .rv-topbar { height: auto; display: flex; flex-wrap: wrap; }
  .rv-topbar-left, .rv-topbar-right { width: 100%; min-width: 0; border-right: 0; padding: 6px 12px; }
  .rv-main { display: flex; flex-direction: column; }
  .rv-stage { width: 100%; min-width: 0; height: 54%; border-right: 0; border-bottom: 1px solid var(--border); }
  .rv-player-area { min-height: 0; }
  .rv-inspector { width: 100%; min-width: 0; height: 46%; }
}
`;
