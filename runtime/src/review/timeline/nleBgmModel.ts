import type {
  NleBgmClip,
  NleBgmMuteSpan,
  NleChapterMarker,
  NleSelectionRef,
  NleVideoClip,
} from './nleModel';

type RegisterAssetFn = (
  key: string,
  category: 'video' | 'image' | 'audio' | 'avatar',
  name: string,
  path: string,
  detail: string,
  clipId: string,
  startFrame: number,
  selection: NleSelectionRef
) => void;

function basenameOf(p: string): string {
  const clean = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function buildNleBgmClips(params: {
  rawProject: any;
  chapters: NleChapterMarker[];
  videoClips: NleVideoClip[];
  fps: number;
  totalFrames: number;
  totalDurationSec: number;
  registerAsset: RegisterAssetFn;
}): NleBgmClip[] {
  const { rawProject, chapters, videoClips, fps, totalFrames, totalDurationSec, registerAsset } = params;
  const bgmClips: NleBgmClip[] = [];
  const sceneById = new Map(videoClips.map((v) => [v.sceneId, v]));
  const rawBgm = rawProject?.bgm;
  let resolvedBgm = false;

  if (typeof rawBgm === 'string' || (typeof rawBgm === 'object' && rawBgm !== null)) {
    const bObj = typeof rawBgm === 'string' ? { file: rawBgm } : (rawBgm as Record<string, any>);
    const isEnabled = bObj.enabled !== false;
    const rawGain = bObj.gain_db !== undefined ? Number(bObj.gain_db) : -28;
    const rawDuck = bObj.duck_db !== undefined ? Number(bObj.duck_db) : -7;
    const rawFadeIn = bObj.fade_in_sec !== undefined ? Number(bObj.fade_in_sec) : 0.8;
    const rawFadeOut = bObj.fade_out_sec !== undefined ? Number(bObj.fade_out_sec) : 1.2;
    const rawCrossfade = bObj.crossfade_sec !== undefined ? Number(bObj.crossfade_sec) : 1.6;
    const safeGainDb = Number.isFinite(rawGain) ? rawGain : -28;
    const safeDuckDb = Number.isFinite(rawDuck) ? rawDuck : -7;
    const safeFadeInSec = Number.isFinite(rawFadeIn) ? rawFadeIn : 0.8;
    const safeFadeOutSec = Number.isFinite(rawFadeOut) ? rawFadeOut : 1.2;
    const safeCrossfadeSec = Number.isFinite(rawCrossfade) ? Math.max(0, Math.min(6, rawCrossfade)) : 1.6;
    const loop = bObj.loop !== undefined ? Boolean(bObj.loop) : true;
    const muteScenes: string[] = Array.isArray(bObj.mute_scenes)
      ? bObj.mute_scenes.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];
    const rawLead = bObj.mute_lead_sec !== undefined ? Number(bObj.mute_lead_sec) : 0.85;
    const muteLeadSec = Number.isFinite(rawLead) ? Math.max(0, Math.min(3.0, rawLead)) : 0.85;
    const muteFrameSpans: NleBgmMuteSpan[] = [];
    for (const sid of muteScenes) {
      const vClip = sceneById.get(sid);
      if (!vClip) continue;
      const mStart = Math.max(0, vClip.startFrame - Math.round(muteLeadSec * fps));
      const mEnd = Math.min(totalFrames, vClip.endFrame);
      if (mEnd > mStart) {
        muteFrameSpans.push({ sceneId: sid, startFrame: mStart, endFrame: mEnd });
      }
    }
    muteFrameSpans.sort((a, b) => a.startFrame - b.startFrame);

    const rawSegList: any[] = isEnabled && Array.isArray(bObj.segments) ? bObj.segments : [];
    const cleanSegs = rawSegList
      .map((item) => {
        if (typeof item === 'string') {
          const f = item.trim();
          return f
            ? { file: f, fromChapter: null as number | null, toChapter: null as number | null, gainDb: safeGainDb, duckDb: safeDuckDb }
            : null;
        }
        if (!item || typeof item !== 'object') return null;
        const f = String(item.file || item.name || '').trim();
        if (!f || ['none', 'off', 'false', 'mute', 'silent'].includes(f.toLowerCase())) return null;
        const fcRaw = item.from_chapter ?? item.fromChapter;
        const tcRaw = item.to_chapter ?? item.toChapter;
        const fc =
          fcRaw !== undefined && fcRaw !== null && String(fcRaw).trim() !== '' && Number.isFinite(Number(fcRaw))
            ? Math.max(1, Math.round(Number(fcRaw)))
            : null;
        const tc =
          tcRaw !== undefined && tcRaw !== null && String(tcRaw).trim() !== '' && Number.isFinite(Number(tcRaw))
            ? Math.max(1, Math.round(Number(tcRaw)))
            : null;
        const gRaw = item.gain_db ?? item.gainDb;
        const dRaw = item.duck_db ?? item.duckDb;
        return {
          file: f,
          fromChapter: fc,
          toChapter: tc,
          gainDb: gRaw !== undefined && Number.isFinite(Number(gRaw)) ? Number(gRaw) : safeGainDb,
          duckDb: dRaw !== undefined && Number.isFinite(Number(dRaw)) ? Number(dRaw) : safeDuckDb,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (isEnabled && cleanSegs.length > 0) {
      resolvedBgm = true;
      const nCh = Math.max(1, chapters.length);
      const anyBounds = cleanSegs.some((s) => s.fromChapter !== null || s.toChapter !== null);
      const resolvedSegs = cleanSegs.map((s) => ({ ...s }));
      if (!anyBounds) {
        if (nCh === 1) {
          resolvedSegs.forEach((s) => {
            s.fromChapter = 1;
            s.toChapter = 1;
          });
        } else if (resolvedSegs.length === 2) {
          const splitAt = Math.max(1, Math.min(nCh - 1, Math.round(nCh * 0.67)));
          resolvedSegs[0].fromChapter = 1;
          resolvedSegs[0].toChapter = splitAt;
          resolvedSegs[1].fromChapter = splitAt + 1;
          resolvedSegs[1].toChapter = nCh;
        } else {
          let cur = 1;
          resolvedSegs.forEach((s, i) => {
            const remSegs = resolvedSegs.length - i;
            const remCh = Math.max(1, nCh - cur + 1);
            const take = i < resolvedSegs.length - 1 ? Math.max(1, Math.ceil(remCh / remSegs)) : remCh;
            const endC = Math.min(nCh, cur + take - 1);
            s.fromChapter = Math.min(cur, nCh);
            s.toChapter = endC;
            cur = Math.min(nCh, endC + 1);
          });
        }
      } else {
        let prevTo = 0;
        resolvedSegs.forEach((s, i) => {
          const fc = s.fromChapter !== null ? Math.max(1, s.fromChapter) : Math.min(nCh, Math.max(1, prevTo + 1));
          const nextFc = i + 1 < resolvedSegs.length ? resolvedSegs[i + 1].fromChapter : null;
          const tc =
            s.toChapter !== null
              ? Math.max(fc, s.toChapter)
              : nextFc !== null && nextFc > fc
              ? nextFc - 1
              : Math.max(fc, nCh);
          s.fromChapter = fc;
          s.toChapter = tc;
          prevTo = tc;
        });
      }

      const isSingleChSplit = nCh === 1 && resolvedSegs.length >= 2;
      const chByIndex = new Map(chapters.map((c) => [c.chapterIndex, c]));
      resolvedSegs.forEach((seg, idx) => {
        const segNum = idx + 1;
        let segStartFrame = 0;
        let segEndFrame = totalFrames;
        let fc = seg.fromChapter || 1;
        let tc = seg.toChapter || nCh;
        if (isSingleChSplit) {
          const sliceF = Math.max(1, Math.floor(totalFrames / resolvedSegs.length));
          segStartFrame = idx * sliceF;
          segEndFrame = idx === resolvedSegs.length - 1 ? totalFrames : (idx + 1) * sliceF;
          fc = 1;
          tc = 1;
        } else {
          const matched: NleChapterMarker[] = [];
          for (let cNum = fc; cNum <= tc; cNum += 1) {
            const chItem = chByIndex.get(cNum);
            if (chItem) matched.push(chItem);
          }
          if (matched.length === 0) return;
          segStartFrame = matched[0].startFrame;
          segEndFrame = matched[matched.length - 1].endFrame;
          fc = matched[0].chapterIndex;
          tc = matched[matched.length - 1].chapterIndex;
        }
        if (segEndFrame <= segStartFrame) return;

        const segMuteSpans = muteFrameSpans
          .filter((ms) => ms.endFrame > segStartFrame && ms.startFrame < segEndFrame)
          .map((ms) => ({
            sceneId: ms.sceneId,
            startFrame: Math.max(segStartFrame, ms.startFrame),
            endFrame: Math.min(segEndFrame, ms.endFrame),
          }));
        const segStartSec = Number((segStartFrame / fps).toFixed(2));
        const segEndSec = Number((segEndFrame / fps).toFixed(2));
        const bgmId = `bgm_seg_${segNum}`;
        const assetKey = `bgm:${seg.file}`;
        const chTag = isSingleChSplit ? `段${segNum}` : fc === tc ? `Ch${fc}` : `Ch${fc}-${tc}`;

        bgmClips.push({
          id: bgmId,
          assetKey,
          kind: 'bgm',
          label: basenameOf(seg.file),
          filePath: seg.file,
          gainDb: seg.gainDb,
          duckDb: seg.duckDb,
          fadeInSec: idx === 0 ? safeFadeInSec : Number((safeCrossfadeSec * 0.5).toFixed(2)),
          fadeOutSec: idx === resolvedSegs.length - 1 ? safeFadeOutSec : Number((safeCrossfadeSec * 0.5).toFixed(2)),
          loop,
          muteScenes,
          muteFrameSpans: segMuteSpans,
          segmentIndex: segNum,
          fromChapter: fc,
          toChapter: tc,
          crossfadeSec: safeCrossfadeSec,
          startFrame: segStartFrame,
          endFrame: segEndFrame,
          startSec: segStartSec,
          endSec: segEndSec,
          durationSec: Number((segEndSec - segStartSec).toFixed(2)),
        });
        registerAsset(
          assetKey,
          'audio',
          `BGM · ${basenameOf(seg.file)}`,
          seg.file,
          `${chTag} · ${seg.gainDb} dB · 闪避 ${seg.duckDb} dB`,
          bgmId,
          segStartFrame,
          { kind: 'bgm', id: bgmId }
        );
      });
    } else {
      const bgmFile = isEnabled ? String(bObj.file || bObj.path || '').trim() : '';
      if (bgmFile) {
        resolvedBgm = true;
        const bgmId = 'bgm_main';
        const assetKey = `bgm:${bgmFile}`;
        bgmClips.push({
          id: bgmId,
          assetKey,
          kind: 'bgm',
          label: basenameOf(bgmFile),
          filePath: bgmFile,
          gainDb: safeGainDb,
          duckDb: safeDuckDb,
          fadeInSec: safeFadeInSec,
          fadeOutSec: safeFadeOutSec,
          loop,
          muteScenes,
          muteFrameSpans,
          startFrame: 0,
          endFrame: totalFrames,
          startSec: 0,
          endSec: totalDurationSec,
          durationSec: Number(totalDurationSec.toFixed(2)),
        });
        registerAsset(
          assetKey,
          'audio',
          `BGM · ${basenameOf(bgmFile)}`,
          bgmFile,
          `${safeGainDb} dB · 人声闪避 ${safeDuckDb} dB${muteScenes.length ? ` · ${muteScenes.length}幕静音` : ''}`,
          bgmId,
          0,
          { kind: 'bgm', id: bgmId }
        );
      }
    }
  }

  if (!resolvedBgm && rawProject?.ambient_bed) {
    const ambId = 'bgm_ambient_bed';
    bgmClips.push({
      id: ambId,
      assetKey: 'bgm:ambient_bed',
      kind: 'ambient_bed',
      label: 'Ambient Bed (柔和环境音床)',
      filePath: 'procedural://ambient_bed',
      gainDb: -32,
      duckDb: 0,
      fadeInSec: 0.45,
      fadeOutSec: 0.45,
      loop: true,
      muteScenes: [],
      muteFrameSpans: [],
      startFrame: 0,
      endFrame: totalFrames,
      startSec: 0,
      endSec: totalDurationSec,
      durationSec: Number(totalDurationSec.toFixed(2)),
    });
  }

  return bgmClips;
}
