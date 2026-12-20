import { footprintOf, gfaOf, pointInSite } from '@archai/core';
import { lazy, Suspense, useState } from 'react';
import { Button } from '../../components/Button.js';
import { Card, CardHead, Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Label, Select } from '../../components/Field.js';
import {
  useCreateMassing,
  useDeleteMassing,
  useMassings,
  useSite,
  useUpdateMassing,
  useZonings,
} from '../../lib/queries.js';
import { download, fileUrl } from '../../lib/api.js';
import type { Massing } from '../../lib/types.js';

// three.js 只进体块阶段，首屏不背这份体积。
const MassingViewer = lazy(() =>
  import('../../components/MassingViewer.js').then((m) => ({ default: m.MassingViewer })),
);

/** 体块：层数/层高可改，导出五种格式。所有数字来自后端。 */
function Exports({ massing }: { massing: Massing }) {
  const [facadeStyle, setFacadeStyle] = useState('fin');
  return (
    <div className="grid gap-2">
      <Label hint="每种格式给谁用，决定导到哪个软件">导出</Label>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => download(fileUrl.massingObj(massing.id), `massing-${massing.id}.obj`)}>
          OBJ（逐层）
        </Button>
        <Button size="sm" onClick={() => download(fileUrl.massingObj(massing.id, 'envelope'), `massing-${massing.id}-envelope.obj`)}>
          OBJ（包络）
        </Button>
        <Button size="sm" onClick={() => download(fileUrl.massingDxf(massing.id), `massing-${massing.id}.dxf`)}>
          DXF 平面（毫米）
        </Button>
        <Button size="sm" onClick={() => download(fileUrl.massingIfc(massing.id), `massing-${massing.id}.ifc`)}>
          IFC4
        </Button>
        <Button size="sm" onClick={() => download(fileUrl.massingAxo(massing.id), `axo-${massing.id}.svg`)}>
          轴测 SVG
        </Button>
        <Button size="sm" onClick={() => download(fileUrl.massingSection(massing.id, 'ns'), `section-ns-${massing.id}.svg`)}>
          横剖 SVG
        </Button>
        <Button size="sm" onClick={() => download(fileUrl.massingSection(massing.id, 'ew'), `section-ew-${massing.id}.svg`)}>
          纵剖 SVG
        </Button>
      </div>
      <div className="flex items-end gap-1.5">
        <div className="w-32">
          <Label>表皮样式</Label>
          <Select
            value={facadeStyle}
            onChange={(e) => setFacadeStyle((e.target as HTMLSelectElement).value)}
            options={[
              { value: 'fin', label: '竖向翼片' },
              { value: 'eave', label: '水平挑檐' },
              { value: 'louver', label: '百叶' },
            ]}
          />
        </div>
        <Button
          size="sm"
          onClick={() => download(fileUrl.massingFacadeObj(massing.id, facadeStyle), `facade-${massing.id}.obj`)}
        >
          导出表皮 OBJ
        </Button>
      </div>
      <p className="text-[11px] text-neutral-400">
        OBJ 用米（SketchUp / Rhino / Blender），DXF 用毫米（AutoCAD / 中望 / 浩辰），IFC4 用米（Revit / ArchiCAD）。单位不一致是刻意的。
      </p>
      <p className="text-[11px] text-neutral-400">
        DXF 只出平面图：每层一个闭合多边形（矩形或异形轮廓），按「体块-层 / 楼板-层」分图层，z 恒 0。
        要看三维体量请用 IFC4 或 OBJ —— DXF 里没有真正的实体，塞进去的只是一堆面片。
      </p>
    </div>
  );
}

/** 退台收进量：米制，每层一个 {n,s,e,w}。core normalizeInsets 未给时视为全 0（每层同一轮廓）。 */
type Inset = { n: number; s: number; e: number; w: number };
type BlockWithInsets = Massing['blocks'][number] & { insets?: Inset[] };

/** 表格「退台」列：只显示首层四边收进；逐层不同时用 title 提示。 */
function InsetCell({ block }: { block: Massing['blocks'][number] }) {
  const insets = (block as BlockWithInsets).insets;
  const first = insets?.[0];
  const text =
    first && (first.n || first.s || first.e || first.w)
      ? `N${first.n} S${first.s} E${first.e} W${first.w}`
      : '—';
  const varies =
    !!first &&
    insets.some((x) => x.n !== first.n || x.s !== first.s || x.e !== first.e || x.w !== first.w);
  return (
    <td className="py-1 pr-2 text-[10.5px] tabular-nums text-neutral-600" title={varies ? '显示首层收进' : undefined}>
      {text}
    </td>
  );
}

function adjustmentText(list: NonNullable<Massing['adjustments']>): string {
  return list
    .slice(0, 6)
    .map((a) => `${a.target || '体块'} 的 ${a.field}：${String(a.requested)} → ${String(a.applied)}（${a.reason}）`)
    .join('；');
}

function BlockEditor({
  massing,
  projectId,
  site,
}: {
  massing: Massing;
  projectId: number;
  site: { boundary?: { x: number; y: number }[]; holes?: { x: number; y: number }[][] } | null;
}) {
  const update = useUpdateMassing(projectId);

  // 与 g46 同一口径：四个角点全部落在场地内（含洞口扣减）才算不越界。
  const outside = (b: Massing['blocks'][number]) => {
    const boundary = site?.boundary;
    if (!boundary || boundary.length < 3) return false;
    const corners = [
      { x: b.ox, y: b.oy },
      { x: b.ox + b.mW, y: b.oy },
      { x: b.ox + b.mW, y: b.oy + b.mD },
      { x: b.ox, y: b.oy + b.mD },
    ];
    return !corners.every((c) => pointInSite(c, boundary, site?.holes ?? []));
  };

  const [layers, setLayers] = useState<Record<string, number>>(() =>
    Object.fromEntries(massing.blocks.map((b) => [b.id, b.layers])),
  );
  const [heights, setHeights] = useState<Record<string, number>>(() =>
    Object.fromEntries(massing.blocks.map((b) => [b.id, b.floorH])),
  );

  // 初始值取第一块第一层：用的是初始 massing，之后后端回写也不会把输入框顶回去。
  const [setback, setSetback] = useState<Inset>(() => {
    const f = (massing.blocks[0] as BlockWithInsets | undefined)?.insets?.[0];
    return { n: f?.n ?? 0, s: f?.s ?? 0, e: f?.e ?? 0, w: f?.w ?? 0 };
  });

  // 整版退台：每块按自己的层数铺满 insets，直接吃 patch，不走 save 的差异合并。
  const applySetback = (value: Inset) => {
    const blocks = massing.blocks.map((b) => ({
      ...b,
      insets: Array.from({ length: b.layers }, () => ({ ...value })),
    }));
    update.mutate({ id: massing.id, patch: { blocks } });
  };

  // 逐层编辑：一次只开一个块，layerInsets 长度按该块生效层数铺。
  const [layerBlockId, setLayerBlockId] = useState<string | null>(null);
  const [layerInsets, setLayerInsets] = useState<Inset[]>([]);

  const openLayerEditor = (b: Massing['blocks'][number]) => {
    const effLayers = layers[b.id] ?? b.layers;
    const src = (b as BlockWithInsets).insets ?? [];
    setLayerInsets(Array.from({ length: effLayers }, (_, i) => ({ ...(src[i] ?? { n: 0, s: 0, e: 0, w: 0 }) })));
    setLayerBlockId(b.id);
  };

  const patchLayer = (i: number, k: keyof Inset, value: number) => {
    setLayerInsets((prev) =>
      prev.map((row, j) => {
        if (j !== i) return row;
        const next: Inset = { n: row.n, s: row.s, e: row.e, w: row.w };
        next[k] = value;
        return next;
      }),
    );
  };

  const applyLayerInsets = () => {
    if (layerBlockId === null) return;
    update.mutate({
      id: massing.id,
      patch: {
        blocks: massing.blocks.map((x) => (x.id === layerBlockId ? { ...x, insets: layerInsets } : x)),
      },
    });
  };

  const layerBlock =
    layerBlockId === null ? undefined : massing.blocks.find((x) => x.id === layerBlockId);

  const changed = massing.blocks.filter(
    (b) => layers[b.id] !== b.layers || heights[b.id] !== b.floorH,
  );

  const save = () => {
    const blocks = massing.blocks.map((b) =>
      layers[b.id] !== b.layers
        ? { ...b, layers: layers[b.id], floorH: heights[b.id] }
        : heights[b.id] !== b.floorH
          ? { ...b, floorH: heights[b.id] }
          : b,
    );
    update.mutate({ id: massing.id, patch: { blocks } });
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2">
        <span className="text-[11px] font-semibold text-ink">退台（米，每层统一）</span>
        {(['n', 's', 'e', 'w'] as const).map((k) => (
          <label key={k} className="flex items-center gap-1 text-[11px] uppercase text-muted">
            <span>{k}</span>
            <input
              type="number"
              step={0.1}
              min={0}
              max={12}
              value={setback[k]}
              onChange={(e) => setSetback((prev) => ({ ...prev, [k]: Number(e.target.value) }))}
              className="w-14 rounded border border-neutral-200 px-1 py-0.5 tabular-nums"
            />
          </label>
        ))}
        <Button size="sm" variant="secondary" onClick={() => applySetback(setback)} disabled={update.isPending}>
          应用
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            const zero: Inset = { n: 0, s: 0, e: 0, w: 0 };
            setSetback(zero);
            applySetback(zero);
          }}
          disabled={update.isPending}
        >
          清除
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-left text-neutral-500">
            <tr className="border-b border-neutral-200">
              <th className="py-1.5 pr-2 font-medium">体块</th>
              <th className="py-1.5 pr-2 font-medium">宽×深</th>
              <th className="whitespace-nowrap py-1.5 pr-2 font-medium">占地</th>
              <th className="py-1.5 pr-2 font-medium">层数</th>
              <th className="py-1.5 pr-2 font-medium">层高</th>
              <th className="py-1.5 pr-2 font-medium">总高</th>
              <th className="whitespace-nowrap py-1.5 pr-2 font-medium">楼面</th>
              <th className="py-1.5 pr-2 font-medium">底标高</th>
              <th className="py-1.5 pr-2 font-medium">Level</th>
              <th className="py-1.5 pr-2 font-medium">退台</th>
              <th className="py-1.5 pr-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {massing.blocks.map((b) => (
              <tr key={b.id} className="border-b border-neutral-100">
                <td className="py-1 pr-2 font-medium text-neutral-800">
                  {b.label}
                  {b.polygon && b.polygon.length >= 3 ? (
                    <span
                      className="ml-1 rounded bg-surface-2 px-1 py-0.5 text-[9.5px] font-normal text-muted"
                      title={`多边形轮廓（${b.polygon.length} 顶点）`}
                    >
                      异形
                    </span>
                  ) : null}
                  {outside(b) ? (
                    <span className="ml-1 text-[10px] text-warning" title="角点落在场地边界外">
                      ⚠
                    </span>
                  ) : null}
                </td>
                <td className="py-1 pr-2 tabular-nums text-neutral-600">
                  {b.mW}×{b.mD}
                </td>
                <td className="py-1 pr-2 whitespace-nowrap tabular-nums text-neutral-600">
                  {Math.round(footprintOf(b, 0).area)} ㎡
                </td>
                <td className="py-1 pr-2">
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={layers[b.id] ?? b.layers}
                    onChange={(e) => setLayers((prev) => ({ ...prev, [b.id]: Number(e.target.value) }))}
                    className="w-14 rounded border border-neutral-200 px-1 py-0.5 tabular-nums"
                  />
                </td>
                <td className="py-1 pr-2">
                  <input
                    type="number"
                    min={2}
                    max={8}
                    step={0.1}
                    value={heights[b.id] ?? b.floorH}
                    onChange={(e) => setHeights((prev) => ({ ...prev, [b.id]: Number(e.target.value) }))}
                    className="w-14 rounded border border-neutral-200 px-1 py-0.5 tabular-nums"
                  />
                </td>
                <td className="py-1 pr-2 tabular-nums text-neutral-600">
                  {(layers[b.id] ?? b.layers) * (heights[b.id] ?? b.floorH) > 0
                    ? Math.round((layers[b.id] ?? b.layers) * (heights[b.id] ?? b.floorH) * 100) / 100
                    : b.mH}
                </td>
                <td className="py-1 pr-2 whitespace-nowrap tabular-nums text-neutral-600">
                  {Math.round(
                    gfaOf({ ...b, layers: layers[b.id] ?? b.layers }).actual,
                  )} ㎡
                </td>
                <td className="py-1 pr-2 tabular-nums text-neutral-600">{b.baseElev}</td>
                <td className="py-1 pr-2 text-neutral-500">{b.levelName ?? b.levelId ?? '—'}</td>
                <InsetCell block={b} />
                <td className="py-1 pl-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openLayerEditor(b)}
                    title="每层四边收进可单独设"
                  >
                    逐层
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {layerBlockId !== null && layerBlock ? (
        <div className="grid gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2">
          <div className="text-[11px] font-semibold text-ink">
            逐层退台 — {layerBlock.label}（{layerInsets.length} 层）
          </div>
          <div className="grid gap-1">
            {layerInsets.map((row, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <span className="w-14 text-[11px] tabular-nums text-muted">第 {i + 1} 层</span>
                {(['n', 's', 'e', 'w'] as const).map((k) => (
                  <label key={k} className="flex items-center gap-1 text-[11px] uppercase text-muted">
                    <span>{k}</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={12}
                      value={row[k]}
                      onChange={(e) => patchLayer(i, k, Number(e.target.value))}
                      className="w-14 rounded border border-neutral-200 px-1 py-0.5 tabular-nums"
                    />
                  </label>
                ))}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={applyLayerInsets} disabled={update.isPending}>
              应用
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setLayerBlockId(null);
                setLayerInsets([]);
              }}
            >
              取消
            </Button>
            <span className="text-[11px] text-neutral-400">
              逐层设置只改这个块；整版退台面板仍会覆盖全部层。
            </span>
          </div>
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <Button variant="primary" size="sm" onClick={save} disabled={!changed.length || update.isPending}>
          {update.isPending ? '保存中…' : `保存（${changed.length} 处改动）`}
        </Button>
        <span className="text-xs text-neutral-400">改层数会重算总高与 GFA；改 Level 标高会整层联动。</span>
      </div>
      {update.data?.adjustments?.length ? (
        <Callout tone="warn" title={`后端夹紧了 ${update.data.adjustments.length} 处`}>
          {adjustmentText(update.data.adjustments)}
          {update.data.adjustments.length > 6 ? ` 等 ${update.data.adjustments.length} 处` : ''}。
        </Callout>
      ) : null}
      {update.error ? <ErrorNote error={update.error} /> : null}
    </div>
  );
}

export function MassingStage({ projectId }: { projectId: number }) {
  const massings = useMassings(projectId);
  const zonings = useZonings(projectId);
  const site = useSite(projectId);
  const create = useCreateMassing(projectId);
  const remove = useDeleteMassing(projectId);
  const [zoningId, setZoningId] = useState<string>('');
  const [openId, setOpenId] = useState<number | null>(null);
  const { askConfirm, dialog } = useConfirmDialog();

  // 列表按最新一版在前，故第一项即最新版；只做只读比对，不触发额外请求。
  const latestMassing = massings.data?.[0] ?? null;
  const siteAreaRounded = site.data ? Math.round(site.data.area) : null;
  const massingSiteArea = latestMassing ? Number(latestMassing.rules.site?.area) : Number.NaN;
  const massingAreaRounded = Number.isFinite(massingSiteArea) ? Math.round(massingSiteArea) : null;
  const areaKnown = siteAreaRounded !== null && massingAreaRounded !== null;
  const areaMatch = areaKnown && siteAreaRounded === massingAreaRounded;
  const areaMismatch = areaKnown && siteAreaRounded !== massingAreaRounded;

  // ox/oy 已经是米制、Y 向上、西南角原点，和场地边界同一坐标系，不用再翻 Y。
  const siteBoundary = site.data?.boundary ?? null;
  const blocksOutside =
    siteBoundary && siteBoundary.length >= 3 && massings.data?.[0]
      ? massings.data[0].blocks.filter((b) => {
          const corners = [
            { x: b.ox, y: b.oy },
            { x: b.ox + b.mW, y: b.oy },
            { x: b.ox + b.mW, y: b.oy + b.mD },
            { x: b.ox, y: b.oy + b.mD },
          ];
          return !corners.every((c) => pointInSite(c, siteBoundary, site.data?.holes ?? []));
        }).length
      : 0;

  const generate = () => {
    create.mutate({ zoning_id: zoningId ? Number(zoningId) : null });
  };

  return (
    <div className="grid max-w-5xl min-w-0 gap-4 [&>*]:min-w-0">
      {site.data ? (
        <div>
          <div className="text-[11px] text-muted">
            第 1 阶段 场地：{site.data.area} ㎡ · {site.data.boundary.length} 个顶点{areaMatch ? ' · 与体块基地面积一致' : ''}
          </div>
          {blocksOutside ? (
            <div className="text-[11px] text-warning">{blocksOutside} 个体块有角点落在场地边界外</div>
          ) : null}
          {areaMismatch ? (
            <div className="text-[11px] text-warning">
              场地面积 {siteAreaRounded} ㎡ 与体块基地 {massingAreaRounded} ㎡ 不一致
            </div>
          ) : null}
        </div>
      ) : null}
      <Card>
        <CardHead title="生成体块" note="把分区抬成米制体块；不选分区就用最新一版" />
        <div className="flex items-end gap-2 p-4">
          <div className="w-full sm:w-64">
            <Label>来源分区</Label>
            <Select
              value={zoningId}
              onChange={(e) => setZoningId((e.target as HTMLSelectElement).value)}
              options={[
                { value: '', label: '（最新一版）' },
                ...(zonings.data ?? []).map((z) => ({ value: String(z.id), label: z.name })),
              ]}
            />
          </div>
          <Button variant="primary" onClick={generate} disabled={create.isPending}>
            {create.isPending ? '生成中…' : '生成体块'}
          </Button>
        </div>
        {create.error ? <div className="px-4 pb-4"><ErrorNote error={create.error} /></div> : null}
      </Card>

      <Callout tone="info" title="关于这些数字">
        层数、层高、GFA、容积率全部由后端确定性推导，前端只显示。体块若挂着分区，基地尺寸取分区；
        分区删了也不会错——生成时把基地快照写进了 rules。
      </Callout>

      {massings.isPending ? (
        <p className="py-8 text-center text-sm text-neutral-400">读取中…</p>
      ) : massings.error ? (
        <ErrorNote error={massings.error} />
      ) : massings.data.length === 0 ? (
        <Card>
          <Empty>
            还没有体块。先有一版分区，再点上面的「生成体块」。
            <p className="mt-1 text-[11px] text-muted">上一阶段：分区（第 5 阶段）先生成一版。</p>
            <p className="mt-1 text-[11px] text-muted">生成后可以改层数、层高与退台，导出 OBJ / DXF / IFC。</p>
          </Empty>
        </Card>
      ) : (
        massings.data.map((m) => (
          <Card key={m.id}>
            <CardHead
              title={m.name}
              note={`${m.blocks.length} 块 · ${m.levels.length} 个 Level · GFA ${m.total_floor_area} ㎡ · 最高 ${
                m.rules.summary?.maxHeight ?? '?'
              } m · FAR ${m.rules.summary?.far ?? '?'} · 修订 ${m.revision ?? 1}`}
              actions={
                <>
                  <Button size="sm" onClick={() => setOpenId(openId === m.id ? null : m.id)}>
                    {openId === m.id ? '收起' : '编辑层数'}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      const ok = await askConfirm({
                        title: '删除体块',
                        message: `删除体块「${m.name}」？`,
                        confirmLabel: '删除',
                      });
                      if (ok) remove.mutate(m.id);
                    }}
                  >
                    删除
                  </Button>
                </>
              }
            />
            <div className="grid gap-4 p-4">
              <Suspense
                fallback={
                  <img
                    src={fileUrl.massingAxo(m.id)}
                    alt="轴测"
                    className="w-full rounded-lg border border-line bg-white"
                    loading="lazy"
                  />
                }
              >
                <MassingViewer
                  blocks={m.blocks}
                  siteW={Number(m.rules.site?.width) || 80}
                  siteD={Number(m.rules.site?.depth) || 60}
                  siteBoundary={site.data ? site.data.boundary : undefined}
                  siteHoles={site.data ? site.data.holes : undefined}
                  fallbackSrc={fileUrl.massingAxo(m.id)}
                />
              </Suspense>
              <div className="grid gap-1 text-xs text-neutral-600 sm:grid-cols-2">
                <div>基地：{m.rules.site?.width ?? '?'}×{m.rules.site?.depth ?? '?'} m（{m.rules.site?.area ?? '?'} ㎡）</div>
                <div>最高：{m.rules.summary?.maxHeight ?? '?'} m</div>
                <div>容积率：{m.rules.summary?.far ?? '?'}</div>
                <div>占地面积：{m.rules.summary?.footprint ?? '?'} ㎡</div>
              </div>
              {m.rules.tip ? <Callout tone="warn">{m.rules.tip}</Callout> : null}
              {openId === m.id ? <BlockEditor massing={m} projectId={projectId} site={site.data ?? null} /> : null}
              <Exports massing={m} />
            </div>
          </Card>
        ))
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {dialog}
    </div>
  );
}