// 骨架：按关系强度先定「谁必须连着谁」，再定它们在场地里的相对位置。
//
// 顺序换了 —— 之前是「先按面积铺开、再看关系对不对」，结果是
// 门厅和观众厅分在场地两端，最该相邻的一对关系断掉。
//
// 现在：
//   1 用关系强度建图，找出「主轴」（最长强路径）
//   2 沿主轴排成一条线，主入口端固定在场地面
//   3 其余功能作为「枝」挂到主轴上最近的节点
//   4 输出骨架：每个功能有 (行, 列) 序号，还没有真实坐标
//
// 这一步只定拓扑，不定坐标 —— 坐标留给后面的单元块排布。
import type { ProgramItem } from './site.js';
import type { RelationEdge } from './program.js';

const r2 = (v: number): number => Math.round(v * 100) / 100;

export interface SpineResult {
  spine: string[];
  score: number;
  broken?: string[];
  source: 'graph' | 'mustPass';
}

/**
 * 从关系表找主轴：权重最高的最长简单路径。
 * 用带权 DFS 而非全图最优 —— 13 个节点规模下够用且结果可解释。
 */
export function findSpine(
  nodes: readonly ProgramItem[],
  edges: readonly RelationEdge[],
  opts: { anchor?: string | null; mustPass?: string[] } = {},
): SpineResult {
  const ids = nodes.map((n) => n.id);
  const adj = new Map<string, { to: string; w: number }[]>(ids.map((id) => [id, []]));
  for (const e of edges) {
    if ((e.flow || 0) <= 0 && !e.hard) continue;
    if (!adj.has(e.a) || !adj.has(e.b)) continue;
    adj.get(e.a)!.push({ to: e.b, w: Math.max(1, e.flow || 0) });
    adj.get(e.b)!.push({ to: e.a, w: Math.max(1, e.flow || 0) });
  }

  const anchor = opts.anchor || null;
  let mustPass: string[] = Array.isArray(opts.mustPass) ? opts.mustPass : [];

  let bestPath: string[] = [];
  // 用「路径上的最小边权」做评分（max-min path）：
  // 骨架要的是每一段都强，不是某几段特别强把总分拉高。
  let bestScore = -1;
  let bestSum = -1;

  const dfs = (cur: string, visited: Set<string>, path: string[], minEdge: number, sum: number): void => {
    if (path.length >= 2) {
      // 评分：最小边权优先（骨架要段段强），并列时比总分
      const better = minEdge > bestScore || (minEdge === bestScore && sum > bestSum);
      if (better) {
        bestScore = minEdge;
        bestSum = sum;
        bestPath = [...path];
      }
    }
    for (const link of adj.get(cur) || []) {
      if (visited.has(link.to)) continue;
      visited.add(link.to);
      path.push(link.to);
      // 第一条边的权重直接作为 minEdge 的起点
      const nextMin = path.length === 2 ? link.w : Math.min(minEdge, link.w);
      dfs(link.to, visited, path, nextMin, sum + link.w);
      path.pop();
      visited.delete(link.to);
    }
  };

  // 从锚点出发优先；没有锚点就从度数最高的几个点试
  const starts =
    anchor && adj.has(anchor)
      ? [anchor]
      : [...adj.entries()]
          .sort((a, b) => b[1].length - a[1].length)
          .slice(0, 4)
          .map((e) => e[0]);

  for (const st of starts) {
    const visited = new Set<string>([st]);
    dfs(st, visited, [st], 0, 0);
  }

  // 有必经序列时，以它为准 —— 图论评分选不出「观演顺序」这种语义。
  //
  // 先按实际存在的功能过滤：概念平面的功能表可以由任务书决定，
  // 没有 backstage 时整条 mustPass 会被判无效而退回图论主轴，
  // 结果「门厅→观众厅→舞台」只剩「门厅→观众厅」，舞台被挂到枝上。
  // 实测任务书写了「主舞台 400㎡」，主轴却只有两个节点。
  const present = mustPass.filter((id) => adj.has(id));
  if (present.length >= 2) {
    mustPass = present;
    // 校验相邻两段在图上真有关系，否则报警但不阻断
    const broken: string[] = [];
    for (let i = 1; i < mustPass.length; i += 1) {
      const linkOk = (adj.get(mustPass[i - 1]!) || []).some((x) => x.to === mustPass[i]);
      if (!linkOk) broken.push(mustPass[i - 1] + '-' + mustPass[i]);
    }
    return { spine: mustPass, score: Infinity, broken, source: 'mustPass' };
  }

  return { spine: bestPath, score: bestScore, source: 'graph' };
}

export interface SkeletonPosition {
  col: number;
  row: number;
  depth: number;
  host?: string;
  sibling?: number;
  onSpine: boolean;
  orphan?: boolean;
}

export interface Skeleton {
  spine: string[];
  order: Map<string, SkeletonPosition>;
  branches: { id: string; host: string; weight: number; orphan?: boolean }[];
  unplaced: string[];
  spineSource: 'graph' | 'mustPass';
  spineBroken: string[];
}

/** 搭骨架：主轴成一条线，其余功能挂枝。 */
export function buildSkeleton(
  nodes: readonly ProgramItem[],
  edges: readonly RelationEdge[],
  opts: { anchor?: string | null; mustPass?: string[] } = {},
): Skeleton {
  const { spine, broken, source } = findSpine(nodes, edges, opts);

  // 主轴节点按顺序排成一行（row = 0），col = 序号
  const order = new Map<string, SkeletonPosition>();
  spine.forEach((id, i) => {
    order.set(id, { col: i, row: 0, depth: 0, onSpine: true });
  });

  // 未上主轴的节点：找它连到主轴上的最强邻居，挂到该节点下方，逐层下沉
  const rest = nodes.filter((n) => !order.has(n.id)).slice();
  const branches: Skeleton['branches'] = [];
  let guard = 0;

  while (rest.length && guard < 40) {
    guard += 1;
    let placedThisRound = 0;

    for (const n of [...rest]) {
      if (order.has(n.id)) continue;
      // 找已定位邻居中关系最强的
      let bestHost: string | null = null;
      let bestW = -1;
      for (const e of edges) {
        const other = e.a === n.id ? e.b : e.b === n.id ? e.a : null;
        if (!other || !order.has(other)) continue;
        const w = Math.max(e.flow || 0, e.service || 0);
        if (w > bestW) {
          bestW = w;
          bestHost = other;
        }
      }
      if (!bestHost) continue;

      const host = order.get(bestHost)!;
      // 同一宿主下的兄弟节点依次排开，避免重叠
      const siblings = [...order.entries()].filter(([, v]) => v.host === bestHost).length;
      order.set(n.id, {
        col: host.col,
        row: host.row + 1,
        depth: (host.depth || 0) + 1,
        host: bestHost,
        sibling: siblings,
        onSpine: false,
      });
      branches.push({ id: n.id, host: bestHost, weight: bestW });
      placedThisRound += 1;
    }

    // 清掉已放置的
    for (let i = rest.length - 1; i >= 0; i -= 1) {
      if (order.has(rest[i]!.id)) rest.splice(i, 1);
    }
    if (placedThisRound === 0) break;
  }

  // 孤儿兜底：所有功能都必须有位置
  const ORPHAN_HOST: Record<string, string> = {
    cafe: 'foyer',
    wc: 'foyer',
    ticket: 'foyer',
    blackbox: 'stage',
    rehearsal: 'backstage',
    dressing: 'backstage',
    office: 'backstage',
    plant: 'stage',
    loading: 'stage',
  };
  for (const n of nodes) {
    if (order.has(n.id)) continue;
    const preferred = ORPHAN_HOST[n.id];
    const host =
      preferred && order.has(preferred) ? preferred : spine.find((id) => order.has(id)) || spine[0]!;
    const hostPos = order.get(host) || { col: 0, row: 0, depth: 0, onSpine: false };
    order.set(n.id, {
      col: hostPos.col,
      row: hostPos.row + 1,
      depth: (hostPos.depth || 0) + 1,
      host,
      sibling: 0,
      onSpine: false,
      orphan: true,
    });
    branches.push({ id: n.id, host, weight: 0, orphan: true });
    // 这里早先是 rest.splice(findIndex(...) >>> 0, 1)：
    // 节点已经不在 rest 里时 findIndex 返回 -1，>>> 0 变成 4294967295，
    // splice 从末尾删一个 —— 于是每兜底一个孤儿就误删掉一个还没处理的节点。
    // 实测任务书 8 个功能只落了 6 个，舞台和卸货仓储被静默吃掉。
    const at = rest.findIndex((r) => r.id === n.id);
    if (at >= 0) rest.splice(at, 1);
  }

  return {
    spine,
    order,
    branches,
    unplaced: rest.map((n) => n.id),
    spineSource: source || 'graph',
    spineBroken: broken || [],
  };
}

export interface SkeletonBlock {
  id: string;
  label: string;
  area: number;
  along: number;
  widthShare: number;
  onSpine: boolean;
  row: number;
  depth?: number;
  host?: string;
}

/**
 * 骨架转最小单元块：每个功能一个「格子」，格子宽度按面积比例。
 * 这一步还没有真实坐标，只有一条带上每个功能占多大宽度。
 */
export function skeletonToBlocks(
  skeleton: Skeleton,
  nodes: readonly ProgramItem[],
): { blocks: SkeletonBlock[]; spineWidth: number } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const spine = skeleton.spine;
  if (!spine.length) return { blocks: [], spineWidth: 0 };

  const spineNodes = spine.map((id) => byId.get(id)).filter((n): n is ProgramItem => Boolean(n));
  const totalArea = spineNodes.reduce((a, n) => a + (n.area || 0), 0);

  const blocks: SkeletonBlock[] = [];
  let cursor = 0;
  for (const n of spineNodes) {
    const frac = (n.area || 0) / Math.max(1, totalArea);
    blocks.push({
      id: n.id,
      label: n.label,
      area: n.area,
      along: r2(cursor + frac / 2),
      widthShare: r2(frac),
      onSpine: true,
      row: 0,
    });
    cursor += frac;
  }

  // 枝：挂到宿主所在的位置，向外偏一层
  for (const [id, pos] of skeleton.order) {
    if (pos.onSpine) continue;
    const n = byId.get(id);
    if (!n) continue;
    const hostBlock = blocks.find((b) => b.id === pos.host);
    blocks.push({
      id: n.id,
      label: n.label,
      area: n.area,
      along: hostBlock ? hostBlock.along : 0.5,
      widthShare: hostBlock ? hostBlock.widthShare * 0.8 : 0.1,
      onSpine: false,
      row: pos.row,
      depth: pos.depth,
      host: pos.host,
    });
  }

  return { blocks, spineWidth: 1 };
}

export { r2 };
