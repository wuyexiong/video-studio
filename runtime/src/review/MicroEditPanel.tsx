import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  countCjkChars,
  getDesktopBridge,
  workspaceApi,
  type EditorSourceResponse,
  type FieldSpec,
  type PatchOp,
  type PatchResponse,
} from './desktopBridge';
import {
  IconAlert,
  IconCheck,
  IconDiff,
  IconFileText,
  IconFilm,
  IconMic,
  IconPlay,
  IconRedo,
  IconRefresh,
  IconSliders,
  IconUndo,
  IconX,
} from './Icons';

interface MicroEditPanelProps {
  editorState: EditorSourceResponse | null;
  activeSceneId: string;
  activeClauseIdx0: number | null;
  onRefreshAll: (reloadBundle: boolean) => Promise<void>;
  onApplyPatchSuccess: (res: PatchResponse) => void;
  onSeekToClause: (sceneId: string, clauseIdx0: number) => void;
  onTriggerResynth: () => void;
  onToast: (msg: string) => void;
}

function normalizeRawClause(cl: string | Record<string, any>) {
  if (typeof cl === 'string') {
    const t = cl.trim();
    const disp = t.replace(/[，,。；;、]+$/, '').trim() || t;
    return {
      display_text: disp,
      tts_text: t,
      zh_text: '',
      avatarMood: '',
      pause_ms: '',
      hasCustomTts: false,
    };
  }
  const tts = String(cl.tts_text || cl.text || cl.display_text || '').trim();
  const disp = String(cl.display_text || tts.replace(/[，,。；;、]+$/, '').trim() || tts).trim();
  const zh = String(cl.zh_text || cl.review_text || cl.reviewText || cl.zhText || '').trim();
  const pauseRaw = cl.pause_after_ms ?? cl.pause_ms;
  return {
    display_text: disp,
    tts_text: tts,
    zh_text: zh,
    avatarMood: String(cl.avatarMood || ''),
    pause_ms: pauseRaw !== undefined && pauseRaw !== null ? String(pauseRaw) : '',
    hasCustomTts: tts.replace(/[，,。；;、]+$/, '').trim() !== disp,
  };
}

export const MicroEditPanel: React.FC<MicroEditPanelProps> = ({
  editorState,
  activeSceneId,
  activeClauseIdx0,
  onRefreshAll,
  onApplyPatchSuccess,
  onSeekToClause,
  onTriggerResynth,
  onToast,
}) => {
  const desktop = getDesktopBridge();
  const [selectedSceneId, setSelectedSceneId] = useState<string>(activeSceneId);
  const [followPlayheadScene, setFollowPlayheadScene] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [errMsg, setErrMsg] = useState<string>('');
  const [conflictInfo, setConflictInfo] = useState<{ ops: PatchOp[]; label: string } | null>(null);
  const [showLintDrawer, setShowLintDrawer] = useState<boolean>(false);
  const [showRawJson, setShowRawJson] = useState<boolean>(false);
  const [rawJsonDraft, setRawJsonDraft] = useState<string>('');
  const [rawJsonErr, setRawJsonErr] = useState<string>('');
  const [showProjectMeta, setShowProjectMeta] = useState<boolean>(false);
  const [addFieldKey, setAddFieldKey] = useState<string>('');
  const [dragFieldKey, setDragFieldKey] = useState<string>('');
  const [expandedTtsClauses, setExpandedTtsClauses] = useState<Record<string, boolean>>({});
  const [fieldDrafts, setFieldDrafts] = useState<Record<string, string>>({});
  const [clauseDrafts, setClauseDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (followPlayheadScene && activeSceneId) {
      setSelectedSceneId(activeSceneId);
    }
  }, [activeSceneId, followPlayheadScene]);

  const allRawScenes = useMemo(() => {
    const list: Array<{
      chapterIdx: number;
      chapterTitle: string;
      scene: EditorSourceResponse['source']['chapters'][number]['scenes'][number];
    }> = [];
    for (let ci = 0; ci < (editorState?.source?.chapters || []).length; ci++) {
      const ch = editorState!.source.chapters[ci];
      for (const sc of ch.scenes || []) {
        list.push({ chapterIdx: ci, chapterTitle: ch.title || `Ch${ci + 1}`, scene: sc });
      }
    }
    return list;
  }, [editorState]);

  const currentEntry = useMemo(() => {
    return (
      allRawScenes.find((it) => it.scene.id === selectedSceneId) ||
      allRawScenes.find((it) => it.scene.id === activeSceneId) ||
      allRawScenes[0] ||
      null
    );
  }, [allRawScenes, selectedSceneId, activeSceneId]);

  const rawScene = currentEntry?.scene || null;
  const primSpec = rawScene ? editorState?.specs?.primitives?.[rawScene.primitive] || null : null;
  const latestProjectFileRef = useRef<string>(editorState?.projectFile || '');
  latestProjectFileRef.current = editorState?.projectFile || '';

  // Reset local text drafts & stale conflict banners whenever selected scene, project file, or disk hash changes
  useEffect(() => {
    setFieldDrafts({});
    setClauseDrafts({});
    setConflictInfo(null);
    setErrMsg('');
    setRawJsonErr('');
    if (rawScene) {
      setRawJsonDraft(JSON.stringify(rawScene.data || {}, null, 2));
    }
  }, [rawScene?.id, editorState?.sourceHash, editorState?.projectFile]);

  const commitPatch = useCallback(
    async (ops: PatchOp[], label: string, force = false) => {
      if (!editorState) return;
      const reqProjectFile = editorState.projectFile;
      setSaving(true);
      setErrMsg('');
      setConflictInfo(null);
      try {
        const res = await workspaceApi.patchProject(ops, {
          label,
          baseHash: editorState.sourceHash,
          force,
        });
        if (latestProjectFileRef.current !== reqProjectFile) {
          return;
        }
        if (res.conflict) {
          setConflictInfo({ ops, label });
          return;
        }
        if (!res.ok) {
          setErrMsg(res.error || '保存失败');
          return;
        }
        onApplyPatchSuccess(res);
        if (res.tier === 'instant') {
          onToast(`${label}（已实时生效）`);
        } else if (res.needsRebuild) {
          onToast('已写入 JSON · 点击「增量重合成」更新语音时间轴');
        } else {
          onToast(`${label}（已刷新预览）`);
        }
      } catch (e) {
        setErrMsg(e instanceof Error ? e.message : String(e));
      } finally {
        setSaving(false);
      }
    },
    [editorState, onApplyPatchSuccess, onToast]
  );

  const handleUndo = useCallback(async () => {
    setSaving(true);
    setErrMsg('');
    try {
      const res = await workspaceApi.undo();
      if (res.ok) {
        onApplyPatchSuccess(res);
        onToast(`已撤销：${res.label || '上一步修改'}`);
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }, [onApplyPatchSuccess, onToast]);

  const handleRedo = useCallback(async () => {
    setSaving(true);
    setErrMsg('');
    try {
      const res = await workspaceApi.redo();
      if (res.ok) {
        onApplyPatchSuccess(res);
        onToast(`已重做：${res.label || '修改'}`);
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }, [onApplyPatchSuccess, onToast]);

  const handleReloadExternal = useCallback(async () => {
    try {
      await workspaceApi.reloadExternal();
      setConflictInfo(null);
      await onRefreshAll(true);
      onToast('已同步最新工程文件');
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    }
  }, [onRefreshAll, onToast]);

  const handleAssetDropOrPick = useCallback(
    async (fieldKey: string, file?: File | null) => {
      if (!rawScene) return;
      setSaving(true);
      setErrMsg('');
      try {
        if (file) {
          const absPath =
            (desktop?.getPathForFile && desktop.getPathForFile(file)) ||
            ((file as unknown as { path?: string }).path || '');
          if (absPath) {
            const res = await workspaceApi.importAssetPath(absPath, rawScene.id, fieldKey);
            if (res.patch?.ok) onApplyPatchSuccess(res.patch);
            onToast(`已导入并替换 ${fieldKey}: ${res.asset.fileName}`);
            return;
          }
          // Fallback for browser drag-and-drop without native path
          const b64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const s = String(reader.result || '');
              resolve(s.includes(',') ? s.split(',')[1] : s);
            };
            reader.onerror = () => reject(new Error('读取文件失败'));
            reader.readAsDataURL(file);
          });
          const res = await workspaceApi.importAssetBase64(file.name, b64, rawScene.id, fieldKey);
          if (res.patch?.ok) onApplyPatchSuccess(res.patch);
          onToast(`已导入并替换 ${fieldKey}: ${res.asset.fileName}`);
          return;
        }
        if (desktop) {
          const kind = fieldKey === 'videoFile' ? 'video' : 'image';
          const picked = await desktop.pickAssetDialog(kind);
          if (!picked) return;
          const res = await workspaceApi.importAssetPath(picked, rawScene.id, fieldKey);
          if (res.patch?.ok) onApplyPatchSuccess(res.patch);
          onToast(`已导入并替换 ${fieldKey}: ${res.asset.fileName}`);
        }
      } catch (e) {
        setErrMsg(e instanceof Error ? e.message : String(e));
      } finally {
        setSaving(false);
        setDragFieldKey('');
      }
    },
    [desktop, onApplyPatchSuccess, onToast, rawScene]
  );

  if (!editorState || !rawScene) {
    return (
      <div style={{ padding: 20, color: '#888888', fontSize: 12.5 }}>
        正在读取工程源码与 Schema…
      </div>
    );
  }

  const sceneData = rawScene.data || {};
  const existingKeys = Object.keys(sceneData);
  const allAllowedKeys = primSpec ? Object.keys(primSpec.fields) : [];
  const unusedKeys = allAllowedKeys.filter((k) => !(k in sceneData));
  const dirtyMap = new Set(
    (editorState.dirtyTts || []).map((d) => `${d.sceneId}#${d.clauseIndex}`)
  );
  const dirtyCount = (editorState.dirtyTts || []).length;
  const lintCount = (editorState.lintWarnings || []).length + (editorState.schemaError ? 1 : 0);
  const isBilingualProj =
    editorState.lang === 'en' ||
    (rawScene.clauses || []).some((cl) => Boolean(normalizeRawClause(cl).zh_text));

  const renderFieldControl = (k: string, val: any, spec?: FieldSpec) => {
    const ftype =
      spec?.type ||
      (typeof val === 'boolean'
        ? 'boolean'
        : typeof val === 'number'
        ? 'number'
        : Array.isArray(val) || (val && typeof val === 'object')
        ? 'json'
        : 'string');

    const commitValue = (nextVal: any) => {
      if (JSON.stringify(nextVal) === JSON.stringify(val)) return;
      commitPatch(
        [{ op: 'update_scene_data', sceneId: rawScene.id, patch: { [k]: nextVal } }],
        `改 ${rawScene.id}.${k}`
      );
    };

    const removeKey = () => {
      commitPatch(
        [{ op: 'update_scene_data', sceneId: rawScene.id, deleteKeys: [k] }],
        `移除 ${rawScene.id}.${k}`
      );
    };

    if (ftype === 'boolean') {
      return (
        <div key={k} className="vs-me-field">
          <div className="vs-me-label-row">
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', color: '#EDEDED' }}>
              <input type="checkbox" checked={Boolean(val)} onChange={(e) => commitValue(e.target.checked)} />
              <span>{k}</span>
            </label>
            <button className="rv-mini" onClick={removeKey} title="移除该字段">
              <IconX size={10} />
            </button>
          </div>
        </div>
      );
    }

    if (ftype === 'tone' || ftype === 'mode' || ftype === 'enum') {
      const options = spec?.options || ['neutral', 'amber', 'emerald', 'coral'];
      return (
        <div key={k} className="vs-me-field">
          <div className="vs-me-label-row">
            <span>{k}</span>
            <button className="rv-mini" onClick={removeKey} title="移除该字段">
              <IconX size={10} />
            </button>
          </div>
          <select className="vs-select" value={String(val ?? '')} onChange={(e) => commitValue(e.target.value)}>
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (ftype === 'number') {
      const draft = fieldDrafts[k] ?? String(val ?? '');
      return (
        <div key={k} className="vs-me-field">
          <div className="vs-me-label-row">
            <span>{k}</span>
            <button className="rv-mini" onClick={removeKey} title="移除该字段">
              <IconX size={10} />
            </button>
          </div>
          <input
            className="vs-input"
            type="number"
            step="any"
            value={draft}
            onChange={(e) => setFieldDrafts((prev) => ({ ...prev, [k]: e.target.value }))}
            onBlur={() => {
              const n = Number(draft);
              if (!Number.isNaN(n)) commitValue(n);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
          />
        </div>
      );
    }

    if (ftype === 'media') {
      const strVal = String(val ?? '');
      return (
        <div key={k} className="vs-me-field">
          <div className="vs-me-label-row">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <IconFilm size={11} /> {k}
            </span>
            <button className="rv-mini" onClick={removeKey} title="清除素材字段">
              <IconX size={10} />
            </button>
          </div>
          <div
            className={`vs-media-drop ${dragFieldKey === k ? 'over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragFieldKey(k);
            }}
            onDragLeave={() => setDragFieldKey('')}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer?.files?.[0];
              if (f) handleAssetDropOrPick(k, f);
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'monospace' }}>
              {strVal || '拖入本地图片 / MP4 到此处'}
            </span>
            <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
              {desktop && (
                <button className="rv-mini active" onClick={() => handleAssetDropOrPick(k, null)}>
                  选文件
                </button>
              )}
              {strVal && desktop && (
                <button
                  className="rv-mini"
                  onClick={() => desktop.revealInFinder(`${editorState.projectDir}/${strVal}`)}
                  title="在 Finder 中定位素材"
                >
                  Finder
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    if (ftype === 'json' || Array.isArray(val) || (val && typeof val === 'object')) {
      const draft = fieldDrafts[k] ?? JSON.stringify(val, null, 2);
      const isDirtyJson = fieldDrafts[k] !== undefined && fieldDrafts[k] !== JSON.stringify(val, null, 2);
      return (
        <div key={k} className="vs-me-field">
          <div className="vs-me-label-row">
            <span>{k} (结构化 JSON)</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {isDirtyJson && (
                <button
                  className="rv-mini active"
                  onClick={() => {
                    try {
                      const parsed = JSON.parse(draft);
                      commitValue(parsed);
                    } catch (err) {
                      setErrMsg(`字段 ${k} JSON 语法错误: ${err instanceof Error ? err.message : String(err)}`);
                    }
                  }}
                >
                  应用
                </button>
              )}
              <button className="rv-mini" onClick={removeKey} title="移除该字段">
                <IconX size={10} />
              </button>
            </div>
          </div>
          <textarea
            className="vs-textarea mono"
            value={draft}
            onChange={(e) => setFieldDrafts((prev) => ({ ...prev, [k]: e.target.value }))}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                try {
                  commitValue(JSON.parse(draft));
                } catch (err) {
                  setErrMsg(`字段 ${k} JSON 语法错误: ${err instanceof Error ? err.message : String(err)}`);
                }
              }
            }}
          />
        </div>
      );
    }

    // String field with live 6-8-12 CJK copy budget meter
    const draft = fieldDrafts[k] ?? String(val ?? '');
    const cjk = countCjkChars(draft);
    const budget = spec?.cjkBudget;
    const budgetClass = !budget
      ? ''
      : cjk > budget.max
      ? 'over'
      : cjk > budget.target
      ? 'warn'
      : 'ok';

    return (
      <div key={k} className="vs-me-field">
        <div className="vs-me-label-row">
          <span>{k}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {budget && (
              <span className={`vs-budget-pill ${budgetClass}`} title={`6-8-12 推荐 <=${budget.target} 中文字 (上限 ${budget.max})`}>
                {cjk}/{budget.target}字
              </span>
            )}
            <button className="rv-mini" onClick={removeKey} title="移除该字段">
              <IconX size={10} />
            </button>
          </div>
        </div>
        <input
          className="vs-input"
          value={draft}
          onChange={(e) => setFieldDrafts((prev) => ({ ...prev, [k]: e.target.value }))}
          onBlur={() => commitValue(draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            }
          }}
        />
      </div>
    );
  };

  return (
    <div className="vs-me-wrap">
      {/* Micro-Edit Top Toolbar: Scene Selector + Undo/Redo + Lint */}
      <div className="vs-me-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flex: '1 1 160px' }}>
          <select
            className="vs-select"
            style={{ padding: '4px 6px', fontSize: 11.5, fontFamily: 'monospace', maxWidth: 195 }}
            value={rawScene.id}
            onChange={(e) => {
              setFollowPlayheadScene(false);
              setSelectedSceneId(e.target.value);
            }}
          >
            {allRawScenes.map((it) => (
              <option key={it.scene.id} value={it.scene.id}>
                {it.scene.disabled ? '[隐藏] ' : ''}
                {it.scene.id} · {it.scene.primitive}
              </option>
            ))}
          </select>
          <button
            className={`rv-mini ${followPlayheadScene ? 'ok' : ''}`}
            onClick={() => {
              setFollowPlayheadScene((v) => !v);
              if (!followPlayheadScene && activeSceneId) setSelectedSceneId(activeSceneId);
            }}
            title="是否自动跟随当前播放头所在幕"
          >
            {followPlayheadScene ? '跟随' : '锁定'}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            className="rv-mini"
            disabled={!editorState.history.canUndo || saving}
            onClick={handleUndo}
            title={editorState.history.undoLabel ? `撤销 (⌘Z): ${editorState.history.undoLabel}` : '撤销 (⌘Z)'}
          >
            <IconUndo size={11} /> 撤销
          </button>
          <button
            className="rv-mini"
            disabled={!editorState.history.canRedo || saving}
            onClick={handleRedo}
            title={editorState.history.redoLabel ? `重做 (⇧⌘Z): ${editorState.history.redoLabel}` : '重做 (⇧⌘Z)'}
          >
            <IconRedo size={11} />
          </button>
          <button
            className={`rv-mini ${lintCount === 0 ? 'ok' : 'active'}`}
            onClick={() => setShowLintDrawer((v) => !v)}
            title="查看实时 Schema 与 6-8-12 排版检查结果"
          >
            {lintCount === 0 ? <><IconCheck size={11} /> Lint</> : <><IconAlert size={11} /> {lintCount}</>}
          </button>
        </div>
      </div>

      <div className="vs-me-scroll">
        {/* External Agent Modification Banner */}
        {editorState.history.externalChanged && (
          <div className="vs-me-banner amber">
            <span>检测到 Agent 或外部编辑器修改了 JSON</span>
            <button className="rv-mini active" onClick={handleReloadExternal}>
              <IconRefresh size={11} /> 立即重载
            </button>
          </div>
        )}

        {/* Optimistic Concurrency Conflict Banner */}
        {conflictInfo && (
          <div className="vs-me-banner coral">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <IconAlert size={12} /> 文件已被外部更新，是否覆盖？
            </span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button className="rv-mini" onClick={handleReloadExternal}>
                加载最新
              </button>
              <button
                className="rv-mini amber"
                onClick={() => commitPatch(conflictInfo.ops, conflictInfo.label, true)}
              >
                强制保存
              </button>
            </div>
          </div>
        )}

        {/* Dirty TTS Notice Banner */}
        {dirtyCount > 0 && (
          <div className="vs-me-banner amber">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <IconMic size={12} /> {dirtyCount} 处发音/结构改动待同步音频
            </span>
            <button className="rv-mini amber" onClick={onTriggerResynth}>
              <IconDiff size={11} /> 增量重合成
            </button>
          </div>
        )}

        {errMsg && (
          <div className="vs-me-banner coral">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <IconAlert size={12} /> {errMsg}
            </span>
            <button className="rv-mini" onClick={() => setErrMsg('')}>
              <IconX size={10} />
            </button>
          </div>
        )}

        {/* Lint Warnings Collapsible Box */}
        {showLintDrawer && (
          <div className="vs-me-card" style={{ borderColor: lintCount > 0 ? 'var(--border-strong)' : 'var(--border)' }}>
            <div className="vs-me-card-hdr">
              <span>实时校验 ({lintCount} 条)</span>
              <button className="rv-mini" onClick={() => setShowLintDrawer(false)}>
                收起
              </button>
            </div>
            {editorState.schemaError && (
              <div style={{ fontSize: 11.5, color: 'var(--coral-text)', fontFamily: '"SF Mono", Menlo, monospace' }}>
                {editorState.schemaError}
              </div>
            )}
            {(editorState.lintWarnings || []).length === 0 && !editorState.schemaError ? (
              <div style={{ fontSize: 12, color: 'var(--emerald-text)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <IconCheck size={12} /> Schema、字数和发音规则全部通过
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 160, overflowY: 'auto' }}>
                {(editorState.lintWarnings || []).map((w, i) => (
                  <div key={i} style={{ fontSize: 11, color: '#CCCCCC', lineHeight: 1.4 }}>
                    • {w}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Card 1: Scene Meta & Avatar Controls */}
        <div className="vs-me-card">
          <div className="vs-me-card-hdr">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconFilm size={12} /> 幕属性 · <code style={{ color: '#FFFFFF', fontFamily: '"SF Mono", Menlo, monospace' }}>{rawScene.primitive}</code>
            </span>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11.5,
                cursor: 'pointer',
                color: rawScene.disabled ? 'var(--coral-text)' : '#888888',
              }}
            >
              <input
                type="checkbox"
                checked={Boolean(rawScene.disabled)}
                onChange={(e) =>
                  commitPatch(
                    [{ op: 'update_scene_meta', sceneId: rawScene.id, disabled: e.target.checked ? true : null }],
                    e.target.checked ? `隐藏幕 ${rawScene.id}` : `恢复幕 ${rawScene.id}`
                  )
                }
              />
              隐藏/跳过此幕
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="vs-me-field">
              <span className="vs-me-label-row">Avatar 显示</span>
              <select
                className="vs-select"
                value={rawScene.avatar === true ? 'true' : rawScene.avatar === false ? 'false' : 'inherit'}
                onChange={(e) => {
                  const v = e.target.value;
                  commitPatch(
                    [
                      {
                        op: 'update_scene_meta',
                        sceneId: rawScene.id,
                        avatar: v === 'true' ? true : v === 'false' ? false : null,
                      },
                    ],
                    `切换 ${rawScene.id} Avatar`
                  );
                }}
              >
                <option value="inherit">跟随全局默认</option>
                <option value="true">强制显示</option>
                <option value="false">本幕隐藏</option>
              </select>
            </div>

            <div className="vs-me-field">
              <span className="vs-me-label-row">
                Avatar 表情 {editorState.specs.avatarPackName ? `(${editorState.specs.avatarPackName})` : ''}
              </span>
              <select
                className="vs-select"
                value={String(rawScene.avatarMood || '')}
                onChange={(e) =>
                  commitPatch(
                    [{ op: 'update_scene_meta', sceneId: rawScene.id, avatarMood: e.target.value || null }],
                    `改 ${rawScene.id} 表情`
                  )
                }
              >
                <option value="">默认 (normal)</option>
                {editorState.specs.availableAvatarMoods.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Card 2: Scene Visual Copy & Data (Tier 1 <100ms Instant!) */}
        <div className="vs-me-card">
          <div className="vs-me-card-hdr">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconSliders size={12} /> 上屏文案与视觉参数（实时生效）
            </span>
            <button className="rv-mini" onClick={() => setShowRawJson((v) => !v)}>
              {showRawJson ? '表单视图' : 'JSON 源码'}
            </button>
          </div>

          {showRawJson ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <textarea
                className="vs-textarea mono"
                style={{ minHeight: 190 }}
                value={rawJsonDraft}
                onChange={(e) => {
                  setRawJsonDraft(e.target.value);
                  setRawJsonErr('');
                }}
              />
              {rawJsonErr && <div style={{ fontSize: 11, color: 'var(--coral-text)' }}>{rawJsonErr}</div>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <button
                  className="rv-mini"
                  onClick={() => setRawJsonDraft(JSON.stringify(sceneData, null, 2))}
                >
                  重置
                </button>
                <button
                  className="rv-mini active"
                  onClick={() => {
                    try {
                      const parsed = JSON.parse(rawJsonDraft);
                      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                        setRawJsonErr('scene.data 必须是 JSON 对象');
                        return;
                      }
                      const deleteKeys = Object.keys(sceneData).filter((k) => !(k in parsed));
                      commitPatch(
                        [{ op: 'update_scene_data', sceneId: rawScene.id, patch: parsed, deleteKeys }],
                        `编辑 ${rawScene.id} JSON`
                      );
                    } catch (err) {
                      setRawJsonErr(err instanceof Error ? err.message : String(err));
                    }
                  }}
                >
                  应用 JSON
                </button>
              </div>
            </div>
          ) : (
            <>
              {existingKeys.length === 0 ? (
                <div style={{ fontSize: 12, color: '#888888' }}>本幕暂无上屏字段，可在下方添加字段。</div>
              ) : (
                existingKeys.map((k) => renderFieldControl(k, sceneData[k], primSpec?.fields?.[k]))
              )}

              {unusedKeys.length > 0 && (
                <div style={{ display: 'flex', gap: 6, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                  <select
                    className="vs-select"
                    style={{ fontSize: 11.5 }}
                    value={addFieldKey}
                    onChange={(e) => setAddFieldKey(e.target.value)}
                  >
                    <option value="">+ 添加该原语允许的可选字段…</option>
                    {unusedKeys.map((k) => (
                      <option key={k} value={k}>
                        {k} ({primSpec?.fields?.[k]?.type || 'string'})
                      </option>
                    ))}
                  </select>
                  <button
                    className="rv-mini active"
                    style={{ flexShrink: 0, whiteSpace: 'nowrap', padding: '4px 10px' }}
                    disabled={!addFieldKey}
                    onClick={() => {
                      if (!addFieldKey) return;
                      const fspec = primSpec?.fields?.[addFieldKey];
                      let initVal: any = '';
                      if (fspec?.type === 'boolean') initVal = false;
                      else if (fspec?.type === 'number') initVal = 0;
                      else if (fspec?.type === 'tone') initVal = 'amber';
                      else if (fspec?.type === 'mode' || fspec?.type === 'enum') initVal = fspec.options?.[0] || 'default';
                      else if (fspec?.type === 'json') initVal = [];
                      commitPatch(
                        [{ op: 'update_scene_data', sceneId: rawScene.id, patch: { [addFieldKey]: initVal } }],
                        `新增字段 ${addFieldKey}`
                      );
                      setAddFieldKey('');
                    }}
                  >
                    添加
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Card 3: Clauses Micro-Editor (Display Instant vs Pronunciation Resynth) */}
        <div className="vs-me-card">
          <div className="vs-me-card-hdr">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconFileText size={12} /> 口播分句微剪 ({(rawScene.clauses || []).length} 句)
            </span>
            <span style={{ fontSize: 10.5, color: '#888888', fontWeight: 500 }}>改字幕秒生效 · 改发音重合成</span>
          </div>

          {(rawScene.clauses || []).map((rawCl, cIdx) => {
            const norm = normalizeRawClause(rawCl);
            const clKey = `${rawScene.id}#${cIdx}`;
            const isActiveCl = rawScene.id === activeSceneId && activeClauseIdx0 === cIdx;
            const isDirtyCl = dirtyMap.has(clKey);
            const showTts = Boolean(expandedTtsClauses[clKey] || norm.hasCustomTts || isDirtyCl);

            const dispKey = `${clKey}:disp`;
            const zhKey = `${clKey}:zh`;
            const ttsKey = `${clKey}:tts`;
            const pauseKey = `${clKey}:pause`;

            const dispVal = clauseDrafts[dispKey] ?? norm.display_text;
            const zhVal = clauseDrafts[zhKey] ?? norm.zh_text;
            const ttsVal = clauseDrafts[ttsKey] ?? norm.tts_text;
            const pauseVal = clauseDrafts[pauseKey] ?? norm.pause_ms;

            return (
              <div
                key={clKey}
                className={`vs-clause-edit-card ${isActiveCl ? 'active' : ''} ${isDirtyCl ? 'dirty' : ''}`}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      className="rv-mini"
                      onClick={() => onSeekToClause(rawScene.id, cIdx)}
                      title="跳到该句试听"
                    >
                      <IconPlay size={10} /> 句#{cIdx + 1}
                    </button>
                    {isDirtyCl && (
                      <span className="vs-budget-pill warn" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <IconMic size={10} /> 需重合成
                      </span>
                    )}
                  </div>
                  <button
                    className="rv-mini"
                    onClick={() => setExpandedTtsClauses((prev) => ({ ...prev, [clKey]: !showTts }))}
                  >
                    {showTts ? '收起发音' : '改发音/停顿'}
                  </button>
                </div>

                {/* Display Subtitle (Tier 1 Instant) */}
                <div className="vs-me-field">
                  <span className="vs-me-label-row">
                    <span>字幕显示 (display_text · 零配音秒生效)</span>
                  </span>
                  <input
                    className="vs-input"
                    value={dispVal}
                    onChange={(e) => setClauseDrafts((prev) => ({ ...prev, [dispKey]: e.target.value }))}
                    onBlur={() => {
                      const next = dispVal.trim();
                      if (next && next !== norm.display_text) {
                        commitPatch(
                          [{ op: 'update_clause', sceneId: rawScene.id, clauseIndex: cIdx, display_text: next }],
                          `改字幕 ${rawScene.id}#${cIdx + 1}`
                        );
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                  />
                </div>

                {/* Chinese Gloss (Tier 1 Instant) */}
                {isBilingualProj && (
                  <div className="vs-me-field">
                    <span className="vs-me-label-row">中文对照 (zh_text · 仅审片与双语CC)</span>
                    <input
                      className="vs-input"
                      placeholder="输入中文审片参考译文…"
                      value={zhVal}
                      onChange={(e) => setClauseDrafts((prev) => ({ ...prev, [zhKey]: e.target.value }))}
                      onBlur={() => {
                        const next = zhVal.trim();
                        if (next !== norm.zh_text) {
                          commitPatch(
                            [{ op: 'update_clause', sceneId: rawScene.id, clauseIndex: cIdx, zh_text: next }],
                            `改中文对照 ${rawScene.id}#${cIdx + 1}`
                          );
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                    />
                  </div>
                )}

                {/* Pronunciation TTS + Pause + Clause AvatarMood */}
                {showTts && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      paddingTop: 6,
                      borderTop: '1px dashed var(--border-strong)',
                    }}
                  >
                    <div className="vs-me-field">
                      <span className="vs-me-label-row">
                        <span>口播发音 (tts_text · 改后点击增量重合成)</span>
                      </span>
                      <input
                        className="vs-input"
                        value={ttsVal}
                        onChange={(e) => setClauseDrafts((prev) => ({ ...prev, [ttsKey]: e.target.value }))}
                        onBlur={() => {
                          const next = ttsVal.trim();
                          if (next && next !== norm.tts_text) {
                            commitPatch(
                              [{ op: 'update_clause', sceneId: rawScene.id, clauseIndex: cIdx, tts_text: next }],
                              `改发音 ${rawScene.id}#${cIdx + 1}`
                            );
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <div className="vs-me-field">
                        <span className="vs-me-label-row">句尾停顿 (pause_ms)</span>
                        <input
                          className="vs-input"
                          type="number"
                          min={0}
                          max={5000}
                          step={50}
                          placeholder="自动语义停顿"
                          value={pauseVal}
                          onChange={(e) => setClauseDrafts((prev) => ({ ...prev, [pauseKey]: e.target.value }))}
                          onBlur={() => {
                            if (pauseVal !== norm.pause_ms) {
                              commitPatch(
                                [
                                  {
                                    op: 'update_clause',
                                    sceneId: rawScene.id,
                                    clauseIndex: cIdx,
                                    pause_ms: pauseVal.trim() === '' ? null : Number(pauseVal),
                                  },
                                ],
                                `调停顿 ${rawScene.id}#${cIdx + 1}`
                              );
                            }
                          }}
                        />
                      </div>
                      <div className="vs-me-field">
                        <span className="vs-me-label-row">单句情绪覆盖</span>
                        <select
                          className="vs-select"
                          value={norm.avatarMood || 'inherit'}
                          onChange={(e) =>
                            commitPatch(
                              [
                                {
                                  op: 'update_clause',
                                  sceneId: rawScene.id,
                                  clauseIndex: cIdx,
                                  avatarMood: e.target.value,
                                },
                              ],
                              `改句情绪 ${rawScene.id}#${cIdx + 1}`
                            )
                          }
                        >
                          <option value="inherit">继承本幕</option>
                          {editorState.specs.availableAvatarMoods.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Card 4: Project Global Quick Settings (Collapsible) */}
        <div className="vs-me-card">
          <div
            className="vs-me-card-hdr"
            style={{ cursor: 'pointer' }}
            onClick={() => setShowProjectMeta((v) => !v)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconSliders size={12} /> 工程全局设置
            </span>
            <span style={{ fontSize: 11, color: '#888888' }}>{showProjectMeta ? '收起' : '展开'}</span>
          </div>
          {showProjectMeta && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="vs-me-field">
                <span className="vs-me-label-row">工程标题 (title)</span>
                <input
                  key={`${editorState.projectFile}_${editorState.sourceHash}`}
                  className="vs-input"
                  defaultValue={editorState.source.title || ''}
                  onBlur={(e) => {
                    const next = e.target.value.trim();
                    if (next && next !== editorState.source.title) {
                      commitPatch([{ op: 'update_project_meta', title: next }], '改工程标题');
                    }
                  }}
                />
              </div>
              <div style={{ display: 'flex', gap: 14, fontSize: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editorState.source.show_subtitles !== false}
                    onChange={(e) =>
                      commitPatch(
                        [{ op: 'update_project_meta', show_subtitles: e.target.checked }],
                        e.target.checked ? '开启全局字幕' : '关闭全局字幕'
                      )
                    }
                  />
                  导出烧录字幕
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editorState.source.show_waveform !== false}
                    onChange={(e) =>
                      commitPatch(
                        [{ op: 'update_project_meta', show_waveform: e.target.checked }],
                        e.target.checked ? '显示声波' : '隐藏声波'
                      )
                    }
                  />
                  显示声波 HUD
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
