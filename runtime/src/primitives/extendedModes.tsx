import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { SPRING_BOUNCE, SPRING_SILKY, SPRING_SNAPPY, TOKENS, Tone, settle, tonePalette } from '../theme/tokens';
import { StudioVectorIcon } from '../core/icons';
import { getBeatFrame, getActiveClauseIdx } from '../core/motion';
import type { StudioScene } from '../core/types';

// 1. focus_hud_demo -> mode: 'blur_handoff' | 'blur_strikethrough'
export const FocusHudBlurHandoffMode: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const isStrikethrough = d.mode === 'blur_strikethrough';

  const handoffF = getBeatFrame(scene, d.handoffClause ?? 1, fps, 0.4);
  const replyF = getBeatFrame(scene, d.replyClause ?? Math.min(2, Math.max(1, scene.clauses.length - 1)), fps, 0.72);

  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const blurP = settle(spring({ frame: frame - handoffF, fps, config: SPRING_SILKY }));
  const replyP = settle(spring({ frame: frame - replyF, fps, config: SPRING_SNAPPY }));

  const rawLines: Array<string | { text: string; isError?: boolean }> = Array.isArray(d.rawLines)
    ? d.rawLines
    : ['Process exited with error code 1', 'at module.load (index.ts:42:15)'];
  const hasTopHeader = Boolean(d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0));
  const stageY = hasTopHeader ? 26 : -10;

  if (isStrikethrough) {
    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ position: 'relative', width: 920, opacity: p1, transform: `translateY(${stageY}px)` }}>
          <div
            style={{
              background: TOKENS.cardCode,
              border: `1.5px solid ${TOKENS.borderCrisp}`,
              borderRadius: 20,
              padding: '32px 38px',
              filter: `blur(${(blurP * 9).toFixed(2)}px)`,
              opacity: interpolate(blurP, [0, 1], [1, 0.45]),
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            {d.rawTitle && <div style={{ fontFamily: TOKENS.fontMono, fontSize: 20, color: TOKENS.inkSecondary }}>{d.rawTitle}</div>}
            {rawLines.map((ln, idx) => {
              const txt = typeof ln === 'string' ? ln : ln.text;
              return (
                <div key={idx} style={{ fontFamily: TOKENS.fontMono, fontSize: 23, color: TOKENS.ink }}>
                  {txt}
                </div>
              );
            })}
          </div>
          {blurP > 0.05 && (
            <>
              <svg width="920" height="320" viewBox="0 0 920 320" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
                <line
                  x1="180"
                  y1="270"
                  x2={180 + 560 * blurP}
                  y2={270 - 220 * blurP}
                  stroke="#FFFFFF"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              </svg>
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  transform: `translate(-50%, -50%) scale(${interpolate(blurP, [0, 1], [0.88, 1]).toFixed(3)})`,
                  padding: '14px 36px',
                  borderRadius: 999,
                  background: '#1E1E22',
                  border: `2px solid ${TOKENS.amber}`,
                  fontSize: 30,
                  fontWeight: 900,
                  color: TOKENS.ink,
                  boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
                }}
              >
                {d.skipBadgeLabel || 'Handled Automatically'}
              </div>
            </>
          )}
        </div>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 34, width: 1460, justifyContent: 'center', opacity: p1, transform: `translateY(${stageY}px)` }}>
        {/* Left Raw Error / Config Card that Blurs & Recedes */}
        <div
          style={{
            width: 600,
            background: TOKENS.cardCode,
            border: `1.5px solid ${TOKENS.borderCrisp}`,
            borderRadius: 20,
            padding: '28px 32px',
            filter: blurP > 0.02 ? `blur(${(blurP * 7.5).toFixed(2)}px)` : 'none',
            opacity: interpolate(blurP, [0, 1], [1, 0.52]),
            transform: `scale(${interpolate(blurP, [0, 1], [1.04, 0.94]).toFixed(3)})`,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: TOKENS.fontMono, fontSize: 19, color: TOKENS.inkSecondary }}>
            <StudioVectorIcon name="alert" color={TOKENS.coral} size={20} />
            <span>{d.rawTitle || 'Raw Diagnostic Log'}</span>
          </div>
          {rawLines.map((ln, idx) => {
            const txt = typeof ln === 'string' ? ln : ln.text;
            const isErr = typeof ln === 'object' && ln.isError;
            return (
              <div
                key={idx}
                style={{
                  fontFamily: TOKENS.fontMono,
                  fontSize: 21,
                  fontWeight: 600,
                  color: isErr ? TOKENS.coral : TOKENS.ink,
                  background: isErr ? TOKENS.coralSoft : 'transparent',
                  padding: isErr ? '6px 10px' : '2px 0',
                  borderRadius: 8,
                }}
              >
                {txt}
              </div>
            );
          })}
        </div>

        {/* Center Connector Pill */}
        {blurP > 0.1 && (
          <div
            style={{
              padding: '10px 22px',
              borderRadius: 999,
              background: '#3F2C1B',
              border: `2px solid ${TOKENS.amber}`,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              opacity: blurP,
              flexShrink: 0,
            }}
          >
            <StudioVectorIcon name="link" color={TOKENS.amber} size={24} />
            {d.connectorLabel && <span style={{ fontSize: 19, fontWeight: 800, color: TOKENS.amber }}>{d.connectorLabel}</span>}
          </div>
        )}

        {/* Right Clean AI Agent Fix Window */}
        {blurP > 0.1 && (
          <div
            style={{
              width: 620,
              background: '#28282B',
              border: `2px solid ${replyP > 0.5 ? TOKENS.emeraldBorder : TOKENS.borderCrisp}`,
              borderRadius: 20,
              overflow: 'hidden',
              boxShadow: '0 28px 68px rgba(0,0,0,0.55)',
              opacity: blurP,
              transform: `translateX(${interpolate(blurP, [0, 1], [28, 0]).toFixed(1)}px)`,
            }}
          >
            <div style={{ padding: '12px 22px', background: '#202024', borderBottom: `1px solid ${TOKENS.border}`, fontFamily: TOKENS.fontMono, fontSize: 18, color: TOKENS.inkSecondary, textAlign: 'center' }}>
              {d.agentWindowTitle || 'agent'}
            </div>
            <div style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ padding: '12px 18px', borderRadius: 12, background: '#3B3B40', fontFamily: TOKENS.fontSans, fontSize: 22, fontWeight: 700, color: TOKENS.ink }}>
                &gt; {d.agentPrompt || 'Read error log and fix automatically'}
              </div>
              {replyP > 0.05 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, opacity: replyP }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 23, fontWeight: 800, color: TOKENS.ink }}>
                    <span style={{ width: 11, height: 11, borderRadius: '50%', background: TOKENS.amber }} />
                    <span>{d.agentReply || 'Fixed and pushed'}</span>
                  </div>
                  {d.agentSubTree && (
                    <div style={{ paddingLeft: 22, fontFamily: TOKENS.fontMono, fontSize: 20, color: TOKENS.emeraldNeon }}>
                      └ {d.agentSubTree}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

// 2. skill_editor_spotlight -> mode: 'lint_cleanup'
export const SkillEditorLintCleanupMode: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};

  const cleanF = getBeatFrame(scene, d.cleanClause ?? 1, fps, 0.45);
  const stampF = getBeatFrame(scene, d.stampClause ?? Math.min(2, Math.max(1, scene.clauses.length - 1)), fps, 0.75);

  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const cleanP = settle(spring({ frame: frame - cleanF, fps, config: SPRING_SILKY }));
  const stampP = settle(spring({ frame: frame - stampF, fps, config: SPRING_BOUNCE }));

  const activeClause = getActiveClauseIdx(scene, frame, fps);
  const codeLines: Array<{
    code: string;
    flagLabel?: string;
    flagTone?: Tone;
    flagIcon?: string;
    removeOnClean?: boolean;
    stepNumber?: number;
    highlightClause?: number;
  }> = Array.isArray(d.codeLines) ? d.codeLines : [];
  const rules: string[] = Array.isArray(d.rules) ? d.rules : [];
  const hasTopHeader = Boolean(d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0));

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 38, width: 1480, justifyContent: 'center', opacity: p1, transform: `translateY(${hasTopHeader ? 26 : -10}px)` }}>
        {/* Optional Left Rule Card */}
        {rules.length > 0 && (
          <div
            style={{
              width: 420,
              background: TOKENS.card,
              border: `1.5px solid ${cleanP > 0.2 ? TOKENS.amber : TOKENS.borderCrisp}`,
              borderRadius: 20,
              padding: '24px 28px',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              boxShadow: '0 24px 56px rgba(0,0,0,0.42)',
            }}
          >
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 19, fontWeight: 700, color: TOKENS.inkSecondary, borderBottom: `1px solid ${TOKENS.border}`, paddingBottom: 8 }}>
              {d.ruleFile || 'rules.config'}
            </div>
            {rules.map((r, idx) => (
              <div key={idx} style={{ fontSize: 21, fontWeight: 800, color: idx === rules.length - 1 && d.highlightLastRule ? TOKENS.coral : TOKENS.ink }}>
                • {r}
              </div>
            ))}
          </div>
        )}

        {/* Main Code Window with Inline Semantic Badges & Smooth Row Removal */}
        <div
          style={{
            width: rules.length > 0 || d.sidePreview ? 820 : 1080,
            background: TOKENS.cardCode,
            border: `1.5px solid ${TOKENS.borderCrisp}`,
            borderRadius: 20,
            overflow: 'hidden',
            boxShadow: '0 28px 68px rgba(0,0,0,0.52)',
            position: 'relative',
          }}
        >
          <div style={{ padding: '14px 24px', background: '#232327', borderBottom: `1px solid ${TOKENS.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontFamily: TOKENS.fontMono, fontSize: 20, fontWeight: 700, color: TOKENS.inkSecondary }}>
              {d.filePath || 'Component.tsx'}
            </span>
            {cleanP > 0.8 && !d.rejectStamp ? (
              <span style={{ width: 28, height: 28, borderRadius: '50%', background: TOKENS.emerald, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                <StudioVectorIcon name="check" color="#FFFFFF" size={16} strokeWidth={2.8} />
              </span>
            ) : (
              <StudioVectorIcon name="sparkles" color={TOKENS.amber} size={22} />
            )}
          </div>

          <div style={{ padding: '22px 0', display: 'flex', flexDirection: 'column' }}>
            {codeLines.map((ln, idx) => {
              const collapsing = Boolean(ln.removeOnClean && cleanP > 0.05);
              const rowScaleY = collapsing ? 1 - cleanP : 1;
              if (rowScaleY <= 0.03) return null;
              const isRangeHighlighted =
                typeof ln.highlightClause === 'number' && activeClause >= ln.highlightClause;
              const pal = tonePalette(ln.flagTone || (isRangeHighlighted ? 'amber' : 'neutral'));
              return (
                <div
                  key={idx}
                  style={{
                    maxHeight: collapsing ? `${(48 * rowScaleY).toFixed(1)}px` : 64,
                    overflow: 'hidden',
                    padding: `${(9 * rowScaleY).toFixed(1)}px 28px`,
                    opacity: rowScaleY,
                    background: isRangeHighlighted
                      ? 'rgba(254, 138, 0, 0.20)'
                      : ln.flagLabel
                      ? ln.flagTone === 'coral'
                        ? 'rgba(224, 85, 73, 0.20)'
                        : 'rgba(255, 255, 255, 0.06)'
                      : 'transparent',
                    borderLeft: `4px solid ${isRangeHighlighted ? TOKENS.amber : ln.flagLabel ? pal.fg : 'transparent'}`,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 16,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    {typeof ln.stepNumber === 'number' && isRangeHighlighted && (
                      <span
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: '50%',
                          background: TOKENS.amber,
                          color: '#141416',
                          fontFamily: TOKENS.fontMono,
                          fontSize: 15,
                          fontWeight: 900,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {ln.stepNumber}
                      </span>
                    )}
                    <span style={{ fontFamily: TOKENS.fontMono, fontSize: 22, fontWeight: 600, color: TOKENS.ink }}>
                      {ln.code}
                    </span>
                  </div>
                  {ln.flagLabel && (
                    <span
                      style={{
                        padding: '4px 14px',
                        borderRadius: 999,
                        background: pal.bg,
                        border: `1.5px solid ${pal.border}`,
                        color: pal.fg,
                        fontSize: 17,
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <StudioVectorIcon name={ln.flagIcon || (ln.flagTone === 'coral' ? 'alert' : 'trash')} color={pal.fg} size={15} />
                      {ln.flagLabel}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {d.rejectStamp && stampP > 0.05 && (
            <div
              style={{
                position: 'absolute',
                right: 36,
                bottom: 26,
                transform: `rotate(-8deg) scale(${interpolate(stampP, [0, 1], [1.4, 1]).toFixed(3)})`,
                padding: '8px 26px',
                borderRadius: 10,
                border: `3.5px solid ${TOKENS.coral}`,
                background: 'rgba(42, 16, 16, 0.92)',
                color: TOKENS.coral,
                fontSize: 32,
                fontWeight: 900,
              }}
            >
              {d.rejectStamp}
            </div>
          )}
        </div>

        {/* Optional Side Infinite-Loop App Crash Preview */}
        {d.sidePreview && (
          <div
            style={{
              width: 340,
              background: TOKENS.card,
              border: `1.5px solid ${cleanP > 0.4 ? TOKENS.coralBorder : TOKENS.borderCrisp}`,
              borderRadius: 20,
              padding: '26px 26px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 18,
            }}
          >
            <div style={{ fontSize: 22, fontWeight: 800, color: TOKENS.inkSecondary }}>{d.sidePreview.title || 'Runtime Preview'}</div>
            <div style={{ width: 96, height: 96, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {frame < cleanF + 10 ? (
                <svg width="64" height="64" viewBox="0 0 64 64" style={{ transform: `rotate(${(frame * 16) % 360}deg)` }}>
                  <circle cx="32" cy="32" r="24" stroke="rgba(255,255,255,0.18)" strokeWidth="6" fill="none" />
                  <path d="M 32 8 A 24 24 0 0 1 56 32" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" fill="none" />
                </svg>
              ) : (
                <StudioVectorIcon name="infinity" color="#FFFFFF" size={82} strokeWidth={2.8} />
              )}
            </div>
            {d.sidePreview.caption && (
              <div style={{ fontSize: 19, fontWeight: 800, color: TOKENS.coral }}>{d.sidePreview.caption}</div>
            )}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

// 3. synergy_puzzle_pair -> mode: 'n_piece_mismatch' | 'bundler_funnel'
export const SynergyPuzzleExtendedModes: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const beat2 = getBeatFrame(scene, d.snapClause ?? 1, fps, 0.48);
  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const p2 = settle(spring({ frame: frame - beat2, fps, config: SPRING_SNAPPY }));

  if (d.mode === 'bundler_funnel') {
    const exts: string[] =
      Array.isArray(d.fragmentExts) && d.fragmentExts.length > 0
        ? d.fragmentExts
        : ['.tsx', '.ts', '.css', '.json'];
    const outputs: string[] =
      Array.isArray(d.outputArtifacts) && d.outputArtifacts.length > 0
        ? d.outputArtifacts
        : ['.html', '.css', '.js'];
    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 42, opacity: p1, transform: 'translateY(-10px)' }}>
          {/* Micro-file Fragment Matrix */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 7, width: 390 }}>
            {Array.from({ length: 36 }).map((_, idx) => (
              <div
                key={idx}
                style={{
                  padding: '6px 4px',
                  borderRadius: 6,
                  background: '#38383C',
                  fontFamily: TOKENS.fontMono,
                  fontSize: 12,
                  fontWeight: 700,
                  color: TOKENS.inkSecondary,
                  textAlign: 'center',
                }}
              >
                {exts[idx % exts.length]}
              </div>
            ))}
          </div>

          <svg width="90" height="220" viewBox="0 0 90 220" fill="none">
            <line x1="0" y1="20" x2="88" y2="85" stroke={TOKENS.amber} strokeWidth="3" />
            <line x1="0" y1="110" x2="88" y2="110" stroke={TOKENS.amber} strokeWidth="3" />
            <line x1="0" y1="200" x2="88" y2="135" stroke={TOKENS.amber} strokeWidth="3" />
          </svg>

          {/* Bundler Engine Box */}
          <div
            style={{
              width: 240,
              height: 240,
              borderRadius: 26,
              background: TOKENS.card,
              border: `2.5px solid ${TOKENS.amber}`,
              boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 16,
            }}
          >
            <div style={{ transform: `rotate(${(frame * 4) % 360}deg)` }}>
              <StudioVectorIcon name="cog" color="#FFFFFF" size={64} />
            </div>
            <span style={{ fontSize: 34, fontWeight: 900, color: TOKENS.ink }}>{d.bundlerLabel || 'Build'}</span>
          </div>

          <svg width="70" height="160" viewBox="0 0 70 160" fill="none" style={{ opacity: p2 }}>
            <line x1="0" y1="80" x2="66" y2="30" stroke={TOKENS.amber} strokeWidth="3" />
            <line x1="0" y1="80" x2="66" y2="80" stroke={TOKENS.amber} strokeWidth="3" />
            <line x1="0" y1="80" x2="66" y2="130" stroke={TOKENS.amber} strokeWidth="3" />
          </svg>

          {/* Standardized Bundle Outputs */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 28, opacity: p2 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {outputs.map((o, idx) => (
                <div key={idx} style={{ padding: '12px 28px', borderRadius: 12, background: TOKENS.card, border: `1.5px solid ${TOKENS.borderCrisp}`, fontFamily: TOKENS.fontMono, fontSize: 23, fontWeight: 800 }}>
                  {o}
                </div>
              ))}
            </div>
            {d.finalPackageLabel && (
              <div style={{ padding: '24px 28px', borderRadius: 20, background: TOKENS.card, border: `2px solid ${TOKENS.amber}`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                <StudioVectorIcon name="package" color={TOKENS.amber} size={44} />
                <span style={{ fontSize: 21, fontWeight: 800 }}>{d.finalPackageLabel}</span>
              </div>
            )}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // mode: 'n_piece_mismatch'
  const pieceLabels: string[] = Array.isArray(d.pieces) ? d.pieces : ['</> 01', '</> 02', '</> 03', '</> 04', '</> 05'];
  const mismatchJoints: number[] = Array.isArray(d.mismatchJoints) ? d.mismatchJoints : [0, 3];
  const gapPx = interpolate(p2, [0, 1], [34, 2]);
  const collided = p2 > 0.75;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: gapPx, opacity: p1, transform: 'translateY(-10px)' }}>
        {pieceLabels.slice(0, 6).map((lbl, idx) => {
          const hasSeamErr = collided && mismatchJoints.includes(idx);
          return (
            <div
              key={idx}
              style={{
                width: 196,
                height: 196,
                borderRadius: 20,
                background: '#38383C',
                border: `2.5px solid ${hasSeamErr ? TOKENS.coral : '#5A5A60'}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                fontFamily: TOKENS.fontMono,
                fontSize: 26,
                fontWeight: 800,
                color: TOKENS.ink,
              }}
            >
              {lbl}
              {!collided && (
                <span
                  style={{
                    position: 'absolute',
                    top: -14,
                    right: -10,
                    width: 36,
                    height: 36,
                    borderRadius: '50%',
                    background: TOKENS.emerald,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <StudioVectorIcon name="check" color="#FFFFFF" size={20} strokeWidth={2.8} />
                </span>
              )}
              {hasSeamErr && (
                <span
                  style={{
                    position: 'absolute',
                    top: -20,
                    right: -20,
                    width: 42,
                    height: 42,
                    borderRadius: '50%',
                    background: TOKENS.coral,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 5,
                    boxShadow: '0 8px 24px rgba(224,85,73,0.5)',
                  }}
                >
                  <StudioVectorIcon name="x" color="#FFFFFF" size={22} strokeWidth={3} />
                </span>
              )}
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 4. arc_gauge_audit -> mode: 'threshold_tripwire'
export const ArcGaugeThresholdTripwireMode: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};

  const tripF = getBeatFrame(scene, d.tripClause ?? 1, fps, 0.48);
  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const pTrip = settle(spring({ frame: frame - tripF, fps, config: SPRING_SILKY }));

  const initialPct = Number(d.initialPct ?? 92);
  const finalPct = Number(d.scorePct ?? d.finalPct ?? 75);
  const thresholdPct = Number(d.thresholdPct ?? 90);
  const curPct = interpolate(pTrip, [0, 1], [initialPct, finalPct]);
  const isTripped = frame >= tripF + 4 && curPct < thresholdPct;

  const criteria: string[] = Array.isArray(d.criteria) ? d.criteria : [];
  const R = 175;
  const SEMI_LEN = Math.PI * R; // 180 deg semi-circle from (-R,0) to (+R,0)
  const thAngle = Math.PI * (1 - thresholdPct / 100);
  const tx1 = 220 + (R - 20) * Math.cos(thAngle);
  const ty1 = 230 - (R - 20) * Math.sin(thAngle);
  const tx2 = 220 + (R + 24) * Math.cos(thAngle);
  const ty2 = 230 - (R + 24) * Math.sin(thAngle);

  const needleAngle = Math.PI * (1 - curPct / 100);
  const nx = 220 + (R + 12) * Math.cos(needleAngle);
  const ny = 230 - (R + 12) * Math.sin(needleAngle);

  const arcCol = isTripped ? TOKENS.coral : curPct >= thresholdPct ? TOKENS.emeraldNeon : '#E4E4E7';

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 86, opacity: p1, transform: 'translateY(-10px)' }}>
        {criteria.length > 0 && (
          <div
            style={{
              width: 520,
              background: TOKENS.card,
              border: `1.5px solid ${TOKENS.borderCrisp}`,
              borderRadius: 22,
              padding: '32px 36px',
              display: 'flex',
              flexDirection: 'column',
              gap: 20,
              boxShadow: '0 28px 68px rgba(0,0,0,0.48)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, paddingBottom: 14, borderBottom: `1px solid ${TOKENS.border}` }}>
              <span style={{ width: 52, height: 52, borderRadius: '50%', border: `2px solid ${TOKENS.amber}`, background: TOKENS.amberSoft, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                <StudioVectorIcon name={d.criteriaIcon || 'scale'} color={TOKENS.amber} size={28} />
              </span>
              <span style={{ fontSize: 30, fontWeight: 900, color: TOKENS.ink }}>{d.criteriaTitle || 'Evaluator'}</span>
            </div>
            {criteria.map((c, idx) => (
              <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 25, fontWeight: 800 }}>
                <span style={{ width: 28, height: 28, borderRadius: 7, border: '2px solid #8E8E93', flexShrink: 0 }} />
                <span>{c}</span>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <div style={{ position: 'relative', width: 480, height: 270 }}>
            <svg width={480} height={270} viewBox="0 0 440 260" style={{ overflow: 'visible' }}>
              <path d={`M ${220 - R} 230 A ${R} ${R} 0 0 1 ${220 + R} 230`} fill="none" stroke="#45454A" strokeWidth="24" strokeLinecap="round" />
              <path
                d={`M ${220 - R} 230 A ${R} ${R} 0 0 1 ${220 + R} 230`}
                fill="none"
                stroke={arcCol}
                strokeWidth="24"
                strokeLinecap="round"
                strokeDasharray={SEMI_LEN}
                strokeDashoffset={SEMI_LEN * (1 - (curPct / 100) * p1)}
              />
              {/* Threshold Marker Tick */}
              <line x1={tx1} y1={ty1} x2={tx2} y2={ty2} stroke={TOKENS.amber} strokeWidth="5" strokeLinecap="round" />
              <text x={tx2 + 12} y={ty2 + 4} fill={TOKENS.ink} fontSize="21" fontWeight="800">
                {d.thresholdLabel || `Threshold ${thresholdPct}%`}
              </text>
              {/* Crisp Outer-Rim Needle (zero collision with centered percentage readout) */}
              <line x1={220 + 124 * Math.cos(needleAngle)} y1={230 - 124 * Math.sin(needleAngle)} x2={nx} y2={ny} stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
            </svg>
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: 26, textAlign: 'center' }}>
              <div style={{ fontFamily: TOKENS.fontMono, fontSize: 64, fontWeight: 900, color: isTripped ? TOKENS.coral : TOKENS.ink, lineHeight: 1 }}>
                {Math.round(curPct)}%
              </div>
              <div style={{ fontSize: 22, fontWeight: 700, color: TOKENS.inkSecondary, marginTop: 8 }}>
                {d.metricLabel || 'Pass Rate'}
              </div>
            </div>
          </div>

          {frame >= tripF + 4 && (
            <div
              style={{
                padding: '10px 28px',
                borderRadius: 999,
                background: isTripped ? TOKENS.coralSoft : TOKENS.emeraldSoft,
                border: `2px solid ${isTripped ? TOKENS.coral : TOKENS.emeraldNeon}`,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 12,
                fontSize: 23,
                fontWeight: 900,
                color: TOKENS.ink,
              }}
            >
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  background: isTripped ? TOKENS.coral : TOKENS.emerald,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <StudioVectorIcon name={isTripped ? 'x' : 'check'} color="#FFFFFF" size={16} strokeWidth={2.8} />
              </span>
              <span>{isTripped ? d.failBadge || 'Rejected' : d.passBadge || 'Passed'}</span>
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};
