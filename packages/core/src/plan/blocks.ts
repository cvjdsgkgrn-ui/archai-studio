// 最小单元块：把骨架变成场地里的矩形占位块。
//
// 为什么不直接做 Power 分区：之前种子位置来自泡泡挤压，没有任何拓扑约束，
// 于是最该相邻的两个功能被推到场地两端（实测门厅与观众厅不相邻）。
//
// 现在：
//   1 主轴（门厅→观众厅→舞台→后台）排成一条带，沿场地长边展开
//      每个功能的宽度 = 带长 × 面积占比，进深 = 面积 / 宽度
//   2 枝功能挂在宿主旁边（主轴的上侧或下侧），按面积定尺寸
//   3 每个块给出中心点 —— 这就是 Power 分区的种子，带拓扑信息
//
// 好处：种子位置天然满足「主轴一条线、枝挂在宿主旁」，面积再校准就不会
// 破坏这些关系。
import type { ProgramItem } from './site.js';
import type { Skeleton } from './skeleton.js';

const r2 = (v: number): number => Math.round(v * 100) / 100;

export interface LayoutBox {
  x: number;
  y: number;
  w: number;
  d?: number;
  h?: number;
}

export interface LayoutBlock {
  id: string;
  label: string;
  area: number;
  onSpine: boolean;
  spineIndex?: number;
  host?: string;
  side?: number;
  tier?: number;
  x: number;
  y: number;
  w: number;
  d: number;
  alongShare?: number;
}

export interface LayoutSeed {
  id: string;
  label: string;
  area: number;
  x: number;
  y: number;
  r: number;
}

export interface LayoutResult {
  blocks: LayoutBlock[];
  seeds: LayoutSeed[];
  spine: string[];
  horizontal: boolean;
  bandDepth: number;
  coverage: number;
  dropped: { id: string; label: string; area: number }[];
  shrunk: { id: string; label: string; area: number }[];
}

/** 骨架 → 矩形块。 */
export function layoutBlocks(
  skeleton: Skeleton,
  nodes: readonly ProgramItem[],
  box: LayoutBox,
  opts: { mainRatio?: number; roadSide?: string } = {},
): LayoutResult {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const W = box.w;
  const H = box.d != null ? box.d : (box.h as number);

  // 主轴横着走（场地长边），这是最经济的布置
  const horizontal = W >= H;
  const longSide = horizontal ? W : H;
  const shortSide = horizontal ? H : W;

  const spine = skeleton.spine.filter((id) => byId.has(id));
  if (!spine.length) {
    return {
      blocks: [],
      seeds: [],
      spine: [],
      horizontal,
      bandDepth: 0,
      coverage: 0,
      dropped: [],
      shrunk: [],
    };
  }

  const spineArea = spine.reduce((a, id) => a + (byId.get(id)!.area || 0), 0);
  // 主轴带进深反解：主轴各功能的面积总和 ÷ 带长，就是需要的进深。
  // 之前定死 52%，导致大功能（排练厅 200、黑匣子 260）找不到空位。
  const needDepth = spineArea / Math.max(1, longSide);
  const maxDepth = shortSide * (Number(opts.mainRatio) || 0.58);
  const bandDepth = Math.min(maxDepth, Math.max(needDepth * 1.05, shortSide * 0.28));

  // 主轴各功能：宽度按面积占比，进深 = 面积 / 宽度
  const blocks: LayoutBlock[] = [];
  let cursor = 0;
  const spineWidths = spine.map((id) => (byId.get(id)!.area || 0) / spineArea);

  for (let i = 0; i < spine.length; i += 1) {
    const id = spine[i]!;
    const n = byId.get(id)!;
    const share = spineWidths[i]!;
    const along = longSide * share; // 沿主轴方向的尺寸
    const across = Math.min(bandDepth, (n.area || 1) / Math.max(0.5, along));
    const start = cursor;
    cursor += along;

    // 主轴带居中布置。
    //
    // 试过贴道路侧：门厅确实贴上了场地南边（主入口能开对位置），
    // 但主轴被压到场地一侧后与后勤、设备撞在一起，
    // 面积偏差 5.9% → 13.7%，可开门 8/9 → 6/9。
    // 得不偿失 —— 入口定位是记录级问题，不该拿布局质量换。
    const acrossStart = (shortSide - across) / 2;
    blocks.push({
      id,
      label: n.label,
      area: n.area,
      onSpine: true,
      spineIndex: i,
      x: horizontal ? box.x + start : box.x + acrossStart,
      y: horizontal ? box.y + acrossStart : box.y + start,
      w: horizontal ? along : across,
      d: horizontal ? across : along,
      alongShare: r2(share),
    });
  }

  // 大枝优放端部：主轴带两端之外有完整高度，适合 200㎡ 以上的功能
  const endPlacement = true;

  // 枝：用槽位分配，保证不重叠
  const placed = blocks.map((b) => ({ x: b.x, y: b.y, w: b.w, d: b.d }));
  const overlapsAny = (cand: { x: number; y: number; w: number; d: number }): boolean =>
    placed.some((q) => {
      const ox = Math.min(cand.x + cand.w, q.x + q.w) - Math.max(cand.x, q.x);
      const oy = Math.min(cand.y + cand.d, q.y + q.d) - Math.max(cand.y, q.y);
      return ox > 0.3 && oy > 0.3;
    });

  interface TrySlot {
    x: number;
    y: number;
    side: number;
    ring: number;
    slide: number;
    dist?: number;
  }

  // 试放：宿主两侧 + 逐步外推，找第一个不重叠的位置
  const findFreeSlot = (host: LayoutBlock, bw: number, bd: number, sideDir: number): TrySlot | null => {
    const tries: TrySlot[] = [];
    // 端部槽：主轴带左右（或上下）两端之外，有完整进深
    const spineB = blocks.filter((b) => b.onSpine).sort((a, b2) => (a.spineIndex ?? 0) - (b2.spineIndex ?? 0));
    const spineAvg = spineB.length
      ? spineB.reduce((a, b2) => a + b2.w * b2.d, 0) / spineB.length
      : 0;
    const isBigBranch = bw * bd > spineAvg * 1.2;
    if (endPlacement && spineB.length && isBigBranch) {
      const first = spineB[0]!;
      const last = spineB[spineB.length - 1]!;
      const W3 = box.w;
      const H3 = box.d != null ? box.d : (box.h as number);
      if (horizontal) {
        // 带下方与上方各一条通长空带，按高度切成若干段
        const bands = [
          { y0: box.y + 0.6, y1: first.y - 0.6 },
          { y0: last.y + last.d + 0.6, y1: box.y + H3 - 0.6 },
        ];
        for (const bd2 of bands) {
          const hh = bd2.y1 - bd2.y0;
          if (hh < bd * 0.8) continue;
          for (let n2 = 0; n2 * bw < W3; n2 += 1) {
            tries.push({
              x: box.x + 0.6 + n2 * bw * 1.02,
              y: bd2.y0,
              side: bd2.y0 < H3 / 2 ? -1 : 1,
              ring: 0,
              slide: n2,
            });
          }
        }
      } else {
        const bands = [
          { x0: box.x + 0.6, x1: first.x - 0.6 },
          { x0: last.x + last.w + 0.6, x1: box.x + W3 - 0.6 },
        ];
        for (const bd2 of bands) {
          const ww = bd2.x1 - bd2.x0;
          if (ww < bw * 0.8) continue;
          for (let n2 = 0; n2 * bd < H3; n2 += 1) {
            tries.push({
              x: bd2.x0,
              y: box.y + 0.6 + n2 * bd * 1.02,
              side: bd2.x0 < W3 / 2 ? -1 : 1,
              ring: 0,
              slide: n2,
            });
          }
        }
      }
    }
    for (let ring = 0; ring < 6; ring += 1) {
      for (const side of sideDir > 0 ? [1, -1] : [-1, 1]) {
        for (let slide = -2; slide <= 2; slide += 1) {
          let cx: number;
          let cy: number;
          if (horizontal) {
            cx = host.x + host.w / 2 - bw / 2 + slide * bw * 0.9;
            cy =
              side > 0
                ? host.y + host.d + 0.6 + ring * (bd + 0.6)
                : host.y - bd - 0.6 - ring * (bd + 0.6);
          } else {
            cy = host.y + host.d / 2 - bd / 2 + slide * bd * 0.9;
            cx =
              side > 0
                ? host.x + host.w + 0.6 + ring * (bw + 0.6)
                : host.x - bw - 0.6 - ring * (bw + 0.6);
          }
          tries.push({ x: cx, y: cy, side, ring, slide });
        }
      }
    }
    // 网格兜底：场地全域扫描（按距离排序后仍是宿主附近优先），
    // 保证宿主周围占满时也放得下，而不是直接失败
    {
      const Wg = box.w;
      const Hg = box.d != null ? box.d : (box.h as number);
      for (let gx = box.x + 0.5; gx + bw <= box.x + Wg - 0.2; gx += Math.max(2, bw * 0.4)) {
        for (let gy = box.y + 0.5; gy + bd <= box.y + Hg - 0.2; gy += Math.max(2, bd * 0.4)) {
          tries.push({ x: gx, y: gy, side: 1, ring: 9, slide: 0 });
        }
      }
    }
    // 优先选在场地内的
    const W2 = box.w;
    const H2 = box.d != null ? box.d : (box.h as number);
    const inBounds = tries.filter(
      (t) =>
        t.x >= box.x + 0.2 &&
        t.y >= box.y + 0.2 &&
        t.x + bw <= box.x + W2 - 0.2 &&
        t.y + bd <= box.y + H2 - 0.2,
    );
    const pool = inBounds.length ? inBounds : tries;
    // 按到宿主的距离排序：枝必须贴着宿主，不能为了不重叠就跑到场地另一头
    const hx = host.x + host.w / 2;
    const hy = host.y + host.d / 2;
    const sorted = pool
      .map((t) => ({ ...t, dist: Math.hypot(t.x + bw / 2 - hx, t.y + bd / 2 - hy) }))
      .sort((a, b2) => (a.dist ?? 0) - (b2.dist ?? 0));
    for (const t of sorted) {
      const cand = { x: t.x, y: t.y, w: bw, d: bd };
      if (!overlapsAny(cand)) return t;
    }
    return null;
  };

  // 枝：挂在宿主旁边
  const branches = [...skeleton.order.entries()].filter(([, pos]) => !pos.onSpine);
  const slotCount = new Map<string, number>();
  const dropped: LayoutResult['dropped'] = [];
  const shrunk: LayoutResult['shrunk'] = [];

  for (const [id, pos] of branches) {
    const n = byId.get(id);
    if (!n) continue;
    const host = blocks.find((b) => b.id === pos.host);
    if (!host) continue;

    const bw = Math.max(2.5, Math.sqrt(n.area || 1) * 1.15);
    const bd = (n.area || 1) / bw;

    const k = slotCount.get(pos.host!) || 0;
    slotCount.set(pos.host!, k + 1);
    // 放不下时先缩到 60% 再试一次 —— 早先直接 continue，功能被静默吃掉
    // （实测任务书 8 个功能只落了 6 个，舞台 400㎡ 与卸货仓储 110㎡ 消失）。
    // 缩小后仍放不下才放弃，并记进 dropped 让上层报出来，不假装没这回事。
    let slot = findFreeSlot(host, bw, bd, k % 2 === 0 ? 1 : -1);
    let useW = bw;
    let useD = bd;
    if (!slot) {
      useW = Math.max(3, bw * 0.6);
      useD = Math.max(3, bd * 0.6);
      slot = findFreeSlot(host, useW, useD, k % 2 === 0 ? 1 : -1);
      if (slot) shrunk.push({ id, label: n.label, area: n.area });
    }
    if (!slot) {
      dropped.push({ id, label: n.label, area: n.area });
      continue;
    }
    const bx = slot.x;
    const by = slot.y;
    placed.push({ x: bx, y: by, w: useW, d: useD });

    blocks.push({
      id,
      label: n.label,
      area: n.area,
      onSpine: false,
      host: pos.host,
      side: slot.side,
      tier: slot.ring,
      x: r2(bx),
      y: r2(by),
      w: r2(useW),
      d: r2(useD),
    });
  }

  // 种子 = 块中心
  const seeds = blocks.map((b) => ({
    id: b.id,
    label: b.label,
    area: b.area,
    x: r2(b.x + b.w / 2),
    y: r2(b.y + b.d / 2),
    r: r2(Math.sqrt(Math.max(1, b.area) / Math.PI)),
  }));

  return {
    blocks,
    seeds,
    spine,
    horizontal,
    bandDepth: r2(bandDepth),
    coverage: r2(blocks.reduce((a, b) => a + b.w * b.d, 0) / (W * H)),
    // 放不下的功能必须能被上层看见，否则「缺了一块」只能靠肉眼比对清单发现。
    dropped,
    shrunk,
  };
}

/** 块布局的健康检查：重叠、出界、主轴是否真的连成一条。 */
export function checkBlocks(
  layout: { blocks: readonly LayoutBlock[]; coverage: number; horizontal: boolean },
  box: LayoutBox,
): {
  blocks: number;
  overlap: number;
  outOfBounds: number;
  spineGap: number;
  coverage: number;
  ok: boolean;
} {
  const { blocks } = layout;
  const W = box.w;
  const H = box.d != null ? box.d : (box.h as number);
  let overlap = 0;
  let outOfBounds = 0;

  for (let i = 0; i < blocks.length; i += 1) {
    const a = blocks[i]!;
    if (
      a.x < box.x - 0.5 ||
      a.y < box.y - 0.5 ||
      a.x + a.w > box.x + W + 0.5 ||
      a.y + a.d > box.y + H + 0.5
    ) {
      outOfBounds += 1;
    }
    for (let j = i + 1; j < blocks.length; j += 1) {
      const b = blocks[j]!;
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
      if (ox > 0.3 && oy > 0.3) overlap += 1;
    }
  }

  // 主轴相邻两块的间隙（应为 0 或极小，因为是一条带）
  let maxGap = 0;
  const spineBlocks = blocks
    .filter((b) => b.onSpine)
    .sort((a, b) => (a.spineIndex ?? 0) - (b.spineIndex ?? 0));
  for (let i = 1; i < spineBlocks.length; i += 1) {
    const a = spineBlocks[i - 1]!;
    const b = spineBlocks[i]!;
    const gap = layout.horizontal ? b.x - (a.x + a.w) : b.y - (a.y + a.d);
    maxGap = Math.max(maxGap, Math.abs(gap));
  }

  return {
    blocks: blocks.length,
    overlap,
    outOfBounds,
    spineGap: r2(maxGap),
    coverage: layout.coverage,
    ok: overlap === 0 && outOfBounds === 0 && maxGap < 0.5,
  };
}
