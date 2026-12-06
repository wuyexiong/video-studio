import React, { useEffect, useMemo } from 'react';
import { Img, interpolate, spring } from 'remotion';
import { SPRING_SILKY, settle } from '../theme/tokens';
import { safeStaticSrc } from './motion';
import type {
  AvatarGlowMode,
  AvatarRenderConfig,
  AvatarSensitivity,
  ClauseTiming,
  StudioScene,
} from './types';

const SENS_THRESHOLDS: Record<AvatarSensitivity, { openAt: number; closeAt: number }> = {
  calm: { openAt: 0.24, closeAt: 0.14 },
  balanced: { openAt: 0.17, closeAt: 0.1 },
  lively: { openAt: 0.11, closeAt: 0.06 },
};

// Strictly zero-green palette for avatar glow & optional framed border
const MOOD_GLOW_PALETTE: Record<string, { ring: string; glow: string }> = {
  normal: { ring: '#FE8A00', glow: 'rgba(254, 138, 0, 0.34)' },
  hello: { ring: '#FBBF24', glow: 'rgba(251, 191, 36, 0.38)' },
  idea: { ring: '#FACC15', glow: 'rgba(250, 204, 21, 0.40)' },
  emphasize: { ring: '#F43F5E', glow: 'rgba(244, 63, 94, 0.40)' },
  inspect: { ring: '#60A5FA', glow: 'rgba(96, 165, 250, 0.38)' },
  approve: { ring: '#FBBF24', glow: 'rgba(251, 191, 36, 0.40)' },
  question: { ring: '#60A5FA', glow: 'rgba(96, 165, 250, 0.38)' },
  awkward: { ring: '#38BDF8', glow: 'rgba(56, 189, 248, 0.38)' },
  wait: { ring: '#F59E0B', glow: 'rgba(245, 158, 11, 0.38)' },
  alert: { ring: '#F87171', glow: 'rgba(248, 113, 113, 0.44)' },
};

export function isAvatarVisibleOnScene(
  avatar: AvatarRenderConfig | undefined,
  scene: StudioScene | undefined
): boolean {
  if (!avatar || avatar.enabled === false) return false;
  if (!avatar.sprites || !avatar.sprites.idle) return false;
  if (scene?.avatar === false) return false;
  if (scene?.avatar === true) return true;
  if (avatar.hideOnChapterCards && scene?.primitive === 'chapter_card') return false;
  return true;
}

export function computeAvatarSubtitleMaxWidthPct(
  avatar: AvatarRenderConfig | undefined,
  avatarVisible: boolean,
  defaultMaxPct: number
): number {
  if (!avatarVisible || !avatar) return defaultMaxPct;
  const sizePx = Math.max(80, Math.min(420, Math.round(avatar.sizePx ?? 200)));
  const edgeMargin = 34;
  const safeGap = 36;
  const symmetricClearPx = 2 * (edgeMargin + sizePx + safeGap);
  const safePct = Math.floor(((1920 - symmetricClearPx) / 1920) * 100);
  return Math.max(54, Math.min(defaultMaxPct, Math.min(68, safePct)));
}

export function sampleWaveformEnergy(waveform: number[][] | undefined, frameIdx: number): number {
  if (!Array.isArray(waveform) || waveform.length === 0) return 0;
  const idx = Math.min(waveform.length - 1, Math.max(0, Math.floor(frameIdx)));
  const row = waveform[idx];
  if (!Array.isArray(row) || row.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < row.length; i++) {
    sum += Number(row[i]) || 0;
  }
  return Math.max(0, Math.min(1, sum / row.length));
}

export function resolveMouthStateDeterministic(
  waveform: number[][] | undefined,
  frame: number,
  fps: number,
  sensitivity: AvatarSensitivity = 'balanced'
): { open: boolean; smoothRms: number } {
  const th = SENS_THRESHOLDS[sensitivity] || SENS_THRESHOLDS.balanced;
  const lookback = Math.min(Math.max(0, Math.floor(frame)), Math.max(18, Math.round(fps * 0.65)));
  const startF = Math.max(0, Math.floor(frame) - lookback);
  const minHoldFrames = Math.max(2, Math.round(fps / 15));

  let smoothRms = 0;
  let open: boolean = false;
  let lastToggleF = startF - minHoldFrames;

  for (let f = startF; f <= Math.floor(frame); f++) {
    const raw = sampleWaveformEnergy(waveform, f);
    const coeff = raw > smoothRms ? 0.65 : 0.3;
    smoothRms = smoothRms + (raw - smoothRms) * coeff;
    const wantOpen: boolean = open ? smoothRms >= th.closeAt : smoothRms >= th.openAt;
    if (wantOpen !== open && f - lastToggleF >= minHoldFrames) {
      open = wantOpen;
      lastToggleF = f;
    }
  }
  return { open, smoothRms };
}

export function resolveActiveAvatarMood(
  avatar: AvatarRenderConfig,
  scene: StudioScene | undefined,
  activeCaption: ClauseTiming | undefined,
  curSec: number
): { mood: string; popStartSec: number } {
  const sprites = avatar.sprites || {};

  // Priority 1: Per-clause avatarMood override (active throughout clause span)
  const clMood = String(activeCaption?.avatarMood || '').trim().toLowerCase();
  if (clMood && clMood !== 'normal' && sprites[clMood]) {
    return { mood: clMood, popStartSec: activeCaption?.start ?? curSec };
  }

  // Priority 2: Per-scene avatarMood reaction pop-in (holds for reactionDurationSec, or full scene when 0)
  const scMood = String(scene?.avatarMood || '').trim().toLowerCase();
  if (scMood && scMood !== 'normal' && sprites[scMood]) {
    const scStart = scene?.start ?? 0;
    const dur =
      scene?.avatarMoodDurationSec !== undefined
        ? Number(scene.avatarMoodDurationSec)
        : Number(avatar.reactionDurationSec ?? 2.8);
    if (dur <= 0 || curSec - scStart <= dur) {
      return { mood: scMood, popStartSec: scStart };
    }
  }

  return { mood: 'normal', popStartSec: -99 };
}

export function quantizeAvatarMotionFrame(frame: number, fps: number): number {
  const safeFps = Math.max(1, fps || 30);
  // Step companion bounce/blink/glow on a crisp ~15fps animation grid ("on fours" at 60fps, "on twos" at 30fps):
  // keeps PNGTuber lively while slashing 4K60 inter-frame bitrate & Skia repaint churn by ~4x.
  const step = Math.max(1, Math.round(safeFps / 15));
  return Math.floor(Math.max(0, frame) / step) * step;
}

export function resolveAvatarGlowStyle(
  glowMode: AvatarGlowMode | undefined,
  activeMood: string,
  talking: boolean,
  smoothRms: number
): { ringColor: string; glowColor: string; glowPx: number } {
  const mode = glowMode || 'amber';
  if (mode === 'none') {
    return { ringColor: '#52525B', glowColor: 'rgba(0, 0, 0, 0)', glowPx: 0 };
  }
  const glowPx = talking ? Math.round(6 + Math.min(1, smoothRms) * 16) : 0;
  if (mode === 'white') {
    return {
      ringColor: talking ? '#E4E4E7' : '#4A4A52',
      glowColor: 'rgba(255, 255, 255, 0.28)',
      glowPx,
    };
  }
  if (mode === 'mood') {
    const pal = MOOD_GLOW_PALETTE[activeMood] || MOOD_GLOW_PALETTE.normal;
    return {
      ringColor: talking ? pal.ring : '#4A4A52',
      glowColor: pal.glow,
      glowPx,
    };
  }
  // Default: warm amber (#FE8A00), strictly zero green
  return {
    ringColor: talking ? '#FE8A00' : '#4A4A52',
    glowColor: 'rgba(254, 138, 0, 0.34)',
    glowPx,
  };
}

/**
 * Deterministic frame-accurate PNGTuber companion mascot overlay for Remotion & Review Studio.
 * Driven directly by precomputed `payload.waveform` (zero external software or runtime deps).
 */
export const AvatarOverlay: React.FC<{
  avatar: AvatarRenderConfig;
  waveform?: number[][];
  frame: number;
  fps: number;
  activeScene?: StudioScene;
  activeCaption?: ClauseTiming;
  allScenes?: StudioScene[];
}> = ({ avatar, waveform, frame, fps, activeScene, activeCaption, allScenes }) => {
  const safeFps = Math.max(1, fps || 30);
  const curSec = frame / safeFps;
  const visible = isAvatarVisibleOnScene(avatar, activeScene);

  const sizePx = Math.max(80, Math.min(420, Math.round(avatar.sizePx ?? 200)));
  const shape = avatar.shape || 'sticker';
  const motion = avatar.motion || 'editorial';
  const position = avatar.position || 'bottom_left';
  const sensitivity = avatar.sensitivity || 'balanced';
  const sprites = avatar.sprites || {};

  // Preload chapter sprites into browser memory cache for zero-flash live playback without stacking hidden DOM layers
  const mountedKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const coreKey of ['idle', 'blink', 'talk', 'talk_blink']) {
      if (sprites[coreKey]) keys.add(coreKey);
    }
    for (const sc of allScenes || []) {
      const sm = String(sc?.avatarMood || '').trim().toLowerCase();
      if (sm && sprites[sm]) keys.add(sm);
      for (const cl of sc?.clauses || []) {
        const cm = String(cl?.avatarMood || '').trim().toLowerCase();
        if (cm && sprites[cm]) keys.add(cm);
      }
    }
    const curSm = String(activeScene?.avatarMood || '').trim().toLowerCase();
    if (curSm && sprites[curSm]) keys.add(curSm);
    const curCm = String(activeCaption?.avatarMood || '').trim().toLowerCase();
    if (curCm && sprites[curCm]) keys.add(curCm);
    return Array.from(keys);
  }, [sprites, allScenes, activeScene?.avatarMood, activeCaption?.avatarMood]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') return;
    for (const key of mountedKeys) {
      const url = safeStaticSrc(sprites[key]);
      if (!url) continue;
      const img = new Image();
      img.decoding = 'sync';
      img.src = url;
    }
  }, [mountedKeys, sprites]);

  if (!visible || mountedKeys.length === 0) {
    return null;
  }

  const animFrame = quantizeAvatarMotionFrame(frame, safeFps);
  const animSec = animFrame / safeFps;

  const { open: mouthOpen, smoothRms } = resolveMouthStateDeterministic(waveform, animFrame, safeFps, sensitivity);
  const { mood: activeMood, popStartSec } = resolveActiveAvatarMood(avatar, activeScene, activeCaption, curSec);

  // Deterministic natural blink: ~0.13s blink every 3.6s (quantized to the 15fps animation grid)
  const blinkPeriod = Math.max(24, Math.round(3.6 * safeFps));
  const blinkDur = Math.max(2, Math.round(0.13 * safeFps));
  const blinkPhase = animFrame % blinkPeriod;
  const isBlink = blinkPhase >= blinkPeriod - blinkDur - 4 && blinkPhase < blinkPeriod - 4;

  let activeSpriteKey = 'idle';
  if (activeMood !== 'normal' && sprites[activeMood]) {
    activeSpriteKey = activeMood;
  } else if (mouthOpen) {
    activeSpriteKey = isBlink && sprites.talk_blink ? 'talk_blink' : sprites.talk ? 'talk' : 'idle';
  } else {
    activeSpriteKey = isBlink && sprites.blink ? 'blink' : 'idle';
  }

  const activeSrc = safeStaticSrc(sprites[activeSpriteKey] || sprites.idle);
  if (!activeSrc) {
    return null;
  }

  // Smooth chapter / re-entry spring
  const sceneStartF = Math.round((activeScene?.start || 0) * safeFps);
  const prevScene = (allScenes || []).find(
    (s) => s !== activeScene && Math.abs((s.end || 0) - (activeScene?.start || 0)) < 0.08
  );
  const justEntered = frame < 18 || (prevScene && !isAvatarVisibleOnScene(avatar, prevScene));
  const enterProgress = justEntered
    ? settle(spring({ frame: Math.max(0, frame - (frame < 18 ? 0 : sceneStartF)), fps: safeFps, config: SPRING_SILKY }))
    : 1;

  // Snappy scale impulse on mood sticker switch
  const sincePopSec = popStartSec >= 0 ? Math.max(0, animSec - popStartSec) : 99;
  const popPulse = sincePopSec < 0.26 ? Math.sin((sincePopSec / 0.26) * Math.PI) * 0.068 : 0;

  const talking = mouthOpen || smoothRms > 0.14;
  let liftY = 0;
  let tiltDeg = 0;
  let scalePop = 1 + popPulse;

  if (motion === 'editorial') {
    if (activeMood === 'alert' && talking) {
      liftY = -(1.8 + smoothRms * 4.0);
      tiltDeg = Math.sin(animSec * 18.0) * (1.1 + smoothRms * 1.2);
    } else if (activeMood === 'hello') {
      liftY = -(2.0 + Math.sin(animSec * 8.0) * 1.5);
      tiltDeg = Math.sin(animSec * 7.5) * 2.0;
    } else {
      liftY = talking ? -(1.4 + smoothRms * 3.8) : Math.sin(animSec * 2.2) * 0.7;
      tiltDeg = talking ? Math.sin(animSec * 5.2) * (0.85 + smoothRms * 0.85) : 0;
    }
    scalePop += talking ? smoothRms * 0.02 : 0;
  } else if (motion === 'bouncy') {
    liftY = talking ? -(3.0 + smoothRms * 9.5) : Math.sin(animSec * 3.0) * 1.3;
    tiltDeg = talking ? Math.sin(animSec * 8.0) * (2.2 + smoothRms * 2.0) : 0;
    scalePop += talking ? smoothRms * 0.045 : 0;
  }

  const { ringColor, glowColor, glowPx } = resolveAvatarGlowStyle(avatar.glowMode, activeMood, talking, smoothRms);

  const enterSettled = enterProgress >= 0.999;
  const enterTranslateY = interpolate(enterProgress, [0, 1], [18, 0]);
  const enterScale = interpolate(enterProgress, [0, 1], [0.9, 1]);
  const isStaticSpriteTransform =
    Math.abs(liftY) < 0.05 && Math.abs(tiltDeg) < 0.05 && Math.abs(scalePop - 1) < 0.001;
  const spriteTransform = isStaticSpriteTransform
    ? 'none'
    : `translate(0px, ${liftY.toFixed(1)}px) rotate(${tiltDeg.toFixed(2)}deg) scale(${scalePop.toFixed(3)})`;

  // Sticker mode uses pure radial-gradient halo + ground ellipse (NO CSS `filter: drop-shadow`) to prevent
  // Chromium Skia Graphite from dropping 4K offscreen filter RenderPasses under multi-tab concurrency.
  const frameStyle: React.CSSProperties =
    shape === 'sticker'
      ? {
          width: sizePx,
          height: sizePx,
          position: 'relative',
          overflow: 'visible',
        }
      : {
          width: sizePx,
          height: sizePx,
          position: 'relative',
          borderRadius: shape === 'circle' ? 999 : 22,
          overflow: 'hidden',
          background: 'radial-gradient(circle at 50% 35%, #3A3A40 0%, #222226 100%)',
          border: `2.5px solid ${ringColor}`,
          boxShadow:
            glowPx > 0
              ? `0 14px 32px rgba(0, 0, 0, 0.56), 0 0 ${glowPx}px ${glowColor}`
              : '0 14px 32px rgba(0, 0, 0, 0.56)',
        };

  const haloScale = glowPx > 0 ? 1 + Math.min(0.18, glowPx / 120) : 1;

  return (
    <div
      data-avatar-overlay="true"
      data-avatar-sprite={activeSpriteKey}
      data-avatar-mood={activeMood}
      data-avatar-size={String(sizePx)}
      style={{
        position: 'absolute',
        left: position === 'bottom_left' ? 34 : undefined,
        right: position === 'bottom_right' ? 34 : undefined,
        bottom: 26,
        zIndex: 58,
        pointerEvents: 'none',
        opacity: enterSettled ? 1 : enterProgress,
        transform: enterSettled
          ? 'none'
          : `translate(0px, ${enterTranslateY.toFixed(1)}px) scale(${enterScale.toFixed(3)})`,
        transformOrigin: '50% 92%',
      }}
    >
      <div style={frameStyle}>
        {shape === 'sticker' && (
          <>
            <div
              style={{
                position: 'absolute',
                left: '10%',
                right: '10%',
                bottom: -6,
                height: 22,
                borderRadius: '50%',
                background: 'radial-gradient(ellipse at 50% 50%, rgba(0, 0, 0, 0.52) 0%, rgba(0, 0, 0, 0) 72%)',
              }}
            />
            {glowPx > 0 && (
              <div
                style={{
                  position: 'absolute',
                  inset: -14,
                  borderRadius: '50%',
                  background: `radial-gradient(circle at 50% 56%, ${glowColor} 0%, rgba(0, 0, 0, 0) 68%)`,
                  transform: `scale(${haloScale.toFixed(3)})`,
                }}
              />
            )}
          </>
        )}
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            transform: spriteTransform,
            transformOrigin: '50% 92%',
          }}
        >
          <Img
            src={activeSrc}
            decoding="sync"
            loading="eager"
            style={{
              position: 'relative',
              display: 'block',
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              objectPosition: 'bottom center',
            }}
          />
        </div>
      </div>
    </div>
  );
};
