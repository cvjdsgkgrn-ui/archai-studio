import { useEffect, useRef, useState } from 'react';
import { STAGES } from '@archai/core';
import { api } from '../lib/api.js';
import { useHealth, useProject } from '../lib/queries.js';
import { navigate, SETTINGS_SECTION_META, type Route } from '../lib/router.js';
import { hasInsetTitleBar } from '../lib/platform.js';
import { applyTheme } from '../lib/theme.js';
import {
  isAgentDrawerOpen,
  subscribeAgentOpenState,
  toggleAgentDrawer,
} from '../lib/agent-stage-prompts.js';
import {
  isMemoDrawerOpen,
  subscribeMemoOpenState,
  toggleMemoDrawer,
} from '../lib/memo-drawer.js';
import { IconBell, IconKeyboard, IconSearch, IconSparkles } from './Icons.js';
import { useWorkspaceUi } from './Notifications.js';

function SunIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M12 2.5v2.5M12 19v2.5M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M2.5 12H5M19 12h2.5M4.93 19.07l1.77-1.77M17.3 6.7l1.77-1.77"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * 顶栏：面包屑 + 全局搜索(⌘K) + 快捷键(?) + 通知中心 + 服务状态。
 * 个人账号与通行证入口统一收口在左侧主导航轨左下角头像，避免顶栏重复。
 */
export function TopBar({ route }: { route: Route }) {
  const health = useHealth();
  const project = useProject(route.name === 'project' ? route.projectId : null);
  const {
    notifications,
    unread,
    markAllRead,
    clearNotifications,
    setPaletteOpen,
    setShortcutsOpen,
  } = useWorkspaceUi();

  const [bellOpen, setBellOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(isAgentDrawerOpen);
  const [memoOpen, setMemoOpen] = useState(isMemoDrawerOpen);
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark',
  );
  const bellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => subscribeAgentOpenState(setAgentOpen), []);
  useEffect(() => subscribeMemoOpenState(setMemoOpen), []);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => setIsDark(document.documentElement.dataset.theme === 'dark');
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  const toggleTheme = () => {
    const next = isDark ? 'light' : 'dark';
    applyTheme(next);
    setIsDark(next === 'dark');
    void api.put('/settings', { ui: { theme: next } }).catch(() => {});
  };

  useEffect(() => {
    if (!bellOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!bellRef.current?.contains(e.target as Node)) setBellOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBellOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [bellOpen]);

  const stage = route.name === 'project' ? STAGES.find((s) => s.key === route.stage) : undefined;
  const settingsMeta = route.name === 'settings' ? SETTINGS_SECTION_META[route.section ?? 'ai'] : undefined;

  const crumbs: { label: string; onClick?: () => void }[] =
    route.name === 'project'
      ? [
          { label: '项目', onClick: () => navigate({ name: 'projects' }) },
          { label: project.data?.name ?? (project.error ? '未找到项目' : '读取中…') },
          ...(stage ? [{ label: stage.label }] : []),
        ]
      : route.name === 'settings'
        ? [
            { label: '设置', onClick: () => navigate({ name: 'settings', section: 'ai' }) },
            ...(settingsMeta ? [{ label: settingsMeta.label }] : []),
          ]
        : route.name === 'agent'
          ? [{ label: 'Agent' }]
          : [{ label: '项目索引' }];

  const status = health.isPending
    ? { text: '连接中…', dot: 'bg-faint', tone: 'text-muted' }
    : health.error
      ? { text: '未连接', dot: 'bg-danger', tone: 'text-danger' }
      : health.data?.ai.offline
        ? { text: '离线模式', dot: 'bg-warning', tone: 'text-warning' }
        : { text: '本地服务已连接', dot: 'bg-success', tone: 'text-muted' };

  return (
    <header
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      className={`sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-surface/92 px-3.5 backdrop-blur sm:px-5 ${
        hasInsetTitleBar ? 'h-[46px] pt-3' : 'h-11'
      }`}
    >
      <nav
        aria-label="面包屑"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className="flex min-w-0 items-center gap-2 text-[11.5px] text-muted"
      >
        {crumbs.map((c, i) => (
          <span key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-2">
            {i > 0 ? <span className="text-line-strong">/</span> : null}
            {c.onClick ? (
              <button type="button" onClick={c.onClick} className="truncate hover:text-ink">
                {c.label}
              </button>
            ) : (
              <span className={`truncate ${i === crumbs.length - 1 ? 'font-semibold text-ink' : ''}`}>{c.label}</span>
            )}
          </span>
        ))}
      </nav>

      <div data-tauri-drag-region className="min-w-4 flex-1 self-stretch" />

      <div
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className="flex shrink-0 items-center gap-1.5"
      >
        {/* 全局命令面板入口 */}
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          aria-label="打开命令面板"
          title="命令面板与全局搜索 (⌘K)"
          className="hidden h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink md:inline-flex"
        >
          <IconSearch size={12} className="text-faint" />
          <span>搜索</span>
          <kbd className="rounded bg-surface-2 px-1 text-[9.5px] text-faint">⌘K</kbd>
        </button>

        {/* 备忘录（仅项目工作台内显示，取代右下角悬浮球） */}
        {route.name === 'project' ? (
          <button
            type="button"
            aria-label="打开备忘录"
            aria-pressed={memoOpen}
            title="项目备忘录（⌘↵）"
            onClick={toggleMemoDrawer}
            className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
              memoOpen
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink'
            }`}
          >
            <span>备忘录</span>
          </button>
        ) : null}

        {/* Agent 助手入口（取代右下角悬浮球） */}
        {route.name !== 'agent' ? (
          <button
            type="button"
            aria-label="打开 Agent 弹窗"
            aria-pressed={agentOpen}
            title="Agent 助手（⌘J）"
            onClick={toggleAgentDrawer}
            className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
              agentOpen
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-accent/35 bg-surface text-ink hover:border-accent hover:text-accent'
            }`}
          >
            <IconSparkles size={12} className="text-accent" />
            <span>Agent</span>
          </button>
        ) : null}

        {/* 一键切换浅色 / 深色模式 */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? '切换到浅色模式' : '切换到深色模式'}
          title={isDark ? '切换到浅色（米黄纸面）' : '切换到深色（暗色 HUD）'}
          className="grid h-7 w-7 place-items-center rounded-full border border-line bg-surface text-muted transition-colors hover:border-line-strong hover:text-ink"
        >
          {isDark ? <SunIcon /> : <MoonIcon />}
        </button>

        {/* 快捷键帮助 */}
        <button
          type="button"
          onClick={() => setShortcutsOpen(true)}
          aria-label="快捷键说明"
          title="键盘快捷键 (?)"
          className="hidden h-7 w-7 place-items-center rounded-full border border-line bg-surface text-muted hover:border-line-strong hover:text-ink sm:grid"
        >
          <IconKeyboard size={13} />
        </button>

        {/* 通知中心 */}
        <div ref={bellRef} className="relative">
          <button
            type="button"
            aria-label="通知中心"
            title="操作动态与通知"
            onClick={() => {
              const next = !bellOpen;
              setBellOpen(next);
              if (next) markAllRead();
            }}
            className="relative grid h-7 w-7 place-items-center rounded-full border border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
          >
            <IconBell size={13} />
            {unread > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-danger" />
            ) : null}
          </button>

          {bellOpen ? (
            <div className="absolute right-0 top-9 z-30 w-72 rounded-xl border border-line bg-surface p-3 text-ink shadow-float">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>工作台动态</span>
                {notifications.length ? (
                  <button
                    type="button"
                    onClick={clearNotifications}
                    className="text-[10.5px] font-normal text-muted hover:text-ink"
                  >
                    清空
                  </button>
                ) : null}
              </div>
              <div className="mt-2 max-h-60 overflow-auto">
                {notifications.length ? (
                  <ul className="divide-y divide-line">
                    {notifications.map((n) => (
                      <li key={n.id} className="py-2 text-[11.5px]">
                        <div className="font-medium text-ink">{n.title}</div>
                        {n.detail ? <div className="mt-0.5 text-[10.5px] text-muted">{n.detail}</div> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="py-6 text-center text-[11px] text-faint">暂无最近动态</p>
                )}
              </div>
            </div>
          ) : null}
        </div>

        {/* 分隔线：工具区与运行状态区 */}
        <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px bg-line sm:inline-block" />

        {/* AI 服务状态胶囊：点击直达设置对应分类 */}
        <button
          type="button"
          onClick={() => navigate({ name: 'settings', section: health.error ? 'system' : 'ai' })}
          className={`inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[10.5px] transition-colors hover:border-line-strong ${status.tone}`}
          title={
            health.error
              ? `${String(health.error instanceof Error ? health.error.message : health.error)}（点击查看系统诊断）`
              : `${status.text}（点击前往 AI 与模型设置）`
          }
        >
          <i
            className={`h-1.5 w-1.5 rounded-full ${status.dot} ${
              !health.isPending && !health.error && !health.data?.ai.offline ? 'animate-pulse' : ''
            }`}
          />
          {status.text}
        </button>
        {health.data ? (
          <span className="num hidden text-[10.5px] text-faint sm:inline">v{health.data.version}</span>
        ) : null}
      </div>
    </header>
  );
}
