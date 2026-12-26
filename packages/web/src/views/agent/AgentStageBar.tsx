import { STAGES, type StageStatus } from '@archai/core';
import { Fragment, useMemo } from 'react';
import { Button } from '../../components/Button.js';
import { resolveStageLayers } from '../../lib/stage-groups.js';
import type { StageStaleInfo } from '../../lib/types.js';

export function AgentStageBar({
  stageMap,
  staleMap,
  attachedStage,
  running,
  onSelectStage,
  onQuickPrompt,
}: {
  stageMap?: Record<string, StageStatus>;
  staleMap?: Record<string, StageStaleInfo>;
  attachedStage: string | null;
  running: boolean;
  onSelectStage: (stageKey: string | null) => void;
  onQuickPrompt: (prompt: string) => void;
}) {
  const doneCount = useMemo(
    () => STAGES.filter((s) => stageMap?.[s.key] === 'done').length,
    [stageMap],
  );
  const staleCount = useMemo(
    () => STAGES.filter((s) => Boolean(staleMap?.[s.key])).length,
    [staleMap],
  );
  const donePercent = Math.round((doneCount / STAGES.length) * 100);
  const layers = useMemo(() => resolveStageLayers(), []);
  const spineLayer = layers.find((l) => l.kind === 'spine');
  const auxiliaryItems = useMemo(
    () => layers.filter((l) => l.kind !== 'spine').flatMap((l) => l.items),
    [layers],
  );

  const renderPill = (stage: (typeof STAGES)[number], compact?: boolean) => {
    const st = stageMap?.[stage.key] ?? 'pending';
    const staleInfo = staleMap?.[stage.key];
    const isDone = st === 'done';
    const isNeedsHuman = st === 'needs-human';
    const isOpen = attachedStage === stage.key;
    const statusText = staleInfo
      ? `待同步：${staleInfo.reasons.join('、')}`
      : isDone
        ? '已有产物'
        : isNeedsHuman
          ? '待人工确认'
          : '待生成';
    return (
      <button
        key={stage.key}
        type="button"
        onClick={() => onSelectStage(attachedStage === stage.key ? null : stage.key)}
        aria-pressed={isOpen}
        title={`${stage.index}. ${stage.label}（${statusText}）`}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all duration-150 ${
          isOpen
            ? 'border-accent bg-accent text-surface shadow-sm'
            : staleInfo
              ? 'border-warning/50 bg-warning-soft/40 text-ink hover:border-warning'
              : isDone
                ? 'border-line bg-surface-2/80 text-ink hover:border-line-strong'
                : compact
                  ? 'border-dashed border-line/80 bg-surface text-muted hover:border-line-strong hover:text-ink'
                  : 'border-line/70 bg-surface text-muted hover:border-line-strong hover:text-ink'
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isOpen
              ? 'bg-surface'
              : isDone
                ? 'bg-success'
                : isNeedsHuman
                  ? 'bg-warning'
                  : 'bg-faint/40'
          }`}
        />
        <span className="num text-[10px] opacity-65">{stage.index}</span>
        <span>{stage.label}</span>
      </button>
    );
  };

  return (
    <section
      aria-label="附属 10 阶段流程条"
      data-pane-role="toolbar"
      className="flex flex-col gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="num text-[11px] font-semibold text-ink">
            附属 10 阶段 ({doneCount}/{STAGES.length})
          </span>
          <div className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-surface-2 sm:block">
            <span
              className="block h-full rounded-full bg-accent transition-[width] duration-300"
              style={{ width: `${donePercent}%` }}
            />
          </div>
          <span className="num hidden text-[10.5px] text-faint sm:inline">{donePercent}%</span>
          {staleCount > 0 ? (
            <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
              {staleCount} 项待同步
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            disabled={running}
            onClick={() =>
              onQuickPrompt('自动推进项目核心流程：核验场地、落库分区、生成体块并做风格评估')
            }
          >
            ⚡ 一键自动推进
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={running}
            onClick={() => onQuickPrompt('这个项目现在缺什么？盘点全 10 阶段进度')}
          >
            诊断缺口
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {spineLayer ? (
          <div className="flex flex-wrap items-center gap-1" aria-label="设计主干">
            <span className="mr-0.5 text-[10px] font-semibold text-faint">主干</span>
            {spineLayer.items.map((stage, idx) => (
              <Fragment key={stage.key}>
                {renderPill(stage)}
                {idx < spineLayer.items.length - 1 ? (
                  <span aria-hidden="true" className="text-[10px] text-faint/60">
                    →
                  </span>
                ) : null}
              </Fragment>
            ))}
          </div>
        ) : null}

        {auxiliaryItems.length ? (
          <div
            className="flex flex-wrap items-center gap-1 border-line/80 sm:border-l sm:pl-2"
            aria-label="方案辅助与脉络"
          >
            <span className="mr-0.5 text-[10px] font-semibold text-faint">辅助</span>
            {auxiliaryItems.map((stage) => renderPill(stage, true))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
