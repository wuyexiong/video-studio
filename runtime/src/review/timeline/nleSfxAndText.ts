/**
 * SFX cue parsing, audio-hygiene banned SFX detection, and speech unit pace helpers for NLE tracks.
 */

export const KINETIC_SFX_PRIMITIVES = new Set<string>([
  'chapter_card',
  'synergy_puzzle_pair',
  'before_after_transformer',
  'focus_hud_demo',
  'spotlight_window_tour',
]);

export const CLAUSE_MOOD_GAIN_DB: Record<string, number> = {
  alert: 1.1,
  emphasize: 1.0,
  question: 0.5,
  idea: 0.5,
  approve: 0.3,
  wait: -0.5,
  inspect: -0.4,
};

const BANNED_SFX_EXACT = new Set<string>([
  'error',
  'glitch',
  'glitch-1',
  'glitch-2',
  'glitch-3',
  'static',
  'buzz',
  'buzzer',
  'zap',
  'alarm',
  'siren',
  'screech',
  'white-noise',
  'whitenoise',
  'electric-static',
]);

const BANNED_SFX_RE =
  /(?:^|[-_.\s])(?:glitch\d*|error\d*|static|white[-_ ]?noise|electric[-_ ]?(?:shock|static|zap|buzz|storm)|zap|buzzer?|screech|siren|alarm|distort(?:ion|ed)?|crackle|harsh[-_ ]?noise)(?:$|[-_.\s])/i;

const AUDIO_EXT_RE = /\.(?:mp3|wav|m4a|ogg|flac|aac)$/i;

export function basenameOf(p: string): string {
  const clean = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function extOf(p: string): string {
  const name = basenameOf(p);
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toUpperCase() : '';
}

export function isBannedSfxName(rawName: string): boolean {
  const clean = String(rawName || '').trim();
  if (!clean) return false;
  const baseName = basenameOf(clean);
  const stem = AUDIO_EXT_RE.test(baseName) ? baseName.replace(AUDIO_EXT_RE, '') : baseName;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return (
    BANNED_SFX_EXACT.has(norm(baseName)) ||
    BANNED_SFX_EXACT.has(norm(stem)) ||
    BANNED_SFX_RE.test(baseName) ||
    BANNED_SFX_RE.test(stem)
  );
}

export function countTextUnits(text: string): { cjk: number; words: number; total: number; mainlyEn: boolean } {
  const s = String(text || '');
  const cjk = (s.match(/[\u4E00-\u9FFF\u3400-\u4DBF]/g) || []).length;
  const words = (
    s.replace(/[\u4E00-\u9FFF\u3400-\u4DBF]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []
  ).length;
  return { cjk, words, total: cjk + words, mainlyEn: words > cjk };
}

export function estimateSfxDurationSec(name: string): number {
  const lower = name.toLowerCase();
  if (lower.includes('riser') || lower.includes('cinematic')) return 1.15;
  if (lower.includes('impact') || lower.includes('boom')) return 0.8;
  if (lower.includes('whoosh') || lower.includes('transition') || lower.includes('swoosh')) return 0.65;
  if (lower.includes('click') || lower.includes('pop') || lower.includes('ping') || lower.includes('tick')) return 0.42;
  return 0.58;
}

export interface ParsedSfxCue {
  name: string;
  gainDb: number | null;
  offsetSec: number;
  align: 'start' | 'end';
}

export function parseSfxCue(
  rawSfx: unknown,
  defaultKind: string,
  defaultGainDb: number | null
): ParsedSfxCue | null {
  if (rawSfx === false || rawSfx === null || rawSfx === undefined) return null;
  if (rawSfx === true) {
    return { name: defaultKind, gainDb: defaultGainDb, offsetSec: -0.045, align: 'start' };
  }
  if (typeof rawSfx === 'string') {
    const name = rawSfx.trim();
    const low = name.toLowerCase();
    if (!name || low === 'none' || low === 'off' || low === 'false' || low === 'mute' || low === 'silent') {
      return null;
    }
    const align: 'start' | 'end' = low === 'riser' || low === 'whoosh-cinematic' ? 'end' : 'start';
    return { name, gainDb: defaultGainDb, offsetSec: align === 'end' ? 0 : -0.045, align };
  }
  if (typeof rawSfx === 'object') {
    const obj = rawSfx as Record<string, any>;
    const name = String(obj.name || obj.file || defaultKind).trim();
    const low = name.toLowerCase();
    if (!name || low === 'none' || low === 'off' || low === 'false' || low === 'mute' || low === 'silent') {
      return null;
    }
    const gainDb = obj.gain_db !== undefined && obj.gain_db !== null ? Number(obj.gain_db) : defaultGainDb;
    const rawAlign = String(obj.align || (low === 'riser' || low === 'whoosh-cinematic' ? 'end' : 'start')).toLowerCase();
    const align: 'start' | 'end' = rawAlign === 'end' ? 'end' : 'start';
    const offsetSec =
      obj.offset_sec !== undefined && obj.offset_sec !== null
        ? Number(obj.offset_sec)
        : align === 'end'
        ? 0
        : -0.045;
    return {
      name,
      gainDb: Number.isFinite(gainDb) ? gainDb : defaultGainDb,
      offsetSec: Number.isFinite(offsetSec) ? offsetSec : 0,
      align,
    };
  }
  return null;
}
