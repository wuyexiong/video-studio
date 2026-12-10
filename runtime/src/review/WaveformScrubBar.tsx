import React, { useCallback, useEffect, useRef } from 'react';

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

export const WaveformScrubBar: React.FC<WaveformScrubBarProps> = ({
  samples,
  totalFrames,
  currentFrame,
  sceneBoundaries,
  loopRange,
  onSeekFrame,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef<boolean>(false);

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
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(100, Math.floor(wrap.clientWidth));
    const h = Math.max(24, Math.floor(wrap.clientHeight));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Center subtle zero-line
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(0, Math.floor(h / 2), w, 1);

    // Active loop range backdrop (Vercel monochrome)
    if (loopRange && totalFrames > 1) {
      const lx1 = (loopRange.startFrame / (totalFrames - 1)) * w;
      const lx2 = (loopRange.endFrame / (totalFrames - 1)) * w;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
      ctx.fillRect(lx1, 0, Math.max(3, lx2 - lx1), h);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(lx1, 0, 1.5, h);
      ctx.fillRect(Math.max(lx1 + 2, lx2 - 1.5), 0, 1.5, h);
    }

    // Scene boundary subtle vertical dividers
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    for (const bf of sceneBoundaries) {
      if (bf <= 0 || bf >= totalFrames) continue;
      const x = Math.round((bf / Math.max(1, totalFrames - 1)) * w);
      ctx.fillRect(x, 0, 1, h);
    }

    // Real voice amplitude bars
    const n = samples.length;
    const progressRatio = Math.max(0, Math.min(1, currentFrame / Math.max(1, totalFrames - 1)));
    const playedX = progressRatio * w;

    if (n > 0) {
      const step = w / n;
      const barW = Math.max(1, step * 0.68);
      for (let i = 0; i < n; i++) {
        const amp = samples[i];
        const x = i * step;
        const isQuiet = amp < 0.06;
        const barH = Math.max(2, Math.round(Math.pow(amp, 0.78) * (h - 8)));
        const y = Math.round((h - barH) / 2);

        if (isQuiet) {
          ctx.fillStyle = x <= playedX ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.08)';
        } else if (x <= playedX) {
          ctx.fillStyle = '#EDEDED';
        } else {
          ctx.fillStyle = '#3A3A3A';
        }
        ctx.fillRect(x, y, barW, barH);
      }
    }

    // Crisp playhead needle
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(Math.max(0, Math.min(w - 2, playedX - 1)), 0, 2, h);
    ctx.restore();
  }, [samples, totalFrames, currentFrame, sceneBoundaries, loopRange]);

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
};
