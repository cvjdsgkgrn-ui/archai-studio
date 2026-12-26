// 全局键盘快捷键一览弹窗（按 ? 打开）。
import { useEffect } from 'react';
import { ModalPortal } from './ModalPortal.js';
import { useWorkspaceUi } from './Notifications.js';

const SHORTCUTS = [
  { keys: '⌘ / Ctrl + K', desc: '打开全局搜索与命令面板（快速切项目/阶段/操作）' },
  { keys: '⌘ / Ctrl + J', desc: '在项目任意阶段打开/收起右侧 Agent 快捷助手' },
  { keys: '⌘ / Ctrl + Enter', desc: '在 Agent 对话框或备忘录中立即发送' },
  { keys: '⌘ / Ctrl + Z', desc: '场地、分区或 3D 体块工作台撤销上一步编辑' },
  { keys: '⇧ + ⌘ / Ctrl + Z', desc: '分区或 3D 体块工作台重做编辑' },
  { keys: '⌘ / Ctrl + S', desc: '分区或 3D 体块工作台保存未保存草稿' },
  { keys: '方向键 / Shift+方向键', desc: '2D 分区或 3D 体块微调位置（0.5 m / 2 m）' },
  { keys: '[ / ]（Shift 15°）', desc: '3D 体块工作台微调选中体块旋转角（±5° / ±15°）' },
  { keys: '⌘ / Ctrl + D', desc: '3D 体块工作台快速复制选中体块' },
  { keys: '1 / 2 / 3', desc: '3D 视口快速切换轴测 / 顶视 / 南立面' },
  { keys: 'T / V', desc: '3D 体块工作台切换「形体变换」与「顶点塑形」' },
  { keys: 'Delete / Backspace', desc: '删除选中的场地顶点、2D 分区或 3D 体块' },
  { keys: '?', desc: '打开或关闭本快捷键指南' },
  { keys: 'Escape', desc: '取消当前选中或关闭弹窗、菜单、命令面板' },
];

export function ShortcutsDialog() {
  const { shortcutsOpen, setShortcutsOpen } = useWorkspaceUi();

  useEffect(() => {
    if (!shortcutsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShortcutsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcutsOpen, setShortcutsOpen]);

  if (!shortcutsOpen) return null;

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-dialog-title"
        className="fixed inset-0 z-[100] grid place-items-center bg-ink/40 p-4 backdrop-blur-[2px]"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setShortcutsOpen(false);
        }}
      >
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 text-ink shadow-float">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="eyebrow">KEYBOARD SHORTCUTS</div>
            <h2 id="shortcuts-dialog-title" className="mt-0.5 text-[16px] font-bold tracking-tight">
              快捷键指南
            </h2>
          </div>
          <button
            type="button"
            aria-label="关闭快捷键指南"
            onClick={() => setShortcutsOpen(false)}
            className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-ink"
          >
            ×
          </button>
        </div>

        <ul className="mt-4 divide-y divide-line">
          {SHORTCUTS.map((item) => (
            <li key={item.keys} className="flex items-center justify-between gap-4 py-2.5 text-xs">
              <span className="text-muted">{item.desc}</span>
              <kbd className="shrink-0 rounded-md border border-line-strong bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-medium text-ink">
                {item.keys}
              </kbd>
            </li>
          ))}
        </ul>
      </div>
      </div>
    </ModalPortal>
  );
}
