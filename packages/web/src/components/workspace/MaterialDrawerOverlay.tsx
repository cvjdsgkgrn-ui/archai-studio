import { useState, type ReactNode } from 'react';
import type { StageStatus } from '@archai/core';
import { projectPath } from '../../lib/router.js';
import { STAGE_COUNT_KEY } from '../../lib/stage-groups.js';
import type { StageStaleInfo } from '../../lib/types.js';
import { StageIcon } from '../Icons.js';

export interface MaterialDrawerOverlayProps {
  projectId: number;
  activeStage: string;
  lastSpatialStage: string;
  open: boolean;
  onClose: () => void;
  done?: Record<string, StageStatus | undefined>;
  stale?: Record<string, StageStaleInfo>;
  counts?: Record<string, number>;
  /** True when stacked inside ProjectView's shared left rail instead of self-fixed positioning */
  embedded?: boolean;
  /** Non-spatial stage rendered content when activeStage is non-spatial */
  children?: ReactNode;
  onPrefetchStage?: (stageKey: string) => void;
}

interface NonSpatialItem {
  key: 'brief' | 'cases' | 'debate' | 'chain' | 'assets';
  label: string;
  unit?: string;
}

const NON_SPATIAL_ITEMS: readonly NonSpatialItem[] = [
  { key: 'brief', label: '任务书' },
  { key: 'cases', label: '案例库', unit: '组' },
  { key: 'debate', label: '辩论决策', unit: '轮' },
  { key: 'chain', label: '思维链', unit: '条' },
  { key: 'assets', label: '素材交付' },
];

const NON_SPATIAL_KEY_SET = new Set<string>(NON_SPATIAL_ITEMS.map((item) => item.key));

interface DrawerBadge {
  text: string;
  tone: 'muted' | 'warning' | 'success';
}

function formatDrawerBadge(
  item: NonSpatialItem,
  done: Record<string, StageStatus | undefined> | undefined,
  stale: Record<string, StageStaleInfo> | undefined,
  counts: Record<string, number> | undefined,
): DrawerBadge | null {
  const countField = STAGE_COUNT_KEY[item.key];
  const rawCount = countField && counts ? counts[countField] : undefined;

  if (item.key === 'assets') {
    if (typeof rawCount === 'number' && rawCount > 0) {
      return { text: `${rawCount} 项`, tone: 'muted' };
    }
    return { text: '.ZIP/.MD', tone: 'muted' };
  }

  if (item.key === 'brief') {
    if (stale?.brief) return { text: '待同步', tone: 'warning' };
    if (done?.brief === 'done') return { text: '已定稿', tone: 'success' };
    return { text: '待写', tone: 'muted' };
  }

  if (typeof rawCount === 'number' && item.unit) {
    return { text: `${rawCount} ${item.unit}`, tone: 'muted' };
  }

  return null;
}

/**
 * 方案资料双态抽屉（Fused Master 01 左上轻浮卡 + Fused Master 02 宽幅纸面工作台抽屉）。
 *
 * - 处于 5 大空间模式时，展示左上角极简悬浮入口卡（支持收起）；
 * - 处于 5 个非空间资料阶段时，展开为居中的暖纸面工作台抽屉并保留一键返回底层全屏画布。
 */
export function MaterialDrawerOverlay({
  projectId,
  activeStage,
  lastSpatialStage,
  open,
  onClose,
  done,
  stale,
  counts,
  embedded = false,
  children,
  onPrefetchStage,
}: MaterialDrawerOverlayProps) {
  const [prevOpen, setPrevOpen] = useState(open);
  const [explicitlyOpened, setExplicitlyOpened] = useState(false);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setExplicitlyOpened(true);
    }
  }

  const isNonSpatialActive = NON_SPATIAL_KEY_SET.has(activeStage);

  if (!isNonSpatialActive) {
    if (!open) return null;

    const compactCardClass = embedded
      ? 'w-full shrink-0 rounded-2xl border border-line bg-surface/95 p-2.5 shadow-card backdrop-blur'
      : `${explicitlyOpened ? 'block' : 'hidden lg:block'} fixed left-4 top-[62px] z-20 w-[212px] rounded-2xl border border-line bg-surface/95 p-2.5 shadow-card backdrop-blur`;

    return (
      <aside aria-label="方案资料抽屉" className={compactCardClass}>
        <div className="mb-1.5 flex items-center justify-between gap-2 px-1.5 py-0.5">
          <span className="text-[11px] font-semibold tracking-wide text-ink">方案资料抽屉</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="收起方案资料抽屉"
            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <span>收起</span>
            <span aria-hidden="true">‹</span>
          </button>
        </div>

        <nav aria-label="方案资料入口" className="grid gap-0.5">
          {NON_SPATIAL_ITEMS.map((item) => {
            const status: StageStatus = done?.[item.key] ?? 'pending';
            const staleInfo = stale?.[item.key];
            const isStale = Boolean(staleInfo);
            const isDone = status === 'done';
            const badge = formatDrawerBadge(item, done, stale, counts);
            const staleTitle = staleInfo?.reasons.length
              ? `待同步：${staleInfo.reasons.join('、')}`
              : '待同步';

            return (
              <a
                key={item.key}
                href={projectPath(projectId, item.key)}
                onMouseEnter={() => onPrefetchStage?.(item.key)}
                onFocus={() => onPrefetchStage?.(item.key)}
                className="group flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-[12px] text-ink transition-colors hover:bg-surface-2"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="grid h-4 w-4 shrink-0 place-items-center">
                    {isStale ? (
                      <span className="h-2 w-2 rounded-full bg-warning" title={staleTitle} />
                    ) : isDone ? (
                      <span
                        className="text-[12px] font-bold leading-none text-success"
                        title="已有产物"
                      >
                        ✓
                      </span>
                    ) : (
                      <StageIcon
                        stageKey={item.key}
                        size={13}
                        className={
                          status === 'needs-human'
                            ? 'text-warning'
                            : 'text-faint group-hover:text-ink'
                        }
                      />
                    )}
                  </span>
                  <span className="truncate font-medium">{item.label}</span>
                </span>

                {badge ? (
                  <span
                    className={`num shrink-0 rounded-md px-1.5 py-0.5 text-[10px] ${
                      badge.tone === 'warning'
                        ? 'bg-warning-soft text-warning'
                        : badge.tone === 'success'
                          ? 'bg-success-soft text-success'
                          : 'bg-surface-2 text-muted'
                    }`}
                  >
                    {badge.text}
                  </span>
                ) : null}
              </a>
            );
          })}
        </nav>
      </aside>
    );
  }

  const backStage =
    lastSpatialStage && !NON_SPATIAL_KEY_SET.has(lastSpatialStage) ? lastSpatialStage : 'site';
  const maxWidthClass = activeStage === 'debate' ? 'max-w-[1440px]' : 'max-w-[1040px]';

  return (
    <div className="w-full px-3 pt-2 pb-4 sm:px-5">
      <section
        aria-label="方案资料工作台"
        className={`mx-auto flex w-full ${maxWidthClass} flex-col rounded-2xl border border-line bg-surface shadow-card`}
      >
        <header className="sticky top-14 z-10 flex flex-wrap items-center justify-between gap-2 rounded-t-2xl border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur sm:px-5">
          <nav
            aria-label="方案资料切换"
            className="flex items-center gap-1 overflow-x-auto whitespace-nowrap"
          >
            {NON_SPATIAL_ITEMS.map((item) => {
              const isActive = activeStage === item.key;
              const staleInfo = stale?.[item.key];
              const isStale = Boolean(staleInfo);
              const badge = formatDrawerBadge(item, done, stale, counts);
              const showBadge = badge && (item.key !== 'brief' || isStale);

              return (
                <a
                  key={item.key}
                  href={projectPath(projectId, item.key)}
                  aria-current={isActive ? 'page' : undefined}
                  onMouseEnter={() => onPrefetchStage?.(item.key)}
                  onFocus={() => onPrefetchStage?.(item.key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[12px] transition-colors ${
                    isActive
                      ? 'bg-accent text-surface font-semibold shadow-sm'
                      : 'text-muted hover:bg-surface-2 hover:text-ink'
                  }`}
                >
                  <StageIcon
                    stageKey={item.key}
                    size={13}
                    className={isActive ? 'text-surface' : 'text-faint'}
                  />
                  <span>{item.label}</span>
                  {showBadge ? (
                    <span
                      className={`num rounded-md px-1.5 py-0.5 text-[10px] ${
                        isActive
                          ? 'bg-surface/15 text-surface'
                          : badge.tone === 'warning'
                            ? 'bg-warning-soft text-warning'
                            : 'bg-surface-2 text-muted'
                      }`}
                    >
                      {badge.text}
                    </span>
                  ) : null}
                  {isStale ? (
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full bg-warning ${
                        isActive ? 'ring-1 ring-surface/40' : ''
                      }`}
                      title={
                        staleInfo?.reasons.length
                          ? `待同步：${staleInfo.reasons.join('、')}`
                          : '待同步'
                      }
                    />
                  ) : null}
                </a>
              );
            })}
          </nav>

          <a
            href={projectPath(projectId, backStage)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-line bg-surface-2 px-3 py-1.5 text-[12px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-accent-soft"
          >
            × 收起回全屏画布
          </a>
        </header>

        <div className="min-w-0 flex-1 overflow-y-auto px-4 pt-5 pb-24 sm:px-6">{children}</div>
      </section>
    </div>
  );
}
