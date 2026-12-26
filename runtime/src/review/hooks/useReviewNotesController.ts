import React, { useCallback, useMemo, useState } from 'react';
import type { PlayerRef } from '@remotion/player';
import type { EditionSummary } from '../desktopBridge';
import {
  formatReviewNotesMarkdown,
  type FullTimelineIndex,
  type ActivePlayheadLocation,
  type ReviewNoteEntry,
} from '../timelineIndex';
import { useNotesAutosave } from '../useNotesAutosave';

export function useReviewNotesController(params: {
  slug?: string;
  projectTitle?: string;
  editionId?: string;
  bundleVersion?: string;
  reviewNotesPath?: string;
  activeEdition: EditionSummary | null;
  fullIndex: FullTimelineIndex;
  activeLocation: ActivePlayheadLocation;
  playerRef: React.MutableRefObject<PlayerRef | null>;
  setInspectorTab: (tab: 'review' | 'edit') => void;
  resetFiltersForJumpRef: React.MutableRefObject<{
    resetAll: () => void;
    clearSecondary: () => void;
  }>;
  seekFullAndPlay: (frame: number, shouldPlay?: boolean, syncLoopTarget?: boolean) => void;
  showToast: (msg: string) => void;
  copyToClipboard: (text: string, toastLabel?: string) => void;
}) {
  const {
    slug,
    projectTitle,
    editionId,
    bundleVersion,
    reviewNotesPath,
    activeEdition,
    fullIndex,
    activeLocation,
    playerRef,
    setInspectorTab,
    resetFiltersForJumpRef,
    seekFullAndPlay,
    showToast,
    copyToClipboard,
  } = params;

  const [notes, setNotes] = useState<Record<string, ReviewNoteEntry>>({});
  const [approvedScenes, setApprovedScenes] = useState<Record<string, boolean>>({});
  const [openBoxes, setOpenBoxes] = useState<Record<string, boolean>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const notesMarkdown = useMemo(
    () => formatReviewNotesMarkdown(slug || 'project', projectTitle || '', notes),
    [slug, projectTitle, notes]
  );

  const { persistToServer, markNotesDirty, flushDirtyNotes, cancelAutosave, resetPersistence } = useNotesAutosave({
    slug,
    editionId,
    bundleVersion,
    notes,
    approvedScenes,
    notesMarkdown,
    setNotes,
    setApprovedScenes,
    setSaveState,
    onToast: showToast,
  });

  const resetNotesUi = useCallback(() => {
    resetPersistence();
    setNotes({});
    setApprovedScenes({});
    setOpenBoxes({});
    setSaveState('idle');
  }, [resetPersistence]);

  const upsertNote = useCallback(
    (
      key: string,
      base: Omit<ReviewNoteEntry, 'tags' | 'note'>,
      updater: (prev: ReviewNoteEntry) => ReviewNoteEntry
    ) => {
      setNotes((prev) => {
        const cur: ReviewNoteEntry = prev[key] || { ...base, tags: [], note: '' };
        const next = updater({ ...cur, ...base });
        const empty = next.tags.length === 0 && !next.note.trim();
        const copy = { ...prev };
        if (empty) delete copy[key];
        else copy[key] = next;
        return copy;
      });
      setApprovedScenes((prev) => {
        if (!prev[base.sceneId]) return prev;
        const copy = { ...prev };
        delete copy[base.sceneId];
        return copy;
      });
      markNotesDirty();
    },
    [markNotesDirty]
  );

  const toggleSceneApproval = useCallback(
    (sceneId: string) => {
      setApprovedScenes((prev) => {
        const nextVal = !prev[sceneId];
        const nextMap = { ...prev };
        if (nextVal) nextMap[sceneId] = true;
        else delete nextMap[sceneId];
        const approvedCnt = Object.values(nextMap).filter(Boolean).length;
        showToast(
          nextVal
            ? `${sceneId} 验收通过 (${approvedCnt}/${fullIndex.scenes.length})`
            : `已取消 ${sceneId} 通过标记`
        );
        persistToServer(notes, nextMap, notesMarkdown, true);
        return nextMap;
      });
    },
    [fullIndex.scenes.length, notes, notesMarkdown, persistToServer, showToast]
  );

  const toggleTagOnItem = useCallback(
    (key: string, base: Omit<ReviewNoteEntry, 'tags' | 'note'>, tag: string) => {
      setOpenBoxes((prev) => ({ ...prev, [key]: true }));
      upsertNote(key, base, (cur) => {
        const exists = cur.tags.includes(tag);
        return {
          ...cur,
          tags: exists ? cur.tags.filter((t) => t !== tag) : [...cur.tags, tag],
        };
      });
    },
    [upsertNote]
  );

  const updateNoteText = useCallback(
    (key: string, base: Omit<ReviewNoteEntry, 'tags' | 'note'>, text: string) => {
      upsertNote(key, base, (cur) => ({ ...cur, note: text }));
    },
    [upsertNote]
  );

  const deleteSingleNote = useCallback(
    (key: string) => {
      cancelAutosave();
      setNotes((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        const nextMd = formatReviewNotesMarkdown(slug || 'project', projectTitle || '', next);
        void persistToServer(next, approvedScenes, nextMd, true).then((ok) => {
          if (ok) setSaveState('saved');
        });
        return next;
      });
      setOpenBoxes((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      showToast('已移除该条批注');
    },
    [approvedScenes, cancelAutosave, persistToServer, projectTitle, showToast, slug]
  );

  const markCurrentPlayheadClause = useCallback(() => {
    const sc = activeLocation.scene;
    const cl = activeLocation.clause;
    if (!sc) return;
    playerRef.current?.pause();
    setInspectorTab('review');
    const targetKey = cl ? cl.key : sc.key;
    resetFiltersForJumpRef.current.clearSecondary();
    setOpenBoxes((prev) => ({ ...prev, [targetKey]: true }));
    window.setTimeout(() => {
      const inp = document.getElementById(`inp_${targetKey}`) as HTMLInputElement | null;
      if (inp) inp.focus();
    }, 45);
  }, [activeLocation, playerRef, resetFiltersForJumpRef, setInspectorTab]);

  const saveNotesToWorkspace = useCallback(async () => {
    cancelAutosave();
    await persistToServer(notes, approvedScenes, notesMarkdown, false);
  }, [cancelAutosave, persistToServer, notes, approvedScenes, notesMarkdown]);

  const clearNotes = useCallback(async () => {
    cancelAutosave();
    setNotes({});
    setOpenBoxes({});
    await persistToServer({}, approvedScenes, '', true);
    setSaveState('saved');
    showToast('已清空修改清单（验收打勾保留）');
  }, [approvedScenes, cancelAutosave, persistToServer, showToast]);

  const handleJumpToNote = useCallback(
    (entry: ReviewNoteEntry) => {
      const sc = fullIndex.scenes.find((s) => s.sceneId === entry.sceneId);
      if (!sc) return;
      const cl =
        entry.type === 'clause' && entry.clauseIdx
          ? sc.clauses.find((c) => c.clauseIdx1 === entry.clauseIdx)
          : undefined;
      const targetFrame = cl ? cl.globalStartFrame : sc.globalStartFrame;
      resetFiltersForJumpRef.current.resetAll();
      setOpenBoxes((prev) => ({ ...prev, [entry.key]: true }));
      seekFullAndPlay(targetFrame, false, true);
      window.setTimeout(() => {
        const rowEl = document.getElementById(`row_${entry.key}`) || document.getElementById(`row_${sc.key}`);
        if (rowEl) rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
    },
    [fullIndex.scenes, resetFiltersForJumpRef, seekFullAndPlay]
  );

  const handleCopyForAgent = useCallback(async () => {
    if (!notesMarkdown || !activeEdition) {
      showToast('还没有标记修改项，可先点任意一句或按 Shift+M');
      return;
    }
    cancelAutosave();
    await persistToServer(notes, approvedScenes, notesMarkdown, true);
    setSaveState('saved');
    const notesPath = reviewNotesPath || `${activeEdition.outDir}/${activeEdition.slug}_review_notes.md`;
    const agentPrompt = `请读取审片修改意见单 ${notesPath} ，按其中标注逐条修改工程 ${activeEdition.projectFile} 并重新运行 --preview 刷新预览。`;
    copyToClipboard(agentPrompt, '已落盘并复制 Agent 修改指令，直接粘贴即可');
  }, [activeEdition, approvedScenes, cancelAutosave, copyToClipboard, notes, notesMarkdown, persistToServer, reviewNotesPath, showToast]);

  const handleCopyMarkdown = useCallback(() => {
    if (!notesMarkdown) {
      showToast('还没有标记修改项，可先点任意一句或按 Shift+M');
      return;
    }
    copyToClipboard(notesMarkdown, `已复制 ${Object.keys(notes).length} 条修改意见`);
  }, [copyToClipboard, notes, notesMarkdown, showToast]);

  const handleToggleOpenBox = useCallback((key: string, focusInput = false) => {
    setOpenBoxes((prev) => ({ ...prev, [key]: !prev[key] }));
    if (focusInput) {
      window.setTimeout(() => {
        const el = document.getElementById(`inp_${key}`) as HTMLInputElement | null;
        if (el) el.focus();
      }, 20);
    }
  }, []);

  const handleDismissEmptyBox = useCallback(
    (key: string) => {
      setOpenBoxes((prev) => {
        if (!prev[key]) return prev;
        if (notes[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    },
    [notes]
  );

  return {
    notes,
    approvedScenes,
    openBoxes,
    saveState,
    notesMarkdown,
    flushDirtyNotes,
    resetNotesUi,
    toggleSceneApproval,
    toggleTagOnItem,
    updateNoteText,
    deleteSingleNote,
    markCurrentPlayheadClause,
    saveNotesToWorkspace,
    clearNotes,
    handleJumpToNote,
    handleCopyForAgent,
    handleCopyMarkdown,
    handleToggleOpenBox,
    handleDismissEmptyBox,
  };
}
