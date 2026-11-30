import React from 'react';
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { SPRING_BOUNCE, SPRING_SILKY, SPRING_SNAPPY, TOKENS, settle } from '../theme/tokens';
import { StudioVectorIcon } from '../core/icons';
import { getBeatFrame, safeStaticSrc } from '../core/motion';
import type { StudioScene } from '../core/types';

// ============================================================================
// NEW PRIMITIVE 4: slot_validation_and_stopwatch
// ============================================================================
export const PrimitiveSlotValidationAndStopwatch: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const mode: 'slot_check' | 'formula_nan' | 'static_stopwatch' = d.mode || 'slot_check';

  const beat2 = getBeatFrame(scene, 1, fps, 0.4);
  const beat3 = getBeatFrame(scene, Math.min(2, Math.max(1, scene.clauses.length - 1)), fps, 0.72);
  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const p2 = settle(spring({ frame: frame - beat2, fps, config: SPRING_SNAPPY }));
  const p3 = settle(spring({ frame: frame - beat3, fps, config: SPRING_SNAPPY }));

  if (mode === 'formula_nan') {
    const operands: Array<{ value: string; invalid?: boolean }> = Array.isArray(d.operands)
      ? d.operands
      : [{ value: '80' }, { value: '120' }, { value: '"Text"', invalid: true }];
    const hasErr = frame >= beat2;
    const showNan = frame >= beat3;
    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div
          style={{
            width: 580,
            background: TOKENS.card,
            border: `1.5px solid ${hasErr ? TOKENS.coralBorder : TOKENS.borderCrisp}`,
            borderRadius: 22,
            padding: '32px 38px',
            boxShadow: '0 28px 68px rgba(0,0,0,0.5)',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            opacity: p1,
            transform: 'translateY(-12px)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 26, fontWeight: 800, color: TOKENS.ink }}>{d.formulaTitle || 'Calculation'}</span>
            {d.typeBadge && (
              <span
                style={{
                  padding: '4px 16px',
                  borderRadius: 999,
                  border: `1.5px solid ${TOKENS.amber}`,
                  background: TOKENS.amberSoft,
                  color: TOKENS.amber,
                  fontSize: 18,
                  fontWeight: 800,
                }}
              >
                {d.typeBadge}
              </span>
            )}
          </div>

          {operands.map((op, idx) => (
            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <span style={{ width: 28, fontFamily: TOKENS.fontMono, fontSize: 30, fontWeight: 700, color: TOKENS.inkSecondary }}>
                {idx === 0 ? '' : '+'}
              </span>
              <div
                style={{
                  flex: 1,
                  padding: '12px 22px',
                  borderRadius: 12,
                  background: '#262628',
                  border: `2px solid ${op.invalid && hasErr ? TOKENS.amber : TOKENS.border}`,
                  textAlign: 'right',
                  fontFamily: TOKENS.fontMono,
                  fontSize: 32,
                  fontWeight: 800,
                  color: op.invalid ? TOKENS.amber : TOKENS.ink,
                }}
              >
                {op.value}
              </div>
            </div>
          ))}

          <div style={{ height: 2, background: TOKENS.amber, opacity: 0.7, margin: '4px 0' }} />

          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <span style={{ width: 28, fontFamily: TOKENS.fontMono, fontSize: 30, fontWeight: 700, color: TOKENS.inkSecondary }}>
              =
            </span>
            <div
              style={{
                flex: 1,
                padding: '16px 22px',
                borderRadius: 14,
                background: hasErr ? TOKENS.coralSoft : '#262628',
                border: `2px solid ${hasErr ? TOKENS.coral : TOKENS.border}`,
                textAlign: 'center',
                fontFamily: TOKENS.fontMono,
                fontSize: 32,
                fontWeight: 900,
                color: hasErr ? TOKENS.coral : TOKENS.inkMuted,
              }}
            >
              {!hasErr
                ? '?'
                : showNan
                ? d.errorOutput || 'NaN (Not a Number)'
                : d.corruptedOutput || 'Invalid Concatenation'}
            </div>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  if (mode === 'static_stopwatch') {
    const codeLines: Array<{ text: string; isError?: boolean }> = Array.isArray(d.codeLines) ? d.codeLines : [];
    const targetSec = Number(d.scanDurationSec ?? 3.0);
    const sweepP = interpolate(frame, [4, beat2 + 8], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    const caught = frame >= beat2 + 6;
    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 68, opacity: p1, transform: 'translateY(-10px)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
            {d.commandText && (
              <div
                style={{
                  padding: '12px 28px',
                  borderRadius: 999,
                  background: '#1E1E21',
                  border: `1.5px solid ${caught ? TOKENS.coral : TOKENS.borderCrisp}`,
                  fontFamily: TOKENS.fontMono,
                  fontSize: 23,
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                }}
              >
                <span style={{ color: TOKENS.amber }}>$</span>
                <span>{d.commandText}</span>
                {caught && (
                  <span style={{ width: 24, height: 24, borderRadius: '50%', background: TOKENS.coral, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <StudioVectorIcon name="x" color="#FFFFFF" size={14} strokeWidth={2.8} />
                  </span>
                )}
              </div>
            )}
            <div
              style={{
                width: 760,
                background: TOKENS.cardCode,
                border: `1.5px solid ${TOKENS.borderCrisp}`,
                borderRadius: 18,
                overflow: 'hidden',
                boxShadow: '0 24px 60px rgba(0,0,0,0.48)',
              }}
            >
              <div style={{ padding: '12px 22px', borderBottom: `1px solid ${TOKENS.border}`, fontFamily: TOKENS.fontMono, fontSize: 19, color: TOKENS.inkSecondary }}>
                {d.fileName || 'schema.ts'}
              </div>
              <div style={{ padding: '20px 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {codeLines.map((ln, idx) => {
                  const errActive = Boolean(ln.isError && caught);
                  return (
                    <div
                      key={idx}
                      style={{
                        padding: '8px 26px',
                        background: errActive ? 'rgba(224, 85, 73, 0.22)' : 'transparent',
                        borderLeft: `4px solid ${errActive ? TOKENS.coral : 'transparent'}`,
                        fontFamily: TOKENS.fontMono,
                        fontSize: 23,
                        fontWeight: 600,
                        color: TOKENS.ink,
                        display: 'flex',
                        gap: 18,
                      }}
                    >
                      <span style={{ color: TOKENS.inkMuted, width: 24 }}>{idx + 1}</span>
                      <span>{ln.text}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            {caught && d.errorBadge && (
              <div style={{ padding: '8px 24px', borderRadius: 999, background: TOKENS.coralSoft, border: `1.5px solid ${TOKENS.coral}`, color: TOKENS.coral, fontSize: 21, fontWeight: 800 }}>
                {d.errorBadge}
              </div>
            )}
          </div>

          {/* Right Stopwatch + Crossed-Out Browser */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 }}>
            <svg width="160" height="175" viewBox="0 0 160 175">
              <line x1="60" y1="12" x2="100" y2="12" stroke="#D4D4D8" strokeWidth="6" strokeLinecap="round" />
              <line x1="80" y1="12" x2="80" y2="28" stroke="#D4D4D8" strokeWidth="6" />
              <circle cx="80" cy="96" r="62" stroke="#525258" strokeWidth="7" fill="#2A2A2D" />
              <circle
                cx="80"
                cy="96"
                r="52"
                stroke={TOKENS.amber}
                strokeWidth="6"
                fill="none"
                strokeDasharray={2 * Math.PI * 52}
                strokeDashoffset={2 * Math.PI * 52 * (1 - sweepP * 0.78)}
                transform="rotate(-90 80 96)"
              />
              <line
                x1="80"
                y1="96"
                x2={80 + 38 * Math.sin(sweepP * Math.PI * 1.5)}
                y2={96 - 38 * Math.cos(sweepP * Math.PI * 1.5)}
                stroke="#FFFFFF"
                strokeWidth="4.5"
                strokeLinecap="round"
              />
              <circle cx="80" cy="96" r="5" fill="#FFFFFF" />
            </svg>
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 38, fontWeight: 900, color: TOKENS.ink }}>
              {(targetSec * sweepP).toFixed(1)}s
            </div>
            <div
              style={{
                padding: '12px 24px',
                borderRadius: 16,
                background: TOKENS.card,
                border: `1.5px solid ${TOKENS.border}`,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                opacity: p2,
              }}
            >
              <StudioVectorIcon name="globe-off" color={TOKENS.inkSecondary} size={28} />
              {d.skipRuntimeLabel && (
                <span style={{ fontSize: 19, fontWeight: 700, color: TOKENS.inkSecondary }}>{d.skipRuntimeLabel}</span>
              )}
            </div>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // Default mode: 'slot_check'
  const slots: Array<{
    label: string;
    typeHint: string;
    placeholder?: string;
    inputValue: string;
    isValid: boolean;
    errorTag?: string;
    stepClause?: number;
  }> = Array.isArray(d.slots)
    ? d.slots
    : [
        { label: 'Amount', typeHint: 'Number', placeholder: '123', inputValue: '"Text"', isValid: false, errorTag: 'Type Mismatch', stepClause: 1 },
        { label: 'Note', typeHint: 'String', placeholder: 'Aa', inputValue: '"Lunch"', isValid: true, stepClause: 0 },
      ];

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          width: 820,
          background: TOKENS.card,
          border: `1.5px solid ${TOKENS.borderCrisp}`,
          borderRadius: 24,
          padding: '36px 46px',
          display: 'flex',
          flexDirection: 'column',
          gap: 26,
          boxShadow: '0 28px 68px rgba(0,0,0,0.5)',
          opacity: p1,
          transform: 'translateY(-10px)',
        }}
      >
        {slots.map((sl, idx) => {
          const trigF = getBeatFrame(scene, sl.stepClause ?? idx, fps, (idx + 1) * 0.35);
          const active = frame >= trigF;
          const slP = settle(spring({ frame: frame - trigF, fps, config: SPRING_SNAPPY }));
          const shakeX =
            active && !sl.isValid && frame < trigF + 18
              ? Math.sin((frame - trigF) * 1.4) * 9 * (1 - (frame - trigF) / 18)
              : 0;
          return (
            <React.Fragment key={idx}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 28 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 30, fontWeight: 800, color: TOKENS.ink }}>{sl.label}</span>
                  <span style={{ fontSize: 20, fontWeight: 600, color: TOKENS.inkSecondary }}>{sl.typeHint}</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 16, transform: `translateX(${shakeX.toFixed(1)}px)` }}>
                  {!active ? (
                    <div
                      style={{
                        minWidth: 260,
                        padding: '14px 28px',
                        borderRadius: 16,
                        border: `2px dashed ${TOKENS.dashed}`,
                        textAlign: 'center',
                        fontFamily: TOKENS.fontMono,
                        fontSize: 26,
                        fontWeight: 700,
                        color: TOKENS.inkMuted,
                      }}
                    >
                      {sl.placeholder || '---'}
                    </div>
                  ) : (
                    <div
                      style={{
                        minWidth: 260,
                        padding: '14px 28px',
                        borderRadius: 999,
                        background: sl.isValid ? TOKENS.emeraldSoft : TOKENS.coralSoft,
                        border: `2px solid ${sl.isValid ? TOKENS.emeraldNeon : TOKENS.coral}`,
                        textAlign: 'center',
                        fontFamily: TOKENS.fontMono,
                        fontSize: 26,
                        fontWeight: 800,
                        color: TOKENS.ink,
                        transform: `scale(${interpolate(slP, [0, 1], [0.9, 1]).toFixed(3)})`,
                      }}
                    >
                      {sl.inputValue}
                    </div>
                  )}

                  {active &&
                    (sl.isValid ? (
                      <span style={{ width: 36, height: 36, borderRadius: '50%', background: TOKENS.emerald, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                        <StudioVectorIcon name="check" color="#FFFFFF" size={20} strokeWidth={2.8} />
                      </span>
                    ) : (
                      <span
                        style={{
                          padding: '6px 16px',
                          borderRadius: 999,
                          background: TOKENS.coralSoft,
                          border: `1.5px solid ${TOKENS.coral}`,
                          color: TOKENS.coral,
                          fontSize: 18,
                          fontWeight: 800,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {sl.errorTag || 'Invalid'}
                      </span>
                    ))}
                </div>
              </div>
              {idx < slots.length - 1 && <div style={{ height: 1, background: 'rgba(255,255,255,0.08)' }} />}
            </React.Fragment>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// NEW PRIMITIVE 5: autonomous_bot_ui_tester
// ============================================================================
export const PrimitiveAutonomousBotUiTester: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};

  const appRows: Array<{ label: string; value: string }> = Array.isArray(d.appRows)
    ? d.appRows
    : [
        { label: 'Item A', value: '$80' },
        { label: 'Item B', value: '$120' },
        { label: 'Item C', value: '$35' },
      ];
  const verifyPills: Array<{ tag?: string; label: string; status?: 'pass' | 'fail' }> = Array.isArray(d.verificationPills)
    ? d.verificationPills
    : [];
  const specItems: string[] = Array.isArray(d.specItems) ? d.specItems : [];

  const beat2 = getBeatFrame(scene, 1, fps, 0.38);
  const beat3 = getBeatFrame(scene, Math.min(2, Math.max(1, scene.clauses.length - 1)), fps, 0.72);
  const enterP = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const clickP = settle(spring({ frame: frame - beat2, fps, config: SPRING_SILKY }));
  const stampP = d.approvalStamp && frame >= beat3 ? settle(spring({ frame: frame - beat3, fps, config: SPRING_BOUNCE })) : 0;

  const cursorX = interpolate(clickP, [0, 1], [190, 224]);
  const cursorY = interpolate(clickP, [0, 1], [150, 422]);

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 58, opacity: enterP, transform: 'translateY(-10px)' }}>
        {/* Optional Left Spec / Exam Card */}
        {specItems.length > 0 && (
          <div
            style={{
              width: 470,
              background: TOKENS.card,
              border: `1.5px solid ${TOKENS.borderCrisp}`,
              borderRadius: 20,
              padding: '28px 32px',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
              boxShadow: '0 24px 60px rgba(0,0,0,0.45)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 10, borderBottom: `1px solid ${TOKENS.border}` }}>
              <StudioVectorIcon name="file-code" color={TOKENS.amber} size={24} />
              <span style={{ fontFamily: TOKENS.fontMono, fontSize: 22, fontWeight: 800, color: TOKENS.ink }}>
                {d.specTitle || 'Verification Spec'}
              </span>
            </div>
            {specItems.map((sp, idx) => {
              const active = idx === Math.min(specItems.length - 1, Math.floor((frame / Math.max(1, scene.duration * fps)) * specItems.length));
              return (
                <div
                  key={idx}
                  style={{
                    padding: '10px 14px',
                    borderRadius: 12,
                    background: active ? TOKENS.amberSoft : 'transparent',
                    borderLeft: `3.5px solid ${active ? TOKENS.amber : 'transparent'}`,
                    fontSize: 21,
                    fontWeight: 700,
                    color: active ? TOKENS.ink : TOKENS.inkSecondary,
                  }}
                >
                  {idx + 1}. {sp}
                </div>
              );
            })}
          </div>
        )}

        {/* Simulated Mobile / Web App Frame with Autonomous Bot Cursor */}
        <div
          style={{
            width: 340,
            minHeight: 470,
            background: '#2C2C30',
            border: '2.5px solid #58585E',
            borderRadius: 34,
            padding: '28px 26px',
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            boxShadow: '0 32px 72px rgba(0,0,0,0.55)',
          }}
        >
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 22 }}>
              <span style={{ fontSize: 26, fontWeight: 900, color: TOKENS.ink }}>{d.appTitle || 'App Preview'}</span>
              {d.showRecIndicator !== false && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: TOKENS.fontMono, fontSize: 15, fontWeight: 800, color: TOKENS.inkSecondary }}>
                  <span style={{ width: 10, height: 10, borderRadius: '50%', background: TOKENS.coral, opacity: frame % 24 < 16 ? 1 : 0.35 }} />
                  REC
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {appRows.map((r, idx) => {
                const rowVis = settle(spring({ frame: frame - idx * 6, fps, config: SPRING_SNAPPY }));
                return (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 22,
                      fontWeight: 700,
                      color: TOKENS.inkSecondary,
                      opacity: rowVis,
                    }}
                  >
                    <span>{r.label}</span>
                    <span style={{ fontFamily: TOKENS.fontMono, color: TOKENS.ink }}>{r.value}</span>
                  </div>
                );
              })}
            </div>

            {d.summaryRow && (
              <div
                style={{
                  marginTop: 22,
                  paddingTop: 16,
                  borderTop: `1.5px solid ${TOKENS.border}`,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 23,
                  fontWeight: 900,
                }}
              >
                <span>{d.summaryRow.label}</span>
                <span style={{ fontFamily: TOKENS.fontMono, color: TOKENS.emeraldNeon }}>{d.summaryRow.value}</span>
              </div>
            )}
          </div>

          {d.primaryButtonLabel && (
            <div
              style={{
                marginTop: 24,
                padding: '14px 20px',
                borderRadius: 14,
                background: TOKENS.amber,
                color: '#141416',
                fontSize: 21,
                fontWeight: 900,
                textAlign: 'center',
                transform: frame >= beat2 && frame < beat2 + 8 ? 'scale(0.95)' : 'none',
              }}
            >
              {d.primaryButtonLabel}
            </div>
          )}

          {/* Autonomous Bot Cursor */}
          <div
            style={{
              position: 'absolute',
              left: cursorX,
              top: cursorY,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              pointerEvents: 'none',
              zIndex: 8,
            }}
          >
            <svg width="26" height="26" viewBox="0 0 24 24">
              <path d="M4 2L20 11L13 13L16 20L13 21.5L10 14.5L5 19Z" fill="#FFFFFF" stroke="#141416" strokeWidth="1.6" />
            </svg>
            <span
              style={{
                padding: '5px 12px',
                borderRadius: 999,
                background: '#18181B',
                border: `1.5px solid ${TOKENS.amber}`,
                fontFamily: TOKENS.fontMono,
                fontSize: 15,
                fontWeight: 800,
                color: TOKENS.ink,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                whiteSpace: 'nowrap',
              }}
            >
              <StudioVectorIcon name={d.cursorIcon || 'bot'} color={TOKENS.amber} size={15} />
              {d.cursorLabel || 'test bot'}
            </span>
          </div>

          {/* Neon Emerald Approval Stamp */}
          {stampP > 0.05 && d.approvalStamp && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '52%',
                transform: `translate(-50%, -50%) rotate(-8deg) scale(${interpolate(stampP, [0, 1], [1.45, 1]).toFixed(3)})`,
                padding: '12px 34px',
                borderRadius: 12,
                border: `4px solid ${TOKENS.emeraldNeon}`,
                background: 'rgba(14, 38, 29, 0.90)',
                color: TOKENS.emeraldNeon,
                fontSize: 42,
                fontWeight: 900,
                letterSpacing: '0.06em',
                opacity: stampP,
                boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
                zIndex: 12,
                whiteSpace: 'nowrap',
              }}
            >
              {d.approvalStamp}
            </div>
          )}
        </div>

        {/* Right Verification Result Pills */}
        {verifyPills.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {verifyPills.map((vp, idx) => {
              const vpF = beat2 + idx * 8;
              const done = frame >= vpF;
              const isFail = vp.status === 'fail' && frame >= beat3;
              const col = isFail ? TOKENS.coral : TOKENS.emeraldNeon;
              return (
                <div
                  key={idx}
                  style={{
                    minWidth: 300,
                    padding: '16px 26px',
                    borderRadius: 999,
                    background: isFail ? TOKENS.coralSoft : TOKENS.emeraldSoft,
                    border: `1.5px solid ${col}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 18,
                    opacity: done ? 1 : 0.28,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    {vp.tag && (
                      <span style={{ padding: '2px 10px', borderRadius: 999, background: 'rgba(0,0,0,0.3)', fontSize: 16, fontWeight: 800, color: TOKENS.inkSecondary }}>
                        {vp.tag}
                      </span>
                    )}
                    <span style={{ fontSize: 23, fontWeight: 800, color: TOKENS.ink }}>{vp.label}</span>
                  </div>
                  <StudioVectorIcon name={isFail ? 'x' : 'check'} color={col} size={22} strokeWidth={2.8} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// NEW PRIMITIVE 6: env_isolation_compare
// ============================================================================
export const PrimitiveEnvIsolationCompare: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};

  const crashF = getBeatFrame(scene, d.crashClause ?? 1, fps, 0.36);
  const cleanF = getBeatFrame(scene, d.cleanClause ?? Math.min(2, Math.max(1, scene.clauses.length - 1)), fps, 0.68);

  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const crashP = settle(spring({ frame: frame - crashF, fps, config: SPRING_SNAPPY }));
  const cleanP = settle(spring({ frame: frame - cleanF, fps, config: SPRING_SILKY }));
  const showCleanMode = cleanP > 0.45;

  const listedItems: string[] = Array.isArray(d.listedItems) ? d.listedItems : ['A', 'B', 'C'];
  const missingItem = String(d.missingItem || 'X');

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          width: 1460,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 32,
          opacity: p1,
          transform: 'translateY(-12px)',
        }}
      >
        {/* Top Requirement Pill */}
        {d.requirementLabel && (
          <div
            style={{
              padding: '12px 30px',
              borderRadius: 999,
              background: TOKENS.card,
              border: `1.5px solid ${TOKENS.amberBorder}`,
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              fontSize: 23,
              fontWeight: 800,
            }}
          >
            <StudioVectorIcon name="sparkles" color={TOKENS.amber} size={22} />
            <span>{d.requirementLabel}</span>
            <span style={{ padding: '2px 12px', borderRadius: 8, background: TOKENS.amberSoft, border: `1px solid ${TOKENS.amber}`, fontFamily: TOKENS.fontMono, color: TOKENS.amber }}>
              {missingItem}
            </span>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 38, width: '100%' }}>
          {/* Left Monitor: Dirty Local Machine */}
          <div
            style={{
              width: 440,
              background: TOKENS.card,
              border: `2.5px solid ${showCleanMode ? TOKENS.border : TOKENS.amber}`,
              borderRadius: 22,
              padding: '28px 28px',
              opacity: showCleanMode ? 0.42 : 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 18,
              position: 'relative',
            }}
          >
            {!showCleanMode && (
              <span
                style={{
                  position: 'absolute',
                  top: -16,
                  right: -12,
                  width: 42,
                  height: 42,
                  borderRadius: '50%',
                  background: TOKENS.emerald,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <StudioVectorIcon name="check" color="#FFFFFF" size={24} strokeWidth={2.8} />
              </span>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <StudioVectorIcon name="monitor" color={TOKENS.amber} size={28} />
              <span style={{ fontSize: 24, fontWeight: 800 }}>{d.localHostLabel || 'Local Dev Machine'}</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}>
              {listedItems.map((it, idx) => (
                <span key={idx} style={{ padding: '10px 18px', borderRadius: 10, background: '#262628', border: `1px solid ${TOKENS.border}`, fontFamily: TOKENS.fontMono, fontSize: 22, fontWeight: 800 }}>
                  {it}
                </span>
              ))}
              <span style={{ padding: '10px 18px', borderRadius: 10, background: TOKENS.amberSoft, border: `2px solid ${TOKENS.amber}`, fontFamily: TOKENS.fontMono, fontSize: 22, fontWeight: 900, color: TOKENS.amber }}>
                {missingItem}
              </span>
            </div>
            <span style={{ fontSize: 18, fontWeight: 700, color: TOKENS.inkSecondary }}>
              {d.localCacheHint || 'Cached locally'}
            </span>
          </div>

          {/* Center Dependency Manifest Card */}
          <div
            style={{
              width: 280,
              background: TOKENS.cardCode,
              border: `1.5px solid ${TOKENS.borderCrisp}`,
              borderRadius: 18,
              padding: '22px 24px',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ fontSize: 21, fontWeight: 800, color: TOKENS.inkSecondary, borderBottom: `1px solid ${TOKENS.border}`, paddingBottom: 8 }}>
              {d.manifestTitle || 'Manifest'}
            </div>
            {listedItems.map((it, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: TOKENS.fontMono, fontSize: 21, fontWeight: 700 }}>
                <span>[{it}]</span>
                <StudioVectorIcon name="check" color={TOKENS.emeraldNeon} size={18} />
              </div>
            ))}
            <div style={{ padding: '8px 12px', borderRadius: 10, border: `1.5px dashed ${TOKENS.amber}`, fontFamily: TOKENS.fontMono, fontSize: 17, fontWeight: 700, color: TOKENS.amber, textAlign: 'center' }}>
              {d.missingManifestNote || `Missing ${missingItem}`}
            </div>
          </div>

          {/* Right Card: Flips from Production Crash (Beat 2) to Clean Cloud VM Catching Bug (Beat 3) */}
          {!showCleanMode ? (
            <div
              style={{
                width: 440,
                background: TOKENS.coralSoft,
                border: `2.5px solid ${TOKENS.coral}`,
                borderRadius: 22,
                padding: '28px 28px',
                opacity: Math.max(0.2, crashP),
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 16,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <StudioVectorIcon name="globe" color={TOKENS.coral} size={28} />
                <span style={{ fontSize: 24, fontWeight: 800, color: TOKENS.ink }}>
                  {d.prodTitle || 'Live Production'}
                </span>
              </div>
              <div style={{ width: 64, height: 64, borderRadius: '50%', border: `3px solid ${TOKENS.coral}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <StudioVectorIcon name="x" color={TOKENS.coral} size={34} strokeWidth={3} />
              </div>
              <div style={{ fontSize: 26, fontWeight: 900, color: TOKENS.coral }}>
                {d.prodCrashLabel || `Missing ${missingItem} · Crash`}
              </div>
            </div>
          ) : (
            <div
              style={{
                width: 440,
                background: TOKENS.card,
                border: `2.5px solid ${TOKENS.emeraldNeon}`,
                borderRadius: 22,
                padding: '28px 28px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 16,
                boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <StudioVectorIcon name="cloud" color={TOKENS.emeraldNeon} size={28} />
                <span style={{ fontSize: 24, fontWeight: 800, color: TOKENS.ink }}>
                  {d.cleanVmTitle || 'Clean Cloud Runner'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 10, fontFamily: TOKENS.fontMono, fontSize: 19, fontWeight: 800 }}>
                {listedItems.map((it, idx) => (
                  <span key={idx} style={{ padding: '6px 14px', borderRadius: 8, background: '#262628' }}>{it}</span>
                ))}
                <span style={{ padding: '6px 14px', borderRadius: 8, background: TOKENS.coralSoft, border: `1.5px solid ${TOKENS.coral}`, color: TOKENS.coral }}>
                  ! {missingItem}
                </span>
              </div>
              <div style={{ padding: '8px 22px', borderRadius: 999, background: TOKENS.emeraldSoft, border: `1.5px solid ${TOKENS.emeraldNeon}`, color: TOKENS.emeraldNeon, fontSize: 20, fontWeight: 800 }}>
                {d.cleanAccuracyBadge || 'Caught Before Deploy'}
              </div>
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// NEW PRIMITIVE 7: swiss_cheese_defense_layers
// ============================================================================
export const PrimitiveSwissCheeseDefenseLayers: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const mode: 'swiss_cheese' | 'script_vs_chaos' = d.mode || 'swiss_cheese';

  const beat2 = getBeatFrame(scene, 1, fps, 0.45);
  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const leakP = interpolate(frame, [beat2 - 4, beat2 + 28], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  if (mode === 'script_vs_chaos') {
    const scriptSteps: string[] = Array.isArray(d.scriptSteps) ? d.scriptSteps : ['1', '2', '3'];
    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div
          style={{
            width: 1420,
            height: 620,
            borderRadius: 26,
            overflow: 'hidden',
            position: 'relative',
            background: 'radial-gradient(circle at 50% 45%, #2D333F 0%, #1C1D22 85%)',
            border: `1.5px solid ${TOKENS.borderCrisp}`,
            boxShadow: '0 30px 72px rgba(0,0,0,0.55)',
            opacity: p1,
            transform: 'translateY(-12px)',
          }}
        >
          {d.imageFile && (
            <Img
              src={safeStaticSrc(d.imageFile)}
              style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.34, filter: 'contrast(1.05)' }}
            />
          )}

          {d.contextPill && (
            <div style={{ position: 'absolute', top: 26, left: '50%', transform: 'translateX(-50%)', padding: '8px 26px', borderRadius: 999, background: 'rgba(26,26,29,0.9)', border: `1.5px solid ${TOKENS.borderCrisp}`, fontSize: 22, fontWeight: 800 }}>
              {d.contextPill}
            </div>
          )}

          <svg width={1420} height={620} viewBox="0 0 1420 620" style={{ position: 'absolute', inset: 0 }}>
            {/* Straight Ideal Script Path */}
            <line x1="710" y1="530" x2="710" y2="145" stroke="#FFFFFF" strokeWidth="4" strokeDasharray="10 8" />
            <polyline points="698 162 710 142 722 162" stroke="#FFFFFF" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            {scriptSteps.slice(0, 3).map((st, idx) => {
              const cy = 485 - idx * 135;
              return (
                <g key={idx}>
                  <circle cx="710" cy={cy} r="22" fill="#FFFFFF" />
                  <text x="710" y={cy + 8} textAnchor="middle" fill="#141416" fontFamily={TOKENS.fontMono} fontSize="22" fontWeight="900">
                    {st}
                  </text>
                </g>
              );
            })}
            {d.scriptLabel && (
              <g transform="translate(560, 355)">
                <rect x="0" y="0" width="124" height="42" rx="21" fill="rgba(26,26,29,0.92)" stroke="#FFFFFF" strokeWidth="1.5" />
                <text x="62" y="28" textAnchor="middle" fill="#FFFFFF" fontSize="20" fontWeight="800">
                  {d.scriptLabel}
                </text>
              </g>
            )}

            {/* Chaotic Real-World User Trajectories */}
            {[
              'M 220 490 C 310 210, 520 560, 650 280 S 940 160, 1080 440',
              'M 390 540 C 190 340, 810 140, 960 360 S 1220 220, 1180 490',
              'M 860 520 C 1060 440, 790 210, 1140 190',
            ].map((pathD, idx) => (
              <path
                key={idx}
                d={pathD}
                fill="none"
                stroke={TOKENS.amber}
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray="1200"
                strokeDashoffset={1200 * (1 - leakP)}
                opacity={0.92}
              />
            ))}
          </svg>
        </div>
      </AbsoluteFill>
    );
  }

  const layers: Array<{ label: string; gapXPct?: number }> =
    Array.isArray(d.layers) && d.layers.length > 0
      ? d.layers
      : [
          { label: 'Layer 01', gapXPct: 30 },
          { label: 'Layer 02', gapXPct: 48 },
          { label: 'Layer 03', gapXPct: 26 },
          { label: 'Layer 04', gapXPct: 42 },
        ];

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ width: 1320, height: 560, position: 'relative', opacity: p1, transform: 'translateY(-10px)' }}>
        <svg width={1320} height={560} viewBox="0 0 1320 560" style={{ overflow: 'visible' }}>
          {layers.slice(0, 4).map((ly, idx) => {
            const y = 96 + idx * 105;
            const gapX = 240 + ((ly.gapXPct ?? (idx % 2 === 0 ? 30 : 48)) / 100) * 760;
            const gapW = 84;
            return (
              <g key={idx}>
                <text x="195" y={y + 20} textAnchor="end" fill={TOKENS.inkSecondary} fontFamily={TOKENS.fontMono} fontSize="22" fontWeight="800">
                  {ly.label}
                </text>
                {/* Left Solid Slotted Segment */}
                <rect x="230" y={y} width={Math.max(40, gapX - 230)} height="28" rx="14" fill="rgba(255,255,255,0.04)" stroke="#C4C4CA" strokeWidth="2.2" />
                {/* Right Solid Slotted Segment */}
                <rect x={gapX + gapW} y={y} width={Math.max(40, 1020 - (gapX + gapW))} height="28" rx="14" fill="rgba(255,255,255,0.04)" stroke="#C4C4CA" strokeWidth="2.2" />
              </g>
            );
          })}

          {/* Blocked Known Issues on Top Right */}
          <g transform="translate(830, 56)">
            <circle cx="0" cy="16" r="15" fill="#323236" stroke="#FFFFFF" strokeWidth="2.2" />
            <line x1="-6" y1="10" x2="6" y2="22" stroke="#FFFFFF" strokeWidth="2.2" />
            <line x1="6" y1="10" x2="-6" y2="22" stroke="#FFFFFF" strokeWidth="2.2" />
          </g>
          {d.blockedLabel && (
            <g transform="translate(1055, 86)">
              <rect x="0" y="0" width="180" height="46" rx="23" fill={TOKENS.card} stroke={TOKENS.borderCrisp} strokeWidth="1.5" />
              <text x="90" y="30" textAnchor="middle" fill={TOKENS.ink} fontSize="21" fontWeight="800">
                {d.blockedLabel}
              </text>
            </g>
          )}

          {/* Unseen Red Anomaly Snaking Through Aligned Gaps */}
          {(() => {
            const g = layers.slice(0, 4).map((ly, idx) => 240 + ((ly.gapXPct ?? (idx % 2 === 0 ? 30 : 48)) / 100) * 760 + 42);
            const pathStr = `M ${g[0]} 28 L ${g[0]} 155 L ${g[1] ?? g[0]} 155 L ${g[1] ?? g[0]} 260 L ${g[2] ?? g[0]} 260 L ${g[2] ?? g[0]} 365 L ${g[3] ?? g[0]} 365 L ${g[3] ?? g[0]} 478`;
            const endX = g[Math.min(3, layers.length - 1)] ?? g[0];
            return (
              <>
                <path
                  d={pathStr}
                  fill="none"
                  stroke={TOKENS.coral}
                  strokeWidth="4"
                  strokeDasharray="8 7"
                  opacity={leakP > 0.05 ? 1 : 0}
                />
                {leakP > 0.65 && (
                  <g transform={`translate(${endX}, 498)`}>
                    <circle cx="0" cy="0" r="20" fill={TOKENS.coralSoft} stroke={TOKENS.coral} strokeWidth="2.8" />
                    <circle cx="0" cy="0" r="8" fill={TOKENS.coral} />
                    {d.leakedLabel && (
                      <g transform="translate(-85, 28)">
                        <rect x="0" y="0" width="170" height="44" rx="22" fill={TOKENS.coralSoft} stroke={TOKENS.coral} strokeWidth="1.8" />
                        <text x="85" y="29" textAnchor="middle" fill="#FFFFFF" fontSize="20" fontWeight="800">
                          {d.leakedLabel}
                        </text>
                      </g>
                    )}
                  </g>
                )}
              </>
            );
          })()}
        </svg>
      </div>
    </AbsoluteFill>
  );
};
