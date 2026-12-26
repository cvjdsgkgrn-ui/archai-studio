import { useEffect, useRef, useState } from 'react';
import {
  isAgentDrawerOpen,
  subscribeAgentOpenState,
  toggleAgentDrawer,
} from '../lib/agent-stage-prompts.js';
import { navigate, type Route } from '../lib/router.js';
import { hasInsetTitleBar } from '../lib/platform.js';
import { useAuthSession, useLogoutAuth } from '../lib/queries.js';
import { useWorkspaceUi } from './Notifications.js';

/** 品牌标记：一个「剖面里的房子」，与旧的屋顶图标区分开。 */
function BrandMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 19V9l8-5 8 5v10" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M8 19v-6h8v6M4 19h16" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function ProjectsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

function AgentIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="m18 16 .8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8L18 16Z" fill="currentColor" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17 5.6 18.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

const NAV_ITEMS: { name: 'projects' | 'settings'; label: string; icon: () => React.ReactElement }[] = [
  { name: 'projects', label: '项目', icon: ProjectsIcon },
  { name: 'settings', label: '设置', icon: SettingsIcon },
];

/**
 * 左侧主导航轨。
 *
 * 主导航只保留「项目」与「设置」，让建筑工作台成为唯一主界面；
 * Agent 作为独立的右侧浮动弹窗，通过独立按钮（⌘J）随时呼出/收起，不切换页面。
 */
export function AppRail({ route }: { route: Route }) {
  const activeName = route.name === 'project' ? 'projects' : route.name;
  const [agentOpen, setAgentOpen] = useState(isAgentDrawerOpen);

  useEffect(() => subscribeAgentOpenState(setAgentOpen), []);

  return (
    <aside
      className="sticky top-0 flex h-screen w-14 shrink-0 flex-col items-center gap-2 overflow-visible border-r border-line bg-rail px-2 pb-4 text-muted sm:w-[72px] sm:px-2.5"
      // macOS 的 hiddenInset 窗口把红绿灯浮在左上角（约 78×28）。
      // 轨道顶部的品牌按钮正好落在那块，必须让开；浏览器与其它平台没有这层。
      style={{ paddingTop: hasInsetTitleBar ? 44 : 16 }}
    >
      <button
        type="button"
        aria-label="回到项目列表"
        onClick={() => navigate({ name: 'projects' })}
        className="mb-3 grid h-10 w-10 place-items-center rounded-xl bg-ink text-surface shadow-[0_2px_8px_rgba(28,27,24,0.18)] transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97]"
      >
        <BrandMark />
      </button>

      {NAV_ITEMS.map((item) => {
        const active = activeName === item.name;
        const Icon = item.icon;
        return (
          <button
            key={item.name}
            type="button"
            aria-label={item.label}
            aria-current={active ? 'page' : undefined}
            title={item.label}
            onClick={() =>
              navigate(item.name === 'settings' ? { name: 'settings' } : { name: 'projects' })
            }
            className={`group relative flex w-11 flex-col items-center justify-center gap-0.5 rounded-[10px] py-2 transition-all duration-150 sm:w-[54px] ${
              active
                ? 'bg-accent text-surface shadow-sm'
                : 'text-muted hover:bg-accent-soft/80 hover:text-ink'
            }`}
          >
            {active ? (
              <span
                aria-hidden="true"
                className="absolute -left-2 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent sm:-left-2.5"
              />
            ) : null}
            <Icon />
            <span className="hidden text-[9.5px] font-medium leading-none tracking-tight sm:block">
              {item.label}
            </span>
          </button>
        );
      })}

      <div className="flex-1" />

      {/* Agent 独立弹窗呼出按钮，与页面导航彻底分离 */}
      <button
        type="button"
        aria-label="Agent"
        aria-pressed={agentOpen}
        title={agentOpen ? '收起 Agent 侧边弹窗（⌘J）' : '打开 Agent 侧边弹窗（⌘J）'}
        onClick={toggleAgentDrawer}
        className={`group mb-1 flex w-11 flex-col items-center justify-center gap-0.5 rounded-[10px] border py-2 shadow-sm transition-all duration-150 sm:w-[54px] ${
          agentOpen
            ? 'border-accent bg-accent text-surface'
            : 'border-line bg-surface text-accent hover:border-accent hover:bg-accent-soft/70'
        }`}
      >
        <AgentIcon />
        <span className="hidden text-[9.5px] font-medium leading-none tracking-tight sm:block">
          Agent
        </span>
      </button>
      <AccountButton />
    </aside>
  );
}

/**
 * 左下角的个人账户与通行证入口。
 *
 * 与「设置」职责彻底分离：这里只管理身份、登录/注册、激活码、额度与本地资料；
 * 模型接入、外观偏好、数据备份与系统诊断统一收口到「设置」页。
 */
function AccountButton() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const session = useAuthSession();
  const logout = useLogoutAuth();
  const { openAuth, notify } = useWorkspaceUi();

  // 点外面关掉。用 pointerdown 而不是 click：要赶在别的 click 处理之前收起来。
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const auth = session.data;
  const loggedIn = Boolean(auth?.loggedIn);
  const avatarText = auth?.avatarText || 'GA';
  const displayName = auth?.displayName || '本地用户';

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label={loggedIn ? `已登录账户 ${displayName}` : '本地账户'}
        aria-expanded={open}
        aria-haspopup="menu"
        title={loggedIn ? `${displayName}（${auth?.plan || '已登录'}）` : '账户与通行证'}
        onClick={() => setOpen((value) => !value)}
        className={`relative grid h-8 w-8 place-items-center rounded-full border text-[11px] font-bold transition-colors ${
          loggedIn
            ? 'border-accent bg-accent text-surface'
            : 'border-line-strong bg-surface text-muted hover:border-accent hover:text-ink'
        } ${open ? 'ring-2 ring-accent/40' : ''}`}
      >
        {avatarText}
        {loggedIn ? (
          <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-rail bg-success" />
        ) : null}
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="本地账户菜单"
          className="absolute bottom-11 left-1 z-30 w-64 rounded-xl border border-line bg-surface p-3 text-ink shadow-float"
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-bold ${
                loggedIn ? 'bg-accent text-surface' : 'bg-accent-soft text-accent-strong'
              }`}
            >
              {avatarText}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[12.5px] font-semibold">{displayName}</span>
                <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[9.5px] font-medium text-muted">
                  {loggedIn ? auth?.plan || '已登录' : '本机游客'}
                </span>
              </div>
              <div className="truncate text-[10.5px] text-muted">
                {loggedIn ? auth?.email || '已绑定工作台通行证' : '离线本地身份 · 数据仅存本机'}
              </div>
            </div>
          </div>

          <div className="my-2.5 h-px bg-line" />

          <div className="grid gap-1">
            <div className="flex items-center justify-between px-1 py-0.5 text-[11.5px]">
              <span className="text-muted">登录状态</span>
              <span className={loggedIn ? 'font-medium text-success' : 'text-ink'}>
                {loggedIn ? '通行证已登录' : '游客模式'}
              </span>
            </div>
            {auth?.wallet ? (
              <>
                <div className="flex items-center justify-between px-1 py-0.5 text-[11.5px]">
                  <span className="text-muted">可用额度</span>
                  <span className="num font-medium text-ink">{auth.wallet.balance}</span>
                </div>
                <div className="flex items-center justify-between px-1 py-0.5 text-[11.5px]">
                  <span className="text-muted">今日已用</span>
                  <span className="num text-muted">{auth.wallet.dailyUsed}</span>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between px-1 py-0.5 text-[11.5px]">
                <span className="text-muted">云端额度</span>
                <span className="text-faint">登录后可用</span>
              </div>
            )}
          </div>

          <div className="my-2.5 h-px bg-line" />

          <div className="grid gap-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                openAuth(loggedIn ? 'profile' : 'login');
              }}
              className="w-full rounded-lg px-2 py-1.5 text-left text-[12px] font-medium hover:bg-surface-2"
            >
              {loggedIn ? '个人资料与通行证 →' : '登录 / 注册账号 →'}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                openAuth('redeem');
              }}
              className="w-full rounded-lg px-2 py-1.5 text-left text-[12px] hover:bg-surface-2"
            >
              兑换激活码
            </button>
            {!loggedIn ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  openAuth('profile');
                }}
                className="w-full rounded-lg px-2 py-1.5 text-left text-[12px] hover:bg-surface-2"
              >
                修改本地昵称与头像
              </button>
            ) : null}
            {loggedIn ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  logout.mutate(undefined, {
                    onSuccess: () => notify({ tone: 'info', title: '已退出账号登录' }),
                  });
                }}
                className="w-full rounded-lg px-2 py-1.5 text-left text-[12px] text-danger hover:bg-danger-soft"
              >
                退出登录（切回游客）
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
