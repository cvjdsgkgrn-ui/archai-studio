import { pointInSite } from '@archai/core';
import { useState } from 'react';
import { Button } from '../../components/Button.js';
import { Card, CardHead, Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label } from '../../components/Field.js';
import { ZoneCanvas } from '../../components/ZoneCanvas.js';
import {
  useCreateZoning,
  useDeleteZoning,
  useDuplicateZoning,
  useMeta,
  useProject,
  useSite,
  useZonings,
} from '../../lib/queries.js';
import { download, fileUrl } from '../../lib/api.js';
import type { Zone } from '../../lib/types.js';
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
    <div className="text-[11px] text-muted">
      共 {zones.length} 区 · 合计 <span className="tabular-nums">{Math.round(total)}</span> m² · 最大{' '}
      {largest ? largest.label : '—'} <span className="tabular-nums">{Math.round(largest ? largest.area : 0)}</span> m²
    </div>
  );
}

export function ZoningStage({ projectId }: { projectId: number }) {
  const project = useProject(projectId);
  const site = useSite(projectId);
  const zonings = useZonings(projectId);
  const meta = useMeta();
  const create = useCreateZoning(projectId);
  const remove = useDeleteZoning(projectId);
  const duplicate = useDuplicateZoning(projectId);
  const [name, setName] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const { askConfirm, dialog } = useConfirmDialog();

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

  // 精确判定：分区的四个角点是否都落在场地边界内（含洞）。与外接框提示互补，不替代它。
  const siteBoundary = site.data?.boundary ?? null;
  const siteHoles = site.data?.holes ?? [];
  const zonesOutsidePoly =
    siteBoundary && latestZoning && siteBoundary.length >= 3
      ? latestZoning.zones.filter((z) => {
          const siteD = latestZoning.site_d;
          const r = zoneRect(z, latestZoning.site_w, siteD);
          // zoneRect 的 y 是画布向下；世界 Y 向上 = siteD - (r.y + r.h)。
          const corners = [
            { x: r.x, y: siteD - (r.y + r.h) },
            { x: r.x + r.w, y: siteD - (r.y + r.h) },
            { x: r.x + r.w, y: siteD - r.y },
            { x: r.x, y: siteD - r.y },
          ];
          return !corners.every((c) => pointInSite(c, siteBoundary, siteHoles));
        }).length
      : 0;

  const generate = () => {
    const baseSiteData = { ...(project.data?.site_data ?? {}) } as Record<string, unknown>;
    if (site.data && site.data.boundary.length >= 3) {
      // 场地已存在时由后端直接读取第 1 阶段 sites.boundary 尺寸与净面积，不带入旧 site_data 尺寸。
      delete baseSiteData.width;
      delete baseSiteData.depth;
      delete baseSiteData.area;
    }
    create.mutate({
      brief: project.data?.brief ?? '',
      site: project.data?.site ?? '',
      site_data: baseSiteData,
      name,
    });
  };

  return (
    <div className="grid max-w-6xl gap-4">
      <Card>
        <CardHead title="生成分区" note="按任务书与基地做确定性排布；同一份输入每次结果相同" />
        <div className="flex flex-col gap-2 p-4 sm:flex-row">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="分区名（可留空）" maxLength={80} />
          <Button variant="primary" onClick={generate} disabled={create.isPending}>
            {create.isPending ? '生成中…' : '生成一版'}
          </Button>
        </div>
        {create.error ? <div className="px-4 pb-4"><ErrorNote error={create.error} /></div> : null}
      </Card>

      {site.data ? (
        <div>
          <div className="text-[11px] text-muted">
            第 1 阶段 场地：{site.data.area} ㎡ · {site.data.boundary.length} 个顶点{areaMatch ? ' · 与分区基地面积一致' : ''}
          </div>
          {areaMismatch ? (
            <div className="text-[11px] text-warning">
              场地面积 {siteAreaRounded} ㎡ 与分区基地 {zoningAreaRounded} ㎡ 不一致
            </div>
          ) : null}
          {zonesOutsideBox > 0 ? (
            <div className="text-[11px] text-warning">{zonesOutsideBox} 个分区超出场地外接框</div>
          ) : null}
          {zonesOutsidePoly ? (
            <div className="text-[11px] text-warning">{zonesOutsidePoly} 个分区有角点落在场地边界外</div>
          ) : null}
        </div>
      ) : null}

      <Callout tone="info" title="关于这块图">
        画布由前端按 core 的矩形数据重画，拖动只改矩形、不重算几何；面积、导出 SVG、revision 都由后端在保存时重算。
        类型表：{(meta.data?.zoneKinds ?? []).map((k) => k.label).join(' / ') || '…'}。面积是几何计算值，不是规范合规判定。
      </Callout>

      {zonings.isPending ? (
        <p className="py-8 text-center text-sm text-neutral-400">读取中…</p>
      ) : zonings.error ? (
        <ErrorNote error={zonings.error} />
      ) : zonings.data.length === 0 ? (
        <Card>
          <Empty>还没有分区。点上面的「生成一版」。</Empty>
          <div className="grid gap-1 px-4 pb-4">
            <p className="text-[11px] text-muted">先生成：上面的「生成一版」会按任务书与基地做确定性排布。</p>
            <p className="text-[11px] text-muted">上一阶段：任务书写了设计任务与面积，分区才会按关键词分。</p>
          </div>
        </Card>
      ) : (
        zonings.data.map((z) => {
          // 本版逐区判定：四角点是否都落在场地边界内（含洞），口径与上方 zonesOutsidePoly 一致。
          const boundary = site.data?.boundary;
          const holes = site.data?.holes ?? [];
          const siteD = z.site_d;
          const polyOut = (zone: { x: number; y: number; w: number; h: number }) => {
            if (!boundary || boundary.length < 3) return false;
            const r = zoneRect(zone, z.site_w, siteD);
            const corners = [
              { x: r.x, y: siteD - (r.y + r.h) },
              { x: r.x + r.w, y: siteD - (r.y + r.h) },
              { x: r.x + r.w, y: siteD - r.y },
              { x: r.x, y: siteD - r.y },
            ];
            return !corners.every((c) => pointInSite(c, boundary, holes));
          };
          const outCount = z.zones.filter(polyOut).length;
          return (
            <Card key={z.id}>
              <CardHead
                title={
                  <>
                    {z.name}
                    {outCount > 0 ? <span className="ml-2 text-[11px] text-warning">⚠ {outCount} 越界</span> : null}
                  </>
                }
                note={`${z.zone_count} 个分区 · 基地 ${z.site_w}×${z.site_d} m · ${z.site_area} ㎡ · revision ${z.revision}`}
                actions={
                  <>
                    <Button size="sm" onClick={() => download(fileUrl.zoningSvg(z.id), `zoning-${z.id}.svg`)}>
                      导出 SVG
                    </Button>
                    <Button size="sm" onClick={() => duplicate.mutate(z.id)} disabled={duplicate.isPending}>
                      复制
                    </Button>
                    <Button size="sm" onClick={() => setOpenId(openId === z.id ? null : z.id)}>
                      {openId === z.id ? '收起' : '编辑'}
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
                        if (ok) remove.mutate(z.id);
                      }}
                    >
                      删除
                    </Button>
                  </>
                }
              />
              <div className="grid gap-3 p-4">
                <ZoneTally zones={z.zones} />
                {openId === z.id ? (
                  <ZoneEditor zoning={z} projectId={projectId} kindOptions={meta.data?.zoneKinds ?? []} />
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
                  <div>
                    <Label>分析</Label>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-neutral-600">{z.analysis}</p>
                  </div>
                ) : null}
              </div>
            </Card>
          );
        })
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {duplicate.error ? <ErrorNote error={duplicate.error} /> : null}
      {dialog}
    </div>
  );
}
