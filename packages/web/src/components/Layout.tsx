import type { ReactNode } from 'react';
import { AppRail } from './AppRail.js';
import { TopBar } from './TopBar.js';
import { useMeta } from '../lib/queries.js';
import type { Route } from '../lib/router.js';

/**
 * 应用骨架：左侧主导航轨 + 主列（顶栏 + 内容）。
 *
 * 为什么把导航轨和顶栏分开：
 *   - 轨道回答「去哪个大区域」，全局稳定；
 *   - 顶栏回答「我在哪个项目、哪个阶段」，跟着路由变；
 *   - 项目内的八阶段再放进项目侧栏，避免三层导航挤在一起。
 */
export function Layout({ route, children }: { route: Route; children: ReactNode }) {
  // 阶段定义只从 /meta 来：前端不内置一份，后端改了这里立刻跟着变。
  const meta = useMeta();

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <AppRail route={route} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar route={route} />
        {meta.error ? (
          <div
            role="alert"
            className="mx-4 mt-4 rounded-[9px] border border-[#fecaca] bg-danger-soft px-3 py-2.5 text-[11.5px] leading-relaxed text-[#991b1b]"
          >
            读不到 /meta：{meta.error instanceof Error ? meta.error.message : String(meta.error)}
            <div className="mt-1 opacity-70">阶段与下拉选项都来自它，缺了界面会整片空白。</div>
          </div>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
    </div>
  );
}
