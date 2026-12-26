import React, { useEffect, useState } from 'react';
import { IconKeyboard, IconTrash, IconX } from '../Icons';

export interface ClearNotesModalProps {
  noteCount: number;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const ClearNotesModal: React.FC<ClearNotesModalProps> = ({ noteCount, onClose, onConfirm }) => {
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !clearing) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearing, onClose]);

  const handleConfirm = async () => {
    setClearing(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="vs-modal-backdrop" onClick={() => !clearing && onClose()}>
      <div className="vs-modal" style={{ width: 'min(460px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="vs-modal-hdr">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconTrash size={14} />
            清空审片修改单
          </span>
          <button className="rv-mini" onClick={onClose} disabled={clearing}>
            <IconX size={12} />
          </button>
        </div>

        <div className="vs-modal-body">
          <div style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF', lineHeight: 1.45 }}>
            确定要清空当前全部 {noteCount} 条审片修改批注吗？
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.55 }}>
            将清空本轮修改意见列表并同步更新工作区 <code>review_notes.md</code>；不会删除已勾选的「验收通过」进度、不会修改工程源文件或已导出的成片。
          </div>
        </div>

        <div
          className="vs-modal-footer"
          style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}
        >
          <button className="rv-btn" onClick={onClose} disabled={clearing}>
            取消
          </button>
          <button
            className="rv-btn coral"
            style={{ padding: '6px 14px' }}
            onClick={handleConfirm}
            disabled={clearing}
          >
            {clearing ? '清空中…' : `确认清空 (${noteCount} 条)`}
          </button>
        </div>
      </div>
    </div>
  );
};

export interface ShortcutHelpModalProps {
  wsMode: boolean;
  hasReviewText: boolean;
  onClose: () => void;
}

export const ShortcutHelpModal: React.FC<ShortcutHelpModalProps> = ({ wsMode, hasReviewText, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="vs-modal-backdrop" onClick={onClose}>
      <div className="vs-modal" style={{ width: 'min(620px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="vs-modal-hdr">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconKeyboard size={14} />
            键盘快捷键速查
          </span>
          <button className="rv-mini" onClick={onClose}>
            <IconX size={12} />
          </button>
        </div>

        <div className="vs-modal-body">
          <div className="vs-shortcut-grid">
            <div className="vs-shortcut-sec">
              <div className="vs-shortcut-sec-title">播控与帧步进</div>
              <div className="vs-shortcut-row">
                <span>播放 / 暂停</span>
                <span className="vs-kbd">Space / K</span>
              </div>
              <div className="vs-shortcut-row">
                <span>快进播片 / 提速</span>
                <span className="vs-kbd">L</span>
              </div>
              <div className="vs-shortcut-row">
                <span>后退 2 秒</span>
                <span className="vs-kbd">J</span>
              </div>
              <div className="vs-shortcut-row">
                <span>上一幕 / 下一幕</span>
                <span className="vs-kbd">[ / ]</span>
              </div>
              <div className="vs-shortcut-row">
                <span>步进 ±0.5 秒</span>
                <span className="vs-kbd">← / →</span>
              </div>
              <div className="vs-shortcut-row">
                <span>精准逐帧 ±1 帧</span>
                <span className="vs-kbd">Shift + ← / →</span>
              </div>
              <div className="vs-shortcut-row">
                <span>静音切换</span>
                <span className="vs-kbd">M</span>
              </div>
            </div>

            <div className="vs-shortcut-sec">
              <div className="vs-shortcut-sec-title">审片标注与画布</div>
              <div className="vs-shortcut-row">
                <span>标记当前幕验收通过</span>
                <span className="vs-kbd">Shift + A</span>
              </div>
              <div className="vs-shortcut-row">
                <span>暂停并标注当前句修改</span>
                <span className="vs-kbd">Shift + M</span>
              </div>
              <div className="vs-shortcut-row">
                <span>复制当前句定位</span>
                <span className="vs-kbd">Shift + C</span>
              </div>
              <div className="vs-shortcut-row">
                <span>{hasReviewText ? '切换双语/原文/中文/无字幕' : '切换预览字幕开关'}</span>
                <span className="vs-kbd">Shift + T</span>
              </div>
              <div className="vs-shortcut-row">
                <span>确认批注并回到播片</span>
                <span className="vs-kbd">Enter / Esc</span>
              </div>
              <div className="vs-shortcut-row">
                <span>显示 / 隐藏本速查表</span>
                <span className="vs-kbd">?</span>
              </div>
            </div>

            {wsMode && (
              <div className="vs-shortcut-sec" style={{ gridColumn: '1 / -1' }}>
                <div className="vs-shortcut-sec-title">macOS 桌面工作台</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px 16px' }}>
                  <div className="vs-shortcut-row">
                    <span>打开工程文件夹</span>
                    <span className="vs-kbd">⌘ O</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>返回工程库 (Hub)</span>
                    <span className="vs-kbd">⇧ ⌘ O</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>导出 MP4 / 刷新预览</span>
                    <span className="vs-kbd">⌘ E</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>后台任务日志抽屉</span>
                    <span className="vs-kbd">⌘ J</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>打开工程目录 (Finder)</span>
                    <span className="vs-kbd">⇧ ⌘ F</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>打开发布指导 HTML</span>
                    <span className="vs-kbd">⇧ ⌘ P</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>切换高级微剪面板</span>
                    <span className="vs-kbd">⌘ \</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>全片 / 变更 / 分镜 / 多轨时间线</span>
                    <span className="vs-kbd">⌘ 1 / 2 / 3 / 4</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>多轨：素材库 / 磁吸 / 适配全片</span>
                    <span className="vs-kbd">B / N / ⇧Z</span>
                  </div>
                  <div className="vs-shortcut-row">
                    <span>多轨：时间线缩放</span>
                    <span className="vs-kbd">= / - / ⌘滚轮</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div
          className="vs-modal-footer"
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <span style={{ fontSize: 11, color: 'var(--dim)' }}>提示：双击左右分栏分隔线可重置 55 / 45 比例</span>
          <button className="rv-btn" onClick={onClose}>
            关闭 (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
