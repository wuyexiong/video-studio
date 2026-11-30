import designTokens from '../../../resources/design_tokens.json';

export type Tone = 'neutral' | 'amber' | 'emerald' | 'coral';

export const TOKENS = {
  canvas: designTokens.canvas,
  card: designTokens.card,
  cardCode: designTokens.card_code,
  cardElevated: designTokens.card_elevated,
  paper: designTokens.paper_contrast,
  paperInk: '#161618',
  border: designTokens.border_hairline,
  borderCrisp: '#454549',
  dashed: designTokens.border_dashed,
  ink: designTokens.ink_primary,
  inkSecondary: designTokens.ink_secondary,
  inkMuted: designTokens.ink_muted,
  amber: designTokens.amber_brand,
  amberSoft: 'rgba(254, 138, 0, 0.14)',
  amberBorder: 'rgba(254, 138, 0, 0.50)',
  emerald: designTokens.emerald_allow,
  emeraldMint: designTokens.emerald_mint,
  emeraldNeon: designTokens.emerald_stamp,
  emeraldSoft: 'rgba(19, 159, 107, 0.15)',
  emeraldBorder: 'rgba(23, 183, 166, 0.48)',
  coral: designTokens.coral_risk,
  coralSoft: 'rgba(224, 85, 73, 0.14)',
  coralBorder: 'rgba(224, 85, 73, 0.48)',
  slate: designTokens.slate_complement,
  slateLight: '#93B0D8',
  slateFill: designTokens.slate_fill,
  violet: designTokens.violet_role,
  subtitleBg: 'rgba(9, 9, 9, 0.94)',
  fontSans:
    '"Noto Sans CJK SC", "Source Han Sans SC", "Noto Sans SC", "Noto Sans TC", "PingFang SC", "PingFang TC", "Hiragino Sans GB", -apple-system, sans-serif',
  fontMono: '"JetBrains Mono", "SF Mono", "Menlo", "Noto Sans Mono CJK SC", ui-monospace, monospace',
};

export const SPRING_SNAPPY = { damping: 28, stiffness: 185, mass: 0.85, overshootClamping: true };
export const SPRING_SILKY = { damping: 32, stiffness: 145, mass: 0.92, overshootClamping: true };
export const SPRING_BOUNCE = { damping: 26, stiffness: 190, mass: 0.82, overshootClamping: true };
export const SPRING_PUZZLE = { damping: 24, stiffness: 210, mass: 0.8, overshootClamping: false };

export function settle(p: number): number {
  return p >= 0.995 ? 1 : p;
}

export function tonePalette(tone: Tone = 'neutral') {
  if (tone === 'amber') {
    return { fg: TOKENS.amber, bg: TOKENS.amberSoft, border: TOKENS.amberBorder };
  }
  if (tone === 'emerald') {
    return { fg: TOKENS.emerald, bg: TOKENS.emeraldSoft, border: TOKENS.emeraldBorder };
  }
  if (tone === 'coral') {
    return { fg: TOKENS.coral, bg: TOKENS.coralSoft, border: TOKENS.coralBorder };
  }
  return { fg: TOKENS.ink, bg: TOKENS.card, border: TOKENS.border };
}
