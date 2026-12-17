import React, { useEffect, useMemo, useState } from 'react';
import {
  IconAlert,
  IconCheck,
  IconCopy,
  IconMessageSquare,
  IconPlay,
  IconRepeat,
  IconSliders,
  IconTrash,
} from '../Icons';
import { formatTimecode, type ReviewNoteEntry } from '../timelineIndex';
import {
  formatInspectorRawJson,
  formatInspectorRawValue,
  formatSmpteTimecode,
  type NleClipKind,
  type NleSelectionRef,
  type NleTimelineModel,
} from './nleModel';

const QUICK_NOTE_TAGS = ['画面', '节奏', '文案', '配音', '音效', '字幕'];

interface TimelineClipInspectorProps {
  model: NleTimelineModel;
  selection: NleSelectionRef | null;
  currentFrame: number;
  notes: Record<string, ReviewNoteEntry>;
  approvedScenes: Record<string, boolean>;
  saveState?: 'idle' | 'saving' | 'saved';
  isDryPreview?: boolean;
  noteInputOpen: boolean;
  onToggleNoteInput: () => void;
  onSeekFrame: (frame: number, shouldPlay?: boolean) => void;
  onLoopClip: (startFrame: number, endFrame: number, label: string) => void;
  onToggleSceneApproval: (sceneId: string) => void;
  onToggleNoteTag: (key: string, base: Omit<ReviewNoteEntry, 'tags' | 'note'>, tag: string) => void;
  onUpdateNoteText: (key: string, base: Omit<ReviewNoteEntry, 'tags' | 'note'>, text: string) => void;
  onDeleteNote: (key: string) => void;
  onCopyToClipboard: (text: string, toastLabel?: string) => void;
  onSelectClip: (sel: NleSelectionRef | null) => void;
}

function trackBadgeStyle(kind: NleClipKind): { code: string; label: string; color: string; bg: string } {
  switch (kind) {
    case 'video':
      return { code: 'V1', label: '主视频 / 分幕', color: '#93C5FD', bg: 'rgba(37, 99, 235, 0.25)' };
    case 'media':
      return { code: 'V2', label: '媒体素材', color: '#A5B4FC', bg: 'rgba(79, 70, 229, 0.28)' };
    case 'overlay':
      return { code: 'V3', label: '角色 / HUD', color: '#67E8F9', bg: 'rgba(8, 145, 178, 0.25)' };
    case 'subtitle':
      return { code: 'T1', label: '字幕片段', color: '#FCD34D', bg: 'rgba(217, 119, 6, 0.25)' };
    case 'pause':
      return { code: 'T1', label: '句间停顿', color: '#D4D4D8', bg: 'rgba(113, 113, 122, 0.25)' };
    case 'voice':
      return { code: 'A1', label: '配音人声', color: '#86EFAC', bg: 'rgba(22, 163, 74, 0.25)' };
    case 'sfx':
      return { code: 'A2', label: 'SFX 音效', color: '#D8B4FE', bg: 'rgba(147, 51, 234, 0.28)' };
    case 'bgm':
      return { code: 'A3', label: 'BGM / 环境音', color: '#5EEAD4', bg: 'rgba(13, 148, 136, 0.25)' };
    case 'chapter':
      return { code: 'M', label: '章节标记', color: '#CBD5E1', bg: 'rgba(100, 116, 139, 0.25)' };
    case 'note':
      return { code: 'M', label: '审片备注', color: '#FDA4AF', bg: 'rgba(229, 72, 77, 0.25)' };
  }
}

export const TimelineClipInspector: React.FC<TimelineClipInspectorProps> = React.memo(({
  model,
  selection,
  currentFrame,
  notes,
  approvedScenes,
  saveState = 'idle',
  isDryPreview = false,
  noteInputOpen,
  onToggleNoteInput,
  onSeekFrame,
  onLoopClip,
  onToggleSceneApproval,
  onToggleNoteTag,
  onUpdateNoteText,
  onDeleteNote,
  onCopyToClipboard,
  onSelectClip,
}) => {
  const [showRawJson, setShowRawJson] = useState(false);
  useEffect(() => {
    setShowRawJson(false);
  }, [selection?.kind, selection?.id]);

  const resolved = useMemo(() => {
    if (!selection) return null;
    switch (selection.kind) {
      case 'video':
        return { kind: 'video' as const, clip: model.videoClips.find((c) => c.id === selection.id) };
      case 'media':
        return { kind: 'media' as const, clip: model.mediaClips.find((c) => c.id === selection.id) };
      case 'overlay':
        return { kind: 'overlay' as const, clip: model.overlayClips.find((c) => c.id === selection.id) };
      case 'subtitle':
        return { kind: 'subtitle' as const, clip: model.subtitleClips.find((c) => c.id === selection.id) };
      case 'pause':
        return { kind: 'pause' as const, clip: model.pauseGaps.find((c) => c.id === selection.id) };
      case 'voice':
        return { kind: 'voice' as const, clip: model.voiceClips.find((c) => c.id === selection.id) };
      case 'sfx':
        return { kind: 'sfx' as const, clip: model.sfxClips.find((c) => c.id === selection.id) };
      case 'bgm':
        return { kind: 'bgm' as const, clip: model.bgmClips.find((c) => c.id === selection.id) };
      case 'chapter':
        return { kind: 'chapter' as const, clip: model.chapters.find((c) => c.id === selection.id) };
      case 'note':
        return { kind: 'note' as const, clip: model.noteMarkers.find((c) => c.id === selection.id) };
    }
  }, [model, selection]);

  // Resolve active playhead clips ONLY when no specific clip is selected (avoids 20Hz linear scans during playback)
  const hasSelectedClip = Boolean(resolved?.clip);
  const playheadSummary = useMemo(() => {
    if (hasSelectedClip) {
      return { video: undefined, sub: undefined, voice: undefined, media: undefined, sfx: undefined };
    }
    const f = currentFrame;
    const video = model.videoClips.find((c) => f >= c.startFrame && f < c.endFrame) || model.videoClips[0];
    const sub = model.subtitleClips.find((c) => f >= c.startFrame && f <= c.endFrame);
    const voice = model.voiceClips.find((c) => f >= c.startFrame && f <= c.endFrame);
    const media = model.mediaClips.find((c) => f >= c.startFrame && f < c.endFrame);
    const sfx = model.sfxClips.find((c) => f >= c.startFrame && f <= c.endFrame);
    return { video, sub, voice, media, sfx };
  }, [currentFrame, hasSelectedClip, model]);

  // Derive target ReviewNoteEntry base for the selected clip (or current playhead scene/clause)
  const noteTarget = useMemo((): {
    key: string;
    label: string;
    sceneId: string;
    base: Omit<ReviewNoteEntry, 'tags' | 'note'>;
  } | null => {
    const pickScene = (sceneId: string) => model.videoClips.find((v) => v.sceneId === sceneId);
    const pickSub = (clauseKey: string) => model.subtitleClips.find((s) => s.clauseKey === clauseKey);

    if (resolved?.clip) {
      if (resolved.kind === 'subtitle' || resolved.kind === 'voice') {
        const cl = pickSub(resolved.clip.clauseKey);
        if (cl) {
          return {
            key: cl.clauseKey,
            label: `${cl.sceneId} · 句#${cl.clauseIdx1}`,
            sceneId: cl.sceneId,
            base: {
              key: cl.clauseKey,
              type: 'clause',
              chapterIndex: cl.chapterIndex,
              sceneId: cl.sceneId,
              clauseIdx: cl.clauseIdx1,
              ts: formatTimecode(cl.startSec),
              text: cl.displayText,
              ttsText: cl.ttsText,
            },
          };
        }
      }
      if (resolved.kind === 'pause') {
        const cl = pickSub(resolved.clip.afterClauseKey);
        if (cl) {
          return {
            key: cl.clauseKey,
            label: `${cl.sceneId} · 句#${cl.clauseIdx1} 后停顿`,
            sceneId: cl.sceneId,
            base: {
              key: cl.clauseKey,
              type: 'clause',
              chapterIndex: cl.chapterIndex,
              sceneId: cl.sceneId,
              clauseIdx: cl.clauseIdx1,
              ts: formatTimecode(cl.startSec),
              text: cl.displayText,
              ttsText: cl.ttsText,
            },
          };
        }
      }
      if (resolved.kind === 'sfx' && resolved.clip.clauseKey) {
        const cl = pickSub(resolved.clip.clauseKey);
        if (cl) {
          return {
            key: cl.clauseKey,
            label: `${cl.sceneId} · 句#${cl.clauseIdx1} (${resolved.clip.name})`,
            sceneId: cl.sceneId,
            base: {
              key: cl.clauseKey,
              type: 'clause',
              chapterIndex: cl.chapterIndex,
              sceneId: cl.sceneId,
              clauseIdx: cl.clauseIdx1,
              ts: formatTimecode(cl.startSec),
              text: cl.displayText,
              ttsText: cl.ttsText,
            },
          };
        }
      }
      if (resolved.kind === 'note') {
        const existing = notes[resolved.clip.noteKey];
        if (existing) {
          return {
            key: existing.key,
            label: existing.type === 'clause' ? `${existing.sceneId} · 句#${existing.clauseIdx}` : existing.sceneId,
            sceneId: existing.sceneId,
            base: {
              key: existing.key,
              type: existing.type,
              chapterIndex: existing.chapterIndex,
              sceneId: existing.sceneId,
              clauseIdx: existing.clauseIdx,
              primitive: existing.primitive,
              ts: existing.ts,
              text: existing.text,
              ttsText: existing.ttsText,
            },
          };
        }
      }
      const sid =
        'sceneId' in resolved.clip
          ? resolved.clip.sceneId
          : resolved.kind === 'chapter'
          ? model.videoClips.find((v) => v.chapterIndex === resolved.clip!.chapterIndex)?.sceneId
          : model.videoClips[0]?.sceneId;
      const sc = sid ? pickScene(sid) : undefined;
      if (sc) {
        return {
          key: sc.sceneId,
          label:
            resolved.kind === 'bgm'
              ? resolved.clip.segmentIndex !== undefined
                ? `BGM 段${resolved.clip.segmentIndex} (${sc.sceneId})`
                : `全片 BGM (${sc.sceneId})`
              : `${sc.sceneId} · ${sc.primitive}`,
          sceneId: sc.sceneId,
          base: {
            key: sc.sceneId,
            type: 'scene',
            chapterIndex: sc.chapterIndex,
            sceneId: sc.sceneId,
            primitive: sc.primitive,
            ts: formatTimecode(sc.startSec),
            text: sc.leadText,
          },
        };
      }
    }

    if (playheadSummary.sub) {
      const cl = playheadSummary.sub;
      return {
        key: cl.clauseKey,
        label: `${cl.sceneId} · 句#${cl.clauseIdx1}`,
        sceneId: cl.sceneId,
        base: {
          key: cl.clauseKey,
          type: 'clause',
          chapterIndex: cl.chapterIndex,
          sceneId: cl.sceneId,
          clauseIdx: cl.clauseIdx1,
          ts: formatTimecode(cl.startSec),
          text: cl.displayText,
          ttsText: cl.ttsText,
        },
      };
    }
    if (playheadSummary.video) {
      const sc = playheadSummary.video;
      return {
        key: sc.sceneId,
        label: `${sc.sceneId} · ${sc.primitive}`,
        sceneId: sc.sceneId,
        base: {
          key: sc.sceneId,
          type: 'scene',
          chapterIndex: sc.chapterIndex,
          sceneId: sc.sceneId,
          primitive: sc.primitive,
          ts: formatTimecode(sc.startSec),
          text: sc.leadText,
        },
      };
    }
    return null;
  }, [model.subtitleClips, model.videoClips, notes, playheadSummary.sub, playheadSummary.video, resolved]);

  const activeNote = noteTarget ? notes[noteTarget.key] : undefined;
  const shouldShowNoteBox = noteInputOpen || Boolean(activeNote);

  const renderNoteComposer = () => {
    if (!noteTarget || !shouldShowNoteBox) return null;
    const tags = activeNote?.tags || [];
    const noteText = activeNote?.note || '';
    return (
      <div className="nle-note-box">
        <div className="nle-insp-sec-title">
          <span style={{ color: '#FDA4AF', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <IconMessageSquare size={11} />
            审片备注 · {noteTarget.label}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {activeNote && saveState !== 'idle' && (
              <span style={{ fontSize: 10, color: saveState === 'saved' ? '#62C073' : '#909090' }}>
                {saveState === 'saving' ? '保存中…' : '已自动落盘'}
              </span>
            )}
            {activeNote && (
              <button
                type="button"
                className="rv-mini"
                onClick={() => onDeleteNote(noteTarget.key)}
                title="删除此条审片备注"
                style={{ color: '#FF8084' }}
              >
                <IconTrash size={10} />
              </button>
            )}
          </span>
        </div>
        <div className="nle-note-tags">
          {QUICK_NOTE_TAGS.map((tag) => {
            const isOn = tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                className={`nle-note-tag ${isOn ? 'active' : ''}`}
                onClick={() => onToggleNoteTag(noteTarget.key, noteTarget.base, tag)}
              >
                {tag}
              </button>
            );
          })}
        </div>
        <textarea
          id="nle_note_textarea"
          className="nle-note-textarea"
          placeholder="记录具体修改意见（自动同步至审片台修改篮，Esc 退出编辑）…"
          value={noteText}
          onChange={(e) => onUpdateNoteText(noteTarget.key, noteTarget.base, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              e.currentTarget.blur();
            }
          }}
        />
      </div>
    );
  };

  // Global overview when no specific clip is selected
  if (!resolved || !resolved.clip) {
    return (
      <aside className="nle-inspector" aria-label="片段属性检查器">
        <div className="nle-pane-hdr">
          <span className="nle-pane-title">
            <IconSliders size={12} />
            剪辑属性检查器
          </span>
          <span className="nle-pane-count">序列总览</span>
        </div>
        <div className="nle-insp-scroll">
          <div className="nle-insp-hero">
            <div className="nle-insp-hero-top">
              <span className="nle-track-chip" style={{ color: '#E4E4E7', background: '#1A1A22', borderColor: '#2E2E3A' }}>
                SEQ · 16:9 序列
              </span>
              <span style={{ fontSize: 10, color: '#71717A', fontFamily: '"SF Mono", Menlo, monospace' }}>
                {model.totalFrames} 帧
              </span>
            </div>
            <div className="nle-insp-title">点击下方任意轨道片段查看完整剪辑参数</div>
            <div className="nle-insp-actions">
              <button type="button" className="rv-mini" onClick={onToggleNoteInput}>
                <IconMessageSquare size={11} />
                在当前播放头记备注
              </button>
            </div>
          </div>

          {renderNoteComposer()}

          <div className="nle-insp-card">
            <div className="nle-insp-sec-title">
              <span>序列统计规格</span>
              <span>1920×1080 · {model.fps}fps</span>
            </div>
            <div className="nle-kv-grid">
              <span className="nle-kv-k">总时长</span>
              <span className="nle-kv-v">
                {formatSmpteTimecode(model.totalDurationSec, model.fps, true)} ({model.totalDurationSec.toFixed(2)}s)
              </span>
              <span className="nle-kv-k">章节 / 分幕</span>
              <span className="nle-kv-v">
                {model.stats.chapterCount} 章 · {model.stats.sceneCount} 幕
                {model.stats.disabledSceneCount > 0 ? ` (+${model.stats.disabledSceneCount} 禁用)` : ''}
              </span>
              <span className="nle-kv-k">字幕 / 人声</span>
              <span className="nle-kv-v">
                {model.stats.clauseCount} 句 · 均速 {model.stats.avgPaceLabel}
              </span>
              <span className="nle-kv-k">媒体 / 音效</span>
              <span className="nle-kv-v">
                {model.stats.mediaClipCount} 媒体 · {model.stats.sfxCount} SFX · {model.stats.bgmCount} BGM
              </span>
              <span className="nle-kv-k">审片备注</span>
              <span className="nle-kv-v">{model.stats.noteCount} 条</span>
            </div>
          </div>

          <div className="nle-insp-card">
            <div className="nle-insp-sec-title">
              <span>当前播放头切片</span>
              <span>F{currentFrame}</span>
            </div>
            <div className="nle-asset-list">
              {playheadSummary.video && (
                <button
                  type="button"
                  className="nle-asset-item"
                  onClick={() => onSelectClip({ kind: 'video', id: playheadSummary.video!.id })}
                >
                  <span className="nle-asset-dot" style={{ background: '#3B82F6' }} />
                  <div className="nle-asset-main">
                    <div className="nle-asset-name">V1 · {playheadSummary.video.sceneId}</div>
                    <div className="nle-asset-meta">{playheadSummary.video.primitive}</div>
                  </div>
                </button>
              )}
              {playheadSummary.media && (
                <button
                  type="button"
                  className="nle-asset-item"
                  onClick={() => onSelectClip({ kind: 'media', id: playheadSummary.media!.id })}
                >
                  <span className="nle-asset-dot" style={{ background: '#6366F1' }} />
                  <div className="nle-asset-main">
                    <div className="nle-asset-name">V2 · {playheadSummary.media.fileName}</div>
                    <div className="nle-asset-meta">{playheadSummary.media.ext}</div>
                  </div>
                </button>
              )}
              {playheadSummary.sub && (
                <button
                  type="button"
                  className="nle-asset-item"
                  onClick={() => onSelectClip({ kind: 'subtitle', id: playheadSummary.sub!.id })}
                >
                  <span className="nle-asset-dot" style={{ background: '#F59E0B' }} />
                  <div className="nle-asset-main">
                    <div className="nle-asset-name">
                      T1 · 句#{playheadSummary.sub.clauseIdx1}
                    </div>
                    <div className="nle-asset-meta">{playheadSummary.sub.displayText}</div>
                  </div>
                </button>
              )}
              {playheadSummary.voice && (
                <button
                  type="button"
                  className="nle-asset-item"
                  onClick={() => onSelectClip({ kind: 'voice', id: playheadSummary.voice!.id })}
                >
                  <span className="nle-asset-dot" style={{ background: '#22C55E' }} />
                  <div className="nle-asset-main">
                    <div className="nle-asset-name">A1 · {playheadSummary.voice.voice}</div>
                    <div className="nle-asset-meta">
                      {playheadSummary.voice.preset} · {playheadSummary.voice.speed}x
                    </div>
                  </div>
                </button>
              )}
              {playheadSummary.sfx && (
                <button
                  type="button"
                  className="nle-asset-item"
                  onClick={() => onSelectClip({ kind: 'sfx', id: playheadSummary.sfx!.id })}
                >
                  <span className="nle-asset-dot" style={{ background: '#A855F7' }} />
                  <div className="nle-asset-main">
                    <div className="nle-asset-name">A2 · {playheadSummary.sfx.name}</div>
                    <div className="nle-asset-meta">{playheadSummary.sfx.align}</div>
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>
    );
  }

  const badge = trackBadgeStyle(resolved.kind);
  const clip = resolved.clip;
  const startFrame = 'startFrame' in clip ? clip.startFrame : clip.frame;
  const endFrame = 'endFrame' in clip ? clip.endFrame : Math.min(model.totalFrames, clip.frame + model.fps * 2);
  const startSec = 'startSec' in clip ? clip.startSec : clip.sec;
  const endSec = 'endSec' in clip ? clip.endSec : endFrame / model.fps;
  const frameCount = Math.max(1, endFrame - startFrame);
  const durSec = Number(((endFrame - startFrame) / model.fps).toFixed(2));

  let heroTitle = '';
  if (resolved.kind === 'video') heroTitle = `${resolved.clip.sceneId} · ${resolved.clip.primitive}`;
  else if (resolved.kind === 'media') heroTitle = resolved.clip.fileName;
  else if (resolved.kind === 'overlay') heroTitle = resolved.clip.label;
  else if (resolved.kind === 'subtitle') heroTitle = `${resolved.clip.sceneId} · 句#${resolved.clip.clauseIdx1}/${resolved.clip.totalSceneClauses}`;
  else if (resolved.kind === 'pause') heroTitle = `句间停顿 ${resolved.clip.durationMs}ms`;
  else if (resolved.kind === 'voice') heroTitle = `人声 · ${resolved.clip.sceneId} 句#${resolved.clip.clauseIdx1}`;
  else if (resolved.kind === 'sfx') heroTitle = `SFX · ${resolved.clip.name}`;
  else if (resolved.kind === 'bgm') heroTitle = resolved.clip.label;
  else if (resolved.kind === 'chapter') heroTitle = `Ch${String(resolved.clip.chapterIndex).padStart(2, '0')} · ${resolved.clip.title}`;
  else if (resolved.kind === 'note') heroTitle = `审片备注 · ${resolved.clip.sceneId}`;

  return (
    <aside className="nle-inspector" aria-label="片段属性检查器">
      <div className="nle-pane-hdr">
        <span className="nle-pane-title">
          <IconSliders size={12} />
          剪辑属性检查器
        </span>
        <button
          type="button"
          className="rv-mini"
          onClick={() => onSelectClip(null)}
          title="返回序列总览 (Esc)"
        >
          总览
        </button>
      </div>

      <div className="nle-insp-scroll">
        <div className="nle-insp-hero">
          <div className="nle-insp-hero-top">
            <span
              className="nle-track-chip"
              style={{ color: badge.color, background: badge.bg, borderColor: `${badge.color}44` }}
            >
              {badge.code} · {badge.label}
            </span>
            <span style={{ fontSize: 10, color: '#8A8A98', fontFamily: '"SF Mono", Menlo, monospace' }}>
              {durSec}s · {frameCount}f
            </span>
          </div>
          <div className="nle-insp-title">{heroTitle}</div>
          <div className="nle-insp-tc-row">
            <span>
              IN {formatSmpteTimecode(startSec, model.fps)} (F{startFrame})
            </span>
            <span>
              OUT {formatSmpteTimecode(endSec, model.fps)} (F{endFrame})
            </span>
          </div>
          <div className="nle-insp-actions">
            <button type="button" className="rv-mini" onClick={() => onSeekFrame(startFrame, true)}>
              <IconPlay size={10} />
              从头播放
            </button>
            <button
              type="button"
              className="rv-mini"
              onClick={() => onLoopClip(startFrame, endFrame, heroTitle)}
            >
              <IconRepeat size={10} />
              循环此段
            </button>
            {noteTarget && (
              <button
                type="button"
                className={`rv-mini ${shouldShowNoteBox ? 'active' : ''}`}
                onClick={() => {
                  if (activeNote) {
                    const el = document.getElementById('nle_note_textarea') as HTMLTextAreaElement | null;
                    if (el) el.focus();
                    return;
                  }
                  onToggleNoteInput();
                }}
              >
                <IconMessageSquare size={10} />
                {activeNote ? '编辑备注' : '记审片备注'}
              </button>
            )}
            {resolved.kind === 'video' && (() => {
              const isFlagged = resolved.clip.approvalStatus === 'flagged';
              const isApprovedEff = Boolean(approvedScenes[resolved.clip.sceneId]) && !isFlagged;
              return (
                <button
                  type="button"
                  className={`rv-mini ${isApprovedEff ? 'active' : ''}`}
                  disabled={isFlagged}
                  title={isFlagged ? '该分幕存在未处理的审片备注，清除备注后可标记通过' : undefined}
                  onClick={() => onToggleSceneApproval(resolved.clip!.sceneId)}
                >
                  <IconCheck size={10} />
                  {isFlagged ? '待修改' : isApprovedEff ? '已通过' : '标记通过'}
                </button>
              );
            })()}
          </div>
        </div>

        {renderNoteComposer()}

        {/* V1 Video Scene Details */}
        {resolved.kind === 'video' && (
          <>
            <div className="nle-insp-card">
              <div className="nle-insp-sec-title">
                <span>画面与剪辑规格</span>
                <span>#{String(resolved.clip.globalNum).padStart(2, '0')}</span>
              </div>
              <div className="nle-kv-grid">
                <span className="nle-kv-k">所属章节</span>
                <span className="nle-kv-v prose">
                  Ch{String(resolved.clip.chapterIndex).padStart(2, '0')} · {resolved.clip.chapterTitle}
                </span>
                <span className="nle-kv-k">视觉原语</span>
                <span className="nle-kv-v">{resolved.clip.primitive}</span>
                <span className="nle-kv-k">转场方式</span>
                <span className="nle-kv-v">
                  {resolved.clip.transitionKind === 'fade_only_full_bleed'
                    ? 'Full-Bleed 淡入淡出'
                    : 'SceneStageTransition 弹性切入'}
                </span>
                <span className="nle-kv-k">包含内容</span>
                <span className="nle-kv-v">
                  {resolved.clip.clauseCount} 句台词 · {resolved.clip.mediaCount} 媒体
                  {resolved.clip.hasFocusCamera ? ' · 镜头推拉' : ''}
                  {resolved.clip.blurZoneCount > 0 ? ` · ${resolved.clip.blurZoneCount} 处脱敏` : ''}
                </span>
                <span className="nle-kv-k">审片状态</span>
                <span className="nle-kv-v">
                  {resolved.clip.approvalStatus === 'flagged'
                    ? '待修改（有备注）'
                    : resolved.clip.approvalStatus === 'approved'
                    ? '已验收通过'
                    : '待审阅'}
                  {resolved.clip.diffStatus !== 'unchanged' ? ` · Diff: ${resolved.clip.diffStatus}` : ''}
                </span>
                <span className="nle-kv-k">伴随角色</span>
                <span className="nle-kv-v">
                  {resolved.clip.avatarEnabled ? `开启 (${resolved.clip.avatarMood})` : '本幕隐藏/未开启'}
                </span>
              </div>
            </div>

            <div className="nle-insp-card">
              <div className="nle-insp-sec-title">
                <span>scene.data 视觉参数 ({Object.keys(resolved.clip.rawData).length})</span>
                <div style={{ display: 'inline-flex', gap: 4 }}>
                  <button
                    type="button"
                    className="rv-mini"
                    onClick={() => setShowRawJson((v) => !v)}
                    style={{ padding: '1px 5px', fontSize: 10 }}
                  >
                    {showRawJson ? '表格' : 'JSON'}
                  </button>
                  <button
                    type="button"
                    className="rv-mini"
                    onClick={() =>
                      onCopyToClipboard(
                        formatInspectorRawJson(resolved.clip!.rawData),
                        `已复制 ${resolved.clip!.sceneId} 参数 JSON`
                      )
                    }
                    style={{ padding: '1px 5px', fontSize: 10 }}
                  >
                    <IconCopy size={10} />
                  </button>
                </div>
              </div>
              {showRawJson ? (
                <pre
                  style={{
                    fontSize: 10,
                    fontFamily: '"SF Mono", Menlo, monospace',
                    color: '#D4D4D8',
                    background: '#060608',
                    padding: 8,
                    borderRadius: 5,
                    border: '1px solid #1E1E26',
                    overflowX: 'auto',
                    maxHeight: 220,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {formatInspectorRawJson(resolved.clip.rawData)}
                </pre>
              ) : (
                <div className="nle-kv-grid">
                  {Object.entries(resolved.clip.rawData).map(([k, v]) => (
                    <React.Fragment key={k}>
                      <span className="nle-kv-k">{k}</span>
                      <span className="nle-kv-v">{formatInspectorRawValue(v)}</span>
                    </React.Fragment>
                  ))}
                  {Object.keys(resolved.clip.rawData).length === 0 && (
                    <span className="nle-kv-k" style={{ gridColumn: '1 / -1' }}>
                      无额外视觉字段
                    </span>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* V2 Media Details */}
        {resolved.kind === 'media' && (
          <div className="nle-insp-card">
            <div className="nle-insp-sec-title">
              <span>媒体素材参数</span>
              <span>{resolved.clip.ext}</span>
            </div>
            <div className="nle-kv-grid">
              <span className="nle-kv-k">文件路径</span>
              <span className="nle-kv-v">{resolved.clip.filePath}</span>
              <span className="nle-kv-k">素材角色</span>
              <span className="nle-kv-v">{resolved.clip.mediaRole}</span>
              <span className="nle-kv-k">承载分幕</span>
              <span className="nle-kv-v">
                {resolved.clip.sceneId} ({resolved.clip.primitive})
              </span>
              <span className="nle-kv-k">铺满模式</span>
              <span className="nle-kv-v">
                {resolved.clip.fullBleed ? 'Full-Bleed 全画幅' : resolved.clip.mode || '标准安全区卡片'}
              </span>
              <span className="nle-kv-k">镜头聚焦</span>
              <span className="nle-kv-v">
                {resolved.clip.focusKeyframeCount > 0
                  ? `focusSequence · ${resolved.clip.focusKeyframeCount} 个关键帧`
                  : resolved.clip.hasFocusBox
                  ? '静态 focusBox 放大框'
                  : '无镜头缩放'}
              </span>
              <span className="nle-kv-k">脱敏打码</span>
              <span className="nle-kv-v">
                {resolved.clip.blurZoneCount > 0 ? `${resolved.clip.blurZoneCount} 个 blurZone 区域` : '无'}
              </span>
            </div>
          </div>
        )}

        {/* V3 Overlay / Avatar Details */}
        {resolved.kind === 'overlay' && (
          <div className="nle-insp-card">
            <div className="nle-insp-sec-title">
              <span>{resolved.clip.overlayKind === 'avatar' ? '伴随角色配置' : 'HUD 叠层配置'}</span>
              <span>Ch{String(resolved.clip.chapterIndex).padStart(2, '0')}</span>
            </div>
            <div className="nle-kv-grid">
              {resolved.clip.overlayKind === 'avatar' ? (
                <>
                  <span className="nle-kv-k">角色包</span>
                  <span className="nle-kv-v">{resolved.clip.packName}</span>
                  <span className="nle-kv-k">情绪轨</span>
                  <span className="nle-kv-v">{resolved.clip.mood}</span>
                  <span className="nle-kv-k">尺寸 / 位置</span>
                  <span className="nle-kv-v">
                    {resolved.clip.sizePx}px · {resolved.clip.position}
                  </span>
                  <span className="nle-kv-k">外观 / 动效</span>
                  <span className="nle-kv-v">
                    {resolved.clip.shape} · glow:{resolved.clip.glowMode} · {resolved.clip.motion}
                  </span>
                </>
              ) : (
                <>
                  <span className="nle-kv-k">音频波形 HUD</span>
                  <span className="nle-kv-v">
                    {resolved.clip.showWaveform ? `开启 (${resolved.clip.waveformStyle})` : '关闭'}
                  </span>
                  <span className="nle-kv-k">成片字幕</span>
                  <span className="nle-kv-v">{resolved.clip.showSubtitles ? '开启' : '关闭'}</span>
                  <span className="nle-kv-k">章节顶栏字号</span>
                  <span className="nle-kv-v">{resolved.clip.sizePx}px</span>
                </>
              )}
            </div>
          </div>
        )}

        {/* T1 Subtitle Clip Details + Word/Char Timing Breakdown */}
        {resolved.kind === 'subtitle' && (
          <>
            <div className="nle-insp-card">
              <div className="nle-insp-sec-title">
                <span>字幕文本与对齐参数</span>
                <span>{resolved.clip.paceLabel}</span>
              </div>
              <div className="nle-kv-grid">
                <span className="nle-kv-k">上屏字幕</span>
                <span className="nle-kv-v prose">{resolved.clip.displayText}</span>
                {resolved.clip.hasReviewText && (
                  <>
                    <span className="nle-kv-k">审片译文</span>
                    <span className="nle-kv-v prose" style={{ color: '#93C5FD' }}>
                      {resolved.clip.reviewText}
                    </span>
                  </>
                )}
                {resolved.clip.hasTtsDiff && (
                  <>
                    <span className="nle-kv-k">TTS 读音稿</span>
                    <span className="nle-kv-v prose" style={{ color: '#FCD34D' }}>
                      {resolved.clip.ttsText}
                    </span>
                  </>
                )}
                <span className="nle-kv-k">字/词数</span>
                <span className="nle-kv-v">
                  {resolved.clip.unitCount} 单位 · 语速 {resolved.clip.paceLabel}
                </span>
                <span className="nle-kv-k">句尾停顿</span>
                <span className="nle-kv-v">{resolved.clip.gapAfterMs} ms</span>
              </div>
            </div>

            {resolved.clip.chars.length > 0 && (
              <div className="nle-insp-card">
                <div className="nle-insp-sec-title">
                  <span>逐字 / 逐词强制对齐 ({resolved.clip.chars.length})</span>
                  <span>点击精确定位</span>
                </div>
                <div className="nle-char-chips">
                  {resolved.clip.chars.map((ch, idx) => (
                    <button
                      key={`${idx}_${ch.start}`}
                      type="button"
                      className="nle-char-chip"
                      onClick={() => onSeekFrame(Math.round(ch.globalStartSec * model.fps), false)}
                      title={`${ch.text} · ${ch.globalStartSec.toFixed(2)}s → ${ch.globalEndSec.toFixed(2)}s (${ch.durationMs}ms)`}
                    >
                      <span className="nle-char-txt">{ch.text}</span>
                      <span className="nle-char-ms">{ch.durationMs}ms</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* Pause Gap Details */}
        {resolved.kind === 'pause' && (
          <div className="nle-insp-card">
            <div className="nle-insp-sec-title">
              <span>静音停顿分析</span>
              <span>{resolved.clip.isSceneEnd ? '幕尾气口' : '句间气口'}</span>
            </div>
            <div className="nle-kv-grid">
              <span className="nle-kv-k">停顿时长</span>
              <span className="nle-kv-v">{resolved.clip.durationMs} ms</span>
              <span className="nle-kv-k">前接分句</span>
              <span className="nle-kv-v">
                {resolved.clip.sceneId} · 句#{resolved.clip.afterClauseIdx1}
              </span>
              <span className="nle-kv-k">pause_scale</span>
              <span className="nle-kv-v">{resolved.clip.pauseScale}x</span>
              <span className="nle-kv-k">显式覆盖</span>
              <span className="nle-kv-v">
                {resolved.clip.overrideMs !== null ? `${resolved.clip.overrideMs} ms` : '自动语义停顿'}
              </span>
            </div>
          </div>
        )}

        {/* A1 Voiceover Details */}
        {resolved.kind === 'voice' && (
          <div className="nle-insp-card">
            <div className="nle-insp-sec-title">
              <span>人声配音参数</span>
              <span>{isDryPreview ? '无声排版预览 (Dry-Preview)' : '48kHz Mono PCM'}</span>
            </div>
            <div className="nle-kv-grid">
              <span className="nle-kv-k">配音音色</span>
              <span className="nle-kv-v">{resolved.clip.voice}</span>
              <span className="nle-kv-k">情感预设</span>
              <span className="nle-kv-v">{resolved.clip.preset}</span>
              <span className="nle-kv-k">合成语速</span>
              <span className="nle-kv-v">{resolved.clip.speed}x</span>
              <span className="nle-kv-k">情绪增益</span>
              <span className="nle-kv-v">
                {resolved.clip.moodGainDb >= 0 ? `+${resolved.clip.moodGainDb.toFixed(1)}` : resolved.clip.moodGainDb.toFixed(1)} dB ({resolved.clip.moodSource})
              </span>
              <span className="nle-kv-k">句尾停顿</span>
              <span className="nle-kv-v">
                {resolved.clip.pauseAfterMs} ms (scale {resolved.clip.pauseScale}x)
              </span>
              <span className="nle-kv-k">章节音频</span>
              <span className="nle-kv-v">{resolved.clip.chapterAudioFile || '-'}</span>
              <span className="nle-kv-k">TTS 文本</span>
              <span className="nle-kv-v prose">{resolved.clip.ttsText || resolved.clip.displayText}</span>
            </div>
          </div>
        )}

        {/* A2 SFX Details */}
        {resolved.kind === 'sfx' && (
          <div className="nle-insp-card">
            <div className="nle-insp-sec-title">
              <span>音效触发参数</span>
              <span>
                {resolved.clip.source === 'auto'
                  ? '原语自动音效'
                  : resolved.clip.source === 'clause'
                  ? '分句显式 SFX'
                  : '分幕显式 SFX'}
              </span>
            </div>
            {resolved.clip.audioHygieneWarn && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 7px',
                  borderRadius: 5,
                  background: 'rgba(245, 158, 11, 0.14)',
                  border: '1px solid rgba(245, 158, 11, 0.4)',
                  color: '#FCD34D',
                  fontSize: 10.5,
                }}
              >
                <IconAlert size={12} />
                此音效名命中音频规范提示（建议替换为白名单干净纪录片音效）
              </div>
            )}
            <div className="nle-kv-grid">
              <span className="nle-kv-k">音效名称</span>
              <span className="nle-kv-v">{resolved.clip.name}</span>
              <span className="nle-kv-k">触发定位</span>
              <span className="nle-kv-v">
                {resolved.clip.sceneId}
                {resolved.clip.clauseIdx1 ? ` · 句#${resolved.clip.clauseIdx1}` : ' · 幕首/幕尾'}
              </span>
              <span className="nle-kv-k">精确触发点</span>
              <span className="nle-kv-v">
                {resolved.clip.triggerSec.toFixed(3)}s ({resolved.clip.align} {resolved.clip.offsetMs >= 0 ? `+${resolved.clip.offsetMs}` : resolved.clip.offsetMs}ms)
              </span>
              <span className="nle-kv-k">增益设置</span>
              <span className="nle-kv-v">
                {resolved.clip.gainDb !== null ? `${resolved.clip.gainDb} dB` : '默认混音增益'}
              </span>
            </div>
          </div>
        )}

        {/* A3 BGM Details */}
        {resolved.kind === 'bgm' && (
          <div className="nle-insp-card">
            <div className="nle-insp-sec-title">
              <span>背景音乐与闪避参数</span>
              <span>
                {resolved.clip.kind === 'bgm'
                  ? resolved.clip.segmentIndex !== undefined
                    ? `BGM 接力 · 段${resolved.clip.segmentIndex}`
                    : 'BGM 音轨'
                  : '环境底噪'}
              </span>
            </div>
            <div className="nle-kv-grid">
              <span className="nle-kv-k">音频来源</span>
              <span className="nle-kv-v">{resolved.clip.filePath}</span>
              {resolved.clip.fromChapter !== undefined && resolved.clip.toChapter !== undefined && (
                <>
                  <span className="nle-kv-k">生效章节</span>
                  <span className="nle-kv-v">
                    {resolved.clip.fromChapter === resolved.clip.toChapter
                      ? `Ch${String(resolved.clip.fromChapter).padStart(2, '0')}`
                      : `Ch${String(resolved.clip.fromChapter).padStart(2, '0')} – Ch${String(resolved.clip.toChapter).padStart(2, '0')}`}
                  </span>
                </>
              )}
              <span className="nle-kv-k">基础增益</span>
              <span className="nle-kv-v">{resolved.clip.gainDb} dB</span>
              <span className="nle-kv-k">人声闪避</span>
              <span className="nle-kv-v">{resolved.clip.duckDb} dB (Auto-Duck)</span>
              <span className="nle-kv-k">淡入 / 淡出</span>
              <span className="nle-kv-v">
                {resolved.clip.fadeInSec}s / {resolved.clip.fadeOutSec}s
                {resolved.clip.crossfadeSec !== undefined ? ` (段间过渡 ${resolved.clip.crossfadeSec}s)` : ''}
              </span>
              <span className="nle-kv-k">循环模式</span>
              <span className="nle-kv-v">{resolved.clip.loop ? '自动循环铺满全片' : '单次播放'}</span>
              {resolved.clip.muteScenes.length > 0 && (
                <>
                  <span className="nle-kv-k">静音分幕</span>
                  <span className="nle-kv-v">{resolved.clip.muteScenes.join(', ')}</span>
                </>
              )}
            </div>
          </div>
        )}

        {/* M Chapter Details */}
        {resolved.kind === 'chapter' && (
          <div className="nle-insp-card">
            <div className="nle-insp-sec-title">
              <span>章节轨道信息</span>
              <span>Ch{String(resolved.clip.chapterIndex).padStart(2, '0')}</span>
            </div>
            <div className="nle-kv-grid">
              <span className="nle-kv-k">章节标题</span>
              <span className="nle-kv-v prose">{resolved.clip.title}</span>
              <span className="nle-kv-k">分幕数量</span>
              <span className="nle-kv-v">{resolved.clip.sceneCount} 幕</span>
              <span className="nle-kv-k">章节混音</span>
              <span className="nle-kv-v">{resolved.clip.audioFile || '-'}</span>
            </div>
          </div>
        )}

        {/* M Note Marker Details */}
        {resolved.kind === 'note' && (
          <div className="nle-insp-card">
            <div className="nle-insp-sec-title">
              <span>审片备注定位</span>
              <span>{resolved.clip.type === 'clause' ? `句#${resolved.clip.clauseIdx}` : '整幕'}</span>
            </div>
            <div className="nle-kv-grid">
              <span className="nle-kv-k">关联位置</span>
              <span className="nle-kv-v">
                Ch{String(resolved.clip.chapterIndex).padStart(2, '0')} · {resolved.clip.sceneId}
              </span>
              <span className="nle-kv-k">标签</span>
              <span className="nle-kv-v">{resolved.clip.tags.join(' / ') || '无标签'}</span>
              <span className="nle-kv-k">原文摘录</span>
              <span className="nle-kv-v prose">{resolved.clip.text || '-'}</span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});
