import React, { useId } from 'react';
import { TOKENS } from '../theme/tokens';
import type { WaveformStyle } from './types';

function sampleBar(bars: number[], p: number): number {
  if (!bars.length) return 0;
  const clampedP = Math.max(0, Math.min(1, p));
  const idx = clampedP * (bars.length - 1);
  const i0 = Math.floor(idx);
  const i1 = Math.min(bars.length - 1, i0 + 1);
  const frac = idx - i0;
  return bars[i0] * (1 - frac) + bars[i1] * frac;
}

function buildSilkPath(
  width: number,
  axisY: number,
  maxAmp: number,
  bars: number[],
  energy: number,
  t: number,
  freq: number,
  speed: number,
  ampScale: number,
  phase: number,
  isReflection: boolean
): string {
  const steps = 56;
  const parts: string[] = [];
  const activeGain = 0.12 + Math.min(1, energy * 1.35) * 0.96;
  for (let i = 0; i <= steps; i++) {
    const p = i / steps;
    const x = p * width;
    const env = Math.pow(Math.sin(p * Math.PI), 1.55);
    const local = 0.22 + Math.max(0, Math.min(1, sampleBar(bars, p))) * 0.85;
    const dy =
      Math.sin(p * Math.PI * 2 * freq + t * speed + phase) *
      maxAmp *
      env *
      local *
      ampScale *
      activeGain;
    const y = isReflection ? axisY + 18 - dy * 0.44 : axisY + dy;
    parts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return parts.join(' ');
}

/**
 * Bottom-right real-time voice waveform HUD.
 * - 'silk_prism' (default): Option L — borderless emerald/amber/coral prism silk ribbons with obsidian reflection.
 * - 'silk_ribbon': Option A — borderless 3-layer warm amber/white/coral flowing silk ribbons.
 * - 'bars': Original 1st-edition classic 16-bar pill HUD (100% preserved).
 */
export const VoiceWaveformHud: React.FC<{
  bars: number[];
  frame: number;
  fps: number;
  styleVariant?: WaveformStyle | string;
}> = ({ bars, frame, fps, styleVariant = 'silk_prism' }) => {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');

  const avgEnergy = bars.length > 0 ? bars.reduce((a, b) => a + b, 0) / bars.length : 0;
  const isSpeaking = avgEnergy > 0.045;

  if (styleVariant === 'silk_ribbon') {
    const W = 186;
    const H = 76;
    const axisY = H / 2;
    const maxAmp = 29;
    const t = frame / Math.max(1, fps);

    const layers = [
      {
        id: `sr_g0_${uid}`,
        freq: 2.2,
        speed: 3.1,
        amp: 0.72,
        lw: 2.0,
        phase: 0.9,
        glow: false,
        stops: [
          { offset: '0%', color: '#FF5A5F', opacity: 0 },
          { offset: '22%', color: '#FF5A5F', opacity: 0.48 },
          { offset: '78%', color: '#FF5A5F', opacity: 0.48 },
          { offset: '100%', color: '#FF5A5F', opacity: 0 },
        ],
      },
      {
        id: `sr_g1_${uid}`,
        freq: 3.0,
        speed: -2.4,
        amp: 0.85,
        lw: 2.2,
        phase: 2.1,
        glow: false,
        stops: [
          { offset: '0%', color: '#F5F5F4', opacity: 0 },
          { offset: '22%', color: '#F5F5F4', opacity: 0.64 },
          { offset: '78%', color: '#F5F5F4', opacity: 0.64 },
          { offset: '100%', color: '#F5F5F4', opacity: 0 },
        ],
      },
      {
        id: `sr_g2_${uid}`,
        freq: 2.6,
        speed: 4.2,
        amp: 1.0,
        lw: 3.0,
        phase: 0,
        glow: true,
        stops: [
          { offset: '0%', color: '#FE8A00', opacity: 0 },
          { offset: '18%', color: '#FE8A00', opacity: 1 },
          { offset: '50%', color: '#FFB84D', opacity: 1 },
          { offset: '82%', color: '#FE8A00', opacity: 1 },
          { offset: '100%', color: '#FE8A00', opacity: 0 },
        ],
      },
    ];

    return (
      <div
        data-voice-waveform-hud="silk_ribbon"
        style={{
          position: 'absolute',
          right: 22,
          bottom: 48,
          width: W,
          height: H,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
          zIndex: 65,
        }}
      >
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          style={{ overflow: 'visible', display: 'block' }}
        >
          <defs>
            {layers.map((L) => (
              <linearGradient key={L.id} id={L.id} x1="0%" y1="0%" x2="100%" y2="0%">
                {L.stops.map((st, idx) => (
                  <stop
                    key={idx}
                    offset={st.offset}
                    stopColor={st.color}
                    stopOpacity={st.opacity}
                  />
                ))}
              </linearGradient>
            ))}
          </defs>

          {/* Dual-stroke soft halo replaces per-frame SVG <feGaussianBlur> offscreen RenderPass at 4K */}
          {layers.map((L) => {
            const d = buildSilkPath(W, axisY, maxAmp, bars, avgEnergy, t, L.freq, L.speed, L.amp, L.phase, false);
            return (
              <React.Fragment key={L.id}>
                {L.glow && (
                  <>
                    <path d={d} fill="none" stroke={`url(#${L.id})`} strokeWidth={L.lw * 3.4} strokeLinecap="round" strokeLinejoin="round" opacity={0.16} />
                    <path d={d} fill="none" stroke={`url(#${L.id})`} strokeWidth={L.lw * 2.0} strokeLinecap="round" strokeLinejoin="round" opacity={0.32} />
                  </>
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={`url(#${L.id})`}
                  strokeWidth={L.lw}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </React.Fragment>
            );
          })}
        </svg>
      </div>
    );
  }

  if (styleVariant === 'silk_prism') {
    const W = 186;
    const H = 84;
    const axisY = 36;
    const maxAmp = 26;
    const t = frame / Math.max(1, fps);

    const layers = [
      {
        id: `sp_g0_${uid}`,
        freq: 2.0,
        speed: -2.6,
        amp: 0.78,
        lw: 2.1,
        phase: 1.4,
        glow: false,
        stops: [
          { offset: '0%', color: '#17B7A6', opacity: 0 },
          { offset: '28%', color: '#17B7A6', opacity: 0.76 },
          { offset: '72%', color: '#FE8A00', opacity: 0.78 },
          { offset: '100%', color: '#FE8A00', opacity: 0 },
        ],
      },
      {
        id: `sp_g1_${uid}`,
        freq: 2.9,
        speed: 3.3,
        amp: 0.62,
        lw: 1.8,
        phase: 3.0,
        glow: false,
        stops: [
          { offset: '0%', color: '#FFF5E1', opacity: 0 },
          { offset: '34%', color: '#FFF5E1', opacity: 0.68 },
          { offset: '68%', color: '#FFD07B', opacity: 0.74 },
          { offset: '100%', color: '#FFD07B', opacity: 0 },
        ],
      },
      {
        id: `sp_g2_${uid}`,
        freq: 2.4,
        speed: 4.1,
        amp: 1.0,
        lw: 3.0,
        phase: 0,
        glow: true,
        stops: [
          { offset: '0%', color: '#FE8A00', opacity: 0 },
          { offset: '24%', color: '#FE8A00', opacity: 1 },
          { offset: '55%', color: '#FFD07B', opacity: 1 },
          { offset: '82%', color: '#FF5A5F', opacity: 0.9 },
          { offset: '100%', color: '#FF5A5F', opacity: 0 },
        ],
      },
    ];

    const dividerGradId = `sp_div_${uid}`;

    return (
      <div
        data-voice-waveform-hud="silk_prism"
        style={{
          position: 'absolute',
          right: 22,
          bottom: 42,
          width: W,
          height: H,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
          zIndex: 65,
        }}
      >
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          style={{ overflow: 'visible', display: 'block' }}
        >
          <defs>
            {layers.map((L) => (
              <linearGradient key={L.id} id={L.id} x1="0%" y1="0%" x2="100%" y2="0%">
                {L.stops.map((st, idx) => (
                  <stop
                    key={idx}
                    offset={st.offset}
                    stopColor={st.color}
                    stopOpacity={st.opacity}
                  />
                ))}
              </linearGradient>
            ))}
            <linearGradient id={dividerGradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0} />
              <stop offset="50%" stopColor="#FFFFFF" stopOpacity={isSpeaking ? 0.16 : 0.08} />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
            </linearGradient>
          </defs>

          {/* Soft Obsidian Lake Reflection */}
          <g opacity={0.25}>
            {layers.map((L) => (
              <path
                key={`ref_${L.id}`}
                d={buildSilkPath(W, axisY, maxAmp, bars, avgEnergy, t, L.freq, L.speed, L.amp, L.phase, true)}
                fill="none"
                stroke={`url(#${L.id})`}
                strokeWidth={L.lw * 0.85}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </g>

          {/* Subtle Horizon Sheen Line */}
          <line
            x1={W * 0.08}
            y1={axisY + 11}
            x2={W * 0.92}
            y2={axisY + 11}
            stroke={`url(#${dividerGradId})`}
            strokeWidth={1}
          />

          {/* Primary Luminous Prism Silk Ribbons (dual-stroke halo avoids per-frame 4K feGaussianBlur) */}
          {layers.map((L) => {
            const d = buildSilkPath(W, axisY, maxAmp, bars, avgEnergy, t, L.freq, L.speed, L.amp, L.phase, false);
            return (
              <React.Fragment key={`main_${L.id}`}>
                {L.glow && (
                  <>
                    <path d={d} fill="none" stroke={`url(#${L.id})`} strokeWidth={L.lw * 3.4} strokeLinecap="round" strokeLinejoin="round" opacity={0.16} />
                    <path d={d} fill="none" stroke={`url(#${L.id})`} strokeWidth={L.lw * 2.0} strokeLinecap="round" strokeLinejoin="round" opacity={0.32} />
                  </>
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={`url(#${L.id})`}
                  strokeWidth={L.lw}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </React.Fragment>
            );
          })}
        </svg>
      </div>
    );
  }

  // Default ('bars'): Original 1st-edition 16-bar pill HUD preserved intact
  return (
    <div
      data-voice-waveform-hud="bars"
      style={{
        position: 'absolute',
        right: 36,
        bottom: 58,
        height: 58,
        padding: '0 18px',
        borderRadius: 999,
        background: 'rgba(18, 18, 20, 0.86)',
        border: `1px solid ${isSpeaking ? TOKENS.amberBorder : 'rgba(69, 69, 72, 0.75)'}`,
        boxShadow: '0 8px 24px rgba(0,0,0,0.32)',
        display: 'flex',
        alignItems: 'center',
        gap: 11,
        pointerEvents: 'none',
        zIndex: 65,
      }}
    >
      <div
        style={{
          width: 8,
          height: 8,
          borderRadius: 999,
          background: isSpeaking ? TOKENS.amber : TOKENS.inkMuted,
          boxShadow: isSpeaking ? `0 0 ${Math.round(6 + avgEnergy * 10)}px ${TOKENS.amber}` : 'none',
          opacity: isSpeaking ? 0.95 : 0.4,
          transform: `scale(${isSpeaking ? 1 + avgEnergy * 0.25 : 0.9})`,
        }}
      />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 3.5,
          height: 36,
        }}
      >
        {bars.map((v, bIdx) => {
          const clamped = Math.max(0, Math.min(1, v));
          const barH = Math.round(4 + Math.pow(clamped, 0.82) * 30);
          const isCenterPeak = clamped > 0.48;
          const isMidVoice = clamped > 0.14;
          const barColor = isCenterPeak
            ? TOKENS.amber
            : isMidVoice
            ? TOKENS.ink
            : 'rgba(161, 161, 170, 0.38)';
          return (
            <div
              key={bIdx}
              style={{
                width: 3.5,
                height: barH,
                borderRadius: 999,
                background: barColor,
                opacity: isCenterPeak ? 1 : isMidVoice ? 0.88 : 0.5,
              }}
            />
          );
        })}
      </div>
    </div>
  );
};
