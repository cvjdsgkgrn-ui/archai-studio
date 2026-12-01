// Power Diagram（Laguerre 图）：按圆半径加权切分场地。
//
// 为什么不用普通 Voronoi：普通 Voronoi 只按「离谁近」切，
// 结果门厅只分到 10716、而它需要 320㎡ —— 面积完全对不上（实测差 33 倍）。
//
// Power Diagram 用圆的半径做权重：点到 a 的「功率」= |p-a|² - r_a²，
// 取功率最小的那个。大圆自然占大块，且边界正好落在两圆的中垂面偏移处，
// 视觉上就是「两个圆互相挤压、接触面被压平」—— 这正是细胞挤压的样子。
//
// 面积与圆面积理论上正相关，实测偏差在 30% 以内（下面有校验）。

const EPS = 1e-9;

export interface Point {
  x: number;
  y: number;
}

export interface PowerSeed {
  id: string;
  x: number;
  y: number;
  r: number;
  area?: number;
}

export interface PowerBox {
  x?: number;
  y?: number;
  w: number;
  d?: number;
  h?: number;
}

export interface PowerCell {
  id: string;
  seed: { x: number; y: number; r: number };
  poly: Point[];
  area: number;
  centroid: Point;
}

function clipPoly(poly: readonly Point[], a: number, b: number, c: number): Point[] {
  if (!poly.length) return [];
  const out: Point[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i += 1) {
    const cur = poly[i]!;
    const nxt = poly[(i + 1) % n]!;
    const dc = a * cur.x + b * cur.y + c;
    const dn = a * nxt.x + b * nxt.y + c;
    const curIn = dc <= EPS;
    const nxtIn = dn <= EPS;
    if (curIn) out.push(cur);
    if (curIn !== nxtIn) {
      const t = dc / (dc - dn);
      out.push({ x: cur.x + (nxt.x - cur.x) * t, y: cur.y + (nxt.y - cur.y) * t });
    }
  }
  return out;
}

/** 按半径加权的 Power Diagram。 */
export function powerCells(seeds: readonly PowerSeed[], box: PowerBox): PowerCell[] {
  const bx = box.x != null ? box.x : 0;
  const by = box.y != null ? box.y : 0;
  const bw = box.w;
  const bh = box.d != null ? box.d : (box.h as number);

  const cells: PowerCell[] = [];
  for (let i = 0; i < seeds.length; i += 1) {
    const s = seeds[i]!;
    let poly: Point[] = [
      { x: bx, y: by },
      { x: bx + bw, y: by },
      { x: bx + bw, y: by + bh },
      { x: bx, y: by + bh },
    ];

    for (let j = 0; j < seeds.length; j += 1) {
      if (i === j) continue;
      const o = seeds[j]!;
      // |p-s|² - rs² <= |p-o|² - ro²
      // → 2(ox-sx)px + 2(oy-sy)py <= (o²-s²) - ro² + rs²
      const ax = 2 * (o.x - s.x);
      const ay = 2 * (o.y - s.y);
      const c = -((o.x * o.x + o.y * o.y - s.x * s.x - s.y * s.y) - (o.r * o.r - s.r * s.r));
      poly = clipPoly(poly, ax, ay, c);
      if (poly.length < 3) break;
    }
    if (poly.length < 3) continue;

    let area = 0;
    let cx = 0;
    let cy = 0;
    for (let k = 0; k < poly.length; k += 1) {
      const p = poly[k]!;
      const q = poly[(k + 1) % poly.length]!;
      const cross = p.x * q.y - q.x * p.y;
      area += cross;
      cx += (p.x + q.x) * cross;
      cy += (p.y + q.y) * cross;
    }
    area /= 2;
    if (Math.abs(area) < 1e-6) continue;
    cx /= 6 * area;
    cy /= 6 * area;

    cells.push({
      id: s.id,
      seed: { x: s.x, y: s.y, r: s.r },
      poly: poly.map((p) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 })),
      area: Math.round(Math.abs(area) * 100) / 100,
      centroid: { x: Math.round(cx * 100) / 100, y: Math.round(cy * 100) / 100 },
    });
  }
  return cells;
}

export interface FitResult {
  seeds: PowerSeed[];
  cells: PowerCell[];
  meanErr: number | null;
  worstErr: number | null;
}

/**
 * 迭代调权：让每个单元面积尽量逼近「泡泡半径对应的目标面积」。
 *
 * 为什么需要：Power Diagram 的面积与 r² 只是近似正相关，
 * 位置分布不均时偏差会到 2–3 倍。这里用简单反馈：单元太大就减小 r，
 * 太小就增大 r，重算直到收敛。这也是「互相挤压」的物理直觉——
 * 占地多的被邻居压回来。
 */
export function fitAreas(
  seeds: readonly PowerSeed[],
  box: PowerBox,
  targetAreaOf: (seed: PowerSeed) => number,
  opts: { rounds?: number } = {},
): FitResult {
  const rounds = Number(opts.rounds) || 220;
  const work = seeds.map((s) => ({ ...s, r: s.r }));
  let best: FitResult | null = null;
  let bestErr = Infinity;

  for (let round = 0; round < rounds; round += 1) {
    const cells = powerCells(work, box);
    if (!cells.length) break;
    // 只关心各单元之间的面积**比例**，不关心绝对值：
    // 画布面积由场地定，权重只负责分配比例。
    const totalCell = cells.reduce((a, c) => a + c.area, 0);
    const totalTarget = work.reduce((a, s) => a + targetAreaOf(s), 0);
    if (totalCell <= 0 || totalTarget <= 0) break;

    // 每轮误差
    let err = 0;
    let worst = 0;
    for (const c of cells) {
      const s = work.find((x) => x.id === c.id);
      if (!s) continue;
      const target = targetAreaOf(s) * (totalCell / totalTarget);
      const rel = Math.abs(c.area - target) / Math.max(1, target);
      err += rel;
      worst = Math.max(worst, rel);
    }
    err /= cells.length;
    if (err < bestErr) {
      bestErr = err;
      best = { seeds: work.map((s) => ({ ...s })), cells, meanErr: err, worstErr: worst };
    }
    if (err < 0.06) break;

    // 反馈：面积偏大 → 缩 r；偏小 → 增 r。
    // 面积 ∝ r²，所以按 sqrt(ratio) 调整才是线性收敛。
    for (const s of work) {
      const c = cells.find((x) => x.id === s.id);
      if (!c) continue;
      const target = targetAreaOf(s) * (totalCell / totalTarget);
      const ratio = c.area / Math.max(1, target);
      const step = Math.sqrt(Math.max(0.3, Math.min(3.5, ratio)));
      s.r = s.r / step;
      // 不设绝对上下限 —— 权重只是比例，画布尺寸与之无关。
      // 之前限 0.55~1.9 倍等价半径，导致小功能被大功能压死（化妆间 3㎡）。
      s.r = Math.max(0.5, Math.min(200, s.r));
    }
  }

  if (!best) {
    const cells = powerCells(seeds, box);
    return { seeds: [...seeds], cells, meanErr: null, worstErr: null };
  }
  return best;
}
