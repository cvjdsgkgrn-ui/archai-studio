// 全局命令面板（⌘K / Ctrl+K）：跨项目检索、10 阶段直达、工作台协同与外观快捷操作。
import { STAGES } from '@archai/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toggleAgentDrawer } from '../lib/agent-stage-prompts.js';
import { api } from '../lib/api.js';
import { toggleMemoDrawer } from '../lib/memo-drawer.js';
import { useProjects, useSettings } from '../lib/queries.js';
import { lastStage, navigate, type Route } from '../lib/router.js';
import { applyUiPreferences, type Theme } from '../lib/theme.js';
import { toggleMaterialDrawer } from '../lib/workspace-drawer.js';
import { ModalPortal } from './ModalPortal.js';
import { useWorkspaceUi } from './Notifications.js';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette({ route }: { route: Route }) {
  const { paletteOpen, setPaletteOpen, openAuth, setShortcutsOpen, notify } = useWorkspaceUi();
  const projects = useProjects(true, paletteOpen);
  const settings = useSettings();
  const qc = useQueryClient();

  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (!paletteOpen) return;
    setQuery('');
    setCursor(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [paletteOpen]);

  useEffect(() => {
    if (!paletteOpen) return;
    itemRefs.current[cursor]?.scrollIntoView?.({ block: 'nearest' });
  }, [paletteOpen, cursor]);

  const items = useMemo<CommandItem[]>(() => {
    const out: CommandItem[] = [];
    const currentUi = settings.data?.ui;
    const currentTheme = (currentUi?.theme as Theme) || 'light';
    const currentGrid = currentUi?.showGrid !== false;
    const currentDensity = currentUi?.density === 'compact' ? 'compact' : 'comfortable';

    if (route.name === 'project') {
      for (const s of STAGES) {
        out.push({
          id: `stage-${s.key}`,
          group: '当前项目阶段',
          label: `${s.index}. ${s.label}`,
          hint: s.description,
          run: () => navigate({ name: 'project', projectId: route.projectId, stage: s.key }),
        });
      }
      out.push(
        {
          id: 'toggle-material-drawer',
          group: '快捷导航与操作',
          label: '切换方案资料抽屉 / 左侧联动栏',
          hint: '⌘\\',
          run: () => toggleMaterialDrawer(),
        },
        {
          id: 'toggle-memo-drawer',
          group: '快捷导航与操作',
          label: '打开 / 收起项目备忘录',
          hint: '⌘↵',
          run: () => toggleMemoDrawer(),
        },
      );
    }

    out.push(
      {
        id: 'nav-projects',
        group: '快捷导航与操作',
        label: '回到项目索引',
        hint: 'Projects',
        run: () => navigate({ name: 'projects' }),
      },
      {
        id: 'toggle-agent-popup',
        group: '快捷导航与操作',
        label: '打开 / 收起 Agent 弹窗',
        hint: '⌘J',
        run: () => toggleAgentDrawer(),
      },
      {
        id: 'act-theme',
        group: '快捷导航与操作',
        label: `切换外观主题（当前：${currentTheme === 'dark' ? '深色' : currentTheme === 'auto' ? '跟随系统' : '米黄纸面'}）`,
        hint: 'Light / Dark',
        run: async () => {
          const next: Theme = currentTheme === 'dark' ? 'light' : 'dark';
          applyUiPreferences({ ...currentUi, theme: next });
          try {
            await api.put('/settings', { ui: { theme: next } });
            await qc.invalidateQueries({ queryKey: ['settings'] });
            notify({ tone: 'ok', title: `已切换至${next === 'dark' ? '深色 HUD' : '米黄纸面'}主题` });
          } catch {
            /* 本地已切换样式 */
          }
        },
      },
      {
        id: 'act-grid',
        group: '快捷导航与操作',
        label: `切换画布背景网格（当前：${currentGrid ? '显示' : '隐藏'}）`,
        hint: 'Grid',
        run: async () => {
          const next = !currentGrid;
          applyUiPreferences({ ...currentUi, showGrid: next });
          try {
            await api.put('/settings', { ui: { showGrid: next } });
            await qc.invalidateQueries({ queryKey: ['settings'] });
            notify({ tone: 'ok', title: next ? '已显示画布背景网格' : '已隐藏画布背景网格' });
          } catch {
            /* 本地已切换样式 */
          }
        },
      },
      {
        id: 'act-density',
        group: '快捷导航与操作',
        label: `切换界面密度（当前：${currentDensity === 'compact' ? '紧凑' : '舒适'}）`,
        hint: 'Density',
        run: async () => {
          const next = currentDensity === 'compact' ? 'comfortable' : 'compact';
          applyUiPreferences({ ...currentUi, density: next });
          try {
            await api.put('/settings', { ui: { density: next } });
            await qc.invalidateQueries({ queryKey: ['settings'] });
            notify({ tone: 'ok', title: `已切换至${next === 'compact' ? '紧凑' : '舒适'}密度` });
          } catch {
            /* 本地已切换样式 */
          }
        },
      },
      {
        id: 'act-auth',
        group: '快捷导航与操作',
        label: '登录 / 注册 / 切换工作台账号',
        hint: 'Auth',
        run: () => openAuth('login'),
      },
      {
        id: 'act-shortcuts',
        group: '快捷导航与操作',
        label: '查看键盘快捷键指南',
        hint: '?',
        run: () => setShortcutsOpen(true),
      },
      {
        id: 'nav-settings-ai',
        group: '设置',
        label: '设置 · AI 与模型',
        hint: '出口、模型参数与本机网关',
        run: () => navigate({ name: 'settings', section: 'ai' }),
      },
      {
        id: 'nav-settings-appearance',
        group: '设置',
        label: '设置 · 外观与界面',
        hint: '主题、密度、底图与布局重置',
        run: () => navigate({ name: 'settings', section: 'appearance' }),
      },
      {
        id: 'nav-settings-data',
        group: '设置',
        label: '设置 · 数据与备份',
        hint: '整库备份、校验与安全还原',
        run: () => navigate({ name: 'settings', section: 'data' }),
      },
      {
        id: 'nav-settings-system',
        group: '设置',
        label: '设置 · 系统与关于',
        hint: '运行状态、诊断与更新检查',
        run: () => navigate({ name: 'settings', section: 'system' }),
      },
      {
        id: 'nav-settings-worker',
        group: '设置',
        label: '深化回校容差与 Windows Worker 设置',
        hint: '连通探测、令牌与容差',
        run: () => navigate({ name: 'settings', section: 'system' }),
      },
    );

    for (const p of projects.data ?? []) {
      out.push({
        id: `proj-${p.id}`,
        group: '打开项目',
        label: p.name,
        hint: p.archived ? '已归档' : p.site?.slice(0, 28) || `P-${String(p.id).padStart(2, '0')}`,
        run: () => navigate({ name: 'project', projectId: p.id, stage: lastStage(p.id) }),
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return out;
    return out.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.hint ?? '').toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q),
    );
  }, [route, projects.data, settings.data?.ui, query, openAuth, setShortcutsOpen, notify, qc]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  if (!paletteOpen) return null;

  const exec = (item: CommandItem | undefined) => {
    if (!item) return;
    setPaletteOpen(false);
    item.run();
  };

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="全局命令面板"
        className="fixed inset-0 z-[100] flex items-start justify-center bg-ink/40 px-4 pt-[12vh] backdrop-blur-[2px]"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setPaletteOpen(false);
        }}
      >
        <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-surface shadow-float">
          <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
            <span className="text-xs font-semibold text-muted">⌘K</span>
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setPaletteOpen(false);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setCursor((c) => (items.length ? (c + 1) % items.length : 0));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setCursor((c) => (items.length ? (c - 1 + items.length) % items.length : 0));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  exec(items[cursor]);
                }
              }}
              placeholder="搜索项目、切换 1-10 阶段或输入命令…"
              className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-faint"
            />
            <button
              type="button"
              onClick={() => setPaletteOpen(false)}
              className="rounded border border-line px-1.5 py-0.5 text-[10px] text-faint hover:text-ink"
            >
              ESC
            </button>
          </div>

          <div className="max-h-80 overflow-auto p-2">
            {items.length ? (
              (() => {
                const groups: { title: string; entries: { item: CommandItem; idx: number }[] }[] = [];
                const map = new Map<string, { title: string; entries: { item: CommandItem; idx: number }[] }>();
                items.forEach((item, idx) => {
                  let g = map.get(item.group);
                  if (!g) {
                    g = { title: item.group, entries: [] };
                    map.set(item.group, g);
                    groups.push(g);
                  }
                  g.entries.push({ item, idx });
                });
                return (
                  <div className="grid gap-2.5">
                    {groups.map((g) => (
                      <div key={g.title}>
                        <div className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.1em] text-faint">
                          {g.title}
                        </div>
                        <ul className="grid gap-0.5">
                          {g.entries.map(({ item, idx }) => {
                            const active = idx === cursor;
                            return (
                              <li key={item.id}>
                                <button
                                  ref={(el) => {
                                    itemRefs.current[idx] = el;
                                  }}
                                  type="button"
                                  onMouseEnter={() => setCursor(idx)}
                                  onClick={() => exec(item)}
                                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                                    active ? 'bg-accent text-surface' : 'text-ink hover:bg-surface-2'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="truncate font-medium">{item.label}</div>
                                    {item.hint ? (
                                      <div className={`truncate text-[10.5px] ${active ? 'text-surface/75' : 'text-muted'}`}>
                                        {item.hint}
                                      </div>
                                    ) : null}
                                  </div>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                );
              })()
            ) : (
              <div className="px-3 py-8 text-center text-xs text-faint">没有匹配「{query}」的项目或命令</div>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
