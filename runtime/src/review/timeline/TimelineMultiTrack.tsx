import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlert,
  IconChevronDown,
  IconChevronRight,
  IconCrosshair,
  IconMagnet,
  IconZoomIn,
  IconZoomOut,
} from '../Icons';
import {
  NLE_MAX_PX_PER_SEC,
  NLE_TRACK_DEFS,
  collectSnapFrames,
  computeEffectiveMinPx,
  computeFitPxPerSec,
  computeRulerTicks,
  formatSmpteTimecode,
  pxPerSecToSliderValue,
  sliderValueToPxPerSec,
  snapFrameIfNear,
  type NleSelectionRef,
  type NleTimelineModel,
  type NleTrackId,
} from './nleModel';

export interface NleLoopRange {
  startFrame: number;
  endFrame: number;
  label: string;
}

interface TimelineMultiTrackProps {
  model: NleTimelineModel;
  resetKey?: string;
  currentFrame: number;
  isPlaying: boolean;
  selection: NleSelectionRef | null;
  highlightedClipIds: Set<string>;
  loopRange: NleLoopRange | null;
  onSelectClip: (sel: NleSelectionRef | null) => void;
  onSeekFrame: (frame: number, shouldPlay?: boolean) => void;
  onZoomApiReady?: (api: { zoomIn: () => void; zoomOut: () => void; fitAll: () => void; toggleSnap: () => void }) => void;
}

export const TimelineMultiTrack: React.FC<TimelineMultiTrackProps> = React.memo(({
  model,
  resetKey,
  currentFrame,
  isPlaying,
  selection,
  highlightedClipIds,
  loopRange,
  onSelectClip,
  onSeekFrame,
  onZoomApiReady,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const headersBodyRef = useRef<HTMLDivElement | null>(null);
  const voiceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const voicePlayedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgmCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverStatusRef = useRef<HTMLSpanElement | null>(null);
  const pendingScrollLeftRef = useRef<number | null>(null);
  const currentFrameRef = useRef<number>(currentFrame);
  currentFrameRef.current = currentFrame;

  const [viewportWidth, setViewportWidth] = useState<number>(920);
  const [hScrollbarPx, setHScrollbarPx] = useState<number>(0);
  const [scrollLeft, setScrollLeft] = useState<number>(0);
  const [pxPerSec, setPxPerSec] = useState<number>(22);
  const [didInitZoom, setDidInitZoom] = useState<boolean>(false);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [followPlayhead, setFollowPlayhead] = useState<boolean>(true);
  const [showPauseGaps, setShowPauseGaps] = useState<boolean>(true);
  const [collapsedTracks, setCollapsedTracks] = useState<Record<string, boolean>>({});
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);

  const snapFrames = useMemo(() => collectSnapFrames(model), [model]);

  const fitPxPerSec = useMemo(
    () => computeFitPxPerSec(viewportWidth, model.totalDurationSec),
    [model.totalDurationSec, viewportWidth]
  );

  const effectiveMinPx = useMemo(
    () => computeEffectiveMinPx(fitPxPerSec),
    [fitPxPerSec]
  );

  // Measure viewport width & horizontal scrollbar height via ResizeObserver
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setViewportWidth(w);
      const sb = Math.max(0, el.offsetHeight - el.clientHeight);
      setHScrollbarPx((prev) => (prev === sb ? prev : sb));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Initialize zoom nicely on first load: comfortable editing density (at least 18 px/sec or fit-all for short videos)
  useEffect(() => {
    if (didInitZoom || viewportWidth <= 0) return;
    const target = model.totalDurationSec <= 45 ? fitPxPerSec : Math.max(fitPxPerSec, Math.min(28, fitPxPerSec * 3.2));
    setPxPerSec(target);
    setDidInitZoom(true);
  }, [didInitZoom, fitPxPerSec, model.totalDurationSec, viewportWidth]);

  // Reset init zoom when switching project/edition or when totalDuration changes dramatically
  const prevDurRef = useRef<number>(model.totalDurationSec);
  const prevResetKeyRef = useRef<string | undefined>(resetKey);
  useEffect(() => {
    const contextChanged = resetKey !== prevResetKeyRef.current;
    const durChanged = Math.abs(prevDurRef.current - model.totalDurationSec) > 0.5;
    if (contextChanged || durChanged) {
      prevResetKeyRef.current = resetKey;
      prevDurRef.current = model.totalDurationSec;
      const target = model.totalDurationSec <= 45 ? fitPxPerSec : Math.max(fitPxPerSec, Math.min(28, fitPxPerSec * 3.2));
      setPxPerSec(target);
      if (viewportRef.current) viewportRef.current.scrollLeft = 0;
      setScrollLeft(0);
    }
  }, [fitPxPerSec, model.totalDurationSec, resetKey]);

  const totalContentWidth = Math.max(viewportWidth, Math.ceil(model.totalDurationSec * pxPerSec) + 48);

  const secToPx = useCallback((sec: number) => sec * pxPerSec, [pxPerSec]);
  const frameToPx = useCallback((frame: number) => (frame / model.fps) * pxPerSec, [model.fps, pxPerSec]);

  // Synchronously commit anchored scrollLeft right after pxPerSec changes (zero 1-frame jump)
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    if (pendingScrollLeftRef.current !== null) {
      const next = Math.max(0, pendingScrollLeftRef.current);
      pendingScrollLeftRef.current = null;
      el.scrollLeft = next;
      setScrollLeft(next);
    }
    const sb = Math.max(0, el.offsetHeight - el.clientHeight);
    setHScrollbarPx((prev) => (prev === sb ? prev : sb));
  }, [pxPerSec, totalContentWidth]);

  const zoomAnchored = useCallback(
    (nextPx: number, anchorViewportX?: number) => {
      const clamped = Math.max(effectiveMinPx, Math.min(NLE_MAX_PX_PER_SEC, nextPx));
      const el = viewportRef.current;
      if (!el) {
        setPxPerSec(clamped);
        return;
      }
      const anchorX =
        anchorViewportX !== undefined
          ? anchorViewportX
          : Math.max(0, Math.min(el.clientWidth, frameToPx(currentFrameRef.current) - el.scrollLeft));
      const anchorSec = (el.scrollLeft + anchorX) / Math.max(0.1, pxPerSec);
      pendingScrollLeftRef.current = Math.max(0, anchorSec * clamped - anchorX);
      setPxPerSec(clamped);
    },
    [effectiveMinPx, frameToPx, pxPerSec]
  );

  const fitAll = useCallback(() => {
    pendingScrollLeftRef.current = 0;
    setPxPerSec(fitPxPerSec);
    if (viewportRef.current) {
      viewportRef.current.scrollLeft = 0;
      setScrollLeft(0);
    }
  }, [fitPxPerSec]);

  const focusCurrentScene = useCallback(() => {
    const cf = currentFrameRef.current;
    const sc =
      model.videoClips.find((v) => cf >= v.startFrame && cf < v.endFrame) ||
      model.videoClips[0];
    if (!sc || !viewportRef.current) return;
    const padSec = Math.max(2, sc.durationSec * 0.45);
    const spanSec = Math.max(3, sc.durationSec + padSec * 2);
    const nextPx = Math.max(effectiveMinPx, Math.min(NLE_MAX_PX_PER_SEC, (viewportWidth - 24) / spanSec));
    pendingScrollLeftRef.current = Math.max(0, (sc.startSec - padSec) * nextPx);
    setPxPerSec(nextPx);
  }, [effectiveMinPx, model.videoClips, viewportWidth]);

  useEffect(() => {
    onZoomApiReady?.({
      zoomIn: () => zoomAnchored(pxPerSec * 1.35),
      zoomOut: () => zoomAnchored(pxPerSec / 1.35),
      fitAll,
      toggleSnap: () => setSnapEnabled((v) => !v),
    });
  }, [fitAll, onZoomApiReady, pxPerSec, zoomAnchored]);

  // Keep playhead scrolled into view during playback
  useEffect(() => {
    if (!followPlayhead || !isPlaying || isScrubbing) return;
    const el = viewportRef.current;
    if (!el) return;
    const phX = frameToPx(currentFrame);
    const leftEdge = el.scrollLeft;
    const rightEdge = leftEdge + el.clientWidth;
    if (phX > rightEdge - el.clientWidth * 0.14 || phX < leftEdge + 16) {
      const nextScroll = Math.max(0, phX - el.clientWidth * 0.2);
      el.scrollLeft = nextScroll;
      setScrollLeft(nextScroll);
    }
  }, [currentFrame, followPlayhead, frameToPx, isPlaying, isScrubbing]);

  // Non-passive native wheel listener so Ctrl/Cmd+Wheel & macOS trackpad pinch prevent browser/Electron page zoom
  const wheelZoomRef = useRef({ pxPerSec, zoomAnchored });
  wheelZoomRef.current = { pxPerSec, zoomAnchored };

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (e.deltaY === 0) return;
        const rect = el.getBoundingClientRect();
        const { pxPerSec: curPx, zoomAnchored: zoom } = wheelZoomRef.current;
        const clampedDelta = Math.max(-48, Math.min(48, e.deltaY));
        const factor = Math.exp(-clampedDelta * 0.0045);
        zoom(curPx * factor, e.clientX - rect.left);
      } else if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleViewportScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    setScrollLeft(target.scrollLeft);
    if (headersBodyRef.current) {
      headersBodyRef.current.scrollTop = target.scrollTop;
    }
  }, []);

  // Resolve clientX -> frame with optional magnetic snapping
  const clientXToFrame = useCallback(
    (clientX: number, allowSnap: boolean) => {
      const el = viewportRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const xInContent = Math.max(0, clientX - rect.left + el.scrollLeft);
      const rawSec = xInContent / Math.max(0.1, pxPerSec);
      const rawFrame = Math.max(0, Math.min(model.totalFrames - 1, Math.round(rawSec * model.fps)));
      if (allowSnap && snapEnabled) {
        return snapFrameIfNear(rawFrame, snapFrames, pxPerSec, model.fps, 7);
      }
      return rawFrame;
    },
    [model.fps, model.totalFrames, pxPerSec, snapEnabled, snapFrames]
  );

  // Pointer-capture scrubbing attached to inner content (leaves native scrollbars on viewport untouched)
  const handleStartScrub = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      // Ignore if clicking directly on a clip block, note pin, or external SFX label
      const target = e.target as HTMLElement;
      if (
        target.closest('.nle-clip') ||
        target.closest('.nle-note-pin') ||
        target.closest('.nle-sfx-ext-lbl')
      ) {
        return;
      }
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic or already-ended pointer captures
      }
      setIsScrubbing(true);
      onSeekFrame(clientXToFrame(e.clientX, !e.altKey), false);
    },
    [clientXToFrame, onSeekFrame]
  );

  const handleMoveScrub = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const el = viewportRef.current;
      if (el && hoverStatusRef.current) {
        const rect = el.getBoundingClientRect();
        const x = Math.max(0, e.clientX - rect.left + el.scrollLeft);
        const sec = Math.max(0, Math.min(model.totalDurationSec, x / Math.max(0.1, pxPerSec)));
        hoverStatusRef.current.textContent = `游标 ${formatSmpteTimecode(sec, model.fps)} · F${Math.round(sec * model.fps)}`;
      }
      if (!isScrubbing) return;
      onSeekFrame(clientXToFrame(e.clientX, !e.altKey), false);
    },
    [clientXToFrame, isScrubbing, model.fps, model.totalDurationSec, onSeekFrame, pxPerSec]
  );

  const handleEndScrub = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    setIsScrubbing(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }, [isScrubbing]);

  const handleHeadersWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    if (!vp || Math.abs(e.deltaY) < 0.1) return;
    vp.scrollTop += e.deltaY;
  }, []);

  // Visible window for high-performance horizontal virtualization
  const visStartSec = Math.max(0, (scrollLeft - 140) / Math.max(0.1, pxPerSec));
  const visEndSec = Math.min(model.totalDurationSec + 1, (scrollLeft + viewportWidth + 140) / Math.max(0.1, pxPerSec));
  const visStartFrame = Math.floor(visStartSec * model.fps);
  const visEndFrame = Math.ceil(visEndSec * model.fps);

  const visibleTicks = useMemo(
    () => computeRulerTicks(pxPerSec, model.totalDurationSec, model.fps, Math.max(0, visStartSec - 2), visEndSec + 2),
    [model.fps, model.totalDurationSec, pxPerSec, visEndSec, visStartSec]
  );

  // Track heights (with per-track collapse support)
  const getTrackHeight = useCallback(
    (id: NleTrackId) => {
      const def = NLE_TRACK_DEFS.find((t) => t.id === id)!;
      return collapsedTracks[id] ? def.collapsedHeight : def.defaultHeight;
    },
    [collapsedTracks]
  );

  const voiceHeight = getTrackHeight('voice');
  const bgmHeight = getTrackHeight('bgm');

  // Viewport-locked high-DPI canvas drawing for A1 Voiceover Waveform (decoupled from 20Hz currentFrame via CSS clip-path played layer)
  useEffect(() => {
    const canvas = voiceCanvasRef.current;
    const playedCanvas = voicePlayedCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(100, viewportWidth);
    const h = voiceHeight;
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    if (playedCanvas && (playedCanvas.width !== targetW || playedCanvas.height !== targetH)) {
      playedCanvas.width = targetW;
      playedCanvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pCtx = playedCanvas?.getContext('2d') || null;
    if (pCtx) {
      pCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      pCtx.clearRect(0, 0, w, h);
    }

    const energies = model.frameEnergies;
    const totalF = model.totalFrames;
    if (!energies.length || totalF <= 0) return;

    const midY = h * 0.54;
    const maxAmp = Math.max(4, h * 0.39);
    const safePx = Math.max(0.1, pxPerSec);

    // Subtle center baseline
    ctx.fillStyle = 'rgba(74, 222, 128, 0.14)';
    ctx.fillRect(0, midY - 0.5, w, 1);

    ctx.fillStyle = 'rgba(74, 222, 128, 0.55)';
    if (pCtx) pCtx.fillStyle = 'rgba(134, 239, 172, 0.90)';

    const step = 2;
    for (let sx = 0; sx < w; sx += step) {
      const contentX = scrollLeft + sx;
      const fStart = Math.floor((contentX / safePx) * model.fps);
      const fEnd = Math.max(fStart + 1, Math.ceil(((contentX + step) / safePx) * model.fps));
      if (fStart >= totalF) break;
      if (fEnd < 0) continue;

      let peak = 0;
      const s0 = Math.max(0, fStart);
      const s1 = Math.min(totalF, fEnd);
      for (let f = s0; f < s1; f++) {
        const v = energies[f];
        if (v > peak) peak = v;
      }
      if (peak <= 0.015) continue;
      const amp = Math.max(1.5, Math.pow(peak, 0.78) * maxAmp);
      ctx.fillRect(sx, midY - amp, 1.5, amp * 2);
      if (pCtx) pCtx.fillRect(sx, midY - amp, 1.5, amp * 2);
    }
  }, [model.fps, model.frameEnergies, model.totalFrames, pxPerSec, scrollLeft, viewportWidth, voiceHeight]);

  // Viewport-locked canvas drawing for A3 BGM Voice-Ducking Envelope Curve
  useEffect(() => {
    const canvas = bgmCanvasRef.current;
    if (!canvas || model.bgmClips.length === 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(100, viewportWidth);
    const h = bgmHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const energies = model.frameEnergies;
    const totalF = model.totalFrames;
    if (!energies.length || totalF <= 0) return;

    const muteSpans = model.bgmClips.flatMap((c) => c.muteFrameSpans || []);
    const safePx = Math.max(0.1, pxPerSec);
    if (muteSpans.length > 0) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      for (const ms of muteSpans) {
        const x0 = Math.max(0, (ms.startFrame / model.fps) * safePx - scrollLeft);
        const x1 = Math.min(w, (ms.endFrame / model.fps) * safePx - scrollLeft);
        if (x1 > x0) ctx.fillRect(x0, 2, x1 - x0, Math.max(1, h - 4));
      }
    }

    ctx.beginPath();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.82)';
    ctx.lineWidth = 1.5;
    let started = false;
    const step = 4;
    for (let sx = 0; sx <= w; sx += step) {
      const contentX = scrollLeft + sx;
      const fCenter = Math.floor((contentX / safePx) * model.fps);
      if (fCenter < 0 || fCenter >= totalF) continue;
      const covered = model.bgmClips.some((c) => fCenter >= c.startFrame && fCenter <= c.endFrame);
      if (!covered) {
        started = false;
        continue;
      }
      const isMutedSpan = muteSpans.some((ms) => fCenter >= ms.startFrame && fCenter <= ms.endFrame);
      let y: number;
      if (isMutedSpan) {
        y = h - 3;
      } else {
        // Smooth local speech energy window (~0.25s) to draw realistic ducking envelope
        const win = Math.max(2, Math.round(model.fps * 0.25));
        let avg = 0;
        let cnt = 0;
        for (let f = Math.max(0, fCenter - win); f < Math.min(totalF, fCenter + win); f += 2) {
          avg += energies[f];
          cnt += 1;
        }
        const speechLevel = cnt > 0 ? avg / cnt : 0;
        const ducked = Math.min(1, speechLevel * 2.4);
        y = h * 0.26 + ducked * (h * 0.48);
      }
      if (!started) {
        ctx.moveTo(sx, y);
        started = true;
      } else {
        ctx.lineTo(sx, y);
      }
    }
    ctx.stroke();
  }, [bgmHeight, model.bgmClips, model.fps, model.frameEnergies, model.totalFrames, pxPerSec, scrollLeft, viewportWidth]);

  const toggleTrackCollapse = (id: NleTrackId) => {
    setCollapsedTracks((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const trackItemCount = useCallback(
    (id: NleTrackId): number => {
      switch (id) {
        case 'markers':
          return model.chapters.length;
        case 'subtitles':
          return model.subtitleClips.length;
        case 'overlays':
          return model.overlayClips.length;
        case 'media':
          return model.mediaClips.length;
        case 'video':
          return model.videoClips.length;
        case 'voice':
          return model.voiceClips.length;
        case 'sfx':
          return model.sfxClips.length;
        case 'bgm':
          return model.bgmClips.length;
      }
    },
    [model]
  );

  const handleClipClick = (
    e: React.MouseEvent,
    sel: NleSelectionRef,
    startFrame: number,
    endFrame: number
  ) => {
    e.stopPropagation();
    onSelectClip(sel);
    if (currentFrame < startFrame || currentFrame >= endFrame) {
      onSeekFrame(startFrame, false);
    }
  };

  const handleClipDoubleClick = (e: React.MouseEvent, sel: NleSelectionRef, startFrame: number) => {
    e.stopPropagation();
    onSelectClip(sel);
    onSeekFrame(startFrame, true);
  };

  const isSelected = (kind: NleSelectionRef['kind'], id: string) =>
    selection?.kind === kind && selection?.id === id;

  const playheadX = frameToPx(currentFrame);

  // Horizontally windowed clip lists
  const visVideoClips = useMemo(
    () => model.videoClips.filter((c) => c.endFrame >= visStartFrame && c.startFrame <= visEndFrame),
    [model.videoClips, visEndFrame, visStartFrame]
  );
  const visMediaClips = useMemo(
    () => model.mediaClips.filter((c) => c.endFrame >= visStartFrame && c.startFrame <= visEndFrame),
    [model.mediaClips, visEndFrame, visStartFrame]
  );
  const visOverlayClips = useMemo(
    () => model.overlayClips.filter((c) => c.endFrame >= visStartFrame && c.startFrame <= visEndFrame),
    [model.overlayClips, visEndFrame, visStartFrame]
  );
  const visSubtitleClips = useMemo(
    () => model.subtitleClips.filter((c) => c.endFrame >= visStartFrame && c.startFrame <= visEndFrame),
    [model.subtitleClips, visEndFrame, visStartFrame]
  );
  const visPauseGaps = useMemo(
    () =>
      showPauseGaps
        ? model.pauseGaps.filter((c) => c.endFrame >= visStartFrame && c.startFrame <= visEndFrame)
        : [],
    [model.pauseGaps, showPauseGaps, visEndFrame, visStartFrame]
  );
  const visVoiceClips = useMemo(
    () => model.voiceClips.filter((c) => c.endFrame >= visStartFrame && c.startFrame <= visEndFrame),
    [model.voiceClips, visEndFrame, visStartFrame]
  );
  const visSfxClips = useMemo(
    () => model.sfxClips.filter((c) => c.endFrame >= visStartFrame && c.startFrame <= visEndFrame),
    [model.sfxClips, visEndFrame, visStartFrame]
  );

  // Compute available right-hand label space before the next SFX cue so short SFX pills still show readable names
  const sfxRightLabelSpace = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < visSfxClips.length; i++) {
      const cur = visSfxClips[i];
      const next = visSfxClips[i + 1];
      const curRight = frameToPx(cur.startFrame) + Math.max(10, frameToPx(cur.endFrame - cur.startFrame) - 1);
      const nextLeft = next ? frameToPx(next.startFrame) : curRight + 160;
      map.set(cur.id, Math.max(0, nextLeft - curRight - 6));
    }
    return map;
  }, [frameToPx, visSfxClips]);

  const sliderVal = pxPerSecToSliderValue(pxPerSec, effectiveMinPx);
  const zoomPct = Math.round((pxPerSec / Math.max(0.1, fitPxPerSec)) * 100);

  return (
    <section className="nle-timeline-wrap" aria-label="多轨剪辑时间线">
      {/* Timeline Toolbar */}
      <div className="nle-tl-toolbar">
        <div className="nle-tl-tb-left">
          <button
            type="button"
            className={`rv-mini ${snapEnabled ? 'active' : ''}`}
            onClick={() => setSnapEnabled((v) => !v)}
            title="切换磁吸对齐到分幕/分句剪辑点 (N)，按住 Alt 拖动临时关闭"
          >
            <IconMagnet size={11} />
            吸附
          </button>
          <button
            type="button"
            className={`rv-mini ${followPlayhead ? 'active' : ''}`}
            onClick={() => setFollowPlayhead((v) => !v)}
            title="播放时自动水平滚动跟随播放头"
          >
            跟随
          </button>
          <button
            type="button"
            className={`rv-mini ${showPauseGaps ? 'active' : ''}`}
            onClick={() => setShowPauseGaps((v) => !v)}
            title="在字幕轨显示句间静音停顿时长块"
          >
            停顿块 ({model.pauseGaps.length})
          </button>
          <button
            type="button"
            className="rv-mini"
            onClick={focusCurrentScene}
            title="放大并居中聚焦当前播放头所在分幕"
          >
            <IconCrosshair size={11} />
            聚焦当前幕
          </button>
          <span className="nle-hover-status" ref={hoverStatusRef} />
        </div>

        <div className="nle-tl-tb-right">
          <button
            type="button"
            className="rv-mini"
            onClick={fitAll}
            title="缩放以完整显示全片时间线 (Shift+Z)"
          >
            适配全片
          </button>
          <button
            type="button"
            className="rv-mini"
            onClick={() => zoomAnchored(pxPerSec / 1.35)}
            title="缩小时间线 (-)"
            style={{ padding: '2px 5px' }}
          >
            <IconZoomOut size={11} />
          </button>
          <input
            type="range"
            className="nle-zoom-slider"
            min={0}
            max={100}
            value={sliderVal}
            onChange={(e) => zoomAnchored(sliderValueToPxPerSec(Number(e.target.value), effectiveMinPx))}
            aria-label="时间线缩放倍率"
          />
          <button
            type="button"
            className="rv-mini"
            onClick={() => zoomAnchored(pxPerSec * 1.35)}
            title="放大时间线 (=)"
            style={{ padding: '2px 5px' }}
          >
            <IconZoomIn size={11} />
          </button>
          <span className="nle-zoom-val">{zoomPct}%</span>
        </div>
      </div>

      {/* Track Headers + Scrollable Multi-Track Viewport */}
      <div className="nle-tl-grid">
        {/* Sticky Left Track Headers */}
        <div className="nle-track-headers" onWheel={handleHeadersWheel}>
          <div className="nle-ruler-corner">
            <span>轨道 ({NLE_TRACK_DEFS.length})</span>
            <span>{model.fps}fps</span>
          </div>
          <div
            className="nle-headers-body"
            ref={headersBodyRef}
            style={hScrollbarPx > 0 ? { paddingBottom: hScrollbarPx } : undefined}
          >
            {NLE_TRACK_DEFS.map((t) => {
              const h = getTrackHeight(t.id);
              const isCol = Boolean(collapsedTracks[t.id]);
              const cnt = trackItemCount(t.id);
              return (
                <div
                  key={t.id}
                  className="nle-track-hdr"
                  style={{ height: h }}
                  onClick={() => toggleTrackCollapse(t.id)}
                  title={`${t.code} ${t.label}（共 ${cnt} 个片段）· 点击折叠/展开`}
                >
                  <span className="nle-track-hdr-bar" style={{ background: t.accent }} />
                  <span style={{ color: '#71717A', display: 'inline-flex' }}>
                    {isCol ? <IconChevronRight size={10} /> : <IconChevronDown size={10} />}
                  </span>
                  <span
                    className="nle-track-code"
                    style={{ color: t.accent, background: `${t.accent}1F` }}
                  >
                    {t.code}
                  </span>
                  <span className="nle-track-name">{t.label}</span>
                  <span className="nle-track-cnt">{cnt}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Horizontally & Vertically Scrollable Lanes */}
        <div
          className="nle-lanes-viewport"
          ref={viewportRef}
          onScroll={handleViewportScroll}
        >
          <div
            className="nle-lanes-content"
            style={{ width: totalContentWidth }}
            onPointerDown={handleStartScrub}
            onPointerMove={handleMoveScrub}
            onPointerUp={handleEndScrub}
            onPointerCancel={handleEndScrub}
            onPointerLeave={() => {
              if (!isScrubbing && hoverStatusRef.current) hoverStatusRef.current.textContent = '';
            }}
          >
            {/* Sticky Timecode Ruler */}
            <div className="nle-ruler-sticky" title="点击或拖动标尺定位播放头">
              {loopRange && (
                <div
                  className="nle-loop-band"
                  style={{
                    left: frameToPx(loopRange.startFrame),
                    width: Math.max(4, frameToPx(loopRange.endFrame - loopRange.startFrame)),
                  }}
                />
              )}
              {visibleTicks.map((tk) => (
                <React.Fragment key={tk.sec}>
                  <div
                    className={`nle-ruler-tick ${tk.major ? 'major' : 'minor'}`}
                    style={{ left: secToPx(tk.sec) }}
                  />
                  {tk.major && (
                    <span className="nle-ruler-lbl" style={{ left: secToPx(tk.sec) }}>
                      {tk.label}
                    </span>
                  )}
                </React.Fragment>
              ))}
            </div>

            {/* M: Chapters & Review Note Markers Lane */}
            <div className="nle-lane" style={{ height: getTrackHeight('markers') }}>
              {model.chapters.map((ch) => {
                const left = frameToPx(ch.startFrame);
                const width = Math.max(6, frameToPx(ch.endFrame - ch.startFrame) - 1);
                return (
                  <div
                    key={ch.id}
                    className={`nle-clip nle-clip-chapter ${isSelected('chapter', ch.id) ? 'selected' : ''}`}
                    style={{ left, width }}
                    onClick={(e) => handleClipClick(e, { kind: 'chapter', id: ch.id }, ch.startFrame, ch.endFrame)}
                    onDoubleClick={(e) => handleClipDoubleClick(e, { kind: 'chapter', id: ch.id }, ch.startFrame)}
                    title={`Ch${String(ch.chapterIndex).padStart(2, '0')} · ${ch.title} (${ch.durationSec}s · ${ch.sceneCount}幕)`}
                  >
                    {width > 42 && (
                      <div className="nle-clip-row">
                        <span className="nle-clip-title">
                          Ch{String(ch.chapterIndex).padStart(2, '0')} · {ch.title}
                        </span>
                        {width > 110 && <span className="nle-clip-dur">{ch.durationSec}s</span>}
                      </div>
                    )}
                  </div>
                );
              })}

              {model.noteMarkers.map((nm) => (
                <div
                  key={nm.id}
                  className={`nle-note-pin ${isSelected('note', nm.id) ? 'selected' : ''}`}
                  style={{ left: frameToPx(nm.frame) }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectClip({ kind: 'note', id: nm.id });
                    onSeekFrame(nm.frame, false);
                  }}
                  title={`审片备注 · ${nm.sceneId}${nm.clauseIdx ? ` 句#${nm.clauseIdx}` : ''}：${nm.tags.join('/')} ${nm.note}`}
                >
                  <span className="nle-note-pin-head" />
                </div>
              ))}
            </div>

            {/* T1: Subtitles + Explicit Inter-Clause Pause Gaps */}
            <div className="nle-lane" style={{ height: getTrackHeight('subtitles') }}>
              {visSubtitleClips.map((sub) => {
                const left = frameToPx(sub.startFrame);
                const width = Math.max(4, frameToPx(sub.endFrame - sub.startFrame) - 1);
                return (
                  <div
                    key={sub.id}
                    className={`nle-clip nle-clip-subtitle ${sub.hasNote ? 'has-note' : ''} ${
                      isSelected('subtitle', sub.id) ? 'selected' : ''
                    }`}
                    style={{ left, width }}
                    onClick={(e) => handleClipClick(e, { kind: 'subtitle', id: sub.id }, sub.startFrame, sub.endFrame)}
                    onDoubleClick={(e) => handleClipDoubleClick(e, { kind: 'subtitle', id: sub.id }, sub.startFrame)}
                    title={`${sub.sceneId} 句#${sub.clauseIdx1} (${sub.durationSec}s · ${sub.paceLabel})\n${sub.displayText}`}
                  >
                    {width > 24 && (
                      <div className="nle-clip-row">
                        <span className="nle-clip-title">{sub.displayText}</span>
                        {sub.hasTtsDiff && width > 56 && <span className="nle-clip-pill">TTS</span>}
                      </div>
                    )}
                    {!collapsedTracks.subtitles && width > 78 && (
                      <div className="nle-clip-sub">
                        句#{sub.clauseIdx1} · {sub.durationSec}s · {sub.chars.length}词对齐
                      </div>
                    )}
                  </div>
                );
              })}

              {visPauseGaps.map((gap) => {
                const left = frameToPx(gap.startFrame);
                const width = Math.max(4, frameToPx(gap.endFrame - gap.startFrame) - 1);
                if (width < 5) return null;
                return (
                  <div
                    key={gap.id}
                    className={`nle-clip nle-clip-pause ${isSelected('pause', gap.id) ? 'selected' : ''}`}
                    style={{ left, width }}
                    onClick={(e) => handleClipClick(e, { kind: 'pause', id: gap.id }, gap.startFrame, gap.endFrame)}
                    title={`句间停顿 ${gap.durationMs}ms (${gap.sceneId} 句#${gap.afterClauseIdx1} 后)`}
                  >
                    {width > 28 && <span className="nle-clip-dur">{gap.durationMs}ms</span>}
                  </div>
                );
              })}
            </div>

            {/* V3: Avatar / HUD Overlays */}
            <div className="nle-lane" style={{ height: getTrackHeight('overlays') }}>
              {visOverlayClips.length === 0 && model.overlayClips.length === 0 ? (
                <span className="nle-lane-empty">当前工程未启用伴随角色与波形 HUD</span>
              ) : (
                visOverlayClips.map((ov) => {
                  const left = frameToPx(ov.startFrame);
                  const width = Math.max(4, frameToPx(ov.endFrame - ov.startFrame) - 1);
                  return (
                    <div
                      key={ov.id}
                      className={`nle-clip nle-clip-overlay ${ov.overlayKind === 'hud' ? 'kind-hud' : ''} ${
                        isSelected('overlay', ov.id) ? 'selected' : ''
                      } ${highlightedClipIds.has(ov.id) ? 'asset-hl' : ''}`}
                      style={{ left, width }}
                      onClick={(e) => handleClipClick(e, { kind: 'overlay', id: ov.id }, ov.startFrame, ov.endFrame)}
                      onDoubleClick={(e) => handleClipDoubleClick(e, { kind: 'overlay', id: ov.id }, ov.startFrame)}
                      title={`${ov.label} (${ov.durationSec}s)`}
                    >
                      {width > 28 && (
                        <div className="nle-clip-row">
                          <span className="nle-clip-title">{ov.label}</span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* V2: Embedded Video / Image Media Footage */}
            <div className="nle-lane" style={{ height: getTrackHeight('media') }}>
              {model.mediaClips.length === 0 ? (
                <span className="nle-lane-empty">当前工程全部为矢量动效原语，无外部视频/截图素材</span>
              ) : (
                visMediaClips.map((mc) => {
                  const left = frameToPx(mc.startFrame);
                  const width = Math.max(5, frameToPx(mc.endFrame - mc.startFrame) - 1);
                  return (
                    <div
                      key={mc.id}
                      className={`nle-clip nle-clip-media ${isSelected('media', mc.id) ? 'selected' : ''} ${
                        highlightedClipIds.has(mc.id) ? 'asset-hl' : ''
                      }`}
                      style={{ left, width }}
                      onClick={(e) => handleClipClick(e, { kind: 'media', id: mc.id }, mc.startFrame, mc.endFrame)}
                      onDoubleClick={(e) => handleClipDoubleClick(e, { kind: 'media', id: mc.id }, mc.startFrame)}
                      title={`${mc.filePath} (${mc.sceneId} · ${mc.durationSec}s)`}
                    >
                      {width > 26 && (
                        <div className="nle-clip-row">
                          <span className="nle-clip-pill">{mc.ext}</span>
                          <span className="nle-clip-title">{mc.fileName}</span>
                          {mc.focusKeyframeCount > 0 && width > 110 && (
                            <span className="nle-clip-dur">{mc.focusKeyframeCount}焦点</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* V1: Primary Video / Scene Primitive Track */}
            <div className="nle-lane" style={{ height: getTrackHeight('video') }}>
              {visVideoClips.map((vc, idx) => {
                const left = frameToPx(vc.startFrame);
                const width = Math.max(5, frameToPx(vc.endFrame - vc.startFrame) - 1);
                return (
                  <React.Fragment key={vc.id}>
                    <div
                      className={`nle-clip nle-clip-video status-${vc.approvalStatus} ${
                        isSelected('video', vc.id) ? 'selected' : ''
                      }`}
                      style={{ left, width }}
                      onClick={(e) => handleClipClick(e, { kind: 'video', id: vc.id }, vc.startFrame, vc.endFrame)}
                      onDoubleClick={(e) => handleClipDoubleClick(e, { kind: 'video', id: vc.id }, vc.startFrame)}
                      title={`#${vc.globalNum} ${vc.sceneId} · ${vc.primitive} (${vc.durationSec}s · ${vc.clauseCount}句)\n${vc.leadText}`}
                    >
                      {width > 28 && (
                        <div className="nle-clip-row">
                          <span className="nle-clip-title">{vc.sceneId}</span>
                          {vc.diffStatus !== 'unchanged' && width > 68 && (
                            <span className="nle-clip-pill">
                              {vc.diffStatus === 'added' ? 'NEW' : 'DIFF'}
                            </span>
                          )}
                          {width > 64 && <span className="nle-clip-dur">{vc.durationSec}s</span>}
                        </div>
                      )}
                      {!collapsedTracks.video && width > 56 && (
                        <div className="nle-clip-sub">{vc.primitive}</div>
                      )}
                    </div>
                    {vc.globalNum > 1 && pxPerSec >= 10 && (
                      <span
                        className="nle-transition-mark"
                        style={{ left }}
                        title={vc.isFullBleed ? 'Full-Bleed 淡入转场' : 'SceneStageTransition 转场'}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* A1: Voiceover Clips + Dual-Layer Sticky Waveform Canvas (static base + GPU-clipped played layer) */}
            <div className="nle-lane" style={{ height: voiceHeight }}>
              <canvas
                ref={voiceCanvasRef}
                className="nle-wave-canvas-sticky"
                style={{ width: viewportWidth, height: voiceHeight }}
              />
              <canvas
                ref={voicePlayedCanvasRef}
                className="nle-wave-canvas-played"
                style={{
                  width: viewportWidth,
                  height: voiceHeight,
                  marginTop: -voiceHeight,
                  clipPath: `inset(0 ${Math.max(
                    0,
                    viewportWidth - Math.max(0, Math.min(viewportWidth, playheadX - scrollLeft))
                  ).toFixed(1)}px 0 0)`,
                }}
              />
              {visVoiceClips.map((ax) => {
                const left = frameToPx(ax.startFrame);
                const width = Math.max(4, frameToPx(ax.endFrame - ax.startFrame) - 1);
                return (
                  <div
                    key={ax.id}
                    className={`nle-clip nle-clip-voice ${isSelected('voice', ax.id) ? 'selected' : ''} ${
                      highlightedClipIds.has(ax.id) ? 'asset-hl' : ''
                    }`}
                    style={{ left, width }}
                    onClick={(e) => handleClipClick(e, { kind: 'voice', id: ax.id }, ax.startFrame, ax.endFrame)}
                    onDoubleClick={(e) => handleClipDoubleClick(e, { kind: 'voice', id: ax.id }, ax.startFrame)}
                    title={`人声 ${ax.sceneId} 句#${ax.clauseIdx1} · ${ax.voice} (${ax.preset} · ${ax.speed}x · ${ax.durationSec}s)`}
                  >
                    {width > 28 && (
                      <div className="nle-clip-row">
                        <span className="nle-clip-title">
                          {width > 82 ? `句#${ax.clauseIdx1} · ${ax.voice}` : `#${ax.clauseIdx1}`}
                        </span>
                        {ax.moodGainDb !== 0 && width > 118 && (
                          <span className="nle-clip-dur">
                            {ax.moodGainDb > 0 ? `+${ax.moodGainDb}` : ax.moodGainDb}dB
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* A2: SFX Cues Track */}
            <div className="nle-lane" style={{ height: getTrackHeight('sfx') }}>
              {model.sfxClips.length === 0 ? (
                <span className="nle-lane-empty">
                  {!model.hasRawProject
                    ? '仅预览包模式（未加载 project.json 源码，无法解析场景/分句 SFX 配置）'
                    : model.isPassthroughMode
                    ? '原声直通模式（Mode 2 passthrough 不叠加合成 SFX 音效）'
                    : '当前工程未配置场景或分句 SFX 音效'}
                </span>
              ) : (
                visSfxClips.map((sfx) => {
                  const left = frameToPx(sfx.startFrame);
                  const width = Math.max(10, frameToPx(sfx.endFrame - sfx.startFrame) - 1);
                  const rightGap = sfxRightLabelSpace.get(sfx.id) || 0;
                  const showExternalLabel = width <= 46 && rightGap >= 42;
                  return (
                    <React.Fragment key={sfx.id}>
                      <div
                        className={`nle-clip nle-clip-sfx ${sfx.audioHygieneWarn ? 'warn' : ''} ${
                          isSelected('sfx', sfx.id) ? 'selected' : ''
                        } ${highlightedClipIds.has(sfx.id) ? 'asset-hl' : ''}`}
                        style={{ left, width }}
                        onClick={(e) => handleClipClick(e, { kind: 'sfx', id: sfx.id }, sfx.startFrame, sfx.endFrame)}
                        onDoubleClick={(e) => handleClipDoubleClick(e, { kind: 'sfx', id: sfx.id }, sfx.startFrame)}
                        title={`SFX: ${sfx.name} (${sfx.source} · ${sfx.triggerSec.toFixed(2)}s · ${sfx.align} ${sfx.offsetMs}ms)`}
                      >
                        {width > 46 && (
                          <div className="nle-clip-row">
                            <span className="nle-clip-title">{sfx.name}</span>
                            {sfx.audioHygieneWarn && (
                              <span style={{ color: '#FDE047', display: 'inline-flex' }}>
                                <IconAlert size={10} />
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      {showExternalLabel && (
                        <span
                          className={`nle-sfx-ext-lbl ${sfx.audioHygieneWarn ? 'warn' : ''} ${
                            isSelected('sfx', sfx.id) ? 'selected' : ''
                          }`}
                          style={{ left: left + width + 4, maxWidth: Math.min(120, rightGap) }}
                          onClick={(e) => handleClipClick(e, { kind: 'sfx', id: sfx.id }, sfx.startFrame, sfx.endFrame)}
                          title={`SFX: ${sfx.name}`}
                        >
                          {sfx.name}
                        </span>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </div>

            {/* A3: BGM / Ambient Bed Track + Ducking Curve */}
            <div className="nle-lane" style={{ height: bgmHeight }}>
              {model.bgmClips.length === 0 ? (
                <span className="nle-lane-empty">
                  {!model.hasRawProject
                    ? '仅预览包模式（未加载 project.json 源码，无法解析 BGM / 环境音配置）'
                    : model.isPassthroughMode
                    ? '原声直通模式（Mode 2 passthrough 保持人工录音声轨纯净）'
                    : '未配置 BGM / 环境音 · 纯净人声与音效混音'}
                </span>
              ) : (
                <>
                  <canvas
                    ref={bgmCanvasRef}
                    className="nle-wave-canvas-sticky"
                    style={{ width: viewportWidth, height: bgmHeight }}
                  />
                  {model.bgmClips.map((bg) => {
                    const left = frameToPx(bg.startFrame);
                    const width = Math.max(20, frameToPx(bg.endFrame - bg.startFrame));
                    const segPrefix =
                      bg.segmentIndex !== undefined
                        ? bg.fromChapter !== undefined && bg.toChapter !== undefined
                          ? bg.fromChapter === bg.toChapter
                            ? `[段${bg.segmentIndex}·Ch${bg.fromChapter}] `
                            : `[段${bg.segmentIndex}·Ch${bg.fromChapter}-${bg.toChapter}] `
                          : `[段${bg.segmentIndex}] `
                        : '';
                    return (
                      <div
                        key={bg.id}
                        className={`nle-clip nle-clip-bgm ${isSelected('bgm', bg.id) ? 'selected' : ''} ${
                          highlightedClipIds.has(bg.id) ? 'asset-hl' : ''
                        }`}
                        style={{ left, width }}
                        onClick={(e) => handleClipClick(e, { kind: 'bgm', id: bg.id }, bg.startFrame, bg.endFrame)}
                        title={`BGM ${segPrefix}${bg.filePath} (${bg.gainDb}dB · Duck ${bg.duckDb}dB)`}
                      >
                        <div className="nle-clip-row" style={{ position: 'sticky', left: 10, maxWidth: 360 }}>
                          <span className="nle-clip-title">
                            {segPrefix}
                            {bg.label}
                          </span>
                          <span className="nle-clip-dur">
                            {bg.gainDb}dB · Duck {bg.duckDb}dB
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>

            {/* Full-Height Playhead Needle spanning Ruler + all Tracks */}
            <div className="nle-playhead" style={{ left: playheadX }}>
              <div className="nle-playhead-line" />
              <div className="nle-playhead-cap" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});
