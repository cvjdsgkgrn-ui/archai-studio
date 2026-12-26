// 体块逐层退台表与场地红线越界判定：从 MassingStage 拆出，保持主工作台职责聚焦。
import { footprintOf, gfaOf, pointInSite } from '@archai/core';
import { useEffect, useState } from 'react';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { normalizeRotDeg } from '../../lib/massing-form.js';
import { useUpdateMassing } from '../../lib/queries.js';
import type { Massing } from '../../lib/types.js';
import { MassingLayerInsetEditor, type Inset } from './massing/MassingLayerInsetEditor.js';

type BlockWithInsets = Massing['blocks'][number] & { insets?: Inset[] };

export function adjustmentText(list: NonNullable<Massing['adjustments']>): string {
  return list
    .slice(0, 6)
    .map(
      (a) =>
        `${a.target || '体块'} 的 ${a.field}：${String(a.requested)} → ${String(a.applied)}（${a.reason}）`,
    )
    .join('；');
}

/** 按真实多边形或旋转后四角点校验体块是否超出场地红线（含内洞）。 */
export function blockOutsideSite(
  b: Massing['blocks'][number],
  site: { boundary?: { x: number; y: number }[]; holes?: { x: number; y: number }[][] } | null,
): boolean {
  const boundary = site?.boundary;
  if (!boundary || boundary.length < 3) return false;
  const rawPts =
    b.polygon && b.polygon.length >= 3
      ? b.polygon
      : [
          { x: b.ox, y: b.oy },
          { x: b.ox + b.mW, y: b.oy },
          { x: b.ox + b.mW, y: b.oy + b.mD },
          { x: b.ox, y: b.oy + b.mD },
        ];
  const rotDeg = normalizeRotDeg(b.rotDeg);
  const pts =
    Math.abs(rotDeg) < 0.01
      ? rawPts
      : (() => {
          const cx = b.ox + b.mW / 2;
          const cy = b.oy + b.mD / 2;
          const rad = (rotDeg * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          return rawPts.map((p) => {
            const dx = p.x - cx;
            const dy = p.y - cy;
            return { x: cx + dx * cos + dy * sin, y: cy - dx * sin + dy * cos };
          });
        })();
  return !pts.every((c) => pointInSite(c, boundary, site?.holes ?? []));
}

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
    <td className="num py-1 pr-2 text-[10.5px] text-muted" title={varies ? '显示首层收进' : undefined}>
      {text}
    </td>
  );
}

function readInitialSetback(blocks: Massing['blocks']): Inset {
  const f = (blocks[0] as BlockWithInsets | undefined)?.insets?.[0];
  return { n: f?.n ?? 0, s: f?.s ?? 0, e: f?.e ?? 0, w: f?.w ?? 0 };
}

export function MassingBlockTable({
  massing,
  projectId,
  site,
}: {
  massing: Massing;
  projectId: number;
  site: { boundary?: { x: number; y: number }[]; holes?: { x: number; y: number }[][] } | null;
}) {
  const { notify } = useWorkspaceUi();
  const update = useUpdateMassing(projectId);
  const outside = (b: Massing['blocks'][number]) => blockOutsideSite(b, site);

  const [layers, setLayers] = useState<Record<string, number>>(() =>
    Object.fromEntries(massing.blocks.map((b) => [b.id, b.layers])),
  );
  const [heights, setHeights] = useState<Record<string, number>>(() =>
    Object.fromEntries(massing.blocks.map((b) => [b.id, b.floorH])),
  );
  const [setback, setSetback] = useState<Inset>(() => readInitialSetback(massing.blocks));
  const [layerBlockId, setLayerBlockId] = useState<string | null>(null);
  const [layerInsets, setLayerInsets] = useState<Inset[]>([]);

  // 服务端版本更新（如 3D 检查器保存或退台表保存）时同步表格草稿，避免旧值残留。
  useEffect(() => {
    setLayers(Object.fromEntries(massing.blocks.map((b) => [b.id, b.layers])));
    setHeights(Object.fromEntries(massing.blocks.map((b) => [b.id, b.floorH])));
    setSetback(readInitialSetback(massing.blocks));
  }, [massing.id, massing.revision, massing.blocks]);

  const applySetback = (value: Inset, cleared = false) => {
    const blocks = massing.blocks.map((b) => ({
      ...b,
      insets: Array.from({ length: b.layers }, () => ({ ...value })),
    }));
    update.mutate(
      { id: massing.id, patch: { blocks } },
      {
        onSuccess: () => {
          notify({ tone: 'ok', title: cleared ? '已清除统一退台' : '已应用统一退台' });
        },
      },
    );
  };

  const openLayerEditor = (b: Massing['blocks'][number]) => {
    const effLayers = layers[b.id] ?? b.layers;
    const src = (b as BlockWithInsets).insets ?? [];
    setLayerInsets(
      Array.from({ length: effLayers }, (_, i) => ({ ...(src[i] ?? { n: 0, s: 0, e: 0, w: 0 }) })),
    );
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
    update.mutate(
      {
        id: massing.id,
        patch: {
          blocks: massing.blocks.map((x) =>
            x.id === layerBlockId ? { ...x, insets: layerInsets } : x,
          ),
        },
      },
      {
        onSuccess: () => {
          setLayerBlockId(null);
          setLayerInsets([]);
          notify({ tone: 'ok', title: '逐层退台已保存' });
        },
      },
    );
  };

  const layerBlock =
    layerBlockId === null ? undefined : massing.blocks.find((x) => x.id === layerBlockId);

  const changed = massing.blocks.filter(
    (b) => (layers[b.id] ?? b.layers) !== b.layers || (heights[b.id] ?? b.floorH) !== b.floorH,
  );

  const save = () => {
    const blocks = massing.blocks.map((b) =>
      (layers[b.id] ?? b.layers) !== b.layers
        ? { ...b, layers: layers[b.id] ?? b.layers, floorH: heights[b.id] ?? b.floorH }
        : (heights[b.id] ?? b.floorH) !== b.floorH
          ? { ...b, floorH: heights[b.id] ?? b.floorH }
          : b,
    );
    update.mutate(
      { id: massing.id, patch: { blocks } },
      {
        onSuccess: () => {
          notify({ tone: 'ok', title: '体块参数已保存' });
        },
      },
    );
  };

  return (
    <div className="grid gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2">
        <span className="text-[11px] font-semibold text-ink">退台（米，每层统一）</span>
        {(['n', 's', 'e', 'w'] as const).map((k) => (
          <label key={k} className="flex items-center gap-1 text-[11px] uppercase text-muted">
            <span>{k}</span>
            <input
              aria-label={`统一退台 ${k.toUpperCase()}`}
              type="number"
              step={0.1}
              min={0}
              max={12}
              value={setback[k]}
              onChange={(e) => setSetback((prev) => ({ ...prev, [k]: Number(e.target.value) }))}
              className="num w-14 rounded border border-line bg-surface px-1 py-0.5 text-ink"
            />
          </label>
        ))}
        <Button
          size="sm"
          variant="secondary"
          onClick={() => applySetback(setback)}
          disabled={update.isPending}
        >
          应用
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            const zero: Inset = { n: 0, s: 0, e: 0, w: 0 };
            setSetback(zero);
            applySetback(zero, true);
          }}
          disabled={update.isPending}
        >
          清除
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-left text-muted">
            <tr className="border-b border-line">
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
              <tr key={b.id} className="border-b border-line/60">
                <td className="py-1 pr-2 font-medium text-ink">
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
                <td className="num py-1 pr-2 text-muted">
                  {b.mW}×{b.mD}
                </td>
                <td className="num whitespace-nowrap py-1 pr-2 text-muted">
                  {Math.round(footprintOf(b, 0).area)} ㎡
                </td>
                <td className="py-1 pr-2">
                  <input
                    aria-label={`${b.label} 层数`}
                    type="number"
                    min={1}
                    max={40}
                    value={layers[b.id] ?? b.layers}
                    onChange={(e) =>
                      setLayers((prev) => ({ ...prev, [b.id]: Number(e.target.value) }))
                    }
                    className="num w-14 rounded border border-line bg-surface px-1 py-0.5 text-ink"
                  />
                </td>
                <td className="py-1 pr-2">
                  <input
                    aria-label={`${b.label} 层高`}
                    type="number"
                    min={2}
                    max={8}
                    step={0.1}
                    value={heights[b.id] ?? b.floorH}
                    onChange={(e) =>
                      setHeights((prev) => ({ ...prev, [b.id]: Number(e.target.value) }))
                    }
                    className="num w-14 rounded border border-line bg-surface px-1 py-0.5 text-ink"
                  />
                </td>
                <td className="num py-1 pr-2 text-muted">
                  {(layers[b.id] ?? b.layers) * (heights[b.id] ?? b.floorH) > 0
                    ? Math.round((layers[b.id] ?? b.layers) * (heights[b.id] ?? b.floorH) * 100) /
                      100
                    : b.mH}
                </td>
                <td className="num whitespace-nowrap py-1 pr-2 text-muted">
                  {Math.round(gfaOf({ ...b, layers: layers[b.id] ?? b.layers }).actual)} ㎡
                </td>
                <td className="num py-1 pr-2 text-muted">{b.baseElev}</td>
                <td className="py-1 pr-2 text-faint">{b.levelName ?? b.levelId ?? '—'}</td>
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
        <MassingLayerInsetEditor
          blockLabel={layerBlock.label}
          layerInsets={layerInsets}
          saving={update.isPending}
          onPatchLayer={patchLayer}
          onApply={applyLayerInsets}
          onCancel={() => {
            setLayerBlockId(null);
            setLayerInsets([]);
          }}
        />
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          onClick={save}
          disabled={!changed.length || update.isPending}
        >
          {update.isPending ? '保存中…' : `保存（${changed.length} 处改动）`}
        </Button>
        <span className="text-xs text-faint">改层数会重算总高与 GFA；改 Level 标高会整层联动。</span>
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
