// 流线：直接连接各功能中心点，用低张力曲线。
//
// 上一版错在哪：沿单元共享边界走（Dijkstra 求最短路）。
// 结果是横平竖直的折线，贴着几个边走 —— 又硬又不像人走的路。
//
// 但边界路由的初衷是对的：不想让流线穿过别的功能。
// 两者取舍：**流线是关系表达，不是路径规划**。
// 概念阶段的流线要告诉人「谁连着谁」，所以直接连中心点。
// 真实路径穿不穿房间，那是平面深化阶段的事。
//
// 曲线控制：用 Catmull-Rom 但压低张力（tension 0.18），
// 既不生硬，也不会大弧过冲飞出场地。

const r2 = (v: number): number => Math.round(v * 100) / 100;

export interface Pt {
  x: number;
  y: number;
  id?: string;
  attached?: string;
}

/**
 * 生成一条流线的控制点：入口点 + 各功能质心。
 * @param stops 功能 id 序列（可能含 ENTRY_*）
 * @param idToPoint id → {x,y}
 * @param cells 单元（取质心）
 */
export function flowControlPoints(
  stops: readonly string[],
  idToPoint: Map<string, { x: number; y: number }>,
  cells: readonly { id: string; centroid: { x: number; y: number } }[],
  attachedHost?: Map<string, string> | null,
): Pt[] {
  const byId = new Map(cells.map((c) => [c.id, c.centroid]));
  const pts: Pt[] = [];
  for (const s of stops) {
    // 入口点直接取（不替换成单元）
    if (idToPoint.has(s) && String(s).startsWith('ENTRY')) {
      const p = idToPoint.get(s)!;
      pts.push({ x: r2(p.x), y: r2(p.y), id: s });
      continue;
    }
    if (String(s).startsWith('EXIT')) {
      const p = idToPoint.get(s);
      if (p) pts.push({ x: r2(p.x), y: r2(p.y), id: s });
      continue;
    }
    const c = byId.get(s);
    if (c) {
      pts.push({ x: r2(c.x), y: r2(c.y), id: s });
      continue;
    }
    // 附着型功能（售票）：没有独立单元，落在宿主与上一站之间 35% 处。
    // 这样「买票」这一步在路径上明确可见，不会被跳过。
    const host = attachedHost?.get(s);
    const hc = host ? byId.get(host) : null;
    const prev = pts[pts.length - 1];
    if (hc && prev) {
      pts.push({
        x: r2(hc.x + (prev.x - hc.x) * 0.65),
        y: r2(hc.y + (prev.y - hc.y) * 0.65),
        id: s,
        attached: host ?? undefined,
      });
    }
  }
  // 去掉相邻重复点
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 0.8) out.push(p);
  }
  return out;
}

/**
 * 低张力 Catmull-Rom → 三次贝塞尔路径。
 * tension 0.18：直连感强，拐弯柔和，不会像样条那样甩出去。
 */
export function smoothPathLowTension(points: readonly Pt[], tension = 0.18): string {
  if (points.length < 2) return '';
  const t = tension;
  let d = 'M' + points[0]!.x.toFixed(2) + ',' + points[0]!.y.toFixed(2);
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) * t;
    const c1y = p1.y + (p2.y - p0.y) * t;
    const c2x = p2.x - (p3.x - p1.x) * t;
    const c2y = p2.y - (p3.y - p1.y) * t;
    d +=
      ' C' +
      c1x.toFixed(2) +
      ',' +
      c1y.toFixed(2) +
      ' ' +
      c2x.toFixed(2) +
      ',' +
      c2y.toFixed(2) +
      ' ' +
      p2.x.toFixed(2) +
      ',' +
      p2.y.toFixed(2);
  }
  return d;
}
