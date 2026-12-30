// 分区编辑器：画布直接拖，右侧检查器改属性，保存走 PATCH /zonings/:id。
//
// 为什么不做本地几何重算的“假保存”：分区面积、导出 SVG、revision 都在后端重算，
// 前端只提交矩形；否则图纸和数字会在下一次读库时对不上。
import { useEffect, useMemo, useRef, useState } from 'react';
import { clipZonesToSite } from '@archai/core';
import { MetricStrip, Pane, SupportingPaneLayout } from '../../components/AdaptiveLayout.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { ZoneCanvas } from '../../components/ZoneCanvas.js';
import {
  addCorridorSpacing,
  clamp,
  distributeRects,
  rectToZone,
  unionRect,
  updateZonePolygon,
  zoneArea,
  zoneRect,
  zonesOverlap,
} from '../../lib/zone-geometry.js';
import { useUpdateZoning } from '../../lib/queries.js';
import type { Zone, Zoning } from '../../lib/types.js';
import { ZoneInspector, isBuildable } from './zoning/ZoneInspector.js';
import { ZoneList } from './zoning/ZoneList.js';
import { ZoneMultiPanel, type AlignMode } from './zoning/ZoneMultiPanel.js';
import { ZoneToolbar } from './zoning/ZoneToolbar.js';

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
  const { notify } = useWorkspaceUi();
  const update = useUpdateZoning(projectId);
  const { askConfirm, dialog } = useConfirmDialog();
  const [zones, setZones] = useState<Zone[]>(zoning.zones);
  const [clipNote, setClipNote] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [snap, setSnap] = useState(true);
  const [drawMode, setDrawMode] = useState<'select' | 'draw-poly'>('select');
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
        if (zonesOverlap(a, b)) {
          overlaps.push(`${a.label} × ${b.label}`);
        }
      }
    }
    const openSpacePct = Math.max(0, Math.round((1 - coverage) * 1000) / 10);
    return {
      footprint: Math.round(footprint * 10) / 10,
      gross: Math.round(gross * 10) / 10,
      coverage: Math.round(coverage * 1000) / 10,
      openSpacePct,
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

  const handleCompleteDrawPoly = (polyPct: { x: number; y: number }[]) => {
    if (polyPct.length < 3) return;
    pushHistory();
    const id = `zp${Date.now().toString(36)}`;
    const base: Zone = {
      id,
      label: `自由分区 ${zones.length + 1}`,
      kind: 'volume',
      weight: 10,
      floors: 2,
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      area: 0,
      color: '',
      note: '自由绘制多边形分区',
    };
    const next = updateZonePolygon(base, polyPct, zoning.site_area);
    setZones([...zones, next]);
    setSelectedIds([id]);
    setDrawMode('select');
    notify({ tone: 'ok', title: `已绘制多边形分区（${next.area} ㎡）` });
  };

  const handleAddSpacing = () => {
    if (zones.length === 0) return;
    pushHistory();
    const spaced = addCorridorSpacing(zones, 3, zoning.site_w, zoning.site_d, zoning.site_area);
    setZones(spaced);
    setClipNote('已为各分区四周收缩留出约 3 m 路网/步行廊道间距；请点击“保存分区”落库。');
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

  const distributeSelected = (axis: 'horizontal' | 'vertical') => {
    if (selectedZones.length < 3) return;
    const distributed = distributeRects(
      selectedZones.map((z) => ({ id: z.id, rect: zoneRect(z, zoning.site_w, zoning.site_d) })),
      axis,
    );
    pushHistory();
    setZones(
      zones.map((z) => {
        const next = distributed[z.id];
        if (!next) return z;
        const x = clamp(next.x, 0, Math.max(0, zoning.site_w - next.w));
        const y = clamp(next.y, 0, Math.max(0, zoning.site_d - next.h));
        return rectToZone(z, { ...next, x, y }, zoning.site_w, zoning.site_d, zoning.site_area);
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
    const res = clipZonesToSite(
      zones as Parameters<typeof clipZonesToSite>[0],
      siteBoundary,
      siteHoles ?? [],
    );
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
    update.mutate(
      { id: zoning.id, patch: { zones } },
      {
        onSuccess: () => {
          notify({ tone: 'ok', title: '分区已保存' });
        },
      },
    );
  };

  const shortcutRef = useRef({
    undo,
    redo,
    save,
    deleteSelected,
    dirty,
    saving: update.isPending,
    selectedCount,
  });
  shortcutRef.current = {
    undo,
    redo,
    save,
    deleteSelected,
    dirty,
    saving: update.isPending,
    selectedCount,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const cur = shortcutRef.current;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 's') {
        if (cur.dirty && !cur.saving) {
          e.preventDefault();
          cur.save();
        }
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) cur.redo();
        else cur.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        cur.redo();
        return;
      }
      if (!mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace') && cur.selectedCount > 0) {
        e.preventDefault();
        void cur.deleteSelected();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="grid gap-3.5">
      <SupportingPaneLayout
        storageKey="zoning-inspector"
        supportingTitle="分区检查器"
        enableShortcut
        primary={
          <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface">
            <ZoneToolbar
              integrated
              dirty={dirty}
              saving={update.isPending}
              revision={zoning.revision}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              snap={snap}
              drawMode={drawMode}
              hasSiteBoundary={Boolean(siteBoundary && siteBoundary.length >= 3)}
              clipNote={clipNote}
              onSave={save}
              onReset={() => {
                setClipNote(null);
                setDrawMode('select');
                setZones(zoning.zones);
              }}
              onUndo={undo}
              onRedo={redo}
              onSnapChange={setSnap}
              onClipToSite={clipToSite}
              onToggleDrawPoly={() => setDrawMode((m) => (m === 'draw-poly' ? 'select' : 'draw-poly'))}
              onAddSpacing={handleAddSpacing}
              onAddZone={addZone}
            />
            <div className="min-h-0 flex-1">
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
                drawMode={drawMode}
                onCompleteDrawPoly={handleCompleteDrawPoly}
                onCancelDrawPoly={() => setDrawMode('select')}
                fillHeight
                frameless
              />
            </div>
          </div>
        }
        supporting={
          <Pane
            role="supporting"
            eyebrow="INSPECTOR"
            title={
              selectedCount === 1 && selected
                ? '分区属性'
                : selectedCount > 1
                  ? '批量操作'
                  : '分区清单'
            }
            actions={<span className="num text-[10.5px] text-faint">{zones.length} 块</span>}
            className="flex h-full min-h-0 flex-col"
            bodyClassName="flex min-h-0 flex-1 flex-col"
          >
            {selectedCount === 1 && selected ? (
              <ZoneInspector
                zone={selected}
                siteW={zoning.site_w}
                siteD={zoning.site_d}
                siteArea={zoning.site_area}
                kindOptions={kindOptions}
                onChange={(next) => setZones(zones.map((z) => (z.id === next.id ? next : z)))}
                onDelete={() => void deleteSelected()}
                onClose={() => setSelectedIds([])}
              />
            ) : selectedCount > 1 ? (
              <ZoneMultiPanel
                count={selectedCount}
                area={Math.round(selectedZones.reduce((sum, z) => sum + z.area, 0) * 10) / 10}
                onAlign={alignSelected}
                onDistribute={distributeSelected}
                onArray={copyArray}
                onDelete={() => void deleteSelected()}
                onClose={() => setSelectedIds([])}
              />
            ) : (
              <ZoneList zones={zones} selectedIds={selectedIds} onSelect={setSelectedIds} />
            )}
          </Pane>
        }
      />

      <MetricStrip
        columns={4}
        items={[
          { label: '占地合计', value: `${stats.footprint} ㎡` },
          {
            label: '覆盖 / 路网留白',
            value: `${stats.coverage}% / ${stats.openSpacePct}%`,
            tone: stats.overlap ? 'warning' : 'default',
          },
          { label: '体量楼层面积', value: `${stats.gross} ㎡` },
          { label: '近似容积率', value: stats.far },
        ]}
      />

      <p className="text-[11px] leading-relaxed text-faint">
        拖动整块移动，拖四角改尺寸；空白处拖拽框选，Shift / ⌘ 点击加选，⌘A
        全选，多选后可整体拖动、对齐、等距分布或复制阵列。按住 Alt 临时关闭磁吸，方向键微调 0.5 m（Shift 2
        m），⌘Z / ⇧⌘Z 撤销重做，⌘S 保存，Delete 删除选中。面积按基地面积重算，保存后 revision +1，导出 SVG 由后端重画。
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
