/**
 * 阶段 05 · 功能泡泡图（Bubble Diagram）拓扑理顺与平面分区求解引擎（纯函数）。
 *
 * 思路：
 * 1. 用户自由添加功能泡泡（面积可填可不填，不填自动给均衡权重），拖动方位并建立邻接/流线/隔离关系；
 * 2. relaxBubbleTopology() 用轻量力导向迭代把「强邻接 / 主流线」拉近、「静噪隔离」推远并消除重叠；
 * 3. solveBubblesToZones() 用「拓扑保序 BSP 二叉空间划分」按泡泡实际坐标方位与面积权重切出零重叠平面分区。
 */
import type { Project, Zone, Zoning } from './types.js';

export type BubbleKind = 'volume' | 'circulation' | 'support' | 'plaza';
export type BubbleRelation = 'strong' | 'flow' | 'avoid';

export interface BubbleNode {
  id: string;
  label: string;
  /** 需求面积（㎡）；null 表示未填写，求解时按默认权重均衡分配。 */
  area: number | null;
  kind: BubbleKind;
  floors: number;
  /** 0..100 归一化画布坐标（+X 东，+Y 南） */
  x: number;
  y: number;
  color: string;
}

export interface BubbleEdge {
  id: string;
  fromId: string;
  toId: string;
  relation: BubbleRelation;
}

export interface BubbleDiagramState {
  nodes: BubbleNode[];
  edges: BubbleEdge[];
}

export const BUBBLE_PALETTE = [
  '#93c5fd',
  '#86efac',
  '#fcd34d',
  '#f9a8d4',
  '#c4b5fd',
  '#fdba74',
  '#67e8f9',
  '#cbd5e1',
] as const;

export const BUBBLE_KIND_LABELS: Record<BubbleKind, string> = {
  volume: '主体功能',
  circulation: '大厅/交通',
  support: '辅助配套',
  plaza: '广场/庭院',
};

export const BUBBLE_RELATION_META: Record<
  BubbleRelation,
  { label: string; color: string; dash?: string }
> = {
  strong: { label: '强邻接', color: '#2563eb' },
  flow: { label: '主流线', color: '#0d9488', dash: '5 3' },
  avoid: { label: '静噪隔离', color: '#dc2626', dash: '3 3' },
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function inferKind(name: string): BubbleKind {
  if (/广场|庭院|院落|绿地|景观|花园|室外/.test(name)) return 'plaza';
  if (/中庭|大厅|门厅|共享|走廊|连廊|交通/.test(name)) return 'circulation';
  if (/设备|机房|后勤|办公|卫生间|辅助|管理|库/.test(name)) return 'support';
  return 'volume';
}

/** 根据面积计算画布上的视觉半径（0..100 坐标系，范围 6.5..15）。 */
export function bubbleVisualRadius(node: BubbleNode, allNodes: readonly BubbleNode[]): number {
  const known = allNodes.map((n) => n.area).filter((a): a is number => a !== null && a > 0);
  const avg = known.length > 0 ? known.reduce((s, a) => s + a, 0) / known.length : 300;
  const effArea = node.area !== null && node.area > 0 ? node.area : avg;
  const ratio = Math.sqrt(effArea / Math.max(50, avg));
  return round2(clamp(8.8 * ratio, 6.2, 14.5));
}

/** 从已保存泡泡图、阶段 2 任务书、或当前分区初始化泡泡节点。 */
export function seedBubblesFromContext(
  project: Project | undefined,
  activeZoning: Zoning | null,
): BubbleDiagramState {
  // 1. 优先恢复当前分区里保存过的泡泡图
  const saved = activeZoning?.site_data?.bubbleDiagram as Partial<BubbleDiagramState> | undefined;
  if (saved && Array.isArray(saved.nodes) && saved.nodes.length > 0) {
    return {
      nodes: saved.nodes.map((n, idx) => ({
        id: String(n.id || `b-${idx + 1}`),
        label: String(n.label || `功能 ${idx + 1}`),
        area: typeof n.area === 'number' && n.area > 0 ? n.area : null,
        kind: (['volume', 'circulation', 'support', 'plaza'].includes(String(n.kind))
          ? n.kind
          : 'volume') as BubbleKind,
        floors: Number.isFinite(Number(n.floors)) ? Math.max(0, Math.round(Number(n.floors))) : 2,
        x: clamp(Number(n.x) || 50, 10, 90),
        y: clamp(Number(n.y) || 50, 10, 90),
        color: String(n.color || BUBBLE_PALETTE[idx % BUBBLE_PALETTE.length]),
      })),
      edges: Array.isArray(saved.edges) ? saved.edges : [],
    };
  }

  // 2. 其次从阶段 2 结构化任务书提取
  const spec = project?.site_data?.brief_spec as
    | { programs?: Array<{ name?: unknown; area?: unknown; floors?: unknown }> }
    | undefined;
  if (spec && Array.isArray(spec.programs) && spec.programs.length > 0) {
    const items = spec.programs
      .map((p) => ({
        name: String(p?.name ?? '').trim(),
        area: Number(p?.area) > 0 ? Math.round(Number(p?.area)) : null,
        floors: Number(p?.floors) > 0 ? Math.round(Number(p?.floors)) : 0,
      }))
      .filter((p) => p.name)
      .slice(0, 12);

    if (items.length > 0) {
      const nodes: BubbleNode[] = items.map((item, idx) => {
        const angle = (idx / items.length) * Math.PI * 2 - Math.PI / 2;
        const kind = inferKind(item.name);
        return {
          id: `b-${idx + 1}`,
          label: item.name.slice(0, 24),
          area: item.area,
          kind,
          floors: kind === 'plaza' ? 0 : item.floors || 2,
          x: round2(50 + Math.cos(angle) * 26),
          y: round2(50 + Math.sin(angle) * 24),
          color: BUBBLE_PALETTE[idx % BUBBLE_PALETTE.length]!,
        };
      });
      // 若存在大厅/门厅，默认与其余主体功能建立主流线联系
      const hub = nodes.find((n) => n.kind === 'circulation');
      const edges: BubbleEdge[] = hub
        ? nodes
            .filter((n) => n.id !== hub.id && n.kind === 'volume')
            .slice(0, 4)
            .map((target, idx) => ({
              id: `e-seed-${idx + 1}`,
              fromId: hub.id,
              toId: target.id,
              relation: 'flow' as const,
            }))
        : [];
      return { nodes, edges };
    }
  }

  // 3. 否则从当前分区转化，或给 4 个典型初始功能泡泡
  if (activeZoning && activeZoning.zones.length > 0) {
    const nodes: BubbleNode[] = activeZoning.zones.slice(0, 12).map((z, idx) => ({
      id: z.id || `b-${idx + 1}`,
      label: z.label,
      area: z.area > 0 ? Math.round(z.area) : null,
      kind: (['volume', 'circulation', 'support', 'plaza'].includes(z.kind)
        ? z.kind
        : 'volume') as BubbleKind,
      floors: z.floors,
      x: round2(clamp(z.x + z.w / 2, 12, 88)),
      y: round2(clamp(z.y + z.h / 2, 12, 88)),
      color: z.color || BUBBLE_PALETTE[idx % BUBBLE_PALETTE.length]!,
    }));
    return { nodes, edges: [] };
  }

  return {
    nodes: [
      { id: 'b-1', label: '入口大厅', area: 300, kind: 'circulation', floors: 2, x: 50, y: 74, color: BUBBLE_PALETTE[2]! },
      { id: 'b-2', label: '主功能区', area: 800, kind: 'volume', floors: 3, x: 34, y: 42, color: BUBBLE_PALETTE[0]! },
      { id: 'b-3', label: '辅助配套', area: 320, kind: 'support', floors: 2, x: 70, y: 36, color: BUBBLE_PALETTE[4]! },
      { id: 'b-4', label: '公共庭院', area: null, kind: 'plaza', floors: 0, x: 50, y: 20, color: BUBBLE_PALETTE[1]! },
    ],
    edges: [
      { id: 'e-1', fromId: 'b-1', toId: 'b-2', relation: 'strong' },
      { id: 'e-2', fromId: 'b-1', toId: 'b-3', relation: 'flow' },
      { id: 'e-3', fromId: 'b-2', toId: 'b-4', relation: 'flow' },
    ],
  };
}

/**
 * 拓扑力学理顺：
 * - strong（强邻接）：拉近至紧贴距离
 * - flow（主流线）：保持中等流畅距离
 * - avoid（静噪隔离）：推开至远离距离
 * - 所有泡泡之间消除重叠，并约束在画布安全范围内
 */
export function relaxBubbleTopology(
  nodes: readonly BubbleNode[],
  edges: readonly BubbleEdge[],
  iterations = 65,
): BubbleNode[] {
  if (nodes.length <= 1) return [...nodes];
  const pts = nodes.map((n) => ({
    ...n,
    vx: 0,
    vy: 0,
    r: bubbleVisualRadius(n, nodes),
  }));
  const byId = new Map(pts.map((p) => [p.id, p]));

  for (let iter = 0; iter < iterations; iter += 1) {
    // 1. 节点间防重叠排斥 + 轻微向心聚拢
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i]!;
      a.vx += (50 - a.x) * 0.004;
      a.vy += (50 - a.y) * 0.004;
      for (let j = i + 1; j < pts.length; j += 1) {
        const b = pts[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.01) {
          dx = 1;
          dy = 0.5;
          dist = Math.hypot(dx, dy);
        }
        const minDist = a.r + b.r + 3.5;
        if (dist < minDist) {
          const push = ((minDist - dist) / dist) * 0.32;
          a.vx -= dx * push;
          a.vy -= dy * push;
          b.vx += dx * push;
          b.vy += dy * push;
        }
      }
    }

    // 2. 关系边弹簧力
    for (const edge of edges) {
      const a = byId.get(edge.fromId);
      const b = byId.get(edge.toId);
      if (!a || !b) continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      if (dist < 0.01) {
        dx = 1;
        dy = 0;
        dist = 1;
      }
      if (edge.relation === 'strong') {
        const target = a.r + b.r + 2.5;
        const pull = ((dist - target) / dist) * 0.14;
        a.vx += dx * pull;
        a.vy += dy * pull;
        b.vx -= dx * pull;
        b.vy -= dy * pull;
      } else if (edge.relation === 'flow') {
        const target = a.r + b.r + 10;
        const pull = ((dist - target) / dist) * 0.07;
        a.vx += dx * pull;
        a.vy += dy * pull;
        b.vx -= dx * pull;
        b.vy -= dy * pull;
      } else if (edge.relation === 'avoid') {
        const minAway = a.r + b.r + 28;
        if (dist < minAway) {
          const repel = ((minAway - dist) / dist) * 0.22;
          a.vx -= dx * repel;
          a.vy -= dy * repel;
          b.vx += dx * repel;
          b.vy += dy * repel;
        }
      }
    }

    // 3. 积分并夹紧画布边界
    for (const p of pts) {
      p.x = clamp(p.x + p.vx, p.r + 3, 97 - p.r);
      p.y = clamp(p.y + p.vy, p.r + 3, 97 - p.r);
      p.vx *= 0.45;
      p.vy *= 0.45;
    }
  }

  return pts.map(({ vx: _vx, vy: _vy, r: _r, ...rest }) => ({
    ...rest,
    x: round2(rest.x),
    y: round2(rest.y),
  }));
}

interface WeightedBubble {
  node: BubbleNode;
  footprintWeight: number;
  targetArea: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 拓扑保序 BSP 划分：
 * 递归按泡泡的空间分布主轴（X 或 Y）一分为二，按各组占地面积权重切分矩形，
 * 保证零重叠且严格保留用户在泡泡图里摆出的东南西北方位与邻接关系。
 */
function partitionBsp(items: readonly WeightedBubble[], box: Box, gap: number): Array<{ item: WeightedBubble; box: Box }> {
  if (items.length === 0) return [];
  if (items.length === 1) return [{ item: items[0]!, box }];

  const xs = items.map((it) => it.node.x);
  const ys = items.map((it) => it.node.y);
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanY = Math.max(...ys) - Math.min(...ys);
  // 兼顾泡泡分布跨度与当前矩形长宽比，避免切出过细长条
  const splitVertical = spanX * box.w >= spanY * box.h;

  const sorted = [...items].sort((a, b) =>
    splitVertical ? a.node.x - b.node.x : a.node.y - b.node.y,
  );
  const totalWeight = sorted.reduce((s, it) => s + it.footprintWeight, 0) || 1;

  // 找最接近总权重一半的切分点（至少各留 1 个）
  let acc = 0;
  let splitIdx = 1;
  let bestDiff = Infinity;
  for (let i = 0; i < sorted.length - 1; i += 1) {
    acc += sorted[i]!.footprintWeight;
    const diff = Math.abs(acc / totalWeight - 0.5);
    if (diff < bestDiff) {
      bestDiff = diff;
      splitIdx = i + 1;
    }
  }

  const leftGroup = sorted.slice(0, splitIdx);
  const rightGroup = sorted.slice(splitIdx);
  const leftWeight = leftGroup.reduce((s, it) => s + it.footprintWeight, 0);
  const ratio = clamp(leftWeight / totalWeight, 0.2, 0.8);

  if (splitVertical) {
    const usableW = Math.max(4, box.w - gap);
    const w1 = round2(usableW * ratio);
    const w2 = round2(Math.max(2, usableW - w1));
    return [
      ...partitionBsp(leftGroup, { x: box.x, y: box.y, w: w1, h: box.h }, gap),
      ...partitionBsp(rightGroup, { x: round2(box.x + w1 + gap), y: box.y, w: w2, h: box.h }, gap),
    ];
  }

  const usableH = Math.max(4, box.h - gap);
  const h1 = round2(usableH * ratio);
  const h2 = round2(Math.max(2, usableH - h1));
  return [
    ...partitionBsp(leftGroup, { x: box.x, y: box.y, w: box.w, h: h1 }, gap),
    ...partitionBsp(rightGroup, { x: box.x, y: round2(box.y + h1 + gap), w: box.w, h: h2 }, gap),
  ];
}

/** 自由留白落位求解：按实际占地面积比例定尺寸，保留泡泡空间方位与街巷/院落留白，迭代推开消除重叠。 */
function placeBubblesOrganic(
  weighted: readonly WeightedBubble[],
  siteArea: number,
  minGap = 4.5,
): Array<{ item: WeightedBubble; box: Box }> {
  const safeSite = Math.max(100, siteArea);
  const rawTotalPct = weighted.reduce((s, w) => s + (w.footprintWeight / safeSite) * 10000, 0) || 1;
  // 控制总覆盖率在 36%~56%，给场地留出真实街道、庭院与退界空间
  const scale = rawTotalPct > 56 ? 56 / rawTotalPct : rawTotalPct < 24 ? 32 / rawTotalPct : 1;

  const placed = weighted.map((item) => {
    const targetPct = clamp(((item.footprintWeight / safeSite) * 10000) * scale, 120, 1400);
    const aspect = item.node.kind === 'circulation' ? 1.5 : item.node.kind === 'plaza' ? 1.35 : 1.25;
    const w = clamp(Math.sqrt(targetPct * aspect), 11, 42);
    const h = clamp(targetPct / w, 9, 34);
    const cx = clamp(item.node.x, 7 + w / 2, 93 - w / 2);
    const cy = clamp(item.node.y, 7 + h / 2, 93 - h / 2);
    return { item, cx, cy, w, h };
  });

  for (let iter = 0; iter < 80; iter += 1) {
    let moved = false;
    for (let i = 0; i < placed.length; i += 1) {
      const a = placed[i]!;
      for (let j = i + 1; j < placed.length; j += 1) {
        const b = placed[j]!;
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const reqX = (a.w + b.w) / 2 + minGap;
        const reqY = (a.h + b.h) / 2 + minGap;
        const penX = reqX - Math.abs(dx);
        const penY = reqY - Math.abs(dy);
        if (penX > 0 && penY > 0) {
          moved = true;
          if (penX <= penY) {
            const sign = dx >= 0 ? 1 : -1;
            const shift = penX / 2 + 0.1;
            a.cx -= sign * shift;
            b.cx += sign * shift;
          } else {
            const sign = dy >= 0 ? 1 : -1;
            const shift = penY / 2 + 0.1;
            a.cy -= sign * shift;
            b.cy += sign * shift;
          }
        }
      }
    }
    for (const p of placed) {
      p.cx = clamp(p.cx, 6 + p.w / 2, 94 - p.w / 2);
      p.cy = clamp(p.cy, 6 + p.h / 2, 94 - p.h / 2);
    }
    if (!moved) break;
  }

  // 若极端拥挤下仍有微小重叠，则自动平滑退回保序 BSP 保证零重叠契约
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      const a = placed[i]!;
      const b = placed[j]!;
      const ox = Math.min(a.cx + a.w / 2, b.cx + b.w / 2) - Math.max(a.cx - a.w / 2, b.cx - b.w / 2);
      const oy = Math.min(a.cy + a.h / 2, b.cy + b.h / 2) - Math.max(a.cy - a.h / 2, b.cy - b.h / 2);
      if (ox > 0.05 && oy > 0.05) {
        return partitionBsp(weighted, { x: 6, y: 6, w: 88, h: 88 }, 2.6);
      }
    }
  }

  return placed.map((p) => ({
    item: p.item,
    box: {
      x: round2(p.cx - p.w / 2),
      y: round2(p.cy - p.h / 2),
      w: round2(p.w),
      h: round2(p.h),
    },
  }));
}

/** 将理顺后的功能泡泡图求解为零重叠平面分区与任务书绑定映射。 */
export function solveBubblesToZones(
  nodes: readonly BubbleNode[],
  edges: readonly BubbleEdge[],
  siteArea: number,
  options?: { mode?: 'organic' | 'packed' },
): {
  zones: Zone[];
  programBindings: Record<string, string[]>;
  analysis: string;
} {
  if (nodes.length === 0) {
    return { zones: [], programBindings: {}, analysis: '' };
  }
  const knownAreas = nodes.map((n) => n.area).filter((a): a is number => a !== null && a > 0);
  const fallbackArea =
    knownAreas.length > 0
      ? Math.round(knownAreas.reduce((s, a) => s + a, 0) / knownAreas.length)
      : Math.max(120, Math.round((siteArea * 0.45) / nodes.length));

  const weighted: WeightedBubble[] = nodes.map((node) => {
    const targetArea = node.area !== null && node.area > 0 ? node.area : fallbackArea;
    const denom = node.kind === 'plaza' ? 1 : Math.max(1, node.floors || 1);
    return {
      node,
      targetArea,
      footprintWeight: Math.max(40, targetArea / denom),
    };
  });

  const mode = options?.mode ?? 'organic';
  const cells =
    mode === 'packed'
      ? partitionBsp(weighted, { x: 6, y: 6, w: 88, h: 88 }, 2.4)
      : placeBubblesOrganic(weighted, siteArea, 4.5);
  const programBindings: Record<string, string[]> = {};

  const zones: Zone[] = cells.map(({ item, box }, idx) => {
    const id = item.node.id || `bubble-${idx + 1}`;
    programBindings[item.node.label] = [...(programBindings[item.node.label] ?? []), id];
    const area = Math.round(((box.w * box.h) / 10000) * Math.max(1, siteArea) * 10) / 10;
    const areaNote =
      item.node.area !== null && item.node.area > 0
        ? `泡泡目标 ${item.node.area} ㎡`
        : '泡泡未指定面积（自动均衡）';
    return {
      id,
      label: item.node.label,
      kind: item.node.kind,
      floors: item.node.kind === 'plaza' ? 0 : item.node.floors,
      weight: Math.round(item.targetArea),
      x: round2(box.x),
      y: round2(box.y),
      w: round2(box.w),
      h: round2(box.h),
      area,
      color: item.node.color,
      note: `${areaNote}${item.node.floors > 0 ? ` · ${item.node.floors}F` : ''}`,
    };
  });

  const strongCount = edges.filter((e) => e.relation === 'strong').length;
  const flowCount = edges.filter((e) => e.relation === 'flow').length;
  const avoidCount = edges.filter((e) => e.relation === 'avoid').length;
  const relParts = [
    strongCount ? `${strongCount} 条强邻接` : '',
    flowCount ? `${flowCount} 条主流线` : '',
    avoidCount ? `${avoidCount} 条静噪隔离` : '',
  ].filter(Boolean);

  const analysis = `功能泡泡图规划（${mode === 'organic' ? '自由留白落位' : '铺满划分'} · 共 ${zones.length} 个功能区${relParts.length ? `，依据 ${relParts.join('、')}` : ''}）：按泡泡拓扑方位与面积权重零重叠划分为平面分区，可直接进入编辑或生成体块。`;

  return { zones, programBindings, analysis };
}
