import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { SPRING_SILKY, SPRING_SNAPPY, TOKENS, settle } from '../theme/tokens';
import { StudioVectorIcon } from '../core/icons';
import { getBeatFrame } from '../core/motion';
import type { StudioScene } from '../core/types';

// ============================================================================
// NEW PRIMITIVE 1: surface_vs_background_iceberg
// ============================================================================
export const PrimitiveSurfaceVsBackgroundIceberg: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};

  const surfaceSteps: Array<{ title: string; subtitle?: string; icon?: string }> = Array.isArray(d.surfaceSteps)
    ? d.surfaceSteps
    : [
        { title: 'Step 01', icon: 'sparkles' },
        { title: 'Step 02', icon: 'git-pr' },
        { title: 'Step 03', icon: 'package' },
      ];
  const hiddenChecklist: string[] = Array.isArray(d.hiddenChecklist) ? d.hiddenChecklist : [];
  const hiddenRightFlow: Array<{ label: string; icon?: string }> = Array.isArray(d.hiddenRightFlow)
    ? d.hiddenRightFlow
    : [];

  const revealF = getBeatFrame(scene, d.revealClause ?? 1, fps, 0.36);
  const groupF = getBeatFrame(scene, d.groupClause ?? Math.min(2, Math.max(1, scene.clauses.length - 1)), fps, 0.68);

  const enterP = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const revealP = settle(spring({ frame: frame - revealF, fps, config: SPRING_SILKY }));
  const groupP = settle(spring({ frame: frame - groupF, fps, config: SPRING_SNAPPY }));
  const isGrouped = groupP > 0.5;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          width: 1380,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 28,
          transform: 'translateY(-14px)',
          opacity: enterP,
        }}
      >
        {d.surfaceHeading && revealP < 0.85 && (
          <div
            style={{
              fontSize: 44,
              fontWeight: 900,
              color: TOKENS.amber,
              opacity: 1 - revealP,
              height: interpolate(revealP, [0, 1], [54, 0]),
              overflow: 'hidden',
            }}
          >
            {d.surfaceHeading}
          </div>
        )}

        {/* Top Surface Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 26,
            transform: `translateY(${interpolate(revealP, [0, 1], [34, 0]).toFixed(2)}px) scale(${interpolate(
              revealP,
              [0, 1],
              [1.04, 0.92]
            ).toFixed(4)})`,
            opacity: interpolate(revealP, [0, 1], [1, 0.68]),
          }}
        >
          {surfaceSteps.map((st, idx) => {
            const stP = settle(spring({ frame: frame - idx * 5, fps, config: SPRING_SNAPPY }));
            return (
              <React.Fragment key={idx}>
                <div
                  style={{
                    width: 310,
                    minHeight: 156,
                    background: TOKENS.card,
                    border: `1.5px solid ${TOKENS.borderCrisp}`,
                    borderRadius: 20,
                    padding: '22px 26px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 12,
                    position: 'relative',
                    opacity: stP,
                    boxShadow: '0 20px 48px rgba(0,0,0,0.4)',
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      top: 14,
                      left: 16,
                      width: 30,
                      height: 30,
                      borderRadius: '50%',
                      background: TOKENS.amber,
                      color: '#141416',
                      fontFamily: TOKENS.fontMono,
                      fontSize: 16,
                      fontWeight: 900,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {idx + 1}
                  </span>
                  <StudioVectorIcon name={st.icon || 'layers'} color={TOKENS.amber} size={38} />
                  <div style={{ fontSize: 27, fontWeight: 800, color: TOKENS.ink, textAlign: 'center' }}>{st.title}</div>
                  {st.subtitle && (
                    <div style={{ fontSize: 17, fontWeight: 600, color: TOKENS.inkSecondary }}>{st.subtitle}</div>
                  )}
                </div>
                {idx < surfaceSteps.length - 1 && (
                  <svg width="42" height="24" viewBox="0 0 42 24" fill="none">
                    <line x1="2" y1="12" x2="34" y2="12" stroke={TOKENS.inkMuted} strokeWidth="2.4" />
                    <polyline points="27 6 35 12 27 18" stroke={TOKENS.inkMuted} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Hidden Background Iceberg Layer */}
        <div
          style={{
            width: 1240,
            minHeight: 330,
            borderRadius: 24,
            border: isGrouped ? `2.5px solid ${TOKENS.amber}` : `2px dashed ${TOKENS.dashed}`,
            background: isGrouped ? 'rgba(254, 138, 0, 0.05)' : 'rgba(255, 255, 255, 0.018)',
            boxShadow: isGrouped ? '0 24px 64px rgba(0,0,0,0.5), 0 0 36px rgba(254,138,0,0.14)' : 'none',
            padding: '40px 56px 32px',
            position: 'relative',
            opacity: revealP,
            transform: `translateY(${interpolate(revealP, [0, 1], [28, 0]).toFixed(2)}px)`,
            display: 'grid',
            gridTemplateColumns: hiddenRightFlow.length > 0 ? '1.15fr 0.85fr' : '1fr',
            gap: 48,
            alignItems: 'center',
          }}
        >
          {/* Top-Left Layer Pill */}
          <div
            style={{
              position: 'absolute',
              top: -20,
              left: 32,
              padding: '6px 22px',
              borderRadius: 999,
              background: isGrouped ? TOKENS.amber : '#38383C',
              border: `1.5px solid ${isGrouped ? TOKENS.amber : TOKENS.borderCrisp}`,
              color: isGrouped ? '#141416' : TOKENS.inkSecondary,
              fontFamily: TOKENS.fontMono,
              fontSize: 21,
              fontWeight: 900,
              letterSpacing: '0.02em',
            }}
          >
            {isGrouped ? d.systemBadge || d.backgroundLabel || 'SYSTEM' : d.backgroundLabel || 'BACKGROUND'}
          </div>

          {/* Left Automated Checklist */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {(hiddenChecklist.length > 0 ? hiddenChecklist : ['Stage Check 01', 'Stage Check 02', 'Stage Check 03']).map(
              (item, idx) => {
                const chkF = revealF + 6 + idx * 5;
                const checked = frame >= chkF;
                return (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
                    <span
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        background: checked ? TOKENS.emerald : 'transparent',
                        border: `2px solid ${checked ? TOKENS.emeraldNeon : TOKENS.dashed}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {checked && <StudioVectorIcon name="check" color="#FFFFFF" size={18} strokeWidth={2.8} />}
                    </span>
                    <div
                      style={{
                        flex: 1,
                        padding: '10px 18px',
                        borderRadius: 12,
                        background: TOKENS.card,
                        border: `1px solid ${checked ? TOKENS.emeraldBorder : TOKENS.border}`,
                        fontSize: 22,
                        fontWeight: 700,
                        color: checked ? TOKENS.ink : TOKENS.inkSecondary,
                      }}
                    >
                      {item}
                    </div>
                  </div>
                );
              }
            )}
            {d.leftCaption && (
              <div style={{ fontSize: 21, fontWeight: 800, color: TOKENS.inkSecondary, textAlign: 'center', marginTop: 4 }}>
                {d.leftCaption}
              </div>
            )}
          </div>

          {/* Right Automated Flow Column */}
          {hiddenRightFlow.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
              {hiddenRightFlow.map((nd, idx) => (
                <React.Fragment key={idx}>
                  <div
                    style={{
                      minWidth: 250,
                      padding: '16px 26px',
                      borderRadius: 18,
                      background: TOKENS.card,
                      border: `1.5px solid ${isGrouped ? TOKENS.amberBorder : TOKENS.borderCrisp}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 14,
                    }}
                  >
                    <StudioVectorIcon name={nd.icon || 'globe'} color={isGrouped ? TOKENS.amber : TOKENS.ink} size={30} />
                    <span style={{ fontSize: 23, fontWeight: 800, color: TOKENS.ink }}>{nd.label}</span>
                  </div>
                  {idx < hiddenRightFlow.length - 1 && (
                    <svg width="24" height="32" viewBox="0 0 24 32" fill="none">
                      <line x1="12" y1="2" x2="12" y2="26" stroke={TOKENS.amber} strokeWidth="2.5" />
                      <polyline points="6 20 12 28 18 20" stroke={TOKENS.amber} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </React.Fragment>
              ))}
              {d.rightCaption && (
                <div style={{ fontSize: 21, fontWeight: 800, color: TOKENS.inkSecondary, marginTop: 4 }}>{d.rightCaption}</div>
              )}
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// NEW PRIMITIVE 2: git_branch_merge_graph
// ============================================================================
export const PrimitiveGitBranchMergeGraph: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const hasTopHeader = Boolean(d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0));

  const prF = getBeatFrame(scene, d.prClause ?? 1, fps, 0.35);
  const fenceF = getBeatFrame(scene, d.fenceClause ?? Math.min(2, Math.max(1, scene.clauses.length - 1)), fps, 0.62);
  const mergeF =
    typeof d.mergeClause === 'number'
      ? getBeatFrame(scene, d.mergeClause, fps, 0.84)
      : scene.clauses.length >= 4
      ? getBeatFrame(scene, 3, fps, 0.84)
      : 99999;

  const branchP = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const prP = settle(spring({ frame: frame - prF, fps, config: SPRING_SILKY }));
  const fenceP = settle(spring({ frame: frame - fenceF, fps, config: SPRING_SNAPPY }));
  const mergeP = frame >= mergeF ? settle(spring({ frame: frame - mergeF, fps, config: SPRING_SILKY })) : 0;
  const isMerged = mergeP > 0.75;

  const gateChecks: string[] = Array.isArray(d.gateChecks) ? d.gateChecks : [];

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          width: 1520,
          height: 560,
          position: 'relative',
          transform: `translateY(${hasTopHeader ? 42 : -10}px)`,
        }}
      >
        {/* Top Row Context Cards (Actor Task on Left, PR Badge Card on Right) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 48px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            {d.actorLabel && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                <div
                  style={{
                    width: 68,
                    height: 68,
                    borderRadius: '50%',
                    border: `2.5px solid ${TOKENS.amber}`,
                    background: TOKENS.amberSoft,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <StudioVectorIcon name="user" color={TOKENS.ink} size={34} />
                </div>
                <span style={{ fontSize: 21, fontWeight: 800, color: TOKENS.ink }}>{d.actorLabel}</span>
              </div>
            )}
            {d.taskCardTitle && (
              <div
                style={{
                  padding: '16px 28px',
                  borderRadius: 16,
                  background: TOKENS.card,
                  border: `1.5px solid ${TOKENS.amberBorder}`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                }}
              >
                <StudioVectorIcon name={d.taskIcon || 'chart'} color={TOKENS.amber} size={26} />
                <span style={{ fontSize: 25, fontWeight: 800, color: TOKENS.ink }}>{d.taskCardTitle}</span>
              </div>
            )}
          </div>

          {d.prTitle && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 18,
                opacity: prP,
                transform: `translateY(${interpolate(prP, [0, 1], [16, 0]).toFixed(2)}px)`,
              }}
            >
              <div
                style={{
                  padding: '16px 26px',
                  borderRadius: 16,
                  background: TOKENS.card,
                  border: `1.5px solid ${isMerged ? TOKENS.emeraldBorder : TOKENS.borderCrisp}`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 16,
                  position: 'relative',
                  boxShadow: '0 18px 44px rgba(0,0,0,0.42)',
                }}
              >
                <StudioVectorIcon name="git-pr" color={isMerged ? TOKENS.emeraldNeon : TOKENS.ink} size={26} />
                <span style={{ fontSize: 25, fontWeight: 800, color: TOKENS.ink }}>{d.prTitle}</span>
                {d.prNumber && (
                  <span style={{ fontFamily: TOKENS.fontMono, fontSize: 22, color: TOKENS.inkSecondary }}>{d.prNumber}</span>
                )}
                <span
                  style={{
                    padding: '4px 16px',
                    borderRadius: 999,
                    background: isMerged ? TOKENS.violet : TOKENS.emerald,
                    color: '#FFFFFF',
                    fontFamily: TOKENS.fontMono,
                    fontSize: 18,
                    fontWeight: 800,
                  }}
                >
                  {isMerged ? d.mergedStatusLabel || 'Merged' : d.openStatusLabel || 'Open'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Center SVG Git Branch / Lock / Fence / Merge Graph */}
        <svg width={1520} height={310} viewBox="0 0 1520 310" style={{ marginTop: 22, overflow: 'visible' }}>
          {/* Trunk Label & Line */}
          <text x="148" y="218" fill={TOKENS.inkSecondary} fontFamily={TOKENS.fontMono} fontSize="28" fontWeight="700">
            {d.trunkLabel || 'main'}
          </text>
          <line x1="240" y1="208" x2="1160" y2="208" stroke="#B0B0B6" strokeWidth="4.5" strokeLinecap="round" />
          <circle cx="310" cy="208" r="9" fill={TOKENS.canvas} stroke="#FFFFFF" strokeWidth="3.5" />
          <circle cx="460" cy="208" r="9" fill={TOKENS.canvas} stroke={TOKENS.amber} strokeWidth="3.5" />

          {/* Protected Trunk Lock Badge */}
          {d.showTrunkLock !== false && (
            <g transform="translate(760, 208)">
              <circle cx="0" cy="0" r="27" fill={TOKENS.canvas} stroke="#B0B0B6" strokeWidth="2.5" />
              <g transform="translate(-12, -12)">
                <rect x="4" y="10" width="16" height="11" rx="2.5" stroke="#FFFFFF" strokeWidth="2.2" fill="none" />
                <path d="M7.5 10V7C7.5 4.8 9.5 3 12 3C14.5 3 16.5 4.8 16.5 7V10" stroke="#FFFFFF" strokeWidth="2.2" fill="none" />
              </g>
            </g>
          )}

          {/* Feature Branch Curve */}
          <path
            d="M 460 208 C 520 208, 535 92, 600 92 L 900 92"
            fill="none"
            stroke={TOKENS.amber}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray="520"
            strokeDashoffset={520 * (1 - branchP)}
          />
          {branchP > 0.45 && (
            <>
              <circle cx="680" cy="92" r="8" fill={TOKENS.amber} />
              <circle cx="805" cy="92" r="8" fill={TOKENS.amber} />
              <circle cx="900" cy="92" r="8" fill={TOKENS.amber} />
            </>
          )}
          <text
            x="585"
            y="66"
            fill={TOKENS.amber}
            fontFamily={TOKENS.fontSans}
            fontSize="26"
            fontWeight="800"
            opacity={branchP}
          >
            {d.branchLabel || 'feature-branch'}
          </text>

          {/* Merge Return Curve (Dashed while gated -> Solid when merged!) */}
          {prP > 0.05 && (
            <path
              d="M 900 92 C 958 92, 972 208, 1042 208"
              fill="none"
              stroke={isMerged ? TOKENS.emeraldNeon : TOKENS.amber}
              strokeWidth="4.5"
              strokeDasharray={isMerged ? 'none' : '12 9'}
              opacity={prP}
            />
          )}

          {/* Gate Fence Blocking Premature Merge */}
          {fenceP > 0.05 && !isMerged && (
            <g transform={`translate(946, 134) scale(${fenceP})`}>
              <line x1="8" y1="0" x2="8" y2="54" stroke={TOKENS.amber} strokeWidth="5" strokeLinecap="round" />
              <line x1="28" y1="0" x2="28" y2="54" stroke={TOKENS.amber} strokeWidth="5" strokeLinecap="round" />
              <line x1="48" y1="0" x2="48" y2="54" stroke={TOKENS.amber} strokeWidth="5" strokeLinecap="round" />
              <line x1="0" y1="16" x2="56" y2="16" stroke={TOKENS.amber} strokeWidth="4.5" strokeLinecap="round" />
              <line x1="0" y1="38" x2="56" y2="38" stroke={TOKENS.amber} strokeWidth="4.5" strokeLinecap="round" />
              {d.gateLabel && (
                <g transform="translate(68, 6)">
                  <rect x="0" y="0" width="112" height="42" rx="21" fill={TOKENS.card} stroke={TOKENS.borderCrisp} strokeWidth="1.5" />
                  <text x="56" y="28" textAnchor="middle" fill={TOKENS.ink} fontSize="21" fontWeight="800">
                    {d.gateLabel}
                  </text>
                </g>
              )}
            </g>
          )}

          {/* Merged Commit Node */}
          {isMerged && <circle cx="1042" cy="208" r="11" fill={TOKENS.emeraldNeon} />}
        </svg>

        {/* Right-Bottom Gate Check Pills */}
        {gateChecks.length > 0 && fenceP > 0.1 && (
          <div
            style={{
              position: 'absolute',
              right: 54,
              bottom: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              opacity: fenceP,
            }}
          >
            {gateChecks.slice(0, 4).map((chk, idx) => {
              const isNew = idx === gateChecks.length - 1;
              return (
                <div
                  key={idx}
                  style={{
                    padding: '10px 22px',
                    borderRadius: 14,
                    background: TOKENS.card,
                    border: `1.5px solid ${isNew ? TOKENS.amber : TOKENS.emeraldBorder}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 18,
                    minWidth: 250,
                  }}
                >
                  <span style={{ fontSize: 20, fontWeight: 800, color: TOKENS.ink }}>{chk}</span>
                  <StudioVectorIcon name="check" color={TOKENS.emeraldNeon} size={20} />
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
// NEW PRIMITIVE 3: pr_checks_gate_card
// ============================================================================
export const PrimitivePrChecksGateCard: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const hasTopHeader = Boolean(d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0));

  const rawChecks: Array<string | { label: string; status?: 'pass' | 'fail' }> =
    Array.isArray(d.checks) && d.checks.length > 0 ? d.checks : ['lint', 'test', 'build'];

  const passStartF = getBeatFrame(scene, d.passClause ?? 1, fps, 0.42);
  const clickF = getBeatFrame(scene, d.clickClause ?? Math.min(2, Math.max(1, scene.clauses.length - 1)), fps, 0.76);

  const enterP = settle(spring({ frame, fps, config: SPRING_SILKY }));
  let allPassed = true;
  let anyFailed = false;
  rawChecks.forEach((c, idx) => {
    const st = typeof c === 'object' && c.status ? c.status : 'pass';
    if (frame < passStartF + idx * 6) allPassed = false;
    else if (st === 'fail') {
      allPassed = false;
      anyFailed = true;
    }
  });

  const isClicked = allPassed && frame >= clickF;
  const cursorP = settle(spring({ frame: frame - (clickF - 10), fps, config: SPRING_SILKY }));
  const pressScale =
    isClicked && frame < clickF + 10
      ? interpolate(frame, [clickF, clickF + 4, clickF + 10], [1, 0.94, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          width: 820,
          background: TOKENS.card,
          border: `1.5px solid ${allPassed ? TOKENS.emeraldBorder : TOKENS.borderCrisp}`,
          borderRadius: 22,
          padding: '32px 38px',
          boxShadow: '0 28px 72px rgba(0,0,0,0.52)',
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
          opacity: enterP,
          transform: `translateY(${hasTopHeader ? 38 : -12}px)`,
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 32, fontWeight: 900, color: TOKENS.ink }}>{d.cardTitle || 'Pull Request'}</span>
            {d.cardIdTag && (
              <span style={{ fontFamily: TOKENS.fontMono, fontSize: 28, fontWeight: 700, color: TOKENS.inkSecondary }}>
                {d.cardIdTag}
              </span>
            )}
          </div>
          <StudioVectorIcon name="git-pr" color={TOKENS.inkSecondary} size={30} />
        </div>

        {/* Branch Route Pill */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span
            style={{
              padding: '5px 16px',
              borderRadius: 999,
              background: TOKENS.emerald,
              color: '#FFFFFF',
              fontFamily: TOKENS.fontMono,
              fontSize: 18,
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <StudioVectorIcon name="git-branch" color="#FFFFFF" size={16} />
            {d.statusBadge || 'Open'}
          </span>
          <span style={{ fontFamily: TOKENS.fontMono, fontSize: 21, fontWeight: 600, color: TOKENS.inkSecondary }}>
            {d.routeLabel || 'feature -> main'}
          </span>
        </div>

        <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '2px 0' }} />

        {/* Status Summary Line */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {allPassed ? (
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: TOKENS.emerald,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <StudioVectorIcon name="check" color="#FFFFFF" size={17} strokeWidth={2.8} />
            </span>
          ) : anyFailed ? (
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: TOKENS.coral,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <StudioVectorIcon name="x" color="#FFFFFF" size={16} strokeWidth={2.8} />
            </span>
          ) : (
            <svg
              width="26"
              height="26"
              viewBox="0 0 26 26"
              style={{ transform: `rotate(${(frame * 12) % 360}deg)` }}
            >
              <circle cx="13" cy="13" r="10" stroke="rgba(255,255,255,0.2)" strokeWidth="3" fill="none" />
              <path d="M 13 3 A 10 10 0 0 1 23 13" stroke={TOKENS.amber} strokeWidth="3" strokeLinecap="round" fill="none" />
            </svg>
          )}
          <span
            style={{
              fontSize: 23,
              fontWeight: 800,
              color: allPassed ? TOKENS.emeraldNeon : anyFailed ? TOKENS.coral : TOKENS.inkSecondary,
            }}
          >
            {allPassed
              ? d.passedHeading || 'All checks passed'
              : anyFailed
              ? d.failedHeading || 'Checks failed'
              : d.pendingHeading || 'Running automated checks...'}
          </span>
        </div>

        {/* Checks Rows Box */}
        <div
          style={{
            border: `2px solid ${!allPassed && !anyFailed ? TOKENS.amber : TOKENS.border}`,
            borderRadius: 16,
            padding: '14px 20px',
            background: '#28282B',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {rawChecks.map((chk, idx) => {
            const label = typeof chk === 'string' ? chk : chk.label;
            const targetSt = typeof chk === 'object' && chk.status ? chk.status : 'pass';
            const done = frame >= passStartF + idx * 6;
            return (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '6px 4px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <StudioVectorIcon name="cog" color={TOKENS.inkSecondary} size={22} />
                  <span style={{ fontFamily: TOKENS.fontMono, fontSize: 24, fontWeight: 700, color: TOKENS.ink }}>
                    {label}
                  </span>
                </div>
                {done ? (
                  <span
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: '50%',
                      background: targetSt === 'fail' ? TOKENS.coral : TOKENS.emerald,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <StudioVectorIcon name={targetSt === 'fail' ? 'x' : 'check'} color="#FFFFFF" size={16} strokeWidth={2.8} />
                  </span>
                ) : (
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      border: '2.5px solid #66666B',
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Action Button + Animated Vector Cursor */}
        <div style={{ display: 'flex', alignItems: 'center', marginTop: 4, position: 'relative' }}>
          <div style={{ position: 'relative', display: 'inline-flex' }}>
            <div
              style={{
                padding: '14px 30px',
                borderRadius: 12,
                background: allPassed ? TOKENS.emerald : '#3D3D40',
                color: allPassed ? '#FFFFFF' : '#8A8A90',
                fontFamily: TOKENS.fontMono,
                fontSize: 22,
                fontWeight: 800,
                transform: `scale(${pressScale.toFixed(3)})`,
                boxShadow: allPassed ? '0 8px 28px rgba(19, 159, 107, 0.4)' : 'none',
              }}
            >
              {isClicked && d.clickedButtonLabel ? d.clickedButtonLabel : d.actionButtonLabel || 'Merge pull request'}
            </div>
            {allPassed && frame >= clickF - 12 && (
              <svg
                width="34"
                height="34"
                viewBox="0 0 24 24"
                style={{
                  position: 'absolute',
                  right: interpolate(cursorP, [0, 1], [-48, 16]),
                  bottom: interpolate(cursorP, [0, 1], [-42, -16]),
                  pointerEvents: 'none',
                }}
              >
                <path d="M4 2L20 11L13 13L16 20L13 21.5L10 14.5L5 19Z" fill="#FFFFFF" stroke="#141416" strokeWidth="1.6" />
              </svg>
            )}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// NEW PRIMITIVE 8: regression_loop_stage (Fix A <-> Break B + Vector Whack-a-Mole)
// ============================================================================
export const PrimitiveRegressionLoopStage: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};

  const beat2 = getBeatFrame(scene, 1, fps, 0.42);
  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const loopStarted = frame >= beat2;
  const cyclePhase = loopStarted ? Math.floor((frame - beat2) / 24) % 2 : 0;
  const rotDeg = loopStarted ? interpolate((frame - beat2) % 48, [0, 48], [0, 360]) : 0;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 96, opacity: p1, transform: 'translateY(-10px)' }}>
        {/* Left Alternating Status Loop */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24 }}>
          <div
            style={{
              minWidth: 290,
              padding: '18px 34px',
              borderRadius: 18,
              background: cyclePhase === 0 ? TOKENS.emeraldSoft : TOKENS.card,
              border: `2px solid ${cyclePhase === 0 ? TOKENS.emeraldNeon : TOKENS.border}`,
              display: 'flex',
              alignItems: 'center',
              gap: 16,
            }}
          >
            <span style={{ width: 34, height: 34, borderRadius: '50%', background: TOKENS.emerald, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <StudioVectorIcon name="check" color="#FFFFFF" size={20} strokeWidth={2.8} />
            </span>
            <span style={{ fontSize: 28, fontWeight: 900, color: TOKENS.ink }}>{d.positiveLabel || 'Fixed Module A'}</span>
          </div>

          <svg width="68" height="68" viewBox="0 0 68 68" style={{ transform: `rotate(${rotDeg.toFixed(1)}deg)` }}>
            <path d="M 16 28 A 20 20 0 0 1 52 28" fill="none" stroke="#E4E4E7" strokeWidth="3.5" strokeLinecap="round" />
            <polyline points="46 20 53 29 43 31" fill="none" stroke="#E4E4E7" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M 52 40 A 20 20 0 0 1 16 40" fill="none" stroke="#E4E4E7" strokeWidth="3.5" strokeLinecap="round" />
            <polyline points="22 48 15 39 25 37" fill="none" stroke="#E4E4E7" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>

          <div
            style={{
              minWidth: 290,
              padding: '18px 34px',
              borderRadius: 18,
              background: loopStarted && cyclePhase === 1 ? TOKENS.coralSoft : TOKENS.card,
              border: `2px solid ${loopStarted ? TOKENS.coral : TOKENS.border}`,
              opacity: loopStarted ? 1 : 0.35,
              display: 'flex',
              alignItems: 'center',
              gap: 16,
            }}
          >
            <span style={{ width: 34, height: 34, borderRadius: '50%', background: TOKENS.coral, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <StudioVectorIcon name="x" color="#FFFFFF" size={18} strokeWidth={2.8} />
            </span>
            <span style={{ fontSize: 28, fontWeight: 900, color: TOKENS.ink }}>{d.negativeLabel || 'Broke Module B'}</span>
          </div>
        </div>

        {/* Right Code-Drawn Isometric Bug Whack Board */}
        <div
          style={{
            width: 560,
            height: 360,
            borderRadius: 28,
            background: '#2D2D31',
            border: `2px solid ${TOKENS.borderCrisp}`,
            boxShadow: '0 28px 68px rgba(0,0,0,0.52)',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            padding: '44px 56px',
            gap: 32,
            alignItems: 'center',
            justifyItems: 'center',
            position: 'relative',
          }}
        >
          {[0, 1, 2, 3].map((holeIdx) => {
            const bugUp = (cyclePhase === 0 && holeIdx === 0) || (cyclePhase === 1 && holeIdx === 3);
            const col = holeIdx === 3 ? TOKENS.amber : TOKENS.slateLight;
            return (
              <div
                key={holeIdx}
                style={{
                  width: 146,
                  height: 82,
                  borderRadius: '50%',
                  background: '#19191C',
                  border: `2.5px solid ${bugUp ? col : '#3F3F44'}`,
                  boxShadow: bugUp ? `0 0 28px ${holeIdx === 3 ? 'rgba(254,138,0,0.4)' : 'rgba(147,176,216,0.35)'}` : 'inset 0 8px 18px rgba(0,0,0,0.7)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {bugUp && (
                  <div style={{ transform: 'translateY(-10px)' }}>
                    <StudioVectorIcon name="bug" color={col} size={44} strokeWidth={2.4} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// NEW PRIMITIVE 9: dual_track_pipeline_race (Manual Gate vs Full-Auto Track)
// ============================================================================
export const PrimitiveDualTrackPipelineRace: React.FC<{ scene: StudioScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.data || {};
  const hasTopHeader = Boolean(d.topTitle || d.topPill || (Array.isArray(d.stepper) && d.stepper.length > 0));

  const autoF = getBeatFrame(scene, d.autoClause ?? 1, fps, 0.45);
  const p1 = settle(spring({ frame, fps, config: SPRING_SILKY }));
  const pAuto = settle(spring({ frame: frame - autoF, fps, config: SPRING_SILKY }));

  const top = d.topTrack || {};
  const bot = d.bottomTrack || {};

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          width: 1520,
          display: 'flex',
          flexDirection: 'column',
          gap: 44,
          opacity: p1,
          transform: `translateY(${hasTopHeader ? 36 : -10}px)`,
        }}
      >
        {/* Track 1: Semi-Auto / Manual Gate (Slate-Blue) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          <div
            style={{
              width: 310,
              padding: '22px 26px',
              borderRadius: 18,
              background: TOKENS.slateFill,
              border: `2px solid ${TOKENS.slate}`,
              textAlign: 'center',
              flexShrink: 0,
            }}
          >
            <div style={{ fontSize: 30, fontWeight: 900, color: TOKENS.slateLight }}>{top.title || 'Manual Gate'}</div>
            {top.subtitle && <div style={{ fontSize: 20, fontWeight: 700, color: TOKENS.ink, marginTop: 4 }}>{top.subtitle}</div>}
          </div>

          <div style={{ flex: 1, position: 'relative', height: 96, display: 'flex', alignItems: 'center', justifyContent: 'space-around' }}>
            <div style={{ position: 'absolute', left: 0, right: 0, height: 3.5, background: TOKENS.slate, opacity: 0.65 }} />
            <div style={{ width: 68, height: 68, borderRadius: 16, background: TOKENS.card, border: `1.5px solid ${TOKENS.borderCrisp}`, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
              <StudioVectorIcon name="package" color={TOKENS.ink} size={32} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, zIndex: 2 }}>
              <span style={{ padding: '6px 20px', borderRadius: 999, background: TOKENS.card, border: `1.5px solid ${TOKENS.inkSecondary}`, fontSize: 19, fontWeight: 800 }}>
                {top.gateLabel || 'Manual Confirm'}
              </span>
              <div style={{ width: 52, height: 52, borderRadius: '50%', background: TOKENS.card, border: `1.5px solid ${TOKENS.inkSecondary}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <StudioVectorIcon name="user" color={TOKENS.inkSecondary} size={26} />
              </div>
            </div>
          </div>

          <div style={{ width: 290, padding: '18px 22px', borderRadius: 18, background: TOKENS.card, border: `1.5px solid ${TOKENS.border}`, opacity: 0.65, flexShrink: 0 }}>
            <div style={{ fontSize: 21, fontWeight: 800 }}>{top.endTitle || 'Live Target'}</div>
            <div style={{ fontSize: 17, fontWeight: 600, color: TOKENS.inkMuted, marginTop: 6 }}>{top.endStatus || 'Waiting for approval'}</div>
          </div>
        </div>

        {/* Track 2: Full-Auto Pipeline (Warm Amber) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          <div
            style={{
              width: 310,
              padding: '22px 26px',
              borderRadius: 18,
              background: '#3F2C1B',
              border: `2px solid ${TOKENS.amber}`,
              textAlign: 'center',
              flexShrink: 0,
            }}
          >
            <div style={{ fontSize: 30, fontWeight: 900, color: TOKENS.amber }}>{bot.title || 'Full Auto'}</div>
            {bot.subtitle && <div style={{ fontSize: 20, fontWeight: 700, color: TOKENS.ink, marginTop: 4 }}>{bot.subtitle}</div>}
          </div>

          <div style={{ flex: 1, position: 'relative', height: 96, display: 'flex', alignItems: 'center', justifyContent: 'space-around' }}>
            <div style={{ position: 'absolute', left: 0, width: `${Math.round(pAuto * 100)}%`, height: 4, background: TOKENS.amber }} />
            <div style={{ padding: '14px 24px', borderRadius: 16, background: TOKENS.card, border: `2px solid ${TOKENS.amber}`, display: 'flex', alignItems: 'center', gap: 10, zIndex: 2 }}>
              <StudioVectorIcon name="cog" color={TOKENS.amber} size={26} />
              <span style={{ fontSize: 21, fontWeight: 800 }}>{bot.engineLabel || 'Auto Runner'}</span>
            </div>
            <div
              style={{
                padding: '8px 22px',
                borderRadius: 999,
                background: TOKENS.amber,
                color: '#141416',
                fontSize: 19,
                fontWeight: 900,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                zIndex: 2,
                opacity: pAuto,
              }}
            >
              <StudioVectorIcon name="zap" color="#141416" size={18} strokeWidth={2.6} />
              {bot.autoBadge || 'Automated'}
            </div>
          </div>

          <div
            style={{
              width: 290,
              padding: '18px 22px',
              borderRadius: 18,
              background: TOKENS.card,
              border: `2px solid ${pAuto > 0.7 ? TOKENS.amber : TOKENS.border}`,
              flexShrink: 0,
              boxShadow: pAuto > 0.7 ? '0 0 28px rgba(254,138,0,0.22)' : 'none',
            }}
          >
            <div style={{ fontSize: 21, fontWeight: 800 }}>{bot.endTitle || 'Live Target'}</div>
            <div
              style={{
                marginTop: 8,
                display: 'inline-block',
                padding: '4px 14px',
                borderRadius: 8,
                background: pAuto > 0.7 ? TOKENS.amber : '#3A3A3E',
                color: pAuto > 0.7 ? '#141416' : TOKENS.inkMuted,
                fontSize: 17,
                fontWeight: 900,
              }}
            >
              {bot.unlockedFeatureLabel || 'Updated Live'}
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// UPGRADED SUB-MODES FOR EXISTING PRIMITIVES (Zero Regression!)
// ============================================================================
