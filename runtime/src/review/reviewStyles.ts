export const APP_STYLES = `
:root {
  --bg: #171719;
  --surface: #222225;
  --card: #2C2C30;
  --card-deep: #1D1D20;
  --border: #3B3B40;
  --text: #F5F5F7;
  --muted: #A1A1AA;
  --amber: #FE8A00;
  --amber-soft: rgba(254, 138, 0, 0.14);
  --amber-border: rgba(254, 138, 0, 0.48);
  --emerald: #10B981;
  --emerald-soft: rgba(16, 185, 129, 0.14);
  --coral: #EF4444;
  --coral-soft: rgba(239, 68, 68, 0.14);
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body, #root {
  height: 100%; width: 100%; overflow: hidden;
  background: var(--bg); color: var(--text);
  font-family: "PingFang SC", "Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.rv-shell { display: flex; flex-direction: column; height: 100vh; width: 100vw; }

/* Integrated 2-Zone 50/50 Symmetric Compact Topbar */
.rv-topbar {
  flex: 0 0 auto;
  min-height: 46px;
  background: #121214;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: stretch;
}
.rv-topbar-left {
  width: 100%;
  padding: 0 10px;
  border-right: 1px solid var(--border);
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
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
.rv-brand { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto; overflow: hidden; }
.rv-brand-bar { width: 4px; height: 18px; border-radius: 2px; background: var(--amber); flex-shrink: 0; }
.rv-title-compact {
  font-size: 12.5px; font-weight: 800; color: var(--text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0;
}
.rv-meta-chip {
  font-size: 11px; color: var(--muted); font-family: "SF Mono", Menlo, monospace;
  display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0;
}
.rv-live-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--emerald); display: inline-block; box-shadow: 0 0 7px var(--emerald); }

.rv-mode-tabs {
  display: flex; align-items: center; gap: 2px;
  background: #1C1C1F; border: 1px solid var(--border); border-radius: 8px; padding: 2px;
  flex-shrink: 0;
}
.rv-mode-btn {
  border: 0; background: transparent; color: var(--muted);
  padding: 4px 9px; border-radius: 6px; font-size: 11.5px; font-weight: 700;
  cursor: pointer; display: inline-flex; align-items: center; gap: 4px;
  transition: all 0.12s ease; white-space: nowrap;
}
.rv-mode-btn:hover { color: var(--text); }
.rv-mode-btn.active { background: var(--amber); color: #141416; }
.rv-badge-mini {
  font-size: 10px; font-weight: 900; padding: 0 5px; border-radius: 999px;
  background: rgba(254,138,0,0.22); color: var(--amber);
}
.rv-mode-btn.active .rv-badge-mini { background: rgba(0,0,0,0.2); color: #141416; }

.rv-player-controls-top {
  display: flex; align-items: center; gap: 6px; flex-shrink: 0;
}
.rv-speed-group {
  display: inline-flex; align-items: center; gap: 2px;
  background: #1B1B1F; border: 1px solid #35353C; border-radius: 8px; padding: 2px;
}
.rv-speed-pill {
  border: 0; background: transparent; color: #D4D4D8;
  padding: 3px 7px; border-radius: 5px; font-size: 11px; font-weight: 800;
  font-family: "SF Mono", Menlo, monospace; cursor: pointer;
  transition: all 0.12s ease;
}
.rv-speed-pill:hover { background: #2B2B33; color: #FFF; }
.rv-speed-pill.active { background: var(--amber); color: #141416; }
.rv-sub-group {
  display: inline-flex; align-items: center; gap: 2px;
  background: #141E28; border: 1px solid rgba(56, 189, 248, 0.36); border-radius: 8px; padding: 2px;
}
.rv-sub-pill {
  border: 0; background: transparent; color: #BAE6FD;
  padding: 3px 6.5px; border-radius: 5px; font-size: 11px; font-weight: 800;
  cursor: pointer; transition: all 0.12s ease; white-space: nowrap;
}
.rv-sub-pill:hover { background: rgba(56, 189, 248, 0.18); color: #FFF; }
.rv-sub-pill.active { background: #38BDF8; color: #082F49; }

/* Approval Progress Widget in Top-Right */
.rv-approval-wrap {
  display: flex; align-items: center; gap: 10px; flex: 1 1 auto; min-width: 0;
}
.rv-approval-text {
  font-size: 12px; font-weight: 800; display: flex; align-items: center; gap: 8px;
  white-space: nowrap; font-family: "SF Mono", Menlo, monospace;
}
.rv-approval-track {
  flex: 1 1 100px; max-width: 220px; height: 7px;
  background: #27272C; border-radius: 999px; overflow: hidden;
  border: 1px solid #36363D; display: flex;
}
.rv-approval-ok { height: 100%; background: var(--emerald); transition: width 0.2s ease; }
.rv-approval-todo { height: 100%; background: var(--coral); transition: width 0.2s ease; }

.rv-btn {
  background: #252529; color: #E4E4E7; border: 1px solid var(--border);
  padding: 4px 9px; border-radius: 7px; font-size: 11.5px; font-weight: 700;
  cursor: pointer; display: inline-flex; align-items: center; gap: 4px;
  transition: all 0.14s ease; white-space: nowrap;
}
.rv-btn:hover { border-color: var(--amber); color: #FFF; }
.rv-btn.active { background: var(--amber-soft); color: var(--amber); border-color: var(--amber-border); }
.rv-btn.amber { background: var(--amber); color: #141416; border-color: var(--amber); font-weight: 800; }
.rv-btn.amber:hover { filter: brightness(1.08); color: #141416; }
.rv-btn.emerald { background: var(--emerald-soft); color: #34D399; border-color: rgba(16,185,129,0.55); }
.rv-btn.emerald-solid { background: var(--emerald); color: #052e16; border-color: var(--emerald); font-weight: 900; }
.rv-btn.coral { background: var(--coral-soft); color: #FCA5A5; border-color: rgba(239,68,68,0.45); }
.rv-btn.copied { background: var(--emerald); color: #052e16; border-color: var(--emerald); }

.rv-main {
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  min-height: 0;
  overflow: hidden;
}

/* Left Stage (Exact 50% Left Half; Video Area >= 54% of Left Half => > 1/4 of Viewport) */
.rv-stage {
  width: 100%; min-width: 0;
  display: flex; flex-direction: column;
  background: #141416;
  border-right: 1px solid var(--border);
  min-height: 0;
  overflow: hidden;
}
.rv-player-area {
  flex: 0 0 auto;
  min-height: 55%;
  display: flex; align-items: center; justify-content: center;
  padding: 4px 4px;
  background: #0e0e10;
  border-bottom: 1px solid #2A2A2F;
}
.rv-player-frame {
  width: min(100%, calc(64vh * 16 / 9));
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid #343438;
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.52);
  background: #262626;
}

/* Current Playhead Action Dock */
.rv-playhead-bar {
  flex: 0 0 auto;
  padding: 7px 12px;
  background: #1B1B1F;
  border-bottom: 1px solid #2E2E34;
  border-left: 4px solid var(--amber);
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
}
.rv-ph-info { min-width: 0; flex: 1 1 210px; }
.rv-ph-meta {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  font-family: "SF Mono", Menlo, monospace; font-size: 11px; margin-bottom: 2px;
}
.rv-ph-id { color: var(--amber); font-weight: 900; background: var(--amber-soft); padding: 1px 6px; border-radius: 5px; }
.rv-ph-cl { color: #34D399; font-weight: 800; background: var(--emerald-soft); padding: 1px 6px; border-radius: 5px; }
.rv-ph-prim { color: #D4D4D8; background: #2B2B30; padding: 1px 6px; border-radius: 5px; }
.rv-ph-ts { color: var(--muted); }
.rv-ph-text {
  font-size: 13px; font-weight: 700; color: var(--text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.rv-ph-tts { font-size: 11px; color: #FDBA74; font-family: "SF Mono", Menlo, monospace; margin-top: 1px; }
.rv-ph-zh {
  font-size: 12px; font-weight: 600; color: #7DD3FC; margin-top: 2px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.rv-ph-actions { display: flex; align-items: center; gap: 5px; flex-shrink: 0; flex-wrap: wrap; }
.rv-step-group {
  display: inline-flex; align-items: center; gap: 1px;
  background: #121214; border: 1px solid #35353B; border-radius: 7px; padding: 2px;
}
.rv-step-btn {
  border: 0; background: transparent; color: #D4D4D8;
  padding: 3px 6px; border-radius: 5px; font-size: 11px; font-weight: 800;
  font-family: "SF Mono", Menlo, monospace; cursor: pointer;
}
.rv-step-btn:hover { background: #2A2A30; color: var(--amber); }

/* Expanded Lower Half Deck */
.rv-lower-deck {
  flex: 1 1 auto;
  min-height: 0;
  display: flex; flex-direction: column;
  background: #161619;
  overflow: hidden;
}
.rv-timeline-rack {
  flex: 0 0 auto;
  padding: 7px 12px 6px;
  background: #18181C;
  border-bottom: 1px solid #2C2C32;
  display: flex; flex-direction: column; gap: 5px;
}
.rv-ch-track {
  position: relative;
  display: flex; gap: 3px; height: 22px; width: 100%;
}
.rv-ch-seg {
  position: relative;
  height: 100%; min-width: 40px;
  border-radius: 5px;
  background: #25252B;
  border: 1px solid #383842;
  padding: 0 7px;
  display: flex; align-items: center; justify-content: space-between; gap: 5px;
  cursor: pointer; overflow: hidden;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.rv-ch-seg:hover { border-color: var(--amber); background: #2F2F37; }
.rv-ch-seg.active { border-color: var(--amber); background: rgba(254, 138, 0, 0.16); }
.rv-ch-seg-lbl {
  font-size: 10.5px; font-weight: 800; color: #E4E4E7;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.rv-ch-seg-ts { font-size: 10px; color: var(--muted); font-family: monospace; flex-shrink: 0; }
.rv-tl-needle {
  position: absolute; top: -2px; bottom: -2px; width: 2px;
  background: #FE8A00; box-shadow: 0 0 8px #FE8A00;
  pointer-events: none; z-index: 10; border-radius: 2px;
}

/* Interactive Real Audio Waveform Canvas Bar */
.rv-wf-wrap {
  position: relative;
  width: 100%; height: 38px;
  background: #111114;
  border: 1px solid #2F2F36;
  border-radius: 7px;
  overflow: hidden;
  cursor: ew-resize;
  touch-action: none;
}
.rv-wf-canvas { width: 100%; height: 100%; display: block; }
.rv-wf-tag {
  position: absolute; top: 3px; left: 6px;
  font-size: 9.5px; font-weight: 800; color: rgba(228, 228, 231, 0.55);
  font-family: "SF Mono", Menlo, monospace; pointer-events: none;
  background: rgba(17, 17, 20, 0.65); padding: 0 5px; border-radius: 4px;
}
.rv-wf-loop-badge {
  position: absolute; top: 3px; right: 6px;
  font-size: 10px; font-weight: 800; color: #34D399;
  font-family: "SF Mono", Menlo, monospace; pointer-events: none;
  background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(16, 185, 129, 0.5);
  padding: 0 6px; border-radius: 4px;
}

.rv-deck-tabs {
  flex: 0 0 auto;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 5px 12px;
  background: #1B1B1F;
  border-bottom: 1px solid #2B2B31;
}
.rv-deck-tab-group { display: flex; gap: 6px; align-items: center; }
.rv-deck-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 12px 14px;
}

/* Readable Multi-Scene Block Grid inside Lower Deck */
.rv-scene-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 7px;
}
.rv-sg-card {
  position: relative;
  background: #232328;
  border: 1px solid #35353D;
  border-radius: 8px;
  padding: 7px 9px 9px;
  cursor: pointer;
  display: flex; flex-direction: column; gap: 4px;
  overflow: hidden;
  transition: border-color 0.13s ease, background 0.13s ease, transform 0.12s ease;
}
.rv-sg-card:hover { border-color: var(--amber); background: #2B2B32; transform: translateY(-1px); }
.rv-sg-card.active {
  border-color: var(--amber);
  background: rgba(254, 138, 0, 0.14);
  box-shadow: 0 0 0 1px rgba(254, 138, 0, 0.35);
}
.rv-sg-card.approved { border-left: 3.5px solid var(--emerald); }
.rv-sg-card.has-note { border-left: 3.5px solid var(--coral); }
.rv-sg-top {
  display: flex; align-items: center; justify-content: space-between; gap: 4px;
  font-family: "SF Mono", Menlo, monospace;
}
.rv-sg-id { font-size: 12px; font-weight: 900; color: var(--amber); display: inline-flex; align-items: center; gap: 4px; }
.rv-sg-time { font-size: 10px; color: var(--muted); }
.rv-sg-mid {
  display: flex; align-items: center; justify-content: space-between; gap: 5px;
}
.rv-sg-prim {
  font-size: 10px; color: #D4D4D8; background: #18181B; border: 1px solid #323239;
  padding: 1px 5px; border-radius: 4px; font-family: monospace;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 118px;
}
.rv-sg-lead {
  font-size: 11.5px; color: #E4E4E7; line-height: 1.32;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.rv-sg-prog {
  position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: #1A1A1E;
}
.rv-sg-prog-fill { height: 100%; background: var(--amber); transition: width 0.08s linear; }

/* Active Scene Detail Inspector inside Lower Deck */
.rv-detail-grid {
  display: grid; grid-template-columns: 1fr 1fr; gap: 10px;
}
.rv-detail-box {
  background: #222227; border: 1px solid #34343C; border-radius: 9px;
  padding: 10px 12px; display: flex; flex-direction: column; gap: 6px;
}
.rv-detail-title {
  font-size: 11.5px; font-weight: 800; color: var(--amber);
  display: flex; align-items: center; justify-content: space-between;
  border-bottom: 1px solid #32323A; padding-bottom: 5px;
}
.rv-kv-row {
  display: flex; gap: 8px; font-size: 12px; line-height: 1.4;
  padding: 4px 6px; border-radius: 6px; background: #19191D;
  cursor: pointer;
}
.rv-kv-row:hover { background: #282830; }
.rv-kv-k { color: var(--muted); font-family: monospace; flex-shrink: 0; min-width: 80px; }
.rv-kv-v { color: #F5F5F7; font-weight: 600; word-break: break-word; }

/* Storyboard Wall View */
.rv-sb-view {
  flex: 1 1 auto; overflow-y: auto; padding: 16px 20px;
  display: flex; flex-direction: column; gap: 14px;
}
.rv-sb-img { width: 100%; border-radius: 12px; border: 1px solid var(--border); cursor: zoom-in; }
.rv-sb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(215px, 1fr)); gap: 10px; }
.rv-sb-card {
  background: var(--card); border: 1px solid var(--border); border-radius: 10px;
  padding: 10px 11px; cursor: pointer; display: flex; flex-direction: column; gap: 5px;
  transition: border-color 0.14s ease, transform 0.14s ease;
}
.rv-sb-card:hover { border-color: var(--amber); transform: translateY(-1px); }
.rv-sb-card.active { border-color: var(--amber); background: #342B20; }

/* Right Inspector (Exact 50% Right Half) */
.rv-inspector {
  width: 100%; min-width: 0;
  display: flex; flex-direction: column; min-height: 0;
  background: var(--surface);
}
.rv-filters {
  flex: 0 0 auto;
  padding: 8px 12px;
  background: #1C1C1F;
  border-bottom: 1px solid var(--border);
  display: flex; flex-direction: column; gap: 6px;
}
.rv-filter-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.rv-search {
  flex: 1 1 140px;
  background: #131315; color: #FFF; border: 1px solid var(--border);
  border-radius: 7px; padding: 5px 9px; font-size: 12px; outline: none;
}
.rv-search:focus { border-color: var(--amber); }
.rv-ch-pills { display: flex; gap: 5px; flex-wrap: wrap; }
.rv-ch-pill {
  background: #28282D; color: #D4D4D8; border: 1px solid var(--border);
  padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; cursor: pointer;
}
.rv-ch-pill.active, .rv-ch-pill:hover {
  background: var(--amber-soft); color: var(--amber); border-color: var(--amber-border);
}

.rv-list { flex: 1 1 auto; overflow-y: auto; padding: 10px 12px 58vh; position: relative; }
.rv-ch-banner {
  display: flex; align-items: center; justify-content: space-between;
  margin: 12px 0 7px; padding: 6px 11px;
  background: #19191C; border-left: 4px solid var(--amber); border-radius: 7px;
  cursor: pointer;
}
.rv-ch-banner:first-child { margin-top: 0; }
.rv-ch-banner:hover { background: #202025; }
.rv-ch-name { font-size: 12.5px; font-weight: 800; }
.rv-ch-meta { font-size: 11px; color: var(--amber); font-family: monospace; font-weight: 700; }

.rv-scene-card {
  background: var(--card); border: 1px solid var(--border); border-radius: 10px;
  margin-bottom: 9px; overflow: hidden;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.rv-scene-card.playing-now {
  border-color: var(--amber);
  box-shadow: 0 0 0 1px rgba(254, 138, 0, 0.35);
}
.rv-scene-card.approved { border-left: 4px solid var(--emerald); }
.rv-scene-card.has-note { border-left: 4px solid var(--coral); }
.rv-scene-head {
  display: flex; align-items: center; justify-content: space-between; gap: 5px; flex-wrap: wrap;
  padding: 7px 10px; background: #26262A; border-bottom: 1px solid var(--border);
}
.rv-scene-left { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; cursor: pointer; }
.rv-sc-num { font-size: 11px; color: var(--muted); font-family: monospace; font-weight: 700; }
.rv-sc-id {
  font-size: 12.5px; font-weight: 900; color: var(--amber); font-family: "SF Mono", Menlo, monospace;
  background: var(--amber-soft); padding: 1px 6px; border-radius: 5px;
}
.rv-sc-prim {
  font-size: 10.5px; color: #D4D4D8; background: #1D1D20; border: 1px solid #3A3A40;
  padding: 1px 5px; border-radius: 5px; font-family: monospace;
}
.rv-sc-diff {
  font-size: 9.5px; font-weight: 900; background: var(--amber); color: #141416;
  padding: 1px 5px; border-radius: 4px; font-family: monospace;
}
.rv-sc-ts { font-size: 10.5px; color: var(--muted); font-family: monospace; }
.rv-sc-btns { display: flex; align-items: center; gap: 4px; }
.rv-mini {
  background: #1D1D20; color: #E4E4E7; border: 1px solid #424249;
  padding: 2.5px 7px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;
}
.rv-mini:hover { border-color: var(--amber); color: var(--amber); }
.rv-mini.active { background: var(--amber-soft); color: var(--amber); border-color: var(--amber-border); }
.rv-mini.ok { background: var(--emerald-soft); color: #34D399; border-color: rgba(16,185,129,0.55); }
.rv-mini.ok-solid { background: var(--emerald); color: #052e16; border-color: var(--emerald); font-weight: 900; }

.rv-note-editor {
  padding: 7px 10px; background: #202024; border-bottom: 1px solid var(--border);
  display: flex; flex-direction: column; gap: 6px;
}
.rv-chip-row { display: flex; flex-wrap: wrap; gap: 5px; }
.rv-chip {
  background: #2C2C32; color: #D4D4D8; border: 1px solid #45454D;
  padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; cursor: pointer;
}
.rv-chip:hover { border-color: var(--amber); color: var(--amber); }
.rv-chip.selected { background: var(--amber); color: #141416; border-color: var(--amber); }
.rv-input {
  width: 100%; background: #141416; color: #FFF; border: 1px solid #44444B;
  border-radius: 6px; padding: 6px 9px; font-size: 12.5px; outline: none;
}
.rv-input:focus { border-color: var(--amber); }

.rv-clause-row {
  padding: 6.5px 10px; border-bottom: 1px solid #35353B;
  display: flex; flex-direction: column; gap: 5px;
  transition: background 0.12s ease;
}
.rv-clause-row:last-child { border-bottom: none; }
.rv-clause-row.playing-now {
  background: rgba(254, 138, 0, 0.13);
  box-shadow: inset 3px 0 0 var(--amber);
}
.rv-clause-row.has-note { background: rgba(239, 68, 68, 0.08); }
.rv-cl-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.rv-cl-main { flex: 1 1 auto; min-width: 0; cursor: pointer; }
.rv-cl-line { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.rv-cl-idx {
  font-size: 10.5px; font-weight: 900; color: #34D399; font-family: monospace;
  background: var(--emerald-soft); padding: 1px 5px; border-radius: 4px; flex-shrink: 0;
}
.rv-cl-ts { font-size: 10.5px; color: var(--muted); font-family: monospace; flex-shrink: 0; }
.rv-cl-text { font-size: 13px; font-weight: 600; color: #F5F5F7; line-height: 1.45; }
.rv-cl-main:hover .rv-cl-text { color: var(--amber); }
.rv-cl-tts {
  margin-top: 2px; font-size: 11px; color: #FDBA74;
  background: rgba(254,138,0,0.1); border: 1px solid rgba(254,138,0,0.26);
  padding: 1px 6px; border-radius: 5px; display: inline-block;
  font-family: "SF Mono", Menlo, monospace;
}
.rv-cl-zh {
  margin-top: 3px; font-size: 12px; font-weight: 500; color: #7DD3FC;
  line-height: 1.42;
}
.rv-en-hl {
  background: rgba(254, 138, 0, 0.2);
  color: #FDBA74;
  border-radius: 4px;
  padding: 0 4px;
  font-family: "SF Mono", Menlo, monospace;
  font-weight: 700;
}
.rv-empty-state {
  margin-top: 28px; padding: 24px 16px;
  border: 1px dashed var(--border); border-radius: 10px;
  background: #1B1B1F; color: var(--muted);
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  font-size: 12.5px; text-align: center;
}
.rv-cl-acts { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }

/* Sticky Basket */
.rv-basket {
  flex: 0 0 auto;
  background: #141416; border-top: 2px solid var(--amber);
  padding: 8px 12px 10px;
  display: flex; flex-direction: column; gap: 6px;
}
.rv-basket-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
.rv-basket-title { font-size: 12.5px; font-weight: 900; display: flex; align-items: center; gap: 6px; }
.rv-count-pill {
  background: var(--amber); color: #141416; font-size: 11px; font-weight: 900;
  padding: 1px 7px; border-radius: 999px;
}
.rv-basket-area {
  width: 100%; height: 80px;
  background: #0C0C0E; color: #EAEAEA; border: 1px solid var(--border);
  border-radius: 7px; padding: 6px 9px; font-size: 12px; line-height: 1.48;
  resize: vertical; font-family: "SF Mono", "PingFang SC", monospace;
}
.rv-toast {
  position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%) translateY(10px);
  background: #09090B; color: #34D399; border: 1.5px solid var(--emerald);
  padding: 7px 16px; border-radius: 10px; font-size: 12.5px; font-weight: 800;
  opacity: 0; pointer-events: none; transition: all 0.16s ease; z-index: 999;
}
.rv-toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }

@media (max-width: 1080px) {
  .rv-topbar { height: auto; display: flex; flex-wrap: wrap; }
  .rv-topbar-left, .rv-topbar-right { width: 100%; min-width: 0; border-right: 0; padding: 6px 12px; }
  .rv-main { display: flex; flex-direction: column; }
  .rv-stage { width: 100%; min-width: 0; height: 54%; border-right: 0; border-bottom: 1px solid var(--border); }
  .rv-player-area { min-height: 0; }
  .rv-inspector { width: 100%; min-width: 0; height: 46%; }
}
`;
