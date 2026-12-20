// 分区编辑器：画布直接拖，右侧检查器改属性，保存走 PATCH /zonings/:id。
//
// 为什么不做本地几何重算的“假保存”：分区面积、导出 SVG、revision 都在后端重算，
// 前端只提交矩形；否则图纸和数字会在下一次读库时对不上。
import { useEffect, useMemo, useRef, useState } from 'react';
import { clipZonesToSite } from '@archai/core';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Select, Textarea } from '../../components/Field.js';
import { ZoneCanvas, zoneStyle } from '../../components/ZoneCanvas.js';
import {
  MIN_M,
  clamp,
  rectToZone,
  unionRect,
  zoneArea,
  zoneRect,
} from '../../lib/zone-geometry.js';
import { useUpdateZoning } from '../../lib/queries.js';
import type { Zone, Zoning } from '../../lib/types.js';

function isBuildable(kind: string) {
  return kind === 'volume' || kind === 'support';
}

function ZoneRow({
  zone,
  active,
  onClick,
}: {
  zone: Zone;
  active: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const st = zoneStyle(zone.kind);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-full items-center gap-2 border-b border-line px-3 py-1.5 text-left transition-colors hover:bg-surface-2 ${
        active ? 'bg-accent-soft' : ''
      }`}
    >
      <span
        className="size-2.5 shrink-0 rounded-[3px] border"
        style={{ background: st.fill, borderColor: st.line }}
      />
      <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{zone.label}</span>
      <span className="num shrink-0 text-[11px] text-muted">{zone.area} ㎡</span>
    </button>
  );
}

function Inspector({
  zone,
  siteW,
  siteD,
  siteArea,
  kindOptions,
  onChange,
  onDelete,
  onClose,
}: {
  zone: Zone;
  siteW: number;
  siteD: number;
  siteArea: number;
  kindOptions: { key: string; label: string }[];
  onChange: (zone: Zone) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const rect = {
    x: (zone.x / 100) * siteW,
    y: (zone.y / 100) * siteD,
    w: (zone.w / 100) * siteW,
    h: (zone.h / 100) * siteD,
  };

  // 实时占地：跟着宽/深输入走，不等保存回填 zone.area。
  const liveArea = Math.round(rect.w * rect.h * 10) / 10;

  const setRect = (patch: Partial<typeof rect>) => {
    let x = patch.x ?? rect.x;
    let y = patch.y ?? rect.y;
    const w = Math.max(MIN_M, patch.w ?? rect.w);
    const h = Math.max(MIN_M, patch.h ?? rect.h);
    x = clamp(x, 0, Math.max(0, siteW - w));
    y = clamp(y, 0, Math.max(0, siteD - h));
    const xPct = Math.round((x / siteW) * 100 * 100) / 100;
    const yPct = Math.round((y / siteD) * 100 * 100) / 100;
    const wPct = Math.round((w / siteW) * 100 * 100) / 100;
    const hPct = Math.round((h / siteD) * 100 * 100) / 100;
    onChange({ ...zone, x: xPct, y: yPct, w: wPct, h: hPct, area: zoneArea(wPct, hPct, siteArea) });
  };

  const gross = isBuildable(zone.kind)
    ? Math.round(liveArea * Math.max(1, zone.floors) * 10) / 10
    : 0;

  return (
    <div className="grid content-start gap-3 border-line p-3 lg:border-l">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] font-medium text-accent hover:underline"
        >
          ← 全部分区
        </button>
        <span className="num text-[10px] text-faint">{zone.id}</span>
      </div>

      <div>
        <Label htmlFor="zone-label">名称</Label>
        <Input
          id="zone-label"
          value={zone.label}
          maxLength={30}
          onChange={(e) => onChange({ ...zone, label: e.target.value })}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor="zone-kind">类型</Label>
          <Select
            id="zone-kind"
            value={zone.kind}
            options={kindOptions.map((k) => ({ value: k.key, label: k.label }))}
            onChange={(e) => onChange({ ...zone, kind: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="zone-floors" hint="0–30">
            层数
          </Label>
          <Input
            id="zone-floors"
            type="number"
            min={0}
            max={30}
            step={1}
            className="num"
            value={zone.floors}
            onChange={(e) =>
              onChange({ ...zone, floors: clamp(Number(e.target.value) || 0, 0, 30) })
            }
          />
        </div>
      </div>

      <div>
        <Label hint="米">位置 X / Y</Label>
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="number"
            step={0.5}
            className="num"
            value={Math.round(rect.x * 10) / 10}
            onChange={(e) => setRect({ x: Number(e.target.value) })}
          />
          <Input
            type="number"
            step={0.5}
            className="num"
            value={Math.round(rect.y * 10) / 10}
            onChange={(e) => setRect({ y: Number(e.target.value) })}
          />
        </div>
      </div>

      <div>
        <Label hint="米 · 最小 1 m">宽 / 深</Label>
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="number"
            step={0.5}
            min={MIN_M}
            className="num"
            value={Math.round(rect.w * 10) / 10}
            onChange={(e) => setRect({ w: Number(e.target.value) })}
          />
          <Input
            type="number"
            step={0.5}
            min={MIN_M}
            className="num"
            value={Math.round(rect.h * 10) / 10}
            onChange={(e) => setRect({ h: Number(e.target.value) })}
          />
        </div>
      </div>

      <div className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-2">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] text-muted">占地</span>
          <span className="num text-[13px] font-semibold text-ink">{liveArea} ㎡</span>
        </div>
        {isBuildable(zone.kind) ? (
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-[11px] text-muted">楼层面积 × {Math.max(1, zone.floors)}</span>
            <span className="num text-[12px] text-ink">{gross} ㎡</span>
          </div>
        ) : null}
      </div>

      <div>
        <Label htmlFor="zone-note" hint="最多 200 字">
          备注
        </Label>
        <Textarea
          id="zone-note"
          rows={3}
          maxLength={200}
          value={zone.note ?? ''}
          onChange={(e) => onChange({ ...zone, note: e.target.value })}
          placeholder="这块干什么用、有什么限制"
        />
      </div>

      <Button variant="danger" size="sm" onClick={onDelete}>
        删除这块
      </Button>
    </div>
  );
}

type AlignMode = 'left' | 'cx' | 'right' | 'top' | 'cy' | 'bottom';

const ALIGN_LABEL: Record<AlignMode, string> = {
  left: '左对齐',
  cx: '水平居中',
  right: '右对齐',
  top: '顶对齐',
  cy: '垂直居中',
  bottom: '底对齐',
};

function MultiPanel({
  count,
  area,
  onAlign,
  onArray,
  onDelete,
  onClose,
}: {
  count: number;
  area: number;
  onAlign: (mode: AlignMode) => void;
  onArray: (rows: number, cols: number, gapX: number, gapY: number) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(2);
  const [gapX, setGapX] = useState(1);
  const [gapY, setGapY] = useState(1);

  return (
    <div className="grid content-start gap-3 border-line p-3 lg:border-l">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] font-medium text-accent hover:underline"
        >
          ← 取消选择
        </button>
        <span className="num text-[10px] text-faint">{count} 块</span>
      </div>

      <div>
        <div className="mb-1.5 flex items-baseline justify-between">
          <span className="text-[11px] font-medium text-ink">已选 {count} 块</span>
          <span className="num text-[11px] text-muted">合计 {area} ㎡</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(['left', 'cx', 'right', 'top', 'cy', 'bottom'] as AlignMode[]).map((mode) => (
            <Button key={mode} size="sm" onClick={() => onAlign(mode)}>
              {ALIGN_LABEL[mode]}
            </Button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-line bg-surface-2/50 p-2.5">
        <p className="mb-2 text-[11px] font-medium text-ink">复制阵列</p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor="array-rows" hint="1–6">
              行
            </Label>
            <Input
              id="array-rows"
              type="number"
              min={1}
              max={6}
              className="num"
              value={rows}
              onChange={(e) => setRows(clamp(Number(e.target.value) || 1, 1, 6))}
            />
          </div>
          <div>
            <Label htmlFor="array-cols" hint="1–6">
              列
            </Label>
            <Input
              id="array-cols"
              type="number"
              min={1}
              max={6}
              className="num"
              value={cols}
              onChange={(e) => setCols(clamp(Number(e.target.value) || 1, 1, 6))}
            />
          </div>
          <div>
            <Label htmlFor="array-gap-x" hint="米">
              列间距
            </Label>
            <Input
              id="array-gap-x"
              type="number"
              min={0}
              max={20}
              step={0.5}
              className="num"
              value={gapX}
              onChange={(e) => setGapX(clamp(Number(e.target.value) || 0, 0, 20))}
            />
          </div>
          <div>
            <Label htmlFor="array-gap-y" hint="米">
              行间距
            </Label>
            <Input
              id="array-gap-y"
              type="number"
              min={0}
              max={20}
              step={0.5}
              className="num"
              value={gapY}
              onChange={(e) => setGapY(clamp(Number(e.target.value) || 0, 0, 20))}
            />
          </div>
        </div>
        <Button className="mt-2 w-full" size="sm" onClick={() => onArray(rows, cols, gapX, gapY)}>
          按 {rows} × {cols} 生成
        </Button>
        <p className="mt-1.5 text-[10px] leading-relaxed text-faint">
          以所选范围为单位重复，越出红线的副本会被跳过。
        </p>
      </div>

      <Button variant="danger" size="sm" onClick={onDelete}>
        删除这 {count} 块
      </Button>
    </div>
  );
}

export function ZoneEditor({
  zoning,
  projectId,
  kindOptions,
  siteBoundary,
  siteHoles,
}: {
  zoning: Zoning;
  projectId: number;
  kindOptions: { key: string; label: string }[];
  siteBoundary?: { x: number; y: number }[];
  siteHoles?: { x: number; y: number }[][];
}) {
  const update = useUpdateZoning(projectId);
  const { askConfirm, dialog } = useConfirmDialog();
  const [zones, setZones] = useState<Zone[]>(zoning.zones);
  const [clipNote, setClipNote] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [snap, setSnap] = useState(true);
  const [undoStack, setUndoStack] = useState<Zone[][]>([]);
  const [redoStack, setRedoStack] = useState<Zone[][]>([]);
  const zonesRef = useRef(zones);
  zonesRef.current = zones;

  // 保存成功后后端会重算 area 与 revision，这里以新数据为准，清空撤销栈。
  // 只在 revision 真的变了才重置，避免父级其它查询刷新时把选中态清掉。
  const seenRevision = useRef(zoning.revision);
  useEffect(() => {
    if (seenRevision.current === zoning.revision) return;
    seenRevision.current = zoning.revision;
    setZones(zoning.zones);
    setSelectedIds([]);
    setUndoStack([]);
    setRedoStack([]);
  }, [zoning.revision, zoning.zones]);

  const pushHistory = () => {
    setUndoStack((u) => [...u.slice(-29), zonesRef.current]);
    setRedoStack([]);
  };

  const selectedZones = zones.filter((z) => selectedIds.includes(z.id));
  const selected = selectedZones.length === 1 ? selectedZones[0]! : null;
  const selectedCount = selectedZones.length;
  const dirty = JSON.stringify(zones) !== JSON.stringify(zoning.zones);

  const stats = useMemo(() => {
    const footprint = zones.reduce((s, z) => s + z.area, 0);
    const gross = zones.reduce(
      (s, z) => s + (isBuildable(z.kind) ? z.area * Math.max(1, z.floors) : 0),
      0,
    );
    const coverage = zoning.site_area > 0 ? footprint / zoning.site_area : 0;
    const overlaps: string[] = [];
    for (let i = 0; i < zones.length; i += 1) {
      for (let j = i + 1; j < zones.length; j += 1) {
        const a = zones[i]!;
        const b = zones[j]!;
        if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) {
          overlaps.push(`${a.label} × ${b.label}`);
        }
      }
    }
    return {
      footprint: Math.round(footprint * 10) / 10,
      gross: Math.round(gross * 10) / 10,
      coverage: Math.round(coverage * 1000) / 10,
      far: zoning.site_area > 0 ? Math.round((gross / zoning.site_area) * 100) / 100 : 0,
      overlap: coverage > 1.05 || overlaps.length > 0,
      overlaps,
    };
  }, [zones, zoning.site_area]);

  const undo = () => {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1]!;
    setUndoStack(undoStack.slice(0, -1));
    setRedoStack([...redoStack, zones]);
    setZones(prev);
  };

  const redo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1]!;
    setRedoStack(redoStack.slice(0, -1));
    setUndoStack([...undoStack, zones]);
    setZones(next);
  };

  const addZone = () => {
    pushHistory();
    const n = zones.length;
    const w = 20;
    const h = 20;
    const x = clamp(8 + (n % 5) * 6, 0, 100 - w);
    const y = clamp(8 + (n % 4) * 6, 0, 100 - h);
    const id = `z${Date.now().toString(36)}`;
    const zone: Zone = {
      id,
      label: `新分区 ${n + 1}`,
      kind: 'volume',
      weight: 10,
      floors: 1,
      x,
      y,
      w,
      h,
      area: zoneArea(w, h, zoning.site_area),
      color: '',
      note: '',
    };
    setZones([...zones, zone]);
    setSelectedIds([id]);
  };

  const deleteSelected = async () => {
    if (!selectedZones.length) return;
    const message =
      selectedZones.length === 1
        ? `删除「${selectedZones[0]!.label}」这块分区？保存后才会写回。`
        : `删除所选的 ${selectedZones.length} 块分区？保存后才会写回。`;
    if (!(await askConfirm({ title: '删除选中分区', message, confirmLabel: '删除' }))) return;
    pushHistory();
    const ids = new Set(selectedZones.map((z) => z.id));
    setZones(zones.filter((z) => !ids.has(z.id)));
    setSelectedIds([]);
  };

  const alignSelected = (mode: AlignMode) => {
    if (selectedZones.length < 2) return;
    const rects = selectedZones.map((z) => zoneRect(z, zoning.site_w, zoning.site_d));
    const bounds = unionRect(rects);
    if (!bounds) return;
    pushHistory();
    setZones(
      zones.map((z) => {
        if (!selectedIds.includes(z.id)) return z;
        const r = zoneRect(z, zoning.site_w, zoning.site_d);
        let x = r.x;
        let y = r.y;
        if (mode === 'left') x = bounds.x;
        if (mode === 'right') x = bounds.x + bounds.w - r.w;
        if (mode === 'cx') x = bounds.x + (bounds.w - r.w) / 2;
        if (mode === 'top') y = bounds.y;
        if (mode === 'bottom') y = bounds.y + bounds.h - r.h;
        if (mode === 'cy') y = bounds.y + (bounds.h - r.h) / 2;
        x = clamp(x, 0, Math.max(0, zoning.site_w - r.w));
        y = clamp(y, 0, Math.max(0, zoning.site_d - r.h));
        return rectToZone(z, { ...r, x, y }, zoning.site_w, zoning.site_d, zoning.site_area);
      }),
    );
  };

  const copyArray = (rows: number, cols: number, gapX: number, gapY: number) => {
    if (!selectedZones.length) return;
    const unit = unionRect(selectedZones.map((z) => zoneRect(z, zoning.site_w, zoning.site_d)));
    if (!unit) return;
    pushHistory();
    const next = [...zones];
    const added: string[] = [];
    let seq = 0;
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        if (row === 0 && col === 0) continue;
        for (const z of selectedZones) {
          const r = zoneRect(z, zoning.site_w, zoning.site_d);
          const x = r.x + col * (unit.w + gapX);
          const y = r.y + row * (unit.h + gapY);
          if (x < 0 || y < 0 || x + r.w > zoning.site_w + 0.01 || y + r.h > zoning.site_d + 0.01)
            continue;
          seq += 1;
          const id = `${z.id}-a${row}${col}${seq}`;
          next.push(
            rectToZone(
              { ...z, id, label: `${z.label} ${row + 1}-${col + 1}` },
              { ...r, x, y },
              zoning.site_w,
              zoning.site_d,
              zoning.site_area,
            ),
          );
          added.push(id);
        }
      }
    }
    setZones(next);
    if (added.length) setSelectedIds(added);
  };

  const clipToSite = () => {
    if (!siteBoundary || siteBoundary.length < 3) return;
    const res = clipZonesToSite(zones as Parameters<typeof clipZonesToSite>[0], siteBoundary, siteHoles ?? []);
    if (!res.clippedCount && !res.droppedCount && !res.holeAvoidedCount) {
      setClipNote('所有分区已在场地红线内且未侵入内洞，无需裁剪。');
      return;
    }
    pushHistory();
    setZones(res.zones as Zone[]);
    setSelectedIds([]);
    setClipNote(
      `已贴合场地红线裁剪 ${res.clippedCount} 区${res.holeAvoidedCount ? `，避让内洞 ${res.holeAvoidedCount} 区` : ''}${res.droppedCount ? `，移除红线外碎块 ${res.droppedCount} 区` : ''}；请点击“保存分区”落库。`,
    );
  };

  const save = () => {
    setClipNote(null);
    update.mutate({ id: zoning.id, patch: { zones } });
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" disabled={!dirty || update.isPending} onClick={save}>
          {update.isPending ? '保存中…' : '保存分区'}
        </Button>
        <Button
          size="sm"
          disabled={!dirty || update.isPending}
          onClick={() => {
            setClipNote(null);
            setZones(zoning.zones);
          }}
        >
          还原
        </Button>
        <span className="text-[11px] text-muted">
          {dirty ? '有未保存的改动' : `已保存 · revision ${zoning.revision}`}
        </span>
        <span className="flex-1" />
        <Button size="sm" variant="ghost" disabled={!undoStack.length} onClick={undo}>
          撤销
        </Button>
        <Button size="sm" variant="ghost" disabled={!redoStack.length} onClick={redo}>
          重做
        </Button>
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
          <input
            type="checkbox"
            checked={snap}
            onChange={(e) => setSnap(e.target.checked)}
            className="size-3.5 accent-[var(--color-accent)]"
          />
          磁吸 0.5 m
        </label>
        {siteBoundary && siteBoundary.length >= 3 ? (
          <Button size="sm" onClick={clipToSite}>
            贴合红线裁剪
          </Button>
        ) : null}
        <Button size="sm" onClick={addZone}>
          新增一块
        </Button>
      </div>
      {clipNote ? (
        <p className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[11px] text-muted">
          {clipNote}
        </p>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_286px]">
        <ZoneCanvas
          zones={zones}
          siteW={zoning.site_w}
          siteD={zoning.site_d}
          siteArea={zoning.site_area}
          siteBoundary={siteBoundary}
          siteHoles={siteHoles}
          selectedId={selectedIds[0] ?? null}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          onChange={setZones}
          onEditStart={pushHistory}
          snap={snap}
        />

        <div className="overflow-hidden rounded-lg border border-line">
          {selectedCount === 1 && selected ? (
            <Inspector
              zone={selected}
              siteW={zoning.site_w}
              siteD={zoning.site_d}
              siteArea={zoning.site_area}
              kindOptions={kindOptions}
              onChange={(next) => setZones(zones.map((z) => (z.id === next.id ? next : z)))}
              onDelete={deleteSelected}
              onClose={() => setSelectedIds([])}
            />
          ) : selectedCount > 1 ? (
            <MultiPanel
              count={selectedCount}
              area={Math.round(selectedZones.reduce((sum, z) => sum + z.area, 0) * 10) / 10}
              onAlign={alignSelected}
              onArray={copyArray}
              onDelete={deleteSelected}
              onClose={() => setSelectedIds([])}
            />
          ) : (
            <div className="grid">
              <div className="flex items-center justify-between border-b border-line px-3 py-2">
                <span className="text-[11px] font-medium text-ink">分区清单</span>
                <span className="num text-[10px] text-faint">{zones.length} 块</span>
              </div>
              <div className="max-h-[360px] overflow-auto">
                {zones.map((z) => (
                  <ZoneRow
                    key={z.id}
                    zone={z}
                    active={selectedIds.includes(z.id)}
                    onClick={(e) => {
                      if (e.shiftKey || e.metaKey || e.ctrlKey) {
                        setSelectedIds(
                          selectedIds.includes(z.id)
                            ? selectedIds.filter((id) => id !== z.id)
                            : [...selectedIds, z.id],
                        );
                      } else {
                        setSelectedIds([z.id]);
                      }
                    }}
                  />
                ))}
                {zones.length === 0 ? (
                  <p className="px-3 py-6 text-center text-[11px] text-faint">画布上还没有分区</p>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-[11px] sm:grid-cols-4">
        <div className="flex items-baseline gap-2">
          <span className="text-muted">占地合计</span>
          <span className="num font-medium text-ink">{stats.footprint} ㎡</span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-muted">基地覆盖</span>
          <span className={`num font-medium ${stats.overlap ? 'text-warning' : 'text-ink'}`}>
            {stats.coverage}%
          </span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-muted">体量楼层面积</span>
          <span className="num font-medium text-ink">{stats.gross} ㎡</span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-muted">近似容积率</span>
          <span className="num font-medium text-ink">{stats.far}</span>
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-faint">
        拖动整块移动，拖四角改尺寸；Shift / ⌘ 点击加选，⌘A
        全选，多选后可整体拖动、对齐或复制阵列。按住 Alt 临时关闭磁吸，方向键微调 0.5 m（Shift 2
        m）。 撤销覆盖拖动、键盘移动与增删；数值与文字改动请直接改回。面积按基地面积重算，保存后
        revision +1，导出 SVG 由后端重画。
      </p>

      {stats.overlaps.length ? (
        <Callout tone="warn" title={`有 ${stats.overlaps.length} 处分区重叠`}>
          {stats.overlaps.slice(0, 6).join('、')}
          {stats.overlaps.length > 6 ? ` 等 ${stats.overlaps.length} 处` : ''}。
          重叠会让体块与导出按各自矩形重复计算；草图阶段允许，但保存前最好贴边或留缝。
        </Callout>
      ) : null}

      {update.data?.adjustments?.length ? (
        <Callout tone="warn" title={`后端夹紧了 ${update.data.adjustments.length} 处`}>
          {update.data.adjustments
            .slice(0, 6)
            .map(
              (a) =>
                `${a.target} 的 ${a.field}：${String(a.requested)} → ${String(a.applied)}（${a.reason}）`,
            )
            .join('；')}
          {update.data.adjustments.length > 6 ? ` 等 ${update.data.adjustments.length} 处` : ''}。
        </Callout>
      ) : null}

      {update.error ? <ErrorNote error={update.error} /> : null}
      {dialog}
    </div>
  );
}
