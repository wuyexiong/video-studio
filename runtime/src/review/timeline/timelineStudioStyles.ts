export const TIMELINE_STUDIO_STYLES = `
/* ============================================================================
   NLE Timeline Studio Page — Vercel Monochrome Shell + Pro NLE Color Tracks
   ============================================================================ */
.nle-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100vw;
  background: var(--bg);
  color: var(--text);
  overflow: hidden;
  user-select: none;
}

.nle-topbar {
  flex: 0 0 auto;
  height: 46px;
  background: var(--bg);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 12px;
  min-width: 0;
}
.vs-macos-inset .nle-topbar {
  padding-left: 78px;
  -webkit-app-region: drag;
}
.vs-macos-inset .nle-topbar button,
.vs-macos-inset .nle-topbar input,
.vs-macos-inset .nle-topbar select,
.vs-macos-inset .nle-topbar .rv-sub-group,
.vs-macos-inset .nle-topbar .vs-edition-pills {
  -webkit-app-region: no-drag;
}
.nle-topbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 240px;
  overflow: hidden;
}
.nle-topbar-center {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.nle-topbar-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex: 1 1 200px;
  min-width: 0;
}
.nle-page-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text);
  background: var(--card);
  border: 1px solid var(--border-strong);
  padding: 2.5px 8px;
  border-radius: 6px;
  flex-shrink: 0;
}
.nle-tc-readout {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 3px 10px;
  font-family: "SF Mono", "Geist Mono", Menlo, monospace;
  font-variant-numeric: tabular-nums;
}
.nle-tc-cur {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--text-strong);
  letter-spacing: 0.02em;
}
.nle-tc-sep {
  font-size: 11px;
  color: var(--dim);
}
.nle-tc-total {
  font-size: 11.5px;
  color: var(--muted);
}
.nle-spec-pill {
  font-size: 10.5px;
  color: var(--muted);
  font-family: "SF Mono", Menlo, monospace;
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--surface);
  border: 1px solid var(--border);
  white-space: nowrap;
}

/* Main Vertical Split: Upper 3-Pane Stage + Horizontal Resizer + Lower Multi-Track */
.nle-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.nle-upper {
  flex: 0 0 auto;
  min-height: 220px;
  display: flex;
  min-width: 0;
  overflow: hidden;
  background: var(--bg);
}

/* Horizontal Splitter between Upper Stage and Lower Timeline */
.nle-h-splitter {
  flex: 0 0 6px;
  cursor: row-resize;
  background: var(--surface);
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.12s ease;
}
.nle-h-splitter::after {
  content: "";
  width: 36px;
  height: 2px;
  border-radius: 999px;
  background: var(--border-strong);
  transition: background 0.12s ease, width 0.12s ease;
}
.nle-h-splitter:hover,
.nle-h-splitter.dragging {
  background: var(--card-hover);
}
.nle-h-splitter:hover::after,
.nle-h-splitter.dragging::after {
  background: var(--muted);
  width: 56px;
}

/* Left Pane: Collapsible Media Pool / Outline */
.nle-media-pool {
  flex: 0 0 246px;
  width: 246px;
  min-width: 210px;
  border-right: 1px solid var(--border);
  background: var(--surface);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.nle-pane-hdr {
  flex: 0 0 auto;
  height: 34px;
  padding: 0 10px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.nle-pane-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--text);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  letter-spacing: 0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.nle-pane-count {
  font-size: 10px;
  font-family: "SF Mono", Menlo, monospace;
  color: var(--muted);
  background: var(--card);
  border: 1px solid var(--border);
  padding: 0 5px;
  border-radius: 999px;
}
.nle-pool-controls {
  flex: 0 0 auto;
  padding: 7px 8px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.nle-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
}
.nle-search-icon {
  position: absolute;
  left: 8px;
  color: var(--dim);
  pointer-events: none;
}
.nle-search-input {
  width: 100%;
  height: 26px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 0 24px 0 26px;
  color: var(--text);
  font-size: 11px;
  outline: none;
  user-select: text;
}
.nle-search-input:focus {
  border-color: var(--border-strong);
  background: var(--card-hover);
}
.nle-search-clear {
  position: absolute;
  right: 4px;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  padding: 2px;
  display: inline-flex;
  align-items: center;
}
.nle-search-clear:hover { color: var(--text-strong); }
.nle-pool-tabs {
  display: flex;
  gap: 3px;
}
.nle-pool-tab {
  flex: 1 1 0;
  border: 1px solid transparent;
  background: transparent;
  color: var(--muted);
  font-size: 10.5px;
  font-weight: 500;
  padding: 3px 4px;
  border-radius: 5px;
  cursor: pointer;
  white-space: nowrap;
  text-align: center;
  transition: all 0.12s ease;
}
.nle-pool-tab:hover { color: var(--text); background: var(--card-hover); }
.nle-pool-tab.active {
  background: var(--active-bg);
  color: var(--text-strong);
  border-color: var(--active-border);
  font-weight: 600;
}
.nle-pool-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 6px 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.nle-pool-sec-hdr {
  font-size: 10px;
  font-weight: 600;
  color: var(--dim);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  padding: 2px 2px 4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.nle-asset-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.nle-asset-item {
  width: 100%;
  text-align: left;
  border: 1px solid var(--border);
  background: var(--card);
  border-radius: 6px;
  padding: 6px 7px;
  cursor: pointer;
  display: flex;
  align-items: flex-start;
  gap: 7px;
  color: var(--text);
  transition: background 0.1s ease, border-color 0.1s ease;
}
.nle-asset-item:hover {
  background: var(--card-hover);
  border-color: var(--border-strong);
}
.nle-asset-item.active {
  background: var(--active-bg);
  border-color: #FFFFFF;
}
.nle-asset-item.disabled-row {
  opacity: 0.65;
  border-style: dashed;
}
.nle-asset-dot {
  width: 3px;
  align-self: stretch;
  border-radius: 999px;
  flex-shrink: 0;
}
.nle-asset-main {
  flex: 1 1 auto;
  min-width: 0;
}
.nle-asset-name {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-strong);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  display: flex;
  align-items: center;
  gap: 5px;
}
.nle-asset-meta {
  font-size: 10px;
  color: var(--muted);
  font-family: "SF Mono", Menlo, monospace;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
}
.nle-asset-usage {
  font-size: 10px;
  font-family: "SF Mono", Menlo, monospace;
  color: var(--muted);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 1px 4px;
  flex-shrink: 0;
}
.nle-asset-warn {
  color: #FBBF24;
  font-size: 10px;
  font-weight: 600;
}

/* Center Pane: Program Monitor + Compact NLE Transport */
.nle-monitor-pane {
  flex: 1 1 auto;
  min-width: 340px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--bg);
  overflow: hidden;
}
.nle-monitor-stage {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 10px 14px 6px;
  position: relative;
  overflow: hidden;
}
.nle-monitor-frame {
  flex: 0 0 auto;
  aspect-ratio: 16 / 9;
  max-width: 100%;
  max-height: 100%;
  background: #000000;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.55);
  position: relative;
}
.nle-transport {
  flex: 0 0 auto;
  min-height: 38px;
  padding: 4px 12px 6px;
  border-top: 1px solid var(--border);
  background: var(--surface);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: nowrap;
  overflow-x: auto;
}
.nle-transport-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}
.nle-vu-wrap {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 6px;
  height: 22px;
  border-radius: 5px;
  background: var(--card);
  border: 1px solid var(--border);
  transition: opacity 0.14s ease;
}
.nle-vu-wrap.idle {
  opacity: 0.42;
}
.nle-vu-label {
  font-size: 9.5px;
  font-family: "SF Mono", Menlo, monospace;
  color: var(--dim);
}
.nle-vu-bars {
  display: inline-flex;
  align-items: flex-end;
  gap: 1.5px;
  height: 12px;
  width: 34px;
}
.nle-vu-bar {
  flex: 1 1 0;
  border-radius: 1px;
  background: #22C55E;
  transition: height 0.06s linear;
}
.nle-vu-bar.hot { background: #F59E0B; }
.nle-vu-bar.peak { background: #EF4444; }

/* Right Pane: Clip & Track Inspector */
.nle-inspector {
  flex: 0 0 326px;
  width: 326px;
  min-width: 270px;
  border-left: 1px solid var(--border);
  background: var(--surface);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.nle-insp-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  user-select: text;
}
.nle-insp-hero {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.nle-insp-hero-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.nle-track-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  font-weight: 700;
  font-family: "SF Mono", Menlo, monospace;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid transparent;
  letter-spacing: 0.02em;
}
.nle-insp-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-strong);
  line-height: 1.35;
  word-break: break-word;
}
.nle-insp-tc-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 10.5px;
  font-family: "SF Mono", Menlo, monospace;
  color: var(--muted);
}
.nle-insp-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding-top: 2px;
}
.nle-insp-card {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.nle-insp-sec-title {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  letter-spacing: 0.02em;
}
.nle-kv-grid {
  display: grid;
  grid-template-columns: minmax(76px, auto) 1fr;
  gap: 5px 10px;
  font-size: 11px;
  align-items: baseline;
}
.nle-kv-k {
  color: var(--dim);
  font-size: 10.5px;
  white-space: nowrap;
}
.nle-kv-v {
  color: var(--text);
  font-family: "SF Mono", Menlo, monospace;
  font-size: 10.5px;
  word-break: break-all;
}
.nle-kv-v.prose {
  font-family: inherit;
  font-size: 11.5px;
  line-height: 1.45;
  word-break: break-word;
}
.nle-char-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-height: 150px;
  overflow-y: auto;
  padding-top: 2px;
}
.nle-char-chip {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  padding: 2.5px 5px;
  border-radius: 4px;
  background: var(--surface);
  border: 1px solid var(--border);
  cursor: pointer;
  min-width: 28px;
}
.nle-char-chip:hover {
  border-color: var(--border-strong);
  background: var(--card-hover);
}
.nle-char-txt {
  font-size: 11px;
  color: var(--text-strong);
  font-weight: 500;
}
.nle-char-ms {
  font-size: 9px;
  font-family: "SF Mono", Menlo, monospace;
  color: var(--muted);
}
.nle-note-box {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.nle-note-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.nle-note-tag {
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--muted);
  font-size: 10.5px;
  padding: 2px 7px;
  border-radius: 999px;
  cursor: pointer;
}
.nle-note-tag:hover { color: var(--text-strong); border-color: var(--border-strong); }
.nle-note-tag.active {
  background: rgba(229, 72, 77, 0.18);
  border-color: rgba(229, 72, 77, 0.6);
  color: #FF8084;
  font-weight: 600;
}
.nle-note-textarea {
  width: 100%;
  min-height: 54px;
  resize: vertical;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 6px 8px;
  color: var(--text);
  font-size: 11.5px;
  font-family: inherit;
  line-height: 1.45;
  outline: none;
}
.nle-note-textarea:focus { border-color: var(--border-strong); }

/* ============================================================================
   Lower Full-Width Multi-Track NLE Timeline
   ============================================================================ */
.nle-timeline-wrap {
  flex: 1 1 auto;
  min-height: 200px;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  overflow: hidden;
}
.nle-tl-toolbar {
  flex: 0 0 auto;
  height: 34px;
  padding: 0 10px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.nle-tl-tb-left,
.nle-tl-tb-right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.nle-zoom-slider {
  width: 110px;
  accent-color: #FFFFFF;
  cursor: pointer;
}
.nle-zoom-val {
  font-size: 10.5px;
  font-family: "SF Mono", Menlo, monospace;
  color: var(--muted);
  min-width: 44px;
  text-align: right;
}
.nle-hover-status {
  font-size: 10.5px;
  font-family: "SF Mono", Menlo, monospace;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 300px;
}

/* Split Header + Scrollable Lanes Container */
.nle-tl-grid {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  overflow: hidden;
  position: relative;
}

/* Left Fixed Track Headers Column */
.nle-track-headers {
  flex: 0 0 156px;
  width: 156px;
  background: var(--surface);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  z-index: 6;
}
.nle-ruler-corner {
  flex: 0 0 28px;
  height: 28px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  padding: 0 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10px;
  font-family: "SF Mono", Menlo, monospace;
  color: var(--dim);
}
.nle-headers-body {
  flex: 1 1 auto;
  overflow: hidden;
}
.nle-track-hdr {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px 0 6px;
  border-bottom: 1px solid #161616;
  background: var(--surface);
  cursor: pointer;
  transition: background 0.1s ease;
}
.nle-track-hdr:hover { background: var(--card-hover); }
.nle-track-hdr-bar {
  width: 3px;
  height: 62%;
  border-radius: 999px;
  flex-shrink: 0;
}
.nle-track-code {
  font-size: 10px;
  font-weight: 700;
  font-family: "SF Mono", Menlo, monospace;
  width: 22px;
  text-align: center;
  padding: 1px 0;
  border-radius: 3px;
  flex-shrink: 0;
}
.nle-track-name {
  font-size: 11px;
  font-weight: 500;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1 1 auto;
}
.nle-track-cnt {
  font-size: 9.5px;
  font-family: "SF Mono", Menlo, monospace;
  color: var(--dim);
  flex-shrink: 0;
}

/* Right Scrollable Multi-Track Viewport */
.nle-lanes-viewport {
  flex: 1 1 auto;
  min-width: 0;
  overflow-x: auto;
  overflow-y: auto;
  position: relative;
  background: var(--bg);
}
.nle-lanes-content {
  position: relative;
  min-height: 100%;
}

/* Sticky Timecode Ruler */
.nle-ruler-sticky {
  position: sticky;
  top: 0;
  height: 28px;
  z-index: 10;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  cursor: ew-resize;
}
.nle-ruler-tick {
  position: absolute;
  bottom: 0;
  width: 1px;
  background: #2A2A2A;
  pointer-events: none;
}
.nle-ruler-tick.major {
  height: 11px;
  background: #4A4A4A;
}
.nle-ruler-tick.minor {
  height: 5px;
  background: #242424;
}
.nle-ruler-lbl {
  position: absolute;
  top: 4px;
  font-size: 9.5px;
  font-family: "SF Mono", Menlo, monospace;
  color: var(--muted);
  transform: translateX(5px);
  white-space: nowrap;
  pointer-events: none;
}
.nle-loop-band {
  position: absolute;
  top: 0;
  bottom: 0;
  background: rgba(255, 255, 255, 0.12);
  border-left: 1.5px solid #FFFFFF;
  border-right: 1.5px solid #FFFFFF;
  pointer-events: none;
  z-index: 2;
}

/* Individual Horizontal Track Lane */
.nle-lane {
  position: relative;
  border-bottom: 1px solid #161616;
  overflow: clip;
  background: #050505;
}
.nle-lane:nth-child(even) {
  background: #090909;
}
.nle-lane-empty {
  position: sticky;
  left: 14px;
  display: inline-flex;
  align-items: center;
  height: 100%;
  font-size: 10.5px;
  color: var(--dim);
  pointer-events: none;
}

/* Base NLE Colored Clip Block */
.nle-clip {
  position: absolute;
  top: 3px;
  bottom: 3px;
  border-radius: 5px;
  border: 1px solid transparent;
  overflow: hidden;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 2px 6px;
  min-width: 4px;
  transition: filter 0.08s ease, box-shadow 0.08s ease;
}
.nle-clip:hover {
  filter: brightness(1.16);
  z-index: 4;
}
.nle-clip.selected {
  box-shadow: 0 0 0 1.5px #FFFFFF, 0 2px 12px rgba(0, 0, 0, 0.65);
  filter: brightness(1.18);
  z-index: 6;
}
.nle-clip.asset-hl {
  box-shadow: 0 0 0 1.5px #FDE047, 0 0 12px rgba(253, 224, 71, 0.35);
  z-index: 5;
}
.nle-clip-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}
.nle-clip-title {
  font-size: 10.5px;
  font-weight: 600;
  color: #FFFFFF;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.2;
}
.nle-clip-sub {
  font-size: 9.5px;
  color: rgba(255, 255, 255, 0.72);
  font-family: "SF Mono", Menlo, monospace;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.2;
  margin-top: 1px;
}
.nle-clip-dur {
  font-size: 9px;
  font-family: "SF Mono", Menlo, monospace;
  color: rgba(255, 255, 255, 0.74);
  flex-shrink: 0;
}
.nle-clip-pill {
  font-size: 8.5px;
  font-weight: 700;
  font-family: "SF Mono", Menlo, monospace;
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(0, 0, 0, 0.38);
  color: #FFFFFF;
  flex-shrink: 0;
}

/* M: Chapter Markers */
.nle-clip-chapter {
  top: 2px;
  bottom: 2px;
  background: linear-gradient(180deg, rgba(71, 85, 105, 0.34), rgba(51, 65, 85, 0.24));
  border-color: rgba(148, 163, 184, 0.42);
  border-left: 3px solid #CBD5E1;
}
.nle-note-pin {
  position: absolute;
  top: 2px;
  bottom: 2px;
  width: 10px;
  margin-left: -5px;
  cursor: pointer;
  z-index: 8;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.nle-note-pin-head {
  width: 9px;
  height: 9px;
  border-radius: 2px;
  transform: rotate(45deg);
  background: #FF4D4F;
  border: 1px solid #FFFFFF;
  margin-top: 3px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.7);
}
.nle-note-pin:hover .nle-note-pin-head,
.nle-note-pin.selected .nle-note-pin-head {
  transform: rotate(45deg) scale(1.22);
  background: #FF7875;
}

/* T1: Subtitle Clips (Classic CapCut / PR Orange-Amber) */
.nle-clip-subtitle {
  background: linear-gradient(180deg, rgba(217, 119, 6, 0.36), rgba(180, 83, 9, 0.28));
  border-color: rgba(245, 158, 11, 0.65);
  border-top: 2px solid #F59E0B;
}
.nle-clip-subtitle.has-note {
  border-color: #FF6166;
}
.nle-clip-pause {
  top: 8px;
  bottom: 8px;
  background: repeating-linear-gradient(
    -45deg,
    rgba(255, 255, 255, 0.05),
    rgba(255, 255, 255, 0.05) 3px,
    rgba(255, 255, 255, 0.015) 3px,
    rgba(255, 255, 255, 0.015) 6px
  );
  border: 1px dashed rgba(161, 161, 170, 0.35);
  border-radius: 3px;
  padding: 0 3px;
  align-items: center;
}
.nle-clip-pause .nle-clip-dur {
  color: #A1A1AA;
  font-size: 8.5px;
}

/* V3: Avatar / HUD Overlay Clips (Cyan) */
.nle-clip-overlay {
  background: linear-gradient(180deg, rgba(8, 145, 178, 0.34), rgba(14, 116, 144, 0.24));
  border-color: rgba(34, 211, 238, 0.55);
  border-top: 2px solid #22D3EE;
}
.nle-clip-overlay.kind-hud {
  background: linear-gradient(180deg, rgba(6, 182, 212, 0.16), rgba(8, 145, 178, 0.10));
  border-color: rgba(34, 211, 238, 0.32);
  border-style: dashed;
}

/* V2: Media Footage / Image Clips (Indigo-Blue) */
.nle-clip-media {
  background: linear-gradient(180deg, rgba(79, 70, 229, 0.42), rgba(67, 56, 202, 0.28));
  border-color: rgba(129, 140, 248, 0.7);
  border-top: 2px solid #818CF8;
}

/* V1: Primary Video / Scene Clips (Classic PR/CapCut Blue) */
.nle-clip-video {
  background: linear-gradient(180deg, rgba(37, 99, 235, 0.42), rgba(29, 78, 216, 0.30));
  border-color: rgba(96, 165, 250, 0.72);
  border-top: 2px solid #60A5FA;
  justify-content: space-between;
  padding: 4px 7px;
}
.nle-clip-video.status-approved {
  border-bottom: 2px solid #46A758;
}
.nle-clip-video.status-flagged {
  border-bottom: 2px solid #E5484D;
}
.nle-transition-mark {
  position: absolute;
  top: 50%;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  margin-top: -4px;
  transform: rotate(45deg);
  background: #1E3A8A;
  border: 1px solid #93C5FD;
  pointer-events: none;
  z-index: 5;
}

/* A1: Voiceover Clips + Viewport-Locked Canvas Waveform (Classic Green) */
.nle-wave-canvas-sticky {
  position: sticky;
  left: 0;
  display: block;
  pointer-events: none;
  z-index: 2;
}
.nle-wave-canvas-played {
  position: sticky;
  left: 0;
  display: block;
  pointer-events: none;
  z-index: 2;
}
.nle-clip-voice {
  background: linear-gradient(180deg, rgba(22, 163, 74, 0.26), rgba(21, 128, 61, 0.18));
  border-color: rgba(74, 222, 128, 0.58);
  border-top: 2px solid #4ADE80;
  justify-content: flex-start;
  padding: 2px 5px;
  z-index: 3;
}
.nle-clip-voice .nle-clip-title {
  font-size: 9.5px;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
}

/* A2: SFX Clips (Classic Purple) */
.nle-clip-sfx {
  background: linear-gradient(180deg, rgba(147, 51, 234, 0.44), rgba(126, 34, 206, 0.30));
  border-color: rgba(192, 132, 252, 0.72);
  border-top: 2px solid #C084FC;
}
.nle-clip-sfx.warn {
  border-color: #FBBF24;
  border-top-color: #FBBF24;
}
.nle-sfx-ext-lbl {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  font-size: 9.5px;
  font-family: "SF Mono", Menlo, monospace;
  color: #D8B4FE;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  z-index: 4;
  opacity: 0.9;
}
.nle-sfx-ext-lbl:hover,
.nle-sfx-ext-lbl.selected {
  color: #FFFFFF;
  opacity: 1;
}
.nle-sfx-ext-lbl.warn {
  color: #FDE047;
}

/* A3: BGM / Ambient Bed Clips (Teal-Green + Ducking Envelope) */
.nle-clip-bgm {
  background: linear-gradient(180deg, rgba(13, 148, 136, 0.34), rgba(15, 118, 110, 0.22));
  border-color: rgba(45, 212, 191, 0.62);
  border-top: 2px solid #2DD4BF;
  overflow: clip;
  z-index: 3;
}

/* Full-Height NLE Playhead Cursor */
.nle-playhead {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  pointer-events: none;
  z-index: 20;
}
.nle-playhead-line {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -0.75px;
  width: 1.5px;
  background: #FF4D4F;
  box-shadow: 0 0 8px rgba(255, 77, 79, 0.55);
}
.nle-playhead-cap {
  position: sticky;
  top: 0;
  margin-left: -5px;
  width: 10px;
  height: 11px;
  background: #FF4D4F;
  clip-path: polygon(0 0, 100% 0, 100% 60%, 50% 100%, 0 60%);
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.8));
}

/* Responsive Compact Adjustment for 1080x700 Minimum Window */
@media (max-width: 1220px) {
  .nle-topbar {
    gap: 6px;
    padding: 0 8px;
  }
  .vs-macos-inset .nle-topbar {
    padding-left: 78px;
  }
  .nle-topbar-right {
    gap: 4px;
  }
  .nle-topbar .rv-btn {
    padding: 4px 6px;
    font-size: 11px;
    gap: 3.5px;
  }
  .nle-page-badge,
  .nle-spec-pill {
    display: none;
  }
  .nle-media-pool {
    flex: 0 0 202px;
    width: 202px;
    min-width: 186px;
  }
  .nle-inspector {
    flex: 0 0 272px;
    width: 272px;
    min-width: 248px;
  }
  .nle-track-headers {
    flex: 0 0 146px;
    width: 146px;
  }
  .nle-transport {
    padding: 4px 8px 5px;
    gap: 4px;
  }
  .nle-vu-wrap {
    display: none;
  }
  .nle-transport .rv-speed-pill {
    min-width: 34px;
    padding: 2px 3px;
    font-size: 9.5px;
  }
  .nle-loop-lbl {
    display: none;
  }
}

/* Narrow Window Collapse <= 920px (Zero Horizontal Clipping) */
@media (max-width: 920px) {
  .nle-page-badge {
    display: none;
  }
  .nle-media-pool {
    flex: 0 0 176px;
    width: 176px;
    min-width: 160px;
  }
  .nle-monitor-pane {
    min-width: 260px;
  }
  .nle-inspector {
    flex: 0 0 232px;
    width: 232px;
    min-width: 210px;
  }
  .nle-track-headers {
    flex: 0 0 128px;
    width: 128px;
  }
  .nle-hover-status {
    display: none;
  }
}

@media (max-width: 760px) {
  .nle-upper {
    flex-direction: column;
    overflow-y: auto;
  }
  .nle-media-pool,
  .nle-inspector {
    flex: 0 0 auto;
    width: 100%;
    min-width: 0;
    max-height: 180px;
    border-right: 0;
    border-left: 0;
    border-top: 1px solid var(--border);
  }
  .nle-monitor-pane {
    min-width: 0;
    min-height: 200px;
  }
}
`;
