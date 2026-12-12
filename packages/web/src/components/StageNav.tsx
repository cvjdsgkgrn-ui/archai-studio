import { STAGES, countCompleted } from '@archai/core';
import type { StageStatus } from '@archai/core';
import { DESIGN_TOOLS } from '../lib/design-tools.js';
import { projectPath } from '../lib/router.js';

/** 圆点样式与提示语只由阶段状态决定，不参与任何进度判定。 */
const DOT_CLASS: Record<StageStatus, string> = {
  done: 'bg-success',
  pending: 'bg-line',
  'needs-human': 'bg-warning',
};

const DOT_TITLE: Record<StageStatus, string> = {
  done: '已有产物',
  pending: '还没有产物',
  'needs-human': '待人工',
};

/**
 * 项目阶段侧栏。
 *
 * 阶段定义来自 @archai/core（与后端 /meta 同源），完成状态来自 /overview 的 stages。
 * **前端不自己判断「这一步做完了没有」**：判定口径只在后端的 stageDone 里定义。
 *
 * 细宽度（232px）是刻意的：它只承担导航，不承担内容；
 * 画布要尽可能宽，属性检查器才有位置。
 */
export function StageNav({
  projectId,
  projectName,
  current,
  done,
}: {
  projectId: number;
  projectName: string;
  current: string;
  done: Record<string, StageStatus | undefined> | undefined;
}) {
  const completed = countCompleted(STAGES.map((s) => done?.[s.key] ?? 'pending'));
  const percent = Math.round((completed / STAGES.length) * 100);

  return (
    <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[232px] shrink-0 flex-col border-r border-line bg-surface sm:top-[60px] sm:h-[calc(100vh-60px)] lg:flex">
      <div className="border-b border-line px-4 pb-4 pt-[18px]">
        <div className="eyebrow">当前项目</div>
        <div className="mt-2 flex items-center gap-2.5 rounded-[10px] border border-line bg-surface-2 p-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] bg-accent-soft text-accent">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 20V7l8-4 8 4v13M8 20v-6h8v6M4 20h16"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12.5px] font-semibold">{projectName}</span>
            <span className="mt-0.5 block text-[10px] text-muted">
              P–{String(projectId).padStart(2, '0')} · 本地项目
            </span>
          </span>
        </div>
      </div>

      <nav aria-label="设计阶段" className="flex-1 overflow-auto px-2.5 py-[18px]">
        <div className="eyebrow px-2">设计流程</div>
        <div className="mt-2.5 grid gap-1">
          {STAGES.map((stage) => {
            const active = stage.key === current;
            const status: StageStatus = done?.[stage.key] ?? 'pending';
            return (
              <a
                key={stage.key}
                href={projectPath(projectId, stage.key)}
                aria-current={active ? 'page' : undefined}
                className={`grid grid-cols-[24px_minmax(0,1fr)_16px] items-center gap-2 rounded-[8px] px-2 py-2 text-[12.5px] transition-colors ${
                  active
                    ? 'bg-accent-soft font-semibold text-accent-strong'
                    : 'text-muted hover:bg-surface-2 hover:text-ink'
                }`}
              >
                <span className={`num text-[10.5px] ${active ? 'text-accent' : 'text-faint'}`}>
                  {stage.index}
                </span>
                <span className="truncate font-medium">{stage.label}</span>
                <span
                  className={`h-[7px] w-[7px] justify-self-center rounded-full ${DOT_CLASS[status]}`}
                  title={DOT_TITLE[status]}
                />
              </a>
            );
          })}
        </div>

        <div className="eyebrow mt-5 px-2">设计工具</div>
        <div className="mt-2.5 grid gap-1">
          {DESIGN_TOOLS.map((tool) => {
            const active = tool.key === current;
            return (
              <a
                key={tool.key}
                href={projectPath(projectId, tool.key)}
                aria-current={active ? 'page' : undefined}
                className={`grid grid-cols-[24px_minmax(0,1fr)_16px] items-center gap-2 rounded-[8px] px-2 py-2 text-[12.5px] transition-colors ${
                  active
                    ? 'bg-accent-soft font-semibold text-accent-strong'
                    : 'text-muted hover:bg-surface-2 hover:text-ink'
                }`}
              >
                <span
                  className={`grid h-4 w-4 place-items-center ${active ? 'text-accent' : 'text-faint'}`}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M4 9l8-5 8 5-8 5-8-5Zm0 6l8 5 8-5M4 9v6m16-6v6"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="truncate font-medium">{tool.label}</span>
                <span
                  className="h-[7px] w-[7px] justify-self-center rounded-full bg-line"
                  title="项目级画布"
                />
              </a>
            );
          })}
        </div>
      </nav>

      <div className="border-t border-line px-4 py-3.5">
        <div className="flex items-center justify-between text-[10.5px] text-muted">
          <span>阶段进度</span>
          <span className="num">
            {completed} / {STAGES.length}
          </span>
        </div>
        <div className="mt-2 h-[5px] overflow-hidden rounded-full bg-[#eef2f6]">
          <span
            className="block h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    </aside>
  );
}
