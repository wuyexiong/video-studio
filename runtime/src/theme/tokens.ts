import designTokens from '../../../resources/design_tokens.json';

export type Tone = 'neutral' | 'amber' | 'emerald' | 'coral' | 'slate' | 'violet';

export function hexToRgba(hex: string, alpha: number): string {
  const clean = String(hex || '#000000').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(0, 0, 0, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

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
  amberSoft: hexToRgba(designTokens.amber_brand, 0.14),
  amberBorder: hexToRgba(designTokens.amber_brand, 0.5),
  emerald: designTokens.emerald_allow,
  emeraldMint: designTokens.emerald_mint,
  emeraldNeon: designTokens.emerald_stamp,
  emeraldSoft: hexToRgba(designTokens.emerald_allow, 0.15),
  emeraldBorder: hexToRgba(designTokens.emerald_mint, 0.48),
  coral: designTokens.coral_risk,
  coralSoft: hexToRgba(designTokens.coral_risk, 0.14),
  coralBorder: hexToRgba(designTokens.coral_risk, 0.48),
  slate: designTokens.slate_complement,
  slateLight: '#93B0D8',
  slateFill: designTokens.slate_fill,
  slateBorder: hexToRgba(designTokens.slate_complement, 0.48),
  violet: designTokens.violet_role,
  violetSoft: hexToRgba(designTokens.violet_role, 0.15),
  violetBorder: hexToRgba(designTokens.violet_role, 0.48),
  subtitleBg: hexToRgba(designTokens.subtitle_capsule, 0.94),
  subtitleFontSizeDefault: designTokens.subtitle_font_size_px,
  chapterHudFontSizeDefault: designTokens.chapter_hud_font_size_px,
  showWaveformDefault: designTokens.show_waveform,
  waveformStyleDefault: designTokens.waveform_style || 'silk_prism',
  segmentedTopBarDefault: designTokens.segmented_chapter_top_bar,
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
  if (tone === 'slate') {
    return { fg: TOKENS.slateLight, bg: TOKENS.slateFill, border: TOKENS.slateBorder };
  }
  if (tone === 'violet') {
    return { fg: TOKENS.violet, bg: TOKENS.violetSoft, border: TOKENS.violetBorder };
  }
  return { fg: TOKENS.ink, bg: TOKENS.card, border: TOKENS.border };
}
