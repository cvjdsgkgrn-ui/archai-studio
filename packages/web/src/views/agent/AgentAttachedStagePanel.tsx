import { Suspense } from 'react';
import { STAGES } from '@archai/core';
import { ViewFallback } from '../../components/ViewFallback.js';
import { getStageActions } from '../../lib/agent-stage-prompts.js';
import { projectPath } from '../../lib/router.js';
import { STAGE_VIEWS } from '../stages/registry.js';

export function AgentAttachedStagePanel({
  projectId,
  attachedStage,
  running = false,
  onSelectStage,
  onAskAgent,
}: {
  projectId: number;
  attachedStage: string;
  running?: boolean;
  onSelectStage: (next: string | null) => void;
  onAskAgent?: (prompt: string) => void;
}) {
  const AttachedStageBody = STAGE_VIEWS[attachedStage] ?? null;
  const attachedMeta = STAGES.find((s) => s.key === attachedStage) ?? null;
  const stageActions = getStageActions(attachedStage);

  return (
    <aside
      aria-label="附属阶段微调面板"
      data-pane-role="supporting"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2 px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="eyebrow">
            ATTACHED STAGE {attachedMeta ? String(attachedMeta.index).padStart(2, '0') : ''}
          </div>
          <div className="truncate text-xs font-semibold text-ink">
            附属阶段 · {attachedMeta?.label ?? attachedStage}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="切换附属阶段"
            value={attachedStage}
            onChange={(e) => onSelectStage(e.target.value)}
            className="h-7 rounded-md border border-line-strong bg-surface px-2 text-xs text-ink outline-none focus:border-accent"
          >
            {STAGES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.index}. {s.label}
              </option>
            ))}
          </select>
          <a
            href={projectPath(projectId, attachedStage)}
            className="text-[11px] font-medium text-accent hover:underline"
          >
            全屏 ↗
          </a>
          <button
            type="button"
            aria-label="关闭右侧附属面板"
            onClick={() => onSelectStage(null)}
            className="rounded px-1.5 py-0.5 text-sm text-muted hover:bg-surface hover:text-ink"
          >
            ×
          </button>
        </div>
      </div>

      {onAskAgent && stageActions.length > 0 ? (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-surface-2/50 px-3.5 py-2">
          <span className="text-[10.5px] font-medium text-faint">交给 Agent：</span>
          {stageActions.map((act) => (
            <button
              key={act.label}
              type="button"
              disabled={running}
              onClick={() => onAskAgent(act.prompt)}
              title={act.prompt}
              className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink transition-colors hover:border-accent hover:bg-accent-soft/70 hover:text-accent disabled:opacity-50"
            >
              ✦ {act.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto p-3.5">
        {AttachedStageBody ? (
          <Suspense fallback={<ViewFallback label="正在加载附属阶段…" compact />}>
            <AttachedStageBody projectId={projectId} />
          </Suspense>
        ) : null}
      </div>
    </aside>
  );
}
