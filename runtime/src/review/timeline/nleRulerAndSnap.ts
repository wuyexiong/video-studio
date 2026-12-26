/**
 * SMPTE timecode, windowed ruler tick generation, magnetic snap search,
 * logarithmic zoom math, and 16:9 monitor fit helpers for NLE Timeline Studio.
 */
import type { NleTimelineModel, RulerTick } from './nleTypes';

export function formatSmpteTimecode(sec: number, fps = 30, alwaysShowHours = false): string {
  const safeFps = Math.max(1, Math.round(fps || 30));
  const safeSec = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalFrames = Math.round(safeSec * safeFps);
  const ff = totalFrames % safeFps;
  const totalWholeSec = Math.floor(totalFrames / safeFps);
  const ss = totalWholeSec % 60;
  const mm = Math.floor(totalWholeSec / 60) % 60;
  const hh = Math.floor(totalWholeSec / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (alwaysShowHours || hh > 0) {
    return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
  }
  return `${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

export function formatRulerTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const roundedTenths = Math.round(safe * 10);
  const mm = Math.floor(roundedTenths / 600);
  const remTenths = roundedTenths % 600;
  const wholeSec = Math.floor(remTenths / 10);
  const tenth = remTenths % 10;
  const ssStr =
    tenth === 0 ? String(wholeSec).padStart(2, '0') : `${String(wholeSec).padStart(2, '0')}.${tenth}`;
  return `${String(mm).padStart(2, '0')}:${ssStr}`;
}

export function computeRulerTicks(
  pxPerSec: number,
  totalDurationSec: number,
  fps = 30,
  windowStartSec?: number,
  windowEndSec?: number
): RulerTick[] {
  const safePx = Math.max(0.1, pxPerSec);
  const steps = [0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  let majorStep = 10;
  for (const cand of steps) {
    if (cand * safePx >= 78) {
      majorStep = cand;
      break;
    }
    majorStep = cand;
  }
  const subDivs = majorStep >= 10 ? 5 : majorStep >= 2 ? 4 : majorStep >= 1 ? 5 : 2;
  const minorStep = majorStep / subDivs;
  const ticks: RulerTick[] = [];
  const totalSteps = Math.ceil(totalDurationSec / minorStep);
  const startStep =
    windowStartSec !== undefined && Number.isFinite(windowStartSec)
      ? Math.max(0, Math.floor(Math.max(0, windowStartSec) / minorStep))
      : 0;
  const endStep =
    windowEndSec !== undefined && Number.isFinite(windowEndSec)
      ? Math.min(totalSteps, Math.ceil(Math.max(0, windowEndSec) / minorStep))
      : totalSteps;
  for (let i = startStep; i <= endStep; i++) {
    const sec = Number((i * minorStep).toFixed(4));
    if (sec > totalDurationSec + 0.001) break;
    const major = i % subDivs === 0;
    ticks.push({
      sec,
      frame: Math.round(sec * fps),
      major,
      label: major ? formatRulerTime(sec) : '',
    });
  }
  return ticks;
}

export function collectSnapFrames(model: NleTimelineModel): number[] {
  const set = new Set<number>([0, model.totalFrames - 1]);
  for (const ch of model.chapters) {
    set.add(ch.startFrame);
    set.add(ch.endFrame);
  }
  for (const v of model.videoClips) {
    set.add(v.startFrame);
    set.add(v.endFrame);
  }
  for (const s of model.subtitleClips) {
    set.add(s.startFrame);
    set.add(s.endFrame);
  }
  for (const n of model.noteMarkers) {
    set.add(n.frame);
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function snapFrameIfNear(
  rawFrame: number,
  snapFrames: number[],
  pxPerSec: number,
  fps: number,
  thresholdPx = 7
): number {
  if (!snapFrames.length) return rawFrame;
  const maxDeltaFrames = Math.max(1, Math.round((thresholdPx / Math.max(0.1, pxPerSec)) * fps));
  let lo = 0;
  let hi = snapFrames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (snapFrames[mid] < rawFrame) lo = mid + 1;
    else hi = mid;
  }
  let best = rawFrame;
  let bestDist = maxDeltaFrames + 1;
  for (const idx of [lo - 1, lo, lo + 1]) {
    if (idx < 0 || idx >= snapFrames.length) continue;
    const d = Math.abs(snapFrames[idx] - rawFrame);
    if (d < bestDist) {
      bestDist = d;
      best = snapFrames[idx];
    }
  }
  return bestDist <= maxDeltaFrames ? best : rawFrame;
}

export function formatInspectorRawValue(v: unknown, maxLen = 140): string {
  if (v === undefined) return 'undefined';
  if (v === null) return 'null';
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
    return String(v);
  }
  try {
    const serialized = JSON.stringify(v);
    if (serialized === undefined) return String(v);
    return serialized.length > maxLen ? `${serialized.slice(0, maxLen)}…` : serialized;
  } catch {
    return '[Unserializable]';
  }
}

export function formatInspectorRawJson(obj: unknown): string {
  try {
    const serialized = JSON.stringify(obj, null, 2);
    return serialized ?? 'undefined';
  } catch {
    return '[Unserializable]';
  }
}

export interface TimelinePlayerSyncInput {
  isInitialMount: boolean;
  contextChanged: boolean;
  initialFrame: number;
  previousFrame: number;
  totalFrames: number;
}

export interface TimelinePlayerSyncResult {
  targetFrame: number;
  resetPlaybackState: boolean;
  clearTransientUi: boolean;
}

export function resolveTimelinePlayerSync(input: TimelinePlayerSyncInput): TimelinePlayerSyncResult {
  const maxFrame = Math.max(0, Math.round(input.totalFrames || 1) - 1);
  const clamp = (f: number) => Math.max(0, Math.min(maxFrame, Math.round(Number.isFinite(f) ? f : 0)));
  if (input.isInitialMount) {
    return {
      targetFrame: clamp(input.initialFrame),
      resetPlaybackState: true,
      clearTransientUi: false,
    };
  }
  if (input.contextChanged) {
    return {
      targetFrame: 0,
      resetPlaybackState: true,
      clearTransientUi: true,
    };
  }
  return {
    targetFrame: clamp(input.previousFrame),
    resetPlaybackState: true,
    clearTransientUi: false,
  };
}

export const NLE_ABSOLUTE_MIN_PX_PER_SEC = 0.25;
export const NLE_MAX_PX_PER_SEC = 180;

export function computeFitPxPerSec(viewportWidth: number, totalDurationSec: number): number {
  const usable = Math.max(320, viewportWidth - 32);
  const dur = Math.max(1, Number.isFinite(totalDurationSec) ? totalDurationSec : 1);
  return Math.max(NLE_ABSOLUTE_MIN_PX_PER_SEC, Math.min(120, usable / dur));
}

export function computeEffectiveMinPx(fitPxPerSec: number): number {
  return Math.max(NLE_ABSOLUTE_MIN_PX_PER_SEC, Math.min(2.5, fitPxPerSec * 0.92));
}

export function pxPerSecToSliderValue(px: number, minPx: number): number {
  const safeMin = Math.max(0.1, minPx);
  const lo = Math.log(safeMin);
  const hi = Math.log(NLE_MAX_PX_PER_SEC);
  const cur = Math.log(Math.max(safeMin, Math.min(NLE_MAX_PX_PER_SEC, px)));
  return Math.round(((cur - lo) / Math.max(0.01, hi - lo)) * 100);
}

export function sliderValueToPxPerSec(val: number, minPx: number): number {
  const safeMin = Math.max(0.1, minPx);
  const lo = Math.log(safeMin);
  const hi = Math.log(NLE_MAX_PX_PER_SEC);
  const t = Math.max(0, Math.min(1, val / 100));
  return Math.exp(lo + t * (hi - lo));
}

export function computeSafeLoopRange(
  startFrame: number,
  endFrame: number,
  totalFrames: number,
  label: string
): { startFrame: number; endFrame: number; label: string } {
  const maxFrame = Math.max(1, Math.round(totalFrames || 1) - 1);
  let safeStart = Math.max(0, Math.min(maxFrame, Math.round(startFrame)));
  let safeEnd = Math.min(maxFrame, Math.max(safeStart + 2, Math.round(endFrame) - 1));
  if (safeEnd <= safeStart) {
    safeStart = Math.max(0, safeEnd - 2);
  }
  return { startFrame: safeStart, endFrame: safeEnd, label };
}

export function computeFitBox16x9(availW: number, availH: number): { width: number; height: number } {
  const safeW = Math.max(0, Number.isFinite(availW) ? availW : 0);
  const safeH = Math.max(0, Number.isFinite(availH) ? availH : 0);
  if (safeW <= 0 || safeH <= 0) return { width: 0, height: 0 };
  const targetW = Math.min(safeW, (safeH * 16) / 9);
  const targetH = (targetW * 9) / 16;
  return {
    width: Math.max(1, Math.floor(targetW)),
    height: Math.max(1, Math.floor(targetH)),
  };
}
