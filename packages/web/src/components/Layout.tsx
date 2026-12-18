import type { ReactNode } from 'react';
import { AgentDrawer } from './AgentDrawer.js';
import { AppRail } from './AppRail.js';
import { MemoDrawer } from './MemoDrawer.js';
import { TopBar } from './TopBar.js';
import { useMeta, useSettings } from '../lib/queries.js';
import type { Route } from '../lib/router.js';

/**
 * 应用骨架：左侧主导航轨 + 主列（顶栏 + 内容）。
 *
 * 读取设置里的 showGrid 与 density，保证界面开关真实生效。
 */
export function Layout({ route, children }: { route: Route; children: ReactNode }) {
  const meta = useMeta();
  const settings = useSettings();

  const projectId =
    route.name === 'project' || route.name === 'agent' ? route.projectId : null;
  const showGrid = settings.data?.ui?.showGrid !== false;
  const density = settings.data?.ui?.density === 'compact' ? 'compact' : 'comfortable';

  return (
    <div
      data-density={density}
      className="flex min-h-screen bg-canvas text-ink"
      style={
        showGrid
          ? {
              backgroundImage:
                'linear-gradient(to right, rgba(28,27,24,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(28,27,24,0.045) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }
          : undefined
      }
    >
      <AppRail route={route} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar route={route} />
        {meta.error ? (
          <div
            role="alert"
            className="mx-4 mt-4 rounded-[9px] border border-danger-soft bg-danger-soft px-3 py-2.5 text-[11.5px] leading-relaxed text-danger"
          >
            读不到 /meta：{meta.error instanceof Error ? meta.error.message : String(meta.error)}
            <div className="mt-1 opacity-70">阶段与下拉选项都来自它，缺了界面会整片空白。</div>
          </div>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        {route.name === 'project' ? (
          <AgentDrawer key={`agent-${projectId ?? 'none'}`} projectId={projectId} stage={route.stage} />
        ) : null}
        <MemoDrawer key={projectId ?? 'none'} projectId={projectId} />
      </div>
    </div>
  );
}
