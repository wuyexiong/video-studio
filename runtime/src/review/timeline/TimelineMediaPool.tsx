import React, { useMemo, useState } from 'react';
import {
  IconAlert,
  IconFilm,
  IconFolder,
  IconImage,
  IconLayers,
  IconMusic,
  IconSearch,
  IconSparkles,
  IconUser,
  IconX,
} from '../Icons';
import { formatTimecode } from '../timelineIndex';
import type { NleMediaAsset, NleSelectionRef, NleTimelineModel } from './nleModel';

type PoolTab = 'all' | 'media' | 'audio' | 'scenes';

interface TimelineMediaPoolProps {
  model: NleTimelineModel;
  highlightedAssetKey: string | null;
  activeSceneId?: string;
  onHighlightAsset: (asset: NleMediaAsset | null) => void;
  onSelectClip: (sel: NleSelectionRef, jumpFrame?: number) => void;
  onSeekFrame: (frame: number) => void;
  onCollapse: () => void;
}

function assetColor(cat: NleMediaAsset['category']): string {
  switch (cat) {
    case 'video':
      return '#6366F1';
    case 'image':
      return '#818CF8';
    case 'audio':
      return '#22C55E';
    case 'sfx':
      return '#A855F7';
    case 'avatar':
      return '#06B6D4';
    case 'disabled_scene':
      return '#52525B';
  }
}

function renderAssetIcon(cat: NleMediaAsset['category']) {
  switch (cat) {
    case 'video':
      return <IconFilm size={11} />;
    case 'image':
      return <IconImage size={11} />;
    case 'audio':
      return <IconMusic size={11} />;
    case 'sfx':
      return <IconSparkles size={11} />;
    case 'avatar':
      return <IconUser size={11} />;
    case 'disabled_scene':
      return <IconLayers size={11} />;
  }
}

export const TimelineMediaPool: React.FC<TimelineMediaPoolProps> = React.memo(({
  model,
  highlightedAssetKey,
  activeSceneId,
  onHighlightAsset,
  onSelectClip,
  onSeekFrame,
  onCollapse,
}) => {
  const [tab, setTab] = useState<PoolTab>('all');
  const [query, setQuery] = useState<string>('');

  const q = query.trim().toLowerCase();

  const filteredAssets = useMemo(() => {
    return model.mediaAssets.filter((a) => {
      if (tab === 'media' && a.category !== 'video' && a.category !== 'image' && a.category !== 'avatar') {
        return false;
      }
      if (tab === 'audio' && a.category !== 'audio' && a.category !== 'sfx') {
        return false;
      }
      if (tab === 'scenes' && a.category !== 'disabled_scene') {
        return false;
      }
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.path.toLowerCase().includes(q) ||
        a.detail.toLowerCase().includes(q)
      );
    });
  }, [model.mediaAssets, q, tab]);

  const visualAssets = useMemo(
    () => filteredAssets.filter((a) => a.category === 'video' || a.category === 'image' || a.category === 'avatar'),
    [filteredAssets]
  );
  const audioAssets = useMemo(
    () => filteredAssets.filter((a) => a.category === 'audio' || a.category === 'sfx'),
    [filteredAssets]
  );
  const disabledAssets = useMemo(
    () => filteredAssets.filter((a) => a.category === 'disabled_scene'),
    [filteredAssets]
  );

  const filteredScenes = useMemo(() => {
    if (tab !== 'scenes' && tab !== 'all') return [];
    return model.videoClips.filter((v) => {
      if (!q) return true;
      return (
        v.sceneId.toLowerCase().includes(q) ||
        v.primitive.toLowerCase().includes(q) ||
        v.leadText.toLowerCase().includes(q) ||
        v.chapterTitle.toLowerCase().includes(q)
      );
    });
  }, [model.videoClips, q, tab]);

  const handleClickAsset = (asset: NleMediaAsset) => {
    if (highlightedAssetKey === asset.key) {
      onHighlightAsset(null);
      return;
    }
    onHighlightAsset(asset);
    if (asset.firstSelection) {
      onSelectClip(asset.firstSelection, asset.firstFrame);
    } else if (asset.firstFrame >= 0 && asset.category !== 'disabled_scene') {
      onSeekFrame(asset.firstFrame);
    }
  };

  return (
    <aside className="nle-media-pool" aria-label="工程素材与轨道大纲">
      <div className="nle-pane-hdr">
        <span className="nle-pane-title">
          <IconFolder size={12} />
          素材库与大纲
          <span className="nle-pane-count">
            {visualAssets.length + audioAssets.length + filteredScenes.length + disabledAssets.length}
          </span>
        </span>
        <button
          type="button"
          className="rv-mini"
          onClick={onCollapse}
          title="收起左侧素材库 (B)"
          style={{ padding: '2px 5px' }}
        >
          <IconX size={11} />
        </button>
      </div>

      <div className="nle-pool-controls">
        <div className="nle-search-wrap">
          <span className="nle-search-icon">
            <IconSearch size={11} />
          </span>
          <input
            type="text"
            className="nle-search-input"
            placeholder="筛选素材、音效、分幕…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="nle-search-clear"
              onClick={() => setQuery('')}
              aria-label="清空搜索"
            >
              <IconX size={11} />
            </button>
          )}
        </div>

        <div className="nle-pool-tabs" role="tablist">
          <button
            type="button"
            className={`nle-pool-tab ${tab === 'all' ? 'active' : ''}`}
            onClick={() => setTab('all')}
          >
            全部
          </button>
          <button
            type="button"
            className={`nle-pool-tab ${tab === 'media' ? 'active' : ''}`}
            onClick={() => setTab('media')}
          >
            画面
          </button>
          <button
            type="button"
            className={`nle-pool-tab ${tab === 'audio' ? 'active' : ''}`}
            onClick={() => setTab('audio')}
          >
            音频
          </button>
          <button
            type="button"
            className={`nle-pool-tab ${tab === 'scenes' ? 'active' : ''}`}
            onClick={() => setTab('scenes')}
          >
            分幕
          </button>
        </div>
      </div>

      <div className="nle-pool-scroll">
        {visualAssets.length > 0 && (
          <div>
            <div className="nle-pool-sec-hdr">
              <span>视频 / 图片 / 角色</span>
              <span>{visualAssets.length}</span>
            </div>
            <div className="nle-asset-list">
              {visualAssets.map((a) => {
                const isAct = highlightedAssetKey === a.key;
                return (
                  <button
                    key={a.key}
                    type="button"
                    className={`nle-asset-item ${isAct ? 'active' : ''}`}
                    onClick={() => handleClickAsset(a)}
                    title={`${a.path}\n点击高亮时间线上所有引用片段`}
                  >
                    <span className="nle-asset-dot" style={{ background: assetColor(a.category) }} />
                    <div className="nle-asset-main">
                      <div className="nle-asset-name">
                        {renderAssetIcon(a.category)}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.name}</span>
                      </div>
                      <div className="nle-asset-meta">{a.detail || a.path}</div>
                    </div>
                    <span className="nle-asset-usage">×{a.usageCount}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {audioAssets.length > 0 && (
          <div>
            <div className="nle-pool-sec-hdr">
              <span>人声 / BGM / SFX 音效</span>
              <span>{audioAssets.length}</span>
            </div>
            <div className="nle-asset-list">
              {audioAssets.map((a) => {
                const isAct = highlightedAssetKey === a.key;
                return (
                  <button
                    key={a.key}
                    type="button"
                    className={`nle-asset-item ${isAct ? 'active' : ''}`}
                    onClick={() => handleClickAsset(a)}
                    title={`${a.name} · ${a.detail}\n点击高亮时间线上对应音频块`}
                  >
                    <span className="nle-asset-dot" style={{ background: assetColor(a.category) }} />
                    <div className="nle-asset-main">
                      <div className="nle-asset-name">
                        {renderAssetIcon(a.category)}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.name}</span>
                        {a.warn && (
                          <span className="nle-asset-warn" title="命中音频规范警告词表">
                            <IconAlert size={10} />
                          </span>
                        )}
                      </div>
                      <div className="nle-asset-meta">{a.detail || a.path}</div>
                    </div>
                    <span className="nle-asset-usage">×{a.usageCount}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(tab === 'scenes' || (tab === 'all' && filteredScenes.length > 0)) && (
          <div>
            <div className="nle-pool-sec-hdr">
              <span>分幕原语清单</span>
              <span>{filteredScenes.length}</span>
            </div>
            <div className="nle-asset-list">
              {filteredScenes.map((v) => {
                const isCur = activeSceneId === v.sceneId;
                return (
                  <button
                    key={v.id}
                    type="button"
                    className={`nle-asset-item ${isCur ? 'active' : ''}`}
                    onClick={() => {
                      onHighlightAsset(null);
                      onSelectClip({ kind: 'video', id: v.id }, v.startFrame);
                    }}
                    title={`#${v.globalNum} ${v.sceneId} · ${v.primitive} (${formatTimecode(v.startSec)})`}
                  >
                    <span
                      className="nle-asset-dot"
                      style={{
                        background:
                          v.approvalStatus === 'flagged'
                            ? '#E5484D'
                            : v.approvalStatus === 'approved'
                            ? '#46A758'
                            : '#3B82F6',
                      }}
                    />
                    <div className="nle-asset-main">
                      <div className="nle-asset-name">
                        <span>{v.sceneId}</span>
                        <span style={{ color: '#8A8A98', fontWeight: 400, fontSize: 10 }}>{v.durationSec}s</span>
                      </div>
                      <div className="nle-asset-meta">{v.primitive}</div>
                    </div>
                    <span className="nle-asset-usage">{formatTimecode(v.startSec)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {disabledAssets.length > 0 && (
          <div>
            <div className="nle-pool-sec-hdr">
              <span>已禁用分幕（未入轨）</span>
              <span>{disabledAssets.length}</span>
            </div>
            <div className="nle-asset-list">
              {disabledAssets.map((a) => (
                <div key={a.key} className="nle-asset-item disabled-row">
                  <span className="nle-asset-dot" style={{ background: '#52525B' }} />
                  <div className="nle-asset-main">
                    <div className="nle-asset-name">{a.name}</div>
                    <div className="nle-asset-meta">
                      {a.path} · {a.detail}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {visualAssets.length === 0 &&
          audioAssets.length === 0 &&
          filteredScenes.length === 0 &&
          disabledAssets.length === 0 && (
            <div style={{ padding: '24px 8px', textAlign: 'center', fontSize: 11, color: '#6B6B76' }}>
              没有匹配的素材或分幕
            </div>
          )}
      </div>
    </aside>
  );
});
