import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import { formatCompassDirection } from '../site/site-analysis.js';
import {
  BRIEF_FORMATS,
  SITE_ADAPTATION_LABELS,
  summarizeSiteContinuity,
  type BriefFormatId,
  type BriefSiteAdaptation,
  type SiteAdaptationStrategy,
  type SiteContinuityInput,
} from './brief-spec.js';

export interface BriefSiteContinuityPanelProps {
  continuity: SiteContinuityInput | undefined;
  adaptations: BriefSiteAdaptation[];
  onChangeAdaptations: (next: BriefSiteAdaptation[]) => void;
  onCreateRoomFromAdaptation: (item: BriefSiteAdaptation) => void;
  onSyncSiteSummary: (summaryText: string) => void;
  siteStageHref: string;
}

export function BriefSiteContinuityPanel({
  continuity,
  adaptations,
  onChangeAdaptations,
  onCreateRoomFromAdaptation,
  onSyncSiteSummary,
  siteStageHref,
}: BriefSiteContinuityPanelProps) {
  const summaryText = summarizeSiteContinuity(continuity);
  const viewpoints = (continuity?.features ?? []).filter(
    (f) => f.kind === 'viewpoint' || f.kind === 'focal',
  );
  const contextCount = continuity?.contextBuildings?.length ?? 0;

  const updateItem = (featureId: string, patch: Partial<BriefSiteAdaptation>) => {
    onChangeAdaptations(
      adaptations.map((a) => (a.featureId === featureId ? { ...a, ...patch } : a)),
    );
  };

  const hasAnySiteData =
    Boolean(continuity?.area && continuity.area > 0) ||
    Boolean(continuity?.location) ||
    Boolean(continuity?.environment) ||
    adaptations.length > 0 ||
    viewpoints.length > 0 ||
    contextCount > 0;

  if (!hasAnySiteData) return null;

  return (
    <div className="grid gap-3 rounded-lg border border-line bg-surface-2/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[12px] font-semibold text-ink">
            第 1 阶段场地成果承接（保留物 / 可改造物 / 环境）
          </div>
          <p className="text-[11px] text-muted">
            为场地中标记的保留物与可改造物指定活化策略与拟植入业态，让城市更新与新建功能自然衔接
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {summaryText ? (
            <Button size="sm" onClick={() => onSyncSiteSummary(summaryText)}>
              同步场地要点到基地描述
            </Button>
          ) : null}
          <a
            href={siteStageHref}
            className="rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-medium text-accent hover:border-accent"
          >
            回场地编辑 →
          </a>
        </div>
      </div>

      {/* 场地综合脉络摘要 */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <span className="rounded-md border border-line bg-surface px-2 py-0.5">
          保留/可改造 <strong className="num text-ink">{adaptations.length}</strong> 处
        </span>
        <span className="rounded-md border border-line bg-surface px-2 py-0.5">
          观景点/焦点 <strong className="num text-ink">{viewpoints.length}</strong> 处
        </span>
        <span className="rounded-md border border-line bg-surface px-2 py-0.5">
          周边建筑 <strong className="num text-ink">{contextCount}</strong> 栋
        </span>
        {continuity?.environment ? (
          <span className="rounded-md border border-line bg-surface px-2 py-0.5">
            风向 夏{formatCompassDirection(continuity.environment.summerWindDeg ?? 135)}风 / 冬
            {formatCompassDirection(continuity.environment.winterWindDeg ?? 315)}风
          </span>
        ) : null}
      </div>

      {/* 保留物与可改造物逐项策略 */}
      {adaptations.length > 0 ? (
        <div className="grid gap-2">
          {adaptations.map((item) => (
            <div
              key={item.featureId}
              className="grid gap-2 rounded-lg border border-line bg-surface p-2.5 sm:grid-cols-[minmax(0,1fr)_auto]"
            >
              <div className="grid gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      item.featureKind === 'preserved'
                        ? 'bg-amber-500/15 text-amber-700'
                        : 'bg-sky-500/15 text-sky-700'
                    }`}
                  >
                    {item.featureKind === 'preserved' ? '保留物' : '可改造物'}
                  </span>
                  <span className="font-semibold text-ink">{item.featureLabel}</span>
                </div>
                <div className="grid gap-1.5 sm:grid-cols-3">
                  <select
                    aria-label={`策略-${item.featureId}`}
                    value={item.strategy}
                    onChange={(e) =>
                      updateItem(item.featureId, {
                        strategy: e.target.value as SiteAdaptationStrategy,
                      })
                    }
                    className="h-7 rounded-md border border-line bg-surface px-2 text-[11px] text-ink"
                  >
                    {(Object.entries(SITE_ADAPTATION_LABELS) as [SiteAdaptationStrategy, string][]).map(
                      ([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                  <select
                    aria-label={`拟植入业态-${item.featureId}`}
                    value={item.targetFormat}
                    onChange={(e) =>
                      updateItem(item.featureId, {
                        targetFormat: e.target.value as BriefFormatId,
                      })
                    }
                    className="h-7 rounded-md border border-line bg-surface px-2 text-[11px] text-ink"
                  >
                    {BRIEF_FORMATS.map((f) => (
                      <option key={f.id} value={f.id}>
                        拟结合：{f.label}
                      </option>
                    ))}
                  </select>
                  <Input
                    aria-label={`改造说明-${item.featureId}`}
                    className="h-7 px-2 text-[11px]"
                    placeholder="改造/保护说明…"
                    value={item.note}
                    maxLength={140}
                    onChange={(e) => updateItem(item.featureId, { note: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex items-center justify-end">
                <Button size="sm" onClick={() => onCreateRoomFromAdaptation(item)}>
                  转入功能清单
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-faint">
          第 1 阶段尚未标记保留物或可改造物；若涉及旧改/城市更新，可先回场地添加保留物或可改造物，此处会自动承接。
        </p>
      )}
    </div>
  );
}
