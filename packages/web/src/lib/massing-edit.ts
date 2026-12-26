import { footprintOf, gfaOf } from '@archai/core';
import type { MassingBlock } from './types.js';

export type SnapStep = 0 | 0.5 | 1;
export type ResizeEdge = 'east' | 'west' | 'north' | 'south';
type Point2D = { x: number; y: number };

const MAX_POLYGON_VERTICES = 16;

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function polygonArea(pts: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function polygonBounds(pts: readonly Point2D[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    ox: round2(minX),
    oy: round2(minY),
    mW: round2(maxX - minX),
    mD: round2(maxY - minY),
  };
}

export function snapValue(value: number, step: SnapStep): number {
  if (!Number.isFinite(value)) return 0;
  if (step <= 0) return round2(value);
  return round2(Math.round(value / step) * step);
}

export function blockTotalHeight(block: Pick<MassingBlock, 'heights' | 'layers' | 'floorH' | 'mH'>): number {
  const sum = (block.heights ?? []).slice(0, block.layers).reduce((acc, h) => acc + (Number(h) || 0), 0);
  return sum > 0 ? round2(sum) : round2(Math.max(block.mH, block.layers * block.floorH));
}

/** 将矩形体块提升为 4 顶点多边形，已有 ≥3 顶点则原样返回。 */
export function ensureBlockPolygon(block: MassingBlock): MassingBlock {
  if (block.polygon && block.polygon.length >= 3) return block;
  const x0 = round2(block.ox);
  const y0 = round2(block.oy);
  const x1 = round2(block.ox + block.mW);
  const y1 = round2(block.oy + block.mD);
  return {
    ...block,
    polygon: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  };
}

/** 拖动单个多边形顶点，夹紧到基地内并同步重算外包围盒；拒绝退化为 <2m 或 <2㎡ 的轮廓。 */
export function movePolygonVertex(
  block: MassingBlock,
  vertexIndex: number,
  nextX: number,
  nextY: number,
  siteW: number,
  siteD: number,
  snap: SnapStep,
): MassingBlock {
  const base = ensureBlockPolygon(block);
  const pts = base.polygon!;
  if (vertexIndex < 0 || vertexIndex >= pts.length) return block;

  const clampedX = round2(clamp(snapValue(nextX, snap), 0, siteW));
  const clampedY = round2(clamp(snapValue(nextY, snap), 0, siteD));
  const cur = pts[vertexIndex]!;
  if (cur.x === clampedX && cur.y === clampedY) return block;

  const nextPts = pts.map((p, idx) => (idx === vertexIndex ? { x: clampedX, y: clampedY } : p));
  const bounds = polygonBounds(nextPts);
  if (bounds.mW < 2 || bounds.mD < 2 || polygonArea(nextPts) < 2) {
    return block;
  }

  return {
    ...base,
    ...bounds,
    polygon: nextPts,
  };
}

/** 在指定边的中点插入一个新顶点（最多 16 个顶点），用于塑出 L 形、切角或凹口。 */
export function insertPolygonVertex(block: MassingBlock, edgeIndex: number): MassingBlock {
  const base = ensureBlockPolygon(block);
  const pts = base.polygon!;
  if (pts.length >= MAX_POLYGON_VERTICES || edgeIndex < 0 || edgeIndex >= pts.length) {
    return block;
  }

  const a = pts[edgeIndex]!;
  const b = pts[(edgeIndex + 1) % pts.length]!;
  const mid: Point2D = {
    x: round2((a.x + b.x) / 2),
    y: round2((a.y + b.y) / 2),
  };
  const nextPts = [...pts.slice(0, edgeIndex + 1), mid, ...pts.slice(edgeIndex + 1)];
  return {
    ...base,
    polygon: nextPts,
  };
}

/** 删除指定顶点（至少保留 3 个顶点且面积/包围盒不退化）。 */
export function removePolygonVertex(block: MassingBlock, vertexIndex: number): MassingBlock {
  const pts = block.polygon;
  if (!pts || pts.length <= 3 || vertexIndex < 0 || vertexIndex >= pts.length) {
    return block;
  }

  const nextPts = pts.filter((_, idx) => idx !== vertexIndex);
  const bounds = polygonBounds(nextPts);
  if (bounds.mW < 2 || bounds.mD < 2 || polygonArea(nextPts) < 2) {
    return block;
  }

  return {
    ...block,
    ...bounds,
    polygon: nextPts,
  };
}

/** 沿 XZ 平面移动体块，并同步平移多边形顶点，保持严格落在基地红线内。 */
export function moveBlock(
  block: MassingBlock,
  dx: number,
  dz: number,
  siteW: number,
  siteD: number,
  snap: SnapStep,
): MassingBlock {
  const maxOx = Math.max(0, siteW - block.mW);
  const maxOy = Math.max(0, siteD - block.mD);
  const nextOx = clamp(snapValue(block.ox + dx, snap), 0, maxOx);
  const nextOy = clamp(snapValue(block.oy + dz, snap), 0, maxOy);
  const appliedDx = round2(nextOx - block.ox);
  const appliedDz = round2(nextOy - block.oy);

  if (appliedDx === 0 && appliedDz === 0) return block;

  const polygon = block.polygon?.length
    ? block.polygon.map((p) => ({ x: round2(p.x + appliedDx), y: round2(p.y + appliedDz) }))
    : undefined;

  return {
    ...block,
    ox: round2(nextOx),
    oy: round2(nextOy),
    ...(polygon ? { polygon } : {}),
  };
}

/** 拖拽体块东/西/南/北边调整宽深，多边形体块按包围盒等比映射顶点。 */
export function resizeBlockEdge(
  block: MassingBlock,
  edge: ResizeEdge,
  delta: number,
  siteW: number,
  siteD: number,
  snap: SnapStep,
): MassingBlock {
  const minSize = 2;
  let nextOx = block.ox;
  let nextOy = block.oy;
  let nextW = block.mW;
  let nextD = block.mD;

  if (edge === 'east') {
    nextW = clamp(snapValue(block.mW + delta, snap), minSize, Math.max(minSize, siteW - block.ox));
  } else if (edge === 'west') {
    const right = block.ox + block.mW;
    nextOx = clamp(snapValue(block.ox + delta, snap), 0, Math.max(0, right - minSize));
    nextW = round2(right - nextOx);
  } else if (edge === 'south') {
    nextD = clamp(snapValue(block.mD + delta, snap), minSize, Math.max(minSize, siteD - block.oy));
  } else if (edge === 'north') {
    const bottom = block.oy + block.mD;
    nextOy = clamp(snapValue(block.oy + delta, snap), 0, Math.max(0, bottom - minSize));
    nextD = round2(bottom - nextOy);
  }

  nextOx = round2(nextOx);
  nextOy = round2(nextOy);
  nextW = round2(nextW);
  nextD = round2(nextD);

  if (nextOx === block.ox && nextOy === block.oy && nextW === block.mW && nextD === block.mD) {
    return block;
  }

  let polygon = block.polygon;
  if (block.polygon?.length && block.mW > 0 && block.mD > 0) {
    const sx = nextW / block.mW;
    const sy = nextD / block.mD;
    polygon = block.polygon.map((p) => ({
      x: round2(nextOx + (p.x - block.ox) * sx),
      y: round2(nextOy + (p.y - block.oy) * sy),
    }));
  }

  return {
    ...block,
    ox: nextOx,
    oy: nextOy,
    mW: nextW,
    mD: nextD,
    ...(polygon ? { polygon } : {}),
  };
}

/** 推拉体块顶面：默认按层高增减层数；按住 Shift 时连续调整单层层高。 */
export function pushPullBlockHeight(
  block: MassingBlock,
  deltaY: number,
  mode: 'layers' | 'floorH' = 'layers',
): MassingBlock {
  const baseH = blockTotalHeight(block);
  if (mode === 'floorH') {
    const nextFloorH = round2(clamp((baseH + deltaY) / Math.max(1, block.layers), 2.2, 8));
    if (nextFloorH === block.floorH) return block;
    const heights = Array.from({ length: block.layers }, () => nextFloorH);
    return {
      ...block,
      floorH: nextFloorH,
      heights,
      mH: round2(nextFloorH * block.layers),
    };
  }

  const unitH = Math.max(2.2, block.floorH || 3.6);
  const nextLayers = Math.round(clamp((baseH + deltaY) / unitH, 1, 40));
  if (nextLayers === block.layers) return block;
  const heights = Array.from({ length: nextLayers }, (_, idx) => block.heights?.[idx] ?? unitH);
  const totalH = round2(heights.reduce((sum, h) => sum + h, 0));
  return {
    ...block,
    layers: nextLayers,
    heights,
    floorH: round2(totalH / nextLayers),
    mH: totalH,
  };
}

/** 在基地内生成一个新矩形体块，避开已有体块原点重合。 */
export function createNewBlock(
  existing: readonly MassingBlock[],
  siteW: number,
  siteD: number,
): MassingBlock {
  const mW = round2(clamp(Math.min(12, siteW * 0.25), 4, siteW));
  const mD = round2(clamp(Math.min(10, siteD * 0.25), 4, siteD));
  const offset = (existing.length % 5) * 2.5;
  const ox = round2(clamp(4 + offset, 0, Math.max(0, siteW - mW)));
  const oy = round2(clamp(4 + offset, 0, Math.max(0, siteD - mD)));
  const layers = 3;
  const floorH = 3.6;
  const idx = existing.length + 1;
  return {
    id: `b_${Date.now().toString(36)}_${idx}`,
    label: `新体块 ${idx}`,
    kind: 'volume',
    mW,
    mD,
    ox,
    oy,
    layers,
    floorH,
    heights: Array.from({ length: layers }, () => floorH),
    mH: round2(layers * floorH),
    baseElev: 0,
    color: '#a3b9dc',
    note: '',
  };
}

/** 按增量微调体块水平旋转角，自动折返到 (-180, 180]。 */
export function nudgeBlockRotation(block: MassingBlock, deltaDeg: number): MassingBlock {
  if (!Number.isFinite(deltaDeg) || deltaDeg === 0) return block;
  const cur = Number.isFinite(block.rotDeg) ? Number(block.rotDeg) : 0;
  let next = ((cur + deltaDeg + 180) % 360 + 360) % 360 - 180;
  if (next === -180) next = 180;
  next = Math.round(next * 10) / 10;
  if (next === cur) return block;
  return { ...block, rotDeg: next };
}

/** 复制指定体块并沿 X/Y 错开 2m 放置。 */
export function duplicateBlock(
  block: MassingBlock,
  siteW: number,
  siteD: number,
): MassingBlock {
  const moved = moveBlock(block, 2, 2, siteW, siteD, 0.5);
  return {
    ...moved,
    id: `b_${Date.now().toString(36)}_copy`,
    label: `${block.label} 副本`.slice(0, 30),
  };
}

export interface LiveMassingMetrics {
  gfa: number;
  footprint: number;
  far: number;
  maxHeight: number;
  density: number;
}

/** 根据前端草稿体块实时计算 GFA、基底占地、容积率与最高高度。 */
export function computeLiveMetrics(
  blocks: readonly MassingBlock[],
  siteArea: number,
): LiveMassingMetrics {
  const footprint = blocks.reduce((sum, b) => sum + footprintOf(b, 0).area, 0);
  const gfa = blocks.reduce((sum, b) => sum + gfaOf(b).actual, 0);
  const maxHeight = Math.max(0, ...blocks.map((b) => blockTotalHeight(b)));
  const safeArea = Math.max(1, siteArea);
  return {
    gfa: Math.round(gfa * 10) / 10,
    footprint: Math.round(footprint * 10) / 10,
    far: Math.round((gfa / safeArea) * 100) / 100,
    maxHeight: Math.round(maxHeight * 10) / 10,
    density: Math.round((footprint / safeArea) * 100) / 100,
  };
}

export type BlockAlignAxis = 'west' | 'east' | 'centerX' | 'north' | 'south' | 'centerY';
export type BlockDistributeAxis = 'x' | 'y';

/** 将选中的多个体块沿西/东/中轴或北/南/中轴对齐，同步平移多边形并夹紧在基地范围内。 */
export function alignBlocks(
  blocks: readonly MassingBlock[],
  targetIds: readonly string[],
  axis: BlockAlignAxis,
  siteW: number,
  siteD: number,
  snap: SnapStep,
): MassingBlock[] {
  const idSet = new Set(targetIds);
  const targets = blocks.filter((b) => idSet.has(b.id));
  if (targets.length < 2) return blocks as MassingBlock[];

  const minX = Math.min(...targets.map((b) => b.ox));
  const maxX = Math.max(...targets.map((b) => b.ox + b.mW));
  const midX = (minX + maxX) / 2;
  const minY = Math.min(...targets.map((b) => b.oy));
  const maxY = Math.max(...targets.map((b) => b.oy + b.mD));
  const midY = (minY + maxY) / 2;

  let changed = false;
  const next = blocks.map((b) => {
    if (!idSet.has(b.id)) return b;
    let dx = 0;
    let dz = 0;
    if (axis === 'west') dx = minX - b.ox;
    else if (axis === 'east') dx = maxX - (b.ox + b.mW);
    else if (axis === 'centerX') dx = midX - (b.ox + b.mW / 2);
    else if (axis === 'north') dz = minY - b.oy;
    else if (axis === 'south') dz = maxY - (b.oy + b.mD);
    else if (axis === 'centerY') dz = midY - (b.oy + b.mD / 2);

    const moved = moveBlock(b, dx, dz, siteW, siteD, snap);
    if (moved !== b) changed = true;
    return moved;
  });
  return changed ? next : (blocks as MassingBlock[]);
}

/** 将选中的 3 个及以上体块沿 X 或 Y 方向保持首尾固定、中间等间距分布。 */
export function distributeBlocks(
  blocks: readonly MassingBlock[],
  targetIds: readonly string[],
  axis: BlockDistributeAxis,
  siteW: number,
  siteD: number,
  snap: SnapStep,
): MassingBlock[] {
  const idSet = new Set(targetIds);
  const targets = blocks.filter((b) => idSet.has(b.id));
  if (targets.length < 3) return blocks as MassingBlock[];

  const sorted = [...targets].sort((a, b) => (axis === 'x' ? a.ox - b.ox : a.oy - b.oy));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const spanStart = axis === 'x' ? first.ox : first.oy;
  const spanEnd = axis === 'x' ? last.ox + last.mW : last.oy + last.mD;
  const totalSize = sorted.reduce((sum, b) => sum + (axis === 'x' ? b.mW : b.mD), 0);
  const gap = (spanEnd - spanStart - totalSize) / (sorted.length - 1);

  const deltaById = new Map<string, { dx: number; dz: number }>();
  let cursor = spanStart;
  for (const b of sorted) {
    if (axis === 'x') {
      deltaById.set(b.id, { dx: cursor - b.ox, dz: 0 });
      cursor += b.mW + gap;
    } else {
      deltaById.set(b.id, { dx: 0, dz: cursor - b.oy });
      cursor += b.mD + gap;
    }
  }

  let changed = false;
  const next = blocks.map((b) => {
    const d = deltaById.get(b.id);
    if (!d) return b;
    const moved = moveBlock(b, d.dx, d.dz, siteW, siteD, snap);
    if (moved !== b) changed = true;
    return moved;
  });
  return changed ? next : (blocks as MassingBlock[]);
}
