import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { SPRING_SILKY, SPRING_SNAPPY, TOKENS, Tone, settle, tonePalette } from '../theme/tokens';
import { isStudioVectorIconKey, StudioVectorIcon } from '../core/icons';
import { formatRollingMetric, FocusTarget, resolveFocusedTarget, getSmoothClauseValue, getBeatFrame, getActiveClauseIdx } from '../core/motion';
import type { StudioScene } from '../core/types';

// 4. flow_3node — Smart Beat-Aligned Progressive SVG Architecture Flow + Bidirectional Smooth Focus
export const PrimitiveFlow3Node: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const nodes: Array<{ tag?: string; title: string; subtitle?: string; bigValue?: string; badge?: string; tone?: Tone }> =
    Array.isArray(scene.data?.nodes) ? scene.data.nodes.slice(0, 4) : [];
  const customFocus: FocusTarget[] | undefined = scene.data?.clauseFocus;
  const numClauses = Math.max(1, scene.clauses.length);
  const hasIntroOverview = !customFocus && numClauses === nodes.length + 1 && nodes.length >= 2;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 22,
          transform: 'translateY(-22px)',
        }}
      >
        {nodes.map((nd, idx) => {
          const startF = hasIntroOverview
            ? idx * 6
            : idx === 0
            ? 0
            : getBeatFrame(scene, Math.min(idx, numClauses - 1), fps, idx / Math.max(1, nodes.length));
          const enter = settle(spring({ frame: frame - startF, fps, config: SPRING_SILKY }));
          const focusW = getSmoothClauseValue(scene, frame, fps, (c) => {
            const target = resolveFocusedTarget(c, numClauses, nodes.length, customFocus);
            return target === 'all' || target === idx ? 1 : 0;
          });
          const visW = getSmoothClauseValue(scene, frame, fps, (c) => {
            const target = resolveFocusedTarget(c, numClauses, nodes.length, customFocus);
            if (target === 'all' || target === idx) return 1;
            if (target === 'overview') return 0.86;
            if (typeof target === 'number' && idx < target) return 0.64;
            return hasIntroOverview ? 0.56 : 0.25;
          });

          const lineP = interpolate(frame, [startF + 3, startF + 18], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
            easing: Easing.out(Easing.cubic),
          });
          const pal = tonePalette(nd.tone || (idx === 0 ? 'amber' : 'neutral'));
          const isTinted = nd.tone === 'emerald' || nd.tone === 'coral' || focusW > 0.35;
          const pulseX = ((frame * 2.2) % 66);
          const liftY = enter === 1 ? -6 * focusW : interpolate(enter, [0, 1], [20, -6 * focusW]);

          return (
            <React.Fragment key={idx}>
              <div
                style={{
                  width: Math.min(430, Math.floor(1520 / Math.max(2, nodes.length))),
                  minHeight: 205,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  background: isTinted ? pal.bg : TOKENS.card,
                  border: `2px solid ${focusW > 0.45 ? pal.fg : isTinted ? pal.border : TOKENS.border}`,
                  borderLeft: idx === 0 && !isTinted ? `4px solid ${TOKENS.amber}` : undefined,
                  borderRadius: 18,
                  padding: '26px 28px',
                  opacity: enter * visW,
                  transform: Math.abs(liftY) < 0.05 ? 'none' : `translate3d(0, ${liftY.toFixed(2)}px, 0)`,
                  boxShadow:
                    focusW > 0.05
                      ? `0 24px 54px rgba(0,0,0,${(0.25 + 0.25 * focusW).toFixed(2)}), 0 0 ${Math.round(28 * focusW)}px ${pal.bg}`
                      : '0 12px 30px rgba(0,0,0,0.25)',
                }}
              >
                {nd.tag && (
                  <div style={{ fontFamily: TOKENS.fontMono, fontSize: 17, fontWeight: 700, color: pal.fg, marginBottom: 8 }}>
                    {nd.tag}
                  </div>
                )}
                {nd.bigValue && (
                  <div style={{ fontFamily: TOKENS.fontMono, fontSize: 58, fontWeight: 800, color: pal.fg, lineHeight: 1.08, marginBottom: 6 }}>
                    {formatRollingMetric(nd.bigValue, enter)}
                  </div>
                )}
                <div
                  style={{
                    fontSize: !nd.subtitle && !nd.bigValue ? 34 : 30,
                    fontWeight: 800,
                    color: TOKENS.ink,
                    marginBottom: nd.subtitle ? 8 : 0,
                    textWrap: 'balance' as any,
                  }}
                >
                  {nd.title}
                </div>
                {nd.subtitle && (
                  <div style={{ fontFamily: TOKENS.fontMono, fontSize: 19, color: TOKENS.inkSecondary, lineHeight: 1.42, textWrap: 'balance' as any }}>
                    {nd.subtitle}
                  </div>
                )}
                {nd.badge && (
                  <div
                    style={{
                      marginTop: 12,
                      alignSelf: 'flex-start',
                      padding: '5px 16px',
                      borderRadius: 999,
                      background: pal.bg,
                      border: `1px solid ${pal.border}`,
                      color: pal.fg,
                      fontFamily: TOKENS.fontMono,
                      fontSize: 18,
                      fontWeight: 700,
                      whiteSpace: nd.badge.length <= 12 ? 'nowrap' : 'normal',
                      textWrap: 'balance' as any,
                    }}
                  >
                    {nd.badge}
                  </div>
                )}
              </div>

              {idx < nodes.length - 1 && (
                <svg
                  width={74}
                  height={36}
                  viewBox="0 0 74 36"
                  style={{ opacity: lineP > 0.03 ? 1 : 0.15, flexShrink: 0 }}
                >
                  <line x1="4" y1="18" x2="70" y2="18" stroke="rgba(255,255,255,0.12)" strokeWidth="3" strokeDasharray="4 4" />
                  <line x1="4" y1="18" x2={4 + 66 * lineP} y2="18" stroke={TOKENS.amber} strokeWidth="3.5" strokeLinecap="round" />
                  {lineP > 0.85 && (
                    <circle cx={4 + pulseX} cy="18" r="4.5" fill={TOKENS.emerald} />
                  )}
                </svg>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 12. stack_slice_builder — Clean Side-by-Side Modular Vertical Slice Stack Builder
export const PrimitiveStackSliceBuilder: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const columns: Array<{
    badge: string;
    title: string;
    stepClause?: number;
    footerBadge?: string;
    footerClause?: number;
    layers: Array<{ label: string; sub?: string; color: 'blue' | 'purple' | 'amber' | 'emerald' | 'coral'; stepClause: number }>;
  }> = Array.isArray(d.columns) ? d.columns : [];

  const layerColorMap: Record<string, { bg: string; border: string; text: string; sub: string }> = {
    blue: { bg: '#2F3642', border: '#6E8CA8', text: '#FFFFFF', sub: '#CBD5E1' },
    slate: { bg: TOKENS.slateFill, border: TOKENS.slate, text: '#FFFFFF', sub: TOKENS.slateLight },
    purple: { bg: 'rgba(124, 91, 253, 0.18)', border: '#8B70FD', text: '#FFFFFF', sub: '#DDD6FE' },
    violet: { bg: 'rgba(124, 91, 253, 0.18)', border: TOKENS.violet, text: '#FFFFFF', sub: '#DDD6FE' },
    amber: { bg: 'rgba(254, 138, 0, 0.18)', border: '#FE8A00', text: '#FFFFFF', sub: '#FDBA74' },
    emerald: { bg: 'rgba(19, 159, 107, 0.20)', border: '#17B7A6', text: '#FFFFFF', sub: '#6EE7B7' },
    coral: { bg: 'rgba(224, 85, 73, 0.18)', border: '#E05549', text: '#FFFFFF', sub: '#FCA5A5' },
    neutral: { bg: TOKENS.card, border: TOKENS.border, text: '#FFFFFF', sub: TOKENS.inkSecondary },
  };

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 48,
          transform: `translateY(${d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0) ? 24 : -14}px)`,
        }}
      >
        {columns.map((col, cIdx) => {
          const colClause = col.stepClause ?? cIdx;
          const colStartF = colClause === 0 ? 2 : getBeatFrame(scene, Math.min(colClause, Math.max(0, scene.clauses.length - 1)), fps);
          const colP = settle(spring({ frame: frame - colStartF, fps, config: SPRING_SNAPPY }));
          const headerVisible = frame >= colStartF - 2;
          const defaultVerifyClause = Math.max(1, scene.clauses.length - 1);
          const verifyClause = col.footerClause !== undefined ? col.footerClause : defaultVerifyClause;
          const verifyStartF = getBeatFrame(scene, Math.min(verifyClause, Math.max(0, scene.clauses.length - 1)), fps);
          const isVerifiedGreen = frame >= verifyStartF - 2;
          const verifyP = settle(spring({ frame: frame - verifyStartF, fps, config: SPRING_SNAPPY }));

          return (
            <div
              key={cIdx}
              style={{
                position: 'relative',
                width: 470,
                minHeight: 500,
                background: '#27272B',
                border: `2.5px solid ${
                  isVerifiedGreen
                    ? TOKENS.emerald
                    : headerVisible
                    ? 'rgba(245, 158, 11, 0.42)'
                    : 'rgba(255, 255, 255, 0.1)'
                }`,
                borderRadius: 22,
                padding: '26px 28px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 20,
                boxShadow: isVerifiedGreen
                  ? '0 0 38px rgba(16, 185, 129, 0.25), 0 24px 60px rgba(0,0,0,0.45)'
                  : '0 24px 60px rgba(0,0,0,0.45)',
              }}
            >
              {isVerifiedGreen && (
                <div
                  style={{
                    position: 'absolute',
                    top: -18,
                    right: -18,
                    width: 48,
                    height: 48,
                    borderRadius: '50%',
                    background: TOKENS.emerald,
                    color: '#0D1F17',
                    fontSize: 26,
                    fontWeight: 900,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 8px 24px rgba(16,185,129,0.5)',
                    transform: `scale(${verifyP})`,
                  }}
                >
                  ✓
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  opacity: headerVisible ? colP : 0,
                  transform: `translateY(${interpolate(colP, [0, 1], [14, 0])}px)`,
                }}
              >
                <span
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: '50%',
                    background: isVerifiedGreen ? TOKENS.emerald : TOKENS.amber,
                    color: '#141416',
                    fontFamily: TOKENS.fontMono,
                    fontSize: 22,
                    fontWeight: 900,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {col.badge || cIdx + 1}
                </span>
                <span style={{ fontSize: 32, fontWeight: 800, color: TOKENS.ink }}>{col.title}</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 'auto' }}>
                {(col.layers || []).map((ly, lIdx) => {
                  const lyClause = ly.stepClause ?? 0;
                  const lyF = lyClause === 0 ? 4 : getBeatFrame(scene, Math.min(lyClause, Math.max(0, (scene.clauses || []).length - 1)), fps);
                  const lp = settle(spring({ frame: frame - lyF, fps, config: SPRING_SILKY }));
                  const focusW = getSmoothClauseValue(scene, frame, fps, (c) => (c === lyClause ? 1 : 0));
                  const shownW = getSmoothClauseValue(scene, frame, fps, (c) => (c >= lyClause ? (c === lyClause ? 1 : 0.82) : 0.08));
                  const isShown = frame >= lyF - 2;
                  const cStyle = layerColorMap[ly.color || 'blue'] || layerColorMap.blue;
                  const liftY = isShown ? interpolate(lp, [0, 1], [24, -4 * focusW]) : 22;

                  return (
                    <div
                      key={lIdx}
                      style={{
                        height: (col.layers || []).length <= 2 ? 128 : 86,
                        padding: '0 18px',
                        borderRadius: 14,
                        background: cStyle.bg,
                        border: `2.5px solid ${focusW > 0.45 ? '#FFFFFF' : cStyle.border}`,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                        opacity: isShown ? lp * shownW : 0.08,
                        transform: Math.abs(liftY) < 0.05 ? 'none' : `translate3d(0, ${liftY.toFixed(2)}px, 0)`,
                        boxShadow:
                          focusW > 0.05
                            ? `0 0 ${Math.round(28 * focusW)}px ${cStyle.border}, 0 16px 36px rgba(0,0,0,0.45)`
                            : '0 10px 26px rgba(0,0,0,0.28)',
                      }}
                    >
                      <span style={{ fontSize: 25, fontWeight: 900, color: cStyle.text, textAlign: 'center', textWrap: 'balance' as any }}>{ly.label}</span>
                      {ly.sub && (
                        <span style={{ fontFamily: TOKENS.fontMono, fontSize: 16, fontWeight: 700, color: (cStyle as any).sub || cStyle.text, opacity: 0.92, textAlign: 'center' }}>
                          {ly.sub}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {col.footerBadge && isVerifiedGreen && (
                <div
                  style={{
                    padding: '8px 16px',
                    borderRadius: 999,
                    background: TOKENS.emeraldSoft,
                    border: `1.5px solid ${TOKENS.emeraldBorder}`,
                    color: TOKENS.emeraldMint,
                    fontSize: 18,
                    fontWeight: 800,
                    textAlign: 'center',
                    opacity: verifyP,
                  }}
                >
                  {col.footerBadge}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 13. traffic_gate_box — Invariant Rule Lock Card + Red-to-Green Verification Gate
export const PrimitiveTrafficGateBox: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  if (d.mode === 'deep_module') {
    return <PrimitiveDeepModuleBox scene={scene} />;
  }

  const redF = getBeatFrame(scene, d.redClause ?? 1, fps);
  const greenF = getBeatFrame(scene, d.greenClause ?? 2, fps);
  const leftP = spring({ frame, fps, config: SPRING_SNAPPY });
  const redP = spring({ frame: frame - redF, fps, config: SPRING_SNAPPY });
  const greenP = spring({ frame: frame - greenF, fps, config: SPRING_SNAPPY });
  const isRedLit = frame >= redF - 2;
  const isGreenLit = frame >= greenF - 2;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 34, transform: 'translateY(22px)' }}>
        <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 56 }}>
          <div
            style={{
              width: 680,
              background: '#2B2927',
              border: `2px solid ${TOKENS.amber}`,
              borderRadius: 20,
              padding: '36px 40px',
              display: 'flex',
              flexDirection: 'column',
              gap: 20,
              boxShadow: '0 24px 60px rgba(0,0,0,0.45)',
              opacity: leftP,
              transform: `translateX(${interpolate(leftP, [0, 1], [-24, 0])}px)`,
            }}
          >
            <div style={{ fontSize: 32, fontWeight: 800, color: TOKENS.inkSecondary }}>
              {d.lockTitle || '先把測試死規矩定死'}
            </div>
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 44, fontWeight: 900, color: TOKENS.ink }}>
              {d.ruleLeft || '滿 $1,000'} <span style={{ color: TOKENS.amber }}>→ {d.ruleRight || '只能 -$100'}</span>
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: TOKENS.coral, opacity: isRedLit ? 1 : 0.35 }}>
              {d.lockNote || '未達驗收條件前直接攔截，禁止帶病放行'}
            </div>
          </div>

          <div
            style={{
              width: 520,
              background: '#252528',
              border: `2px solid ${TOKENS.border}`,
              borderRadius: 22,
              padding: '32px 36px',
              display: 'flex',
              flexDirection: 'column',
              gap: 28,
              boxShadow: '0 24px 60px rgba(0,0,0,0.48)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 24, opacity: isRedLit ? 1 : 0.3 }}>
              <div
                style={{
                  width: 86,
                  height: 86,
                  borderRadius: '50%',
                  background: isRedLit ? '#EF4444' : '#3F2324',
                  boxShadow: isRedLit && !isGreenLit ? '0 0 34px rgba(239,68,68,0.75)' : 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 42,
                  fontWeight: 900,
                  color: '#1A1111',
                  transform: `scale(${isRedLit ? interpolate(redP, [0, 1], [0.85, 1]) : 0.9})`,
                }}
              >
                ✗
              </div>
              <div>
                <div style={{ fontSize: 36, fontWeight: 900, color: TOKENS.coral }}>{d.redTitle || '測試失敗'}</div>
                <div style={{ fontSize: 23, fontWeight: 700, color: TOKENS.inkSecondary }}>{d.redSub || '紅燈：先確認規則鎖死'}</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 24, opacity: isGreenLit ? 1 : 0.28 }}>
              <div
                style={{
                  width: 86,
                  height: 86,
                  borderRadius: '50%',
                  background: isGreenLit ? '#10B981' : '#1F352B',
                  boxShadow: isGreenLit ? '0 0 36px rgba(16,185,129,0.8)' : 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 42,
                  fontWeight: 900,
                  color: '#0D1F17',
                  transform: `scale(${isGreenLit ? interpolate(greenP, [0, 1], [0.85, 1]) : 0.9})`,
                }}
              >
                ✓
              </div>
              <div>
                <div style={{ fontSize: 36, fontWeight: 900, color: TOKENS.emerald }}>{d.greenTitle || '測試通過'}</div>
                <div style={{ fontSize: 23, fontWeight: 700, color: TOKENS.ink }}>{d.greenSub || '綠燈：符合標準准許放行'}</div>
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            width: 1256,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
            opacity: isRedLit ? redP : 0,
          }}
        >
          <div style={{ width: '100%', height: 10, background: '#38383C', borderRadius: 999, overflow: 'hidden' }}>
            <div
              style={{
                width: `${isGreenLit ? 100 : isRedLit ? 52 : 10}%`,
                height: '100%',
                background: isGreenLit ? TOKENS.emerald : TOKENS.amber,
              }}
            />
          </div>
          <div
            style={{
              padding: '10px 30px',
              borderRadius: 12,
              background: '#222428',
              border: `1.5px solid ${isGreenLit ? TOKENS.emeraldBorder : TOKENS.amberBorder}`,
              fontSize: 26,
              fontWeight: 800,
              color: TOKENS.ink,
            }}
          >
            {d.bottomCaption || '先鎖定驗收底線 → 再執行實作交付'}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 14. deep_module_box — Dedicated Single-Door Facade Encapsulation Architecture Diagram
export const PrimitiveDeepModuleBox: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const step2F = getBeatFrame(scene, d.gateClause ?? 1, fps);
  const step3F = getBeatFrame(scene, d.innerClause ?? 2, fps);
  const p1 = spring({ frame, fps, config: SPRING_SNAPPY });
  const p2 = spring({ frame: frame - step2F, fps, config: SPRING_SNAPPY });
  const p3 = spring({ frame: frame - step3F, fps, config: SPRING_SNAPPY });
  const rooms: string[] = Array.isArray(d.rooms)
    ? d.rooms
    : ['計算折扣', '驗證信用卡', '建立訂單', '扣除庫存', '寄信通知'];

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 18,
          transform: 'translateY(22px)',
        }}
      >
        <div
          style={{
            padding: '14px 44px',
            borderRadius: 14,
            background: '#2E2E33',
            border: `2px solid ${TOKENS.border}`,
            fontSize: 28,
            fontWeight: 800,
            color: TOKENS.ink,
            opacity: p1,
          }}
        >
          {d.callerLabel || '主控調用層 (Main Controller)'}
        </div>

        <div style={{ fontSize: 32, color: TOKENS.emerald, fontWeight: 900, opacity: p2 }}>↓</div>

        <div
          style={{
            width: 1320,
            background: 'rgba(16, 185, 129, 0.07)',
            border: `2.5px solid ${TOKENS.emerald}`,
            borderRadius: 22,
            padding: '28px 36px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 24,
            boxShadow: '0 28px 70px rgba(0,0,0,0.48)',
            opacity: p2,
            transform: `scale(${interpolate(p2, [0, 1], [0.95, 1])})`,
          }}
        >
          <div
            style={{
              padding: '12px 36px',
              borderRadius: 12,
              background: '#162922',
              border: `2px solid ${TOKENS.emerald}`,
              fontFamily: TOKENS.fontMono,
              fontSize: 30,
              fontWeight: 800,
              color: TOKENS.emerald,
            }}
          >
            {d.doorFunction || 'processCheckout()'}
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              gap: 16,
              flexWrap: 'nowrap',
              justifyContent: 'center',
            }}
          >
            {(rooms as Array<string | { title?: string; label?: string; sub?: string }>).map((rm, idx) => {
              const rmP = settle(spring({ frame: frame - (step3F + idx * 3), fps, config: SPRING_SNAPPY }));
              let mainLabel = String(typeof rm === 'string' ? rm : rm?.title ?? rm?.label ?? '');
              let subLabel = typeof rm === 'string' ? undefined : rm?.sub;
              if (typeof rm === 'string' && rm.includes(' · ')) {
                const [p1Str, ...rest] = rm.split(' · ');
                mainLabel = p1Str.trim();
                subLabel = rest.join(' · ').trim();
              }
              const cardW = Math.min(240, Math.floor((1240 - (rooms.length - 1) * 16) / Math.max(1, rooms.length)));
              const titleSize = mainLabel.length > 10 ? 20 : mainLabel.length > 7 ? 22 : 26;
              return (
                <div
                  key={idx}
                  style={{
                    width: cardW,
                    minHeight: 106,
                    padding: '20px 14px',
                    borderRadius: 16,
                    background: '#23272A',
                    border: `1.5px solid rgba(52, 211, 153, ${(0.26 + 0.30 * rmP).toFixed(2)})`,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    textAlign: 'center',
                    opacity: rmP,
                    transform: rmP === 1 ? 'none' : `translate3d(0, ${interpolate(rmP, [0, 1], [18, 0]).toFixed(2)}px, 0)`,
                    boxShadow: rmP > 0.6 ? '0 10px 24px rgba(0,0,0,0.32)' : 'none',
                  }}
                >
                  <div
                    style={{
                      fontFamily: /^[A-Za-z0-9_.\- ]+$/.test(mainLabel) ? TOKENS.fontMono : TOKENS.fontSans,
                      fontSize: titleSize,
                      fontWeight: 800,
                      color: TOKENS.ink,
                      whiteSpace: mainLabel.length <= 13 ? 'nowrap' : 'normal',
                      textWrap: 'balance' as any,
                    }}
                  >
                    {mainLabel}
                  </div>
                  {subLabel && (
                    <span
                      style={{
                        padding: '3px 12px',
                        borderRadius: 999,
                        background: TOKENS.emeraldSoft,
                        color: TOKENS.emeraldMint,
                        fontSize: 18,
                        fontWeight: 800,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {subLabel}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <div style={{ fontSize: 24, fontWeight: 800, color: TOKENS.emerald, opacity: p3 }}>
            {d.bottomCaption || '✓ 對外暴露單一極簡入口，對內隱藏所有複雜細節'}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 17. org_tree_radiate — Collision-Free Elliptical Radial Coupling / Mindmap Burst
export const PrimitiveOrgTreeRadiate: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const spokes: string[] = Array.isArray(d.spokes)
    ? d.spokes
    : Array.isArray(d.leafNodes)
    ? d.leafNodes
    : ['Card.tsx', 'Nav.tsx', 'Form.tsx', 'Modal.tsx', 'Input.tsx', 'utils.ts', 'config.ts', 'styles.ts', 'api.ts', 'hooks.ts'];
  const enterP = settle(spring({ frame, fps, config: SPRING_SNAPPY }));
  const lineTone = d.tone === 'emerald' ? TOKENS.emeraldMint : d.tone === 'amber' ? TOKENS.amber : TOKENS.coral;
  const hubBg = d.tone === 'coral' ? TOKENS.coral : d.tone === 'emerald' ? TOKENS.emeraldMint : TOKENS.amber;
  const spokeCount = Math.max(1, spokes.length);

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ position: 'relative', width: 1400, height: 600, transform: 'translateY(22px)' }}>
        <svg width={1400} height={600} style={{ position: 'absolute', inset: 0 }}>
          {spokes.map((_, idx) => {
            const angle = (idx / spokeCount) * Math.PI * 2 - Math.PI / 2;
            const rx = 470;
            const ry = 215;
            const x2 = 700 + Math.cos(angle) * rx;
            const y2 = 300 + Math.sin(angle) * ry;
            const sp = settle(spring({ frame: frame - idx * 3, fps, config: SPRING_SNAPPY }));
            return (
              <line
                key={idx}
                x1={700}
                y1={300}
                x2={700 + (x2 - 700) * sp}
                y2={300 + (y2 - 300) * sp}
                stroke={lineTone}
                strokeWidth={2.5}
                strokeOpacity={0.68}
              />
            );
          })}
        </svg>

        {spokes.map((label, idx) => {
          const angle = (idx / spokeCount) * Math.PI * 2 - Math.PI / 2;
          const x = 700 + Math.cos(angle) * 470;
          const y = 300 + Math.sin(angle) * 215;
          const sp = settle(spring({ frame: frame - idx * 3, fps, config: SPRING_SNAPPY }));
          return (
            <div
              key={idx}
              style={{
                position: 'absolute',
                left: x - 98,
                top: y - 32,
                width: 196,
                height: 64,
                borderRadius: 12,
                background: TOKENS.card,
                border: `1.5px solid ${TOKENS.border}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                fontFamily: TOKENS.fontMono,
                fontSize: 20,
                fontWeight: 700,
                color: TOKENS.ink,
                opacity: sp,
                transform: `scale(${interpolate(sp, [0, 1], [0.82, 1])})`,
                boxShadow: '0 10px 24px rgba(0,0,0,0.4)',
              }}
            >
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: lineTone, flexShrink: 0 }} />
              <span>{label}</span>
            </div>
          );
        })}

        <div
          style={{
            position: 'absolute',
            left: 700 - 155,
            top: 300 - 54,
            width: 310,
            height: 108,
            borderRadius: 18,
            background: hubBg,
            color: '#141416',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 34,
            fontWeight: 900,
            boxShadow: `0 0 45px ${hubBg}66`,
            transform: `scale(${enterP})`,
            padding: '0 18px',
            textAlign: 'center',
          }}
        >
          {d.centerTitle || '核心變更節點'}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 18. pipeline_timeline_flow — Multi-Step Domino Error Contagion Pipeline
export const PrimitivePipelineTimelineFlow: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const steps: string[] = Array.isArray(d.steps)
    ? d.steps
    : ['釐清目標', '寫規格', '寫計畫', '拆任務', '設計架構', '寫測試', '實作程式碼', '審查', '收尾'];
  const failClause = d.failClause ?? 1;
  const failF = getBeatFrame(scene, failClause, fps, 0.45);
  const failStartIdx = d.failStartIndex ?? 1;
  const boxSize = steps.length > 9 ? Math.max(72, Math.floor(1180 / steps.length)) : 96;
  const connWidth = steps.length > 9 ? 20 : 36;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 40, transform: 'translateY(20px)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {steps.map((st, idx) => {
            const enterP = settle(spring({ frame: frame - idx * 3, fps, config: SPRING_SNAPPY }));
            const dominoFrame = failF + Math.max(0, idx - failStartIdx) * 5;
            const isInfected = frame >= failF && idx >= failStartIdx && frame >= dominoFrame;

            return (
              <React.Fragment key={idx}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, opacity: enterP }}>
                  <div
                    style={{
                      width: boxSize,
                      height: boxSize,
                      borderRadius: 20,
                      background: isInfected ? TOKENS.coralSoft : TOKENS.card,
                      border: `2.5px solid ${isInfected ? TOKENS.coral : TOKENS.amber}`,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: isInfected ? '0 0 28px rgba(224, 85, 73, 0.45)' : 'none',
                    }}
                  >
                    <span style={{ fontFamily: TOKENS.fontMono, fontSize: 28, fontWeight: 900, color: isInfected ? TOKENS.coral : TOKENS.amber }}>
                      {isInfected ? '✗' : idx + 1}
                    </span>
                  </div>
                  <span style={{ fontSize: steps.length > 9 ? 19 : 22, fontWeight: 800, color: isInfected ? TOKENS.coral : TOKENS.ink, whiteSpace: 'nowrap' }}>
                    {st}
                  </span>
                </div>

                {idx < steps.length - 1 && (
                  <div
                    style={{
                      width: connWidth,
                      height: 4,
                      background: frame >= failF + Math.max(0, idx - failStartIdx) * 5 && idx >= failStartIdx ? TOKENS.coral : TOKENS.border,
                      marginBottom: 36,
                    }}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {frame >= failF && (
          <div
            style={{
              padding: '16px 36px',
              borderRadius: 16,
              background: TOKENS.coralSoft,
              border: `2px solid ${TOKENS.coral}`,
              fontSize: 28,
              fontWeight: 900,
              color: TOKENS.coral,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <StudioVectorIcon name="alert" color={TOKENS.coral} size={28} />
            <span>{d.failBanner || '僵化长流程致命伤：前序一步偏差，错误顺着整条链路骨牌传染'}</span>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

// 19. defense_boundary_flow — Two Arched Doors (AuthN vs AuthZ) OR Fully Parameterized Trust Boundary Architecture
export const PrimitiveDefenseBoundaryFlow: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const mode = d.mode || 'two_arches';

  if (mode === 'trust_boundary') {
    const step2F = getBeatFrame(scene, d.rightClause ?? 1, fps, 0.45);
    const p1 = settle(spring({ frame, fps, config: SPRING_SNAPPY }));
    const p2 = settle(spring({ frame: frame - step2F, fps, config: SPRING_SNAPPY }));

    const rawLeftItems: Array<string | { title: string; detail?: string }> = Array.isArray(d.leftItems)
      ? d.leftItems
      : [
          {
            title: d.leftCardTitle || '客戶端環境 (Untrusted Client)',
            detail: d.leftCardDetail || '暴露於外部網路，前端參數與本地狀態隨時可能被竄改或偽造請求',
          },
        ];
    const rawRightItems: Array<string | { title: string; detail?: string }> = Array.isArray(d.rightItems)
      ? d.rightItems
      : [
          { title: '後端服務層 · 獨立重算金額與業務校驗' },
          { title: '儲存資料層 · 行級權限隔離與原子事務鎖' },
        ];

    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 36, transform: 'translateY(22px)' }}>
          {/* Left Untrusted Zone */}
          <div
            style={{
              width: 560,
              minHeight: 460,
              borderRadius: 22,
              background: 'rgba(224, 85, 73, 0.06)',
              border: `2.5px dashed ${TOKENS.coral}`,
              padding: '30px 32px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 20,
              opacity: p1,
            }}
          >
            <div style={{ fontSize: 27, fontWeight: 900, color: TOKENS.coral }}>
              {d.leftZoneTitle || '✗ 外部不可控區（Untrusted Zone）'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {rawLeftItems.slice(0, 3).map((it, idx) => {
                const title = typeof it === 'string' ? it : it.title;
                const detail = typeof it === 'string' ? undefined : it.detail;
                return (
                  <div
                    key={idx}
                    style={{
                      padding: '20px 22px',
                      borderRadius: 16,
                      background: '#2B2323',
                      border: `1.5px solid ${TOKENS.coralBorder}`,
                    }}
                  >
                    <div style={{ fontSize: 23, fontWeight: 800, color: TOKENS.ink, marginBottom: detail ? 8 : 0 }}>{title}</div>
                    {detail && <div style={{ fontSize: 19, color: TOKENS.inkSecondary, lineHeight: 1.45 }}>{detail}</div>}
                  </div>
                );
              })}
            </div>
            <div style={{ padding: '13px 20px', borderRadius: 12, background: TOKENS.coralSoft, color: TOKENS.coral, fontSize: 21, fontWeight: 800, textAlign: 'center' }}>
              {d.leftFooter || '✗ 嚴禁在此層執行核心計費與權限判定'}
            </div>
          </div>

          {/* Center Trust Boundary Vertical Line */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
            <div style={{ padding: '8px 22px', borderRadius: 999, background: TOKENS.amber, color: '#141416', fontSize: 19, fontWeight: 900, whiteSpace: 'nowrap' }}>
              {d.boundaryLabel || '信任邊界 Trust Boundary'}
            </div>
            <div style={{ width: 4, height: 340, borderLeft: `4px dashed ${TOKENS.amber}` }} />
          </div>

          {/* Right Trusted Zone */}
          <div
            style={{
              width: 590,
              minHeight: 460,
              borderRadius: 22,
              background: 'rgba(19, 159, 107, 0.06)',
              border: `2.5px solid ${TOKENS.emerald}`,
              padding: '30px 32px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 20,
              opacity: frame >= step2F - 2 ? p2 : 0.22,
              transform: `translateX(${frame >= step2F - 2 ? interpolate(p2, [0, 1], [22, 0]) : 22}px)`,
            }}
          >
            <div style={{ fontSize: 27, fontWeight: 900, color: TOKENS.emeraldMint }}>
              {d.rightZoneTitle || '✓ 內部受控安全區（Trusted Zone）'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {rawRightItems.slice(0, 3).map((it, idx) => {
                const title = typeof it === 'string' ? it : it.title;
                const detail = typeof it === 'string' ? undefined : it.detail;
                return (
                  <div
                    key={idx}
                    style={{
                      padding: '18px 22px',
                      borderRadius: 14,
                      background: '#1E2824',
                      border: `1.5px solid ${TOKENS.emeraldBorder}`,
                    }}
                  >
                    <div style={{ fontSize: 23, fontWeight: 800, color: TOKENS.ink, marginBottom: detail ? 6 : 0 }}>{title}</div>
                    {detail && <div style={{ fontSize: 18, color: TOKENS.inkSecondary, lineHeight: 1.4 }}>{detail}</div>}
                  </div>
                );
              })}
            </div>
            <div style={{ padding: '13px 20px', borderRadius: 12, background: TOKENS.emeraldSoft, color: TOKENS.emeraldMint, fontSize: 21, fontWeight: 800, textAlign: 'center' }}>
              {d.rightFooter || '✓ 跨邊界請求強制驗簽，核心資產自我防衛'}
            </div>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // Default: "two_arches" (Authentication vs Authorization Two Arched Doors, grid_v4_sec.jpg Row 2 Col 2)
  const arch2F = getBeatFrame(scene, 1, fps, 0.45);
  const p1 = spring({ frame, fps, config: SPRING_SNAPPY });
  const p2 = spring({ frame: frame - arch2F, fps, config: SPRING_SNAPPY });

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', gap: 80, transform: 'translateY(24px)' }}>
        {/* Arch 1: Authentication */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20, opacity: p1 }}>
          <div
            style={{
              width: 440,
              height: 460,
              borderTopLeftRadius: 220,
              borderTopRightRadius: 220,
              borderBottomLeftRadius: 18,
              borderBottomRightRadius: 18,
              background: '#2B2823',
              border: `3px solid ${TOKENS.amber}`,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '40px 32px',
              gap: 16,
              boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
            }}
          >
            <div style={{ fontSize: 44, fontWeight: 900, color: TOKENS.amber }}>{d.arch1Title || '身分驗證'}</div>
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 24, fontWeight: 700, color: TOKENS.inkSecondary }}>
              {d.arch1En || 'Authentication'}
            </div>
            <div style={{ fontSize: 24, fontWeight: 700, color: TOKENS.ink, textAlign: 'center', marginTop: 14 }}>
              {d.arch1Desc || '確認你是誰（例如 Google 登入）'}
            </div>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '10px 30px', borderRadius: 999, background: TOKENS.card, border: `1.5px solid ${TOKENS.amberBorder}`, fontSize: 24, fontWeight: 800, color: TOKENS.amber }}>
            <StudioVectorIcon name="key" color={TOKENS.amber} size={22} />
            <span>{d.arch1Footer || '第一道門：進門的資格'}</span>
          </div>
        </div>

        {/* Arch 2: Authorization */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20, opacity: frame >= arch2F - 2 ? p2 : 0.25 }}>
          <div
            style={{
              width: 440,
              height: 460,
              borderTopLeftRadius: 220,
              borderTopRightRadius: 220,
              borderBottomLeftRadius: 18,
              borderBottomRightRadius: 18,
              background: '#1E2925',
              border: `3px solid ${TOKENS.emerald}`,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '40px 32px',
              gap: 16,
              boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
            }}
          >
            <div style={{ fontSize: 44, fontWeight: 900, color: TOKENS.emerald }}>{d.arch2Title || '權限授權'}</div>
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 24, fontWeight: 700, color: TOKENS.inkSecondary }}>
              {d.arch2En || 'Authorization'}
            </div>
            <div style={{ fontSize: 24, fontWeight: 700, color: TOKENS.ink, textAlign: 'center', marginTop: 14 }}>
              {d.arch2Desc || '檢查這筆資料屬不屬於你'}
            </div>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '10px 30px', borderRadius: 999, background: TOKENS.card, border: `1.5px solid ${TOKENS.emeraldBorder}`, fontSize: 24, fontWeight: 800, color: TOKENS.emerald }}>
            <StudioVectorIcon name="shield" color={TOKENS.emerald} size={22} />
            <span>{d.arch2Footer || '第二道門：進門後能碰什麼？'}</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 25. multi_perspective_ring — Left Stream Spotlight (with Non-Focus Noise Blur) + Right Circular Multi-Node Consensus Ring
export const PrimitiveMultiPerspectiveRing: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const activeClause = getActiveClauseIdx(scene, frame, fps);
  const enterP = settle(spring({ frame, fps, config: SPRING_SILKY }));

  const nodes: Array<{ label: string; icon?: string; color?: string }> = Array.isArray(d.nodes)
    ? d.nodes
    : [
        { label: '核心統籌', icon: '★', color: TOKENS.amber },
        { label: '產品規劃', icon: 'P', color: '#FF6911' },
        { label: '工程架構', icon: '</>', color: TOKENS.emeraldMint },
        { label: '體驗設計', icon: '✦', color: TOKENS.violet },
      ];
  const messages: Array<{ speaker: string; text: string; stepClause?: number }> = Array.isArray(d.messages)
    ? d.messages
    : [
        { speaker: '產品規劃', text: '優先穩定核心漏斗，再擴充次要功能模組', stepClause: 0 },
        { speaker: '工程架構', text: '先修補計費邊界條件並完成資料庫索引遷移', stepClause: 1 },
        { speaker: '核心統籌', text: '綜合各方盲點，收斂為兩項關鍵決策拍板執行', stepClause: 2 },
      ];

  let activeMsgIdx = 0;
  for (let i = 0; i < messages.length; i++) {
    if (activeClause >= (messages[i].stepClause ?? i)) activeMsgIdx = i;
  }
  const activeSpeaker = messages[activeMsgIdx]?.speaker || nodes[0]?.label;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          width: 1560,
          height: 600,
          background: '#161618',
          borderRadius: 22,
          border: `1.5px solid ${TOKENS.border}`,
          padding: '32px 40px',
          display: 'grid',
          gridTemplateColumns: '1.35fr 1fr',
          gap: 36,
          alignItems: 'center',
          boxShadow: '0 32px 80px rgba(0,0,0,0.58)',
          opacity: enterP,
          transform: 'translateY(-14px)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {messages.map((m, idx) => {
            const mF = (m.stepClause ?? idx) === 0 ? 2 : getBeatFrame(scene, m.stepClause ?? idx, fps);
            const mp = settle(spring({ frame: frame - mF, fps, config: SPRING_SNAPPY }));
            const isFocused = idx === activeMsgIdx;
            const isShown = frame >= mF - 2;
            return (
              <div
                key={idx}
                style={{
                  padding: '20px 24px',
                  borderRadius: 16,
                  background: isFocused ? '#252529' : '#1D1D20',
                  border: `1.5px solid ${isFocused ? TOKENS.amber : TOKENS.border}`,
                  opacity: isShown ? (isFocused ? mp : 0.42) : 0.08,
                  filter: isShown && !isFocused ? 'blur(2.2px)' : 'none',
                  transform: `translateY(${interpolate(mp, [0, 1], [14, 0])}px)`,
                }}
              >
                <div style={{ fontSize: 18, fontWeight: 800, color: isFocused ? TOKENS.amber : TOKENS.inkSecondary, marginBottom: 6 }}>
                  {m.speaker}
                </div>
                <div style={{ fontSize: 23, fontWeight: 700, color: TOKENS.ink, lineHeight: 1.44 }}>{m.text}</div>
              </div>
            );
          })}
        </div>

        <div style={{ position: 'relative', width: 520, height: 480, justifySelf: 'center' }}>
          <svg width={520} height={480} style={{ position: 'absolute', inset: 0 }}>
            <circle cx={260} cy={240} r={155} fill="none" stroke="#4D4D52" strokeWidth={2} strokeDasharray="7 7" />
          </svg>
          {nodes.slice(0, 5).map((nd, idx, arr) => {
            const safeLen = Math.max(1, arr.length);
            const angle = (idx / safeLen) * Math.PI * 2 - Math.PI / 2;
            const cx = 260 + Math.cos(angle) * 155;
            const cy = 240 + Math.sin(angle) * 155;
            const hasExactSpeakerMatch = arr.some((item) => item.label === activeSpeaker);
            const isSpeaking = hasExactSpeakerMatch ? nd.label === activeSpeaker : idx === activeMsgIdx % safeLen;
            const col = nd.color || TOKENS.amber;
            return (
              <div
                key={idx}
                style={{
                  position: 'absolute',
                  left: cx - 64,
                  top: cy - 58,
                  width: 128,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 10,
                  transform: `scale(${isSpeaking ? 1.1 : 0.96})`,
                }}
              >
                <div
                  style={{
                    width: 78,
                    height: 78,
                    borderRadius: '50%',
                    background: isSpeaking ? col : TOKENS.card,
                    color: isSpeaking ? '#141416' : TOKENS.ink,
                    border: `3px solid ${col}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: TOKENS.fontMono,
                    fontSize: 26,
                    fontWeight: 900,
                    boxShadow: isSpeaking ? `0 0 32px ${col}` : 'none',
                  }}
                >
                  {nd.icon && isStudioVectorIconKey(nd.icon) ? (
                    <StudioVectorIcon name={nd.icon} color={isSpeaking ? '#141416' : col} size={34} />
                  ) : (
                    nd.icon || idx + 1
                  )}
                </div>
                <span style={{ padding: '4px 14px', borderRadius: 999, background: TOKENS.card, fontSize: 18, fontWeight: 800, color: TOKENS.ink, whiteSpace: 'nowrap' }}>
                  {nd.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 26. convergent_hub_bus — Universal N-to-1 Independent Surfaces Converging into Shared Substrate / Bus
export const PrimitiveConvergentHubBus: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const baseF = getBeatFrame(scene, d.convergeClause ?? 1, fps, 0.44);
  const topP = settle(spring({ frame, fps, config: SPRING_SNAPPY }));
  const baseP = settle(spring({ frame: frame - baseF, fps, config: SPRING_SILKY }));

  const topNodes: Array<{ title: string; sub?: string; color?: string }> = Array.isArray(d.topNodes)
    ? d.topNodes
    : [
        { title: '獨立視圖 A', sub: '專屬上下文', color: TOKENS.violet },
        { title: '獨立視圖 B', sub: '專屬工作流', color: TOKENS.emeraldMint },
        { title: '獨立視圖 C', sub: '專屬規則集', color: '#FF6911' },
      ];
  const syncPills: string[] = Array.isArray(d.syncPills) ? d.syncPills : ['狀態即時共享', '單次授權全通'];

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ width: 1380, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0, transform: 'translateY(-14px)' }}>
        <div style={{ display: 'flex', gap: 56, justifyContent: 'center', opacity: topP }}>
          {topNodes.slice(0, 4).map((nd, idx) => (
            <div
              key={idx}
              style={{
                width: 280,
                padding: '22px 24px',
                borderRadius: 18,
                background: TOKENS.card,
                border: `2px solid ${nd.color || TOKENS.border}`,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
                boxShadow: '0 16px 38px rgba(0,0,0,0.38)',
              }}
            >
              <div style={{ fontSize: 26, fontWeight: 900, color: TOKENS.ink }}>{nd.title}</div>
              {nd.sub && <div style={{ fontSize: 18, fontWeight: 600, color: TOKENS.inkSecondary }}>{nd.sub}</div>}
            </div>
          ))}
        </div>

        <svg width={1040} height={120} viewBox="0 0 1040 120" style={{ opacity: baseP }}>
          {topNodes.slice(0, 4).map((nd, idx, arr) => {
            const span = (arr.length - 1) * 336;
            const startX = 520 - span / 2 + idx * 336;
            return (
              <path
                key={idx}
                d={`M ${startX} 4 C ${startX} 68, 520 52, 520 116`}
                fill="none"
                stroke={nd.color || TOKENS.amber}
                strokeWidth="3"
              />
            );
          })}
        </svg>

        <div
          style={{
            width: 960,
            padding: '30px 40px',
            borderRadius: 22,
            background: '#252B28',
            border: `2.5px solid ${TOKENS.emeraldMint}`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 16,
            opacity: baseP,
            transform: `scale(${interpolate(baseP, [0, 1], [0.95, 1])})`,
            boxShadow: '0 26px 64px rgba(0,0,0,0.5)',
          }}
        >
          <div style={{ fontSize: 34, fontWeight: 900, color: TOKENS.ink }}>
            {d.baseTitle || '底層共用單一底座與資料總線'}
          </div>
          {d.baseSub && <div style={{ fontSize: 22, fontWeight: 600, color: TOKENS.inkSecondary }}>{d.baseSub}</div>}
          <div style={{ display: 'flex', gap: 18 }}>
            {syncPills.map((pl, idx) => (
              <span key={idx} style={{ padding: '7px 22px', borderRadius: 999, background: TOKENS.emeraldSoft, border: `1.5px solid ${TOKENS.emeraldMint}`, color: TOKENS.emeraldMint, fontSize: 20, fontWeight: 800 }}>
                ✓ {pl}
              </span>
            ))}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 28. idle_waste_vs_event_wake — Periodic Idle Polling Waste Slots vs Dormant Zero-Cost Instant Event Wake
export const PrimitiveIdleWasteVsEventWake: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const wakeF = getBeatFrame(scene, d.wakeClause ?? 1, fps, 0.46);
  const p1 = settle(spring({ frame, fps, config: SPRING_SNAPPY }));
  const p2 = settle(spring({ frame: frame - wakeF, fps, config: SPRING_SNAPPY }));
  const showWake = frame >= wakeF - 2;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ width: 1420, display: 'flex', flexDirection: 'column', gap: 28, transform: 'translateY(-14px)' }}>
        <div style={{ background: TOKENS.card, border: `1.5px solid ${showWake ? TOKENS.border : TOKENS.coral}`, borderRadius: 20, padding: '26px 34px', opacity: showWake ? 0.46 : p1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
            <span style={{ fontSize: 28, fontWeight: 900, color: TOKENS.coral }}>
              ✗ {d.wasteTitle || '固定週期輪詢：絕大多數時間在空轉消耗配額'}
            </span>
            <span style={{ fontFamily: TOKENS.fontMono, fontSize: 20, fontWeight: 800, color: TOKENS.inkSecondary }}>
              {d.wasteInterval || 'Every 10 mins'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 14 }}>
            {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
              <div
                key={idx}
                style={{
                  flex: 1,
                  height: 68,
                  borderRadius: 12,
                  background: idx === 5 ? TOKENS.emeraldSoft : TOKENS.coralSoft,
                  border: `1.5px solid ${idx === 5 ? TOKENS.emeraldMint : TOKENS.coralBorder}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 22,
                  fontWeight: 800,
                  color: idx === 5 ? TOKENS.emeraldMint : TOKENS.coral,
                }}
              >
                {idx === 5 ? '有效' : '空轉'}
              </div>
            ))}
          </div>
        </div>

        <div
          style={{
            background: '#242927',
            border: `2px solid ${TOKENS.amber}`,
            borderRadius: 20,
            padding: '28px 36px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            opacity: showWake ? p2 : 0.16,
            transform: `translateY(${showWake ? interpolate(p2, [0, 1], [20, 0]) : 20}px)`,
            boxShadow: showWake ? '0 24px 60px rgba(0,0,0,0.48)' : 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '14px 26px', borderRadius: 14, background: '#1D1D20', border: `1.5px solid ${TOKENS.border}`, fontSize: 24, fontWeight: 800, color: TOKENS.inkSecondary }}>
              <StudioVectorIcon name="moon" color={TOKENS.inkSecondary} size={22} />
              <span>{d.sleepLabel || '平時完全休眠 (0 消耗)'}</span>
            </div>
            <span style={{ fontSize: 32, color: TOKENS.amber, fontWeight: 900 }}>──→</span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '14px 28px', borderRadius: 14, background: TOKENS.amber, color: '#141416', fontSize: 25, fontWeight: 900, boxShadow: '0 0 28px rgba(254,138,0,0.45)' }}>
              <StudioVectorIcon name="bell" color="#141416" size={23} />
              <span>{d.triggerLabel || '外部事件 / Webhook 觸發'}</span>
            </div>
            <span style={{ fontSize: 32, color: TOKENS.emeraldMint, fontWeight: 900 }}>──→</span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '14px 28px', borderRadius: 14, background: TOKENS.emerald, color: TOKENS.ink, fontSize: 25, fontWeight: 900 }}>
              <StudioVectorIcon name="zap" color={TOKENS.ink} size={23} />
              <span>{d.wakeLabel || '1 秒喚醒精準執行'}</span>
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 29. binary_decision_tree — Universal Orthogonal Yes/No Decision Tree + Cost/Tradeoff Bar
export const PrimitiveBinaryDecisionTree: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const rightF = getBeatFrame(scene, d.rightClause ?? 1, fps, 0.45);
  const leftP = settle(spring({ frame, fps, config: SPRING_SNAPPY }));
  const rightP = settle(spring({ frame: frame - rightF, fps, config: SPRING_SNAPPY }));
  const showRight = frame >= rightF - 2;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ width: 1420, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0, transform: 'translateY(-14px)' }}>
        <div style={{ padding: '16px 46px', borderRadius: 999, background: TOKENS.cardElevated, border: `2px solid ${TOKENS.amber}`, fontSize: 30, fontWeight: 900, color: TOKENS.ink, opacity: leftP }}>
          {d.question || '執行路徑與目標已經確定了嗎？'}
        </div>

        <svg width={960} height={92} viewBox="0 0 960 92">
          <path d="M 480 0 V 42 H 190 V 90" fill="none" stroke={TOKENS.emeraldMint} strokeWidth="3" />
          <path d="M 480 42 H 770 V 90" fill="none" stroke={showRight ? TOKENS.amber : '#4A4A4E'} strokeWidth="3" />
        </svg>

        <div style={{ width: 1260, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 64 }}>
          <div style={{ background: TOKENS.card, border: `2px solid ${TOKENS.emeraldMint}`, borderRadius: 20, padding: '28px 34px', display: 'flex', flexDirection: 'column', gap: 12, opacity: leftP }}>
            <span style={{ alignSelf: 'flex-start', padding: '4px 16px', borderRadius: 999, background: TOKENS.emeraldSoft, color: TOKENS.emeraldMint, fontSize: 19, fontWeight: 800 }}>
              ✓ {d.leftBranchLabel || '已確定 · 追求效率'}
            </span>
            <div style={{ fontSize: 32, fontWeight: 900, color: TOKENS.ink }}>{d.leftTitle || '單一專職通道直接執行'}</div>
            <div style={{ fontSize: 22, fontWeight: 600, color: TOKENS.inkSecondary }}>{d.leftDetail || '路徑最短、延遲最低、資源消耗最省'}</div>
          </div>

          <div style={{ background: TOKENS.card, border: `2px solid ${showRight ? TOKENS.amber : TOKENS.border}`, borderRadius: 20, padding: '28px 34px', display: 'flex', flexDirection: 'column', gap: 12, opacity: showRight ? rightP : 0.2 }}>
            <span style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 16px', borderRadius: 999, background: TOKENS.amberSoft, color: TOKENS.amber, fontSize: 19, fontWeight: 800 }}>
              <StudioVectorIcon name="zap" color={TOKENS.amber} size={17} />
              <span>{d.rightBranchLabel || '不確定 · 需要抓盲點'}</span>
            </span>
            <div style={{ fontSize: 32, fontWeight: 900, color: TOKENS.ink }}>{d.rightTitle || '多視角交叉評估決策'}</div>
            <div style={{ fontSize: 22, fontWeight: 600, color: TOKENS.inkSecondary }}>{d.rightDetail || '暴露跨領域盲點，但算力與時間成本較高'}</div>
          </div>
        </div>

        {d.footerWarning && showRight && (
          <div style={{ marginTop: 26, padding: '10px 30px', borderRadius: 999, background: TOKENS.coralSoft, border: `1.5px solid ${TOKENS.coralBorder}`, color: TOKENS.coral, fontSize: 21, fontWeight: 800, opacity: rightP }}>
            {d.footerWarning}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};
