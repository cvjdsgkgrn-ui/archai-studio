import { useCallback, useEffect } from 'react';
import { STAGES } from '@archai/core';
import { Callout } from '../components/Callout.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { IconPanelLeft } from '../components/Icons.js';
import { PageHead } from '../components/PageHead.js';
import { StageNav } from '../components/StageNav.js';
import { StaleSyncButton } from '../components/StaleSyncButton.js';
import { UpstreamContextBar } from '../components/UpstreamContextBar.js';
import { useOverview, useProject } from '../lib/queries.js';
import { navigate, projectPath, rememberStage } from '../lib/router.js';
import { resolveStageLayers } from '../lib/stage-groups.js';
import { useLayoutShortcut, usePersistedPaneState } from '../lib/usePaneLayout.js';
import { STAGE_VIEWS } from './stages/registry.js';

/** 使用画布 + 辅助检查器（1360px 宽标尺）的阶段；其余阶段使用 960px 单栏标尺。 */
const WIDE_STAGES = new Set(['site', 'zoning', 'massing', 'deepen']);

/** 自带专属上游串联同步提醒条的阶段；壳层不再重复渲染通用过期 Callout。 */
const SELF_MANAGED_STALE_STAGES = new Set(['deepen']);

/** 小屏没有侧栏，用一个原生下拉承接阶段切换；大屏不渲染它。 */
function MobileStagePicker({ projectId, stage }: { projectId: number; stage: string }) {
  const layers = resolveStageLayers();
  return (
    <div className="mb-4 lg:hidden">
      <label className="eyebrow mb-1.5 block" htmlFor="mobile-stage">
        设计阶段
      </label>
      <select
        id="mobile-stage"
        value={stage}
        onChange={(e) => navigate({ name: 'project', projectId, stage: e.target.value })}
        className="h-9 w-full rounded-[8px] border border-line-strong bg-surface px-2.5 text-[13px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/10"
      >
        {layers.map((layer) => (
          <optgroup
            key={layer.title}
            label={layer.subtitle ? `${layer.title}（${layer.subtitle}）` : layer.title}
          >
            {layer.items.map((s) => (
              <option key={s.key} value={s.key}>
                {s.index}. {s.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

export function ProjectView({ projectId, stage }: { projectId: number; stage: string }) {
  const project = useProject(projectId);
  const overview = useOverview(projectId);
  const navPane = usePersistedPaneState('stage-nav', 240, 240, 240);

  const toggleNav = useCallback(() => {
    navPane.setCollapsed((prev) => !prev);
  }, [navPane]);

  useLayoutShortcut('\\', toggleNav, true);

  // 记住用户停在哪个阶段：切走再回来应该回到原处
  useEffect(() => {
    rememberStage(projectId, stage);
  }, [projectId, stage]);

  const known = STAGES.find((s) => s.key === stage);
  const idx = STAGES.findIndex((s) => s.key === stage);
  const prev = STAGES[idx - 1];
  const next = STAGES[idx + 1];
  const StageBody = STAGE_VIEWS[stage];
  const rulerClass = WIDE_STAGES.has(stage) ? 'max-w-[1360px]' : 'max-w-[960px]';

  if (project.error) {
    return (
      <main className="mx-auto w-full max-w-[960px] px-4 py-8 sm:px-6">
        <ErrorNote error={project.error} />
        <a href="#/" className="mt-4 inline-block text-[12px] text-accent hover:underline">
          ← 返回项目列表
        </a>
      </main>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      {navPane.collapsed ? null : (
        <StageNav
          projectId={projectId}
          projectName={project.data?.name ?? '读取中…'}
          current={stage}
          done={overview.data?.stages}
          stale={overview.data?.stale}
          counts={overview.data?.counts}
        />
      )}
      <main className="min-w-0 flex-1 px-4 pb-24 pt-5 sm:px-6 sm:pb-24 sm:pt-6">
        <div className={`mx-auto w-full ${rulerClass}`}>
          <MobileStagePicker projectId={projectId} stage={stage} />

          <PageHead
            eyebrow={
              known
                ? `STAGE ${String(known.index).padStart(2, '0')} · ${known.key.toUpperCase()}`
                : 'UNKNOWN STAGE'
            }
            title={known?.label ?? stage}
            description={known?.description}
            actions={
              <div className="flex items-center gap-2">
                {known && overview.data ? (
                  overview.data.stale?.[stage] ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/35 bg-warning-soft px-2.5 py-1 text-[10.5px] font-medium text-warning">
                      <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                      待同步
                    </span>
                  ) : overview.data.stages?.[stage] === 'done' ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success-soft px-2.5 py-1 text-[10.5px] font-medium text-success">
                      <span className="h-1.5 w-1.5 rounded-full bg-success" />
                      已有产物
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[10.5px] font-medium text-muted">
                      <span className="h-1.5 w-1.5 rounded-full bg-faint" />
                      进行中
                    </span>
                  )
                ) : null}
                <button
                  type="button"
                  onClick={toggleNav}
                  title="切换阶段导航栏（⌘\）"
                  className="hidden h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink lg:inline-flex"
                >
                  <IconPanelLeft size={13} />
                  <span>{navPane.collapsed ? '展开阶段栏' : '收起阶段栏'}</span>
                  <kbd className="rounded bg-surface-2 px-1 text-[9.5px] text-faint">⌘\</kbd>
                </button>
              </div>
            }
          />

          <UpstreamContextBar projectId={projectId} stage={stage} overview={overview.data} />

          {overview.data?.stale?.[stage] && !SELF_MANAGED_STALE_STAGES.has(stage) ? (
            <div className="mt-3">
              <Callout tone="warn" title="上游数据已更新，当前阶段产物待同步">
                <span>
                  触发原因：{overview.data.stale[stage]!.reasons.join('、')}。建议重新生成或复核当前阶段。
                </span>
                {overview.data.stale[stage]!.upstream.length ? (
                  <span className="ml-2 inline-flex flex-wrap items-center gap-2">
                    {overview.data.stale[stage]!.upstream.map((upKey) => {
                      const upStage = STAGES.find((s) => s.key === upKey);
                      if (!upStage) return null;
                      return (
                        <a
                          key={upKey}
                          href={projectPath(projectId, upKey)}
                          className="font-medium underline hover:text-ink"
                        >
                          查看 {upStage.index}. {upStage.label}
                        </a>
                      );
                    })}
                  </span>
                ) : null}
                <StaleSyncButton projectId={projectId} stage={stage} />
              </Callout>
            </div>
          ) : null}

          <div className="mt-4">
            {!known ? (
              <ErrorNote
                error={
                  new Error(`未知阶段「${stage}」，可用：${STAGES.map((s) => s.key).join('、')}`)
                }
              />
            ) : StageBody ? (
              <StageBody projectId={projectId} />
            ) : (
              <ErrorNote error={new Error(`阶段「${stage}」还没有界面`)} />
            )}
            {known && (
              <nav
                aria-label="阶段导航"
                className="mt-6 flex items-center justify-between gap-4 border-t border-line pt-4 text-[13px]"
              >
                {prev ? (
                  <a href={projectPath(projectId, prev.key)} className="text-ink hover:text-accent-strong">
                    ← 上一阶段 · {prev.label}
                  </a>
                ) : null}
                {next ? (
                  <a
                    href={projectPath(projectId, next.key)}
                    className="ml-auto text-ink hover:text-accent-strong"
                  >
                    下一阶段 · {next.label} →
                  </a>
                ) : null}
              </nav>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
