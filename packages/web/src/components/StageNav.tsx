import { STAGES, countCompleted } from '@archai/core';
import type { StageStatus } from '@archai/core';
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

/** 10 阶段按建筑设计推进逻辑分为三段，便于快速定位。 */
const STAGE_GROUPS: { title: string; keys: readonly string[] }[] = [
  { title: '前期策划', keys: ['site', 'brief', 'cases', 'debate'] },
  { title: '空间与形体', keys: ['zoning', 'massing', 'style'] },
  { title: '推演与深化', keys: ['chain', 'images', 'deepen'] },
];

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
  const nextStage = STAGES.find((s) => done?.[s.key] !== 'done');

  const stageByKey = new Map(STAGES.map((s) => [s.key, s]));
  const assigned = new Set(STAGE_GROUPS.flatMap((g) => g.keys));
  const extraStages = STAGES.filter((s) => !assigned.has(s.key));

  const groups = [
    ...STAGE_GROUPS.map((g) => ({
      title: g.title,
      items: g.keys.map((k) => stageByKey.get(k)).filter((s): s is (typeof STAGES)[number] => Boolean(s)),
    })),
    ...(extraStages.length ? [{ title: '其他阶段', items: extraStages }] : []),
  ];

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
        <a
          href={`#/agent/${projectId}`}
          className="mt-2.5 flex items-center justify-between rounded-[8px] border border-accent/30 bg-accent-soft/70 px-3 py-1.5 text-[11.5px] font-semibold text-accent-strong transition-colors hover:bg-accent hover:text-surface"
        >
          <span>✦ 返回 Agent 主工作台</span>
          <span>→</span>
        </a>
      </div>

      <nav aria-label="设计阶段" className="flex-1 overflow-auto px-2.5 py-4">
        <div className="grid gap-4">
          {groups.map((group) => {
            const groupDone = countCompleted(group.items.map((s) => done?.[s.key] ?? 'pending'));
            return (
              <div key={group.title} className="grid gap-1">
                <div className="flex items-center justify-between px-2 pb-0.5 text-[10px] font-semibold tracking-[0.1em] text-faint">
                  <span>{group.title}</span>
                  <span className="num font-normal">
                    {groupDone}/{group.items.length}
                  </span>
                </div>
                {group.items.map((stage) => {
                  const active = stage.key === current;
                  const status: StageStatus = done?.[stage.key] ?? 'pending';
                  return (
                    <a
                      key={stage.key}
                      href={projectPath(projectId, stage.key)}
                      aria-current={active ? 'page' : undefined}
                      className={`relative grid grid-cols-[24px_minmax(0,1fr)_16px] items-center gap-2 rounded-[8px] px-2 py-1.5 text-[12.5px] transition-colors ${
                        active
                          ? 'bg-accent-soft font-semibold text-accent-strong'
                          : 'text-muted hover:bg-surface-2 hover:text-ink'
                      }`}
                    >
                      {active ? (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r-full bg-accent"
                        />
                      ) : null}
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
        <div
          className="mt-2 h-[5px] overflow-hidden rounded-full bg-neutral-200"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={STAGES.length}
          aria-valuenow={completed}
          aria-valuetext={`${completed} / ${STAGES.length}`}
          aria-label="阶段进度"
        >
          <span
            className="block h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
        {nextStage ? (
          <a
            href={projectPath(projectId, nextStage.key)}
            className="mt-2 block truncate text-[10.5px] text-muted transition-colors hover:text-accent-strong"
          >
            下一步 · {nextStage.index}. {nextStage.label}
          </a>
        ) : (
          <div className="mt-2 text-[10.5px] text-muted">全部阶段已完成</div>
        )}
      </div>
    </aside>
  );
}
