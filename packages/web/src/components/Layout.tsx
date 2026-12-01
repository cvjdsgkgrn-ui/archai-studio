import type { ReactNode } from 'react';
import { useHealth, useMeta } from '../lib/queries.js';
import { navigate, type Route } from '../lib/router.js';

/** 顶栏：品牌、全局入口、服务状态。 */
function TopBar({ route }: { route: Route }) {
  const health = useHealth();
  const active = (name: Route['name']) => (route.name === name ? 'text-neutral-900' : 'text-neutral-500');

  const status = health.isPending
    ? { text: '连接中…', tone: 'bg-neutral-300' }
    : health.error
      ? { text: '未连接', tone: 'bg-red-500' }
      : { text: health.data?.ai.offline ? '离线模式' : '已连接', tone: 'bg-emerald-500' };

  return (
    <header className="sticky top-0 z-10 flex h-12 items-center gap-4 border-b border-neutral-200 bg-white/95 px-4 backdrop-blur">
      <button
        type="button"
        onClick={() => navigate({ name: 'projects' })}
        className="text-sm font-semibold tracking-tight text-neutral-900"
      >
        ArchAI Studio
      </button>
      <nav className="flex items-center gap-3 text-sm">
        <button type="button" onClick={() => navigate({ name: 'projects' })} className={`hover:text-neutral-900 ${active('projects')}`}>
          项目
        </button>
        <button type="button" onClick={() => navigate({ name: 'agent', projectId: null })} className={`hover:text-neutral-900 ${active('agent')}`}>
          Agent
        </button>
        <button type="button" onClick={() => navigate({ name: 'settings' })} className={`hover:text-neutral-900 ${active('settings')}`}>
          设置
        </button>
      </nav>
      <div className="ml-auto flex items-center gap-2 text-xs text-neutral-500">
        <span className={`inline-block h-1.5 w-1.5 rounded-full ${status.tone}`} />
        <span>{status.text}</span>
        {health.data ? <span className="opacity-50">v{health.data.version}</span> : null}
      </div>
    </header>
  );
}

export function Layout({ route, children }: { route: Route; children: ReactNode }) {
  // 阶段定义只从 /meta 来：前端不内置一份，后端改了这里立刻跟着变。
  const meta = useMeta();

  return (
    <div className="flex min-h-screen flex-col bg-neutral-50 text-neutral-900">
      <TopBar route={route} />
      <div className="flex flex-1 flex-col">
        {meta.error ? (
          <div className="m-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
            读不到 /meta：{meta.error instanceof Error ? meta.error.message : String(meta.error)}
            <div className="mt-1 opacity-70">阶段与下拉选项都来自它，缺了界面会整片空白。</div>
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}
