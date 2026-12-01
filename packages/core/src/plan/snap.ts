// 吸附：先有不规则多边形，再把「接近横平竖直」的边吸成横平竖直。
//
// 这是用户明确要求的顺序：
//   第一步 松弛出不规则多边形（自由形态，允许斜边）
//   第二步 只吸附「偏向轴向」的边，斜的留着不动
//
// 判据：一条边与最近轴向的夹角 < tolerance 就吸附；超过就保留 ——
// 斜边是设计感来源，全吸成矩形就死板了。
//
// 吸附后要重新闭合多边形：移动顶点可能造成新的零长边或自交。

const r2 = (v: number): number => Math.round(v * 100) / 100;
const EPS = 1e-4;

export interface SnapPoint {
  x: number;
  y: number;
}

/** 吸附只关心这四件事，别的一律不要求（否则调用方要为了类型去造索引签名）。 */
export interface PolyCellLike {
  id: string;
  poly: SnapPoint[];
  area: number;
  centroid: SnapPoint;
}

export interface SnapResult {
  poly: SnapPoint[];
  snapped: number;
  kept: number;
}

/** 选择性吸附：只把接近轴向的边拉直。 */
export function snapToAxes(poly: readonly SnapPoint[], tolDeg = 12): SnapResult {
  const tol = (tolDeg * Math.PI) / 180;
  const n = poly.length;
  if (n < 3) return { poly: poly as SnapPoint[], snapped: 0, kept: 0 };

  const pts = poly.map((p) => ({ x: p.x, y: p.y }));
  let snapped = 0;
  let kept = 0;

  // 逐边判断：水平边 → 两端 y 取均值；垂直边 → 两端 x 取均值
  for (let i = 0; i < n; i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.3) continue;

    const ang = Math.atan2(dy, dx);
    const axes = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    let bestAxis = 0;
    let bestDiff = Infinity;
    for (const ax of axes) {
      let d = Math.abs(ang - ax);
      if (d > Math.PI) d = 2 * Math.PI - d;
      if (d < bestDiff) {
        bestDiff = d;
        bestAxis = ax;
      }
    }

    if (bestDiff <= tol) {
      // 吸成轴向
      const horizontal = Math.abs(Math.sin(bestAxis)) < 0.5;
      if (horizontal) {
        const y = (a.y + b.y) / 2;
        a.y = r2(y);
        b.y = r2(y);
      } else {
        const x = (a.x + b.x) / 2;
        a.x = r2(x);
        b.x = r2(x);
      }
      snapped += 1;
    } else {
      kept += 1;
    }
  }

  // 清掉因吸附产生的重合点
  const cleaned: SnapPoint[] = [];
  for (const p of pts) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.abs(last.x - p.x) > 0.05 || Math.abs(last.y - p.y) > 0.05) cleaned.push(p);
  }
  while (cleaned.length > 2) {
    const a = cleaned[0]!;
    const b = cleaned[cleaned.length - 1]!;
    if (Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05) cleaned.pop();
    else break;
  }

  return { poly: cleaned.length >= 3 ? cleaned : pts, snapped, kept };
}

function polyArea(poly: readonly SnapPoint[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    s += p.x * q.y - q.x * p.y;
  }
  return s / 2;
}

function polyCentroid(poly: readonly SnapPoint[]): SnapPoint {
  const a = polyArea(poly);
  if (Math.abs(a) < EPS) {
    return {
      x: r2(poly.reduce((s, p) => s + p.x, 0) / poly.length),
      y: r2(poly.reduce((s, p) => s + p.y, 0) / poly.length),
    };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const cross = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * cross;
    cy += (p.y + q.y) * cross;
  }
  return { x: r2(cx / (6 * a)), y: r2(cy / (6 * a)) };
}

/** 全量吸附，返回统计。 */
export function snapAllCells<T extends PolyCellLike>(
  cells: readonly T[],
  tolDeg = 12,
): { cells: T[]; stats: { snapped: number; kept: number; ratio: number } } {
  let totalSnapped = 0;
  let totalKept = 0;
  const out = cells.map((c) => {
    const r = snapToAxes(c.poly, tolDeg);
    totalSnapped += r.snapped;
    totalKept += r.kept;
    return {
      ...c,
      poly: r.poly,
      area: r2(Math.abs(polyArea(r.poly))),
      centroid: polyCentroid(r.poly),
    };
  });
  return {
    cells: out,
    stats: { snapped: totalSnapped, kept: totalKept, ratio: totalSnapped / Math.max(1, totalSnapped + totalKept) },
  };
}