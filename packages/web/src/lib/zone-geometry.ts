// 分区几何：与 core 的 0–100 归一化矩形口径一致，纯函数，供画布、编辑器与测试共用。
//
// 这里只负责「米制矩形的夹紧 / 吸附 / 换算」，不做合规判断，也不生成导出文件。

export const MIN_M = 1; // 最小边长（米）
export const GRID_M = 0.5; // 磁吸网格（米）
const SNAP_M = 1; // 边缘吸附阈值（米）

export interface RectM {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 面积口径与 core 一致：w×h 占基地的比例乘以基地面积，保留一位小数。 */
export function zoneArea(wPct: number, hPct: number, siteArea: number): number {
  return Math.round(((wPct * hPct) / 10000) * siteArea * 10) / 10;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** 命中阈值内最近的目标边；没有就返回 null，交给网格处理。 */
export function nearestEdge(value: number, targets: number[]): number | null {
  let best: number | null = null;
  let bestDist = SNAP_M;
  for (const t of targets) {
    const d = Math.abs(value - t);
    if (d <= bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

const gridSnap = (v: number) => Math.round(v / GRID_M) * GRID_M;

export function snapEdge(value: number, targets: number[]): number {
  return nearestEdge(value, targets) ?? gridSnap(value);
}

/** 平移时左/上边与右/下边都试一次，取命中的、更近的那一侧；都没命中才落网格。 */
export function snapSpan(start: number, size: number, targets: number[]): number {
  const left = nearestEdge(start, targets);
  const right = nearestEdge(start + size, targets);
  if (
    left !== null &&
    (right === null || Math.abs(left - start) <= Math.abs(right - (start + size)))
  ) {
    return left;
  }
  if (right !== null) return right - size;
  return gridSnap(start);
}

/** 归一化分区 → 米制矩形。 */
export function zoneRect(
  z: { x: number; y: number; w: number; h: number },
  siteW: number,
  siteD: number,
): RectM {
  return {
    x: (z.x / 100) * siteW,
    y: (z.y / 100) * siteD,
    w: (z.w / 100) * siteW,
    h: (z.h / 100) * siteD,
  };
}

/** 米制矩形 → 归一化分区，面积按同一口径重算；若原分区带 polygon 则随矩形平移/缩放。 */
export function rectToZone<
  T extends { x: number; y: number; w: number; h: number; area: number; polygon?: { x: number; y: number }[] },
>(
  z: T,
  r: RectM,
  siteW: number,
  siteD: number,
  siteArea: number,
): T {
  const x = round2((r.x / siteW) * 100);
  const y = round2((r.y / siteD) * 100);
  const w = round2((r.w / siteW) * 100);
  const h = round2((r.h / siteD) * 100);
  let polygon = z.polygon;
  if (z.polygon && z.polygon.length >= 3 && z.w > 0 && z.h > 0) {
    const sx = w / z.w;
    const sy = h / z.h;
    polygon = z.polygon.map((p) => ({
      x: round2(x + (p.x - z.x) * sx),
      y: round2(y + (p.y - z.y) * sy),
    }));
  }
  const area =
    polygon && polygon.length >= 3 && z.w > 0 && z.h > 0 && z.area > 0
      ? Math.round(z.area * (w / z.w) * (h / z.h) * 10) / 10
      : zoneArea(w, h, siteArea);
  return { ...z, x, y, w, h, area, ...(polygon ? { polygon } : {}) };
}

/** 多个矩形的外接框；传空数组返回 null。 */
export function unionRect(rects: RectM[]): RectM | null {
  if (!rects.length) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const r of rects) {
    left = Math.min(left, r.x);
    top = Math.min(top, r.y);
    right = Math.max(right, r.x + r.w);
    bottom = Math.max(bottom, r.y + r.h);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** 两个米制矩形是否相交（用于画布框选命中判定）。 */
export function rectsIntersect(a: RectM, b: RectM): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * 水平或垂直等间距分布：至少 3 块才重排。
 * 锁定沿目标轴首尾两块不动，将总空白均匀分配到中间各块之间。
 */
export function distributeRects(
  items: { id: string; rect: RectM }[],
  axis: 'horizontal' | 'vertical',
): Record<string, RectM> {
  if (items.length < 3) {
    return Object.fromEntries(items.map((it) => [it.id, it.rect]));
  }
  const sorted = [...items].sort((a, b) =>
    axis === 'horizontal' ? a.rect.x - b.rect.x : a.rect.y - b.rect.y,
  );
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const middle = sorted.slice(1, -1);

  if (axis === 'horizontal') {
    const span = last.rect.x - (first.rect.x + first.rect.w);
    const middleTotal = middle.reduce((sum, it) => sum + it.rect.w, 0);
    const gap = (span - middleTotal) / (sorted.length - 1);
    const result: Record<string, RectM> = {
      [first.id]: first.rect,
      [last.id]: last.rect,
    };
    let cursor = first.rect.x + first.rect.w + gap;
    for (const it of middle) {
      result[it.id] = { ...it.rect, x: round2(cursor) };
      cursor += it.rect.w + gap;
    }
    return result;
  }

  const span = last.rect.y - (first.rect.y + first.rect.h);
  const middleTotal = middle.reduce((sum, it) => sum + it.rect.h, 0);
  const gap = (span - middleTotal) / (sorted.length - 1);
  const result: Record<string, RectM> = {
    [first.id]: first.rect,
    [last.id]: last.rect,
  };
  let cursor = first.rect.y + first.rect.h + gap;
  for (const it of middle) {
    result[it.id] = { ...it.rect, y: round2(cursor) };
    cursor += it.rect.h + gap;
  }
  return result;
}

export type ZoneShapePreset = 'rect' | 'l-shape' | 'chamfer' | 'trapezoid' | 'oct' | 'capsule' | 'free-poly';

/** 0–100 归一化多边形面积（shoelace 公式，单位：%²）。 */
export function polygonAreaPct(poly: readonly { x: number; y: number }[]): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** 更新多边形顶点后重算紧外接框 { x, y, w, h } 与真实多边形占地面积。 */
export function updateZonePolygon<
  T extends { x: number; y: number; w: number; h: number; area: number; polygon?: { x: number; y: number }[] },
>(zone: T, rawPoly: readonly { x: number; y: number }[], siteArea: number): T {
  const poly = rawPoly.map((p) => ({
    x: round2(clamp(p.x, 0, 100)),
    y: round2(clamp(p.y, 0, 100)),
  }));
  if (poly.length < 3) return zone;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const w = Math.max(1, round2(maxX - minX));
  const h = Math.max(1, round2(maxY - minY));
  const area = Math.round((polygonAreaPct(poly) / 10000) * siteArea * 10) / 10;
  return {
    ...zone,
    x: round2(minX),
    y: round2(minY),
    w: clamp(w, 1, 100 - round2(minX)),
    h: clamp(h, 1, 100 - round2(minY)),
    area,
    polygon: poly,
  };
}

/** 将分区一键切换为常见建筑平面轮廓（矩形 / L 形 / 切角 / 梯形 / 八角 / 自由顶点）。 */
export function zoneShapePreset<
  T extends { x: number; y: number; w: number; h: number; area: number; polygon?: { x: number; y: number }[] },
>(zone: T, preset: ZoneShapePreset, siteArea: number): T {
  const { x, y, w, h } = zone;
  const rx = round2(x + w);
  const by = round2(y + h);
  if (preset === 'rect') {
    const rest = { ...zone };
    delete rest.polygon;
    return { ...rest, area: zoneArea(w, h, siteArea) };
  }
  if (preset === 'free-poly') {
    if (zone.polygon && zone.polygon.length >= 3) return zone;
    return updateZonePolygon(
      zone,
      [
        { x, y },
        { x: rx, y },
        { x: rx, y: by },
        { x, y: by },
      ],
      siteArea,
    );
  }
  if (preset === 'l-shape') {
    const cx = round2(w * 0.42);
    const cy = round2(h * 0.42);
    return updateZonePolygon(
      zone,
      [
        { x, y },
        { x: rx, y },
        { x: rx, y: by - cy },
        { x: rx - cx, y: by - cy },
        { x: rx - cx, y: by },
        { x, y: by },
      ],
      siteArea,
    );
  }
  if (preset === 'chamfer') {
    const c = round2(Math.min(w, h) * 0.28);
    return updateZonePolygon(
      zone,
      [
        { x, y },
        { x: rx, y },
        { x: rx, y: by - c },
        { x: rx - c, y: by },
        { x, y: by },
      ],
      siteArea,
    );
  }
  if (preset === 'trapezoid') {
    const inset = round2(w * 0.18);
    return updateZonePolygon(
      zone,
      [
        { x: x + inset, y },
        { x: rx - inset * 0.4, y },
        { x: rx, y: by },
        { x, y: by },
      ],
      siteArea,
    );
  }
  if (preset === 'capsule') {
    // 圆角流线：12 顶点平滑圆角轮廓，避免死板矩形
    const r = round2(Math.min(w, h) * 0.44);
    const pts: { x: number; y: number }[] = [];
    const corners: [number, number, number][] = [
      [rx - r, y + r, -Math.PI / 2],
      [rx - r, by - r, 0],
      [x + r, by - r, Math.PI / 2],
      [x + r, y + r, Math.PI],
    ];
    for (const [cx, cy, a0] of corners) {
      for (let i = 0; i < 3; i += 1) {
        const a = a0 + (i / 2) * (Math.PI / 2);
        pts.push({
          x: round2(cx + Math.cos(a) * r),
          y: round2(cy + Math.sin(a) * r),
        });
      }
    }
    return updateZonePolygon(zone, pts, siteArea);
  }
  // oct：八角切角亭/展厅轮廓
  const cx = round2(w * 0.24);
  const cy = round2(h * 0.24);
  return updateZonePolygon(
    zone,
    [
      { x: x + cx, y },
      { x: rx - cx, y },
      { x: rx, y: y + cy },
      { x: rx, y: by - cy },
      { x: rx - cx, y: by },
      { x: x + cx, y: by },
      { x, y: by - cy },
      { x, y: y + cy },
    ],
    siteArea,
  );
}

/** 收缩并推开全部分区，在块与块之间留出明确路网/步行廊道净距（单位：米）。 */
export function addCorridorSpacing<
  T extends { x: number; y: number; w: number; h: number; area: number; polygon?: { x: number; y: number }[] },
>(zones: readonly T[], gapM: number, siteW: number, siteD: number, siteArea: number): T[] {
  if (zones.length === 0) return [];
  const halfGapX = Math.max(0.5, Math.min(gapM / 2, siteW * 0.08));
  const halfGapY = Math.max(0.5, Math.min(gapM / 2, siteD * 0.08));
  const minW = Math.max(MIN_M, siteW * 0.04);
  const minH = Math.max(MIN_M, siteD * 0.04);

  return zones.map((z) => {
    const r = zoneRect(z, siteW, siteD);
    const shrinkX = Math.min(halfGapX, Math.max(0, (r.w - minW) / 2));
    const shrinkY = Math.min(halfGapY, Math.max(0, (r.h - minH) / 2));
    const nextRect: RectM = {
      x: r.x + shrinkX,
      y: r.y + shrinkY,
      w: Math.max(minW, r.w - shrinkX * 2),
      h: Math.max(minH, r.h - shrinkY * 2),
    };
    return rectToZone(z, nextRect, siteW, siteD, siteArea);
  });
}

function zonePoly(z: { x: number; y: number; w: number; h: number; polygon?: { x: number; y: number }[] }) {
  if (z.polygon && z.polygon.length >= 3) return z.polygon;
  return [
    { x: z.x, y: z.y },
    { x: z.x + z.w, y: z.y },
    { x: z.x + z.w, y: z.y + z.h },
    { x: z.x, y: z.y + z.h },
  ];
}

function pointInPolyStrict(px: number, py: number, poly: readonly { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > py !== b.y > py) {
      const ix = ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x;
      if (px < ix) inside = !inside;
    }
  }
  return inside;
}

function segCrossProper(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
): boolean {
  const cross = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  return ((d1 > 1e-4 && d2 < -1e-4) || (d1 < -1e-4 && d2 > 1e-4)) &&
    ((d3 > 1e-4 && d4 < -1e-4) || (d3 < -1e-4 && d4 > 1e-4));
}

/** 精确判断两个分区是否重叠（支持 L 形等凹多边形，避免院落嵌入 L 形缺口时误报重叠）。 */
export function zonesOverlap(
  a: { x: number; y: number; w: number; h: number; polygon?: { x: number; y: number }[] },
  b: { x: number; y: number; w: number; h: number; polygon?: { x: number; y: number }[] },
): boolean {
  const eps = 1e-3;
  if (!(a.x < b.x + b.w - eps && a.x + a.w > b.x + eps && a.y < b.y + b.h - eps && a.y + a.h > b.y + eps)) {
    return false;
  }
  if (!a.polygon?.length && !b.polygon?.length) return true;

  const pa = zonePoly(a);
  const pb = zonePoly(b);
  for (let i = 0; i < pa.length; i += 1) {
    const a1 = pa[i]!;
    const a2 = pa[(i + 1) % pa.length]!;
    for (let j = 0; j < pb.length; j += 1) {
      if (segCrossProper(a1, a2, pb[j]!, pb[(j + 1) % pb.length]!)) return true;
    }
  }
  // 采样内部顶点与各边中点向内缩微小距离判定包含关系
  const sampleInside = (src: readonly { x: number; y: number }[], target: readonly { x: number; y: number }[]) => {
    const cx = src.reduce((s, p) => s + p.x, 0) / src.length;
    const cy = src.reduce((s, p) => s + p.y, 0) / src.length;
    for (const p of src) {
      const ix = p.x + (cx - p.x) * 0.02;
      const iy = p.y + (cy - p.y) * 0.02;
      if (pointInPolyStrict(ix, iy, target)) return true;
    }
    return pointInPolyStrict(cx, cy, target);
  };
  return sampleInside(pa, pb) || sampleInside(pb, pa);
}
