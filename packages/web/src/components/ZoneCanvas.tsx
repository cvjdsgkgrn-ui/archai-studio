// 分区画布：用 core 给出的 zone 矩形重画平面，并允许直接拖动 / 拉角点。
//
// 边界说明：几何与面积口径的真源仍是 core + 后端。这里只做三件事：
// 1. 把 0–100 的归一化矩形按基地尺寸画成真实的米制平面；
// 2. 把指针位移换算回矩形，并按后端的规则夹紧（不能出红线、最小 1 m）；
// 3. 保存时把 zones 交回 PATCH，面积、SVG、revision 由后端重算。
// 前端不生成导出文件，也不做合规判断。
// 分区色板依赖 styles.css 的 @theme 扩展（--zone-* 5 组）；变量缺失时 SVG fill 会退成黑色，改色板务必同步主题。
import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { boundsOfPoints, polygonCentroid } from '@archai/core';
import type { Zone } from '../lib/types.js';
import {
  GRID_M,
  MIN_M,
  clamp,
  rectToZone as toZone,
  rectsIntersect,
  snapEdge,
  snapSpan,
  unionRect,
  updateZonePolygon,
  zoneRect as toRect,
} from '../lib/zone-geometry.js';
import type { RectM } from '../lib/zone-geometry.js';

type Corner = 'nw' | 'ne' | 'sw' | 'se';

/** 框选激活的屏幕像素阈值（与 3D 视口保持一致，避免不同基地尺度下手感漂移）。 */
const MARQUEE_THRESHOLD_PX = 5;

/** 平面配色：按类型区分，跟主题同一套冷调，不再沿用后端导出色。 */
const KIND_STYLE: Record<string, { fill: string; line: string }> = {
  volume: { fill: 'var(--zone-volume-fill)', line: 'var(--zone-volume-line)' },
  support: { fill: 'var(--zone-support-fill)', line: 'var(--zone-support-line)' },
  plaza: { fill: 'var(--zone-plaza-fill)', line: 'var(--zone-plaza-line)' },
  landscape: { fill: 'var(--zone-landscape-fill)', line: 'var(--zone-landscape-line)' },
  circulation: { fill: 'var(--zone-circulation-fill)', line: 'var(--zone-circulation-line)' },
};

function styleFor(kind: string) {
  return (
    KIND_STYLE[kind] ??
    KIND_STYLE.circulation ?? {
      fill: 'var(--zone-circulation-fill)',
      line: 'var(--zone-circulation-line)',
    }
  );
}

/** 给列表、图例复用同一套分区色。 */
export function zoneStyle(kind: string) {
  return styleFor(kind);
}

interface DragState {
  mode: 'move' | 'resize' | 'vertex';
  corner?: Corner;
  vertexIndex?: number;
  id: string;
  ids: string[];
  start: { x: number; y: number };
  origin: RectM;
  origins: Record<string, RectM>;
  moved: boolean;
}

export interface ZoneCanvasProps {
  zones: Zone[];
  siteW: number;
  siteD: number;
  siteArea: number;
  selectedId?: string | null;
  /** 多选优先；不传则退化为 selectedId 单选。 */
  selectedIds?: string[];
  onSelect?: (id: string | null) => void;
  onSelectionChange?: (ids: string[]) => void;
  onChange?: (zones: Zone[]) => void;
  /** 拖动或键盘移动开始时调用一次，用来记撤销点。 */
  onEditStart?: () => void;
  snap?: boolean;
  readOnly?: boolean;
  /** 编辑态撑满父级高度，保证左右卡片上下边对齐。 */
  fillHeight?: boolean;
  /** 嵌在统一视口容器内时隐藏外框，避免双层嵌套边框。 */
  frameless?: boolean;
  /** 交互模式：选择/编辑 vs 自由绘制多边形分区。 */
  drawMode?: 'select' | 'draw-poly';
  /** 绘制多边形闭合完成回调（顶点为 0–100 归一化坐标）。 */
  onCompleteDrawPoly?: (polyPct: { x: number; y: number }[]) => void;
  onCancelDrawPoly?: () => void;
  /** 场地边界折线（米制、Y 向上）；≥3 个点时以虚线叠加在平面上，不参与交互。 */
  siteBoundary?: { x: number; y: number }[];
  /** 场地内洞：每个洞是一圈点（米制、Y 向上）；≥3 个点的洞以细虚线叠加，不参与交互。 */
  siteHoles?: { x: number; y: number }[][];
}

export function ZoneCanvas({
  zones,
  siteW,
  siteD,
  siteArea,
  selectedId = null,
  selectedIds,
  onSelect,
  onSelectionChange,
  onChange,
  onEditStart,
  snap = true,
  readOnly = false,
  fillHeight = false,
  frameless = false,
  drawMode = 'select',
  onCompleteDrawPoly,
  onCancelDrawPoly,
  siteBoundary = undefined,
  siteHoles = undefined,
}: ZoneCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const marqueeRef = useRef<{
    start: { x: number; y: number };
    current: { x: number; y: number };
    startClient: { x: number; y: number };
    active: boolean;
    additive: boolean;
  } | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<RectM | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [draftPoly, setDraftPoly] = useState<{ x: number; y: number }[]>([]);
  const [draftCursor, setDraftCursor] = useState<{ x: number; y: number } | null>(null);

  const vbH = (100 * siteD) / siteW;
  const activeIds = selectedIds ?? (selectedId ? [selectedId] : []);
  const selectedZones = zones.filter((z) => activeIds.includes(z.id));
  const selected = zones.find((z) => z.id === selectedId) ?? selectedZones[0] ?? null;
  const siteBounds = useMemo(
    () => (siteBoundary && siteBoundary.length >= 3 ? boundsOfPoints(siteBoundary) : null),
    [siteBoundary],
  );
  const siteOriginX = siteBounds ? siteBounds.minX : 0;
  const siteTopY = siteBounds ? siteBounds.maxY : siteD;
  const siteSpanW = siteBounds && siteBounds.width > 0 ? siteBounds.width : siteW;
  const siteSpanD = siteBounds && siteBounds.height > 0 ? siteBounds.height : siteD;

  const gridStep = siteW >= 60 ? 10 : siteW >= 30 ? 5 : 2;
  const barM = siteW >= 60 ? 10 : 5;

  const verticals = useMemo(() => {
    const list: number[] = [];
    for (let m = gridStep; m < siteW; m += gridStep) list.push((m / siteW) * 100);
    return list;
  }, [gridStep, siteW]);

  const horizontals = useMemo(() => {
    const list: number[] = [];
    for (let m = gridStep; m < siteD; m += gridStep) list.push((m / siteD) * vbH);
    return list;
  }, [gridStep, siteD, vbH]);

  function toMeters(e: ReactPointerEvent<Element>) {
    const el = svgRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * siteW,
      y: ((e.clientY - r.top) / r.height) * siteD,
    };
  }

  function zoneRect(z: Zone): ReturnType<typeof toRect> {
    return toRect(z, siteW, siteD);
  }

  function rectToZone(z: Zone, r: ReturnType<typeof toRect>): Zone {
    return toZone(z, r, siteW, siteD, siteArea);
  }

  function targetsFor(ids: string[]) {
    const xs = [0, siteW];
    const ys = [0, siteD];
    for (const z of zones) {
      if (ids.includes(z.id)) continue;
      const r = zoneRect(z);
      xs.push(r.x, r.x + r.w);
      ys.push(r.y, r.y + r.h);
    }
    return { xs, ys };
  }

  function emitSelection(ids: string[]) {
    if (onSelectionChange) onSelectionChange(ids);
    else onSelect?.(ids[0] ?? null);
  }

  function computeRect(drag: DragState, dx: number, dy: number, snapOn: boolean): RectM {
    const o = drag.origin;
    const { xs, ys } = targetsFor([drag.id]);

    if (drag.mode === 'move') {
      let x = snapOn ? snapSpan(o.x + dx, o.w, xs) : o.x + dx;
      let y = snapOn ? snapSpan(o.y + dy, o.h, ys) : o.y + dy;
      x = clamp(x, 0, siteW - o.w);
      y = clamp(y, 0, siteD - o.h);
      return { x, y, w: o.w, h: o.h };
    }

    let left = o.x;
    let top = o.y;
    let right = o.x + o.w;
    let bottom = o.y + o.h;
    const west = drag.corner === 'nw' || drag.corner === 'sw';
    const east = drag.corner === 'ne' || drag.corner === 'se';
    const north = drag.corner === 'nw' || drag.corner === 'ne';
    const south = drag.corner === 'sw' || drag.corner === 'se';

    if (west) left = snapOn ? snapEdge(o.x + dx, xs) : o.x + dx;
    if (east) right = snapOn ? snapEdge(o.x + o.w + dx, xs) : o.x + o.w + dx;
    if (north) top = snapOn ? snapEdge(o.y + dy, ys) : o.y + dy;
    if (south) bottom = snapOn ? snapEdge(o.y + o.h + dy, ys) : o.y + o.h + dy;

    if (right - left < MIN_M) {
      if (west) left = right - MIN_M;
      else right = left + MIN_M;
    }
    if (bottom - top < MIN_M) {
      if (north) top = bottom - MIN_M;
      else bottom = top + MIN_M;
    }

    left = clamp(left, 0, siteW - MIN_M);
    right = clamp(right, left + MIN_M, siteW);
    top = clamp(top, 0, siteD - MIN_M);
    bottom = clamp(bottom, top + MIN_M, siteD);
    return { x: left, y: top, w: right - left, h: bottom - top };
  }

  function startDrag(e: ReactPointerEvent<SVGElement>, z: Zone, corner?: Corner) {
    if (readOnly || !onChange) return;
    e.stopPropagation();
    e.preventDefault();

    // Shift / ⌘ / Ctrl 点击只切换选中，不进入拖动；拖角点永远只针对单块。
    const additive = !corner && (e.shiftKey || e.metaKey || e.ctrlKey);
    if (additive) {
      const next = activeIds.includes(z.id)
        ? activeIds.filter((id) => id !== z.id)
        : [...activeIds, z.id];
      emitSelection(next);
      return;
    }

    const ids = corner ? [z.id] : activeIds.includes(z.id) ? activeIds : [z.id];
    if (!activeIds.includes(z.id)) emitSelection([z.id]);
    const origins: Record<string, RectM> = {};
    for (const item of zones) if (ids.includes(item.id)) origins[item.id] = zoneRect(item);

    const p = toMeters(e);
    dragRef.current = {
      mode: corner ? 'resize' : 'move',
      corner,
      id: z.id,
      ids,
      start: p,
      origin: zoneRect(z),
      origins,
      moved: false,
    };
    // 合成指针事件（测试/自动化）没有真实 pointerId，捕获会抛错；这里降级为不捕获。
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* 忽略：没有捕获时仍可由 svg 上的 pointermove 接住 */
    }
  }

  function startVertexDrag(e: ReactPointerEvent<SVGElement>, z: Zone, vertexIndex: number) {
    if (readOnly || !onChange) return;
    e.stopPropagation();
    e.preventDefault();
    dragRef.current = {
      mode: 'vertex',
      vertexIndex,
      id: z.id,
      ids: [z.id],
      start: toMeters(e),
      origin: zoneRect(z),
      origins: { [z.id]: zoneRect(z) },
      moved: false,
    };
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* 忽略 */
    }
  }

  function insertMidpointAndDrag(e: ReactPointerEvent<SVGElement>, z: Zone, edgeIndex: number) {
    if (readOnly || !onChange || !z.polygon || z.polygon.length < 3) return;
    e.stopPropagation();
    e.preventDefault();
    const a = z.polygon[edgeIndex]!;
    const b = z.polygon[(edgeIndex + 1) % z.polygon.length]!;
    const mid = {
      x: Math.round(((a.x + b.x) / 2) * 100) / 100,
      y: Math.round(((a.y + b.y) / 2) * 100) / 100,
    };
    const nextPoly = [...z.polygon];
    nextPoly.splice(edgeIndex + 1, 0, mid);
    onEditStart?.();
    const updated = updateZonePolygon(z, nextPoly, siteArea);
    onChange(zones.map((item) => (item.id === z.id ? updated : item)));
    dragRef.current = {
      mode: 'vertex',
      vertexIndex: edgeIndex + 1,
      id: z.id,
      ids: [z.id],
      start: toMeters(e),
      origin: zoneRect(updated),
      origins: { [z.id]: zoneRect(updated) },
      moved: true,
    };
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* 忽略 */
    }
  }

  function removeVertex(z: Zone, vertexIndex: number) {
    if (readOnly || !onChange || !z.polygon || z.polygon.length <= 3) return;
    onEditStart?.();
    const nextPoly = z.polygon.filter((_, idx) => idx !== vertexIndex);
    onChange(zones.map((item) => (item.id === z.id ? updateZonePolygon(z, nextPoly, siteArea) : item)));
  }

  function handleDrawPolyPointerDown(e: ReactPointerEvent<SVGElement>) {
    if (readOnly || drawMode !== 'draw-poly' || e.button !== 0) return;
    e.stopPropagation();
    const pM = toMeters(e);
    const snapOn = snap && !e.altKey;
    const xM = clamp(snapOn ? Math.round(pM.x / GRID_M) * GRID_M : pM.x, 0, siteW);
    const yM = clamp(snapOn ? Math.round(pM.y / GRID_M) * GRID_M : pM.y, 0, siteD);
    const ptPct = {
      x: Math.round((xM / siteW) * 100 * 100) / 100,
      y: Math.round((yM / siteD) * 100 * 100) / 100,
    };
    if (draftPoly.length >= 3) {
      const first = draftPoly[0]!;
      const dist = Math.hypot(ptPct.x - first.x, ((ptPct.y - first.y) / 100) * vbH);
      if (dist <= 3.0) {
        onCompleteDrawPoly?.(draftPoly);
        setDraftPoly([]);
        setDraftCursor(null);
        return;
      }
    }
    setDraftPoly((prev) => [...prev, ptPct]);
  }

  function startMarquee(e: ReactPointerEvent<SVGElement>) {
    if (drawMode === 'draw-poly') {
      handleDrawPolyPointerDown(e);
      return;
    }
    if (readOnly) {
      emitSelection([]);
      return;
    }
    if (e.button !== 0) return;
    const p = toMeters(e);
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    marqueeRef.current = {
      start: p,
      current: p,
      startClient: { x: e.clientX, y: e.clientY },
      active: false,
      additive,
    };
    setMarqueeBox(null);
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* 忽略 */
    }
  }

  function handleMove(e: ReactPointerEvent<SVGSVGElement>) {
    if (drawMode === 'draw-poly' && !readOnly) {
      const pM = toMeters(e);
      const snapOn = snap && !e.altKey;
      const xM = clamp(snapOn ? Math.round(pM.x / GRID_M) * GRID_M : pM.x, 0, siteW);
      const yM = clamp(snapOn ? Math.round(pM.y / GRID_M) * GRID_M : pM.y, 0, siteD);
      setDraftCursor({
        x: Math.round((xM / siteW) * 100 * 100) / 100,
        y: Math.round((yM / siteD) * 100 * 100) / 100,
      });
      return;
    }

    const m = marqueeRef.current;
    if (m) {
      const p = toMeters(e);
      m.current = p;
      if (!m.active) {
        const distPx = Math.hypot(e.clientX - m.startClient.x, e.clientY - m.startClient.y);
        if (distPx <= MARQUEE_THRESHOLD_PX) return;
        m.active = true;
      }
      const x = Math.min(m.start.x, p.x);
      const y = Math.min(m.start.y, p.y);
      const w = Math.abs(p.x - m.start.x);
      const h = Math.abs(p.y - m.start.y);
      setMarqueeBox({ x, y, w, h });
      return;
    }

    const drag = dragRef.current;
    if (!drag) return;
    const p = toMeters(e);
    const dx = p.x - drag.start.x;
    const dy = p.y - drag.start.y;
    const snapOn = snap && !e.altKey;

    if (drag.mode === 'move' && drag.ids.length > 1) {
      const rects = drag.ids.map((id) => drag.origins[id]).filter((r): r is RectM => Boolean(r));
      const bounds = unionRect(rects);
      if (!bounds) return;
      const { xs, ys } = targetsFor(drag.ids);
      let x = snapOn ? snapSpan(bounds.x + dx, bounds.w, xs) : bounds.x + dx;
      let y = snapOn ? snapSpan(bounds.y + dy, bounds.h, ys) : bounds.y + dy;
      x = clamp(x, 0, Math.max(0, siteW - bounds.w));
      y = clamp(y, 0, Math.max(0, siteD - bounds.h));
      const mx = x - bounds.x;
      const my = y - bounds.y;
      if (!drag.moved) {
        drag.moved = true;
        onEditStart?.();
      }
      onChange?.(
        zones.map((z) => {
          const o = drag.origins[z.id];
          return o ? rectToZone(z, { ...o, x: o.x + mx, y: o.y + my }) : z;
        }),
      );
      return;
    }

    if (drag.mode === 'vertex' && drag.vertexIndex !== undefined) {
      const targetZone = zones.find((z) => z.id === drag.id);
      if (!targetZone?.polygon) return;
      const { xs, ys } = targetsFor([drag.id]);
      const xm = clamp(snapOn ? snapEdge(p.x, xs) : p.x, 0, siteW);
      const ym = clamp(snapOn ? snapEdge(p.y, ys) : p.y, 0, siteD);
      const nx = Math.round((xm / siteW) * 100 * 100) / 100;
      const ny = Math.round((ym / siteD) * 100 * 100) / 100;
      if (!drag.moved) {
        drag.moved = true;
        onEditStart?.();
      }
      const nextPoly = targetZone.polygon.map((pt, idx) =>
        idx === drag.vertexIndex ? { x: nx, y: ny } : pt,
      );
      onChange?.(zones.map((z) => (z.id === drag.id ? updateZonePolygon(z, nextPoly, siteArea) : z)));
      return;
    }

    const rect = computeRect(drag, dx, dy, snapOn);
    if (!drag.moved) {
      drag.moved = true;
      onEditStart?.();
    }
    onChange?.(zones.map((z) => (z.id === drag.id ? rectToZone(z, rect) : z)));
  }

  function endDrag(e: ReactPointerEvent<SVGSVGElement>) {
    const m = marqueeRef.current;
    if (m) {
      marqueeRef.current = null;
      setMarqueeBox(null);
      if (m.active) {
        const x = Math.min(m.start.x, m.current.x);
        const y = Math.min(m.start.y, m.current.y);
        const w = Math.abs(m.current.x - m.start.x);
        const h = Math.abs(m.current.y - m.start.y);
        const box: RectM = { x, y, w, h };
        const hitIds = zones.filter((z) => rectsIntersect(box, zoneRect(z))).map((z) => z.id);
        if (m.additive) {
          const merged = Array.from(new Set([...activeIds, ...hitIds]));
          emitSelection(merged);
        } else {
          emitSelection(hitIds);
        }
      } else if (!m.additive) {
        emitSelection([]);
      }
      try {
        if (svgRef.current?.hasPointerCapture(e.pointerId))
          svgRef.current.releasePointerCapture(e.pointerId);
      } catch {
        /* 忽略 */
      }
      return;
    }

    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      if (svgRef.current?.hasPointerCapture(e.pointerId))
        svgRef.current.releasePointerCapture(e.pointerId);
    } catch {
      /* 同上：没有捕获时无需释放 */
    }
  }

  function handleKey(e: ReactKeyboardEvent<SVGSVGElement>) {
    if (readOnly || !onChange) return;
    if (drawMode === 'draw-poly') {
      if (e.key === 'Escape') {
        setDraftPoly([]);
        setDraftCursor(null);
        onCancelDrawPoly?.();
      } else if (e.key === 'Backspace' && draftPoly.length > 0) {
        e.preventDefault();
        setDraftPoly((prev) => prev.slice(0, -1));
      } else if (e.key === 'Enter' && draftPoly.length >= 3) {
        e.preventDefault();
        onCompleteDrawPoly?.(draftPoly);
        setDraftPoly([]);
        setDraftCursor(null);
      }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      emitSelection(zones.map((z) => z.id));
      return;
    }
    if (!selectedZones.length) {
      if (e.key === 'Escape') emitSelection([]);
      return;
    }
    const step = e.shiftKey ? 2 : GRID_M;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    if (dx === 0 && dy === 0) {
      if (e.key === 'Escape') emitSelection([]);
      return;
    }
    e.preventDefault();
    const bounds = unionRect(selectedZones.map(zoneRect));
    if (!bounds) return;
    const x = clamp(bounds.x + dx, 0, Math.max(0, siteW - bounds.w));
    const y = clamp(bounds.y + dy, 0, Math.max(0, siteD - bounds.h));
    const mx = x - bounds.x;
    const my = y - bounds.y;
    onEditStart?.();
    onChange(
      zones.map((z) => {
        if (!activeIds.includes(z.id)) return z;
        const r = zoneRect(z);
        return rectToZone(z, { ...r, x: r.x + mx, y: r.y + my });
      }),
    );
  }

  function renderZone(z: Zone) {
    const st = styleFor(z.kind);
    const s = activeIds.includes(z.id);
    const hovered = z.id === hoverId && !readOnly;
    const fontBase = 2.15;
    const showLabel = (z.w / 100) * siteW >= 4.5 && (z.h / 100) * siteD >= 3.2;
    const hasPoly = Boolean(z.polygon && z.polygon.length >= 3);
    const polyPoints = hasPoly
      ? z.polygon!.map((p) => `${p.x},${(p.y / 100) * vbH}`).join(' ')
      : '';
    const centroid = hasPoly ? polygonCentroid(z.polygon!) : null;
    const cx = centroid ? centroid.x : z.x + z.w / 2;
    const cy = centroid ? (centroid.y / 100) * vbH : (z.y / 100) * vbH + ((z.h / 100) * vbH) / 2;

    return (
      <g
        key={z.id}
        tabIndex={readOnly ? undefined : 0}
        role={readOnly ? 'img' : 'button'}
        aria-label={`${z.label}，${z.area} 平方米`}
        aria-pressed={readOnly ? undefined : s}
        className={readOnly ? '' : 'cursor-grab focus:outline-none active:cursor-grabbing'}
        onPointerDown={(e) => startDrag(e, z)}
        onPointerEnter={() => setHoverId(z.id)}
        onPointerLeave={() => setHoverId((v) => (v === z.id ? null : v))}
        onFocus={() => !readOnly && !s && emitSelection([z.id])}
      >
        {hasPoly ? (
          <>
            <polygon
              points={polyPoints}
              fill={st.fill}
              stroke={st.line}
              strokeWidth={s ? 0.34 : hovered ? 0.26 : 0.16}
              opacity={hovered && !s ? 0.92 : 1}
            />
            <polygon
              points={polyPoints}
              fill={`url(#zone-hatch-${z.kind})`}
              pointerEvents="none"
            />
          </>
        ) : (
          <>
            <rect
              x={z.x}
              y={(z.y / 100) * vbH}
              width={z.w}
              height={(z.h / 100) * vbH}
              fill={st.fill}
              stroke={st.line}
              strokeWidth={s ? 0.34 : hovered ? 0.26 : 0.16}
              opacity={hovered && !s ? 0.92 : 1}
            />
            <rect
              x={z.x}
              y={(z.y / 100) * vbH}
              width={z.w}
              height={(z.h / 100) * vbH}
              fill={`url(#zone-hatch-${z.kind})`}
              pointerEvents="none"
            />
          </>
        )}
        {showLabel ? (
          <g pointerEvents="none">
            <text
              x={cx}
              y={cy - 0.4}
              textAnchor="middle"
              fontSize={fontBase}
              fontWeight={600}
              fill="var(--color-ink)"
              opacity={0.82}
            >
              {z.label.length > 14 ? `${z.label.slice(0, 14)}…` : z.label}
            </text>
            <text
              x={cx}
              y={cy + 2.1}
              textAnchor="middle"
              fontSize={1.55}
              fill="var(--color-ink)"
              opacity={0.5}
              className="num"
            >
              {z.area} ㎡
            </text>
            <text
              x={cx}
              y={cy + 3.6}
              textAnchor="middle"
              fontSize={1.15}
              fill="var(--color-ink)"
              opacity={0.42}
              className="num"
            >
              {Math.round((z.w / 100) * siteW)}×{Math.round((z.h / 100) * siteD)} m
            </text>
          </g>
        ) : null}
      </g>
    );
  }

  // 选中框用 viewBox 单位（0–100），尺寸标签用米；两套坐标不能混。
  const selBoxes = selectedZones.map((z) => ({
    zone: z,
    rect: zoneRect(z),
    box: {
      x: z.x,
      y: (z.y / 100) * vbH,
      w: z.w,
      h: (z.h / 100) * vbH,
    },
  }));
  const selUnion = unionRect(selBoxes.map((s) => s.rect));
  const selUnionBox = selUnion
    ? {
        x: (selUnion.x / siteW) * 100,
        y: (selUnion.y / siteD) * vbH,
        w: (selUnion.w / siteW) * 100,
        h: (selUnion.h / siteD) * vbH,
      }
    : null;
  const selArea = Math.round(selBoxes.reduce((sum, s) => sum + s.zone.area, 0) * 10) / 10;

  return (
    <div
      className={
        fillHeight
          ? `flex h-full min-h-[440px] min-w-0 flex-col justify-center overflow-x-auto bg-surface ${
              frameless ? '' : 'rounded-lg border border-line'
            }`
          : 'min-w-0 overflow-x-auto'
      }
    >
      <div
        className={
          fillHeight
            ? 'min-w-[560px] overflow-hidden bg-surface'
            : 'min-w-[560px] overflow-hidden rounded-lg border border-line bg-surface'
        }
        style={{ aspectRatio: `${siteW} / ${siteD}` }}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 100 ${vbH}`}
          preserveAspectRatio="none"
          className={`block h-full w-full touch-none select-none ${drawMode === 'draw-poly' && !readOnly ? 'cursor-crosshair' : ''}`}
          role="group"
          aria-label="分区平面画布"
          tabIndex={readOnly ? undefined : 0}
          onPointerMove={handleMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={handleKey}
          onDoubleClick={() => {
            if (drawMode === 'draw-poly' && draftPoly.length >= 3) {
              onCompleteDrawPoly?.(draftPoly);
              setDraftPoly([]);
              setDraftCursor(null);
            }
          }}
          onPointerDown={(e) => {
            if (drawMode === 'draw-poly') {
              handleDrawPolyPointerDown(e);
              return;
            }
            if (e.target === e.currentTarget) startMarquee(e);
          }}
        >
          <defs>
            {Object.entries(KIND_STYLE).map(([kind, st]) => (
              <pattern
                key={kind}
                id={`zone-hatch-${kind}`}
                width={5}
                height={5}
                patternUnits="userSpaceOnUse"
              >
                <path d="M0 5 L5 0" stroke={st.line} strokeWidth={0.12} opacity={0.22} />
              </pattern>
            ))}
          </defs>

          <rect
            x={0}
            y={0}
            width={100}
            height={vbH}
            fill="var(--color-canvas)"
            onPointerDown={startMarquee}
          />

          <g pointerEvents="none" opacity={0.5}>
            {verticals.map((x) => (
              <line
                key={`v${x}`}
                x1={x}
                y1={0}
                x2={x}
                y2={vbH}
                stroke="var(--color-line)"
                strokeWidth={0.12}
              />
            ))}
            {horizontals.map((y) => (
              <line
                key={`h${y}`}
                x1={0}
                y1={y}
                x2={100}
                y2={y}
                stroke="var(--color-line)"
                strokeWidth={0.12}
              />
            ))}
          </g>

          {/* 轴刻度：每 2 根网格线取一根读数，按 viewBox 比例换算回米。 */}
          <g pointerEvents="none">
            {verticals
              .filter((_, i) => i % 2 === 0)
              .map((v) => (
                <text
                  key={`xtick-${v}`}
                  x={v}
                  y={vbH - 2}
                  textAnchor="middle"
                  fontSize={1.1}
                  fill="var(--color-faint)"
                >
                  {Math.round((v / 100) * siteW)}
                </text>
              ))}
            {horizontals
              .filter((_, i) => i % 2 === 0)
              .map((h) => (
                <text
                  key={`ytick-${h}`}
                  x={2.5}
                  y={h + 1}
                  textAnchor="end"
                  fontSize={1.1}
                  fill="var(--color-faint)"
                >
                  {Math.round((h / vbH) * siteD)}
                </text>
              ))}
          </g>

          {/* 场地边界：米制 Y 向上 → 画布 y 向下（按边界外接框对齐原点），首尾自动闭合。 */}
          {siteBoundary && siteBoundary.length >= 3 ? (
            <g pointerEvents="none">
              {siteBoundary.map((p, i) => {
                const q = siteBoundary[(i + 1) % siteBoundary.length]!;
                return (
                  <line
                    key={`site-edge-${i}`}
                    x1={((p.x - siteOriginX) / siteSpanW) * 100}
                    y1={((siteTopY - p.y) / siteSpanD) * vbH}
                    x2={((q.x - siteOriginX) / siteSpanW) * 100}
                    y2={((siteTopY - q.y) / siteSpanD) * vbH}
                    stroke="var(--color-warning)"
                    strokeWidth={0.3}
                    strokeDasharray="1.6 0.9"
                    opacity={0.75}
                  />
                );
              })}
            </g>
          ) : null}

          {/* 场地洞：每个洞独立画一圈闭合折线，口径与边界一致。 */}
          {siteHoles && siteHoles.length ? (
            <g pointerEvents="none">
              {siteHoles.map((ring, hi) =>
                ring.length >= 3
                  ? ring.map((p, i) => {
                      const q = ring[(i + 1) % ring.length]!;
                      return (
                        <line
                          key={`site-hole-${hi}-${i}`}
                          x1={((p.x - siteOriginX) / siteSpanW) * 100}
                          y1={((siteTopY - p.y) / siteSpanD) * vbH}
                          x2={((q.x - siteOriginX) / siteSpanW) * 100}
                          y2={((siteTopY - q.y) / siteSpanD) * vbH}
                          stroke="var(--color-warning)"
                          strokeWidth={0.24}
                          strokeDasharray="0.9 0.7"
                          opacity={0.6}
                        />
                      );
                    })
                  : null,
              )}
            </g>
          ) : null}

          {zones.filter((z) => !activeIds.includes(z.id)).map(renderZone)}
          {zones.filter((z) => activeIds.includes(z.id)).map(renderZone)}

          <rect
            x={0}
            y={0}
            width={100}
            height={vbH}
            fill="none"
            stroke="var(--color-warning)"
            strokeWidth={0.22}
            strokeDasharray="1.4 1"
            opacity={0.5}
            pointerEvents="none"
          />

          {!readOnly && selBoxes.length
            ? selBoxes.map(({ zone, box }) =>
                zone.polygon && zone.polygon.length >= 3 ? (
                  <polygon
                    key={`sel-${zone.id}`}
                    points={zone.polygon.map((p) => `${p.x},${(p.y / 100) * vbH}`).join(' ')}
                    fill="none"
                    stroke="var(--color-accent)"
                    strokeWidth={selBoxes.length > 1 ? 0.28 : 0.42}
                    strokeDasharray="1.2 0.7"
                    pointerEvents="none"
                  />
                ) : (
                  <rect
                    key={`sel-${zone.id}`}
                    x={box.x}
                    y={box.y}
                    width={box.w}
                    height={box.h}
                    fill="none"
                    stroke="var(--color-accent)"
                    strokeWidth={selBoxes.length > 1 ? 0.26 : 0.4}
                    strokeDasharray="1.2 0.7"
                    pointerEvents="none"
                  />
                ),
              )
            : null}

          {!readOnly && selBoxes.length === 1 && selUnionBox ? (
            <text
              x={selUnionBox.x + selUnionBox.w / 2}
              y={selUnionBox.y + selUnionBox.h + 2.2}
              textAnchor="middle"
              fontSize={1.6}
              fill="var(--color-accent)"
              className="num"
              pointerEvents="none"
            >
              {selUnion ? `${selUnion.w.toFixed(1)} m` : ''}
            </text>
          ) : null}

          {!readOnly && selBoxes.length > 1 && selUnionBox ? (
            <>
              <rect
                x={selUnionBox.x}
                y={selUnionBox.y}
                width={selUnionBox.w}
                height={selUnionBox.h}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={0.34}
                strokeDasharray="2 1"
                pointerEvents="none"
              />
              <text
                x={selUnionBox.x + selUnionBox.w / 2}
                y={selUnionBox.y - 1.2}
                textAnchor="middle"
                fontSize={1.6}
                fill="var(--color-accent)"
                className="num"
                pointerEvents="none"
              >
                {selBoxes.length} 块 · {selArea} ㎡
              </text>
            </>
          ) : null}

          {!readOnly && selBoxes.length === 1 && selected?.polygon && selected.polygon.length >= 3 ? (
            <g>
              {/* 边中点加点手柄 */}
              {selected.polygon.map((p, i) => {
                const q = selected.polygon![(i + 1) % selected.polygon!.length]!;
                const mx = (p.x + q.x) / 2;
                const my = ((p.y + q.y) / 2 / 100) * vbH;
                return (
                  <circle
                    key={`mid-${i}`}
                    cx={mx}
                    cy={my}
                    r={0.55}
                    fill="var(--color-accent)"
                    fillOpacity={0.55}
                    stroke="var(--color-canvas)"
                    strokeWidth={0.18}
                    className="cursor-copy"
                    onPointerDown={(e) => insertMidpointAndDrag(e, selected, i)}
                  />
                );
              })}
              {/* 顶点拖拽手柄（双击删点） */}
              {selected.polygon.map((p, i) => (
                <circle
                  key={`vtx-${i}`}
                  cx={p.x}
                  cy={(p.y / 100) * vbH}
                  r={0.85}
                  fill="var(--color-canvas)"
                  stroke="var(--color-accent)"
                  strokeWidth={0.3}
                  className="cursor-move"
                  onPointerDown={(e) => startVertexDrag(e, selected, i)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    removeVertex(selected, i);
                  }}
                />
              ))}
            </g>
          ) : null}

          {!readOnly && selBoxes.length === 1 && !(selected?.polygon && selected.polygon.length >= 3)
            ? (['nw', 'ne', 'sw', 'se'] as Corner[]).map((c) => {
                const box = selBoxes[0]!.box;
                const x = c.includes('w') ? box.x : box.x + box.w;
                const y = c.includes('n') ? box.y : box.y + box.h;
                return (
                  <rect
                    key={c}
                    x={x - 0.65}
                    y={y - 0.65}
                    width={1.3}
                    height={1.3}
                    fill="var(--color-canvas)"
                    stroke="var(--color-accent)"
                    strokeWidth={0.26}
                    className={
                      c === 'nw' || c === 'se' ? 'cursor-nwse-resize' : 'cursor-nesw-resize'
                    }
                    onPointerDown={(e) => selected && startDrag(e, selected, c)}
                  />
                );
              })
            : null}

          {/* 自由多边形绘制预览 */}
          {!readOnly && drawMode === 'draw-poly' && draftPoly.length > 0 ? (
            <g pointerEvents="none">
              <polygon
                points={[...draftPoly, ...(draftCursor ? [draftCursor] : [])]
                  .map((p) => `${p.x},${(p.y / 100) * vbH}`)
                  .join(' ')}
                fill="var(--color-accent)"
                fillOpacity={0.14}
                stroke="var(--color-accent)"
                strokeWidth={0.32}
                strokeDasharray="1.2 0.7"
              />
              {draftCursor ? (
                <text
                  x={(draftPoly[draftPoly.length - 1]!.x + draftCursor.x) / 2}
                  y={((draftPoly[draftPoly.length - 1]!.y + draftCursor.y) / 2 / 100) * vbH - 0.9}
                  textAnchor="middle"
                  fontSize={1.35}
                  fill="var(--color-accent)"
                  className="num"
                >
                  {Math.hypot(
                    ((draftCursor.x - draftPoly[draftPoly.length - 1]!.x) / 100) * siteW,
                    ((draftCursor.y - draftPoly[draftPoly.length - 1]!.y) / 100) * siteD,
                  ).toFixed(1)}{' '}
                  m
                </text>
              ) : null}
              {draftPoly.map((p, i) => (
                <circle
                  key={`dp-${i}`}
                  cx={p.x}
                  cy={(p.y / 100) * vbH}
                  r={i === 0 ? 1.0 : 0.68}
                  fill={i === 0 ? 'var(--color-accent)' : 'var(--color-canvas)'}
                  stroke="var(--color-accent)"
                  strokeWidth={0.28}
                />
              ))}
            </g>
          ) : null}

          <g pointerEvents="none">
            <line
              x1={2}
              y1={vbH - 2.2}
              x2={2 + (barM / siteW) * 100}
              y2={vbH - 2.2}
              stroke="var(--color-ink)"
              strokeWidth={0.22}
            />
            <line
              x1={2}
              y1={vbH - 2.8}
              x2={2}
              y2={vbH - 1.6}
              stroke="var(--color-ink)"
              strokeWidth={0.22}
            />
            <line
              x1={2 + (barM / siteW) * 100}
              y1={vbH - 2.8}
              x2={2 + (barM / siteW) * 100}
              y2={vbH - 1.6}
              stroke="var(--color-ink)"
              strokeWidth={0.22}
            />
            <text x={2} y={vbH - 3.4} fontSize={1.55} fill="var(--color-muted)" className="num">
              {barM} m
            </text>
            <text
              x={98}
              y={3.6}
              textAnchor="end"
              fontSize={2.1}
              fill="var(--color-muted)"
              fontWeight={600}
            >
              N ↑
            </text>
          </g>

          {marqueeBox ? (
            <rect
              x={(marqueeBox.x / siteW) * 100}
              y={(marqueeBox.y / siteD) * vbH}
              width={(marqueeBox.w / siteW) * 100}
              height={(marqueeBox.h / siteD) * vbH}
              fill="var(--color-accent)"
              fillOpacity={0.12}
              stroke="var(--color-accent)"
              strokeWidth={0.28}
              strokeDasharray="1.4 0.8"
              pointerEvents="none"
            />
          ) : null}

          {zones.length === 0 ? (
            <text x={50} y={vbH / 2} textAnchor="middle" fontSize={2.2} fill="var(--color-faint)">
              还没有分区
            </text>
          ) : null}
        </svg>
      </div>
    </div>
  );
}
