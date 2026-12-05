import React from 'react';
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { SPRING_SILKY, SPRING_SNAPPY, TOKENS, Tone, settle, tonePalette } from '../theme/tokens';
import { StudioVectorIcon } from './icons';
import type { StudioScene } from './types';

import { staticFile } from 'remotion';

export function safeStaticSrc(src?: string): string {
  const clean = String(src ?? '').trim();
  if (!clean) return '';
  if (/^(https?:|data:|blob:)/i.test(clean)) return clean;
  return staticFile(clean.replace(/^\.?\//, ''));
}

export function formatRollingMetric(raw: unknown, progress: number): string {
  const str = String(raw ?? '');
  if (!str || progress >= 0.99) return str;
  return str.replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, (match) => {
    const hasComma = match.includes(',');
    const clean = match.replace(/,/g, '');
    const num = parseFloat(clean);
    if (isNaN(num)) return match;
    const cur = num * progress;
    if (clean.includes('.')) {
      const decimals = clean.split('.')[1]?.length || 1;
      const [intPart, decPart] = cur.toFixed(decimals).split('.');
      const fmtInt = hasComma ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : intPart;
      return `${fmtInt}.${decPart}`;
    }
    const rounded = String(Math.round(cur));
    return hasComma ? rounded.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : rounded;
  });
}

export type FocusTarget = number | 'all' | 'overview';

export function resolveFocusedTarget(
  clauseIdx: number,
  numClauses: number,
  numItems: number,
  customFocus?: FocusTarget[]
): FocusTarget {
  if (Array.isArray(customFocus) && customFocus[clauseIdx] !== undefined) {
    const raw = customFocus[clauseIdx];
    return typeof raw === 'number' && raw < 0 ? 'overview' : raw;
  }
  if (numItems <= 0) return 0;
  if (numClauses === numItems + 1 && numItems >= 2) {
    return clauseIdx === 0 ? 'overview' : Math.min(numItems - 1, clauseIdx - 1);
  }
  return Math.min(numItems - 1, Math.max(0, clauseIdx));
}

export function getSmoothClauseValue(
  scene: StudioScene,
  frame: number,
  fps: number,
  valueAtClause: (clauseIdx: number) => number
): number {
  const clauses = Array.isArray(scene?.clauses) ? scene.clauses : [];
  const n = Math.max(1, clauses.length);
  let val = valueAtClause(0);
  for (let k = 1; k < n; k++) {
    const prevV = valueAtClause(k - 1);
    const nextV = valueAtClause(k);
    if (Math.abs(nextV - prevV) > 0.001 && clauses[k]) {
      const triggerF = Math.max(2, Math.round((clauses[k].start - (scene.start || 0) - 0.04) * fps));
      if (frame >= triggerF) {
        const elapsed = frame - triggerF;
        const sp = elapsed >= 45 ? 1 : settle(spring({ frame: elapsed, fps, config: SPRING_SILKY }));
        val += (nextV - prevV) * sp;
      }
    }
  }
  if (Math.abs(val - 1) <= 0.005) return 1;
  if (Math.abs(val) <= 0.005) return 0;
  return Math.max(0, Math.min(1, val));
}

export const SceneStageTransition: React.FC<{
  durationInFrames: number;
  fadeOnly?: boolean;
  children: React.ReactNode;
}> = ({ durationInFrames, fadeOnly = false, children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enterP = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const exitFrames = 8;
  const isExiting = durationInFrames > 20 && frame > durationInFrames - exitFrames;
  const exitP = isExiting
    ? interpolate(frame, [durationInFrames - exitFrames, durationInFrames], [1, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
        easing: Easing.in(Easing.cubic),
      })
    : 1;
  const isStationary = fadeOnly || (enterP === 1 && !isExiting);
  const scale = interpolate(enterP, [0, 1], [0.985, 1]) * interpolate(exitP, [0, 1], [0.99, 1]);
  const translateY = interpolate(enterP, [0, 1], [14, 0]);

  return (
    <AbsoluteFill
      style={{
        opacity: Math.min(enterP, exitP),
        transform: isStationary ? 'none' : `translate3d(0, ${translateY.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

export function getBeatFrame(scene: StudioScene, clauseIdx: number, fps: number, fallbackRatio = 0.48): number {
  const clauses = Array.isArray(scene?.clauses) ? scene.clauses : [];
  const cl = clauses[clauseIdx];
  const scStart = Number.isFinite(scene?.start) ? scene.start : 0;
  if (cl && Number.isFinite(cl.start)) {
    return Math.max(4, Math.round((cl.start - scStart) * fps));
  }
  const safeDur =
    Number.isFinite(scene?.duration) && scene.duration > 0
      ? scene.duration
      : Math.max(0.2, (Number.isFinite(scene?.end) ? scene.end : scStart + 3) - scStart);
  return Math.max(8, Math.round(safeDur * fallbackRatio * fps));
}

export function getActiveClauseIdx(scene: StudioScene, frame: number, fps: number): number {
  const clauses = Array.isArray(scene?.clauses) ? scene.clauses : [];
  const scStart = Number.isFinite(scene?.start) ? scene.start : 0;
  const absSec = scStart + frame / fps;
  let active = 0;
  for (let i = 0; i < clauses.length; i++) {
    if (clauses[i] && absSec >= clauses[i].start - 0.08) {
      active = i;
    }
  }
  return active;
}

export function hasSceneHeaderContent(data?: Record<string, unknown>): boolean {
  if (!data) return false;
  return Boolean(
    data.topTitle ||
      data.topPill ||
      (Array.isArray(data.stepper) && data.stepper.length > 0)
  );
}

export function computeSceneHeaderSafeTop(data?: Record<string, unknown>, minTop?: number): number {
  if (!hasSceneHeaderContent(data)) return 0;
  const steps = Array.isArray(data?.stepper) ? data!.stepper : [];
  const subSteps = Array.isArray(data?.subStepper) ? data!.subStepper : [];
  const hasBrackets = Boolean(data?.stepperBracket) || Array.isArray(data?.stepperBrackets);
  const isCircles =
    data?.stepperStyle === 'circles' ||
    hasBrackets ||
    (data?.stepperStyle !== 'pills' && steps.length >= 4);
  let h = Math.max(88, typeof minTop === 'number' ? minTop : 88);
  if (steps.length > 0) {
    h += isCircles ? (hasBrackets ? 128 : 104) : 60;
    if (!isCircles && subSteps.length > 0) h += 56;
  }
  if (data?.topPill) h += 60;
  if (data?.topTitle) h += 74;
  return h;
}

// Universal Top Scene Thesis Header + Context Pill + Connected Multi-Stage Stepper Bar
export const SceneThesisHeader: React.FC<{ scene: StudioScene; minTop?: number }> = ({ scene, minTop }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const rawSteps: Array<string | { label: string; status?: 'done' | 'active' | 'pending' }> = Array.isArray(d.stepper)
    ? d.stepper
    : [];
  const subSteps: string[] = Array.isArray(d.subStepper) ? d.subStepper : [];

  if (!d.topPill && !d.topTitle && rawSteps.length === 0) return null;

  const enter = settle(spring({ frame, fps, config: SPRING_SNAPPY }));
  const activeClause = getActiveClauseIdx(scene, frame, fps);
  const accentPal = tonePalette(d.topAccentTone || 'amber');
  const titleStr = String(d.topTitle || '');
  const accentWord = String(d.topAccentWord || '');
  const activeStepIdx = typeof d.activeStepIndex === 'number' ? d.activeStepIndex : 0;
  const activeSubIdx =
    typeof d.activeSubStepIndex === 'number'
      ? d.activeSubStepIndex
      : Math.min(Math.max(0, subSteps.length - 1), activeClause);
  const defaultTop = rawSteps.length > 0 ? 86 : 92;
  const resolvedTop = Math.max(defaultTop, typeof minTop === 'number' ? minTop : defaultTop);

  const renderTitle = () => {
    if (!accentWord || !titleStr.includes(accentWord)) {
      return titleStr;
    }
    const parts = titleStr.split(accentWord);
    return (
      <>
        {parts[0]}
        <span style={{ color: accentPal.fg }}>{accentWord}</span>
        {parts.slice(1).join(accentWord)}
      </>
    );
  };

  return (
    <div
      style={{
        position: 'absolute',
        top: resolvedTop,
        left: 0,
        right: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 14,
        zIndex: 40,
        opacity: enter,
        transform: enter === 1 ? 'none' : `translate3d(0, ${interpolate(enter, [0, 1], [-14, 0]).toFixed(2)}px, 0)`,
        pointerEvents: 'none',
      }}
    >
      {rawSteps.length > 0 && (() => {
        const useCircleStepper =
          d.stepperStyle === 'circles' ||
          Boolean(d.stepperBracket) ||
          Array.isArray(d.stepperBrackets) ||
          (d.stepperStyle !== 'pills' && rawSteps.length >= 4);
        const brackets: Array<{ startIndex: number; endIndex: number; label: string }> = Array.isArray(d.stepperBrackets)
          ? d.stepperBrackets
          : d.stepperBracket
          ? [d.stepperBracket]
          : [];

        if (useCircleStepper) {
          return (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 0 }}>
                {rawSteps.map((st, idx) => {
                  const label = typeof st === 'string' ? st : st.label;
                  const status: 'done' | 'active' | 'pending' =
                    typeof st === 'object' && st.status
                      ? st.status
                      : idx < activeStepIdx
                      ? 'done'
                      : idx === activeStepIdx
                      ? 'active'
                      : 'pending';
                  const isDone = status === 'done';
                  const isActive = status === 'active';
                  const matchedBracket = brackets.find((b) => idx >= b.startIndex && idx <= b.endIndex);
                  const isBStart = matchedBracket && idx === matchedBracket.startIndex;
                  const isBEnd = matchedBracket && idx === matchedBracket.endIndex;
                  return (
                    <React.Fragment key={idx}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, minWidth: 162, position: 'relative' }}>
                        {matchedBracket && (
                          <div
                            style={{
                              position: 'absolute',
                              top: -22,
                              left: isBStart ? 24 : -26,
                              right: isBEnd ? 24 : -26,
                              height: 12,
                              borderTop: `2.5px solid ${TOKENS.amber}`,
                              borderLeft: isBStart ? `2.5px solid ${TOKENS.amber}` : 'none',
                              borderRight: isBEnd ? `2.5px solid ${TOKENS.amber}` : 'none',
                              display: 'flex',
                              justifyContent: 'center',
                            }}
                          >
                            {idx === Math.floor((matchedBracket.startIndex + matchedBracket.endIndex) / 2) && (
                              <span
                                style={{
                                  position: 'absolute',
                                  top: -24,
                                  padding: '0 8px',
                                  background: TOKENS.canvas,
                                  fontFamily: TOKENS.fontMono,
                                  fontSize: 17,
                                  fontWeight: 900,
                                  color: TOKENS.amber,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {matchedBracket.label}
                              </span>
                            )}
                          </div>
                        )}
                        <div
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: '50%',
                            background: isActive ? TOKENS.amberSoft : '#343438',
                            border: `2.5px solid ${isActive ? TOKENS.amber : isDone ? '#8A8A90' : '#4E4E54'}`,
                            boxShadow: isActive ? '0 0 22px rgba(254, 138, 0, 0.42)' : 'none',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontFamily: TOKENS.fontMono,
                            fontSize: 20,
                            fontWeight: 900,
                            color: isActive || isDone ? TOKENS.ink : TOKENS.inkMuted,
                          }}
                        >
                          {isDone ? <StudioVectorIcon name="check" color="#FFFFFF" size={20} strokeWidth={2.8} /> : idx + 1}
                        </div>
                        <div
                          style={{
                            height: 42,
                            padding: '0 22px',
                            borderRadius: 999,
                            background: isActive ? TOKENS.amberSoft : '#303034',
                            border: `1.5px solid ${isActive ? TOKENS.amber : isDone ? '#5C5C62' : '#444449'}`,
                            boxShadow: isActive ? '0 6px 20px rgba(254, 138, 0, 0.24)' : 'none',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 20,
                            fontWeight: 800,
                            color: isActive || isDone ? TOKENS.ink : TOKENS.inkMuted,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {label}
                        </div>
                      </div>
                      {idx < rawSteps.length - 1 && (
                        <div style={{ height: 44, display: 'flex', alignItems: 'center', padding: '0 4px' }}>
                          <svg width="52" height="18" viewBox="0 0 52 18" fill="none">
                            <line x1="2" y1="9" x2="44" y2="9" stroke={isDone ? '#C4C4CC' : '#525258'} strokeWidth="2.2" />
                            <polyline points="38 4 45 9 38 14" stroke={isDone ? '#C4C4CC' : '#525258'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          );
        }

        return (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
              {rawSteps.map((st, idx) => {
                const label = typeof st === 'string' ? st : st.label;
                const status: 'done' | 'active' | 'pending' =
                  typeof st === 'object' && st.status
                    ? st.status
                    : idx < activeStepIdx
                    ? 'done'
                    : idx === activeStepIdx
                    ? 'active'
                    : 'pending';
                const isDone = status === 'done';
                const isActive = status === 'active';
                return (
                  <React.Fragment key={idx}>
                    <div
                      style={{
                        minWidth: 210,
                        height: 46,
                        padding: '0 28px',
                        borderRadius: 999,
                        background: isActive ? TOKENS.amber : '#38383A',
                        border: `1.5px solid ${isActive ? TOKENS.amber : '#4A4A4E'}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 10,
                        fontSize: 23,
                        fontWeight: 800,
                        color: isActive ? '#141416' : isDone ? TOKENS.ink : TOKENS.inkSecondary,
                        boxShadow: isActive ? '0 8px 24px rgba(254, 138, 0, 0.28)' : 'none',
                      }}
                    >
                      {isDone && (
                        <span
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: '50%',
                            background: TOKENS.emeraldMint,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <StudioVectorIcon name="check" color="#0B1F1A" size={14} strokeWidth={3} />
                        </span>
                      )}
                      <span>{label}</span>
                    </div>
                    {idx < rawSteps.length - 1 && (
                      <div
                        style={{
                          width: 38,
                          height: 2.5,
                          background: isDone ? TOKENS.emerald : '#4A4A4E',
                        }}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {subSteps.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                {subSteps.map((sub, sIdx) => {
                  const isSubActive = sIdx === activeSubIdx;
                  const isSubDone = sIdx < activeSubIdx;
                  return (
                    <div
                      key={sIdx}
                      style={{
                        minWidth: 168,
                        height: 44,
                        padding: '0 24px',
                        borderRadius: 999,
                        background: isSubActive ? TOKENS.amber : isSubDone ? '#343438' : 'transparent',
                        border: isSubActive
                          ? `1.5px solid ${TOKENS.amber}`
                          : `1.5px dashed ${isSubDone ? TOKENS.emerald : '#66666B'}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 21,
                        fontWeight: 800,
                        color: isSubActive ? '#141416' : TOKENS.inkSecondary,
                      }}
                    >
                      {sub}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}
      {d.topPill && (
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 12,
            padding: '10px 26px',
            borderRadius: 999,
            background: '#322F2B',
            border: '1.5px solid rgba(254, 138, 0, 0.38)',
            fontSize: 24,
            fontWeight: 800,
            color: TOKENS.ink,
            letterSpacing: '0.03em',
          }}
        >
          {d.topPillTag ? (
            <span
              style={{
                padding: '2px 10px',
                borderRadius: 999,
                background: TOKENS.amberSoft,
                color: TOKENS.amber,
                fontSize: 18,
                fontWeight: 800,
              }}
            >
              {d.topPillTag}
            </span>
          ) : (
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: TOKENS.amber }} />
          )}
          <span>{d.topPill}</span>
        </div>
      )}
      {d.topTitle && (
        <div
          style={{
            fontSize: 52,
            fontWeight: 800,
            color: TOKENS.ink,
            letterSpacing: '-0.015em',
            textAlign: 'center',
          }}
        >
          {renderTitle()}
        </div>
      )}
    </div>
  );
};
