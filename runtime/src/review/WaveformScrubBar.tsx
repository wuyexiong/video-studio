import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface LoopRange {
  startFrame: number;
  endFrame: number;
  label: string;
}

export interface WaveformSceneBand {
  sceneId: string;
  startFrame: number;
  endFrame: number;
  status: 'approved' | 'flagged' | 'pending';
}

export interface WaveformNoteMarker {
  key: string;
  frame: number;
  label: string;
}

export interface WaveformHoverInfo {
  timecode: string;
  label: string;
  status?: 'approved' | 'flagged' | 'pending';
}

export interface WaveformScrubBarProps {
  samples: number[];
  totalFrames: number;
  currentFrame: number;
  sceneBoundaries: number[];
  sceneBands?: WaveformSceneBand[];
  noteMarkers?: WaveformNoteMarker[];
  loopRange: LoopRange | null;
  resolveHoverInfo?: (frame: number) => WaveformHoverInfo | null;
  onSeekFrame: (frame: number) => void;
}

interface StaticWaveformLayers {
  w: number;
  h: number;
  dpr: number;
  unplayed: HTMLCanvasElement;
  played: HTMLCanvasElement;
}

export const WaveformScrubBar: React.FC<WaveformScrubBarProps> = React.memo(
  ({
    samples,
    totalFrames,
    currentFrame,
    sceneBoundaries,
    sceneBands,
    noteMarkers,
    loopRange,
    resolveHoverInfo,
    onSeekFrame,
  }) => {
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const layersRef = useRef<StaticWaveformLayers | null>(null);
    const draggingRef = useRef<boolean>(false);
    const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
    const [hoverState, setHoverState] = useState<{ pct: number; frame: number } | null>(null);

    const clientXToRatio = useCallback((clientX: number): number | null => {
      const el = wrapRef.current;
      if (!el || totalFrames <= 1) return null;
      const rect = el.getBoundingClientRect();
      return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    }, [totalFrames]);

    const scrubFromClientX = useCallback(
      (clientX: number) => {
        const ratio = clientXToRatio(clientX);
        if (ratio === null) return;
        const frame = Math.round(ratio * (totalFrames - 1));
        setHoverState({ pct: ratio * 100, frame });
        onSeekFrame(frame);
      },
      [clientXToRatio, onSeekFrame, totalFrames]
    );

    useEffect(() => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const update = () => {
        const w = Math.max(100, Math.floor(wrap.clientWidth));
        const h = Math.max(28, Math.floor(wrap.clientHeight));
        setBoxSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      };
      update();
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(update);
        ro.observe(wrap);
        return () => ro.disconnect();
      }
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }, []);

    // Pre-render static unplayed & played waveform + review situation layers onto offscreen canvases
    useEffect(() => {
      const wrap = wrapRef.current;
      const w = boxSize.w || (wrap ? Math.max(100, Math.floor(wrap.clientWidth)) : 0);
      const h = boxSize.h || (wrap ? Math.max(28, Math.floor(wrap.clientHeight)) : 0);
      if (w <= 0 || h <= 0) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const pw = Math.floor(w * dpr);
      const ph = Math.floor(h * dpr);
      const denom = Math.max(1, totalFrames - 1);
      const topBandH = 3;
      const waveTop = topBandH + 3;
      const waveBottom = h - 5;
      const waveH = Math.max(12, waveBottom - waveTop);
      const waveMidY = waveTop + Math.floor(waveH / 2);

      const renderLayer = (playedStyle: boolean): HTMLCanvasElement => {
        const off = document.createElement('canvas');
        off.width = pw;
        off.height = ph;
        const ctx = off.getContext('2d');
        if (!ctx) return off;

        ctx.save();
        ctx.scale(dpr, dpr);

        // 1. Top 3px review status ribbon (emerald=approved, coral=flagged, subtle=pending)
        if (sceneBands && sceneBands.length > 0) {
          for (const b of sceneBands) {
            const x1 = (b.startFrame / denom) * w;
            const x2 = (b.endFrame / denom) * w;
            const segW = Math.max(1.5, x2 - x1 - 1);
            ctx.fillStyle =
              b.status === 'approved'
                ? '#46A758'
                : b.status === 'flagged'
                ? '#E5484D'
                : 'rgba(255, 255, 255, 0.08)';
            ctx.fillRect(x1, 0, segW, topBandH);
          }
        }

        // 2. Center subtle zero-line
        ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.fillRect(0, waveMidY, w, 1);

        // 3. Scene boundary subtle vertical dividers
        ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
        for (const bf of sceneBoundaries) {
          if (bf <= 0 || bf >= totalFrames) continue;
          const x = Math.round((bf / denom) * w);
          ctx.fillRect(x, topBandH, 1, h - topBandH);
        }

        // 4. Real voice amplitude bars
        const n = samples.length;
        if (n > 0) {
          const step = w / n;
          const barW = Math.max(1, step * 0.68);
          const quietColor = playedStyle ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.08)';
          const activeColor = playedStyle ? '#EDEDED' : '#3C3C3C';
          for (let i = 0; i < n; i++) {
            const amp = samples[i];
            const x = i * step;
            const barH = Math.max(2, Math.round(Math.pow(amp, 0.78) * (waveH - 2)));
            const y = Math.round(waveMidY - barH / 2);
            ctx.fillStyle = amp < 0.06 ? quietColor : activeColor;
            ctx.fillRect(x, y, barW, barH);
          }
        }

        // 5. Note marker pins along bottom edge + subtle coral hairlines
        if (noteMarkers && noteMarkers.length > 0) {
          for (const mk of noteMarkers) {
            const mx = Math.max(2, Math.min(w - 2, (mk.frame / denom) * w));
            ctx.fillStyle = 'rgba(229, 72, 77, 0.38)';
            ctx.fillRect(Math.round(mx), topBandH, 1, h - topBandH);
            ctx.fillStyle = '#FF6166';
            ctx.beginPath();
            ctx.arc(mx, h - 3, 2.3, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.restore();
        return off;
      };

      layersRef.current = {
        w,
        h,
        dpr,
        unplayed: renderLayer(false),
        played: renderLayer(true),
      };
    }, [samples, totalFrames, sceneBoundaries, sceneBands, noteMarkers, boxSize.w, boxSize.h]);

    // Lightweight per-frame composite: 2 offscreen bitmap blits + optional loop highlight + 2px playhead needle
    useEffect(() => {
      const canvas = canvasRef.current;
      const layers = layersRef.current;
      if (!canvas || !layers) return;

      const { w, h, dpr, unplayed, played } = layers;
      const pw = Math.floor(w * dpr);
      const ph = Math.floor(h * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, pw, ph);

      // 1. Base unplayed waveform blit
      ctx.drawImage(unplayed, 0, 0);

      // 2. Played region clipped blit
      const denom = Math.max(1, totalFrames - 1);
      const progressRatio = Math.max(0, Math.min(1, currentFrame / denom));
      const playedX = progressRatio * w;
      if (playedX > 0.5) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, Math.ceil(playedX * dpr), ph);
        ctx.clip();
        ctx.drawImage(played, 0, 0);
        ctx.restore();
      }

      // 3. Optional loop highlight + crisp playhead needle
      ctx.save();
      ctx.scale(dpr, dpr);
      if (loopRange && totalFrames > 1) {
        const lx1 = (loopRange.startFrame / denom) * w;
        const lx2 = (loopRange.endFrame / denom) * w;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.fillRect(lx1, 0, Math.max(3, lx2 - lx1), h);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(lx1, 0, 1.5, h);
        ctx.fillRect(Math.max(lx1 + 2, lx2 - 1.5), 0, 1.5, h);
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(Math.max(0, Math.min(w - 2, playedX - 1)), 0, 2, h);
      ctx.restore();
    }, [samples, totalFrames, currentFrame, sceneBoundaries, sceneBands, noteMarkers, loopRange, boxSize.w, boxSize.h]);

    const hoverInfo = hoverState && resolveHoverInfo ? resolveHoverInfo(hoverState.frame) : null;
    const clampedTipPct = hoverState ? Math.max(10, Math.min(90, hoverState.pct)) : 50;

    return (
      <div
        ref={wrapRef}
        className="rv-wf-wrap"
        title="点击或左右拖拽真实声波态势轨（顶部绿条=通过 · 红条/红点=待改批注）"
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          scrubFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) {
            scrubFromClientX(e.clientX);
            return;
          }
          const ratio = clientXToRatio(e.clientX);
          if (ratio !== null) {
            setHoverState({ pct: ratio * 100, frame: Math.round(ratio * (totalFrames - 1)) });
          }
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
          setHoverState(null);
        }}
        onPointerLeave={() => {
          if (!draggingRef.current) setHoverState(null);
        }}
      >
        <div className="rv-wf-inner">
          <canvas ref={canvasRef} className="rv-wf-canvas" />
          {loopRange && <span className="rv-wf-loop-badge">LOOP · {loopRange.label}</span>}
          {hoverState && (
            <div className="rv-wf-hover-line" style={{ left: `${hoverState.pct.toFixed(2)}%` }} />
          )}
        </div>
        {hoverState && hoverInfo && (
          <div className="rv-wf-hover-tip" style={{ left: `${clampedTipPct.toFixed(2)}%` }}>
            {hoverInfo.status && hoverInfo.status !== 'pending' && (
              <span
                className="rv-wf-hover-dot"
                style={{ background: hoverInfo.status === 'flagged' ? 'var(--coral)' : 'var(--emerald)' }}
              />
            )}
            <span style={{ color: '#FFFFFF', fontWeight: 600 }}>{hoverInfo.timecode}</span>
            <span style={{ color: 'var(--muted)' }}>{hoverInfo.label}</span>
          </div>
        )}
      </div>
    );
  }
);
