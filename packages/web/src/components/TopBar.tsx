import { STAGES } from '@archai/core';
import { useHealth, useProject } from '../lib/queries.js';
import { navigate, type Route } from '../lib/router.js';

/**
 * 顶栏：面包屑 + 服务状态。
 *
 * 导航入口已经收进左侧轨道，顶栏不再重复放「项目 / Agent / 设置」三个按钮，
 * 只回答两个问题：我在哪、服务连上没有。
 */
export function TopBar({ route }: { route: Route }) {
  const health = useHealth();
  // 只有项目路由需要项目名。与 ProjectView 共用同一条 query，不会多发一次请求。
  const project = useProject(route.name === 'project' ? route.projectId : null);

  const stage = route.name === 'project' ? STAGES.find((s) => s.key === route.stage) : undefined;

  const crumbs: { label: string; onClick?: () => void }[] =
    route.name === 'project'
      ? [
          { label: '项目', onClick: () => navigate({ name: 'projects' }) },
          { label: project.data?.name ?? '读取中…' },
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
        ? { text: '离线模式', dot: 'bg-warning', tone: 'text-[#92400e]' }
        : { text: '本地服务已连接', dot: 'bg-success', tone: 'text-muted' };

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-surface/92 px-4 backdrop-blur sm:h-[60px] sm:px-6">
      <nav aria-label="面包屑" className="flex min-w-0 items-center gap-2 text-[11.5px] text-muted">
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

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <span
          className={`inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[10.5px] ${status.tone}`}
          title={health.error ? String(health.error instanceof Error ? health.error.message : health.error) : status.text}
        >
          <i className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
          {status.text}
        </span>
        {health.data ? <span className="hidden text-[10.5px] text-faint sm:inline">v{health.data.version}</span> : null}
      </div>
    </header>
  );
}
