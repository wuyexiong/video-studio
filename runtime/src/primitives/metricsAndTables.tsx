import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { SPRING_BOUNCE, SPRING_SILKY, SPRING_SNAPPY, TOKENS, Tone, settle, tonePalette } from '../theme/tokens';
import { isStudioVectorIconKey, StudioVectorIcon, GaugeVectorIcon } from '../core/icons';
import { formatRollingMetric, FocusTarget, resolveFocusedTarget, getSmoothClauseValue, getBeatFrame, getActiveClauseIdx } from '../core/motion';
import type { StudioScene } from '../core/types';
import { ArcGaugeThresholdTripwireMode } from './extendedModes';

// 3. dot_matrix_stat — Diagonal Wave-Ripple Dot Grid + Kinetic Rolling Counter + Clause-Synced Badges
export const PrimitiveDotMatrixStat: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const rawTotal = Number(d.totalDots);
  const clampedRawTotal = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.min(600, Math.max(1, Math.round(rawTotal))) : 0;
  const hasExplicitTotal = clampedRawTotal > 0;
  const cols = Math.max(
    1,
    Math.min(
      40,
      Math.round(
        Number(
          d.cols ||
            (hasExplicitTotal
              ? clampedRawTotal <= 100
                ? Math.max(5, Math.round(Math.sqrt(clampedRawTotal)))
                : 20
              : 20)
        ) || 20
      )
    )
  );
  const rows = Math.max(
    1,
    Math.min(
      25,
      Math.round(Number(d.rows || (hasExplicitTotal ? Math.max(1, Math.ceil(clampedRawTotal / cols)) : 10)) || 10)
    )
  );
  const totalDots = Math.max(1, Math.min(600, hasExplicitTotal && !d.cols && !d.rows ? clampedRawTotal : cols * rows));
  const cellSize = cols <= 12 ? 36 : 26;
  const cellGap = cols <= 12 ? 14 : 12;
  const labelText = String(d.metricLabel ?? d.statLabel ?? '');
  const rawHighlight = d.highlightDots !== undefined ? Number(d.highlightDots) : 4;
  const activeCount = Math.max(0, Math.min(totalDots, Number.isFinite(rawHighlight) ? rawHighlight : 4));
  const pal = tonePalette(d.tone || 'amber');
  const beat2 = getBeatFrame(scene, 1, fps, 0.35);
  const beat3 = getBeatFrame(scene, Math.min(2, scene.clauses.length - 1), fps, 0.62);
  const activeClause = getActiveClauseIdx(scene, frame, fps);

  const gridEnter = spring({ frame, fps, config: SPRING_SILKY });
  const statEnter = spring({ frame: frame - Math.min(10, beat2), fps, config: SPRING_SILKY });
  const countProgress = interpolate(frame, [6, Math.max(28, beat2 + 16)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const badges: string[] = Array.isArray(d.badges) ? d.badges : [];
  const litThresholdIdx = totalDots - activeCount;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 76,
          transform: 'translateY(-22px)',
          maxWidth: 1680,
          padding: '0 80px',
        }}
      >
        <div style={{ opacity: gridEnter, flexShrink: 0 }}>
          {d.gridCaption && (
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 22, color: TOKENS.inkSecondary, marginBottom: 16 }}>
              {d.gridCaption}
            </div>
          )}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${cols}, ${cellSize}px)`,
              gap: cellGap,
            }}
          >
            {Array.from({ length: totalDots }).map((_, idx) => {
              const r = Math.floor(idx / cols);
              const c = idx % cols;
              const diagDelay = (r + c) * 0.75;
              const dotElapsed = frame - diagDelay;
              const dotAppear = dotElapsed >= 42 ? 1 : dotElapsed <= -2 ? 0 : spring({ frame: dotElapsed, fps, config: SPRING_BOUNCE });
              const shouldLight = idx >= litThresholdIdx;
              const lightOrder = Math.max(0, idx - litThresholdIdx);
              const lightFrame = 8 + (lightOrder / Math.max(1, activeCount)) * 24;
              const lightElapsed = frame - lightFrame;
              const lightP = shouldLight
                ? lightElapsed >= 42 ? 1 : lightElapsed <= -2 ? 0 : spring({ frame: lightElapsed, fps, config: SPRING_BOUNCE })
                : 0;
              const pulse = shouldLight && frame > lightFrame + 12 ? 1 + Math.sin((frame + idx) / 15) * 0.06 : 1;
              const size = interpolate(lightP, [0, 1], [cols <= 12 ? 13 : 10, cols <= 12 ? 22 : 18]) * pulse;

              return (
                <div
                  key={idx}
                  style={{
                    width: size,
                    height: size,
                    borderRadius: '50%',
                    background: lightP > 0.15 ? pal.fg : '#48484C',
                    boxShadow: lightP > 0.3 ? `0 0 ${Math.round(16 * lightP)}px ${pal.fg}` : 'none',
                    placeSelf: 'center',
                    opacity: dotAppear,
                    transform: `scale(${dotAppear})`,
                  }}
                />
              );
            })}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            opacity: statEnter,
            transform: `translateY(${interpolate(statEnter, [0, 1], [22, 0])}px)`,
          }}
        >
          <div
            style={{
              fontFamily: TOKENS.fontMono,
              fontSize: 110,
              fontWeight: 800,
              color: pal.fg,
              lineHeight: 1,
              textShadow: `0 12px 36px ${pal.bg}`,
              whiteSpace: 'nowrap',
            }}
          >
            {formatRollingMetric(String(d.metricValue ?? d.statValue ?? '0.2%'), countProgress)}
          </div>
          <div
            style={{
              fontSize: labelText.length <= 14 ? 36 : 31,
              fontWeight: 800,
              color: TOKENS.ink,
              marginTop: 18,
              lineHeight: 1.35,
              textWrap: 'balance' as any,
            }}
          >
            {labelText}
          </div>
          {badges.length > 0 && (
            <div style={{ display: 'flex', gap: 14, marginTop: 22, flexWrap: 'wrap' }}>
              {badges.map((b, i) => {
                const bStart = i === 0 ? beat2 : beat3;
                const bP = spring({ frame: frame - bStart, fps, config: SPRING_BOUNCE });
                const isFocused = activeClause >= i + 1;
                return (
                  <span
                    key={i}
                    style={{
                      padding: '8px 20px',
                      borderRadius: 999,
                      border: `1.5px solid ${isFocused ? pal.fg : pal.border}`,
                      background: pal.bg,
                      color: pal.fg,
                      fontFamily: TOKENS.fontMono,
                      fontSize: 20,
                      fontWeight: 700,
                      opacity: bP,
                      transform: bP >= 0.995 ? 'none' : `translate3d(0, ${interpolate(bP, [0, 1], [14, 0]).toFixed(2)}px, 0)`,
                      boxShadow: isFocused ? `0 8px 22px rgba(0,0,0,0.32)` : 'none',
                    }}
                  >
                    {b}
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

// 5. matrix_compare — Bidirectional Smooth Column & Sub-Item Spotlight Matrix
export const PrimitiveMatrixCompare: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cols: Array<{ header: string; tone?: Tone; items: Array<{ title: string; detail?: string; badge?: string }> }> =
    Array.isArray(scene.data?.columns) ? scene.data.columns.slice(0, 3) : [];
  const customFocus: FocusTarget[] | undefined = scene.data?.clauseFocus;
  const itemFocusMap: Array<number | [number, number] | null> | undefined = scene.data?.itemFocus;
  const numClauses = Math.max(1, (scene.clauses || []).length);

  const defaultColTarget = (c: number): FocusTarget => {
    if (Array.isArray(customFocus) && customFocus[c] !== undefined) return customFocus[c];
    if (cols.length === 2 && numClauses === 4) {
      if (c === 0) return 'overview';
      if (c === 1) return 0;
      if (c === 2) return 1;
      return 'all';
    }
    if (cols.length === 3 && numClauses === 4) {
      if (c < 3) return c;
      return 'all';
    }
    return resolveFocusedTarget(c, numClauses, cols.length);
  };

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 110px' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.max(1, cols.length)}, 1fr)`,
          gap: 26,
          width: '100%',
          maxWidth: 1640,
          transform: 'translateY(-22px)',
        }}
      >
        {cols.map((col, cIdx) => {
          const enter = settle(spring({ frame: frame - cIdx * 6, fps, config: SPRING_SILKY }));
          const pal = tonePalette(col.tone || 'neutral');
          const tinted = col.tone && col.tone !== 'neutral';

          const focusW = getSmoothClauseValue(scene, frame, fps, (c) => {
            const t = defaultColTarget(c);
            return t === 'all' || t === cIdx ? 1 : 0;
          });
          const visW = getSmoothClauseValue(scene, frame, fps, (c) => {
            const t = defaultColTarget(c);
            if (t === 'all' || t === cIdx) return 1;
            if (t === 'overview') return 0.88;
            return 0.50;
          });
          const liftY = enter === 1 ? -6 * focusW : interpolate(enter, [0, 1], [22, -6 * focusW]);
          const barWidthPct = Math.round(24 + 48 * focusW);

          return (
            <div
              key={cIdx}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
                padding: '20px 18px',
                borderRadius: 20,
                background: `rgba(255, 255, 255, ${(0.03 * focusW).toFixed(3)})`,
                border: `1.5px solid ${focusW > 0.45 ? pal.border : 'rgba(255,255,255,0.06)'}`,
                opacity: enter * visW,
                transform: Math.abs(liftY) < 0.05 ? 'none' : `translate3d(0, ${liftY.toFixed(2)}px, 0)`,
                boxShadow: focusW > 0.05 ? `0 24px 56px rgba(0,0,0,${(0.44 * focusW).toFixed(2)})` : 'none',
              }}
            >
              <div
                style={{
                  height: 4,
                  width: `${barWidthPct}%`,
                  alignSelf: 'center',
                  borderRadius: 999,
                  background: focusW > 0.35 ? pal.fg : TOKENS.border,
                  marginBottom: 2,
                }}
              />
              <div style={{ fontSize: 28, fontWeight: 800, color: pal.fg, textAlign: 'center', marginBottom: 4 }}>
                {col.header}
              </div>
              {(col.items || []).map((it, rIdx) => {
                const itemP = settle(spring({ frame: frame - (cIdx * 6 + rIdx * 5 + 4), fps, config: SPRING_SILKY }));
                const subFocusW = Array.isArray(itemFocusMap)
                  ? getSmoothClauseValue(scene, frame, fps, (c) => {
                      const entry = itemFocusMap[c];
                      if (entry === null || entry === undefined || entry === -1) return 1;
                      if (typeof entry === 'number') {
                        const activeCol = defaultColTarget(c);
                        if (activeCol === 'overview' || activeCol === 'all') return entry === rIdx ? 1 : 0.58;
                        return activeCol === cIdx ? (entry === rIdx ? 1 : 0.58) : 1;
                      }
                      if (Array.isArray(entry)) {
                        if (entry[0] !== cIdx) return 1;
                        return entry[1] === rIdx ? 1 : 0.58;
                      }
                      return 1;
                    })
                  : 1;
                const itemActive = focusW > 0.5 && subFocusW > 0.8;

                return (
                  <div
                    key={rIdx}
                    style={{
                      background: tinted ? pal.bg : TOKENS.card,
                      border: `1.5px solid ${itemActive && tinted ? pal.fg : tinted ? pal.border : TOKENS.border}`,
                      borderLeft: !tinted ? `4px solid ${itemActive ? TOKENS.amber : TOKENS.border}` : undefined,
                      borderRadius: 14,
                      padding: '20px 22px',
                      opacity: itemP * subFocusW,
                      transform: itemP === 1 ? 'none' : `translate3d(0, ${interpolate(itemP, [0, 1], [12, 0]).toFixed(2)}px, 0)`,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                      <span
                        style={{
                          fontSize: it.detail ? 26 : 29,
                          fontWeight: 800,
                          color: TOKENS.ink,
                          textWrap: 'balance' as any,
                        }}
                      >
                        {it.title}
                      </span>
                      {it.badge && (
                        <span
                          style={{
                            padding: '4px 14px',
                            borderRadius: 999,
                            background: itemActive ? pal.fg : pal.bg,
                            border: `1px solid ${pal.border}`,
                            color: itemActive ? '#141416' : pal.fg,
                            fontFamily: TOKENS.fontMono,
                            fontSize: 16,
                            fontWeight: 800,
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                          }}
                        >
                          {it.badge}
                        </span>
                      )}
                    </div>
                    {it.detail && (
                      <div style={{ fontFamily: TOKENS.fontMono, fontSize: 19, color: TOKENS.inkSecondary, marginTop: 8, lineHeight: 1.4 }}>
                        {it.detail}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 9. ranked_bars — Smart Beat-Aligned Progress Bars + Bidirectional Smooth Spotlight
export const PrimitiveRankedBars: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const bars: Array<{ label: string; pct: number; valueText: string; tone?: Tone }> = Array.isArray(d.bars)
    ? d.bars
    : [];
  const customFocus: FocusTarget[] | undefined = d.clauseFocus;
  const numClauses = Math.max(1, scene.clauses.length);

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ width: 1320, transform: 'translateY(-22px)', display: 'flex', flexDirection: 'column', gap: 20 }}>
        {d.heading && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
            <span style={{ fontSize: 38, fontWeight: 800, color: TOKENS.ink }}>{d.heading}</span>
            {d.heroStat && (
              <span style={{ fontFamily: TOKENS.fontMono, fontSize: 46, fontWeight: 800, color: TOKENS.amber }}>
                {formatRollingMetric(
                  String(d.heroStat),
                  interpolate(frame, [0, 26], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
                )}
              </span>
            )}
          </div>
        )}
        {bars.map((b, idx) => {
          const startF = idx * 7;
          const p = settle(spring({ frame: frame - startF, fps, config: SPRING_SILKY }));
          const focusW = getSmoothClauseValue(scene, frame, fps, (c) => {
            const t = resolveFocusedTarget(c, numClauses, bars.length, customFocus);
            return t === 'all' || t === idx ? 1 : 0;
          });
          const visW = getSmoothClauseValue(scene, frame, fps, (c) => {
            const t = resolveFocusedTarget(c, numClauses, bars.length, customFocus);
            if (t === 'all' || t === idx) return 1;
            if (t === 'overview') return 0.88;
            return 0.66;
          });
          const pal = tonePalette(b.tone || (idx === 0 ? 'amber' : 'neutral'));
          const widthPct = Math.max(2, Math.min(100, Number(b.pct ?? 0))) * p;
          const barColor = pal.fg === TOKENS.ink ? '#8E8E98' : pal.fg;
          const slideX = p === 1 ? 8 * focusW : interpolate(p, [0, 1], [-18, 8 * focusW]);

          return (
            <div
              key={idx}
              style={{
                background: focusW > 0.35 ? TOKENS.cardElevated : TOKENS.card,
                border: `1.5px solid ${focusW > 0.45 ? pal.fg : TOKENS.border}`,
                borderRadius: 16,
                padding: '18px 24px',
                opacity: p * visW,
                transform: Math.abs(slideX) < 0.05 ? 'none' : `translate3d(${slideX.toFixed(2)}px, 0, 0)`,
                boxShadow: focusW > 0.05 ? `0 18px 44px rgba(0,0,0,${(0.38 * focusW).toFixed(2)})` : 'none',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ fontSize: 25, fontWeight: 700, color: TOKENS.ink }}>{b.label || ''}</span>
                <span style={{ fontFamily: TOKENS.fontMono, fontSize: 25, fontWeight: 800, color: pal.fg }}>
                  {formatRollingMetric(b.valueText ?? '', p)}
                </span>
              </div>
              <div style={{ height: 14, background: '#202022', borderRadius: 999, overflow: 'hidden', position: 'relative' }}>
                <div
                  style={{
                    width: `${widthPct}%`,
                    height: '100%',
                    background: barColor,
                    borderRadius: 999,
                    boxShadow: focusW > 0.3 ? `0 0 ${Math.round(16 * focusW)}px ${barColor}` : 'none',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 20. row_permission_table — Horizontal Role Permission Matrix with ✓ Allowed & ✗ Blocked Pills (sec_06_15.jpg)
export const PrimitiveRowPermissionTable: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const rows: Array<{
    icon?: string;
    role: string;
    sub?: string;
    allowed: string[];
    blocked: string[];
    stepClause?: number;
  }> = Array.isArray(d.rows)
    ? d.rows
    : [
        { icon: 'user', role: '路人訪客', sub: '未註冊', allowed: ['公開首頁'], blocked: ['影片 / 專案', '系統後台'], stepClause: 0 },
        { icon: 'eye', role: '免費用戶', sub: '已註冊', allowed: ['自己的短影片'], blocked: ['別人的專案', '付費功能', '後台'], stepClause: 1 },
        { icon: 'sparkles', role: '付費用戶', sub: '已買點數', allowed: ['自己的長影片', '付費點數'], blocked: ['系統後台'], stepClause: 2 },
        { icon: 'cog', role: '管理員', sub: '最高權限', allowed: ['後台數據', '伺服器設定'], blocked: [], stepClause: 3 },
      ];

  const activeClause = getActiveClauseIdx(scene, frame, fps);

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ width: 1520, display: 'flex', flexDirection: 'column', gap: 14, transform: `translateY(${d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0) ? 24 : -16}px)` }}>
        {/* Table Header Row */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '320px 1fr 1fr',
            padding: '0 28px 12px',
            borderBottom: `2.5px solid ${TOKENS.amber}`,
            fontSize: 26,
            fontWeight: 900,
            color: TOKENS.amber,
          }}
        >
          <span>{d.col1Header || '角色'}</span>
          <span>{d.col2Header || '可以碰'}</span>
          <span>{d.col3Header || '不能碰'}</span>
        </div>

        {/* Progressive Role Rows */}
        {rows.map((rw, idx) => {
          const rStartF = (rw.stepClause ?? idx) === 0 ? 2 : getBeatFrame(scene, rw.stepClause ?? idx, fps);
          const rp = spring({ frame: frame - rStartF, fps, config: SPRING_SNAPPY });
          const isShown = frame >= rStartF - 2;
          const isCurrent = activeClause === (rw.stepClause ?? idx);

          return (
            <div
              key={idx}
              style={{
                display: 'grid',
                gridTemplateColumns: '320px 1fr 1fr',
                alignItems: 'center',
                padding: '20px 28px',
                borderRadius: 16,
                background: isCurrent ? '#323237' : '#29292D',
                border: `1.5px solid ${isCurrent ? TOKENS.amberBorder : TOKENS.border}`,
                opacity: isShown ? rp : 0.15,
                transform: `translateX(${interpolate(rp, [0, 1], [20, 0])}px)`,
              }}
            >
              {/* Col 1: Role */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                {!rw.icon || isStudioVectorIconKey(rw.icon) ? (
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      background: isCurrent ? TOKENS.amberSoft : TOKENS.cardElevated,
                      border: `1px solid ${isCurrent ? TOKENS.amberBorder : TOKENS.border}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <StudioVectorIcon
                      name={rw.icon || 'user'}
                      color={isCurrent ? TOKENS.amber : TOKENS.inkSecondary}
                      size={24}
                    />
                  </div>
                ) : (
                  <span style={{ fontSize: 32 }}>{rw.icon}</span>
                )}
                <div>
                  <div style={{ fontSize: 30, fontWeight: 900, color: TOKENS.ink }}>{rw.role}</div>
                  {rw.sub && <div style={{ fontSize: 18, fontWeight: 700, color: TOKENS.inkSecondary }}>{rw.sub}</div>}
                </div>
              </div>

              {/* Col 2: Allowed Green Pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                {(rw.allowed || []).map((al, aIdx) => (
                  <span
                    key={aIdx}
                    style={{
                      padding: '8px 22px',
                      borderRadius: 999,
                      background: TOKENS.emeraldSoft,
                      border: `1.5px solid ${TOKENS.emerald}`,
                      color: TOKENS.emerald,
                      fontSize: 23,
                      fontWeight: 800,
                    }}
                  >
                    ✓ {al}
                  </span>
                ))}
              </div>

              {/* Col 3: Blocked Coral Pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                {(rw.blocked || []).map((bl, bIdx) => (
                  <span
                    key={bIdx}
                    style={{
                      padding: '8px 22px',
                      borderRadius: 999,
                      background: TOKENS.coralSoft,
                      border: `1.5px solid ${TOKENS.coral}`,
                      color: TOKENS.coral,
                      fontSize: 23,
                      fontWeight: 800,
                    }}
                  >
                    ✗ {bl}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 21. acronym_token_slot — Next-Token Cloze Prediction Slot + Probability Bars OR Acronym Letter Unpack (grid_v1_llm.jpg)
export const PrimitiveAcronymTokenSlot: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const mode = d.mode || 'token_slot';

  if (mode === 'acronym_cards') {
    const letters: Array<{ char: string; full: string; zh: string; stepClause?: number; highlight?: boolean }> = Array.isArray(d.letters)
      ? d.letters
      : [
          { char: 'R', full: 'Reinforcement', zh: '強化', stepClause: 0 },
          { char: 'L', full: 'Learning', zh: '學習', stepClause: 0 },
          { char: 'H', full: 'Human', zh: '人類', stepClause: 1, highlight: true },
          { char: 'F', full: 'Feedback', zh: '回饋', stepClause: 1, highlight: true },
        ];

    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 28, transform: 'translateY(16px)' }}>
          {letters.map((lt, idx) => {
            const stF = (lt.stepClause ?? 0) === 0 ? idx * 5 : getBeatFrame(scene, lt.stepClause ?? 0, fps);
            const p = spring({ frame: frame - stF, fps, config: SPRING_SNAPPY });
            const isHighlighted = typeof lt.highlight === 'boolean' ? lt.highlight : letters.length === 4 ? idx >= 2 : idx === 0;
            return (
              <div
                key={idx}
                style={{
                  width: 280,
                  padding: '34px 24px',
                  borderRadius: 20,
                  background: isHighlighted ? '#312B22' : '#26262B',
                  border: `2.5px solid ${isHighlighted ? TOKENS.amber : TOKENS.border}`,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 16,
                  opacity: p,
                  transform: `translateY(${interpolate(p, [0, 1], [24, 0])}px)`,
                }}
              >
                <div style={{ fontFamily: TOKENS.fontMono, fontSize: 82, fontWeight: 900, color: isHighlighted ? TOKENS.amber : TOKENS.ink }}>
                  {lt.char}
                </div>
                <div style={{ fontFamily: TOKENS.fontMono, fontSize: 24, fontWeight: 700, color: TOKENS.inkSecondary }}>{lt.full}</div>
                <div style={{ padding: '6px 20px', borderRadius: 999, background: isHighlighted ? TOKENS.amberSoft : TOKENS.card, color: isHighlighted ? TOKENS.amber : TOKENS.ink, fontSize: 24, fontWeight: 800 }}>
                  {lt.zh}
                </div>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
    );
  }

  // Default: "token_slot" (Next-Token Cloze Prediction + Probability Distribution, grid_v1_llm.jpg Row 1 Col 3-4)
  const tokens: string[] = Array.isArray(d.tokens) ? d.tokens : ['今天', '出門', '記得', '帶傘', '，', '因為', '外面', '正在'];
  const candidates: Array<{ word: string; pct: number }> = Array.isArray(d.candidates)
    ? d.candidates
    : [
        { word: '下雨', pct: 72 },
        { word: '刮風', pct: 19 },
        { word: '下雪', pct: 9 },
      ];
  const probF = getBeatFrame(scene, 1, fps, 0.42);
  const fillF = getBeatFrame(scene, Math.min(2, scene.clauses.length - 1), fps, 0.72);
  const probP = spring({ frame: frame - probF, fps, config: SPRING_SNAPPY });
  const isFilled = frame >= fillF;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 44, transform: 'translateY(18px)' }}>
        {/* Token Stream Row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
          {tokens.map((tk, idx) => {
            const tp = spring({ frame: frame - idx * 3, fps, config: SPRING_SNAPPY });
            return (
              <div
                key={idx}
                style={{
                  padding: '16px 24px',
                  borderRadius: 12,
                  background: '#323237',
                  border: `1.5px solid ${TOKENS.border}`,
                  fontSize: 32,
                  fontWeight: 800,
                  color: TOKENS.ink,
                  opacity: tp,
                }}
              >
                {tk}
              </div>
            );
          })}

          {/* Target Prediction Slot [ ? ] -> [ 下雨 ] */}
          <div
            style={{
              padding: '16px 32px',
              borderRadius: 12,
              background: isFilled ? TOKENS.amber : '#342E24',
              border: `2.5px solid ${TOKENS.amber}`,
              fontSize: 34,
              fontWeight: 900,
              color: isFilled ? '#141416' : TOKENS.amber,
              boxShadow: '0 0 32px rgba(245, 158, 11, 0.45)',
            }}
          >
            {isFilled ? candidates[0]?.word || '下雨' : '？'}
          </div>
        </div>

        {/* Bottom Parameters Matrix -> Candidate Probability Bars */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 56, opacity: probP }}>
          <div style={{ width: 240, padding: '22px', borderRadius: 16, background: '#212125', border: `1.5px solid ${TOKENS.amberBorder}`, textAlign: 'center' }}>
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 20, fontWeight: 800, color: TOKENS.amber, marginBottom: 8 }}>
              {d.paramTitle || 'parameters.bin'}
            </div>
            <div style={{ fontFamily: TOKENS.fontMono, fontSize: 15, color: TOKENS.inkMuted, lineHeight: 1.5 }}>
              0.418 -0.102 0.891<br />
              0.012  0.774 -0.331<br />
              -0.512 0.640  0.128
            </div>
          </div>

          <div style={{ fontSize: 36, color: TOKENS.amber, fontWeight: 900 }}>──→</div>

          <div style={{ width: 520, background: '#25252A', padding: '24px 30px', borderRadius: 18, border: `1.5px solid ${TOKENS.border}`, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {candidates.map((cd, cIdx) => (
              <div key={cIdx} style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
                <span style={{ width: 90, fontSize: 25, fontWeight: 800, color: cIdx === 0 ? TOKENS.amber : TOKENS.inkSecondary }}>
                  {cd.word}
                </span>
                <div style={{ flex: 1, height: 16, background: '#18181B', borderRadius: 999, overflow: 'hidden' }}>
                  <div style={{ width: `${cd.pct * probP}%`, height: '100%', background: cIdx === 0 ? TOKENS.amber : '#71717A', borderRadius: 999 }} />
                </div>
                <span style={{ width: 70, fontFamily: TOKENS.fontMono, fontSize: 22, fontWeight: 800, color: cIdx === 0 ? TOKENS.amber : TOKENS.inkSecondary, textAlign: 'right' }}>
                  {cd.pct}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 22. metaphor_canvas — Rotary Weight Parameter Tuning Panel
export const PrimitiveMetaphorCanvas: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const cols = Math.max(3, Math.min(10, Number(d.cols ?? 9)));
  const rows = Math.max(2, Math.min(4, Number(d.rows ?? 3)));
  const total = cols * rows;
  const enterP = settle(spring({ frame, fps, config: SPRING_SILKY }));

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 32, transform: 'translateY(20px)', opacity: enterP }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${cols}, 96px)`,
            gap: 22,
            padding: '36px 44px',
            borderRadius: 24,
            background: '#222226',
            border: `2px solid ${TOKENS.border}`,
            boxShadow: '0 26px 64px rgba(0,0,0,0.48)',
          }}
        >
          {Array.from({ length: total }).map((_, idx) => {
            const baseAngle = ((idx * 47) % 260) - 130;
            const animAngle = baseAngle + Math.sin(frame / 14 + idx) * 42;
            return (
              <div
                key={idx}
                style={{
                  width: 82,
                  height: 82,
                  borderRadius: '50%',
                  background: 'radial-gradient(circle at 35% 35%, #3A3A40, #1C1C20)',
                  border: `2.5px solid ${idx % 4 === 0 ? TOKENS.amber : '#52525B'}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 8px 20px rgba(0,0,0,0.45)',
                }}
              >
                <div
                  style={{
                    width: 4,
                    height: 34,
                    background: idx % 4 === 0 ? TOKENS.amber : TOKENS.ink,
                    borderRadius: 999,
                    transformOrigin: 'bottom center',
                    transform: `translateY(-14px) rotate(${animAngle}deg)`,
                  }}
                />
              </div>
            );
          })}
        </div>
        <div style={{ fontSize: 26, fontWeight: 800, color: TOKENS.amber }}>
          {d.caption || '數百億個權重參數 = 數百億顆反覆微調角度的旋鈕'}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 27. arc_gauge_audit — Exact 240° Dual Contrast Gauges (Vector Icon + Numeric %) OR High-Speed Scan with Named Audit Items
export const PrimitiveArcGaugeAudit: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const mode = d.mode || 'dual_compare';
  if (mode === 'threshold_tripwire') {
    return <ArcGaugeThresholdTripwireMode scene={scene} />;
  }
  const beat2 = getBeatFrame(scene, 1, fps, 0.44);
  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const p2 = settle(spring({ frame: frame - beat2, fps, config: SPRING_SNAPPY }));

  if (mode === 'speed_scan') {
    const scanStarted = frame >= beat2 - 2;
    // Exact 240° arc (r=152, cx=200, cy=196, -210° to +30° -> length = 152 * 4π/3 = 636.70)
    const SCAN_ARC_LEN = 152 * ((4 * Math.PI) / 3);
    const targetGaugeRatio = Math.max(0.08, Math.min(1, Number(d.gaugePct ?? 94) / 100));
    const rawScanItems: Array<string | { label: string; meta?: string }> = Array.isArray(d.scanItems)
      ? d.scanItems
      : [
          { label: '輸入結構與欄位完整性校驗', meta: 'SCHEMA OK' },
          { label: '關鍵邊界條件與空值防護', meta: 'GUARDED' },
          { label: '端側響應延遲預算達標', meta: '< 180ms' },
          { label: '權限隔離與敏感欄位脫敏', meta: 'VERIFIED' },
          { label: '輸出結果一致性與簽章核對', meta: '0 DRIFT' },
        ];
    const cleanGaugeVal = String(d.gaugeValue || '0.18s').replace(/^⚡\s*/, '');
    const activeCol = scanStarted ? TOKENS.emeraldMint : TOKENS.amber;
    let passedCount = 0;
    rawScanItems.forEach((_, idx) => {
      if (frame >= beat2 + idx * 4) passedCount++;
    });

    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 76, transform: 'translateY(-10px)' }}>
          <div style={{ position: 'relative', width: 400, height: 360, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width={400} height={360} viewBox="0 0 400 360">
              <path d="M 68.36 272 A 152 152 0 1 1 331.64 272" fill="none" stroke="#3B3B3F" strokeWidth="22" strokeLinecap="round" />
              <path
                d="M 68.36 272 A 152 152 0 1 1 331.64 272"
                fill="none"
                stroke={activeCol}
                strokeWidth="22"
                strokeLinecap="round"
                strokeDasharray={SCAN_ARC_LEN}
                strokeDashoffset={SCAN_ARC_LEN * (1 - targetGaugeRatio * p1)}
              />
            </svg>
            <div style={{ position: 'absolute', top: 112, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <GaugeVectorIcon kind={d.gaugeIcon || 'bolt'} color={activeCol} size={36} />
              <span style={{ fontFamily: TOKENS.fontMono, fontSize: 52, fontWeight: 900, color: TOKENS.ink, lineHeight: 1.05 }}>
                {formatRollingMetric(cleanGaugeVal, p1)}
              </span>
              <span style={{ fontSize: 21, fontWeight: 700, color: activeCol }}>{d.gaugeLabel || '毫秒級自動掃描'}</span>
            </div>
          </div>

          <div
            style={{
              width: 720,
              background: TOKENS.card,
              border: `1.5px solid ${scanStarted ? TOKENS.emeraldBorder : TOKENS.border}`,
              borderRadius: 20,
              padding: '26px 32px',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              boxShadow: '0 24px 60px rgba(0,0,0,0.45)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 10, borderBottom: `1px solid ${TOKENS.border}` }}>
              <span style={{ fontSize: 22, fontWeight: 800, color: TOKENS.ink }}>
                {d.scanTitle || '即時自動核驗清單'}
              </span>
              <span style={{ fontFamily: TOKENS.fontMono, fontSize: 17, fontWeight: 800, color: scanStarted ? TOKENS.emeraldMint : TOKENS.inkSecondary }}>
                {passedCount} / {rawScanItems.length} PASSED
              </span>
            </div>

            {rawScanItems.slice(0, 6).map((rawIt, idx) => {
              const label = typeof rawIt === 'string' ? rawIt : rawIt.label;
              const meta = typeof rawIt === 'string' ? 'PASS' : rawIt.meta || 'PASS';
              const checkF = beat2 + idx * 4;
              const checked = frame >= checkF;
              const rowP = settle(spring({ frame: frame - checkF, fps, config: SPRING_SNAPPY }));
              return (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                    padding: '12px 16px',
                    borderRadius: 12,
                    background: checked ? 'rgba(23, 183, 166, 0.10)' : '#28282B',
                    border: `1px solid ${checked ? TOKENS.emeraldBorder : TOKENS.border}`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <span
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        background: checked ? TOKENS.emeraldMint : '#38383D',
                        border: checked ? 'none' : '1.5px solid #525258',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        transform: checked ? `scale(${interpolate(rowP, [0, 1], [0.82, 1])})` : 'none',
                      }}
                    >
                      {checked && (
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                          <polyline points="3.2 8.4 6.6 11.8 12.8 4.8" stroke="#081D16" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                    </span>
                    <span style={{ fontSize: 21, fontWeight: 700, color: checked ? TOKENS.ink : TOKENS.inkSecondary }}>
                      {label}
                    </span>
                  </div>
                  <span
                    style={{
                      fontFamily: TOKENS.fontMono,
                      fontSize: 15,
                      fontWeight: 800,
                      color: checked ? TOKENS.emeraldMint : TOKENS.inkMuted,
                      padding: '3px 10px',
                      borderRadius: 999,
                      background: checked ? 'rgba(23, 183, 166, 0.14)' : 'rgba(255,255,255,0.03)',
                    }}
                  >
                    {checked ? meta : 'PENDING'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // Exact 240° symmetric arc (r=140, cx=190, cy=178, from -210° to +30° -> true length = 140 * 4π/3 = 586.4306px)
  const DUAL_ARC_LEN = 140 * ((4 * Math.PI) / 3);
  const rawLeftPct = Math.max(1, Math.min(100, Number(d.leftPct ?? 88)));
  const rawRightPct = Math.max(1, Math.min(100, Number(d.rightPct ?? 15)));

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', gap: 116, alignItems: 'center', transform: 'translateY(-6px)' }}>
        {[
          {
            title: d.leftTitle || '讀取與檢索',
            tag: d.leftTag || '寬鬆開放',
            rawPct: rawLeftPct,
            animP: p1,
            col: TOKENS.emeraldMint,
            icon: d.leftIcon || 'eye',
            valOverride: d.leftValueText,
          },
          {
            title: d.rightTitle || '寫入與變更',
            tag: d.rightTag || '嚴格收緊',
            rawPct: rawRightPct,
            animP: p2,
            col: TOKENS.coral,
            icon: d.rightIcon || 'lock',
            valOverride: d.rightValueText,
          },
        ].map((g, idx) => {
          const curRatio = (g.rawPct / 100) * g.animP;
          const displayNum = g.valOverride ? formatRollingMetric(String(g.valOverride), g.animP) : `${Math.round(g.rawPct * g.animP)}%`;
          return (
            <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, opacity: idx === 0 ? p1 : Math.max(0.25, p2) }}>
              <div style={{ position: 'relative', width: 380, height: 286, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width={380} height={286} viewBox="0 0 380 286">
                  <path d="M 68.76 248 A 140 140 0 1 1 311.24 248" fill="none" stroke="#3A3A3E" strokeWidth="20" strokeLinecap="round" />
                  <path
                    d="M 68.76 248 A 140 140 0 1 1 311.24 248"
                    fill="none"
                    stroke={g.col}
                    strokeWidth="20"
                    strokeLinecap="round"
                    strokeDasharray={DUAL_ARC_LEN}
                    strokeDashoffset={DUAL_ARC_LEN * (1 - curRatio)}
                  />
                </svg>
                <div style={{ position: 'absolute', top: 92, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <GaugeVectorIcon kind={g.icon} color={g.col} size={38} />
                  <span style={{ fontFamily: TOKENS.fontMono, fontSize: 56, fontWeight: 900, color: TOKENS.ink, lineHeight: 1.05 }}>
                    {displayNum}
                  </span>
                </div>
              </div>
              <div style={{ fontSize: 36, fontWeight: 900, color: TOKENS.ink }}>{g.title}</div>
              <div style={{ padding: '8px 26px', borderRadius: 999, background: TOKENS.card, border: `1.5px solid ${g.col}`, color: g.col, fontSize: 22, fontWeight: 800 }}>
                {g.tag}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
