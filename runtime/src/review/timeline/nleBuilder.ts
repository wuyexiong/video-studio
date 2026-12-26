import type { ChapterRenderPayload, StudioScene } from '../../core/types';
import type { RawProjectJson } from '../desktopBridge';
import type { ReviewNoteEntry } from '../timelineIndex';
import { buildNleBgmClips } from './nleBgmModel';
import { extractChapterScenesToTracks } from './nleSceneExtractor';
import type {
  NleAssetCategory,
  NleBgmClip,
  NleChapterMarker,
  NleMediaAsset,
  NleMediaClip,
  NleNoteMarker,
  NleOverlayClip,
  NlePauseGap,
  NleSelectionRef,
  NleSfxClip,
  NleSubtitleClip,
  NleTimelineModel,
  NleVideoClip,
  NleVoiceClip,
} from './nleTypes';

export function buildNleTimelineModel(
  chaptersRaw: ChapterRenderPayload[],
  rawProject: RawProjectJson | null | undefined,
  notes: Record<string, ReviewNoteEntry> = {},
  approvedScenes: Record<string, boolean> = {},
  masterAudioFile = ''
): NleTimelineModel {
  const list = Array.isArray(chaptersRaw) ? chaptersRaw : [];
  const fps = list[0]?.fps || rawProject?.fps || 30;

  const rawSceneById = new Map<string, { rawCh: any; rawSc: any; chapterIdx: number }>();
  const disabledScenes: Array<{ chapterIndex: number; sceneId: string; primitive: string; clauseCount: number }> = [];
  if (rawProject && Array.isArray(rawProject.chapters)) {
    rawProject.chapters.forEach((rawCh, cIdx) => {
      for (const rawSc of rawCh.scenes || []) {
        if (!rawSc?.id) continue;
        if (rawSc.disabled) {
          disabledScenes.push({
            chapterIndex: cIdx + 1,
            sceneId: rawSc.id,
            primitive: rawSc.primitive || 'unknown',
            clauseCount: Array.isArray(rawSc.clauses) ? rawSc.clauses.length : 0,
          });
        } else {
          rawSceneById.set(rawSc.id, { rawCh, rawSc, chapterIdx: cIdx + 1 });
        }
      }
    });
  }

  const hasRawProject = Boolean(rawProject && Array.isArray(rawProject.chapters));
  const isPassthroughMode = String(rawProject?.voice_mode || '').trim().toLowerCase() === 'passthrough';
  const defaultVoice = String(rawProject?.default_voice || rawProject?.voice || 'default');
  const defaultPreset = String(rawProject?.default_preset || 'default');
  const rawDefaultSpeed = Number(rawProject?.speed_factor);
  const defaultSpeed = Number.isFinite(rawDefaultSpeed) && rawDefaultSpeed > 0 ? rawDefaultSpeed : 1.0;
  const rawProjectPauseScale = Number(rawProject?.pause_scale);
  const projectPauseScale =
    Number.isFinite(rawProjectPauseScale) && rawProjectPauseScale > 0 ? rawProjectPauseScale : 1.0;
  const defaultSfxGainDb =
    rawProject?.sfx_gain_db !== undefined && rawProject?.sfx_gain_db !== null
      ? Number(rawProject.sfx_gain_db)
      : null;

  const chapters: NleChapterMarker[] = [];
  const videoClips: NleVideoClip[] = [];
  const mediaClips: NleMediaClip[] = [];
  const overlayClips: NleOverlayClip[] = [];
  const subtitleClips: NleSubtitleClip[] = [];
  const pauseGaps: NlePauseGap[] = [];
  const voiceClips: NleVoiceClip[] = [];
  const sfxClips: NleSfxClip[] = [];
  const bgmClips: NleBgmClip[] = [];
  const noteMarkers: NleNoteMarker[] = [];

  const assetMap = new Map<string, NleMediaAsset>();
  const registerAsset = (
    key: string,
    category: NleAssetCategory,
    name: string,
    path: string,
    detail: string,
    clipId: string,
    frame: number,
    sel?: NleSelectionRef,
    warn = false
  ) => {
    const prev = assetMap.get(key);
    if (prev) {
      prev.usageCount += 1;
      if (clipId && !prev.clipIds.includes(clipId)) prev.clipIds.push(clipId);
      if (warn) prev.warn = true;
    } else {
      assetMap.set(key, {
        key, category, name, path, detail, usageCount: 1,
        clipIds: clipId ? [clipId] : [], firstFrame: frame, firstSelection: sel, warn,
      });
    }
  };

  let cursorFrame = 0;
  let globalSceneNum = 0;
  const energyList: number[] = [];
  let totalCjk = 0;
  let totalWords = 0;
  let totalSpeechSec = 0;

  for (let cIdx = 0; cIdx < list.length; cIdx++) {
    const ch = list[cIdx];
    const chFps = ch.fps || fps;
    const chFrames = Math.max(30, Math.round((ch.chapterDurationSec || 5) * chFps));
    const chStartFrame = cursorFrame;
    const chEndFrame = chStartFrame + chFrames;
    const chStartSec = chStartFrame / chFps;
    const chEndSec = chEndFrame / chFps;
    const chNumber = ch.chapterIndex || cIdx + 1;
    const chTitle = ch.chapterTitle || `Chapter ${chNumber}`;

    const wf = Array.isArray(ch.waveform) ? ch.waveform : [];
    for (let f = 0; f < chFrames; f++) {
      const bars = wf[f];
      if (Array.isArray(bars) && bars.length > 0) {
        let sum = 0;
        let maxB = 0;
        for (let b = 0; b < bars.length; b++) {
          const v = Number(bars[b] || 0);
          sum += v;
          if (v > maxB) maxB = v;
        }
        energyList.push(maxB * 0.6 + (sum / bars.length) * 0.4);
      } else {
        energyList.push(0);
      }
    }

    const chId = `ch_${chNumber}`;
    const rawScenes: StudioScene[] = Array.isArray(ch.scenes) ? ch.scenes : [];
    chapters.push({
      id: chId, chapterIndex: chNumber, title: chTitle,
      startFrame: chStartFrame, endFrame: chEndFrame, startSec: chStartSec, endSec: chEndSec,
      durationSec: Number((chEndSec - chStartSec).toFixed(2)),
      sceneCount: rawScenes.length, audioFile: ch.audioFile || '', fps: chFps,
    });

    if (ch.audioFile) {
      registerAsset(
        `audio:${ch.audioFile}`, 'audio', `Ch${String(chNumber).padStart(2, '0')} 混音轨`,
        ch.audioFile, `${(chEndSec - chStartSec).toFixed(1)}s · 48kHz WAV`,
        '', chStartFrame, { kind: 'chapter', id: chId }
      );
    }

    const chapterHasAvatar = Boolean(
      ch.avatar && ch.avatar.enabled !== false && ch.avatar.sprites && Boolean(ch.avatar.sprites.idle)
    );
    if (chapterHasAvatar && ch.avatar) {
      const packName = ch.avatar.packName || 'Avatar Pack';
      const spriteCount = Object.keys(ch.avatar.sprites).length;
      if (!assetMap.has(`avatar:${packName}`)) {
        assetMap.set(`avatar:${packName}`, {
          key: `avatar:${packName}`, category: 'avatar', name: packName,
          path: `${spriteCount} 种情绪立绘 (${Object.keys(ch.avatar.sprites).slice(0, 4).join(', ')}${spriteCount > 4 ? '…' : ''})`,
          detail: `${ch.avatar.sizePx || 200}px · ${ch.avatar.position || 'bottom_left'}`,
          usageCount: 0, clipIds: [], firstFrame: chStartFrame,
        });
      }
    }

    if (!chapterHasAvatar && (ch.showWaveform !== false || ch.showSubtitles !== false)) {
      overlayClips.push({
        id: `ov_hud_ch${chNumber}`, overlayKind: 'hud', sceneId: rawScenes[0]?.id || chId,
        chapterIndex: chNumber,
        label: ch.showWaveform !== false ? `HUD + 波形 (${ch.waveformStyle || 'silk_prism'})` : '章节顶栏 HUD',
        mood: '', packName: '', position: 'top_left / bottom_right', shape: 'hud', glowMode: 'none',
        motion: 'spring', sizePx: ch.chapterHudFontSize || 40,
        waveformStyle: String(ch.waveformStyle || 'silk_prism'),
        showWaveform: ch.showWaveform !== false, showSubtitles: ch.showSubtitles !== false,
        startFrame: chStartFrame, endFrame: chEndFrame, startSec: chStartSec, endSec: chEndSec,
        durationSec: Number((chEndSec - chStartSec).toFixed(2)),
      });
    }

    const res = extractChapterScenesToTracks({
      ch, chNumber, chTitle, chFps, chStartFrame, chEndFrame, chStartSec, chEndSec,
      rawScenes, rawSceneById, hasRawProject, isPassthroughMode, defaultVoice, defaultPreset,
      defaultSpeed, projectPauseScale, defaultSfxGainDb, notes, approvedScenes, assetMap,
      registerAsset, videoClips, mediaClips, overlayClips, subtitleClips, pauseGaps, voiceClips, sfxClips,
      globalSceneNumStart: globalSceneNum,
    });
    globalSceneNum = res.nextGlobalSceneNum;
    totalCjk += res.cjkAdded;
    totalWords += res.wordsAdded;
    totalSpeechSec += res.speechSecAdded;
    cursorFrame = chEndFrame;
  }

  const totalFrames = Math.max(30, cursorFrame);
  const totalDurationSec = Math.max(1, totalFrames / fps);

  const frameEnergies = new Float32Array(totalFrames);
  let peakE = 0.001;
  for (let i = 0; i < Math.min(totalFrames, energyList.length); i++) {
    if (energyList[i] > peakE) peakE = energyList[i];
  }
  for (let i = 0; i < Math.min(totalFrames, energyList.length); i++) {
    frameEnergies[i] = Math.max(0, Math.min(1, energyList[i] / peakE));
  }

  if (masterAudioFile) {
    const masterKey = `audio_master:${masterAudioFile}`;
    assetMap.set(masterKey, {
      key: masterKey, category: 'audio', name: '全片主混音 (Master)', path: masterAudioFile,
      detail: `${totalDurationSec.toFixed(1)}s · 整片合并音轨`,
      usageCount: Math.max(1, voiceClips.length), clipIds: voiceClips.map((v) => v.id),
      firstFrame: voiceClips[0]?.startFrame ?? 0,
      firstSelection: voiceClips[0] ? { kind: 'voice', id: voiceClips[0].id } : undefined,
    });
  }

  for (const [k, asset] of Array.from(assetMap.entries())) {
    if (asset.category === 'avatar' && asset.usageCount === 0) assetMap.delete(k);
  }

  sfxClips.sort((a, b) => a.startFrame - b.startFrame || a.endFrame - b.endFrame);

  const sceneById = new Map(videoClips.map((v) => [v.sceneId, v]));
  if (hasRawProject && !isPassthroughMode) {
    bgmClips.push(
      ...buildNleBgmClips({
        rawProject, chapters, videoClips, fps, totalFrames, totalDurationSec, registerAsset,
      })
    );
  }

  for (const ds of disabledScenes) {
    assetMap.set(`disabled:${ds.sceneId}`, {
      key: `disabled:${ds.sceneId}`, category: 'disabled_scene', name: ds.sceneId,
      path: `Ch${String(ds.chapterIndex).padStart(2, '0')} · ${ds.primitive}`,
      detail: `已禁用 · ${ds.clauseCount} 句`, usageCount: 0, clipIds: [], firstFrame: 0,
    });
  }

  const subByKey = new Map(subtitleClips.map((s) => [s.clauseKey, s]));
  for (const entry of Object.values(notes)) {
    const sc = sceneById.get(entry.sceneId);
    if (!sc) continue;
    const cl = entry.type === 'clause' && entry.clauseIdx ? subByKey.get(`${entry.sceneId}_c${entry.clauseIdx}`) : undefined;
    const frame = cl ? cl.startFrame : sc.startFrame;
    noteMarkers.push({
      id: `note_${entry.key}`, noteKey: entry.key, sceneId: entry.sceneId, clauseIdx: entry.clauseIdx,
      chapterIndex: entry.chapterIndex, type: entry.type, frame, sec: frame / fps,
      tags: entry.tags || [], note: entry.note || '', text: entry.text || '',
    });
  }
  noteMarkers.sort((a, b) => a.frame - b.frame);

  const totalUnits = totalCjk + totalWords;
  const mainlyEn = totalWords > totalCjk;
  const avgPaceLabel =
    totalSpeechSec > 0 && totalUnits > 0
      ? `${(totalUnits / totalSpeechSec).toFixed(1)} ${mainlyEn ? '词/秒' : '字/秒'}`
      : '-';

  return {
    fps, totalFrames, totalDurationSec, hasRawProject, isPassthroughMode,
    chapters, videoClips, mediaClips, overlayClips, subtitleClips, pauseGaps, voiceClips, sfxClips, bgmClips, noteMarkers,
    mediaAssets: Array.from(assetMap.values()), disabledScenes, frameEnergies,
    stats: {
      chapterCount: chapters.length, sceneCount: videoClips.length, disabledSceneCount: disabledScenes.length,
      clauseCount: subtitleClips.length, mediaClipCount: mediaClips.length, sfxCount: sfxClips.length,
      bgmCount: bgmClips.length, noteCount: noteMarkers.length, avgPaceLabel,
    },
  };
}
