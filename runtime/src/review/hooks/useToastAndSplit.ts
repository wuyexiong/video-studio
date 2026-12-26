import React, { useCallback, useRef, useState } from 'react';

const SPLIT_LS_KEY = 'vstudio_review_split_left_pct';

function loadInitialSplitPct(): number {
  try {
    const raw = Number(localStorage.getItem(SPLIT_LS_KEY));
    if (Number.isFinite(raw) && raw >= 40 && raw <= 72) return raw;
  } catch {
    // ignore
  }
  return 55;
}

export function useToastAndSplit() {
  const [toastMsg, setToastMsg] = useState<string>('');
  const [splitLeftPct, setSplitLeftPct] = useState<number>(loadInitialSplitPct);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);

  const mainWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(''), 1900);
  }, []);

  const copyToClipboard = useCallback(
    (text: string, toastLabel?: string) => {
      const fallback = () => {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
        } catch {
          // ignore
        }
        document.body.removeChild(ta);
      };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).catch(fallback);
      } else {
        fallback();
      }
      showToast(toastLabel || `已复制：${text.length > 34 ? `${text.slice(0, 34)}…` : text}`);
    },
    [showToast]
  );

  const handleStartSplitDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDraggingSplit(true);
      let latestPct = splitLeftPct;

      const onMove = (ev: PointerEvent) => {
        const box = mainWorkspaceRef.current?.getBoundingClientRect();
        if (!box || box.width <= 0) return;
        const rawPct = ((ev.clientX - box.left) / box.width) * 100;
        latestPct = Math.max(40, Math.min(72, Number(rawPct.toFixed(1))));
        setSplitLeftPct(latestPct);
      };

      const onUp = () => {
        setIsDraggingSplit(false);
        try {
          localStorage.setItem(SPLIT_LS_KEY, String(latestPct));
        } catch {
          // ignore
        }
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [splitLeftPct]
  );

  const handleResetSplit = useCallback(() => {
    setSplitLeftPct(55);
    try {
      localStorage.setItem(SPLIT_LS_KEY, '55');
    } catch {
      // ignore
    }
    showToast('已恢复默认 55 / 45 分栏比例');
  }, [showToast]);

  return {
    toastMsg,
    showToast,
    copyToClipboard,
    splitLeftPct,
    isDraggingSplit,
    mainWorkspaceRef,
    handleStartSplitDrag,
    handleResetSplit,
  };
}
