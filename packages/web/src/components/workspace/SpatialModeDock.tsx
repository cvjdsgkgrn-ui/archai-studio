import type { StageStatus } from '@archai/core';
import { projectPath } from '../../lib/router.js';
import type { StageStaleInfo } from '../../lib/types.js';
import { IconDownload, StageIcon } from '../Icons.js';

export interface SpatialModeDockProps {
  projectId: number;
  activeStage: string;
  lastSpatialStage: string;
  done?: Record<string, StageStatus | undefined>;
  stale?: Record<string, StageStaleInfo>;
  onPrefetchStage?: (stageKey: string) => void;
}

const SPATIAL_MODES = [
  { key: 'site', num: '01', label: '场地红线' },
  { key: 'zoning', num: '02', label: '功能分区' },
  { key: 'massing', num: '03', label: '三维体块' },
  { key: 'style', num: '04', label: '风格五立面' },
  { key: 'deepen', num: '05', label: '平面深化' },
] as const;

const SPATIAL_KEY_SET = new Set<string>(SPATIAL_MODES.map((m) => m.key));

/**
 * 底部居中悬浮空间模式坞（Fused Master 5 大空间模式 + 全链路导出入口）。
 *
 * 处于非空间抽屉阶段时，柔和标注底层画布对应的 `lastSpatialStage`，
 * 让设计师始终清楚收起抽屉后会回到哪一层空间工作台。
 */
export function SpatialModeDock({
  projectId,
  activeStage,
  lastSpatialStage,
  done,
  stale,
  onPrefetchStage,
}: SpatialModeDockProps) {
  const isOnSpatialStage = SPATIAL_KEY_SET.has(activeStage);
  const isExportActive = activeStage === 'assets';

  return (
    <nav
      aria-label="空间模式坞"
      className="fixed bottom-3.5 left-1/2 z-20 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto whitespace-nowrap rounded-2xl border border-line bg-surface/95 px-2 py-1.5 shadow-float backdrop-blur sm:gap-1"
    >
      {SPATIAL_MODES.map((mode, index) => {
        const isActive = activeStage === mode.key;
        const isUnderneath = !isOnSpatialStage && lastSpatialStage === mode.key;
        const status: StageStatus = done?.[mode.key] ?? 'pending';
        const staleInfo = stale?.[mode.key];
        const isStale = Boolean(staleInfo);
        const isNeedsHuman = status === 'needs-human';
        const isDone = status === 'done';

        const dotClass = isStale || isNeedsHuman ? 'bg-warning' : isDone ? 'bg-success' : null;
        const dotTitle = isStale
          ? staleInfo?.reasons.length
            ? `待同步：${staleInfo.reasons.join('、')}`
            : '待同步'
          : isNeedsHuman
            ? '待人工'
            : isDone
              ? '已有产物'
              : undefined;

        const pillClass = isActive
          ? 'bg-accent text-surface font-semibold shadow-sm'
          : isUnderneath
            ? 'border border-terracotta/30 bg-terracotta-soft text-terracotta font-medium'
            : 'text-muted hover:bg-surface-2 hover:text-ink';

        return (
          <a
            key={mode.key}
            href={projectPath(projectId, mode.key)}
            aria-current={isActive ? 'page' : undefined}
            data-underneath={isUnderneath ? 'true' : undefined}
            title={`${mode.num} ${mode.label}（⌥${index + 1}）`}
            onMouseEnter={() => onPrefetchStage?.(mode.key)}
            onFocus={() => onPrefetchStage?.(mode.key)}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-1.5 text-[11.5px] transition-colors sm:px-2.5 sm:text-[12px] ${pillClass}`}
          >
            <StageIcon
              stageKey={mode.key}
              size={13}
              className={
                isActive ? 'text-surface' : isUnderneath ? 'text-terracotta' : 'text-faint'
              }
            />
            <span className="inline-flex items-baseline gap-1">
              <span
                className={`num text-[10px] ${
                  isActive
                    ? 'text-surface/75'
                    : isUnderneath
                      ? 'text-terracotta/80'
                      : 'text-faint'
                }`}
              >
                {mode.num}
              </span>{' '}
              <span>{mode.label}</span>
            </span>
            {dotClass ? (
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass} ${
                  isActive ? 'ring-1 ring-surface/40' : ''
                }`}
                title={dotTitle}
              />
            ) : null}
          </a>
        );
      })}

      <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-line sm:mx-1" />

      <a
        href={projectPath(projectId, 'assets')}
        aria-label="全链路成果导出"
        aria-current={isExportActive ? 'page' : undefined}
        onMouseEnter={() => onPrefetchStage?.('assets')}
        onFocus={() => onPrefetchStage?.('assets')}
        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[11.5px] transition-colors sm:px-3 sm:text-[12px] ${
          isExportActive
            ? 'bg-accent text-surface font-semibold shadow-sm'
            : 'bg-terracotta-soft text-terracotta font-medium hover:opacity-90'
        }`}
      >
        <IconDownload size={13} />
        <span>导出</span>
      </a>
    </nav>
  );
}
