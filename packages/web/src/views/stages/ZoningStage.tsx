import { zoneExceedsSite } from '@archai/core';
import { useState } from 'react';
import { Pane } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { ZoneCanvas } from '../../components/ZoneCanvas.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import {
  useCreateMassing,
  useCreateZoning,
  useDeleteZoning,
  useDuplicateZoning,
  useMeta,
  useOverview,
  useProject,
  useSite,
  useZonings,
} from '../../lib/queries.js';
import { download, fileUrl } from '../../lib/api.js';
import { navigate } from '../../lib/router.js';
import type { Zone, Zoning } from '../../lib/types.js';
import { zoneRect } from '../../lib/zone-geometry.js';
import { ZoneEditor } from './ZoneEditor.js';

/** 分区矩形越出场地外接框的容差（米）。 */
const BOX_TOL_M = 0.01;

/** 场地边界的外接框；没有顶点时返回 null。只比范围，不判合规。 */
function boundaryBox(boundary: { x: number; y: number }[]) {
  if (!boundary.length) return null;
  return boundary.reduce(
    (box, p) => ({
      minX: Math.min(box.minX, p.x),
      maxX: Math.max(box.maxX, p.x),
      minY: Math.min(box.minY, p.y),
      maxY: Math.max(box.maxY, p.y),
    }),
    { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
  );
}

/** 一版分区的面积汇总：合计与最大区。 */
function ZoneTally({ zones }: { zones: Zone[] }) {
  const { total, largest } = zones.reduce(
    (acc, zone) => ({
      total: acc.total + zone.area,
      largest: !acc.largest || zone.area > acc.largest.area ? zone : acc.largest,
    }),
    { total: 0, largest: null as Zone | null },
  );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[11px] text-muted">
      <span>
        共 <strong className="num font-semibold text-ink">{zones.length}</strong> 区
      </span>
      <span>
        合计 <strong className="num font-semibold text-ink">{Math.round(total)}</strong> m²
      </span>
      <span>
        最大 <strong className="font-semibold text-ink">{largest ? largest.label : '—'}</strong>{' '}
        <span className="num">{Math.round(largest ? largest.area : 0)}</span> m²
      </span>
    </div>
  );
}

export function ZoningStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const project = useProject(projectId);
  const site = useSite(projectId);
  const zonings = useZonings(projectId);
  const overview = useOverview(projectId);
  const meta = useMeta();
  const staleZoning = overview.data?.stale?.zoning;
  const create = useCreateZoning(projectId);
  const createMassing = useCreateMassing(projectId);
  const remove = useDeleteZoning(projectId);
  const duplicate = useDuplicateZoning(projectId);
  const [name, setName] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [liftingId, setLiftingId] = useState<number | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const { askConfirm, dialog } = useConfirmDialog();

  const liftToMassing = (z: Zoning) => {
    setLiftingId(z.id);
    createMassing.mutate(
      { zoning_id: z.id },
      {
        onSuccess: () => {
          setLiftingId(null);
          notify({ tone: 'ok', title: `已由分区「${z.name}」生成体块` });
          navigate({ name: 'project', projectId, stage: 'massing' });
        },
        onError: () => setLiftingId(null),
      },
    );
  };

  // 列表按最新一版在前，故第一项即最新版；只做只读比对，不触发额外请求。
  const latestZoning = zonings.data?.[0] ?? null;
  const siteAreaRounded = site.data ? Math.round(site.data.area) : null;
  const zoningAreaRounded = latestZoning ? Math.round(latestZoning.site_area) : null;
  const areaKnown = siteAreaRounded !== null && zoningAreaRounded !== null;
  const areaMatch = areaKnown && siteAreaRounded === zoningAreaRounded;
  const areaMismatch = areaKnown && siteAreaRounded !== zoningAreaRounded;

  // 粗粒度只读提示：分区矩形是否越出场地外接框；只比外接框范围，不判合规。
  const siteBox = site.data ? boundaryBox(site.data.boundary) : null;
  const zonesOutsideBox =
    siteBox && latestZoning
      ? latestZoning.zones.filter((z) => {
          const r = zoneRect(z, latestZoning.site_w, latestZoning.site_d);
          return (
            r.x < siteBox.minX - BOX_TOL_M ||
            r.x + r.w > siteBox.maxX + BOX_TOL_M ||
            r.y < siteBox.minY - BOX_TOL_M ||
            r.y + r.h > siteBox.maxY + BOX_TOL_M
          );
        }).length
      : 0;

  // 精确判定：分区多边形/角点是否落在场地边界内（含洞，自动对齐非零原点）。
  const siteBoundary = site.data?.boundary ?? null;
  const siteHoles = site.data?.holes ?? [];
  const zonesOutsidePoly =
    siteBoundary && latestZoning && siteBoundary.length >= 3
      ? latestZoning.zones.filter((z) => zoneExceedsSite(z, siteBoundary, siteHoles)).length
      : 0;

  const generate = () => {
    const baseSiteData = { ...(project.data?.site_data ?? {}) } as Record<string, unknown>;
    if (site.data && site.data.boundary.length >= 3) {
      // 场地已存在时由后端直接读取第 1 阶段 sites.boundary 尺寸与净面积，不带入旧 site_data 尺寸。
      delete baseSiteData.width;
      delete baseSiteData.depth;
      delete baseSiteData.area;
    }
    create.mutate(
      {
        brief: project.data?.brief ?? '',
        site: project.data?.site ?? '',
        site_data: baseSiteData,
        name,
      },
      {
        onSuccess: () => {
          setName('');
          notify({ tone: 'ok', title: '已生成一版新分区' });
        },
      },
    );
  };

  return (
    <div className="grid w-full min-w-0 gap-3.5">
      <div className="grid gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-md">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="分区名（可留空）"
              maxLength={80}
            />
            <Button variant="primary" size="sm" onClick={generate} disabled={create.isPending}>
              {create.isPending ? '生成中…' : '生成一版'}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:ml-auto">
            {site.data ? (
              <>
                <span className="text-muted">
                  场地 <strong className="num font-medium text-ink">{site.data.area}</strong> ㎡ ·{' '}
                  <span className="num">{site.data.boundary.length}</span> 点
                  {areaMatch ? ' · 面积一致' : ''}
                </span>
                {areaMismatch ? (
                  <span className="rounded bg-warning-soft px-1.5 py-0.5 text-warning">
                    场地 {siteAreaRounded} ㎡ ≠ 分区 {zoningAreaRounded} ㎡
                  </span>
                ) : null}
                {zonesOutsideBox > 0 ? (
                  <span className="rounded bg-warning-soft px-1.5 py-0.5 text-warning">
                    {zonesOutsideBox} 区超外接框
                  </span>
                ) : null}
                {zonesOutsidePoly ? (
                  <span className="rounded bg-warning-soft px-1.5 py-0.5 text-warning">
                    {zonesOutsidePoly} 区越界
                  </span>
                ) : null}
              </>
            ) : null}
            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              aria-expanded={showInfo}
              className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            >
              {showInfo ? '收起说明' : '说明'}
            </button>
          </div>
        </div>

        {showInfo ? (
          <div className="border-t border-line pt-2 text-[11.5px] leading-relaxed text-muted">
            按任务书与基地做确定性排布；不规则场地红线与内洞会在生成时自动裁剪出贴合多边形，编辑器内也支持一键「贴合红线裁剪」；面积、导出 SVG 与 revision 均由后端在保存时按真实多边形重算。
            类型表：{(meta.data?.zoneKinds ?? []).map((k) => k.label).join(' / ') || '…'}。面积是几何计算值，不是规范合规判定。
          </div>
        ) : null}

        {create.error ? <ErrorNote error={create.error} /> : null}
      </div>

      {Array.isArray((project.data?.site_data as Record<string, unknown> | undefined)?.debateDecisions) &&
      ((project.data?.site_data as Record<string, unknown>).debateDecisions as unknown[]).length > 0 ? (
        <div className="grid gap-1.5 rounded-xl border border-accent/30 bg-accent-soft/35 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="eyebrow text-accent-strong">已承接第 4 阶段设计决策单</span>
            <span className="text-[10.5px] text-muted">生成分区时已自动带入以下核心原则与约束</span>
          </div>
          {(
            (project.data?.site_data as Record<string, unknown>).debateDecisions as {
              debateId?: number;
              direction?: string;
              resolution?: string;
              spacePrinciples?: string[];
              hardConstraints?: string[];
            }[]
          )
            .slice(0, 2)
            .map((dec, idx) => (
              <div key={dec.debateId ?? idx} className="grid gap-0.5 text-[11.5px] text-ink">
                <span className="font-medium">
                  • {dec.direction || '已锁定决策'}：{dec.resolution}
                </span>
                {(dec.spacePrinciples?.length ?? 0) > 0 ? (
                  <span className="pl-3 text-[11px] text-muted">
                    空间原则：{dec.spacePrinciples?.join('；')}
                  </span>
                ) : null}
                {(dec.hardConstraints?.length ?? 0) > 0 ? (
                  <span className="pl-3 text-[11px] text-muted">
                    红线约束：{dec.hardConstraints?.join('；')}
                  </span>
                ) : null}
              </div>
            ))}
        </div>
      ) : null}

      {staleZoning && zonings.data && zonings.data.length > 0 ? (
        <Callout tone="warn" title="上游场地或任务书已更新，当前分区可能已过期">
          <span>{staleZoning.reasons.join('；')}</span>
          <span className="ml-2 inline-flex flex-wrap items-center gap-2 align-middle">
            <Button size="sm" variant="primary" onClick={generate} disabled={create.isPending}>
              {create.isPending ? '重算中…' : '按最新条件重算分区'}
            </Button>
          </span>
        </Callout>
      ) : null}

      {zonings.isPending ? (
        <p className="py-8 text-center text-sm text-faint">读取中…</p>
      ) : zonings.error ? (
        <ErrorNote error={zonings.error} />
      ) : zonings.data.length === 0 ? (
        <Pane role="supporting">
          <Empty>还没有分区。点上面的「生成一版」。</Empty>
          <div className="grid gap-1 border-t border-line px-4 py-3">
            <p className="text-[11px] text-muted">先生成：上面的「生成一版」会按任务书与基地做确定性排布。</p>
            <p className="text-[11px] text-muted">上一阶段：任务书写了设计任务与面积，分区才会按关键词分。</p>
          </div>
        </Pane>
      ) : (
        zonings.data.map((z) => {
          // 本版逐区判定：分区多边形/角点是否落在场地边界内（含洞）。
          const boundary = site.data?.boundary;
          const holes = site.data?.holes ?? [];
          const outCount =
            boundary && boundary.length >= 3
              ? z.zones.filter((zone) => zoneExceedsSite(zone, boundary, holes)).length
              : 0;
          const editing = openId === z.id;
          return (
            <Pane
              key={z.id}
              role="primary"
              eyebrow={editing ? '编辑模式 · 主画布 + 检查器' : '分区方案'}
              title={
                <>
                  {z.name}
                  {outCount > 0 ? <span className="ml-2 text-[11px] text-warning">⚠ {outCount} 越界</span> : null}
                </>
              }
              note={`${z.zone_count} 个分区 · 基地 ${z.site_w}×${z.site_d} m · ${z.site_area} ㎡ · revision ${z.revision}`}
              actions={
                <>
                  {outCount > 0 ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        openAgentDrawerWithPrompt(
                          `分区方案「${z.name}」有 ${outCount} 个功能区越出场地红线，请结合场地边界与任务书重新排布功能分区并核对面积预算`,
                          { autoRun: true },
                        )
                      }
                    >
                      让 Agent 优化越界
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => liftToMassing(z)}
                    disabled={createMassing.isPending}
                  >
                    {liftingId === z.id ? '生成中…' : '生成体块 →'}
                  </Button>
                  <Button size="sm" onClick={() => download(fileUrl.zoningSvg(z.id), `zoning-${z.id}.svg`)}>
                    导出 SVG
                  </Button>
                  <Button
                    size="sm"
                    onClick={() =>
                      duplicate.mutate(z.id, {
                        onSuccess: () => notify({ tone: 'ok', title: `已复制分区「${z.name}」` }),
                      })
                    }
                    disabled={duplicate.isPending}
                  >
                    复制
                  </Button>
                  <Button size="sm" variant={editing ? 'primary' : undefined} onClick={() => setOpenId(editing ? null : z.id)}>
                    {editing ? '收起' : '编辑'}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      const ok = await askConfirm({
                        title: '删除分区',
                        message: `删除分区「${z.name}」？`,
                        confirmLabel: '删除',
                      });
                      if (ok) {
                        remove.mutate(z.id, {
                          onSuccess: () => notify({ tone: 'ok', title: `已删除分区「${z.name}」` }),
                        });
                      }
                    }}
                  >
                    删除
                  </Button>
                </>
              }
              bodyClassName="grid gap-3.5 p-4"
            >
              {editing ? null : <ZoneTally zones={z.zones} />}
              {editing ? (
                <ZoneEditor
                  zoning={z}
                  projectId={projectId}
                  kindOptions={meta.data?.zoneKinds ?? []}
                  siteBoundary={site.data ? site.data.boundary : undefined}
                  siteHoles={site.data ? site.data.holes : undefined}
                />
              ) : (
                <ZoneCanvas
                  zones={z.zones}
                  siteW={z.site_w}
                  siteD={z.site_d}
                  siteArea={z.site_area}
                  siteBoundary={site.data ? site.data.boundary : undefined}
                  siteHoles={site.data ? site.data.holes : undefined}
                  readOnly
                />
              )}
              {z.legacy_note ? <Callout tone="warn">{z.legacy_note}</Callout> : null}
              {z.analysis ? (
                <div className="rounded-lg border border-line bg-surface-2/50 px-3.5 py-2.5">
                  <Label>分析</Label>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">{z.analysis}</p>
                </div>
              ) : null}
            </Pane>
          );
        })
      )}
      {createMassing.error ? <ErrorNote error={createMassing.error} /> : null}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {duplicate.error ? <ErrorNote error={duplicate.error} /> : null}
      {dialog}
    </div>
  );
}
