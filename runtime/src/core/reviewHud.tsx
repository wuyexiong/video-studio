import React from 'react';
import type { ClauseTiming, ReviewSubtitleMode, StudioScene } from './types';
import { TOKENS } from '../theme/tokens';

export function hasDistinctPhoneticTts(displayText?: string, ttsText?: string): boolean {
  const norm = (s?: string) =>
    String(s ?? '')
      .trim()
      .replace(/[，。！？、；：,.!?;:…—]+$/g, '')
      .replace(/\s+/g, ' ')
      .toLowerCase();
  const d = norm(displayText);
  const t = norm(ttsText);
  return Boolean(d && t && d !== t);
}

const ENGLISH_TEXT_RE = /[A-Za-z\uFF21-\uFF3A\uFF41-\uFF5A]/;

export function hasEnglishText(displayText?: string, ttsText?: string): boolean {
  return ENGLISH_TEXT_RE.test(String(displayText ?? '')) || ENGLISH_TEXT_RE.test(String(ttsText ?? ''));
}

export const PreviewBurnInHud: React.FC<{
  chapterIndex?: number;
  activeScene?: StudioScene;
  activeCaption?: ClauseTiming;
  globalCurSec: number;
}> = ({ chapterIndex = 1, activeScene, activeCaption, globalCurSec }) => {
  if (!activeScene) return null;
  const isChanged = activeScene.diffStatus === 'modified' || activeScene.diffStatus === 'added';
  const totalSceneClauses = Math.max(1, activeScene.clauses?.length || 1);
  const clauseTag = activeCaption
    ? `句#${(activeCaption.clauseIndex ?? 0) + 1}/${totalSceneClauses}`
    : '停顿';
  const mm = String(Math.floor(Math.max(0, globalCurSec) / 60)).padStart(2, '0');
  const ss = String(Math.floor(Math.max(0, globalCurSec) % 60)).padStart(2, '0');
  const chTag = `Ch${String(chapterIndex || 1).padStart(2, '0')}`;

  return (
    <div
      style={{
        position: 'absolute',
        top: 16,
        right: 36,
        display: 'flex',
        alignItems: 'center',
        gap: 9,
        padding: '6px 14px',
        borderRadius: 10,
        background: 'rgba(12, 12, 14, 0.88)',
        border: `1px solid ${isChanged ? TOKENS.amber : 'rgba(254, 138, 0, 0.38)'}`,
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.36)',
        fontFamily: TOKENS.fontMono,
        fontSize: 16,
        fontWeight: 700,
        pointerEvents: 'none',
        zIndex: 70,
      }}
    >
      {isChanged && (
        <span
          style={{
            padding: '1px 7px',
            borderRadius: 5,
            background: TOKENS.amber,
            color: '#141416',
            fontSize: 13,
            fontWeight: 900,
            letterSpacing: '0.03em',
          }}
        >
          {activeScene.diffStatus === 'added' ? 'NEW' : 'DIFF'}
        </span>
      )}
      <span style={{ color: '#A1A1AA' }}>{chTag}</span>
      <span style={{ color: '#52525B' }}>·</span>
      <span style={{ color: TOKENS.amber, fontWeight: 800 }}>{activeScene.id}</span>
      <span style={{ color: '#52525B' }}>·</span>
      <span style={{ color: '#D4D4D8' }}>{activeScene.primitive}</span>
      <span style={{ color: '#52525B' }}>·</span>
      <span style={{ color: '#F4F4F5' }}>{clauseTag}</span>
      <span style={{ color: '#52525B' }}>·</span>
      <span style={{ color: '#A1A1AA' }}>{mm}:{ss}</span>
    </div>
  );
};

export const PreviewPhoneticSubPill: React.FC<{
  ttsText: string;
  opacity: number;
}> = ({ ttsText, opacity }) => {
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 8,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 66,
      }}
    >
      <div
        style={{
          background: 'rgba(12, 12, 14, 0.92)',
          border: '1px solid rgba(254, 138, 0, 0.42)',
          borderRadius: 8,
          padding: '3px 16px',
          fontFamily: TOKENS.fontMono,
          fontSize: 19,
          fontWeight: 700,
          color: '#FDBA74',
          maxWidth: '76%',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          opacity,
        }}
      >
        TTS · {ttsText}
      </div>
    </div>
  );
};

export const PreviewTranslationPill: React.FC<{
  reviewText: string;
  fontSize: number;
  maxWidthPct: number;
  opacity: number;
}> = ({ reviewText, fontSize, maxWidthPct, opacity }) => {
  return (
    <div
      style={{
        background: 'rgba(11, 18, 28, 0.90)',
        border: '1.5px solid rgba(56, 189, 248, 0.48)',
        borderRadius: 11,
        padding: '8px 26px',
        fontSize,
        fontWeight: 700,
        color: '#E0F2FE',
        letterSpacing: '0.015em',
        boxShadow: '0 8px 24px rgba(0,0,0,0.42)',
        maxWidth: `${maxWidthPct}%`,
        textAlign: 'center',
        lineHeight: 1.32,
        opacity,
      }}
    >
      {reviewText}
    </div>
  );
};

export const SubtitleCapsuleOverlay: React.FC<{
  caption: ClauseTiming;
  subFontSize: number;
  subMaxPct: number;
  capFade: number;
  previewHud: boolean;
  reviewSubMode: ReviewSubtitleMode;
}> = ({ caption, subFontSize, subMaxPct, capFade, previewHud, reviewSubMode }) => {
  const isXlSub = subFontSize >= 54;
  const isLargeSub = subFontSize > 44;
  const showTtsHint = previewHud && hasDistinctPhoneticTts(caption.displayText, caption.ttsText);
  const reviewTxt = String(caption.reviewText || '').trim();
  const effSubMode: ReviewSubtitleMode =
    reviewTxt && reviewSubMode !== 'orig' ? reviewSubMode : 'orig';
  const mainCaptionText = effSubMode === 'zh' ? reviewTxt : caption.displayText;
  const reviewFontSize = Math.max(26, Math.round(subFontSize * 0.68));
  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: isXlSub ? 48 : isLargeSub ? 54 : 61,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
          pointerEvents: 'none',
          zIndex: 60,
        }}
      >
        {effSubMode === 'bilingual' && (
          <PreviewTranslationPill
            reviewText={reviewTxt}
            fontSize={reviewFontSize}
            maxWidthPct={subMaxPct}
            opacity={capFade}
          />
        )}
        <div
          style={{
            background: TOKENS.subtitleBg,
            borderRadius: 14,
            padding: isXlSub ? '16px 42px' : '16px 38px',
            fontSize: subFontSize,
            fontWeight: 800,
            color: TOKENS.ink,
            letterSpacing: '0.015em',
            boxShadow: '0 12px 32px rgba(0,0,0,0.46)',
            maxWidth: `${subMaxPct}%`,
            textAlign: 'center',
            opacity: capFade,
            transform: 'none',
          }}
        >
          {mainCaptionText}
        </div>
      </div>
      {showTtsHint && <PreviewPhoneticSubPill ttsText={caption.ttsText} opacity={capFade} />}
    </>
  );
};
