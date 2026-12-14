import React from 'react';
import { AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { SPRING_SILKY, TOKENS, settle, tonePalette } from '../theme/tokens';
import { formatRollingMetric, safeStaticSrc } from '../core/motion';
import { PreviewSafeVideo } from '../core/PreviewSafeVideo';
import type { StudioScene } from '../core/types';

interface SpotlightExtendedProps {
  scene: StudioScene;
  enterP: number;
  focusP: number;
  sideP: number;
  activeClause: number;
  focusBox: { xPct: number; yPct: number; wPct: number; hPct: number };
  focusSeqLen: number;
  inlineTag?: string;
  blurZones: Array<{ xPct: number; yPct: number; wPct: number; hPct: number }>;
  curScale: number;
  originX: number;
  originY: number;
  nudgeX: number;
  nudgeY: number;
}

export const SpotlightFullBleedEvidence: React.FC<SpotlightExtendedProps> = ({
  scene,
  enterP,
  focusP,
  sideP,
  focusBox,
  focusSeqLen,
  inlineTag,
  blurZones,
  curScale,
  originX,
  originY,
  nudgeX,
  nudgeY,
}) => {
  const d = scene.data || {};
  const callout = d.callout;
  const calloutPal = tonePalette(callout?.tone || 'amber');
  const fitMode: 'cover' | 'contain' = d.objectFit === 'contain' ? 'contain' : 'cover';
  const tagOnLeft = focusBox.xPct + focusBox.wPct > 72;

  return (
    <AbsoluteFill data-full-bleed="true" style={{ background: '#121214', overflow: 'hidden', opacity: enterP }}>
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          transformOrigin: `${originX.toFixed(2)}% ${originY.toFixed(2)}%`,
          transform:
            curScale === 1
              ? 'none'
              : `translate3d(${nudgeX.toFixed(2)}%, ${nudgeY.toFixed(2)}%, 0) scale(${curScale.toFixed(4)})`,
        }}
      >
        {d.videoFile ? (
          <PreviewSafeVideo src={safeStaticSrc(d.videoFile)} objectFit={fitMode} background="#121214" />
        ) : d.imageFile ? (
          <Img src={safeStaticSrc(d.imageFile)} style={{ width: '100%', height: '100%', objectFit: fitMode }} />
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, background: '#1C1C1F' }}>
            <div style={{ fontSize: 58, fontWeight: 900, color: TOKENS.ink }}>{d.heroText || 'Full-Bleed Evidence'}</div>
            {d.subText && <div style={{ fontSize: 24, color: TOKENS.inkSecondary }}>{d.subText}</div>}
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
              backdropFilter: 'blur(14px)',
              WebkitBackdropFilter: 'blur(14px)',
              background: 'rgba(14, 14, 16, 0.62)',
            }}
          />
        ))}

        {(d.focusBox || focusSeqLen > 0) && (
          <div
            style={{
              position: 'absolute',
              left: `${focusBox.xPct}%`,
              top: `${focusBox.yPct}%`,
              width: `${focusBox.wPct}%`,
              height: `${focusBox.hPct}%`,
              border: `3px solid ${TOKENS.amber}`,
              borderRadius: 14,
              boxShadow: '0 0 40px rgba(254, 138, 0, 0.44)',
              opacity: focusP,
              pointerEvents: 'none',
            }}
          >
            {inlineTag && (
              <span
                style={{
                  position: 'absolute',
                  ...(tagOnLeft
                    ? { left: 14, top: -42 }
                    : { left: 'calc(100% + 14px)', top: '50%', transform: 'translateY(-50%)' }),
                  padding: '6px 16px',
                  borderRadius: 999,
                  background: 'rgba(38, 26, 14, 0.92)',
                  border: `1.5px solid ${TOKENS.amber}`,
                  color: TOKENS.ink,
                  fontFamily: TOKENS.fontMono,
                  fontSize: 18,
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                }}
              >
                {inlineTag}
              </span>
            )}
          </div>
        )}
      </div>

      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: 'radial-gradient(ellipse at center, transparent 58%, rgba(12, 12, 14, 0.42) 100%)',
          pointerEvents: 'none',
        }}
      />

      {(d.footnote || d.windowTitle) && (
        <div
          style={{
            position: 'absolute',
            top: 26,
            right: 40,
            padding: '7px 18px',
            borderRadius: 999,
            background: 'rgba(20, 20, 22, 0.78)',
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
          {d.footnote || d.windowTitle}
        </div>
      )}

      {callout && (
        <div
          style={{
            position: 'absolute',
            right: 48,
            top: '48%',
            width: 410,
            background: 'rgba(30, 30, 34, 0.90)',
            border: `2px solid ${calloutPal.border}`,
            borderTop: `4px solid ${calloutPal.fg}`,
            borderRadius: 18,
            padding: '24px 28px',
            boxShadow: '0 26px 60px rgba(0,0,0,0.62)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            opacity: sideP,
            transform: `translate3d(${interpolate(sideP, [0, 1], [36, 0]).toFixed(2)}px, -50%, 0)`,
            zIndex: 22,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {callout.badge && (
            <div style={{ alignSelf: 'flex-start', padding: '4px 14px', borderRadius: 999, background: calloutPal.bg, border: `1px solid ${calloutPal.border}`, color: calloutPal.fg, fontFamily: TOKENS.fontMono, fontSize: 16, fontWeight: 800 }}>
              {callout.badge}
            </div>
          )}
          <div style={{ fontSize: 28, fontWeight: 800, color: TOKENS.ink, lineHeight: 1.28 }}>{callout.title}</div>
          {callout.bigMetric && (
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 52, fontWeight: 900, color: calloutPal.fg, lineHeight: 1.06 }}>
              {formatRollingMetric(String(callout.bigMetric), sideP)}
            </div>
          )}
          {callout.note && (
            <div style={{ fontSize: 19, color: TOKENS.inkSecondary, lineHeight: 1.42 }}>{callout.note}</div>
          )}
          {Array.isArray(callout.items) && callout.items.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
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
    </AbsoluteFill>
  );
};

export const SpotlightDualPhoneCompare: React.FC<{
  scene: StudioScene;
  enterP: number;
  activeClause: number;
}> = ({ scene, enterP, activeClause }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const leftPal = tonePalette(d.leftTone || 'coral');
  const rightPal = tonePalette(d.rightTone || 'emerald');
  const explicitFocus = Array.isArray(d.clauseFocus) && d.clauseFocus.length > 0 ? d.clauseFocus : null;
  const rawFocus = explicitFocus
    ? explicitFocus[Math.min(activeClause, explicitFocus.length - 1)]
    : -1;
  const focusIdx = typeof rawFocus === 'number' ? rawFocus : -1;
  const leftFocus = focusIdx === -1 ? 1 : focusIdx === 0 ? 1 : 0.44;
  const rightFocus = focusIdx === -1 ? 1 : focusIdx === 1 ? 1 : 0.44;
  const leftScale = focusIdx === 0 ? 1.035 : 1;
  const rightScale = focusIdx === 1 ? 1.035 : 1;
  const leftEnter = settle(spring({ frame: frame - 3, fps, config: SPRING_SILKY }));
  const rightEnter = settle(spring({ frame: frame - 10, fps, config: SPRING_SILKY }));

  const renderPhone = (
    imgSrc: string | undefined,
    label: string | undefined,
    tag: string | undefined,
    pal: ReturnType<typeof tonePalette>,
    focusOpacity: number,
    focusScale: number,
    slideP: number,
    fromX: number
  ) => (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 14,
        opacity: slideP * focusOpacity,
        transform: `translate3d(${interpolate(slideP, [0, 1], [fromX, 0]).toFixed(2)}px, 0, 0) scale(${focusScale.toFixed(4)})`,
      }}
    >
      {(label || tag) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {label && <span style={{ fontSize: 28, fontWeight: 800, color: TOKENS.ink }}>{label}</span>}
          {tag && (
            <span
              style={{
                padding: '4px 14px',
                borderRadius: 999,
                background: pal.bg,
                border: `1.5px solid ${pal.border}`,
                color: pal.fg,
                fontFamily: TOKENS.fontMono,
                fontSize: 16,
                fontWeight: 800,
              }}
            >
              {tag}
            </span>
          )}
        </div>
      )}
      <div
        style={{
          width: 334,
          height: 680,
          borderRadius: 42,
          padding: 9,
          background: '#111214',
          border: `2.5px solid ${focusOpacity > 0.8 ? pal.border : TOKENS.border}`,
          boxShadow: focusOpacity > 0.8 ? `0 28px 68px rgba(0,0,0,0.62), 0 0 36px ${pal.bg}` : '0 22px 54px rgba(0,0,0,0.52)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div style={{ width: '100%', height: '100%', borderRadius: 33, overflow: 'hidden', background: '#1A1B1E' }}>
          {imgSrc ? (
            <Img src={safeStaticSrc(imgSrc)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: TOKENS.inkMuted, fontFamily: TOKENS.fontMono, fontSize: 20 }}>
              Mobile UI
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, transform: 'translateY(28px)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 56 }}>
          {renderPhone(d.imageFile, d.leftLabel, d.leftTag, leftPal, leftFocus, leftScale, leftEnter, -32)}
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: '50%',
              background: TOKENS.card,
              border: `2px solid ${TOKENS.amberBorder}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: TOKENS.fontMono,
              fontSize: 24,
              fontWeight: 900,
              color: TOKENS.amber,
              boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
              opacity: enterP,
            }}
          >
            {d.vsLabel || 'VS'}
          </div>
          {renderPhone(d.secondaryImageFile, d.rightLabel, d.rightTag, rightPal, rightFocus, rightScale, rightEnter, 32)}
        </div>
        {/* Top-left subtle dark scrim so the global Chapter HUD stays crisp on bright full-bleed screenshots */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: 820,
          height: 124,
          background:
            'radial-gradient(ellipse at 0% 0%, rgba(12, 12, 14, 0.84) 0%, rgba(12, 12, 14, 0.58) 52%, rgba(12, 12, 14, 0) 82%)',
          pointerEvents: 'none',
          zIndex: 15,
        }}
      />

      {d.footnote && (
          <div style={{ fontFamily: TOKENS.fontMono, fontSize: 19, color: TOKENS.inkSecondary }}>
            {d.footnote}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};
