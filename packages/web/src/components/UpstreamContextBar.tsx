import { STAGES, type StageStatus } from '@archai/core';
import { projectPath } from '../lib/router.js';
import type { ProjectOverview } from '../lib/types.js';

const UPSTREAM_KEYS: Record<string, readonly string[]> = {
  zoning: ['site', 'brief'],
  massing: ['site', 'zoning'],
  deepen: ['brief', 'zoning', 'massing'],
};

const STATUS_DOT: Record<StageStatus, string> = {
  done: 'bg-success',
  pending: 'bg-line',
  'needs-human': 'bg-warning',
};

function formatSiteAnchor(overview: ProjectOverview): string {
  const siteData = overview.project?.site_data ?? {};
  const area = Number(siteData.area);
  const w = Number(siteData.width);
  const d = Number(siteData.depth);
  if (Number.isFinite(area) && area > 0) return `${Math.round(area)} ㎡`;
  if (Number.isFinite(w) && Number.isFinite(d) && w > 0 && d > 0) return `${Math.round(w)}×${Math.round(d)} m`;
  return overview.stages?.site === 'done' ? '已设定' : '未设定';
}

function formatBriefAnchor(overview: ProjectOverview): string {
  const brief = (overview.project?.brief ?? '').trim();
  if (!brief) return '未填写';
  return `${brief.length} 字`;
}

function formatZoningAnchor(overview: ProjectOverview): string {
  const z = overview.latest?.zoning;
  if (!z) return '未生成';
  return `${z.name} · ${z.zone_count} 区 · r${z.revision}`;
}

function formatMassingAnchor(overview: ProjectOverview): string {
  const m = overview.latest?.massing;
  if (!m) return '未生成';
  const gfa = Math.round(Number(m.total_floor_area ?? m.rules?.summary?.gfa ?? 0));
  const rev = m.revision ?? 1;
  return `${m.name} · ${m.blocks.length} 块 · ${gfa} ㎡ · r${rev}`;
}

function anchorValue(key: string, overview: ProjectOverview): string {
  switch (key) {
    case 'site':
      return formatSiteAnchor(overview);
    case 'brief':
      return formatBriefAnchor(overview);
    case 'zoning':
      return formatZoningAnchor(overview);
    case 'massing':
      return formatMassingAnchor(overview);
    default:
      return overview.stages?.[key] === 'done' ? '已有产物' : '未开始';
  }
}

/**
 * 下游主干阶段（分区 / 体块 / 深化）顶部的轻量上游锚点条。
 *
 * 只消费 /overview 已返回的数据，不额外发请求；
 * 当某个上游在 stale.upstream 中出现时，对应锚点会用警告色高亮，方便用户一眼定位变更源头。
 */
export function UpstreamContextBar({
  projectId,
  stage,
  overview,
  onlyWhenStale = false,
}: {
  projectId: number;
  stage: string;
  overview: ProjectOverview | undefined;
  onlyWhenStale?: boolean;
}) {
  const upstreamKeys = UPSTREAM_KEYS[stage];
  if (!upstreamKeys || !overview) return null;
  if (onlyWhenStale && !overview.stale?.[stage]) return null;

  const staleUpstream = new Set(overview.stale?.[stage]?.upstream ?? []);
  const currentStage = STAGES.find((s) => s.key === stage);
  const hasCurrentArtifact = stage === 'zoning' || stage === 'massing';

  return (
    <div
      aria-label="上游上下文锚点"
      className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-line bg-surface-2/60 px-2.5 py-1 text-[11px]"
    >
      <span className="shrink-0 font-medium text-faint">上游锚点</span>
      {upstreamKeys.map((upKey, idx) => {
        const upStage = STAGES.find((s) => s.key === upKey);
        if (!upStage) return null;
        const status: StageStatus = overview.stages?.[upKey] ?? 'pending';
        const changed = staleUpstream.has(upKey);
        return (
          <span key={upKey} className="inline-flex min-w-0 items-center gap-1.5">
            {idx > 0 ? (
              <span aria-hidden="true" className="text-faint/60">
                →
              </span>
            ) : null}
            <a
              href={projectPath(projectId, upKey)}
              className={`inline-flex max-w-[260px] items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors ${
                changed
                  ? 'border-warning/50 bg-warning-soft text-warning hover:border-warning'
                  : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink'
              }`}
              title={changed ? `${upStage.label}已更新，建议同步重算当前阶段` : `跳转到 ${upStage.index}. ${upStage.label}`}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${changed ? 'bg-warning' : STATUS_DOT[status]}`} />
              <span className="shrink-0 font-medium text-ink">
                {upStage.index}. {upStage.label}
              </span>
              <span className="truncate">{anchorValue(upKey, overview)}</span>
              {changed ? <span className="shrink-0 font-semibold">已变</span> : null}
            </a>
          </span>
        );
      })}

      {hasCurrentArtifact && currentStage ? (
        <span className="inline-flex min-w-0 items-center gap-1.5 sm:ml-auto">
          <span className="shrink-0 text-faint">当前</span>
          <span className="truncate font-medium text-ink">
            {anchorValue(stage, overview)}
          </span>
        </span>
      ) : null}
    </div>
  );
}
