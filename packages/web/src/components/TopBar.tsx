import { useEffect, useRef, useState } from 'react';
import { STAGES } from '@archai/core';
import { useAuthSession, useHealth, useProject } from '../lib/queries.js';
import { navigate, type Route } from '../lib/router.js';
import { hasInsetTitleBar } from '../lib/platform.js';
import { useWorkspaceUi } from './Notifications.js';

/**
 * 顶栏：面包屑 + 全局搜索(⌘K) + 通知中心 + 账户入口 + 服务状态。
 */
export function TopBar({ route }: { route: Route }) {
  const health = useHealth();
  const session = useAuthSession();
  const project = useProject(route.name === 'project' ? route.projectId : null);
  const {
    notifications,
    unread,
    markAllRead,
    clearNotifications,
    openAuth,
    setPaletteOpen,
    setShortcutsOpen,
  } = useWorkspaceUi();

  const [bellOpen, setBellOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement | null>(null);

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

  const crumbs: { label: string; onClick?: () => void }[] =
    route.name === 'project'
      ? [
          { label: '项目', onClick: () => navigate({ name: 'projects' }) },
          { label: project.data?.name ?? (project.error ? '未找到项目' : '读取中…') },
          ...(stage ? [{ label: stage.label }] : []),
        ]
      : route.name === 'settings'
        ? [{ label: '设置' }]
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

  const auth = session.data;

  return (
    <header
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      className={`sticky top-0 z-20 flex items-center gap-2.5 border-b border-line bg-surface/92 px-4 backdrop-blur sm:px-6 ${
        hasInsetTitleBar ? 'h-[52px] pt-4' : 'h-14 sm:h-[60px]'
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
          className="hidden h-7 items-center gap-2 rounded-full border border-line bg-surface px-2.5 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink md:inline-flex"
        >
          <span>搜索项目 / 阶段</span>
          <kbd className="rounded bg-surface-2 px-1 text-[9.5px] text-faint">⌘K</kbd>
        </button>

        {/* 快捷键帮助 */}
        <button
          type="button"
          onClick={() => setShortcutsOpen(true)}
          aria-label="快捷键说明"
          title="键盘快捷键 (?)"
          className="hidden h-7 w-7 place-items-center rounded-full border border-line bg-surface text-[11px] font-medium text-muted hover:border-line-strong hover:text-ink sm:grid"
        >
          ?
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
            className="relative grid h-7 w-7 place-items-center rounded-full border border-line bg-surface text-[11px] text-muted hover:border-line-strong hover:text-ink"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M15 17H9m9-5a6 6 0 1 0-12 0c0 3.5-1.5 5-1.5 5h15S18 15.5 18 12Z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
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

        {/* 分隔线：工具区与账户/状态区 */}
        <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px bg-line sm:inline-block" />

        {/* 账号状态胶囊 */}
        <button
          type="button"
          onClick={() => openAuth(auth?.loggedIn ? 'profile' : 'login')}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[10.5px] text-ink transition-colors hover:border-accent"
          title={auth?.loggedIn ? `已登录 ${auth.email || auth.displayName}` : '登录账号或切换游客'}
        >
          <span className="grid h-4 w-4 place-items-center rounded-full bg-accent text-[8.5px] font-bold text-surface">
            {auth?.avatarText || 'GA'}
          </span>
          <span className="max-w-20 truncate font-medium">{auth?.loggedIn ? auth.displayName : '登录 / 游客'}</span>
          {auth?.wallet ? (
            <span className="num hidden text-muted sm:inline">· {auth.wallet.balance}</span>
          ) : null}
        </button>

        {/* AI 服务状态胶囊 */}
        <span
          className={`inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[10.5px] ${status.tone}`}
          title={health.error ? String(health.error instanceof Error ? health.error.message : health.error) : status.text}
        >
          <i
            className={`h-1.5 w-1.5 rounded-full ${status.dot} ${
              !health.isPending && !health.error && !health.data?.ai.offline ? 'animate-pulse' : ''
            }`}
          />
          {status.text}
        </span>
        {health.data ? (
          <span className="num hidden text-[10.5px] text-faint sm:inline">v{health.data.version}</span>
        ) : null}
      </div>
    </header>
  );
}
