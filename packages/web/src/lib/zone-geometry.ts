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
