import { useCallback, useEffect, useRef } from 'react';
import type { ReviewNoteEntry } from './timelineIndex';

export interface NotesPersistSnapshot {
  slug?: string;
  editionId?: string;
  notes: Record<string, ReviewNoteEntry>;
  approvedScenes: Record<string, boolean>;
  notesMarkdown: string;
}

export interface NotesAutosaveController {
  updateSnapshot: (snap: NotesPersistSnapshot) => void;
  markDirty: () => void;
  scheduleDebounced: (delayMs: number) => void;
  flush: () => Promise<boolean>;
  commitImmediate: (nextSnap: NotesPersistSnapshot) => Promise<boolean>;
  cancel: () => void;
  isDirty: () => boolean;
  flushBeacon: (sendBeaconFn?: (url: string, data: BodyInit) => boolean) => boolean;
}

export function createNotesAutosaveController(options: {
  persist: (snap: NotesPersistSnapshot) => Promise<boolean>;
  onStateChange?: (state: 'idle' | 'saving' | 'saved') => void;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
}): NotesAutosaveController {
  const scheduleTimer = options.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const cancelTimer = options.clearTimer || ((id) => clearTimeout(id));

  let dirty = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<boolean> | null = null;
  let snap: NotesPersistSnapshot = { slug: undefined, notes: {}, approvedScenes: {}, notesMarkdown: '' };

  const clearPendingTimer = () => {
    if (timerId !== null) {
      cancelTimer(timerId);
      timerId = null;
    }
  };

  const cancel = () => {
    clearPendingTimer();
    dirty = false;
  };

  const markDirty = () => {
    dirty = true;
    options.onStateChange?.('idle');
  };

  const flush = async (): Promise<boolean> => {
    clearPendingTimer();
    if (inFlight) {
      await inFlight.catch(() => false);
    }
    if (!dirty || !snap.slug) return true;
    const toSave: NotesPersistSnapshot = { ...snap };
    dirty = false;
    options.onStateChange?.('saving');

    let succeeded = false;
    const p = (async () => {
      try {
        succeeded = await options.persist(toSave);
      } catch {
        succeeded = false;
      }
      if (succeeded) {
        if (!dirty) options.onStateChange?.('saved');
      } else {
        dirty = true;
        options.onStateChange?.('idle');
      }
      return succeeded;
    })().finally(() => {
      if (inFlight === p) inFlight = null;
    });
    inFlight = p;
    const ok = await p;
    if (ok && dirty && snap.slug) {
      return flush();
    }
    return ok;
  };

  const scheduleDebounced = (delayMs: number) => {
    if (!dirty || !snap.slug) return;
    clearPendingTimer();
    timerId = scheduleTimer(() => {
      timerId = null;
      void flush();
    }, delayMs);
  };

  const flushBeacon = (sendBeaconFn?: (url: string, data: BodyInit) => boolean): boolean => {
    if (!dirty || !snap.slug) return false;
    const sender =
      sendBeaconFn ||
      (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
        ? (u: string, d: BodyInit) => navigator.sendBeacon(u, d)
        : null);
    if (!sender) return false;
    try {
      const body = JSON.stringify({
        slug: snap.slug,
        editionId: snap.editionId,
        notes: snap.notes,
        approved: snap.approvedScenes,
        markdown: snap.notesMarkdown,
      });
      const ok = sender('/api/notes', new Blob([body], { type: 'application/json' }));
      if (ok) {
        clearPendingTimer();
        dirty = false;
      }
      return ok;
    } catch {
      return false;
    }
  };

  const commitImmediate = async (nextSnap: NotesPersistSnapshot): Promise<boolean> => {
    snap = nextSnap;
    dirty = true;
    return flush();
  };

  return {
    updateSnapshot: (next) => {
      snap = next;
    },
    markDirty,
    scheduleDebounced,
    flush,
    commitImmediate,
    cancel,
    isDirty: () => dirty,
    flushBeacon,
  };
}

export interface UseNotesAutosaveParams {
  slug?: string;
  editionId?: string;
  projectDir?: string;
  bundleVersion?: string;
  notes: Record<string, ReviewNoteEntry>;
  approvedScenes: Record<string, boolean>;
  notesMarkdown: string;
  setNotes: React.Dispatch<React.SetStateAction<Record<string, ReviewNoteEntry>>>;
  setApprovedScenes: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setSaveState: React.Dispatch<React.SetStateAction<'idle' | 'saving' | 'saved'>>;
  onToast: (msg: string) => void;
  delayMs?: number;
}

export function useNotesAutosave({
  slug,
  editionId,
  projectDir,
  bundleVersion,
  notes,
  approvedScenes,
  notesMarkdown,
  setNotes,
  setApprovedScenes,
  setSaveState,
  onToast,
  delayMs = 450,
}: UseNotesAutosaveParams) {
  const hydratedScopeRef = useRef<string>('');
  const scopeKey = slug ? `${projectDir || ''}::${editionId || ''}::${slug}` : '';

  const persistToServer = useCallback(
    async (
      nextNotes: Record<string, ReviewNoteEntry>,
      nextApproved: Record<string, boolean>,
      nextMarkdown: string,
      silent = false,
      overrideSlug?: string,
      overrideEditionId?: string
    ): Promise<boolean> => {
      if (!silent) setSaveState('saving');
      try {
        const res = await fetch('/api/notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slug: overrideSlug ?? slug,
            editionId: overrideEditionId ?? editionId,
            notes: nextNotes,
            approved: nextApproved,
            markdown: nextMarkdown,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!silent) {
          setSaveState('saved');
          onToast(`已保存至 ${data.fileName || 'review_notes.md'}`);
        }
        return true;
      } catch {
        if (!silent) {
          setSaveState('idle');
          onToast('保存失败，可直接点「复制全文」粘贴给 Agent');
        }
        return false;
      }
    },
    [editionId, onToast, setSaveState, slug]
  );

  const persistRef = useRef(persistToServer);
  persistRef.current = persistToServer;

  const controllerRef = useRef<NotesAutosaveController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createNotesAutosaveController({
      persist: (s) => persistRef.current(s.notes, s.approvedScenes, s.notesMarkdown, true, s.slug, s.editionId),
      onStateChange: (st) => setSaveState(st),
    });
  }
  controllerRef.current.updateSnapshot({ slug, editionId, notes, approvedScenes, notesMarkdown });

  const cancelAutosave = useCallback(() => {
    controllerRef.current?.cancel();
  }, []);

  const resetPersistence = useCallback(() => {
    controllerRef.current?.cancel();
    hydratedScopeRef.current = '';
  }, []);

  const markNotesDirty = useCallback(() => {
    controllerRef.current?.markDirty();
  }, []);

  const flushDirtyNotes = useCallback(async () => {
    await controllerRef.current?.flush();
  }, []);

  const commitNotesImmediate = useCallback(
    async (
      nextNotes: Record<string, ReviewNoteEntry>,
      nextApproved: Record<string, boolean>,
      nextMarkdown: string
    ): Promise<boolean> => {
      if (!controllerRef.current) return false;
      return controllerRef.current.commitImmediate({
        slug,
        editionId,
        notes: nextNotes,
        approvedScenes: nextApproved,
        notesMarkdown: nextMarkdown,
      });
    },
    [editionId, slug]
  );

  // Restore notes & approvals from server / localStorage ONLY BEFORE enabling localStorage mirroring
  useEffect(() => {
    if (!slug || !scopeKey || hydratedScopeRef.current === scopeKey) return;
    let cancelled = false;
    const lsNotesKey = `vstudio_player_notes_${scopeKey}`;
    const lsAppKey = `vstudio_player_approved_${scopeKey}`;
    const legacyNotesKey = `vstudio_player_notes_${slug}`;
    const legacyAppKey = `vstudio_player_approved_${slug}`;
    (async () => {
      try {
        const res = await fetch('/api/notes', { cache: 'no-store' });
        if (cancelled) return;
        if (res.ok) {
          const payload = await res.json();
          if (cancelled) return;
          const hasSrvNotes = payload?.notes && Object.keys(payload.notes).length > 0;
          const hasSrvApp = payload?.approved && Object.keys(payload.approved).length > 0;
          if (hasSrvNotes) setNotes(payload.notes);
          if (hasSrvApp) setApprovedScenes(payload.approved);
          if (hasSrvNotes || hasSrvApp) {
            hydratedScopeRef.current = scopeKey;
            return;
          }
        }
      } catch {
        // fallback to localStorage crash-recovery snapshot below
      }
      if (cancelled) return;
      try {
        const rawN = localStorage.getItem(lsNotesKey) ?? localStorage.getItem(legacyNotesKey);
        if (rawN) {
          const parsed = JSON.parse(rawN);
          if (parsed && typeof parsed === 'object') setNotes(parsed);
        }
        const rawA = localStorage.getItem(lsAppKey) ?? localStorage.getItem(legacyAppKey);
        if (rawA) {
          const parsedA = JSON.parse(rawA);
          if (parsedA && typeof parsedA === 'object') setApprovedScenes(parsedA);
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) {
          hydratedScopeRef.current = scopeKey;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, scopeKey, editionId, bundleVersion, setApprovedScenes, setNotes]);

  // Mirror to localStorage for fast crash recovery ONLY after initial restore completed for this exact scope
  useEffect(() => {
    if (!slug || !scopeKey || hydratedScopeRef.current !== scopeKey) return;
    try {
      localStorage.setItem(`vstudio_player_notes_${scopeKey}`, JSON.stringify(notes));
      localStorage.setItem(`vstudio_player_approved_${scopeKey}`, JSON.stringify(approvedScenes));
    } catch {
      // ignore
    }
  }, [slug, scopeKey, notes, approvedScenes]);

  // Debounced background persist after user edits notes/tags
  useEffect(() => {
    controllerRef.current?.scheduleDebounced(delayMs);
  }, [slug, notes, approvedScenes, notesMarkdown, delayMs]);

  // Best-effort beacon flush when closing Electron window or reloading page
  useEffect(() => {
    const flushOnHide = () => {
      controllerRef.current?.flushBeacon();
    };
    window.addEventListener('pagehide', flushOnHide);
    window.addEventListener('beforeunload', flushOnHide);
    return () => {
      window.removeEventListener('pagehide', flushOnHide);
      window.removeEventListener('beforeunload', flushOnHide);
    };
  }, []);

  return { persistToServer, commitNotesImmediate, markNotesDirty, flushDirtyNotes, cancelAutosave, resetPersistence };
}
