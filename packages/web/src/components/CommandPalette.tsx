// 全局命令面板（⌘K / Ctrl+K）：跨项目检索、10 阶段直达、常用全局操作。
import { STAGES } from '@archai/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { useProjects, useSettings } from '../lib/queries.js';
import { lastStage, navigate, type Route } from '../lib/router.js';
import { applyTheme, type Theme } from '../lib/theme.js';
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
  const projects = useProjects(true);
  const settings = useSettings();
  const qc = useQueryClient();

  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!paletteOpen) return;
    setQuery('');
    setCursor(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [paletteOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const out: CommandItem[] = [];
    const currentTheme = (settings.data?.ui?.theme as Theme) || 'light';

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
      out.push({
        id: 'project-agent',
        group: '当前项目阶段',
        label: '在 Agent 工作台打开此项目',
        hint: '完整对话与工具轨迹',
        run: () => navigate({ name: 'agent', projectId: route.projectId }),
      });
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
        id: 'nav-agent',
        group: '快捷导航与操作',
        label: '打开 Agent 工作台',
        hint: 'Tool-Use Agent',
        run: () => navigate({ name: 'agent', projectId: route.name === 'project' ? route.projectId : null }),
      },
      {
        id: 'nav-settings',
        group: '快捷导航与操作',
        label: '打开系统设置与备份',
        hint: 'Settings',
        run: () => navigate({ name: 'settings' }),
      },
      {
        id: 'act-auth',
        group: '快捷导航与操作',
        label: '登录 / 注册 / 切换工作台账号',
        hint: 'Auth',
        run: () => openAuth('login'),
      },
      {
        id: 'act-theme',
        group: '快捷导航与操作',
        label: `切换外观主题（当前：${currentTheme === 'dark' ? '深色' : '米黄纸面'}）`,
        hint: 'Light / Dark',
        run: async () => {
          const next: Theme = currentTheme === 'dark' ? 'light' : 'dark';
          applyTheme(next);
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
        id: 'act-shortcuts',
        group: '快捷导航与操作',
        label: '查看键盘快捷键指南',
        hint: '?',
        run: () => setShortcutsOpen(true),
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
  }, [route, projects.data, settings.data?.ui?.theme, query, openAuth, setShortcutsOpen, notify, qc]);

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
    <div
      role="dialog"
      aria-modal="true"
      aria-label="全局命令面板"
      className="fixed inset-0 z-50 flex items-start justify-center bg-ink/40 px-4 pt-[12vh] backdrop-blur-[2px]"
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

        <ul className="max-h-80 overflow-auto p-1.5">
          {items.length ? (
            items.map((item, idx) => {
              const active = idx === cursor;
              return (
                <li key={item.id}>
                  <button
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
                    <span className={`shrink-0 text-[10px] ${active ? 'text-surface/80' : 'text-faint'}`}>
                      {item.group}
                    </span>
                  </button>
                </li>
              );
            })
          ) : (
            <li className="px-3 py-8 text-center text-xs text-faint">没有匹配「{query}」的项目或命令</li>
          )}
        </ul>
      </div>
    </div>
  );
}
