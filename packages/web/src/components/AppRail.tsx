import { navigate, type Route } from '../lib/router.js';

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

const ITEMS: { name: Route['name']; label: string; icon: () => React.ReactElement }[] = [
  { name: 'projects', label: '项目', icon: ProjectsIcon },
  { name: 'agent', label: 'Agent', icon: AgentIcon },
  { name: 'settings', label: '设置', icon: SettingsIcon },
];

/**
 * 左侧主导航轨。
 *
 * 只放「跨项目的全局入口」：项目、Agent、设置。
 * 项目内部的八个阶段属于上下文导航，放在阶段侧栏里，不塞进这条轨道。
 */
export function AppRail({ route }: { route: Route }) {
  const activeName = route.name === 'project' ? 'projects' : route.name;

  return (
    <aside className="sticky top-0 flex h-screen w-14 shrink-0 flex-col items-center gap-2 bg-rail px-2 py-4 text-slate-400 sm:w-[72px] sm:px-2.5">
      <button
        type="button"
        aria-label="回到项目列表"
        onClick={() => navigate({ name: 'projects' })}
        className="mb-4 grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-[#3b82f6] to-[#1d4ed8] text-white shadow-[0_8px_20px_rgba(37,99,235,0.28)]"
      >
        <BrandMark />
      </button>

      {ITEMS.map((item) => {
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
              navigate(
                item.name === 'agent'
                  ? { name: 'agent', projectId: null }
                  : item.name === 'settings'
                    ? { name: 'settings' }
                    : { name: 'projects' },
              )
            }
            className={`grid h-11 w-11 place-items-center rounded-[10px] transition-colors ${
              active
                ? 'bg-accent/20 text-white shadow-[inset_0_0_0_1px_rgba(96,165,250,0.22)]'
                : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
            }`}
          >
            <Icon />
          </button>
        );
      })}

      <div className="flex-1" />
      <div className="grid h-8 w-8 place-items-center rounded-full bg-rail-line text-[11px] font-bold text-slate-300" title="本地用户">
        GA
      </div>
    </aside>
  );
}
