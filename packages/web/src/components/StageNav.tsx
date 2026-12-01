import { STAGES } from '@archai/core';
import { projectPath } from '../lib/router.js';

/**
 * 八阶段导航。
 *
 * 阶段定义来自 @archai/core（与后端 /meta 同源），完成状态来自 /overview 的 stages。
 * **前端不自己判断「这一步做完了没有」**：判定口径只在后端的 stageDone 里定义。
 */
export function StageNav({
  projectId,
  current,
  done,
}: {
  projectId: number;
  current: string;
  done: Record<string, boolean> | undefined;
}) {
  return (
    <nav className="flex w-44 shrink-0 flex-col gap-0.5 border-r border-neutral-200 bg-white px-2 py-3">
      {STAGES.map((stage) => {
        const active = stage.key === current;
        const complete = Boolean(done?.[stage.key]);
        return (
          <a
            key={stage.key}
            href={projectPath(projectId, stage.key)}
            className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors ${
              active ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            <span className={`w-4 shrink-0 text-center text-[10px] tabular-nums ${active ? 'opacity-70' : 'opacity-40'}`}>
              {stage.index}
            </span>
            <span className="truncate">{stage.label}</span>
            {complete ? (
              <span className={`ml-auto text-[10px] ${active ? 'opacity-80' : 'text-emerald-600'}`}>✓</span>
            ) : null}
          </a>
        );
      })}
    </nav>
  );
}
