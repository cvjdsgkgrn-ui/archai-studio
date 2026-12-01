import { useState } from 'react';
import { Button } from '../../components/Button.js';
import { Card, CardHead, Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label } from '../../components/Field.js';
import {
  useCreateZoning,
  useDeleteZoning,
  useDuplicateZoning,
  useMeta,
  useProject,
  useUpdateZoning,
  useZonings,
} from '../../lib/queries.js';
import { download, fileUrl } from '../../lib/api.js';
import type { Zoning } from '../../lib/types.js';

/** 分区图：直接嵌后端出的 SVG —— 几何由 core 画，前端不重绘。 */
function ZoningSvg({ zoning }: { zoning: Zoning }) {
  return (
    <div
      className="overflow-auto rounded-md border border-neutral-200 bg-white [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
      // SVG 来自本机后端、内容由确定性算法生成，不含用户脚本。
      dangerouslySetInnerHTML={{ __html: zoning.svg }}
    />
  );
}

function ZoneEditor({ zoning, projectId }: { zoning: Zoning; projectId: number }) {
  const update = useUpdateZoning(projectId);
  const [zones, setZones] = useState(zoning.zones);

  const dirty = JSON.stringify(zones) !== JSON.stringify(zoning.zones);

  const patchZone = (index: number, patch: Partial<(typeof zones)[number]>) => {
    setZones((prev) => prev.map((z, i) => (i === index ? { ...z, ...patch } : z)));
  };

  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-left text-neutral-500">
            <tr className="border-b border-neutral-200">
              <th className="py-1.5 pr-2 font-medium">名称</th>
              <th className="py-1.5 pr-2 font-medium">类型</th>
              <th className="py-1.5 pr-2 font-medium">层数</th>
              <th className="py-1.5 pr-2 font-medium">x</th>
              <th className="py-1.5 pr-2 font-medium">y</th>
              <th className="py-1.5 pr-2 font-medium">宽</th>
              <th className="py-1.5 pr-2 font-medium">高</th>
              <th className="py-1.5 pr-2 text-right font-medium">面积</th>
            </tr>
          </thead>
          <tbody>
            {zones.map((z, i) => (
              <tr key={z.id} className="border-b border-neutral-100">
                <td className="py-1 pr-2">
                  <input
                    value={z.label}
                    onChange={(e) => patchZone(i, { label: e.target.value })}
                    className="w-full min-w-24 rounded border border-transparent px-1 py-0.5 hover:border-neutral-200 focus:border-neutral-900 focus:outline-none"
                  />
                </td>
                <td className="py-1 pr-2 text-neutral-500">{z.kind}</td>
                <td className="py-1 pr-2">
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={z.floors}
                    onChange={(e) => patchZone(i, { floors: Number(e.target.value) })}
                    className="w-14 rounded border border-neutral-200 px-1 py-0.5 tabular-nums"
                  />
                </td>
                {(['x', 'y', 'w', 'h'] as const).map((key) => (
                  <td key={key} className="py-1 pr-2">
                    <input
                      type="number"
                      step={0.5}
                      value={z[key]}
                      onChange={(e) => patchZone(i, { [key]: Number(e.target.value) } as never)}
                      className="w-16 rounded border border-neutral-200 px-1 py-0.5 tabular-nums"
                    />
                  </td>
                ))}
                <td className="py-1 pr-2 text-right tabular-nums text-neutral-600">{z.area}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          disabled={!dirty || update.isPending}
          onClick={() => update.mutate({ id: zoning.id, patch: { zones } })}
        >
          {update.isPending ? '保存中…' : '保存分区'}
        </Button>
        <span className="text-xs text-neutral-400">
          面积由宽高与基地面积重算，改数值后会自动更新。保存会让 revision +1。
        </span>
      </div>
      {update.error ? <ErrorNote error={update.error} /> : null}
    </div>
  );
}

export function ZoningStage({ projectId }: { projectId: number }) {
  const project = useProject(projectId);
  const zonings = useZonings(projectId);
  const meta = useMeta();
  const create = useCreateZoning(projectId);
  const remove = useDeleteZoning(projectId);
  const duplicate = useDuplicateZoning(projectId);
  const [name, setName] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);

  const generate = () => {
    create.mutate({
      brief: project.data?.brief ?? '',
      site: project.data?.site ?? '',
      site_data: project.data?.site_data ?? {},
      name,
    });
  };

  return (
    <div className="grid max-w-5xl gap-4">
      <Card>
        <CardHead title="生成分区" note="按任务书与基地做确定性排布；同一份输入每次结果相同" />
        <div className="flex gap-2 p-4">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="分区名（可留空）" maxLength={80} />
          <Button variant="primary" onClick={generate} disabled={create.isPending}>
            {create.isPending ? '生成中…' : '生成一版'}
          </Button>
        </div>
        {create.error ? <div className="px-4 pb-4"><ErrorNote error={create.error} /></div> : null}
      </Card>

      <Callout tone="info" title="关于这块图">
        分区图由后端用确定性算法画出，前端只负责显示。类型表：{(meta.data?.zoneKinds ?? []).map((k) => k.label).join(' / ') || '…'}。
        面积是几何计算值，不是规范合规判定。
      </Callout>

      {zonings.isPending ? (
        <p className="py-8 text-center text-sm text-neutral-400">读取中…</p>
      ) : zonings.error ? (
        <ErrorNote error={zonings.error} />
      ) : zonings.data.length === 0 ? (
        <Card>
          <Empty>还没有分区。点上面的「生成一版」。</Empty>
        </Card>
      ) : (
        zonings.data.map((z) => (
          <Card key={z.id}>
            <CardHead
              title={z.name}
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
                    onClick={() => {
                      if (confirm(`删除分区「${z.name}」？`)) remove.mutate(z.id);
                    }}
                  >
                    删除
                  </Button>
                </>
              }
            />
            <div className="grid gap-3 p-4">
              <ZoningSvg zoning={z} />
              {z.legacy_note ? <Callout tone="warn">{z.legacy_note}</Callout> : null}
              {z.analysis ? (
                <div>
                  <Label>分析</Label>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-neutral-600">{z.analysis}</p>
                </div>
              ) : null}
              {openId === z.id ? <ZoneEditor zoning={z} projectId={projectId} /> : null}
            </div>
          </Card>
        ))
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {duplicate.error ? <ErrorNote error={duplicate.error} /> : null}
    </div>
  );
}
