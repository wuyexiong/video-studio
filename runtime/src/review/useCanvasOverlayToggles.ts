import { useCallback, useMemo, useState } from 'react';
import type { ChapterRenderPayload } from '../core/types';
import { workspaceApi } from './desktopBridge';

export function applyCanvasOverlayOverrides(
  chapters: ChapterRenderPayload[],
  avatarOverride: boolean | null,
  waveformOverride: boolean | null
): ChapterRenderPayload[] {
  if (avatarOverride === null && waveformOverride === null) return chapters;
  return chapters.map((ch) => {
    let next: ChapterRenderPayload = ch;
    if (avatarOverride === false && ch.avatar) {
      next = { ...next, avatar: { ...ch.avatar, enabled: false } };
    } else if (avatarOverride === true && ch.avatar?.sprites?.idle) {
      next = { ...next, avatar: { ...ch.avatar, enabled: true } };
    }
    if (waveformOverride !== null && (next.showWaveform !== false) !== waveformOverride) {
      next = { ...next, showWaveform: waveformOverride };
    }
    return next;
  });
}

interface UseCanvasOverlayTogglesArgs {
  chapters: ChapterRenderPayload[];
  wsMode: boolean;
  fetchBundle: (isReload?: boolean, silentToast?: boolean) => Promise<void>;
  fetchEditorSource: () => Promise<void>;
  showToast: (msg: string) => void;
}

export function useCanvasOverlayToggles({
  chapters,
  wsMode,
  fetchBundle,
  fetchEditorSource,
  showToast,
}: UseCanvasOverlayTogglesArgs) {
  const [avatarOverride, setAvatarOverride] = useState<boolean | null>(null);
  const [avatarToggling, setAvatarToggling] = useState<boolean>(false);
  const [waveformOverride, setWaveformOverride] = useState<boolean | null>(null);
  const [waveformToggling, setWaveformToggling] = useState<boolean>(false);

  const resetOverlayOverrides = useCallback(() => {
    setAvatarOverride(null);
    setWaveformOverride(null);
  }, []);

  const bundleAvatarEnabled = Boolean(chapters[0]?.avatar && chapters[0].avatar.enabled !== false);
  const avatarEnabled = avatarOverride !== null ? avatarOverride : bundleAvatarEnabled;

  const bundleWaveformEnabled = chapters.length === 0 || chapters[0]?.showWaveform !== false;
  const waveformEnabled = waveformOverride !== null ? waveformOverride : bundleWaveformEnabled;

  const effectiveChapters = useMemo(
    () => applyCanvasOverlayOverrides(chapters, avatarOverride, waveformOverride),
    [chapters, avatarOverride, waveformOverride]
  );

  const handleToggleAvatar = useCallback(async () => {
    const next = !avatarEnabled;
    setAvatarOverride(next);
    setAvatarToggling(true);
    try {
      const res = await workspaceApi.setProjectAvatar(next);
      await fetchBundle(true, true);
      if (wsMode) void fetchEditorSource();
      showToast(res.avatarEnabled ? '已显示小熊 IP（已同步至工程配置）' : '已隐藏小熊 IP（已同步至工程配置）');
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (!next && bundleAvatarEnabled) {
        showToast('已在当前预览隐藏小熊 IP');
      } else {
        setAvatarOverride(null);
        showToast(
          raw === 'Not Found' || raw.includes('404')
            ? '后台服务尚未加载新接口，请重启一次 Video Studio.app'
            : `切换小熊 IP 失败：${raw}`
        );
      }
    } finally {
      setAvatarToggling(false);
    }
  }, [avatarEnabled, bundleAvatarEnabled, fetchBundle, fetchEditorSource, showToast, wsMode]);

  const handleToggleWaveform = useCallback(async () => {
    const next = !waveformEnabled;
    setWaveformOverride(next);
    setWaveformToggling(true);
    try {
      const res = await workspaceApi.setProjectWaveform(next);
      await fetchBundle(true, true);
      if (wsMode) void fetchEditorSource();
      showToast(res.showWaveform ? '已显示右下角声纹波纹（已同步至工程配置）' : '已隐藏右下角声纹波纹（已同步至工程配置）');
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (wsMode && (raw === 'Not Found' || raw.includes('404'))) {
        try {
          await workspaceApi.patchProject(
            [{ op: 'update_project_meta', show_waveform: next }],
            { label: next ? '显示右下角声纹波纹' : '隐藏右下角声纹波纹', force: true }
          );
          await fetchBundle(true, true);
          void fetchEditorSource();
          showToast(next ? '已显示右下角声纹波纹（已同步至工程配置）' : '已隐藏右下角声纹波纹（已同步至工程配置）');
          return;
        } catch {
          // fall through to preview-only toast
        }
      }
      if (raw === 'Not Found' || raw.includes('404')) {
        showToast(next ? '已在当前预览显示声纹波纹（重启应用后可同步写入工程）' : '已在当前预览隐藏声纹波纹（重启应用后可同步写入工程）');
      } else {
        setWaveformOverride(null);
        showToast(`切换右下角声纹波纹失败：${raw}`);
      }
    } finally {
      setWaveformToggling(false);
    }
  }, [fetchBundle, fetchEditorSource, showToast, waveformEnabled, wsMode]);

  return {
    avatarEnabled,
    avatarToggling,
    waveformEnabled,
    waveformToggling,
    effectiveChapters,
    resetOverlayOverrides,
    handleToggleAvatar,
    handleToggleWaveform,
  };
}
