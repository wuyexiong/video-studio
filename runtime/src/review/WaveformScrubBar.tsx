import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface LoopRange {
  startFrame: number;
  endFrame: number;
  label: string;
}

export interface WaveformScrubBarProps {
  samples: number[];
  totalFrames: number;
  currentFrame: number;
  sceneBoundaries: number[];
  loopRange: LoopRange | null;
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
  ({ samples, totalFrames, currentFrame, sceneBoundaries, loopRange, onSeekFrame }) => {
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const layersRef = useRef<StaticWaveformLayers | null>(null);
    const draggingRef = useRef<boolean>(false);
    const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

    const scrubFromClientX = useCallback(
      (clientX: number) => {
        const el = wrapRef.current;
        if (!el || totalFrames <= 1) return;
        const rect = el.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
        onSeekFrame(Math.round(ratio * (totalFrames - 1)));
      },
      [onSeekFrame, totalFrames]
    );

    useEffect(() => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const update = () => {
        const w = Math.max(100, Math.floor(wrap.clientWidth));
        const h = Math.max(24, Math.floor(wrap.clientHeight));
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

    // Pre-render static unplayed & played waveform bars onto offscreen canvases (only rebuilds when audio/layout changes)
    useEffect(() => {
      const wrap = wrapRef.current;
      const w = boxSize.w || (wrap ? Math.max(100, Math.floor(wrap.clientWidth)) : 0);
      const h = boxSize.h || (wrap ? Math.max(24, Math.floor(wrap.clientHeight)) : 0);
      if (w <= 0 || h <= 0) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const pw = Math.floor(w * dpr);
      const ph = Math.floor(h * dpr);

      const renderLayer = (playedStyle: boolean): HTMLCanvasElement => {
        const off = document.createElement('canvas');
        off.width = pw;
        off.height = ph;
        const ctx = off.getContext('2d');
        if (!ctx) return off;

        ctx.save();
        ctx.scale(dpr, dpr);

        // Center subtle zero-line
        ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.fillRect(0, Math.floor(h / 2), w, 1);

        // Scene boundary subtle vertical dividers
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        const denom = Math.max(1, totalFrames - 1);
        for (const bf of sceneBoundaries) {
          if (bf <= 0 || bf >= totalFrames) continue;
          const x = Math.round((bf / denom) * w);
          ctx.fillRect(x, 0, 1, h);
        }

        // Real voice amplitude bars
        const n = samples.length;
        if (n > 0) {
          const step = w / n;
          const barW = Math.max(1, step * 0.68);
          const quietColor = playedStyle ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.08)';
          const activeColor = playedStyle ? '#EDEDED' : '#3A3A3A';
          for (let i = 0; i < n; i++) {
            const amp = samples[i];
            const x = i * step;
            const barH = Math.max(2, Math.round(Math.pow(amp, 0.78) * (h - 8)));
            const y = Math.round((h - barH) / 2);
            ctx.fillStyle = amp < 0.06 ? quietColor : activeColor;
            ctx.fillRect(x, y, barW, barH);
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
    }, [samples, totalFrames, sceneBoundaries, boxSize.w, boxSize.h]);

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
    }, [samples, totalFrames, currentFrame, sceneBoundaries, loopRange, boxSize.w, boxSize.h]);

    return (
      <div
        ref={wrapRef}
        className="rv-wf-wrap"
        title="点击或左右拖拽真实声波轨精准定位（空白低谷即停顿区）"
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          scrubFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          scrubFromClientX(e.clientX);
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
        }}
      >
        <canvas ref={canvasRef} className="rv-wf-canvas" />
        <span className="rv-wf-tag">WAVEFORM · 拖拽声波定位</span>
        {loopRange && <span className="rv-wf-loop-badge">LOOP · {loopRange.label}</span>}
      </div>
    );
  }
);
