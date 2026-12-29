import { useEffect, useRef, useState } from 'react';
import {
  isAgentDrawerOpen,
  subscribeAgentOpenState,
  toggleAgentDrawer,
} from '../lib/agent-stage-prompts.js';
import { navigate, type Route } from '../lib/router.js';
import { hasInsetTitleBar } from '../lib/platform.js';
import { useAuthSession, useLogoutAuth } from '../lib/queries.js';
import { ModalPortal } from './ModalPortal.js';
import { useWorkspaceUi } from './Notifications.js';

/** 品牌标记：将字母 A 异化为悬挑屋顶与拱门入口的现代建筑立面，与桌面端 App 图标保持一致。 */
function BrandMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {/* 悬挑斜屋顶与右侧主体斜柱 */}
      <path
        d="M4.5 9.2 12 4.5 19.5 19.5h-4.2l-1.5-3.4"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 左侧斜墙与底部拱门洞口 */}
      <path
        d="M9.6 8.2 5.2 19.5h4.1v-3.2a2.7 2.7 0 0 1 5.4 0v3.2"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 中部横梁构成 A 字横杠 */}
      <path d="M8.5 13h7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function ProjectsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="4" width="7" height="7" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
      <rect x="13.5" y="4" width="7" height="7" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
      <rect x="3.5" y="13.5" width="7" height="6.5" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
      <rect x="13.5" y="13.5" width="7" height="6.5" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function AgentIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="m12 3.2 1.85 5.15L19 10.2l-5.15 1.85L12 17.2l-1.85-5.15L5 10.2l5.15-1.85L12 3.2Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="m18.2 15.6.75 2.05L21 18.4l-2.05.75-.75 2.05-.75-2.05L15.4 18.4l2.05-.75.75-2.05Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** 齿轮设置图标（替换旧版类似“小太阳”的放射线图标）。 */
function SettingsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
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
  const [menuPos, setMenuPos] = useState<{ left: number; bottom: number }>({ left: 12, bottom: 56 });
  const box = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const session = useAuthSession();
  const logout = useLogoutAuth();
  const { openAuth, notify } = useWorkspaceUi();

  // 打开时按头像按钮实时定位，并通过 ModalPortal 挂载到 document.body，
  // 彻底脱离左侧 sticky 轨道的层叠上下文，避免被主页面或顶栏遮挡。
  useEffect(() => {
    if (!open) return;
    const updatePos = () => {
      const rect = box.current?.getBoundingClientRect();
      if (rect && (rect.width > 0 || rect.height > 0)) {
        setMenuPos({
          left: Math.max(8, Math.round(rect.left)),
          bottom: Math.max(12, Math.round(window.innerHeight - rect.top + 8)),
        });
      }
    };
    updatePos();
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', updatePos);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', updatePos);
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
        <ModalPortal>
          <div
            ref={menuRef}
            role="menu"
            aria-label="本地账户菜单"
            style={{ left: menuPos.left, bottom: menuPos.bottom }}
            className="fixed z-[80] w-64 rounded-xl border border-line bg-surface p-3 text-ink shadow-float"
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
        </ModalPortal>
      ) : null}
    </div>
  );
}
