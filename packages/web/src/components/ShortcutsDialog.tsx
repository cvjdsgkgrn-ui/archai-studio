// 全局键盘快捷键一览弹窗（按 ? 打开），按工作流分组展示。
import { useEffect } from 'react';
import { ModalPortal } from './ModalPortal.js';
import { useWorkspaceUi } from './Notifications.js';

const SHORTCUT_GROUPS = [
  {
    title: '全局与协同',
    items: [
      { keys: '⌘ / Ctrl + K', desc: '打开全局搜索与命令面板（项目/阶段/外观/操作）' },
      { keys: '⌘ / Ctrl + J', desc: '在任意页面打开 / 收起右侧 Agent 弹窗' },
      { keys: '⌘ / Ctrl + ↵', desc: '打开备忘录抽屉（在备忘录内为记一条；在 Agent 内为发送）' },
      { keys: '⇧ + ⌘ / Ctrl + ↵', desc: '展开备忘录并立即让 AI 结合备忘回答' },
      { keys: '⌘ / Ctrl + S', desc: '保存当前设置页或分区 / 3D 体块未保存草稿' },
      { keys: '?', desc: '打开或关闭本快捷键指南' },
      { keys: 'Escape', desc: '逐层关闭最上层弹窗、抽屉或取消当前选中' },
    ],
  },
  {
    title: '空间工作台导航',
    items: [
      { keys: '⌘ / Ctrl + \\', desc: '展开 / 收起方案资料抽屉与左侧联动栏' },
      { keys: '⌥ / Alt + 1~5', desc: '快速切换 5 大空间模式（场地 / 分区 / 体块 / 风格 / 深化）' },
    ],
  },
  {
    title: '画布与 3D 编辑',
    items: [
      { keys: '⌘ / Ctrl + Z', desc: '场地、分区或 3D 体块工作台撤销上一步编辑' },
      { keys: '⇧ + ⌘ / Ctrl + Z', desc: '分区或 3D 体块工作台重做编辑' },
      { keys: '方向键 / Shift+方向键', desc: '2D 分区或 3D 体块微调位置（0.5 m / 2 m）' },
      { keys: '[ / ]（Shift 15°）', desc: '3D 体块工作台微调选中体块旋转角（±5° / ±15°）' },
      { keys: '⌘ / Ctrl + D', desc: '3D 体块工作台快速复制选中体块' },
      { keys: '1 / 2 / 3', desc: '3D 视口快速切换轴测 / 顶视 / 南立面' },
      { keys: 'T / V', desc: '3D 体块工作台切换「形体变换」与「顶点塑形」' },
      { keys: 'Delete / Backspace', desc: '删除选中的场地顶点、2D 分区或 3D 体块' },
    ],
  },
];

export function ShortcutsDialog() {
  const { shortcutsOpen, setShortcutsOpen } = useWorkspaceUi();

  useEffect(() => {
    if (!shortcutsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShortcutsOpen(false);
      }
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
        <div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl border border-line bg-surface p-4 text-ink shadow-float">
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

          <div className="mt-3 grid gap-3">
            {SHORTCUT_GROUPS.map((group) => (
              <section key={group.title}>
                <div className="mb-1 text-[10.5px] font-semibold tracking-[0.08em] text-faint">
                  {group.title}
                </div>
                <ul className="divide-y divide-line rounded-xl border border-line bg-surface-2/40 px-3">
                  {group.items.map((item) => (
                    <li key={item.keys} className="flex items-center justify-between gap-4 py-1.5 text-xs">
                      <span className="text-muted">{item.desc}</span>
                      <kbd className="shrink-0 rounded-md border border-line-strong bg-surface px-2 py-0.5 font-mono text-[10.5px] font-medium text-ink">
                        {item.keys}
                      </kbd>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
