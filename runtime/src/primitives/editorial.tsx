import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { SPRING_PUZZLE, SPRING_SILKY, SPRING_SNAPPY, TOKENS, settle, tonePalette } from '../theme/tokens';
import { FocusTarget, resolveFocusedTarget, getSmoothClauseValue, getBeatFrame, safeStaticSrc } from '../core/motion';
import type { StudioScene } from '../core/types';
import { SynergyPuzzleExtendedModes } from './extendedModes';

// 1. chapter_card — High-Whitespace Editorial Chapter / Punch Card (85% Whitespace + Hero Underline Mode)
export const PrimitiveChapterCard: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const accent = tonePalette(d.tone || 'emerald').fg;
  const pills: string[] = Array.isArray(d.pills) ? d.pills : [];

  const bar = spring({ frame, fps, config: SPRING_SNAPPY });
  const t1 = spring({ frame: frame - 4, fps, config: SPRING_SNAPPY });
  const t2 = spring({ frame: frame - getBeatFrame(scene, 1, fps, 0.35), fps, config: SPRING_SNAPPY });
  const pEnter = spring({ frame: frame - getBeatFrame(scene, Math.min(2, scene.clauses.length - 1), fps, 0.55), fps, config: SPRING_SNAPPY });

  if (d.mode === 'flash_stamp') {
    const stampPal = tonePalette(d.tone || 'amber');
    const slam = settle(spring({ frame, fps, config: { damping: 18, stiffness: 280, mass: 0.65 } }));
    const barW = interpolate(frame, [2, 16], [0, 100], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.out(Easing.cubic),
    });
    const chapterNumMatch = String(d.eyebrow || '').match(/\b(\d{1,2})\b/);
    const watermarkNum = chapterNumMatch ? chapterNumMatch[1].padStart(2, '0') : '';
    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 140px' }}>
        {watermarkNum && (
          <div
            style={{
              position: 'absolute',
              fontFamily: TOKENS.fontMono,
              fontSize: 340,
              fontWeight: 900,
              color: stampPal.fg,
              opacity: 0.065 * slam,
              letterSpacing: '-0.06em',
              userSelect: 'none',
              transform: `scale(${interpolate(slam, [0, 1], [1.14, 1]).toFixed(4)})`,
            }}
          >
            {watermarkNum}
          </div>
        )}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 18,
            maxWidth: 1380,
            opacity: slam,
            transform: `scale(${interpolate(slam, [0, 1], [0.92, 1]).toFixed(4)}) translateY(-10px)`,
          }}
        >
          {d.eyebrow && (
            <div
              style={{
                padding: '7px 22px',
                borderRadius: 999,
                background: stampPal.bg,
                border: `1.5px solid ${stampPal.border}`,
                fontFamily: TOKENS.fontMono,
                fontSize: 20,
                fontWeight: 800,
                color: stampPal.fg,
                letterSpacing: '0.08em',
              }}
            >
              {d.eyebrow}
            </div>
          )}
          <div
            style={{
              fontSize: 82,
              fontWeight: 900,
              color: TOKENS.ink,
              lineHeight: 1.12,
              letterSpacing: '-0.025em',
              textAlign: 'center',
            }}
          >
            {d.headline || scene.clauses[0]?.displayText || ''}
          </div>
          <div
            style={{
              width: 320,
              height: 6,
              borderRadius: 999,
              background: 'rgba(255,255,255,0.08)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${barW.toFixed(2)}%`,
                height: '100%',
                background: stampPal.fg,
                borderRadius: 999,
              }}
            />
          </div>
          {d.subheadline && (
            <div
              style={{
                fontSize: 32,
                fontWeight: 700,
                color: TOKENS.inkSecondary,
                textAlign: 'center',
                marginTop: 4,
              }}
            >
              {d.subheadline}
            </div>
          )}
          {pills.length > 0 && (
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', justifyContent: 'center', marginTop: 6 }}>
              {pills.map((p, i) => (
                <span
                  key={i}
                  style={{
                    padding: '7px 18px',
                    borderRadius: 999,
                    background: TOKENS.card,
                    border: `1px solid ${i === 0 ? stampPal.border : TOKENS.border}`,
                    color: i === 0 ? stampPal.fg : TOKENS.ink,
                    fontFamily: TOKENS.fontMono,
                    fontSize: 19,
                    fontWeight: 700,
                  }}
                >
                  {p}
                </span>
              ))}
            </div>
          )}
        </div>
      </AbsoluteFill>
    );
  }

  if (d.heroUnderlineMode) {
    const heroPal = tonePalette(d.tone || 'amber');
    const targetPct = Number(d.underlineWidthPct ?? 76);
    const subP = scene.clauses.length > 1 ? t2 : t1;
    const underlinePct = interpolate(frame, [3, 28], [0, targetPct], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.out(Easing.cubic),
    });
    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 28, transform: 'translateY(-12px)' }}>
          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: t1, transform: `scale(${interpolate(t1, [0, 1], [0.92, 1])})` }}>
            <div
              style={{
                fontFamily: TOKENS.fontMono,
                fontSize: 112,
                fontWeight: 800,
                color: TOKENS.ink,
                letterSpacing: '-0.02em',
                lineHeight: 1.1,
                textAlign: 'center',
              }}
            >
              {d.headline || 'grill-me'}
            </div>
            <div
              style={{
                marginTop: 14,
                height: 10,
                width: `${underlinePct.toFixed(2)}%`,
                background: heroPal.fg,
                borderRadius: 999,
              }}
            />
          </div>
          {d.subheadline && (
            <div
              style={{
                fontSize: 38,
                fontWeight: 700,
                color: TOKENS.inkSecondary,
                opacity: subP,
                transform: `translateY(${interpolate(subP, [0, 1], [14, 0])}px)`,
              }}
            >
              {d.subheadline}
            </div>
          )}
          {pills.length > 0 && (
            <div style={{ display: 'flex', gap: 20, marginTop: 8, opacity: pEnter, transform: `translateY(${interpolate(pEnter, [0, 1], [16, 0])}px)` }}>
              {pills.map((p, i) => (
                <span
                  key={i}
                  style={{
                    padding: '12px 26px',
                    borderRadius: 14,
                    background: i === 0 ? heroPal.bg : TOKENS.card,
                    border: `1.5px solid ${i === 0 ? heroPal.border : TOKENS.border}`,
                    color: i === 0 ? heroPal.fg : TOKENS.ink,
                    fontFamily: TOKENS.fontMono,
                    fontSize: 26,
                    fontWeight: 800,
                  }}
                >
                  {p}
                </span>
              ))}
            </div>
          )}
        </div>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 160px' }}>
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 30, maxWidth: 1280, transform: 'translateY(-24px)' }}>
        <div
          style={{
            width: 6,
            borderRadius: 999,
            background: TOKENS.amber,
            transform: `scaleY(${bar})`,
            transformOrigin: 'top',
            flexShrink: 0,
          }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {d.eyebrow && (
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 21, fontWeight: 700, color: TOKENS.amber, letterSpacing: '0.05em', opacity: t1 }}>
              {d.eyebrow}
            </div>
          )}
          <div
            style={{
              fontSize: 70,
              fontWeight: 800,
              color: TOKENS.ink,
              lineHeight: 1.2,
              letterSpacing: '-0.02em',
              opacity: t1,
              transform: `translateX(${interpolate(t1, [0, 1], [20, 0])}px)`,
            }}
          >
            {d.headline || scene.clauses[0]?.displayText || ''}
          </div>
          {d.subheadline && (
            <div
              style={{
                fontSize: 56,
                fontWeight: 800,
                color: accent,
                lineHeight: 1.24,
                letterSpacing: '-0.015em',
                opacity: scene.clauses.length > 1 ? t2 : t1,
                transform: `translateX(${interpolate(scene.clauses.length > 1 ? t2 : t1, [0, 1], [18, 0])}px)`,
              }}
            >
              {d.subheadline}
            </div>
          )}
          {pills.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 10 }}>
              {pills.map((p, i) => {
                const pillStart = getBeatFrame(scene, Math.min(2, scene.clauses.length - 1), fps, 0.52) + i * 6;
                const pillP = settle(spring({ frame: frame - pillStart, fps, config: SPRING_SILKY }));
                const isAccentPill = i === 0 || i === pills.length - 1;
                return (
                  <span
                    key={i}
                    style={{
                      padding: '9px 20px',
                      borderRadius: 999,
                      background: i === pills.length - 1 ? TOKENS.amberSoft : TOKENS.card,
                      border: `1px solid ${isAccentPill ? TOKENS.amberBorder : TOKENS.border}`,
                      color: i === pills.length - 1 ? TOKENS.amber : TOKENS.ink,
                      fontFamily: TOKENS.fontMono,
                      fontSize: 20,
                      fontWeight: 600,
                      opacity: pillP,
                      transform: pillP === 1 ? 'none' : `translate3d(0, ${interpolate(pillP, [0, 1], [14, 0]).toFixed(2)}px, 0)`,
                    }}
                  >
                    {p}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 2. persona_quote — Centered Avatar Intro -> Silky Left Glide + Breathing Halo + Quote Underline
export const PrimitivePersonaQuote: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const badges: string[] = Array.isArray(d.badges) ? d.badges : [];
  const beat2 = getBeatFrame(scene, 1, fps, 0.34);
  const beat3 = getBeatFrame(scene, Math.min(2, scene.clauses.length - 1), fps, 0.62);

  const avEnter = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const quoteEnter = settle(spring({ frame: frame - beat2, fps, config: SPRING_SILKY }));
  const avatarCenterOffset = d.quote ? interpolate(quoteEnter, [0, 1], [230, 0]) : 0;
  const underlineP = interpolate(frame, [beat3 - 2, beat3 + 24], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const quoteEmphasis = getSmoothClauseValue(scene, frame, fps, (c) => (c >= Math.min(2, scene.clauses.length - 1) ? 1 : 0));
  const haloPulse = 0.5 + 0.5 * Math.sin(frame / 14);

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 160px' }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 56,
          transform: 'translateY(-24px)',
        }}
      >
        {/* Circular Avatar Badge (Starts near center on Clause 0, glides left cleanly as Quote unfolds!) */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
            opacity: avEnter,
            transform:
              avEnter === 1 && avatarCenterOffset === 0
                ? 'none'
                : `translate3d(${avatarCenterOffset.toFixed(2)}px, 0, 0) scale(${interpolate(avEnter, [0, 1], [0.88, 1]).toFixed(4)})`,
          }}
        >
          <div style={{ position: 'relative', width: 184, height: 184, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div
              style={{
                position: 'absolute',
                inset: -8,
                borderRadius: '50%',
                border: `1.5px solid rgba(245, 158, 11, ${0.22 + haloPulse * 0.28})`,
                transform: `scale(${1 + haloPulse * 0.045})`,
              }}
            />
            <div
              style={{
                width: 176,
                height: 176,
                borderRadius: '50%',
                background: 'linear-gradient(145deg, #343438, #222225)',
                border: `3px solid ${TOKENS.amber}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                boxShadow: `0 20px 50px rgba(0,0,0,0.48), 0 0 ${18 + haloPulse * 14}px rgba(245, 158, 11, 0.22)`,
              }}
            >
              {d.avatarFile ? (
                <Img
                  src={safeStaticSrc(d.avatarFile)}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    transform: `scale(${1 + Math.sin(frame / 45) * 0.03})`,
                  }}
                />
              ) : (
                <span style={{ fontFamily: TOKENS.fontMono, fontSize: 58, fontWeight: 800, color: TOKENS.amber }}>
                  {(d.avatarMonogram || d.name || 'AI').slice(0, 2).toUpperCase()}
                </span>
              )}
            </div>
          </div>
          <div style={{ fontSize: 30, fontWeight: 800, color: TOKENS.ink }}>{d.name || 'Creator'}</div>
          {d.role && (
            <div
              style={{
                padding: '5px 16px',
                borderRadius: 999,
                background: TOKENS.card,
                border: `1px solid ${TOKENS.border}`,
                fontSize: 18,
                color: TOKENS.inkSecondary,
              }}
            >
              {d.role}
            </div>
          )}
        </div>

        {/* Right Progressive Pills + Quote Card */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
            maxWidth: 800,
            opacity: quoteEnter,
            transform: quoteEnter === 1 ? 'none' : `translate3d(${interpolate(quoteEnter, [0, 1], [28, 0]).toFixed(2)}px, 0, 0)`,
          }}
        >
          {badges.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {badges.map((b, idx) => {
                const p = settle(spring({ frame: frame - (beat2 + idx * 5), fps, config: SPRING_SILKY }));
                const focusW = getSmoothClauseValue(scene, frame, fps, (c) => (c === idx + 1 ? 1 : 0));
                return (
                  <div
                    key={idx}
                    style={{
                      padding: '10px 20px',
                      borderRadius: 12,
                      background: focusW > 0.3 ? `rgba(245, 158, 11, ${(0.05 + 0.1 * focusW).toFixed(3)})` : TOKENS.card,
                      border: `1.5px solid ${focusW > 0.4 ? TOKENS.amberBorder : TOKENS.border}`,
                      fontSize: 22,
                      fontWeight: 700,
                      color: focusW > 0.5 ? TOKENS.amber : TOKENS.ink,
                      opacity: p,
                      transform: p === 1 ? 'none' : `translate3d(${interpolate(p, [0, 1], [16, 0]).toFixed(2)}px, 0, 0)`,
                    }}
                  >
                    {b}
                  </div>
                );
              })}
            </div>
          )}

          {d.quote && (
            <div
              style={{
                position: 'relative',
                overflow: 'hidden',
                background: TOKENS.card,
                border: `1.5px solid ${quoteEmphasis > 0.5 ? TOKENS.amber : TOKENS.amberBorder}`,
                borderRadius: 18,
                padding: '30px 34px',
                transform: quoteEmphasis === 0 ? 'none' : `translate3d(0, ${(-4 * quoteEmphasis).toFixed(2)}px, 0)`,
                boxShadow: `0 24px 56px rgba(0,0,0,0.46), 0 0 ${Math.round(28 * quoteEmphasis)}px rgba(245, 158, 11, ${(0.15 * quoteEmphasis).toFixed(3)})`,
              }}
            >
              <div style={{ fontFamily: TOKENS.fontMono, fontSize: 46, lineHeight: 0.8, color: TOKENS.amber, marginBottom: 10 }}>
                “
              </div>
              <div style={{ fontSize: 36, fontWeight: 700, color: TOKENS.ink, lineHeight: 1.44 }}>
                {d.quote}
              </div>
              <div
                style={{
                  marginTop: 16,
                  height: 4,
                  width: `${Math.round(underlineP * 100)}%`,
                  background: `linear-gradient(90deg, ${TOKENS.amber}, ${TOKENS.emerald})`,
                  borderRadius: 999,
                }}
              />
              {d.source && (
                <div style={{ fontFamily: TOKENS.fontMono, fontSize: 18, color: TOKENS.inkMuted, marginTop: 12 }}>
                  — {d.source}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 10. evidence_clip — Warm Paper Document + Smart Beat-Aligned Smooth Excerpt Highlighter
export const PrimitiveEvidenceClip: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const excerpts: Array<{ text: string; highlight?: boolean }> = Array.isArray(d.excerpts) ? d.excerpts : [];
  const customFocus: FocusTarget[] | undefined = d.clauseFocus;
  const numClauses = Math.max(1, scene.clauses.length);
  const hasTitleIntroBeat = !customFocus && numClauses === excerpts.length + 1 && excerpts.length >= 2;

  const cardEnter = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const titleFocusW = hasTitleIntroBeat
    ? getSmoothClauseValue(scene, frame, fps, (c) => (c === 0 ? 1 : 0))
    : 0;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          width: 1180,
          background: TOKENS.paper,
          color: TOKENS.paperInk,
          borderRadius: 18,
          padding: '38px 48px',
          boxShadow: '0 32px 76px rgba(0,0,0,0.54)',
          opacity: cardEnter,
          transform: cardEnter === 1 ? 'translateY(-22px)' : `translateY(${interpolate(cardEnter, [0, 1], [26, -22]).toFixed(2)}px)`,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(0,0,0,0.12)', paddingBottom: 16, marginBottom: 22 }}>
          <span style={{ fontFamily: TOKENS.fontMono, fontSize: 18, fontWeight: 800, color: '#B45309', letterSpacing: '0.05em' }}>
            {d.docType || 'PRIMARY EVIDENCE'}
          </span>
          <span style={{ fontFamily: TOKENS.fontMono, fontSize: 18, color: '#52525B' }}>{d.docMeta || ''}</span>
        </div>
        <div
          style={{
            fontSize: 40,
            fontWeight: 800,
            color: '#111113',
            marginBottom: 22,
            lineHeight: 1.28,
            borderLeft: hasTitleIntroBeat ? `5px solid rgba(254, 138, 0, ${titleFocusW.toFixed(3)})` : 'none',
            paddingLeft: hasTitleIntroBeat ? 16 : 0,
          }}
        >
          {d.docTitle || ''}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {excerpts.map((ex, i) => {
            let firstClauseIdx = -1;
            for (let c = 0; c < numClauses; c++) {
              const t = resolveFocusedTarget(c, numClauses, excerpts.length, customFocus);
              if (t === i || t === 'all') {
                firstClauseIdx = c;
                break;
              }
            }
            const startF =
              firstClauseIdx < 0
                ? Number.POSITIVE_INFINITY
                : firstClauseIdx === 0
                  ? 4
                  : getBeatFrame(scene, firstClauseIdx, fps, i / Math.max(1, excerpts.length));
            const appearP = settle(spring({ frame: frame - i * 5, fps, config: SPRING_SILKY }));
            const hiSweep =
              firstClauseIdx < 0
                ? 0
                : interpolate(frame, [startF, startF + 20], [0, 1], {
                    extrapolateLeft: 'clamp',
                    extrapolateRight: 'clamp',
                    easing: Easing.out(Easing.cubic),
                  });

            const hasReachedW =
              firstClauseIdx < 0
                ? 0
                : getSmoothClauseValue(scene, frame, fps, (c) => (c >= firstClauseIdx ? 1 : 0));
            const rawFocusW = getSmoothClauseValue(scene, frame, fps, (c) => {
              const t = resolveFocusedTarget(c, numClauses, excerpts.length, customFocus);
              return t === 'all' || t === i ? 1 : 0;
            });
            const pinnedW = ex.highlight ? 0.45 * hasReachedW : 0;
            const focusW = Math.max(pinnedW, rawFocusW);
            const visW = getSmoothClauseValue(scene, frame, fps, (c) => {
              const t = resolveFocusedTarget(c, numClauses, excerpts.length, customFocus);
              if (t === 'all' || t === i) return 1;
              if (ex.highlight && firstClauseIdx >= 0 && c >= firstClauseIdx) return 0.9;
              if (t === 'overview') return 0.78;
              if (typeof t === 'number' && i < t) return 0.54;
              return 0.36;
            });
            const slideX = 8 * rawFocusW;

            return (
              <div
                key={i}
                style={{
                  fontSize: 25,
                  lineHeight: 1.55,
                  color: focusW > 0.5 ? '#111113' : '#3F3F46',
                  fontWeight: focusW > 0.5 ? 700 : 500,
                  background:
                    focusW > 0.02
                      ? `linear-gradient(90deg, rgba(254, 138, 0, ${(0.32 * focusW).toFixed(3)}) ${(hiSweep * 100).toFixed(1)}%, rgba(0,0,0,0.02) ${(hiSweep * 100).toFixed(1)}%)`
                      : 'transparent',
                  borderLeft: `4px solid rgba(254, 138, 0, ${focusW.toFixed(3)})`,
                  padding: '8px 14px',
                  borderRadius: 8,
                  opacity: appearP * visW,
                  transform: slideX < 0.05 ? 'none' : `translate3d(${slideX.toFixed(2)}px, 0, 0)`,
                }}
              >
                {ex.text || ''}
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 23. before_after_transformer — Universal Bad-Approach Strikethrough -> Emerald Good-Strategy + Live Bottom Outcome Compression
export const PrimitiveBeforeAfterTransformer: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const beat2 = getBeatFrame(scene, d.transformClause ?? 1, fps, 0.36);
  const beat3 = getBeatFrame(scene, d.compressClause ?? Math.min(2, scene.clauses.length - 1), fps, 0.66);

  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const p2 = settle(spring({ frame: frame - beat2, fps, config: SPRING_SNAPPY }));
  const p3 = settle(spring({ frame: frame - beat3, fps, config: SPRING_SNAPPY }));
  const isTransformed = frame >= beat2 - 2;
  const isCompressed = frame >= beat3 - 2;

  const beforeItems: string[] = Array.isArray(d.beforeItems)
    ? d.beforeItems
    : ['原始雜訊紀錄 #01 · 未分類請求', '系統例行通知 #02 · 低優先級', '關鍵商業變更 #03 · 需人工決策', '重複狀態回報 #04 · 自動歸檔', '外部合作提案 #05 · 待回覆確認'];
  const afterItems: Array<{ text: string; badge?: string }> = Array.isArray(d.afterItems)
    ? d.afterItems
    : [
        { text: '關鍵商業變更 · 已提取風險摘要', badge: '優先決策' },
        { text: '外部合作提案 · 已生成回覆草案', badge: '一鍵審核' },
      ];

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ width: 1440, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 26, transform: 'translateY(-14px)', opacity: p1 }}>
        {d.subjectBadge && (
          <div style={{ padding: '8px 28px', borderRadius: 999, background: TOKENS.card, border: `1.5px solid ${TOKENS.border}`, fontSize: 25, fontWeight: 800, color: TOKENS.ink }}>
            {d.subjectBadge}
          </div>
        )}

        <div style={{ width: '100%', display: 'grid', gridTemplateColumns: isTransformed ? '440px 1fr' : '1fr', gap: 26, alignItems: 'stretch' }}>
          <div
            style={{
              background: '#2C2C2E',
              border: `1.5px solid ${isTransformed ? TOKENS.border : TOKENS.coralBorder}`,
              borderRadius: 18,
              padding: '22px 28px',
              opacity: isTransformed ? 0.55 : 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              gap: 10,
            }}
          >
            <span style={{ fontSize: 18, fontWeight: 800, color: TOKENS.inkMuted }}>
              {d.beforeLabel || '反面做法 · 模糊表層操作'}
            </span>
            <div style={{ fontSize: 26, fontWeight: 700, color: isTransformed ? TOKENS.inkMuted : TOKENS.ink, textDecoration: isTransformed ? 'line-through' : 'none' }}>
              {d.beforeText || '只交代機械步驟，缺乏結果標準'}
            </div>
          </div>

          {isTransformed && (
            <div
              style={{
                background: TOKENS.emerald,
                border: `2px solid ${TOKENS.emeraldMint}`,
                borderRadius: 18,
                padding: '22px 30px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                gap: 8,
                opacity: p2,
                transform: `translateX(${interpolate(p2, [0, 1], [28, 0])}px)`,
                boxShadow: '0 20px 50px rgba(19, 159, 107, 0.28)',
              }}
            >
              <span style={{ fontSize: 18, fontWeight: 900, color: '#071E15' }}>
                ✓ {d.afterLabel || '正面解法 · 明確目標與驗收結果'}
              </span>
              <div style={{ fontSize: 26, fontWeight: 800, color: TOKENS.ink, lineHeight: 1.4 }}>
                {d.afterText || '鎖定最終交付指標，過濾低價值雜訊並直接產出可執行結果'}
              </div>
            </div>
          )}
        </div>

        <div
          style={{
            width: '100%',
            background: TOKENS.card,
            border: `1.5px solid ${isCompressed ? TOKENS.emeraldBorder : TOKENS.border}`,
            borderRadius: 20,
            padding: '24px 32px',
            boxShadow: '0 24px 60px rgba(0,0,0,0.42)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <span style={{ fontSize: 24, fontWeight: 800, color: TOKENS.ink }}>
              {d.outcomeTitle || '輸出結果對比'}
            </span>
            <span
              style={{
                fontFamily: TOKENS.fontMono,
                fontSize: 24,
                fontWeight: 900,
                color: isCompressed ? TOKENS.emeraldMint : TOKENS.inkSecondary,
              }}
            >
              {isCompressed ? d.afterMetric || '2 項高價值結論' : d.beforeMetric || '128 項未過濾雜訊'}
            </span>
          </div>

          {!isCompressed ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {beforeItems.slice(0, 5).map((it, idx) => (
                <div key={idx} style={{ fontSize: 21, fontWeight: 600, color: TOKENS.inkSecondary, display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ color: TOKENS.inkMuted }}>•</span>
                  <span>{it}</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, opacity: p3, transform: `translateY(${interpolate(p3, [0, 1], [12, 0])}px)` }}>
              {afterItems.map((it, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '14px 20px',
                    borderRadius: 12,
                    background: 'rgba(19, 159, 107, 0.12)',
                    border: `1px solid ${TOKENS.emeraldBorder}`,
                  }}
                >
                  <span style={{ fontSize: 23, fontWeight: 800, color: TOKENS.ink }}>{it.text}</span>
                  {it.badge && (
                    <span style={{ padding: '5px 16px', borderRadius: 999, background: TOKENS.emerald, color: TOKENS.ink, fontSize: 18, fontWeight: 800 }}>
                      {it.badge}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 24. synergy_puzzle_pair — Universal Interlocking Two-Piece Jigsaw Synergy Lock
export const PrimitiveSynergyPuzzlePair: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  if (d.mode === 'n_piece_mismatch' || d.mode === 'bundler_funnel') {
    return <SynergyPuzzleExtendedModes scene={scene} />;
  }
  const rightEnterF = getBeatFrame(scene, 1, fps, 0.32);
  const snapF = getBeatFrame(scene, d.snapClause ?? Math.min(2, scene.clauses.length - 1), fps, 0.65);

  const leftP = settle(spring({ frame, fps, config: SPRING_SNAPPY }));
  const rightP = settle(spring({ frame: frame - rightEnterF, fps, config: SPRING_SNAPPY }));
  const snapP = settle(spring({ frame: frame - snapF, fps, config: SPRING_PUZZLE }));
  const halfGap = interpolate(snapP, [0, 1], [68, 0]);
  const isSnapped = snapP > 0.85;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 30, transform: 'translateY(-12px)' }}>
        <div style={{ position: 'relative', width: 1180, height: 390, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div
            style={{
              position: 'relative',
              width: 552,
              height: 360,
              opacity: leftP,
              transform: `translateX(${-halfGap}px)`,
              zIndex: 2,
            }}
          >
            <svg width={600} height={360} viewBox="0 0 600 360" style={{ position: 'absolute', left: 0, top: 0 }}>
              <path
                d="M 22 4 H 534 Q 552 4 552 22 V 142 A 38 38 0 1 1 552 218 V 338 Q 552 356 534 356 H 22 Q 4 356 4 338 V 22 Q 4 4 22 4 Z"
                fill="#443019"
                stroke={TOKENS.amber}
                strokeWidth="3"
              />
            </svg>
            <div style={{ position: 'relative', width: 536, height: '100%', padding: '38px 42px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, textAlign: 'center' }}>
              <div style={{ fontFamily: TOKENS.fontMono, fontSize: 22, fontWeight: 800, color: TOKENS.amber }}>
                {d.leftTag || 'MODULE A · DISPATCH'}
              </div>
              <div style={{ fontSize: 40, fontWeight: 900, color: TOKENS.ink }}>{d.leftTitle || '輕量觸達與調度層'}</div>
              {d.leftSub && <div style={{ fontSize: 22, fontWeight: 600, color: TOKENS.inkSecondary }}>{d.leftSub}</div>}
            </div>
          </div>

          <div
            style={{
              position: 'relative',
              width: 560,
              height: 360,
              opacity: frame >= rightEnterF - 2 ? rightP : 0.15,
              transform: `translateX(${halfGap}px)`,
              zIndex: 1,
            }}
          >
            <svg width={560} height={360} viewBox="0 0 560 360" style={{ position: 'absolute', left: 0, top: 0 }}>
              <path
                d="M 0 22 Q 0 4 18 4 H 538 Q 556 4 556 22 V 338 Q 556 356 538 356 H 18 Q 0 356 0 338 V 218 A 38 38 0 1 0 0 142 Z"
                fill={TOKENS.slateFill}
                stroke={TOKENS.slateLight}
                strokeWidth="3"
              />
            </svg>
            <div style={{ position: 'relative', width: 560, height: '100%', padding: '38px 42px 38px 66px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, textAlign: 'center' }}>
              <div style={{ fontFamily: TOKENS.fontMono, fontSize: 22, fontWeight: 800, color: TOKENS.slateLight }}>
                {d.rightTag || 'MODULE B · ENGINE'}
              </div>
              <div style={{ fontSize: 40, fontWeight: 900, color: TOKENS.ink }}>{d.rightTitle || '重度運算與執行層'}</div>
              {d.rightSub && <div style={{ fontSize: 22, fontWeight: 600, color: TOKENS.inkSecondary }}>{d.rightSub}</div>}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 160, alignItems: 'center' }}>
          <div style={{ padding: '12px 32px', borderRadius: 999, background: '#2E261D', border: `2px solid ${TOKENS.amber}`, fontSize: 24, fontWeight: 800, color: TOKENS.ink }}>
            {d.leftPill || '隨時隨地低門檻觸發'}
          </div>
          <div style={{ padding: '12px 32px', borderRadius: 999, background: TOKENS.card, border: `2px solid ${isSnapped ? TOKENS.emeraldMint : TOKENS.border}`, fontSize: 24, fontWeight: 800, color: isSnapped ? TOKENS.emeraldMint : TOKENS.ink }}>
            {d.rightPill || '專業穩定深度執行'}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 31. vignette_metaphor_stage — Radial-Feathered Image Metaphor OR Collision-Free Flex Dual Contrast Stage
export const PrimitiveVignetteMetaphorStage: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const beat2 = getBeatFrame(scene, 1, fps, 0.38);
  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const p2 = settle(spring({ frame: frame - beat2, fps, config: SPRING_SNAPPY }));
  const checklist: string[] = Array.isArray(d.checklist) ? d.checklist : [];

  if (!d.imageFile) {
    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div
          style={{
            width: 1460,
            display: 'grid',
            gridTemplateColumns: '1fr auto 1.08fr',
            gap: 36,
            alignItems: 'center',
            transform: `translateY(${d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0) ? 20 : -12}px)`,
          }}
        >
          {/* Left Risk / Fragile Column (Flex stacked — zero overlap!) */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, opacity: p1 }}>
            {d.leftCallout && (
              <div
                style={{
                  padding: '10px 28px',
                  borderRadius: 999,
                  background: TOKENS.card,
                  border: `1.5px solid ${TOKENS.coralBorder}`,
                  fontSize: 22,
                  fontWeight: 800,
                  color: TOKENS.coral,
                }}
              >
                {d.leftCallout}
              </div>
            )}
            <div
              style={{
                width: '100%',
                minHeight: 330,
                borderRadius: 24,
                background: 'radial-gradient(circle at 50% 45%, rgba(224,85,73,0.20), rgba(50,50,50,0.35) 74%)',
                border: `2px dashed ${TOKENS.coralBorder}`,
                padding: '34px 32px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 18,
              }}
            >
              <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
                <circle cx="32" cy="32" r="26" stroke={TOKENS.coral} strokeWidth="3" strokeDasharray="6 5" fill="rgba(224,85,73,0.12)" />
                <path d="M32 18V35" stroke={TOKENS.coral} strokeWidth="4.2" strokeLinecap="round" />
                <circle cx="32" cy="44.5" r="2.8" fill={TOKENS.coral} />
              </svg>
              <span style={{ fontSize: 32, fontWeight: 900, color: TOKENS.coral, textAlign: 'center' }}>
                {d.leftLabel || '單點故障風險'}
              </span>
              {d.leftSub && (
                <span style={{ fontSize: 20, fontWeight: 600, color: TOKENS.inkSecondary, textAlign: 'center' }}>
                  {d.leftSub}
                </span>
              )}
            </div>
          </div>

          {/* Center Arrow */}
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: TOKENS.card,
              border: `1.5px solid ${TOKENS.amberBorder}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: Math.max(0.35, p2),
            }}
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
              <path d="M5 12H19M19 12L13 6M19 12L13 18" stroke={TOKENS.amber} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>

          {/* Right Resilient / Cloud Column (Flex stacked — zero overlap!) */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 18,
              opacity: Math.max(0.24, p2),
              transform: `translateY(${interpolate(p2, [0, 1], [18, 0]).toFixed(2)}px)`,
            }}
          >
            {d.rightCallout && (
              <div
                style={{
                  padding: '10px 28px',
                  borderRadius: 999,
                  background: '#1E2A26',
                  border: `1.5px solid ${TOKENS.emeraldMint}`,
                  fontSize: 22,
                  fontWeight: 800,
                  color: TOKENS.emeraldMint,
                }}
              >
                {d.rightCallout}
              </div>
            )}
            <div
              style={{
                width: '100%',
                minHeight: 330,
                borderRadius: 24,
                background: 'radial-gradient(circle at 50% 40%, rgba(23,183,166,0.20), rgba(50,50,50,0.45) 76%)',
                border: `2px solid ${TOKENS.emeraldBorder}`,
                padding: '32px 34px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 16,
                boxShadow: '0 24px 56px rgba(0,0,0,0.42)',
              }}
            >
              <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
                <path
                  d="M20 46H45.5C51.3 46 56 41.3 56 35.5C56 30.1 51.9 25.6 46.6 25.1C44.8 17.6 38.1 12 30 12C20.6 12 13 19.6 13 29C13 29.6 13 30.2 13.1 30.8C9.6 32.3 7.2 35.8 7.2 39.8C7.2 43.2 10 46 13.5 46H20Z"
                  stroke={TOKENS.emeraldMint}
                  strokeWidth="3"
                  fill="rgba(23,183,166,0.14)"
                  strokeLinejoin="round"
                />
                <polyline points="24 31.5 29.5 37 40.5 25.5" stroke={TOKENS.emeraldMint} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span style={{ fontSize: 32, fontWeight: 900, color: TOKENS.emeraldMint, textAlign: 'center' }}>
                {d.rightLabel || '雲端持續在線'}
              </span>

              {checklist.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 6 }}>
                  {checklist.map((item, idx) => (
                    <span
                      key={idx}
                      style={{
                        padding: '6px 16px',
                        borderRadius: 999,
                        background: 'rgba(19, 159, 107, 0.16)',
                        border: `1px solid ${TOKENS.emeraldBorder}`,
                        fontSize: 18,
                        fontWeight: 800,
                        color: TOKENS.ink,
                      }}
                    >
                      <span style={{ color: TOKENS.emeraldMint, marginRight: 6 }}>✓</span>
                      {item}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ position: 'relative', width: 1520, height: 680, display: 'flex', alignItems: 'center', justifyContent: 'center', transform: 'translateY(-14px)' }}>
        <div
          style={{
            width: 1180,
            height: 620,
            overflow: 'hidden',
            opacity: p1,
            WebkitMaskImage: 'radial-gradient(ellipse 72% 70% at 50% 50%, #000 58%, transparent 100%)',
            maskImage: 'radial-gradient(ellipse 72% 70% at 50% 50%, #000 58%, transparent 100%)',
          }}
        >
          <Img
            src={safeStaticSrc(d.imageFile)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              transform: `scale(${1 + Math.sin(frame / 90) * 0.02})`,
            }}
          />
        </div>

        {d.leftCallout && (
          <div
            style={{
              position: 'absolute',
              left: 90,
              top: 180,
              padding: '14px 30px',
              borderRadius: 999,
              background: TOKENS.card,
              border: `1.5px solid ${TOKENS.border}`,
              fontSize: 25,
              fontWeight: 800,
              color: TOKENS.ink,
              boxShadow: '0 16px 40px rgba(0,0,0,0.5)',
              opacity: p1,
            }}
          >
            {d.leftCallout}
          </div>
        )}

        {(d.rightCallout || checklist.length > 0) && (
          <div
            style={{
              position: 'absolute',
              right: 90,
              top: checklist.length > 0 ? 310 : 180,
              padding: checklist.length > 0 ? '20px 26px' : '14px 30px',
              borderRadius: checklist.length > 0 ? 18 : 999,
              background: 'rgba(26, 26, 29, 0.92)',
              border: `2px solid ${TOKENS.amber}`,
              boxShadow: '0 20px 50px rgba(0,0,0,0.55)',
              opacity: p2,
              transform: `translateY(${interpolate(p2, [0, 1], [16, 0])}px)`,
            }}
          >
            {d.rightCallout && <div style={{ fontSize: 25, fontWeight: 900, color: TOKENS.ink, marginBottom: checklist.length > 0 ? 12 : 0 }}>{d.rightCallout}</div>}
            {checklist.map((item, idx) => (
              <div key={idx} style={{ fontSize: 20, fontWeight: 700, color: TOKENS.emeraldMint, marginTop: 6 }}>
                ✓ {item}
              </div>
            ))}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};
