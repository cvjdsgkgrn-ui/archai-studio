// 深化 CAD 工作台右侧 300px 四合一检视坞（属性 | 清单 | 图层 | 回校）
import { Button } from '../../../components/Button.js';
import type { FloorPlanStats } from '../../../lib/floor-plan-model.js';
import { FloorPlanInspector, type FloorPlanInspectorProps } from './FloorPlanInspector.js';
import { FloorPlanOutlinePanel, type FloorPlanOutlinePanelProps } from './FloorPlanOutlinePanel.js';
import {
  LAYERS_2D_LABELS,
  LAYER_3D_LABELS,
  type Layer3DVisibility,
  type Layers2DVisibility,
} from './floor-plan-layers.js';
import type { HistoryRead } from './deepen-types.js';

export type RightDockTab = 'attr' | 'outline' | 'layers' | 'backcheck';

export interface BackcheckSummary {
  criteriaCount: number;
  failCount: number;
  instructionBlockCount: number;
  instructionFloorCount: number;
  historyRuns: HistoryRead['runs'];
  onOpenBackcheck: () => void;
}

export interface FloorPlanRightDockProps {
  activeTab: RightDockTab;
  onTabChange: (tab: RightDockTab) => void;
  currentFloor: number;
  stats: FloorPlanStats;
  inspectorProps: FloorPlanInspectorProps;
  outlineProps: FloorPlanOutlinePanelProps;
  layers2D: Layers2DVisibility;
  onToggleLayer2D: (key: keyof Layers2DVisibility) => void;
  layers3D: Layer3DVisibility;
  onToggleLayer3D: (key: keyof Layer3DVisibility) => void;
  backcheckSummary?: BackcheckSummary;
}

export function FloorPlanRightDock({
  activeTab,
  onTabChange,
  currentFloor,
  stats,
  inspectorProps,
  outlineProps,
  layers2D,
  onToggleLayer2D,
  layers3D,
  onToggleLayer3D,
  backcheckSummary,
}: FloorPlanRightDockProps) {
  const criteriaCount = backcheckSummary?.criteriaCount ?? 0;
  const failCount = backcheckSummary?.failCount ?? 0;

  return (
    <section
      aria-label="属性与检视坞"
      className="flex h-full max-h-[590px] min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card"
    >
      {/* 顶部四合一分段标签 */}
      <div className="shrink-0 border-b border-line bg-rail p-2">
        <div
          role="tablist"
          aria-label="检视坞面板切换"
          className="grid grid-cols-4 rounded-lg border border-line bg-surface-2 p-0.5 text-[11px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'attr'}
            onClick={() => onTabChange('attr')}
            className={`rounded-md py-1 font-medium transition-colors ${
              activeTab === 'attr' ? 'bg-accent text-surface shadow-card' : 'text-muted hover:text-ink'
            }`}
          >
            属性
          </button>
          <button
            type="button"
            role="tab"
            aria-label="构件清单"
            aria-selected={activeTab === 'outline'}
            onClick={() => onTabChange('outline')}
            className={`rounded-md py-1 font-medium transition-colors ${
              activeTab === 'outline'
                ? 'bg-accent text-surface shadow-card'
                : 'text-muted hover:text-ink'
            }`}
          >
            清单
          </button>
          <button
            type="button"
            role="tab"
            aria-label="图层管理"
            aria-selected={activeTab === 'layers'}
            onClick={() => onTabChange('layers')}
            className={`rounded-md py-1 font-medium transition-colors ${
              activeTab === 'layers'
                ? 'bg-accent text-surface shadow-card'
                : 'text-muted hover:text-ink'
            }`}
          >
            图层
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'backcheck'}
            onClick={() => onTabChange('backcheck')}
            className={`inline-flex items-center justify-center gap-1 rounded-md py-1 font-medium transition-colors ${
              activeTab === 'backcheck'
                ? 'bg-accent text-surface shadow-card'
                : 'text-muted hover:text-ink'
            }`}
          >
            <span>回校</span>
            {failCount > 0 ? (
              <span className="num rounded-full bg-danger-soft px-1 text-[9px] font-semibold text-danger">
                {failCount}
              </span>
            ) : criteriaCount > 0 ? (
              <span
                className={`num rounded-full px-1 text-[9px] font-semibold ${
                  activeTab === 'backcheck'
                    ? 'bg-surface/20 text-surface'
                    : 'bg-warning-soft text-warning'
                }`}
              >
                {criteriaCount}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {/* 中部可滚动内容区 */}
      <div className="min-h-0 flex-1 overflow-y-auto pb-16">
        {activeTab === 'attr' ? <FloorPlanInspector {...inspectorProps} /> : null}

        {activeTab === 'outline' ? (
          <div className="p-3">
            <FloorPlanOutlinePanel {...outlineProps} compact />
          </div>
        ) : null}

        {activeTab === 'layers' ? (
          <div className="flex flex-col gap-4 p-3.5 text-xs">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="eyebrow">2D 平面图层</span>
                <span className="num text-[10px] text-faint">
                  {LAYERS_2D_LABELS.filter(([k]) => layers2D[k]).length}/{LAYERS_2D_LABELS.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {LAYERS_2D_LABELS.map(([key, label]) => {
                  const on = layers2D[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => onToggleLayer2D(key)}
                      className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                        on
                          ? 'border-line-strong bg-surface-2 text-ink'
                          : 'border-line bg-surface text-faint line-through hover:text-muted'
                      }`}
                    >
                      <span>{label}</span>
                      <span
                        className={`h-2 w-2 rounded-full ${on ? 'bg-accent' : 'border border-line-strong bg-transparent'}`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t border-line pt-3">
              <div className="flex items-center justify-between">
                <span className="eyebrow">3D 模型图层</span>
                <span className="num text-[10px] text-faint">
                  {LAYER_3D_LABELS.filter(([k]) => layers3D[k]).length}/{LAYER_3D_LABELS.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {LAYER_3D_LABELS.map(([key, label]) => {
                  const on = layers3D[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => onToggleLayer3D(key)}
                      className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                        on
                          ? 'border-line-strong bg-surface-2 text-ink'
                          : 'border-line bg-surface text-faint line-through hover:text-muted'
                      }`}
                    >
                      <span>{label}</span>
                      <span
                        className={`h-2 w-2 rounded-full ${on ? 'bg-accent' : 'border border-line-strong bg-transparent'}`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === 'backcheck' ? (
          <div className="flex flex-col gap-3 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="eyebrow">工程回校与交付</span>
              {failCount > 0 ? (
                <span className="num rounded bg-danger-soft px-1.5 py-0.5 text-[10px] font-semibold text-danger">
                  超差 {failCount}
                </span>
              ) : criteriaCount > 0 ? (
                <span className="num rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                  待核 {criteriaCount}
                </span>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-line bg-surface-2/65 p-2.5">
                <div className="text-[10px] text-muted">深化指令</div>
                <div className="num mt-0.5 text-[13px] font-semibold text-ink">
                  {backcheckSummary?.instructionBlockCount ?? 0} 体块
                </div>
                <div className="num text-[10.5px] text-faint">
                  共 {backcheckSummary?.instructionFloorCount ?? 0} 层
                </div>
              </div>
              <div className="rounded-lg border border-line bg-surface-2/65 p-2.5">
                <div className="text-[10px] text-muted">实测回校</div>
                <div className="num mt-0.5 text-[13px] font-semibold text-ink">
                  {criteriaCount} 项
                </div>
                <div className="num text-[10.5px] text-faint">
                  历史 {backcheckSummary?.historyRuns.length ?? 0} 次
                </div>
              </div>
            </div>

            {backcheckSummary ? (
              <Button
                size="sm"
                variant="primary"
                className="w-full"
                onClick={backcheckSummary.onOpenBackcheck}
              >
                打开完整深化指令与回校清单 →
              </Button>
            ) : null}

            <div className="flex flex-col gap-1.5 border-t border-line pt-3">
              <span className="eyebrow">近期判定历史</span>
              {!backcheckSummary || backcheckSummary.historyRuns.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line bg-surface-2/35 p-3 text-[11px] leading-relaxed text-faint">
                  还没有判定记录。切换到「指令与回校」填写实测值并提交判定，这里会自动同步。
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {backcheckSummary.historyRuns.slice(0, 6).map((run) => (
                    <div
                      key={String(run.id)}
                      className="rounded-lg border border-line bg-surface-2/50 px-2.5 py-2 text-[11px]"
                    >
                      <div className="num truncate text-[10.5px] text-muted">{run.createdAt}</div>
                      <div className="mt-1 flex items-center gap-2.5">
                        <span className="num text-ink">共 {run.summary.total}</span>
                        <span className="num text-success">通过 {run.summary.pass}</span>
                        <span className="num text-danger">超差 {run.summary.fail}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* 底部固定本层统计 */}
      <div className="shrink-0 border-t border-line bg-rail p-3">
        <div className="rounded-lg border border-line bg-surface-2/75 px-2.5 py-2 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink">{currentFloor}F 统计</span>
            <span className="num font-semibold text-success">WWR {stats.wwrPct}%</span>
          </div>
          <p className="num mt-0.5 text-[10.5px] leading-relaxed text-muted">
            墙 {stats.wallTotalLengthM}m · 门窗 {stats.openingCount} · 柱 {stats.columnCount} · 梁{' '}
            {stats.beamCount} · 房间 {stats.roomCount}
          </p>
        </div>
      </div>
    </section>
  );
}
