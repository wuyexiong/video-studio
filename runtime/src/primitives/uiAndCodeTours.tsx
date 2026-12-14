import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { SPRING_BOUNCE, SPRING_SILKY, SPRING_SNAPPY, TOKENS, Tone, settle, tonePalette } from '../theme/tokens';
import { isStudioVectorIconKey, StudioVectorIcon } from '../core/icons';
import { FocusTarget, formatRollingMetric, getSmoothClauseValue, getBeatFrame, getActiveClauseIdx, resolveFocusedTarget, safeStaticSrc } from '../core/motion';
import { PreviewSafeVideo } from '../core/PreviewSafeVideo';
import type { StudioScene } from '../core/types';
import { FocusHudBlurHandoffMode, SkillEditorLintCleanupMode } from './extendedModes';
import { SpotlightDualPhoneCompare, SpotlightFullBleedEvidence } from './spotlightExtendedModes';

// 6. focus_hud_demo — Warm Matte Editorial (#323232) Backdrop Blur + Universal Interactive Action Card
export const PrimitiveFocusHudDemo: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  if (d.mode === 'blur_handoff' || d.mode === 'blur_strikethrough') {
    return <FocusHudBlurHandoffMode scene={scene} />;
  }
  const backCards: Array<{
    title: string;
    detail?: string;
    code?: string;
    status?: string;
    tone?: Tone;
  }> = Array.isArray(d.backdropCards) ? d.backdropCards : [];
  const metaPills: string[] = Array.isArray(d.metaPills) ? d.metaPills : [];

  const activeClause = getActiveClauseIdx(scene, frame, fps);
  const beat2 = getBeatFrame(scene, 1, fps, 0.32);
  const beat3 = getBeatFrame(scene, Math.min(2, scene.clauses.length - 1), fps, 0.58);
  const beat4 = getBeatFrame(scene, Math.min(3, scene.clauses.length - 1), fps, 0.78);
  const clickFrame = scene.clauses.length >= 4 ? beat4 : beat3;

  const focus = settle(spring({ frame: frame - (beat2 - 4), fps, config: SPRING_SILKY }));
  const hoverP = settle(spring({ frame: frame - beat3, fps, config: SPRING_SILKY }));
  const click = settle(spring({ frame: frame - clickFrame, fps, config: SPRING_BOUNCE }));
  const rippleP = interpolate(frame, [clickFrame, clickFrame + 18], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const btnPressScale =
    frame >= clickFrame && frame < clickFrame + 12
      ? interpolate(frame, [clickFrame, clickFrame + 4, clickFrame + 12], [1, 0.93, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;
  const cursorOpacity = isNaN(click)
    ? 1
    : frame >= clickFrame + 8
    ? interpolate(frame, [clickFrame + 8, clickFrame + 22], [1, 0.36], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 1;
  const isHovering = frame >= beat3 - 2 && frame < clickFrame + 2;
  const isClicked = frame >= clickFrame + 2 || activeClause >= 3;
  const hasTopHeader = Boolean(d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0));

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      {/* Backdrop Context Cards (Warm Matte #323232, gracefully blurring out as foreground HUD arrives) */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          gap: 24,
          opacity: interpolate(focus, [0, 1], [1, 0.28]),
          filter: focus > 0.01 ? `blur(${interpolate(focus, [0, 1], [0, 5]).toFixed(2)}px)` : 'none',
          transform: `translateY(${hasTopHeader ? 18 : -16}px) scale(${interpolate(focus, [0, 1], [1, 0.95]).toFixed(4)})`,
        }}
      >
        {backCards.slice(0, 3).map((bc, i) => {
          const p = settle(spring({ frame: frame - i * 5, fps, config: SPRING_SILKY }));
          const bcPal = tonePalette(bc.tone || 'amber');
          const bodyText = bc.detail || bc.code || '';
          const isMono = Boolean(bc.code && !bc.detail);
          return (
            <div
              key={i}
              style={{
                width: 456,
                background: TOKENS.card,
                border: `1.5px solid ${focus < 0.2 && i === Math.min(2, Math.floor(frame / 10)) ? TOKENS.amberBorder : TOKENS.border}`,
                borderRadius: 18,
                padding: '24px 26px',
                opacity: p,
                transform: p === 1 ? 'none' : `translate3d(0, ${interpolate(p, [0, 1], [16, 0]).toFixed(2)}px, 0)`,
                boxShadow: '0 14px 34px rgba(0,0,0,0.28)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                <span style={{ fontSize: 20, fontWeight: 700, color: TOKENS.inkSecondary }}>{bc.title}</span>
                {bc.status && (
                  <span
                    style={{
                      fontSize: 15,
                      fontWeight: 700,
                      color: bcPal.fg,
                      background: bcPal.bg,
                      border: `1px solid ${bcPal.border}`,
                      padding: '3px 12px',
                      borderRadius: 999,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {bc.status}
                  </span>
                )}
              </div>
              <div
                style={{
                  fontFamily: isMono ? TOKENS.fontMono : TOKENS.fontSans,
                  fontSize: 21,
                  fontWeight: isMono ? 600 : 700,
                  color: TOKENS.ink,
                  background: '#29292B',
                  border: `1px solid ${TOKENS.border}`,
                  padding: '14px 16px',
                  borderRadius: 12,
                  lineHeight: 1.42,
                }}
              >
                {bodyText}
              </div>
            </div>
          );
        })}
      </div>

      {/* Foreground Warm Matte Editorial Interactive Spotlight Card (#323232 + #3B3B3D) */}
      <div
        style={{
          position: 'absolute',
          top: hasTopHeader ? 245 : 215,
          opacity: focus,
          transform: focus === 1 ? 'none' : `translate3d(0, ${interpolate(focus, [0, 1], [36, 0]).toFixed(2)}px, 0) scale(${interpolate(focus, [0, 1], [0.96, 1]).toFixed(4)})`,
        }}
      >
        <div
          style={{
            width: 880,
            background: TOKENS.card,
            borderRadius: 22,
            border: `2px solid ${isClicked ? TOKENS.emerald : isHovering ? TOKENS.amber : '#4A4A4F'}`,
            borderTop: `4px solid ${isClicked ? TOKENS.emerald : TOKENS.amber}`,
            padding: '30px 36px',
            boxShadow: isClicked
              ? '0 32px 72px rgba(0,0,0,0.58), 0 0 36px rgba(19, 159, 107, 0.24)'
              : '0 32px 72px rgba(0,0,0,0.56)',
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {d.hudEyebrow && (
                <span style={{ fontFamily: TOKENS.fontMono, fontSize: 15, fontWeight: 800, color: TOKENS.amber, letterSpacing: '0.04em' }}>
                  {d.hudEyebrow}
                </span>
              )}
              <span style={{ fontSize: 26, fontWeight: 800, color: TOKENS.ink }}>
                {d.hudTitle || '關鍵決策確認'}
              </span>
            </div>
            {d.hudBadge && (
              <span
                style={{
                  fontFamily: TOKENS.fontMono,
                  fontSize: 17,
                  color: isClicked ? TOKENS.emeraldMint : TOKENS.amber,
                  background: isClicked ? TOKENS.emeraldSoft : TOKENS.amberSoft,
                  border: `1px solid ${isClicked ? TOKENS.emeraldBorder : TOKENS.amberBorder}`,
                  padding: '5px 16px',
                  borderRadius: 999,
                  fontWeight: 800,
                }}
              >
                {d.hudBadge}
              </span>
            )}
          </div>

          {metaPills.length > 0 && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {metaPills.map((mp, idx) => (
                <span
                  key={idx}
                  style={{
                    padding: '4px 14px',
                    borderRadius: 999,
                    background: '#29292B',
                    border: `1px solid ${TOKENS.border}`,
                    fontSize: 17,
                    fontWeight: 700,
                    color: TOKENS.inkSecondary,
                  }}
                >
                  {mp}
                </span>
              ))}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 24,
              background: '#28282A',
              border: `1px solid ${TOKENS.border}`,
              padding: '18px 24px',
              borderRadius: 16,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
              <span
                style={{
                  fontFamily: d.monoPrompt ? TOKENS.fontMono : TOKENS.fontSans,
                  fontSize: 23,
                  fontWeight: 700,
                  color: TOKENS.ink,
                  lineHeight: 1.4,
                }}
              >
                {d.promptText || ''}
              </span>
              {d.hudSubtext && (
                <span style={{ fontSize: 17, fontWeight: 600, color: TOKENS.inkSecondary }}>{d.hudSubtext}</span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, position: 'relative', flexShrink: 0 }}>
              <div style={{ position: 'relative', display: 'inline-flex' }}>
                {rippleP > 0 && rippleP < 1 && (
                  <span
                    style={{
                      position: 'absolute',
                      inset: -5,
                      borderRadius: 999,
                      border: `2.5px solid ${TOKENS.emeraldMint}`,
                      opacity: 1 - rippleP,
                      transform: `scale(${(1 + rippleP * 0.45).toFixed(3)})`,
                      pointerEvents: 'none',
                    }}
                  />
                )}
                <span
                  style={{
                    minWidth: 146,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    padding: '10px 24px',
                    borderRadius: 999,
                    background: isClicked ? TOKENS.emerald : isHovering ? TOKENS.amber : TOKENS.amberSoft,
                    border: `1.5px solid ${isClicked ? TOKENS.emeraldMint : TOKENS.amber}`,
                    color: isClicked ? '#FFFFFF' : isHovering ? '#141416' : TOKENS.amber,
                    fontSize: 20,
                    fontWeight: 800,
                    transform: btnPressScale === 1 ? 'none' : `scale(${btnPressScale.toFixed(3)})`,
                    boxShadow: isClicked ? '0 0 24px rgba(19, 159, 107, 0.45)' : 'none',
                  }}
                >
                  {isClicked ? `✓ ${d.clickedLabel || '已啟用'}` : d.primaryAction || '一鍵啟用'}
                </span>
                <svg
                  width="28"
                  height="28"
                  viewBox="0 0 24 24"
                  style={{
                    position: 'absolute',
                    right: interpolate(hoverP, [0, 1], [-26, 6]),
                    bottom: interpolate(hoverP, [0, 1], [-28, -14]),
                    opacity: cursorOpacity,
                    transform: `scale(${btnPressScale === 1 ? 1 : 0.86})`,
                    pointerEvents: 'none',
                    zIndex: 4,
                  }}
                >
                  <path d="M4 2L20 11L13 13L16 20L13 21.5L10 14.5L5 19Z" fill="#FFF" stroke="#141416" strokeWidth="1.5" />
                </svg>
              </div>
              {d.secondaryAction && (
                <span
                  style={{
                    minWidth: 92,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    padding: '10px 18px',
                    borderRadius: 999,
                    background: '#323235',
                    border: `1px solid ${TOKENS.border}`,
                    color: TOKENS.inkSecondary,
                    fontSize: 19,
                    fontWeight: 700,
                    opacity: isClicked ? 0.35 : 0.9,
                  }}
                >
                  {d.secondaryAction}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 7. live_web_showcase — True 60fps Video Stream + Footnote + Non-Overlapping Side Forensic Callout (plus `mode: 'full_bleed'` frameless 1920×1080 passthrough)
export const PrimitiveLiveWebShowcase: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const callout = d.callout;
  const isFullBleed = d.mode === 'full_bleed' || d.fullBleed === true;
  const beat2 = getBeatFrame(scene, 1, fps, 0.48);

  const enter = settle(spring({ frame, fps, config: SPRING_SNAPPY }));
  const sideEnter = settle(spring({ frame: frame - beat2, fps, config: SPRING_SNAPPY }));
  const pal = tonePalette(callout?.tone || 'coral');

  if (isFullBleed) {
    const fitMode: 'cover' | 'contain' = d.objectFit === 'contain' ? 'contain' : 'cover';
    return (
      <AbsoluteFill data-full-bleed="true" style={{ background: TOKENS.canvas, overflow: 'hidden' }}>
        {d.videoFile ? (
          <PreviewSafeVideo src={safeStaticSrc(d.videoFile)} objectFit={fitMode} background={TOKENS.canvas} />
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: TOKENS.fontMono, fontSize: 28, color: TOKENS.inkMuted }}>
            {d.placeholderLabel || 'Full-Bleed Video'}
          </div>
        )}

        {/* Top-left subtle dark scrim so the global Chapter HUD stays legible on bright full-bleed webpages */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: 820,
            height: 124,
            background:
              'radial-gradient(ellipse at 0% 0%, rgba(12, 12, 14, 0.86) 0%, rgba(12, 12, 14, 0.62) 52%, rgba(12, 12, 14, 0) 82%)',
            pointerEvents: 'none',
            zIndex: 15,
          }}
        />

        {d.footnote && (
          <div
            style={{
              position: 'absolute',
              top: 26,
              right: 40,
              padding: '6px 16px',
              borderRadius: 999,
              background: 'rgba(20, 20, 22, 0.74)',
              border: `1px solid ${TOKENS.border}`,
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
              fontFamily: TOKENS.fontMono,
              fontSize: 18,
              fontWeight: 600,
              color: TOKENS.inkSecondary,
              zIndex: 20,
            }}
          >
            {d.footnote}
          </div>
        )}

        {callout && (
          <div
            style={{
              position: 'absolute',
              right: 52,
              top: '46%',
              width: 420,
              background: 'rgba(38, 38, 38, 0.9)',
              border: `2px solid ${pal.border}`,
              borderRadius: 18,
              padding: '26px 28px',
              boxShadow: '0 24px 54px rgba(0,0,0,0.58)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              opacity: sideEnter,
              transform: `translate3d(${interpolate(sideEnter, [0, 1], [32, 0]).toFixed(2)}px, -50%, 0)`,
              zIndex: 20,
            }}
          >
            {callout.badge && (
              <div style={{ display: 'inline-block', padding: '5px 14px', borderRadius: 999, background: pal.bg, border: `1px solid ${pal.border}`, color: pal.fg, fontFamily: TOKENS.fontMono, fontSize: 17, fontWeight: 800, marginBottom: 14 }}>
                {callout.badge}
              </div>
            )}
            <div style={{ fontSize: 28, fontWeight: 800, color: TOKENS.ink, marginBottom: 10, lineHeight: 1.28, textWrap: 'balance' as any }}>{callout.title}</div>
            {callout.bigMetric && (
              <div style={{ fontFamily: TOKENS.fontMono, fontSize: 50, fontWeight: 800, color: pal.fg, lineHeight: 1.08 }}>
                {formatRollingMetric(callout.bigMetric, sideEnter)}
              </div>
            )}
            {callout.note && (
              <div style={{ fontSize: 20, fontWeight: 600, color: TOKENS.inkSecondary, marginTop: 10, lineHeight: 1.42, textWrap: 'balance' as any }}>{callout.note}</div>
            )}
          </div>
        )}
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 38,
          transform: 'translateY(-20px)',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            opacity: enter,
            transform: `translateX(${callout ? interpolate(sideEnter, [0, 1], [235, 0]) : 0}px) scale(${interpolate(enter, [0, 1], [0.95, 1]) * (callout ? interpolate(sideEnter, [0, 1], [1.05, 1]) : 1)})`,
          }}
        >
          <div
            style={{
              width: callout ? 1040 : 1160,
              height: callout ? 640 : 700,
              borderRadius: 16,
              overflow: 'hidden',
              border: `1.5px solid ${TOKENS.border}`,
              boxShadow: '0 28px 68px rgba(0,0,0,0.52)',
              background: '#1A1A1D',
            }}
          >
            {d.videoFile ? (
              <PreviewSafeVideo src={safeStaticSrc(d.videoFile)} objectFit="contain" background="#141416" />
            ) : (
              <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: TOKENS.fontMono, fontSize: 28, color: TOKENS.inkMuted }}>
                {d.placeholderLabel || 'Live Stream'}
              </div>
            )}
          </div>
          {d.footnote && (
            <div style={{ marginTop: 14, fontFamily: TOKENS.fontMono, fontSize: 20, color: TOKENS.inkSecondary }}>
              {d.footnote}
            </div>
          )}
        </div>

        {callout && (
          <div
            style={{
              width: 440,
              background: TOKENS.card,
              border: `2px solid ${pal.border}`,
              borderRadius: 18,
              padding: '30px 32px',
              boxShadow: '0 24px 54px rgba(0,0,0,0.52)',
              opacity: sideEnter,
              transform: `translateX(${interpolate(sideEnter, [0, 1], [28, 0])}px)`,
              flexShrink: 0,
            }}
          >
            {callout.badge && (
              <div style={{ display: 'inline-block', padding: '5px 14px', borderRadius: 999, background: pal.bg, border: `1px solid ${pal.border}`, color: pal.fg, fontFamily: TOKENS.fontMono, fontSize: 17, fontWeight: 800, marginBottom: 14 }}>
                {callout.badge}
              </div>
            )}
            <div style={{ fontSize: 30, fontWeight: 800, color: TOKENS.ink, marginBottom: 12, lineHeight: 1.28, textWrap: 'balance' as any }}>{callout.title}</div>
            {callout.bigMetric && (
              <div style={{ fontFamily: TOKENS.fontMono, fontSize: 54, fontWeight: 800, color: pal.fg, lineHeight: 1.08 }}>
                {formatRollingMetric(callout.bigMetric, sideEnter)}
              </div>
            )}
            {callout.note && (
              <div style={{ fontSize: 21, fontWeight: 600, color: TOKENS.inkSecondary, marginTop: 10, lineHeight: 1.42, textWrap: 'balance' as any }}>{callout.note}</div>
            )}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

// 8. terminal_code_live — Clause-Synced Typewriter CLI / Code Stream + Blinking Cursor & Focus Bar
export const PrimitiveTerminalCodeLive: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const lines: Array<{
    text: string;
    kind?: 'cmd' | 'out' | 'comment' | 'bullet' | 'tree' | 'input';
    highlight?: boolean;
    circleWord?: string;
    stepClause?: number;
  }> = Array.isArray(d.lines) ? d.lines : [];
  const winEnter = spring({ frame, fps, config: SPRING_SILKY });
  const isAgentChat = lines.some((l) => l.kind === 'bullet' || l.kind === 'tree' || l.kind === 'input');

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          width: isAgentChat ? 960 : 1340,
          background: isAgentChat ? '#28282B' : '#191A1D',
          border: `1.5px solid ${TOKENS.border}`,
          borderRadius: 18,
          overflow: 'hidden',
          boxShadow: '0 32px 72px rgba(0,0,0,0.54)',
          opacity: winEnter,
          transform: `translateY(${interpolate(winEnter, [0, 1], [22, -20])}px)`,
        }}
      >
        <div
          style={{
            padding: '15px 24px',
            background: '#222327',
            borderBottom: `1px solid ${TOKENS.border}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            position: 'relative',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: isAgentChat ? '#55555A' : '#FF5F56' }} />
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: isAgentChat ? '#55555A' : '#FFBD2E' }} />
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: isAgentChat ? '#55555A' : '#27C93F' }} />
            {!isAgentChat && (
              <span style={{ fontFamily: TOKENS.fontMono, fontSize: 19, color: TOKENS.inkSecondary, fontWeight: 600, marginLeft: 8 }}>
                {d.windowTitle || 'zsh · terminal'}
              </span>
            )}
          </div>
          {isAgentChat && (
            <span style={{ fontFamily: TOKENS.fontMono, fontSize: 20, color: TOKENS.inkSecondary, fontWeight: 700 }}>
              {d.windowTitle || 'agent'}
            </span>
          )}
          {d.badge ? (
            <span style={{ fontFamily: TOKENS.fontMono, fontSize: 16, color: TOKENS.emerald, background: TOKENS.emeraldSoft, padding: '4px 14px', borderRadius: 999, fontWeight: 700 }}>
              {d.badge}
            </span>
          ) : (
            <span style={{ width: isAgentChat ? 56 : 0 }} />
          )}
        </div>
        <div style={{ padding: isAgentChat ? '32px 42px' : '28px 34px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {(() => {
            const customFocus: FocusTarget[] | undefined = Array.isArray(d.clauseFocus) ? d.clauseFocus : undefined;
            const numClauses = Math.max(1, (scene.clauses || []).length);
            const targetAtClause = (c: number): FocusTarget => {
              if (customFocus) return resolveFocusedTarget(c, numClauses, lines.length, customFocus);
              return lines.length > numClauses ? Math.min(lines.length - 1, c + 1) : Math.min(Math.max(0, lines.length - 1), c);
            };
            return lines.map((ln, idx) => {
              const lineText = String(ln.text ?? '');
              const targetClause = typeof ln.stepClause === 'number'
                ? ln.stepClause
                : Math.min(numClauses - 1, Math.max(0, lines.length > numClauses ? idx - 1 : idx));
              const startF = idx === 0 ? 0 : getBeatFrame(scene, targetClause, fps, idx / Math.max(1, lines.length));
              const p = settle(spring({ frame: frame - startF, fps, config: SPRING_SILKY }));
              const typeP = interpolate(frame, [startF, startF + 16], [0.12, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              });
              const charsToShow = frame >= startF ? Math.ceil(lineText.length * typeP) : 0;
              const rawFocusW = getSmoothClauseValue(scene, frame, fps, (c) => {
                const t = targetAtClause(c);
                return t === 'all' || t === idx ? 1 : 0;
              });
              const focusW = Math.max(ln.highlight ? 0.52 : 0, rawFocusW);
              const visW = isAgentChat
                ? frame >= startF ? 1 : 0
                : getSmoothClauseValue(scene, frame, fps, (c) => {
                    const cur = targetAtClause(c);
                    if (cur === 'all' || cur === idx || ln.highlight) return 1;
                    if (cur === 'overview') return 0.86;
                    if (typeof cur === 'number' && idx < cur) return 0.66;
                    return 0.24;
                  });
              const isCurrentActive = focusW > 0.45 && frame >= startF;
              const color = isAgentChat
                ? ln.kind === 'tree'
                  ? TOKENS.inkSecondary
                  : TOKENS.ink
                : isCurrentActive
                ? ln.kind === 'out'
                  ? TOKENS.emerald
                  : TOKENS.amber
                : ln.kind === 'comment'
                ? TOKENS.inkMuted
                : ln.kind === 'out'
                ? TOKENS.emerald
                : TOKENS.ink;
              const slideX = isAgentChat ? 0 : p === 1 ? 6 * rawFocusW : interpolate(p, [0, 1], [16, 6 * rawFocusW]);
              const visibleStr = lineText.slice(0, charsToShow);
              const circleDrawP = ln.circleWord
                ? interpolate(frame, [startF + 6, startF + 20], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
                : 0;

            const renderTextWithCircle = () => {
              if (!ln.circleWord || !visibleStr.includes(ln.circleWord)) {
                return visibleStr;
              }
              const parts = visibleStr.split(ln.circleWord);
              return (
                <>
                  {parts[0]}
                  <span style={{ position: 'relative', display: 'inline-block', padding: '0 8px' }}>
                    {ln.circleWord}
                    <svg
                      viewBox="0 0 110 56"
                      style={{
                        position: 'absolute',
                        left: -8,
                        top: -8,
                        width: 'calc(100% + 16px)',
                        height: 'calc(100% + 16px)',
                        overflow: 'visible',
                        pointerEvents: 'none',
                      }}
                    >
                      <ellipse
                        cx="55"
                        cy="28"
                        rx="50"
                        ry="23"
                        fill="none"
                        stroke={TOKENS.amber}
                        strokeWidth="3.8"
                        strokeLinecap="round"
                        strokeDasharray="240"
                        strokeDashoffset={240 * (1 - circleDrawP)}
                      />
                    </svg>
                  </span>
                  {parts.slice(1).join(ln.circleWord)}
                </>
              );
            };

            if (ln.kind === 'input') {
              return (
                <div
                  key={idx}
                  style={{
                    background: '#3D3D42',
                    borderRadius: 12,
                    padding: '12px 20px',
                    fontFamily: TOKENS.fontSans,
                    fontSize: 26,
                    fontWeight: 800,
                    color: TOKENS.ink,
                    opacity: p * visW,
                  }}
                >
                  &gt; {renderTextWithCircle()}
                </div>
              );
            }

            return (
              <div
                key={idx}
                style={{
                  fontFamily: isAgentChat && ln.kind !== 'tree' ? TOKENS.fontSans : TOKENS.fontMono,
                  fontSize: isAgentChat ? (ln.kind === 'tree' ? 23 : 28) : 25,
                  fontWeight: isAgentChat ? (ln.kind === 'tree' ? 600 : 800) : 600,
                  color,
                  background: !isAgentChat && focusW > 0.02 ? `rgba(254, 138, 0, ${(0.13 * focusW).toFixed(3)})` : 'transparent',
                  borderLeft: isAgentChat ? 'none' : `3.5px solid rgba(254, 138, 0, ${focusW.toFixed(3)})`,
                  padding: isAgentChat ? (ln.kind === 'tree' ? '2px 0 2px 24px' : '4px 0') : '8px 16px',
                  borderRadius: 8,
                  opacity: p * visW,
                  transform: Math.abs(slideX) < 0.05 ? 'none' : `translate3d(${slideX.toFixed(2)}px, 0, 0)`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                }}
              >
                {ln.kind === 'bullet' && (
                  <span style={{ width: 13, height: 13, borderRadius: '50%', background: TOKENS.amber, flexShrink: 0 }} />
                )}
                {ln.kind === 'tree' && <span style={{ color: TOKENS.inkMuted, fontFamily: TOKENS.fontMono }}>└</span>}
                <span>
                  {renderTextWithCircle()}
                  <span
                    style={{
                      display: 'inline-block',
                      width: isAgentChat ? 3 : 10,
                      height: 24,
                      background: color,
                      marginLeft: 5,
                      verticalAlign: 'middle',
                      opacity: (typeP < 1 || (isCurrentActive && frame % 18 < 10)) && frame >= startF ? 1 : 0,
                    }}
                  />
                </span>
              </div>
            );
          });
          })()}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 11. skill_editor_spotlight — macOS Editor / Security Report with Clause-by-Clause Typing & Spotlight Translation
export const PrimitiveSkillEditorSpotlight: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  if (d.mode === 'lint_cleanup' || Array.isArray(d.codeLines)) {
    return <SkillEditorLintCleanupMode scene={scene} />;
  }
  const items: Array<{
    code: string;
    translation?: string;
    badge?: string;
    tone?: Tone;
    stepClause?: number;
  }> = Array.isArray(d.items) ? d.items : [];

  const customFocus: FocusTarget[] | undefined = Array.isArray(d.clauseFocus) ? d.clauseFocus : undefined;
  const numClauses = Math.max(1, (scene.clauses || []).length);
  const activeClause = getActiveClauseIdx(scene, frame, fps);
  const winEnter = spring({ frame, fps, config: SPRING_SNAPPY });

  // Hoist per-clause target lookup once (O(N * C) precomputation instead of O(N^2 * C) inside .map)
  const clauseTargets: FocusTarget[] = Array.from({ length: numClauses }, (_, c) => {
    if (customFocus) return resolveFocusedTarget(c, numClauses, items.length, customFocus);
    let idxAtC = 0;
    for (let j = 0; j < items.length; j++) {
      if (c >= (items[j].stepClause ?? j)) idxAtC = j;
    }
    return idxAtC;
  });
  const curTarget = clauseTargets[Math.min(clauseTargets.length - 1, Math.max(0, activeClause))];
  const activeItemIdx = typeof curTarget === 'number' ? curTarget : 0;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          width: 1460,
          background: '#1C1C1F',
          border: `1.5px solid ${TOKENS.border}`,
          borderRadius: 18,
          overflow: 'hidden',
          boxShadow: '0 32px 80px rgba(0,0,0,0.58)',
          opacity: winEnter,
          transform: `translateY(${interpolate(winEnter, [0, 1], [24, d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0) ? 18 : -18])}px)`,
        }}
      >
        {/* macOS Traffic Lights + File Path Header */}
        <div
          style={{
            padding: '15px 24px',
            background: '#252529',
            borderBottom: `1px solid ${TOKENS.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 13, height: 13, borderRadius: '50%', background: '#FF5F56' }} />
            <span style={{ width: 13, height: 13, borderRadius: '50%', background: '#FFBD2E' }} />
            <span style={{ width: 13, height: 13, borderRadius: '50%', background: '#27C93F' }} />
          </div>
          <span style={{ fontFamily: TOKENS.fontMono, fontSize: 20, fontWeight: 700, color: TOKENS.inkSecondary }}>
            {d.filePath || 'skills/grill-me/SKILL.md'}
          </span>
          <span style={{ fontFamily: TOKENS.fontMono, fontSize: 17, color: TOKENS.amber, background: TOKENS.amberSoft, padding: '4px 14px', borderRadius: 999, fontWeight: 700 }}>
            {d.rightBadge || 'Markdown · 5 Lines'}
          </span>
        </div>

        {/* Progressive Clause-by-Clause Lines */}
        <div style={{ padding: '30px 36px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {items.map((it, idx) => {
            const codeStr = String(it.code ?? '');
            const triggerClause = it.stepClause ?? idx;
            const startF = triggerClause === 0 ? 4 : getBeatFrame(scene, triggerClause, fps);
            const isRevealed = Boolean(customFocus) || frame >= startF - 2;
            const p = settle(spring({ frame: frame - startF, fps, config: SPRING_SILKY }));
            const focusW = getSmoothClauseValue(scene, frame, fps, (c) => {
              const t = clauseTargets[c] ?? 0;
              return t === 'all' || t === idx ? 1 : 0;
            });
            const visW = getSmoothClauseValue(scene, frame, fps, (c) => {
              const t = clauseTargets[c] ?? 0;
              if (t === 'all' || t === idx) return 1;
              if (t === 'overview') return 0.86;
              if (!customFocus && c < triggerClause) return 0.12;
              return 0.48;
            });
            const isCurrentFocus = focusW > 0.45 && isRevealed;
            const pal = tonePalette(it.tone || 'amber');

            const typeP = interpolate(frame, [startF, startF + 18], [0.15, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            });
            const charsToShow = isRevealed ? Math.ceil(codeStr.length * typeP) : 0;

            return (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 24,
                  padding: '15px 22px',
                  borderRadius: 14,
                  background: isCurrentFocus ? pal.bg : 'rgba(255,255,255,0.02)',
                  border: `1.5px solid ${isCurrentFocus ? pal.border : 'rgba(255,255,255,0.06)'}`,
                  opacity: isRevealed ? visW : 0.12,
                  transform: 'none',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 16, flex: 1 }}>
                  <span
                    style={{
                      fontFamily: TOKENS.fontMono,
                      fontSize: 19,
                      fontWeight: 800,
                      color: isCurrentFocus ? pal.fg : TOKENS.inkMuted,
                      width: 32,
                    }}
                  >
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div style={{ fontFamily: TOKENS.fontMono, fontSize: 23, fontWeight: 600, color: TOKENS.ink, lineHeight: 1.4, flex: 1 }}>
                    {isRevealed ? (
                      <>
                        {codeStr.slice(0, charsToShow)}
                        <span
                          style={{
                            display: 'inline-block',
                            width: 11,
                            height: 22,
                            background: pal.fg,
                            marginLeft: 4,
                            verticalAlign: 'middle',
                            opacity: isCurrentFocus && typeP < 1 ? 1 : 0,
                          }}
                        />
                      </>
                    ) : (
                      <div
                        style={{
                          width: `${Math.min(72, 34 + ((idx * 13) % 28))}%`,
                          height: 14,
                          borderRadius: 999,
                          background: 'rgba(255, 255, 255, 0.14)',
                        }}
                      />
                    )}
                  </div>
                  {it.badge && isRevealed && (
                    <span style={{ padding: '4px 12px', borderRadius: 999, background: pal.bg, border: `1px solid ${pal.border}`, color: pal.fg, fontFamily: TOKENS.fontMono, fontSize: 15, fontWeight: 800, whiteSpace: 'nowrap' }}>
                      {it.badge}
                    </span>
                  )}
                </div>

                {/* Right White-Language Translation Spotlight Pill */}
                {it.translation && isRevealed && (
                  <div
                    style={{
                      padding: '8px 20px',
                      borderRadius: 999,
                      background: isCurrentFocus ? pal.fg : TOKENS.cardElevated,
                      color: isCurrentFocus ? '#141416' : TOKENS.inkSecondary,
                      fontSize: 21,
                      fontWeight: 800,
                      whiteSpace: 'nowrap',
                      opacity: p,
                      transform: p === 1 ? 'none' : `translate3d(${interpolate(p, [0, 1], [18, 0]).toFixed(2)}px, 0, 0)`,
                      boxShadow: focusW > 0.2 ? `0 8px 24px rgba(0,0,0,${(0.35 * focusW).toFixed(2)})` : 'none',
                    }}
                  >
                    {it.translation}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Bottom Status Bar */}
        <div
          style={{
            padding: '10px 26px',
            background: '#17171A',
            borderTop: `1px solid ${TOKENS.border}`,
            display: 'flex',
            justifyContent: 'space-between',
            fontFamily: TOKENS.fontMono,
            fontSize: 16,
            color: TOKENS.inkMuted,
          }}
        >
          <span>{d.statusLeft || 'UTF-8 · LF'}</span>
          <span>{d.statusRight || (items.length > 0 ? `Active Line: ${activeItemIdx + 1} / ${items.length}` : 'Ready')}</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 15. split_tree_chat_dispatch — Universal Center-Grow Directory Tree -> Smooth Shift Left -> Right Dispatch Handoff & Output Preview
export const PrimitiveSplitTreeChatDispatch: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const folders: Array<{ name: string; files: string; stepClause?: number; highlight?: boolean }> = Array.isArray(d.folders)
    ? d.folders
    : [
        { name: 'context', files: 'spec.md · rules.md', stepClause: 0 },
        { name: 'inputs', files: 'requirements.md', stepClause: 1, highlight: true },
        { name: 'outputs', files: 'build_artifact', stepClause: 2 },
      ];

  const shiftClause = d.shiftClause ?? Math.min(2, Math.max(1, scene.clauses.length - 2));
  const typeClause = d.typeClause ?? Math.min(3, Math.max(1, scene.clauses.length - 1));
  const shiftF = getBeatFrame(scene, shiftClause, fps, 0.52);
  const typeF = getBeatFrame(scene, typeClause, fps, 0.72);

  const shiftP = spring({ frame: frame - shiftF, fps, config: SPRING_SNAPPY });
  const typeP = interpolate(frame, [typeF, typeF + 28], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const isTypingStarted = frame >= typeF - 2;
  const sourceLabel = d.sourceNode || d.fromBot || '調度核心';
  const targetLabel = d.targetNode || d.toBot || '執行單元';
  const sourceIcon = d.sourceIcon || '★';
  const targetIcon = d.targetIcon || '</>';
  const chatPrompt = String(d.dispatchText || d.chatPrompt || '讀取 inputs 規格與 context 規範，完成實作後輸出至 outputs 目錄');
  const shownChars = Math.ceil(chatPrompt.length * typeP);
  const hasTopBar = Boolean(d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0));

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          position: 'relative',
          width: 1520,
          height: 580,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `translateY(${hasTopBar ? 28 : -12}px)`,
        }}
      >
        {/* Left / Center File Tree Card (Starts centered, shifts left by -370px at shiftClause!) */}
        <div
          style={{
            width: 680,
            background: '#222225',
            border: `1.5px solid ${TOKENS.border}`,
            borderRadius: 20,
            padding: '28px 34px',
            boxShadow: '0 28px 70px rgba(0,0,0,0.52)',
            transform: `translateX(${interpolate(shiftP, [0, 1], [0, -370])}px)`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 24, fontWeight: 800, color: TOKENS.inkSecondary, marginBottom: 18 }}>
            <StudioVectorIcon name="folder" color={TOKENS.inkSecondary} size={22} />
            <span>{d.rootLabel || '共用工作區 · Shared Workspace'}</span>
          </div>

          <div style={{ paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: TOKENS.fontMono, fontSize: 23, fontWeight: 700, color: TOKENS.ink }}>
              <span>▾</span>
              <StudioVectorIcon name="folder" color={TOKENS.amber} size={20} />
              <span>{d.workspaceName || 'workspace'}</span>
            </div>

            {folders.map((fd, idx) => {
              const fStart = (fd.stepClause ?? idx) === 0 ? 2 : getBeatFrame(scene, fd.stepClause ?? idx, fps);
              const fp = spring({ frame: frame - fStart, fps, config: SPRING_SNAPPY });
              const isShown = frame >= fStart - 1;
              const isLit = isTypingStarted && (fd.highlight || idx === (d.highlightFolderIndex ?? 1));

              return (
                <div
                  key={idx}
                  style={{
                    marginLeft: 26,
                    padding: '12px 18px',
                    borderRadius: 12,
                    background: isLit ? TOKENS.amberSoft : 'rgba(255,255,255,0.03)',
                    border: `2px solid ${isLit ? TOKENS.amber : 'transparent'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    opacity: isShown ? fp : 0,
                    transform: `translateY(${interpolate(fp, [0, 1], [14, 0])}px)`,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: TOKENS.fontMono, fontSize: 23, fontWeight: 700, color: isLit ? TOKENS.amber : TOKENS.ink }}>
                    <span>▸</span>
                    <StudioVectorIcon name="folder" color={isLit ? TOKENS.amber : TOKENS.inkSecondary} size={19} />
                    <span>{fd.name}</span>
                  </span>
                  <span
                    style={{
                      padding: '4px 14px',
                      borderRadius: 999,
                      background: TOKENS.cardElevated,
                      fontFamily: TOKENS.fontMono,
                      fontSize: 18,
                      fontWeight: 700,
                      color: TOKENS.ink,
                    }}
                  >
                    {fd.files}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Dispatch Topology + Live Specification Bubble */}
        <div
          style={{
            position: 'absolute',
            right: 40,
            width: 660,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 24,
            opacity: shiftP,
            transform: `translateX(${interpolate(shiftP, [0, 1], [48, 0])}px)`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 78, height: 78, borderRadius: '50%', background: TOKENS.ink, color: '#141416', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 32, fontWeight: 900, border: `3px solid ${TOKENS.amber}` }}>
                {isStudioVectorIconKey(sourceIcon) ? <StudioVectorIcon name={sourceIcon} color="#141416" size={34} /> : sourceIcon}
              </div>
              <span style={{ fontSize: 22, fontWeight: 800, color: TOKENS.ink }}>{sourceLabel}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 32, color: TOKENS.amber, fontWeight: 900 }}>───────→</div>
              <span style={{ padding: '4px 16px', borderRadius: 999, background: '#322F2B', border: `1px solid ${TOKENS.amberBorder}`, fontSize: 18, fontWeight: 800, color: TOKENS.amber }}>
                {d.dispatchBadge || '上下文零重複交接'}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 78, height: 78, borderRadius: '50%', background: TOKENS.emeraldMint, color: '#0B1F1A', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: TOKENS.fontMono, fontSize: 26, fontWeight: 900 }}>
                {isStudioVectorIconKey(targetIcon) ? <StudioVectorIcon name={targetIcon} color="#0B1F1A" size={34} /> : targetIcon}
              </div>
              <span style={{ fontSize: 22, fontWeight: 800, color: TOKENS.emeraldMint }}>{targetLabel}</span>
            </div>
          </div>

          {isTypingStarted && (
            <div
              style={{
                width: '100%',
                background: TOKENS.card,
                border: `1.5px solid ${TOKENS.amberBorder}`,
                borderRadius: 18,
                padding: '24px 28px',
                fontSize: 25,
                fontWeight: 700,
                color: TOKENS.ink,
                lineHeight: 1.48,
                boxShadow: '0 20px 50px rgba(0,0,0,0.45)',
              }}
            >
              {chatPrompt.slice(0, shownChars)}
              <span style={{ display: 'inline-block', width: 3, height: 26, background: TOKENS.amber, marginLeft: 4, verticalAlign: 'middle' }} />
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 16. annotated_ui_tour — Universal 3-Zone App UI Tour with Moving Amber Spotlight + ① ② ③ Badges + Optional Countdown Ring
export const PrimitiveAnnotatedUiTour: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const zones: Array<{
    badge: string;
    title: string;
    subtitle: string;
    items: string[];
    stepClause?: number;
  }> = Array.isArray(d.zones)
    ? d.zones
    : [
        { badge: '1', title: '左側：模組與清單導覽', subtitle: '分類分組與常用釘選', items: ['★ 核心入口釘選', '專案工作區分組', '快速切換通道'], stepClause: 0 },
        { badge: '2', title: '中間：核心互動主畫布', subtitle: '指令輸入與關鍵確認卡', items: ['即時呈現執行狀態', '主動推薦下一步動作', '敏感變更前跳出預覽卡'], stepClause: 1 },
        { badge: '3', title: '右側：狀態 · 資源庫 · 監控', subtitle: '展開檢視底層細節', items: ['自動化排程與觸發器', '專案知識與檔案庫', '即時運行環境預覽'], stepClause: 2 },
      ];

  const activeClause = getActiveClauseIdx(scene, frame, fps);
  let activeZoneIdx = 0;
  for (let i = 0; i < zones.length; i++) {
    const sc = zones[i].stepClause ?? i;
    if (activeClause >= sc) {
      activeZoneIdx = i;
    }
  }
  const countdownSec = typeof d.countdownSec === 'number' ? d.countdownSec : 0;
  const remainSec = countdownSec > 0 ? Math.max(0, Math.ceil(countdownSec - frame / fps)) : 0;
  const ringRatio = countdownSec > 0 ? Math.max(0, Math.min(1, 1 - frame / (countdownSec * fps))) : 0;
  const hasTopBar = Boolean(d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0));

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          position: 'relative',
          width: 1580,
          height: 620,
          background: '#18181A',
          borderRadius: 20,
          border: `1.5px solid ${TOKENS.border}`,
          padding: 20,
          display: 'grid',
          gridTemplateColumns: '380px 1fr 440px',
          gap: 18,
          boxShadow: '0 32px 80px rgba(0,0,0,0.6)',
          transform: `translateY(${hasTopBar ? 28 : -16}px)`,
        }}
      >
        {countdownSec > 0 && (
          <div
            style={{
              position: 'absolute',
              top: -26,
              right: -26,
              width: 76,
              height: 76,
              borderRadius: '50%',
              background: '#1E1E22',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 12px 30px rgba(0,0,0,0.55)',
              zIndex: 10,
            }}
          >
            <svg width={76} height={76} style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
              <circle cx={38} cy={38} r={32} fill="none" stroke="#38383D" strokeWidth={4.5} />
              <circle
                cx={38}
                cy={38}
                r={32}
                fill="none"
                stroke={TOKENS.amber}
                strokeWidth={4.5}
                strokeDasharray={201}
                strokeDashoffset={201 * (1 - ringRatio)}
                strokeLinecap="round"
              />
            </svg>
            <span style={{ fontFamily: TOKENS.fontMono, fontSize: 19, fontWeight: 800, color: TOKENS.ink }}>
              0:{String(remainSec).padStart(2, '0')}
            </span>
          </div>
        )}

        {zones.slice(0, 3).map((zn: any, idx) => {
          const zStartF = (zn.stepClause ?? idx) === 0 ? 2 : getBeatFrame(scene, zn.stepClause ?? idx, fps);
          const isLit = idx === activeZoneIdx;
          const isVisited = frame >= zStartF - 2;
          const zItems: string[] = Array.isArray(zn.items) ? zn.items : [];
          const isMinimal = zItems.length <= 2 && zItems.every((s) => String(s).length <= 14);

          return (
            <div
              key={idx}
              style={{
                position: 'relative',
                background: isLit ? '#292622' : '#222225',
                border: `2.5px solid ${isLit ? TOKENS.amber : isVisited ? 'rgba(254,138,0,0.28)' : TOKENS.border}`,
                borderRadius: 18,
                padding: '30px 28px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: isMinimal ? 'space-between' : 'flex-start',
                gap: 18,
                opacity: isLit ? 1 : isVisited ? 0.44 : 0.22,
                transform: isLit ? 'translate3d(0, -4px, 0)' : 'none',
                boxShadow: isLit ? '0 0 36px rgba(254, 138, 0, 0.22)' : 'none',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <div
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: '50%',
                    background: TOKENS.amber,
                    color: '#141416',
                    fontFamily: TOKENS.fontMono,
                    fontSize: 25,
                    fontWeight: 900,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {zn.badge || idx + 1}
                </div>
                <div>
                  <div style={{ fontSize: 30, fontWeight: 900, color: TOKENS.ink, lineHeight: 1.2, textWrap: 'balance' as any }}>{zn.title}</div>
                  {zn.subtitle && (
                    <div style={{ fontFamily: TOKENS.fontMono, fontSize: 18, fontWeight: 700, color: TOKENS.amber, marginTop: 4 }}>
                      {zn.subtitle}
                    </div>
                  )}
                </div>
              </div>

              {zn.heroValue && (
                <div
                  style={{
                    padding: '22px 20px',
                    borderRadius: 16,
                    background: 'rgba(0, 0, 0, 0.24)',
                    border: `1.5px solid ${isLit ? TOKENS.amberBorder : 'rgba(255,255,255,0.06)'}`,
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontFamily: TOKENS.fontMono, fontSize: 46, fontWeight: 900, color: isLit ? TOKENS.amber : TOKENS.ink, lineHeight: 1.1 }}>
                    {zn.heroValue}
                  </div>
                  {zn.heroLabel && (
                    <div style={{ fontSize: 19, fontWeight: 700, color: TOKENS.inkSecondary, marginTop: 6 }}>{zn.heroLabel}</div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: zn.heroValue ? 0 : 12 }}>
                {zItems.map((it, iIdx) => (
                  <div
                    key={iIdx}
                    style={{
                      padding: isMinimal ? '18px 20px' : '14px 18px',
                      borderRadius: 14,
                      background: isLit && iIdx === zItems.length - 1 ? TOKENS.emeraldSoft : isLit && iIdx === 0 ? TOKENS.amberSoft : 'rgba(255,255,255,0.035)',
                      border: `1.5px solid ${
                        isLit && iIdx === zItems.length - 1
                          ? TOKENS.emeraldBorder
                          : isLit && iIdx === 0
                          ? TOKENS.amberBorder
                          : 'rgba(255,255,255,0.07)'
                      }`,
                      fontSize: isMinimal ? 24 : 21,
                      fontWeight: 800,
                      color: isLit && iIdx === zItems.length - 1 ? TOKENS.emeraldMint : TOKENS.ink,
                      textAlign: isMinimal ? 'center' : 'left',
                      textWrap: 'balance' as any,
                    }}
                  >
                    {it}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 30. spotlight_window_tour — Framed Media Window + Blur Masks + focusBox-Centered Camera Zoom + Optional Side Callout Card
export const PrimitiveSpotlightWindowTour: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const activeClause = getActiveClauseIdx(scene, frame, fps);
  const focusSeq: Array<{
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    zoomScale?: number;
    tag?: string;
    stepClause?: number;
  }> = Array.isArray(d.focusSequence) ? d.focusSequence : [];
  const treeItems: Array<{ depth?: number; name: string; kind?: 'folder' | 'file'; focusStep?: number; sideTag?: string }> =
    Array.isArray(d.treeItems) ? d.treeItems : [];

  const zoomF = getBeatFrame(scene, d.focusClause ?? (focusSeq.length > 0 ? 0 : 1), fps, 0.35);
  const callout = d.callout;
  const calloutClauseIdx = d.calloutClause ?? Math.min(2, Math.max(1, scene.clauses.length - 1));
  const calloutF = getBeatFrame(scene, calloutClauseIdx, fps, 0.62);

  const enterP = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const focusP = settle(spring({ frame: frame - zoomF, fps, config: SPRING_SILKY }));
  const sideP = callout ? settle(spring({ frame: frame - calloutF, fps, config: SPRING_SNAPPY })) : 0;
  const calloutPal = tonePalette(callout?.tone || 'amber');

  const seqIdxAtClause = (c: number): number => {
    let idxAtC = 0;
    focusSeq.forEach((fs, idx) => {
      const scIdx = fs.stepClause ?? idx;
      if (c >= scIdx) idxAtC = idx;
    });
    return idxAtC;
  };
  const activeSeqIdx = seqIdxAtClause(activeClause);
  const curSeqItem = focusSeq[activeSeqIdx];
  const fallbackBox = d.focusBox || { xPct: 28, yPct: 34, wPct: 44, hPct: 22 };

  const smoothMetric = (getter: (item: (typeof focusSeq)[number]) => number, fallbackVal: number): number => {
    if (focusSeq.length === 0) return fallbackVal;
    if (focusSeq.length === 1) return getter(focusSeq[0]);
    const vals = focusSeq.map(getter);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    if (Math.abs(hi - lo) < 0.001) return lo;
    const norm = getSmoothClauseValue(scene, frame, fps, (c) => (vals[seqIdxAtClause(c)] - lo) / (hi - lo));
    return lo + norm * (hi - lo);
  };

  const focusBox = {
    xPct: smoothMetric((it) => it.xPct, Number(fallbackBox.xPct ?? 28)),
    yPct: smoothMetric((it) => it.yPct, Number(fallbackBox.yPct ?? 34)),
    wPct: smoothMetric((it) => it.wPct, Number(fallbackBox.wPct ?? 44)),
    hPct: smoothMetric((it) => it.hPct, Number(fallbackBox.hPct ?? 22)),
  };
  const inlineTag = curSeqItem?.tag || d.focusTag;
  const blurZones: Array<{ xPct: number; yPct: number; wPct: number; hPct: number }> = Array.isArray(d.blurZones)
    ? d.blurZones
    : [];
  const defaultZoom = Number(d.zoomScale ?? 1.14);
  const targetScale = smoothMetric((it) => Number(it.zoomScale ?? defaultZoom), defaultZoom);
  const curScale = interpolate(focusP, [0, 1], [1, targetScale]);

  // Zoom precisely around focusBox center with edge-safe clamping so focusBox never clips
  const originX = focusBox.xPct + focusBox.wPct / 2;
  const originY = focusBox.yPct + focusBox.hPct / 2;
  const scaledLeft = originX - (focusBox.wPct / 2) * curScale;
  const scaledRight = originX + (focusBox.wPct / 2) * curScale;
  const scaledTop = originY - (focusBox.hPct / 2) * curScale;
  const scaledBottom = originY + (focusBox.hPct / 2) * curScale;
  const nudgeX = scaledLeft < 2.5 ? 2.5 - scaledLeft : scaledRight > 97.5 ? 97.5 - scaledRight : 0;
  const nudgeY = scaledTop < 2.5 ? 2.5 - scaledTop : scaledBottom > 97.5 ? 97.5 - scaledBottom : 0;

  const pills: string[] = Array.isArray(d.pills) ? d.pills : [];

  if (d.mode === 'full_bleed_evidence' || d.fullBleed === true) {
    return (
      <SpotlightFullBleedEvidence
        {...{ scene, enterP, focusP, sideP, activeClause, focusBox, focusSeqLen: focusSeq.length, inlineTag, blurZones, curScale, originX, originY, nudgeX, nudgeY }}
      />
    );
  }
  if (d.mode === 'dual_phone_compare') {
    return <SpotlightDualPhoneCompare scene={scene} enterP={enterP} activeClause={activeClause} />;
  }

  const winWidth = callout ? 1080 : 1280;
  const winHeight = callout ? 590 : 640;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 38,
          opacity: enterP,
          transform: 'translateY(-16px)',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 20,
            transform: callout ? `translateX(${interpolate(sideP, [0, 1], [234, 0]).toFixed(2)}px)` : 'none',
          }}
        >
          <div
            style={{
              width: winWidth,
              height: winHeight,
              borderRadius: 18,
              overflow: 'hidden',
              background: '#141416',
              border: `1.5px solid ${TOKENS.border}`,
              boxShadow: '0 32px 80px rgba(0,0,0,0.62)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ height: 42, padding: '0 18px', background: '#222327', borderBottom: `1px solid ${TOKENS.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <span style={{ width: 11, height: 11, borderRadius: '50%', background: '#FF5F56' }} />
                <span style={{ width: 11, height: 11, borderRadius: '50%', background: '#FFBD2E' }} />
                <span style={{ width: 11, height: 11, borderRadius: '50%', background: '#27C93F' }} />
              </div>
              <span style={{ fontFamily: TOKENS.fontMono, fontSize: 17, fontWeight: 700, color: TOKENS.inkSecondary }}>
                {d.windowTitle || 'app.example.com'}
              </span>
              <span style={{ width: 36 }} />
            </div>

            <div
              style={{
                position: 'relative',
                flex: 1,
                overflow: 'hidden',
                transformOrigin: `${originX.toFixed(2)}% ${originY.toFixed(2)}%`,
                transform:
                  curScale === 1
                    ? 'none'
                    : `translate3d(${nudgeX.toFixed(2)}%, ${nudgeY.toFixed(2)}%, 0) scale(${curScale.toFixed(4)})`,
              }}
            >
              {d.videoFile ? (
                <PreviewSafeVideo src={safeStaticSrc(d.videoFile)} objectFit="cover" />
              ) : d.imageFile ? (
                <Img src={safeStaticSrc(d.imageFile)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : treeItems.length > 0 ? (
                <div style={{ width: '100%', height: '100%', padding: '26px 36px', background: '#1D1E22', display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {treeItems.map((ti, idx) => {
                    const isFocused = (ti.focusStep ?? idx) === Math.min(treeItems.length - 1, activeClause);
                    return (
                      <div
                        key={idx}
                        style={{
                          paddingLeft: (ti.depth ?? 0) * 32,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 14,
                        }}
                      >
                        <div
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 10,
                            padding: '6px 14px',
                            borderRadius: 10,
                            border: `2px solid ${isFocused ? TOKENS.amber : 'transparent'}`,
                            background: isFocused ? TOKENS.amberSoft : 'transparent',
                            fontFamily: TOKENS.fontMono,
                            fontSize: 22,
                            fontWeight: isFocused ? 800 : 600,
                            color: isFocused ? TOKENS.ink : TOKENS.inkSecondary,
                          }}
                        >
                          <StudioVectorIcon
                            name={ti.kind === 'file' ? 'file' : 'folder'}
                            color={isFocused ? TOKENS.amber : TOKENS.slateLight}
                            size={22}
                          />
                          <span>{ti.name}</span>
                        </div>
                        {isFocused && ti.sideTag && (
                          <span
                            style={{
                              padding: '4px 16px',
                              borderRadius: 999,
                              background: '#3F2C1B',
                              border: `1.5px solid ${TOKENS.amber}`,
                              color: TOKENS.ink,
                              fontSize: 18,
                              fontWeight: 800,
                            }}
                          >
                            {ti.sideTag}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, background: '#1C1C1F' }}>
                  <div style={{ fontSize: 54, fontWeight: 900, color: TOKENS.ink }}>{d.heroText || 'Core Feature Spotlight'}</div>
                  {d.subText && <div style={{ fontSize: 22, color: TOKENS.inkSecondary }}>{d.subText}</div>}
                </div>
              )}

              {blurZones.map((bz, idx) => (
                <div
                  key={idx}
                  style={{
                    position: 'absolute',
                    left: `${bz.xPct}%`,
                    top: `${bz.yPct}%`,
                    width: `${bz.wPct}%`,
                    height: `${bz.hPct}%`,
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                    background: 'rgba(18, 18, 20, 0.56)',
                    borderRadius: 8,
                  }}
                />
              ))}

              {treeItems.length === 0 && (
                <div
                  style={{
                    position: 'absolute',
                    left: `${focusBox.xPct}%`,
                    top: `${focusBox.yPct}%`,
                    width: `${focusBox.wPct}%`,
                    height: `${focusBox.hPct}%`,
                    border: `2.5px solid ${TOKENS.amber}`,
                    borderRadius: 14,
                    boxShadow: '0 0 32px rgba(254, 138, 0, 0.38)',
                    opacity: focusP,
                    pointerEvents: 'none',
                  }}
                >
                  {inlineTag && (
                    <span
                      style={{
                        position: 'absolute',
                        left: 'calc(100% + 12px)',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        padding: '4px 14px',
                        borderRadius: 999,
                        background: '#3F2C1B',
                        border: `1.5px solid ${TOKENS.amber}`,
                        color: TOKENS.ink,
                        fontSize: 16,
                        fontWeight: 800,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {inlineTag}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {d.footnote && (
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 19, color: TOKENS.inkSecondary }}>
              {d.footnote}
            </div>
          )}

          {pills.length > 0 && (
            <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', justifyContent: 'center' }}>
              {pills.map((pl, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '10px 28px',
                    borderRadius: 999,
                    background: idx === pills.length - 1 ? '#2E261C' : TOKENS.card,
                    border: `1.5px solid ${idx === pills.length - 1 ? TOKENS.amber : TOKENS.border}`,
                    fontSize: 22,
                    fontWeight: 800,
                    color: TOKENS.ink,
                  }}
                >
                  {pl}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Integrated Non-Overlapping Side Forensic Callout Card (absorbing live_web_showcase capability) */}
        {callout && (
          <div
            style={{
              width: 430,
              background: TOKENS.card,
              border: `1.5px solid ${calloutPal.border}`,
              borderTop: `4px solid ${calloutPal.fg}`,
              borderRadius: 18,
              padding: '28px 30px',
              boxShadow: '0 26px 60px rgba(0,0,0,0.52)',
              opacity: sideP,
              transform: `translateX(${interpolate(sideP, [0, 1], [30, 0]).toFixed(2)}px)`,
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            {callout.badge && (
              <div style={{ alignSelf: 'flex-start', padding: '4px 14px', borderRadius: 999, background: calloutPal.bg, border: `1px solid ${calloutPal.border}`, color: calloutPal.fg, fontFamily: TOKENS.fontMono, fontSize: 16, fontWeight: 800 }}>
                {callout.badge}
              </div>
            )}
            <div style={{ fontSize: 28, fontWeight: 800, color: TOKENS.ink, lineHeight: 1.3 }}>{callout.title}</div>
            {callout.bigMetric && (
              <div style={{ fontFamily: TOKENS.fontMono, fontSize: 50, fontWeight: 900, color: calloutPal.fg, lineHeight: 1.08 }}>
                {formatRollingMetric(String(callout.bigMetric), sideP)}
              </div>
            )}
            {callout.note && (
              <div style={{ fontSize: 19, color: TOKENS.inkSecondary, lineHeight: 1.45 }}>{callout.note}</div>
            )}
            {Array.isArray(callout.items) && callout.items.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                {callout.items.map((ci: string, idx: number) => (
                  <div key={idx} style={{ fontSize: 18, fontWeight: 700, color: TOKENS.ink, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ color: calloutPal.fg }}>•</span>
                    <span>{ci}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};
