import { STAGES, countCompleted } from '@archai/core';
import type { StageStatus } from '@archai/core';
import { projectPath } from '../lib/router.js';
import {
  resolveStageLayers,
  SPINE_STAGE_KEYS,
  STAGE_COUNT_KEY,
} from '../lib/stage-groups.js';
import type { StageStaleInfo } from '../lib/types.js';
import { StageIcon } from './Icons.js';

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
 * 项目阶段侧栏（三层心智：5 步设计主干 + 4 项随时调用的方案辅助 + 1 条全局决策脉络）。
 *
 * 阶段定义来自 @archai/core（与后端 /meta 同源），完成状态来自 /overview 的 stages。
 * **前端不自己判断「这一步做完了没有」**：判定口径只在后端的 stageDone 里定义。
 */
export function StageNav({
  projectId,
  projectName,
  current,
  done,
  stale,
  counts,
}: {
  projectId: number;
  projectName: string;
  current: string;
  done: Record<string, StageStatus | undefined> | undefined;
  stale?: Record<string, StageStaleInfo> | undefined;
  counts?: Record<string, number> | undefined;
}) {
  const completed = countCompleted(STAGES.map((s) => done?.[s.key] ?? 'pending'));
  const spineCompleted = countCompleted(SPINE_STAGE_KEYS.map((k) => done?.[k] ?? 'pending'));
  const percent = Math.round((completed / STAGES.length) * 100);
  // 下一步优先引导主干中尚未完成或待同步的环节，主干全通后再看辅助项。
  const nextStage =
    SPINE_STAGE_KEYS.map((k) => STAGES.find((s) => s.key === k))
      .filter((s): s is (typeof STAGES)[number] => Boolean(s))
      .find((s) => done?.[s.key] !== 'done') ??
    STAGES.find((s) => done?.[s.key] !== 'done');
  const staleCount = STAGES.filter((s) => Boolean(stale?.[s.key])).length;

  const groups = resolveStageLayers();

  return (
    <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[240px] shrink-0 flex-col border-r border-line bg-surface sm:top-[60px] sm:h-[calc(100vh-60px)] lg:flex">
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
              P–{String(projectId).padStart(2, '0')} · 主干 {spineCompleted}/{SPINE_STAGE_KEYS.length}
            </span>
          </span>
        </div>
      </div>

      <nav aria-label="设计阶段" className="flex-1 overflow-auto px-2.5 py-4">
        <div className="grid gap-4">
          {groups.map((group) => {
            const groupDone = countCompleted(group.items.map((s) => done?.[s.key] ?? 'pending'));
            const isSpine = group.kind === 'spine';
            return (
              <div key={group.title} className="grid gap-1">
                <div className="flex items-center justify-between px-2 pb-0.5 text-[10px] font-semibold tracking-[0.08em] text-faint">
                  <span className="flex items-center gap-1.5">
                    <span>{group.title}</span>
                    {group.subtitle ? (
                      <span className="font-normal text-faint/75">· {group.subtitle}</span>
                    ) : null}
                  </span>
                  {isSpine ? (
                    <span className="num font-normal">
                      {groupDone}/{group.items.length}
                    </span>
                  ) : null}
                </div>

                <div className={isSpine ? 'relative grid gap-1' : 'grid gap-1'}>
                  {isSpine ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-3 left-[19px] top-3 w-px bg-line/80"
                    />
                  ) : null}

                  {group.items.map((stage, idx) => {
                    const active = stage.key === current;
                    const status: StageStatus = done?.[stage.key] ?? 'pending';
                    const staleInfo = stale?.[stage.key];
                    const dotTitle = staleInfo
                      ? `待同步：${staleInfo.reasons.join('、')}`
                      : DOT_TITLE[status];
                    const countField = STAGE_COUNT_KEY[stage.key];
                    const itemCount =
                      !isSpine && countField && counts ? Number(counts[countField] ?? 0) : null;

                    return (
                      <a
                        key={stage.key}
                        href={projectPath(projectId, stage.key)}
                        aria-current={active ? 'page' : undefined}
                        className={`relative grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-2 rounded-[8px] px-2 py-1.5 text-[12.5px] transition-colors ${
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

                        {isSpine ? (
                          <span
                            className={`num relative z-10 grid h-5 w-5 place-items-center rounded-full border text-[10px] ${
                              active
                                ? 'border-accent bg-accent text-surface'
                                : status === 'done'
                                  ? 'border-success/40 bg-surface text-success'
                                  : status === 'needs-human'
                                    ? 'border-warning/60 bg-warning-soft text-warning'
                                    : 'border-line bg-surface text-faint'
                            }`}
                          >
                            {idx + 1}
                          </span>
                        ) : (
                          <span className={`num text-[10.5px] ${active ? 'text-accent' : 'text-faint'}`}>
                            {stage.index}
                          </span>
                        )}

                        <span className="flex min-w-0 items-center gap-1.5">
                          <StageIcon
                            stageKey={stage.key}
                            size={13}
                            className={active ? 'text-accent' : 'text-faint'}
                          />
                          <span className="truncate font-medium">{stage.label}</span>
                        </span>

                        <span className="flex items-center justify-end gap-1.5">
                          {itemCount !== null && itemCount > 0 ? (
                            <span className="num rounded bg-surface-2 px-1.5 py-0.5 text-[9.5px] font-normal text-muted">
                              {itemCount}
                            </span>
                          ) : null}
                          <span
                            className={`h-[7px] w-[7px] rounded-full ${DOT_CLASS[status]}`}
                            title={dotTitle}
                          />
                        </span>
                      </a>
                    );
                  })}
                </div>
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
          className="mt-2 h-[5px] overflow-hidden rounded-full bg-line"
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
        {staleCount > 0 ? (
          <div className="mt-2 text-[10.5px] font-medium text-warning">
            有 {staleCount} 个阶段待同步
          </div>
        ) : null}
        {nextStage ? (
          <a
            href={projectPath(projectId, nextStage.key)}
            className="mt-1.5 block truncate text-[10.5px] text-muted transition-colors hover:text-accent-strong"
          >
            下一步 · {nextStage.index}. {nextStage.label}
          </a>
        ) : (
          <div className="mt-1.5 text-[10.5px] text-muted">全部阶段已完成</div>
        )}
      </div>
    </aside>
  );
}
