// 交接边宽度：相邻分区之间必须开得了门。
//
// 用户指出的问题：办公和后台的交接「顶多是一片墙，打不通」。
// 这不是审美问题 —— 门要 1.0~1.5 m 净宽，加上门垛与结构，
// 实际需要 ≥ 1.8 m 的连续共享边。
//
// 所以「相邻」要区分两档：
//   接触（contact）   共享边 0.5~1.8 m，等于一堵墙，不可通行
//   门洞（doorway）   共享边 ≥ 1.8 m，可以开门，才算真正连通
//
// 强关系（权重 ≥ 6）的功能之间必须达到 doorway；否则关系在图上成立，
// 在平面里却是假的。

const r2 = (v: number): number => Math.round(v * 100) / 100;

export const DOORWAY_MIN = 1.8; // 净宽 1.2 m + 两侧门垛
export const CONTACT_MIN = 0.5; // 低于此视为不接触

export interface PolyLike {
  id: string;
  poly: readonly { x: number; y: number }[];
}

/** 计算两单元之间的共享边长度（多边形共线重叠段）。 */
export function sharedEdgeLength(A: PolyLike, B: PolyLike, tol = 0.3): number {
  // 通用共线重叠检测：支持任意方向（斜边也算相邻）
  let best = 0;
  const nA = A.poly.length;
  const nB = B.poly.length;
  for (let i = 0; i < nA; i += 1) {
    const a1 = A.poly[i]!;
    const a2 = A.poly[(i + 1) % nA]!;
    const aLen = Math.hypot(a2.x - a1.x, a2.y - a1.y);
    if (aLen < 0.2) continue;
    const aDir = { x: (a2.x - a1.x) / aLen, y: (a2.y - a1.y) / aLen };
    for (let j = 0; j < nB; j += 1) {
      const b1 = B.poly[j]!;
      const b2 = B.poly[(j + 1) % nB]!;
      const bLen = Math.hypot(b2.x - b1.x, b2.y - b1.y);
      if (bLen < 0.2) continue;
      const bDir = { x: (b2.x - b1.x) / bLen, y: (b2.y - b1.y) / bLen };
      // 平行判定
      const cross = Math.abs(aDir.x * bDir.y - aDir.y * bDir.x);
      if (cross > 0.15) continue;
      // 到直线的距离判定（a1 到 b 所在直线的垂距）
      const perp = Math.abs((b1.x - a1.x) * aDir.y - (b1.y - a1.y) * aDir.x);
      if (perp > tol) continue;
      // 投影重叠长度
      const projB1 = (b1.x - a1.x) * aDir.x + (b1.y - a1.y) * aDir.y;
      const projB2 = (b2.x - a1.x) * aDir.x + (b2.y - a1.y) * aDir.y;
      const lo = Math.max(0, Math.min(projB1, projB2));
      const hi = Math.min(aLen, Math.max(projB1, projB2));
      if (hi > lo) best = Math.max(best, hi - lo);
    }
  }
  return r2(best);
}

export interface AdjRelation {
  a: string;
  b: string;
  flow?: number;
  service?: number;
  hard?: boolean;
  reason?: string;
}

export interface AdjResult {
  a: string;
  b: string;
  sharedLength: number;
  status: 'doorway' | 'contact' | 'none';
  need: 'doorway' | 'contact';
  ok: boolean;
  flow: number;
  why: string;
}

export interface AdjReport {
  results: AdjResult[];
  unconnected: number;
  wallOnly: number;
  doorwayMin: number;
  ok: boolean;
}

/** 全量交接检查。 */
export function checkAdjacency(cells: readonly PolyLike[], relations: readonly AdjRelation[]): AdjReport {
  const byId = new Map(cells.map((c) => [c.id, c]));
  const results: AdjResult[] = [];
  let unconnected = 0;
  let wallOnly = 0;

  for (const rel of relations) {
    const A = byId.get(rel.a);
    const B = byId.get(rel.b);
    if (!A || !B) continue;
    const len = sharedEdgeLength(A, B);
    const need: 'doorway' | 'contact' = (rel.flow || 0) >= 6 || rel.hard ? 'doorway' : 'contact';
    let status: 'doorway' | 'contact' | 'none' = 'none';
    if (len >= DOORWAY_MIN) status = 'doorway';
    else if (len >= CONTACT_MIN) status = 'contact';

    const ok = need === 'doorway' ? status === 'doorway' : status !== 'none';
    if (status === 'none') unconnected += 1;
    else if (status === 'contact' && need === 'doorway') wallOnly += 1;

    results.push({
      a: rel.a,
      b: rel.b,
      sharedLength: len,
      status,
      need,
      ok,
      flow: rel.flow || 0,
      why: rel.reason || '',
    });
  }

  return {
    results,
    unconnected,
    wallOnly,
    doorwayMin: DOORWAY_MIN,
    ok: unconnected === 0 && wallOnly === 0,
  };
}

export interface SeedLike {
  id: string;
  x: number;
  y: number;
  r?: number;
  area?: number;
}

/**
 * 松弛时的交接修正：交接不足的强关系，把两个种子推近，
 * 让 Power 分区给它们更长的共享边。
 */
export function adjacencyCorrection<T extends SeedLike>(
  seeds: readonly T[],
  cells: readonly PolyLike[],
  relations: readonly AdjRelation[],
  opts: { minLen?: number } = {},
): T[] {
  const minLen = Number(opts.minLen) || DOORWAY_MIN;
  const byId = new Map(cells.map((c) => [c.id, c]));
  const work = seeds.map((s) => ({ ...s }));
  const pos = new Map(work.map((s) => [s.id, s]));

  for (const rel of relations) {
    if ((rel.flow || 0) < 6 && !rel.hard) continue;
    const A = byId.get(rel.a);
    const B = byId.get(rel.b);
    if (!A || !B) continue;
    const len = sharedEdgeLength(A, B);
    if (len >= minLen) continue;

    const SA = pos.get(rel.a);
    const SB = pos.get(rel.b);
    if (!SA || !SB) continue;

    // 交接太短 → 两种子互相靠近（缩短距离会让共享边变长）
    const dx = SB.x - SA.x;
    const dy = SB.y - SA.y;
    const d = Math.hypot(dx, dy) || 0.01;
    const deficit = (minLen - len) / minLen;
    const pull = Math.min(d * 0.12 * deficit, d * 0.25);
    SA.x += (dx / d) * pull;
    SA.y += (dy / d) * pull;
    SB.x -= (dx / d) * pull;
    SB.y -= (dy / d) * pull;
  }

  return work;
}
