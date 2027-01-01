import { useCallback, useRef, useState, type ReactNode } from 'react';
import {
  classifyBreakpoint,
  useContainerWidth,
  useLayoutShortcut,
  usePersistedPaneState,
} from '../lib/usePaneLayout.js';

export type PaneRole = 'primary' | 'supporting' | 'toolbar' | 'summary';

const PANE_ROLE_CLASS: Record<PaneRole, string> = {
  primary: 'rounded-xl border border-line bg-surface shadow-card',
  supporting: 'rounded-xl border border-line bg-surface-2/80',
  toolbar: 'rounded-xl border border-line bg-surface',
  summary: 'rounded-xl border border-line bg-surface-2/70',
};

const PANE_HEADER_BG: Record<PaneRole, string> = {
  primary: 'border-b border-line px-4 py-3',
  supporting: 'border-b border-line px-3.5 py-2.5',
  toolbar: 'border-b border-line px-4 py-2.5',
  summary: 'border-b border-line px-4 py-2.5',
};

/**
 * 语义化区块容器（M3 Pane）。
 *
 * 通过 role 区分「主工作区 / 辅助检查器 / 操作条 / 指标汇总」的视觉权重，
 * 避免所有内容都套同一种 Card 导致层级扁平、难以一眼识别用途。
 */
export function Pane({
  role = 'primary',
  eyebrow,
  title,
  note,
  actions,
  children,
  className = '',
  bodyClassName = '',
}: {
  role?: PaneRole;
  eyebrow?: ReactNode;
  title?: ReactNode;
  note?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  const hasHeader = Boolean(eyebrow || title || note || actions);
  return (
    <section
      data-pane-role={role}
      className={`min-w-0 overflow-hidden ${PANE_ROLE_CLASS[role]} ${className}`}
    >
      {hasHeader ? (
        <header className={`flex flex-wrap items-start justify-between gap-3 ${PANE_HEADER_BG[role]}`}>
          <div className="min-w-0 flex-1">
            {eyebrow ? <div className="eyebrow mb-0.5">{eyebrow}</div> : null}
            {title ? (
              <div className="truncate text-[13px] font-semibold tracking-tight text-ink">
                {title}
              </div>
            ) : null}
            {note ? (
              <div className="mt-0.5 text-[11px] leading-relaxed text-muted">{note}</div>
            ) : null}
          </div>
          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>
          ) : null}
        </header>
      ) : null}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

/**
 * 单栏规范容器（M3 Single-Pane Canonical Layout）。
 *
 * 适用于任务书、风格、思维链等线性阅读/表单页面，统一使用 960px 标尺与 16px 垂直节奏。
 */
export function SinglePaneLayout({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-layout-template="single-pane"
      className={`grid w-full max-w-[960px] min-w-0 gap-4 ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * 主区 + 可拖拽/可折叠辅助面板（Figma / M3 Supporting Pane 路线 A）。
 *
 * - 宽容器（≥920px）：主区与右侧检查器并排，中间带可拖拽 Drag handle（双击复原 300px，支持方向键微调）及一键折叠（⌘.）
 * - 窄容器（<920px）：自动切换为可展开的检查器抽屉栏，保证画布永远有足够操作空间
 */
export function SupportingPaneLayout({
  primary,
  supporting,
  supportingTitle = '检查器',
  storageKey,
  defaultSupportingWidth = 300,
  minSupportingWidth = 240,
  maxSupportingWidth = 480,
  stickySupporting = false,
  enableShortcut = false,
  hideToggle = false,
  className = '',
}: {
  primary: ReactNode;
  supporting: ReactNode;
  supportingTitle?: string;
  storageKey?: string;
  defaultSupportingWidth?: number;
  minSupportingWidth?: number;
  maxSupportingWidth?: number;
  stickySupporting?: boolean;
  enableShortcut?: boolean;
  hideToggle?: boolean;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const containerWidth = useContainerWidth(containerRef);
  const breakpoint = classifyBreakpoint(containerWidth);
  const isStacked = breakpoint !== 'large';

  const { width, collapsed, setWidth, setCollapsed } = usePersistedPaneState(
    storageKey,
    defaultSupportingWidth,
    minSupportingWidth,
    maxSupportingWidth,
  );
  const isCollapsed = hideToggle ? false : collapsed;
  const [dragging, setDragging] = useState(false);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => !prev);
  }, [setCollapsed]);

  useLayoutShortcut('.', toggleCollapsed, enableShortcut && !hideToggle);

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    setDragging(true);

    const onMove = (moveEvent: PointerEvent) => {
      const delta = startX - moveEvent.clientX;
      setWidth(startWidth + delta);
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (isStacked) {
    return (
      <div
        ref={containerRef}
        data-layout-template="supporting-pane"
        data-pane-mode="stacked"
        className={`grid min-w-0 gap-3 ${className}`}
      >
        <div className="min-w-0">{primary}</div>
        <div className="min-w-0">
          {hideToggle ? null : (
            <div className="mb-2 flex items-center justify-end">
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-expanded={!isCollapsed}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
              >
                <span>{isCollapsed ? `展开${supportingTitle}` : `收起${supportingTitle}`}</span>
              </button>
            </div>
          )}
          {isCollapsed ? null : <aside className="min-w-0">{supporting}</aside>}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-layout-template="supporting-pane"
      data-pane-mode={isCollapsed ? 'collapsed' : 'split'}
      className={`relative min-w-0 ${className}`}
    >
      {!hideToggle && isCollapsed ? (
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={`展开${supportingTitle}`}
          aria-expanded={false}
          title={enableShortcut ? `展开${supportingTitle}（⌘.）` : `展开${supportingTitle}`}
          className="absolute right-0 top-2.5 z-20 inline-flex h-8 items-center gap-1 rounded-l-lg border border-r-0 border-line bg-surface/95 px-2 text-[11px] font-medium text-muted shadow-card backdrop-blur transition-colors hover:border-line-strong hover:text-ink"
        >
          <span aria-hidden="true" className="text-[13px] leading-none">
            ‹
          </span>
          <span>展开</span>
        </button>
      ) : null}

      <div
        className={`grid min-h-0 flex-1 min-w-0 ${stickySupporting ? 'items-start' : 'items-stretch'}`}
        style={{
          gridTemplateColumns: isCollapsed ? 'minmax(0, 1fr)' : `minmax(0, 1fr) 14px ${width}px`,
        }}
      >
        <div className="flex min-h-0 min-w-0 flex-col [&>*]:flex-1">{primary}</div>

        {isCollapsed ? null : (
          <>
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={`调整${supportingTitle}宽度`}
              aria-valuemin={minSupportingWidth}
              aria-valuemax={maxSupportingWidth}
              aria-valuenow={width}
              title={`拖动调整宽度 · 双击恢复默认 ${defaultSupportingWidth}px`}
              onPointerDown={startDrag}
              onDoubleClick={() => setWidth(defaultSupportingWidth)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') {
                  event.preventDefault();
                  setWidth(width + 16);
                } else if (event.key === 'ArrowRight') {
                  event.preventDefault();
                  setWidth(width - 16);
                } else if (event.key === 'Home') {
                  event.preventDefault();
                  setWidth(defaultSupportingWidth);
                }
              }}
              className="group relative flex h-full min-h-[120px] cursor-col-resize select-none items-center justify-center outline-none"
            >
              {hideToggle ? null : (
                <button
                  type="button"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={toggleCollapsed}
                  aria-label={`收起${supportingTitle}`}
                  aria-expanded={true}
                  title={enableShortcut ? `收起${supportingTitle}（⌘.）` : `收起${supportingTitle}`}
                  className="absolute top-3 z-10 flex h-8 w-4 items-center justify-center rounded-full border border-line bg-surface text-[12px] leading-none text-muted shadow-card transition-colors hover:border-line-strong hover:text-ink"
                >
                  <span aria-hidden="true">›</span>
                </button>
              )}
              <span
                aria-hidden="true"
                className={`h-10 w-1 rounded-full transition-colors ${
                  dragging
                    ? 'bg-accent'
                    : 'bg-line group-hover:bg-accent group-focus-visible:bg-accent'
                }`}
              />
            </div>

            <aside
              className={`flex min-h-0 min-w-0 flex-col [&>*]:flex-1 ${
                stickySupporting ? 'xl:sticky xl:top-14' : ''
              }`}
            >
              {supporting}
            </aside>
          </>
        )}
      </div>
    </div>
  );
}

export type MetricItem = {
  label: string;
  value: ReactNode;
  tone?: 'default' | 'warning' | 'muted';
};

/**
 * 统一指标条：等宽列 + 等宽数字（tabular-nums），消除页面里散落的零碎统计行。
 */
export function MetricStrip({
  items,
  columns = 4,
  className = '',
}: {
  items: MetricItem[];
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  const gridCols =
    columns === 2
      ? 'grid-cols-2'
      : columns === 3
        ? 'grid-cols-1 sm:grid-cols-3'
        : 'grid-cols-2 sm:grid-cols-4';
  return (
    <dl
      data-metric-strip=""
      className={`grid gap-x-4 gap-y-2.5 rounded-xl border border-line bg-surface-2/70 px-4 py-3 ${gridCols} ${className}`}
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-[10.5px] font-medium text-muted">{item.label}</dt>
          <dd
            className={`num mt-0.5 truncate text-[13px] font-semibold ${
              item.tone === 'warning'
                ? 'text-warning'
                : item.tone === 'muted'
                  ? 'text-muted'
                  : 'text-ink'
            }`}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * 强类型阶段工作台槽位契约（Route A Workbench Shell）。
 *
 * 每个工作台阶段只能往固定槽位填内容：
 * toolbar（顶部操作条）→ callout（说明提示）→ primary + supporting（可拖拽分屏）→ metrics（指标条）→ footer。
 */
export function StageWorkbench({
  toolbar,
  callout,
  primary,
  supporting,
  supportingTitle,
  storageKey,
  stickySupporting = false,
  enableShortcut = false,
  metrics,
  metricsColumns = 4,
  footer,
  className = '',
}: {
  toolbar?: ReactNode;
  callout?: ReactNode;
  primary: ReactNode;
  supporting?: ReactNode;
  supportingTitle?: string;
  storageKey?: string;
  stickySupporting?: boolean;
  enableShortcut?: boolean;
  metrics?: MetricItem[];
  metricsColumns?: 3 | 4;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <div data-stage-workbench="" className={`grid w-full min-w-0 gap-4 [&>*]:min-w-0 ${className}`}>
      {toolbar}
      {callout}
      {supporting ? (
        <SupportingPaneLayout
          primary={primary}
          supporting={supporting}
          supportingTitle={supportingTitle}
          storageKey={storageKey}
          stickySupporting={stickySupporting}
          enableShortcut={enableShortcut}
        />
      ) : (
        <div className="min-w-0">{primary}</div>
      )}
      {metrics && metrics.length > 0 ? (
        <MetricStrip items={metrics} columns={metricsColumns} />
      ) : null}
      {footer}
    </div>
  );
}
