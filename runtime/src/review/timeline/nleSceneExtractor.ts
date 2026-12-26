import {
  isSceneFullBleed,
  type ChapterRenderPayload,
  type ClauseTiming,
  type StudioScene,
} from '../../core/types';
import { isAvatarVisibleOnScene } from '../../core/AvatarOverlay';
import { hasDistinctPhoneticTts, hasEnglishText } from '../../core/reviewHud';
import type { ReviewNoteEntry } from '../timelineIndex';
import type {
  NleCharTimingGlobal,
  NleMediaAsset,
  NleMediaClip,
  NleOverlayClip,
  NlePauseGap,
  NleRegisterAssetFn,
  NleSfxClip,
  NleSubtitleClip,
  NleVideoClip,
  NleVoiceClip,
} from './nleTypes';
import {
  CLAUSE_MOOD_GAIN_DB,
  KINETIC_SFX_PRIMITIVES,
  basenameOf,
  countTextUnits,
  estimateSfxDurationSec,
  extOf,
  isBannedSfxName,
  parseSfxCue,
  type ParsedSfxCue,
} from './nleSfxAndText';

export interface ExtractChapterSceneParams {
  ch: ChapterRenderPayload;
  chNumber: number;
  chTitle: string;
  chFps: number;
  chStartFrame: number;
  chEndFrame: number;
  chStartSec: number;
  chEndSec: number;
  rawScenes: StudioScene[];
  rawSceneById: Map<string, { rawCh: any; rawSc: any; chapterIdx: number }>;
  hasRawProject: boolean;
  isPassthroughMode: boolean;
  defaultVoice: string;
  defaultPreset: string;
  defaultSpeed: number;
  projectPauseScale: number;
  defaultSfxGainDb: number | null;
  notes: Record<string, ReviewNoteEntry>;
  approvedScenes: Record<string, boolean>;
  assetMap: Map<string, NleMediaAsset>;
  registerAsset: NleRegisterAssetFn;
  videoClips: NleVideoClip[];
  mediaClips: NleMediaClip[];
  overlayClips: NleOverlayClip[];
  subtitleClips: NleSubtitleClip[];
  pauseGaps: NlePauseGap[];
  voiceClips: NleVoiceClip[];
  sfxClips: NleSfxClip[];
  globalSceneNumStart: number;
}

export function extractChapterScenesToTracks(params: ExtractChapterSceneParams): {
  nextGlobalSceneNum: number;
  cjkAdded: number;
  wordsAdded: number;
  speechSecAdded: number;
} {
  const {
    ch, chNumber, chTitle, chFps, chStartFrame, chEndFrame, chStartSec, chEndSec,
    rawScenes, rawSceneById, hasRawProject, isPassthroughMode, defaultVoice, defaultPreset,
    defaultSpeed, projectPauseScale, defaultSfxGainDb, notes, approvedScenes, assetMap,
    registerAsset, videoClips, mediaClips, overlayClips, subtitleClips, pauseGaps, voiceClips, sfxClips,
  } = params;

  let globalSceneNum = params.globalSceneNumStart;
  let cjkAdded = 0;
  let wordsAdded = 0;
  let speechSecAdded = 0;

  for (let sIdx = 0; sIdx < rawScenes.length; sIdx++) {
    const sc = rawScenes[sIdx];
    globalSceneNum += 1;
    const scLocalStart = Math.max(0, Number(sc.start || 0));
    const scLocalEnd = Math.max(scLocalStart + 0.1, Number(sc.end || scLocalStart + (sc.duration || 3)));
    const scStartFrame = chStartFrame + Math.round(scLocalStart * chFps);
    const scEndFrame = Math.min(chEndFrame, Math.max(scStartFrame + 1, chStartFrame + Math.round(scLocalEnd * chFps)));
    const scStartSec = scStartFrame / chFps;
    const scEndSec = scEndFrame / chFps;
    const scDurSec = Number((scEndSec - scStartSec).toFixed(2));

    const rawRef = rawSceneById.get(sc.id);
    const rawSc = rawRef?.rawSc;
    const rawCh = rawRef?.rawCh;
    const scData = (sc.data && typeof sc.data === 'object' ? sc.data : {}) as Record<string, any>;
    const isFullBleed = isSceneFullBleed(sc.primitive, scData);

    const scClauses: ClauseTiming[] = Array.isArray(sc.clauses) ? sc.clauses : [];
    const scHasNote =
      Boolean(notes[sc.id]) ||
      scClauses.some((cl, i) => Boolean(notes[`${sc.id}_c${(cl.clauseIndex ?? i) + 1}`]));
    const approvalStatus: 'approved' | 'flagged' | 'pending' = scHasNote
      ? 'flagged'
      : approvedScenes[sc.id]
      ? 'approved'
      : 'pending';

    const blurZoneCount = Array.isArray(scData.blurZones) ? scData.blurZones.length : 0;
    const focusSeqCount = Array.isArray(scData.focusSequence) ? scData.focusSequence.length : 0;
    const hasFocusBox = Boolean(scData.focusBox && typeof scData.focusBox === 'object');

    const mediaFields: Array<{ key: string; role: NleMediaClip['mediaRole'] }> = [
      { key: 'videoFile', role: 'video' },
      { key: 'imageFile', role: 'image' },
      { key: 'secondaryImageFile', role: 'image_secondary' },
      { key: 'avatarFile', role: 'avatar_media' },
    ];
    let sceneMediaCount = 0;
    for (const mf of mediaFields) {
      const ref = scData[mf.key];
      if (typeof ref === 'string' && ref.trim()) {
        sceneMediaCount += 1;
        const filePath = ref.trim();
        const fileName = basenameOf(filePath);
        const ext = extOf(filePath) || (mf.role === 'video' ? 'MP4' : 'IMG');
        const mClipId = `med_${sc.id}_${mf.key}`;
        const assetKey = `media:${filePath}`;
        mediaClips.push({
          id: mClipId, assetKey, sceneId: sc.id, chapterIndex: chNumber, mediaRole: mf.role,
          filePath, fileName, ext, startFrame: scStartFrame, endFrame: scEndFrame,
          startSec: scStartSec, endSec: scEndSec, durationSec: scDurSec,
          mode: String(scData.mode || ''), fullBleed: isFullBleed,
          focusKeyframeCount: focusSeqCount, hasFocusBox, blurZoneCount, primitive: sc.primitive,
        });
        registerAsset(
          assetKey, mf.role === 'video' ? 'video' : 'image', fileName, filePath,
          `${ext}${focusSeqCount > 0 ? ` · ${focusSeqCount}聚焦` : ''}${blurZoneCount > 0 ? ` · ${blurZoneCount}脱敏` : ''}`,
          mClipId, scStartFrame, { kind: 'media', id: mClipId }
        );
      }
    }

    const avatarVis = isAvatarVisibleOnScene(ch.avatar, sc);
    const scMood = String(sc.avatarMood || 'neutral');

    videoClips.push({
      id: `vid_${sc.id}`, sceneId: sc.id, globalNum: globalSceneNum, chapterIndex: chNumber,
      chapterTitle: chTitle, primitive: sc.primitive, startFrame: scStartFrame, endFrame: scEndFrame,
      startSec: scStartSec, endSec: scEndSec, durationSec: scDurSec,
      diffStatus: sc.diffStatus === 'added' || sc.diffStatus === 'modified' ? sc.diffStatus : 'unchanged',
      approvalStatus, clauseCount: scClauses.length, leadText: String(scClauses[0]?.displayText || '').trim(),
      transitionKind: isFullBleed ? 'fade_only_full_bleed' : 'stage_spring',
      isFullBleed, mediaCount: sceneMediaCount, hasFocusCamera: focusSeqCount > 0 || hasFocusBox,
      blurZoneCount, avatarEnabled: avatarVis, avatarMood: scMood, rawData: scData,
    });

    if (avatarVis && ch.avatar) {
      const ovId = `ov_av_${sc.id}`;
      const packName = ch.avatar.packName || 'Avatar Pack';
      const clauseMoods = scClauses.map((c) => c.avatarMood).filter(Boolean) as string[];
      const moodLabel = clauseMoods.length > 0 ? Array.from(new Set([scMood, ...clauseMoods])).join(' → ') : scMood;
      overlayClips.push({
        id: ovId, overlayKind: 'avatar', sceneId: sc.id, chapterIndex: chNumber,
        label: `Avatar: ${moodLabel}`, mood: moodLabel, packName,
        position: ch.avatar.position || 'bottom_left', shape: ch.avatar.shape || 'sticker',
        glowMode: ch.avatar.glowMode || 'mood', motion: ch.avatar.motion || 'editorial',
        sizePx: ch.avatar.sizePx || 200, waveformStyle: String(ch.waveformStyle || 'silk_prism'),
        showWaveform: ch.showWaveform !== false, showSubtitles: ch.showSubtitles !== false,
        startFrame: scStartFrame, endFrame: scEndFrame, startSec: scStartSec, endSec: scEndSec, durationSec: scDurSec,
      });
      const avAsset = assetMap.get(`avatar:${packName}`);
      if (avAsset) {
        avAsset.usageCount += 1;
        avAsset.clipIds.push(ovId);
        if (!avAsset.firstSelection) {
          avAsset.firstSelection = { kind: 'overlay', id: ovId };
          avAsset.firstFrame = scStartFrame;
        }
      }
    }

    const defaultSceneSfxKind = sIdx === 0 ? 'warm_pop' : 'soft_transition';
    const rawScSfx = rawSc?.sfx;
    let sceneSfxCue: (ParsedSfxCue & { source: 'auto' | 'scene' }) | null = null;
    if (hasRawProject && !isPassthroughMode) {
      if (rawScSfx === undefined || rawScSfx === null) {
        if (sIdx === 0 || KINETIC_SFX_PRIMITIVES.has(sc.primitive)) {
          sceneSfxCue = { name: defaultSceneSfxKind, gainDb: defaultSfxGainDb, offsetSec: -0.045, align: 'start', source: 'auto' };
        }
      } else {
        const parsed = parseSfxCue(rawScSfx, defaultSceneSfxKind, defaultSfxGainDb);
        if (parsed) sceneSfxCue = { ...parsed, source: 'scene' };
      }
    }

    if (sceneSfxCue) {
      const trigSec = Math.max(chStartSec + 0.01, scStartSec + sceneSfxCue.offsetSec);
      const estDur = estimateSfxDurationSec(sceneSfxCue.name);
      const startSec = sceneSfxCue.align === 'end' ? Math.max(chStartSec, trigSec - estDur) : trigSec;
      const endSec = sceneSfxCue.align === 'end' ? Math.min(chEndSec, Math.max(startSec + 0.2, trigSec)) : Math.min(chEndSec, startSec + estDur);
      const sfxStartFrame = Math.max(chStartFrame, Math.round(startSec * chFps));
      const sfxEndFrame = Math.min(chEndFrame, Math.max(sfxStartFrame + 6, Math.round(endSec * chFps)));
      const sfxId = `sfx_sc_${sc.id}`;
      const assetKey = `sfx:${sceneSfxCue.name}`;
      const warn = isBannedSfxName(sceneSfxCue.name);
      sfxClips.push({
        id: sfxId, assetKey, name: sceneSfxCue.name, source: sceneSfxCue.source, sceneId: sc.id,
        chapterIndex: chNumber, align: sceneSfxCue.align, offsetMs: Math.round(sceneSfxCue.offsetSec * 1000),
        gainDb: sceneSfxCue.gainDb, triggerSec: Number(trigSec.toFixed(3)),
        startFrame: sfxStartFrame, endFrame: sfxEndFrame, startSec: sfxStartFrame / chFps, endSec: sfxEndFrame / chFps,
        durationSec: Number(((sfxEndFrame - sfxStartFrame) / chFps).toFixed(2)), audioHygieneWarn: warn,
      });
      registerAsset(
        assetKey, 'sfx', sceneSfxCue.name, sceneSfxCue.source === 'auto' ? '原语自动音效' : '场景 SFX 音效',
        warn ? '建议替换为纪录片白名单音效' : `${sceneSfxCue.align === 'end' ? '尾对齐' : '首对齐'}`,
        sfxId, sfxStartFrame, { kind: 'sfx', id: sfxId }, warn
      );
    }

    const rawScPauseScale = Number(rawSc?.pause_scale ?? rawCh?.pause_scale ?? projectPauseScale);
    const scPauseScale = Number.isFinite(rawScPauseScale) && rawScPauseScale > 0 ? rawScPauseScale : projectPauseScale;
    const rawScSpeed = Number(rawSc?.speed);
    const scSpeed = Number.isFinite(rawScSpeed) && rawScSpeed > 0 ? rawScSpeed : defaultSpeed;
    const rawClausesList = Array.isArray(rawSc?.clauses) ? rawSc.clauses : [];

    for (let i = 0; i < scClauses.length; i++) {
      const cl = scClauses[i];
      const rawClIdx = cl.clauseIndex ?? i;
      const clIdx1 = rawClIdx + 1;
      const clauseKey = `${sc.id}_c${clIdx1}`;
      const rawClCandidate = rawClausesList[rawClIdx] ?? rawClausesList[i];
      const rawClObj = typeof rawClCandidate === 'object' && rawClCandidate !== null ? (rawClCandidate as Record<string, any>) : null;

      const clLocalStart = Math.max(0, Number(cl.start ?? scLocalStart));
      const clLocalEnd = Math.max(clLocalStart + 0.05, Number(cl.end ?? clLocalStart + 1));
      const clStartFrame = chStartFrame + Math.round(clLocalStart * chFps);
      const clEndFrame = Math.min(chEndFrame, Math.max(clStartFrame + 2, chStartFrame + Math.round(clLocalEnd * chFps)));
      const clStartSec = clStartFrame / chFps;
      const clEndSec = clEndFrame / chFps;
      const clDurSec = Math.max(0.05, clEndSec - clStartSec);

      let nextStartSec = scEndSec;
      const isSceneEnd = i === scClauses.length - 1;
      if (i + 1 < scClauses.length) {
        nextStartSec = chStartSec + Math.max(0, Number(scClauses[i + 1].start ?? scLocalEnd));
      } else if (sIdx + 1 < rawScenes.length && rawScenes[sIdx + 1].clauses?.length) {
        nextStartSec = chStartSec + Math.max(0, Number(rawScenes[sIdx + 1].clauses[0].start ?? scLocalEnd));
      }
      const gapAfterMs = Math.max(0, Math.round((nextStartSec - clEndSec) * 1000));

      const disp = String(cl.displayText || '').trim();
      const tts = String(cl.ttsText || '').trim();
      const rev = String(cl.reviewText || '').trim();
      const units = countTextUnits(disp);
      cjkAdded += units.cjk;
      wordsAdded += units.words;
      speechSecAdded += clDurSec;
      const paceLabel = units.total > 0 && clDurSec > 0 ? `${(units.total / clDurSec).toFixed(1)} ${units.mainlyEn ? '词/秒' : '字/秒'}` : '-';

      const globalChars: NleCharTimingGlobal[] = (Array.isArray(cl.chars) ? cl.chars : []).map((chItem) => {
        const gs = chStartSec + Number(chItem.start || 0);
        const ge = chStartSec + Number(chItem.end || 0);
        return {
          text: String(chItem.text || ''), start: Number(chItem.start || 0), end: Number(chItem.end || 0),
          globalStartSec: Number(gs.toFixed(3)), globalEndSec: Number(ge.toFixed(3)),
          durationMs: Math.max(0, Math.round((ge - gs) * 1000)),
        };
      });

      subtitleClips.push({
        id: `sub_${clauseKey}`, clauseKey, sceneId: sc.id, chapterIndex: chNumber, clauseIdx1: clIdx1,
        totalSceneClauses: Math.max(1, scClauses.length), displayText: disp, ttsText: tts, reviewText: rev,
        hasReviewText: Boolean(rev), hasTtsDiff: hasDistinctPhoneticTts(disp, tts),
        hasEnglish: hasEnglishText(disp, tts), unitCount: units.total, paceLabel, gapAfterMs,
        startFrame: clStartFrame, endFrame: clEndFrame, startSec: clStartSec, endSec: clEndSec,
        durationSec: Number(clDurSec.toFixed(2)), chars: globalChars, hasNote: Boolean(notes[clauseKey]),
      });

      const gapEndFrame = Math.min(chEndFrame, Math.round(nextStartSec * chFps));
      if (gapAfterMs >= 140 && gapEndFrame > clEndFrame + 1) {
        const isChapterEnd = isSceneEnd && sIdx === rawScenes.length - 1;
        const overrideRaw =
          rawClObj?.pause_after_ms ?? rawClObj?.pause_ms ??
          (isSceneEnd ? rawSc?.pause_after_ms : null) ??
          (isChapterEnd ? rawCh?.chapter_tail_pause_ms : null);
        const overrideNum = overrideRaw !== undefined && overrideRaw !== null ? Number(overrideRaw) : NaN;
        pauseGaps.push({
          id: `gap_${clauseKey}`, sceneId: sc.id, chapterIndex: chNumber, afterClauseKey: clauseKey,
          afterClauseIdx1: clIdx1, isSceneEnd, durationMs: gapAfterMs, startFrame: clEndFrame,
          endFrame: gapEndFrame, startSec: clEndSec, endSec: gapEndFrame / chFps,
          overrideMs: Number.isFinite(overrideNum) ? overrideNum : null, pauseScale: scPauseScale,
        });
      }

      const effMood = String(cl.avatarMood || sc.avatarMood || '').trim().toLowerCase();
      const moodGainDb =
        effMood && CLAUSE_MOOD_GAIN_DB[effMood] !== undefined
          ? CLAUSE_MOOD_GAIN_DB[effMood]
          : sc.primitive === 'chapter_card' ? -0.4 : 0;
      const voiceName = String(cl.voice || rawClObj?.voice || rawSc?.voice || rawCh?.voice || defaultVoice);
      const presetName = String(cl.preset || rawClObj?.preset || rawSc?.preset || defaultPreset);

      const voiceClipId = `vox_${clauseKey}`;
      voiceClips.push({
        id: voiceClipId, clauseKey, sceneId: sc.id, chapterIndex: chNumber, clauseIdx1: clIdx1,
        voice: voiceName, preset: presetName, speed: scSpeed, moodGainDb,
        moodSource: effMood || (sc.primitive === 'chapter_card' ? 'chapter_card' : 'neutral'),
        pauseAfterMs: gapAfterMs, pauseScale: scPauseScale, chapterAudioFile: ch.audioFile || '',
        displayText: disp, ttsText: tts, startFrame: clStartFrame, endFrame: clEndFrame,
        startSec: clStartSec, endSec: clEndSec, durationSec: Number(clDurSec.toFixed(2)),
      });
      if (ch.audioFile) {
        const chAudioAsset = assetMap.get(`audio:${ch.audioFile}`);
        if (chAudioAsset && !chAudioAsset.clipIds.includes(voiceClipId)) chAudioAsset.clipIds.push(voiceClipId);
      }

      if (hasRawProject && !isPassthroughMode && rawClObj && rawClObj.sfx !== undefined && rawClObj.sfx !== null) {
        const parsedClSfx = parseSfxCue(rawClObj.sfx, 'click-soft', defaultSfxGainDb);
        if (parsedClSfx) {
          const trigSec = Math.max(chStartSec + 0.01, clStartSec + parsedClSfx.offsetSec);
          const estDur = estimateSfxDurationSec(parsedClSfx.name);
          const sSec = parsedClSfx.align === 'end' ? Math.max(chStartSec, trigSec - estDur) : trigSec;
          const eSec = parsedClSfx.align === 'end' ? Math.min(chEndSec, Math.max(sSec + 0.2, trigSec)) : Math.min(chEndSec, sSec + estDur);
          const sf = Math.max(chStartFrame, Math.round(sSec * chFps));
          const ef = Math.min(chEndFrame, Math.max(sf + 6, Math.round(eSec * chFps)));
          const sfxId = `sfx_cl_${clauseKey}`;
          const assetKey = `sfx:${parsedClSfx.name}`;
          const warn = isBannedSfxName(parsedClSfx.name);
          sfxClips.push({
            id: sfxId, assetKey, name: parsedClSfx.name, source: 'clause', sceneId: sc.id, clauseKey, clauseIdx1: clIdx1,
            chapterIndex: chNumber, align: parsedClSfx.align, offsetMs: Math.round(parsedClSfx.offsetSec * 1000),
            gainDb: parsedClSfx.gainDb, triggerSec: Number(trigSec.toFixed(3)), startFrame: sf, endFrame: ef,
            startSec: sf / chFps, endSec: ef / chFps, durationSec: Number(((ef - sf) / chFps).toFixed(2)), audioHygieneWarn: warn,
          });
          registerAsset(
            assetKey, 'sfx', parsedClSfx.name, '分句 SFX 音效',
            warn ? '建议替换为纪录片白名单音效' : `${parsedClSfx.align === 'end' ? '尾对齐' : '首对齐'}`,
            sfxId, sf, { kind: 'sfx', id: sfxId }, warn
          );
        }
      }
    }
  }

  return { nextGlobalSceneNum: globalSceneNum, cjkAdded, wordsAdded, speechSecAdded };
}
