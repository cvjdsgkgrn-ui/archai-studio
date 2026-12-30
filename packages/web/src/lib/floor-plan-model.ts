import { footprintOf } from '@archai/core';
import type { Massing, MassingBlock, Project } from './types.js';

export type WallKind = 'bearing' | 'partition' | 'shear' | 'glass' | 'timber-glass' | 'dwarf';
export type ColumnShape = 'square' | 'round' | 'l-shape' | 't-shape' | 'slanted' | 'tie';
export type StairKind = 'double-flight' | 'scissor' | 'spiral' | 'curved';
export type OpeningKind = 'door' | 'double-door' | 'sliding-door' | 'window' | 'french-window';
export type BeamKind = 'primary' | 'secondary' | 'ring' | 'cantilever';

export interface PlanRoom {
  id: string;
  floor: number;
  name: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  areaSqm?: number;
  color?: string;
}

export type FloorPlanSelection =
  | { type: 'wall'; id: string }
  | { type: 'opening'; id: string }
  | { type: 'column'; id: string }
  | { type: 'stair'; id: string }
  | { type: 'beam'; id: string }
  | { type: 'slab-void'; id: string }
  | { type: 'room'; id: string }
  | { type: 'axis'; id: string }
  | null;

export type StairResizeHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export interface FloorLevelInfo {
  floor: number; // 1-based: 1F, 2F, ...
  label: string; // e.g. '1F'
  elev: number; // meters, e.g. 0.0, 4.2
  floorHeight: number; // meters, e.g. 4.2
}

export interface AxisLine {
  id: string;
  label: string; // ①②③... or A B C... (GB/T 50104 skips I, O, Z)
  orientation: 'vertical' | 'horizontal'; // vertical = X coord (①②③), horizontal = Y coord (A B C)
  coord: number; // meters
}

export interface PlanWall {
  id: string;
  floor: number; // 1-based start floor
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thicknessMm: number; // e.g. 200, 240, 120
  height: number; // meters, user-adjustable; default = floorHeight
  kind: WallKind;
  label?: string;
}

export interface PlanOpening {
  id: string;
  wallId: string;
  kind: OpeningKind;
  /** 洞口中心沿墙体起点→终点方向的距离（米） */
  offsetM: number;
  widthM: number;
  heightM: number;
  /** 窗台高度（米）；门默认 0，常规窗默认 0.9m */
  sillHeightM: number;
  /** 门开启扇方向（1 或 -1） */
  swingDir: 1 | -1;
}

export interface PlanColumn {
  id: string;
  x: number;
  y: number;
  axisRef?: string; // e.g. '②-B'
  shape: ColumnShape;
  widthMm: number; // e.g. 600
  depthMm: number; // e.g. 600 (diameter for round)
  rotDeg: number;
  startFloor: number;
  endFloor: number;
  /** 斜柱 / 侧拉柱 顶部相对底部的水平偏移（米） */
  slantDx?: number;
  slantDy?: number;
}

export interface PlanStair {
  id: string;
  label: string;
  x: number; // center x (meters)
  y: number; // center y (meters)
  width: number; // meters, e.g. 3.6
  depth: number; // meters, e.g. 6.6
  rotDeg: number; // 0 ~ 360 自由角度
  kind: StairKind;
  startFloor: number; // default 1
  endFloor: number; // default maxFloor
}

export interface PlanBeam {
  id: string;
  floor: number; // 所属楼层（梁位于该层顶板下，悬吊高度可微调）
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  widthMm: number; // 梁宽 mm，如 300
  depthMm: number; // 梁高 mm，如 600
  kind: BeamKind;
  /** 梁顶相对本层顶板底的竖向偏移（米），0 表示紧贴楼板底，正值表示下挂 */
  topOffsetM?: number;
  label?: string;
}

export interface PlanSlabVoid {
  id: string;
  label: string;
  x: number; // 洞口中心 X（米）
  y: number; // 洞口中心 Y（米）
  width: number; // 洞口宽（米）
  depth: number; // 洞口深（米）
  rotDeg: number; // 旋转角（度）
  startFloor: number; // 开洞楼板起始层（如 2F 开洞形成 1F-2F 挑空）
  endFloor: number;
  /** 是否在洞口周边生成安全栏杆（默认 true） */
  hasRailing?: boolean;
}

export interface FloorPlanModel {
  version: 1;
  /** GB/T 50104 水平剖切高度：本层楼面标高向上偏移（米），默认 1.2m */
  cutOffsetM: number;
  gridX: number;
  gridY: number;
  /** 用户自定义楼层标高表（未设置时自动从上游体块推导） */
  customLevels?: FloorLevelInfo[];
  axes: AxisLine[];
  walls: PlanWall[];
  openings: PlanOpening[];
  columns: PlanColumn[];
  stairs: PlanStair[];
  beams?: PlanBeam[];
  slabVoids?: PlanSlabVoid[];
  rooms?: PlanRoom[];
}

export const ROOM_COLOR_PRESETS: readonly { label: string; value: string }[] = [
  { label: '展陈灰蓝', value: '#e0f2fe' },
  { label: '办公暖灰', value: '#f1f5f9' },
  { label: '门厅米黄', value: '#fef3c7' },
  { label: '景观浅绿', value: '#dcfce7' },
  { label: '后勤浅紫', value: '#ede9fe' },
];

export function evaluateRoomVisible(room: PlanRoom, currentFloor: number): boolean {
  return room.floor === currentFloor;
}

export function roomAreaSqm(room: Pick<PlanRoom, 'width' | 'depth' | 'areaSqm'>): number {
  if (typeof room.areaSqm === 'number' && room.areaSqm > 0) {
    return Math.round(room.areaSqm * 10) / 10;
  }
  return Math.round(Math.max(0.5, room.width) * Math.max(0.5, room.depth) * 10) / 10;
}

export const WALL_KIND_META: Record<
  WallKind,
  { label: string; defaultThicknessMm: number; color: string; stroke: string }
> = {
  bearing: { label: '承重墙', defaultThicknessMm: 240, color: '#e2e8f0', stroke: '#0f172a' },
  shear: { label: '剪力墙', defaultThicknessMm: 300, color: '#cbd5e1', stroke: '#020617' },
  partition: { label: '内隔墙', defaultThicknessMm: 120, color: '#f1f5f9', stroke: '#334155' },
  glass: { label: '玻璃幕墙', defaultThicknessMm: 160, color: '#7dd3fc', stroke: '#0284c7' },
  'timber-glass': { label: '玻璃木墙', defaultThicknessMm: 180, color: '#d4a373', stroke: '#92400e' },
  dwarf: { label: '矮墙 / 护栏', defaultThicknessMm: 180, color: '#e5e7eb', stroke: '#475569' },
};

export const OPENING_KIND_META: Record<
  OpeningKind,
  { label: string; category: 'door' | 'window'; defaultWidthM: number; defaultHeightM: number; defaultSillM: number }
> = {
  door: { label: '单开门', category: 'door', defaultWidthM: 0.9, defaultHeightM: 2.1, defaultSillM: 0 },
  'double-door': { label: '双开门', category: 'door', defaultWidthM: 1.8, defaultHeightM: 2.1, defaultSillM: 0 },
  'sliding-door': { label: '推拉门', category: 'door', defaultWidthM: 2.0, defaultHeightM: 2.1, defaultSillM: 0 },
  window: { label: '常规窗', category: 'window', defaultWidthM: 1.8, defaultHeightM: 1.5, defaultSillM: 0.9 },
  'french-window': { label: '落地窗', category: 'window', defaultWidthM: 2.4, defaultHeightM: 2.4, defaultSillM: 0.1 },
};

export const COLUMN_SHAPE_META: Record<ColumnShape, { label: string; short: string }> = {
  square: { label: '方柱', short: '方' },
  round: { label: '圆柱', short: '圆' },
  'l-shape': { label: 'L形异形柱', short: 'L' },
  't-shape': { label: 'T形异形柱', short: 'T' },
  slanted: { label: '斜柱', short: '斜' },
  tie: { label: '侧拉柱', short: '拉' },
};

export const STAIR_KIND_META: Record<StairKind, { label: string }> = {
  'double-flight': { label: '双跑楼梯间' },
  scissor: { label: '剪刀楼梯间' },
  spiral: { label: '旋转楼梯' },
  curved: { label: '弧形景观梯' },
};

export const BEAM_KIND_META: Record<
  BeamKind,
  { label: string; defaultWidthMm: number; defaultDepthMm: number; color: string; stroke: string }
> = {
  primary: { label: '结构主梁', defaultWidthMm: 300, defaultDepthMm: 650, color: '#94a3b8', stroke: '#475569' },
  secondary: { label: '次梁', defaultWidthMm: 220, defaultDepthMm: 450, color: '#cbd5e1', stroke: '#64748b' },
  ring: { label: '圈梁 / 边梁', defaultWidthMm: 240, defaultDepthMm: 400, color: '#a8a29e', stroke: '#57534e' },
  cantilever: { label: '悬挑梁', defaultWidthMm: 280, defaultDepthMm: 550, color: '#d97706', stroke: '#b45309' },
};

/** GB/T 50104 建筑平面图默认剖切高度：楼面标高 +1.20m（窗台之上、门窗洞口中部） */
export const GB_DEFAULT_CUT_OFFSET_M = 1.2;

const CIRCLED_NUMS = [
  '①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩',
  '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳',
];

/** GB/T 50104 规定：字母轴号跳过易混淆的 I、O、Z */
const GB_AXIS_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXY'.split('');

export function formatVerticalAxisLabel(index: number): string {
  return CIRCLED_NUMS[index] ?? `${index + 1}`;
}

export function formatHorizontalAxisLabel(index: number): string {
  if (index < GB_AXIS_LETTERS.length) return GB_AXIS_LETTERS[index]!;
  const first = GB_AXIS_LETTERS[Math.floor(index / GB_AXIS_LETTERS.length) - 1] ?? 'A';
  const second = GB_AXIS_LETTERS[index % GB_AXIS_LETTERS.length] ?? 'A';
  return `${first}${second}`;
}

/** 从上游体块推导楼层表（至少 1 层；默认层高 4.2m）。 */
export function deriveFloorLevels(massing: Massing | null): FloorLevelInfo[] {
  const blocks = massing?.blocks ?? [];
  if (blocks.length === 0) {
    return [
      { floor: 1, label: '1F', elev: 0, floorHeight: 4.2 },
      { floor: 2, label: '2F', elev: 4.2, floorHeight: 3.9 },
      { floor: 3, label: '3F', elev: 8.1, floorHeight: 3.9 },
    ];
  }

  let maxFloors = 1;
  const floorHeights = new Map<number, number[]>();
  for (const b of blocks) {
    const layers = Math.max(1, Math.round(Number(b.layers) || 1));
    maxFloors = Math.max(maxFloors, layers);
    for (let f = 1; f <= layers; f++) {
      const h = Number(b.heights?.[f - 1]) || Number(b.floorH) || 4.0;
      const list = floorHeights.get(f) ?? [];
      list.push(h);
      floorHeights.set(f, list);
    }
  }

  const levels: FloorLevelInfo[] = [];
  let cursorElev = 0;
  for (let f = 1; f <= maxFloors; f++) {
    const hs = floorHeights.get(f) ?? [4.0];
    const avgH = Math.round((hs.reduce((s, v) => s + v, 0) / hs.length) * 100) / 100;
    levels.push({
      floor: f,
      label: `${f}F`,
      elev: Math.round(cursorElev * 100) / 100,
      floorHeight: avgH,
    });
    cursorElev += avgH;
  }
  return levels;
}

/** 按楼层高度依次重算标高（保留首层起始标高，自动联动上层标高）。 */
export function recomputeLevelElevations(levels: FloorLevelInfo[]): FloorLevelInfo[] {
  if (levels.length === 0) return [];
  const out: FloorLevelInfo[] = [];
  let cursor = Math.round((Number(levels[0]?.elev) || 0) * 100) / 100;
  levels.forEach((lv, idx) => {
    const floorHeight = Math.max(2.0, Math.min(18.0, Math.round((Number(lv.floorHeight) || 3.9) * 100) / 100));
    out.push({
      floor: idx + 1,
      label: lv.label?.trim() || `${idx + 1}F`,
      elev: Math.round(cursor * 100) / 100,
      floorHeight,
    });
    cursor += floorHeight;
  });
  return out;
}

/** 解析当前有效楼层表：若用户自定义了标高表则优先使用，否则从上游体块自动推导。 */
export function resolveFloorLevels(
  massing: Massing | null,
  customLevels?: FloorLevelInfo[],
): FloorLevelInfo[] {
  if (Array.isArray(customLevels) && customLevels.length > 0) {
    return recomputeLevelElevations(customLevels);
  }
  return deriveFloorLevels(massing);
}

/**
 * 获取体块在指定楼层（0-based）的世界坐标轮廓多边形（完整支持多边形、退台与旋转角，
 * 与体块工作台 MassingViewer 的旋转公式完全同源）。
 */
export function getBlockFloorPolygonWorld(
  block: MassingBlock,
  layerIndex: number,
): { x: number; y: number }[] {
  const safeLayer = Math.max(0, Math.min(Math.max(0, block.layers - 1), layerIndex));
  const fp = footprintOf(block, safeLayer);
  const rawPts: { x: number; y: number }[] =
    fp.polygon && fp.polygon.length >= 3
      ? fp.polygon.map((p) => ({ x: p.x, y: p.y }))
      : [
          { x: fp.ox, y: fp.oy },
          { x: fp.ox + fp.w, y: fp.oy },
          { x: fp.ox + fp.w, y: fp.oy + fp.d },
          { x: fp.ox, y: fp.oy + fp.d },
        ];

  const rotDeg = Number(block.rotDeg) || 0;
  if (Math.abs(rotDeg) < 1e-4) return rawPts;

  const anchorX = block.ox + block.mW / 2;
  const anchorZ = block.oy + block.mD / 2;
  const rotRad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  return rawPts.map((p) => {
    const dx = p.x - anchorX;
    const dz = p.y - anchorZ;
    return {
      x: Math.round((anchorX + dx * cos + dz * sin) * 1000) / 1000,
      y: Math.round((anchorZ - dx * sin + dz * cos) * 1000) / 1000,
    };
  });
}

/** 获取矩形楼板洞口在世界坐标下的 4 个角点（支持旋转角）。 */
export function getSlabVoidCornersWorld(v: PlanSlabVoid): { x: number; y: number }[] {
  const hw = Math.max(0.4, v.width) / 2;
  const hd = Math.max(0.4, v.depth) / 2;
  const rad = ((Number(v.rotDeg) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const local: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return local.map(([lx, ly]) => ({
    x: Math.round((v.x + lx * cos - ly * sin) * 1000) / 1000,
    y: Math.round((v.y + lx * sin + ly * cos) * 1000) / 1000,
  }));
}

/** 获取楼梯井在世界坐标下的轮廓多边形（旋转梯取 16 边形近似圆，矩形梯支持旋转角与安全内缩）。 */
export function getStairCornersWorld(
  stair: PlanStair,
  insetM = 0,
): { x: number; y: number }[] {
  if (stair.kind === 'spiral' || stair.kind === 'curved') {
    const r = Math.max(0.6, Math.min(stair.width, stair.depth) / 2 - insetM);
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      pts.push({
        x: Math.round((stair.x + Math.cos(a) * r) * 1000) / 1000,
        y: Math.round((stair.y + Math.sin(a) * r) * 1000) / 1000,
      });
    }
    return pts;
  }
  const hw = Math.max(0.4, stair.width / 2 - insetM);
  const hd = Math.max(0.4, stair.depth / 2 - insetM);
  const rad = ((Number(stair.rotDeg) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const local: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return local.map(([lx, ly]) => ({
    x: Math.round((stair.x + lx * cos - ly * sin) * 1000) / 1000,
    y: Math.round((stair.y + lx * sin + ly * cos) * 1000) / 1000,
  }));
}

function pointToSegmentDist2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function minDistToPolygonEdges(
  px: number,
  py: number,
  poly: { x: number; y: number }[],
): number {
  let minD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const d = pointToSegmentDist2D(px, py, a.x, a.y, b.x, b.y);
    if (d < minD) minD = d;
  }
  return minD;
}

/**
 * 二维多边形点包含判定（支持正/负容差）：
 * - tol === 0：标准射线法判点在多边形内；
 * - tol > 0：点在多边形内，或到任一边距离 <= tol；
 * - tol < 0：点在多边形内，且到所有边距离 >= -tol（用于楼板开洞安全内缩）。
 */
export function pointInPolygon2D(
  px: number,
  py: number,
  poly: { x: number; y: number }[],
  tol = 0,
): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x;
    const yi = poly[i]!.y;
    const xj = poly[j]!.x;
    const yj = poly[j]!.y;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  if (tol === 0) return inside;
  if (tol > 0) return inside || minDistToPolygonEdges(px, py, poly) <= tol;
  return inside && minDistToPolygonEdges(px, py, poly) >= -tol;
}

function segmentsIntersect2D(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const cross = (ux: number, uy: number, vx: number, vy: number) => ux * vy - uy * vx;
  const d1 = cross(dx - cx, dy - cy, ax - cx, ay - cy);
  const d2 = cross(dx - cx, dy - cy, bx - cx, by - cy);
  const d3 = cross(bx - ax, by - ay, cx - ax, cy - ay);
  const d4 = cross(bx - ax, by - ay, dx - ax, dy - ay);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const eps = 1e-6;
  if (Math.abs(d1) <= eps && pointToSegmentDist2D(ax, ay, cx, cy, dx, dy) <= eps) return true;
  if (Math.abs(d2) <= eps && pointToSegmentDist2D(bx, by, cx, cy, dx, dy) <= eps) return true;
  if (Math.abs(d3) <= eps && pointToSegmentDist2D(cx, cy, ax, ay, bx, by) <= eps) return true;
  if (Math.abs(d4) <= eps && pointToSegmentDist2D(dx, dy, ax, ay, bx, by) <= eps) return true;
  return false;
}

/** 判断两个二维多边形是否重叠（含包含与边相交），用于避免 Three.js 挖空洞口重叠退化。 */
export function polygonsOverlap2D(
  a: { x: number; y: number }[],
  b: { x: number; y: number }[],
): boolean {
  if (a.length < 3 || b.length < 3) return false;
  let aMinX = Infinity;
  let aMaxX = -Infinity;
  let aMinY = Infinity;
  let aMaxY = -Infinity;
  for (const p of a) {
    if (p.x < aMinX) aMinX = p.x;
    if (p.x > aMaxX) aMaxX = p.x;
    if (p.y < aMinY) aMinY = p.y;
    if (p.y > aMaxY) aMaxY = p.y;
  }
  let bMinX = Infinity;
  let bMaxX = -Infinity;
  let bMinY = Infinity;
  let bMaxY = -Infinity;
  for (const p of b) {
    if (p.x < bMinX) bMinX = p.x;
    if (p.x > bMaxX) bMaxX = p.x;
    if (p.y < bMinY) bMinY = p.y;
    if (p.y > bMaxY) bMaxY = p.y;
  }
  if (aMaxX < bMinX || bMaxX < aMinX || aMaxY < bMinY || bMaxY < aMinY) return false;

  if (a.some((p) => pointInPolygon2D(p.x, p.y, b, 0))) return true;
  if (b.some((p) => pointInPolygon2D(p.x, p.y, a, 0))) return true;

  for (let i = 0; i < a.length; i++) {
    const a1 = a[i]!;
    const a2 = a[(i + 1) % a.length]!;
    for (let j = 0; j < b.length; j++) {
      const b1 = b[j]!;
      const b2 = b[(j + 1) % b.length]!;
      if (segmentsIntersect2D(a1.x, a1.y, a2.x, a2.y, b1.x, b1.y, b2.x, b2.y)) return true;
    }
  }
  return false;
}

export interface AxisDimensionSegment {
  start: number;
  end: number;
  lengthMm: number;
  mid: number;
}

/** 计算 GB/T 50104 纵/横向轴线的分跨尺寸链（mm）与总长（mm）。 */
export function computeAxisDimensions(axes: AxisLine[]): {
  vertical: { spans: AxisDimensionSegment[]; total: AxisDimensionSegment | null };
  horizontal: { spans: AxisDimensionSegment[]; total: AxisDimensionSegment | null };
} {
  const buildChain = (orientation: 'vertical' | 'horizontal') => {
    const sorted = axes
      .filter((a) => a.orientation === orientation)
      .map((a) => a.coord)
      .sort((a, b) => a - b);
    const coords: number[] = [];
    for (const c of sorted) {
      const prev = coords[coords.length - 1];
      if (prev === undefined || Math.abs(c - prev) >= 0.01) coords.push(c);
    }
    const spans: AxisDimensionSegment[] = [];
    for (let i = 0; i < coords.length - 1; i++) {
      const start = coords[i]!;
      const end = coords[i + 1]!;
      spans.push({
        start,
        end,
        lengthMm: Math.round((end - start) * 1000),
        mid: (start + end) / 2,
      });
    }
    const total: AxisDimensionSegment | null =
      coords.length >= 2
        ? {
            start: coords[0]!,
            end: coords[coords.length - 1]!,
            lengthMm: Math.round((coords[coords.length - 1]! - coords[0]!) * 1000),
            mid: (coords[0]! + coords[coords.length - 1]!) / 2,
          }
        : null;
    return { spans, total };
  };

  return {
    vertical: buildChain('vertical'),
    horizontal: buildChain('horizontal'),
  };
}

export type PlanSnapKind = 'endpoint' | 'column' | 'axis' | 'midpoint' | 'wall-line';

export interface PlanSnapResult {
  x: number;
  y: number;
  kind: PlanSnapKind;
}

/**
 * 按建筑制图优先级执行平面磁吸：
 * endpoint（墙/梁端点）→ column（柱心）→ axis（轴线交点）→ midpoint（墙/梁中点）→ wall-line（墙线 T 形投影）。
 */
export function findBestPlanSnap(
  rawX: number,
  rawY: number,
  opts: {
    walls: PlanWall[];
    beams: PlanBeam[];
    columns: PlanColumn[];
    axes: AxisLine[];
    currentFloor: number;
    tolerance: number;
    excludeId?: string;
  },
): PlanSnapResult | null {
  const { walls, beams, columns, axes, currentFloor, tolerance, excludeId } = opts;
  if (tolerance <= 0) return null;

  const floorWalls = walls.filter((w) => w.floor === currentFloor && w.id !== excludeId);
  const floorBeams = beams.filter((b) => b.floor === currentFloor && b.id !== excludeId);

  const pickNearest = (candidates: { x: number; y: number }[], maxDist: number) => {
    let best: { x: number; y: number; dist: number } | null = null;
    for (const c of candidates) {
      const d = Math.hypot(rawX - c.x, rawY - c.y);
      if (d <= maxDist && (!best || d < best.dist)) best = { x: c.x, y: c.y, dist: d };
    }
    return best;
  };

  // 1) endpoint
  const endpoints: { x: number; y: number }[] = [];
  for (const w of floorWalls) endpoints.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
  for (const b of floorBeams) endpoints.push({ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 });
  const epHit = pickNearest(endpoints, tolerance);
  if (epHit) return { x: epHit.x, y: epHit.y, kind: 'endpoint' };

  // 2) column
  const colPts = columns
    .filter((c) => c.id !== excludeId && currentFloor >= c.startFloor && currentFloor <= c.endFloor)
    .map((c) => ({ x: c.x, y: c.y }));
  const colHit = pickNearest(colPts, tolerance);
  if (colHit) return { x: colHit.x, y: colHit.y, kind: 'column' };

  // 3) axis intersection
  const vAxes = axes.filter((a) => a.orientation === 'vertical');
  const hAxes = axes.filter((a) => a.orientation === 'horizontal');
  const axisPts: { x: number; y: number }[] = [];
  for (const vx of vAxes) {
    for (const hy of hAxes) axisPts.push({ x: vx.coord, y: hy.coord });
  }
  const axisHit = pickNearest(axisPts, tolerance);
  if (axisHit) return { x: axisHit.x, y: axisHit.y, kind: 'axis' };

  // 4) midpoint
  const midPts: { x: number; y: number }[] = [];
  for (const w of floorWalls) midPts.push({ x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 });
  for (const b of floorBeams) midPts.push({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });
  const midHit = pickNearest(midPts, tolerance);
  if (midHit) return { x: midHit.x, y: midHit.y, kind: 'midpoint' };

  // 5) wall-line T-snap
  const wallTol = tolerance * 0.75;
  let bestWallPt: { x: number; y: number; dist: number } | null = null;
  for (const w of floorWalls) {
    const dx = w.x2 - w.x1;
    const dy = w.y2 - w.y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    const t = ((rawX - w.x1) * dx + (rawY - w.y1) * dy) / (len * len);
    const offset = t * len;
    if (offset < 0.2 || offset > len - 0.2) continue;
    const px = w.x1 + t * dx;
    const py = w.y1 + t * dy;
    const dist = Math.hypot(rawX - px, rawY - py);
    if (dist <= wallTol && (!bestWallPt || dist < bestWallPt.dist)) {
      bestWallPt = { x: Math.round(px * 100) / 100, y: Math.round(py * 100) / 100, dist };
    }
  }
  if (bestWallPt) return { x: bestWallPt.x, y: bestWallPt.y, kind: 'wall-line' };

  return null;
}

/** 计算水平剖切平面绝对标高（米）：level.elev + cutOffsetM */
export function computeCutElevation(level: FloorLevelInfo, cutOffsetM: number): number {
  return Math.round((level.elev + cutOffsetM) * 100) / 100;
}

/** 判断某体块是否被当前水平剖切面切到 */
export function isBlockCutAtElevation(block: MassingBlock, cutZ: number): boolean {
  const bottom = Number(block.baseElev) || 0;
  const top = bottom + Math.max(0.5, Number(block.mH) || 3.6);
  return cutZ >= bottom && cutZ <= top;
}

/** 判断楼板洞口/挑空是否在当前楼层可见 */
export function evaluateSlabVoidVisible(slabVoid: PlanSlabVoid, currentFloor: number): boolean {
  return currentFloor >= slabVoid.startFloor && currentFloor <= slabVoid.endFloor;
}

/** 判断梁体是否在当前楼层显示 */
export function evaluateBeamVisible(beam: PlanBeam, currentFloor: number): boolean {
  return beam.floor === currentFloor;
}

/** 判断墙体在当前楼层剖切面下的表达状态：被剖切 / 低于剖切面（可见投影） / 不在本层 */
export function evaluateWallCutStatus(
  wall: PlanWall,
  currentFloor: number,
  cutOffsetM: number,
  levels: FloorLevelInfo[],
): 'cut' | 'below-cut' | 'hidden' {
  const curLevel = levels.find((l) => l.floor === currentFloor);
  const wallLevel = levels.find((l) => l.floor === wall.floor);
  if (!curLevel || !wallLevel) {
    return wall.floor === currentFloor ? (wall.height >= cutOffsetM ? 'cut' : 'below-cut') : 'hidden';
  }
  const cutZ = curLevel.elev + cutOffsetM;
  const wallBottom = wallLevel.elev;
  const wallTop = wallBottom + Math.max(0.1, wall.height);

  if (cutZ >= wallBottom && cutZ <= wallTop) return 'cut';
  // 本层矮墙（高于本层楼面但低于剖切面）：向下投影可见
  if (wall.floor === currentFloor && wallTop < cutZ && wallTop > curLevel.elev) {
    return 'below-cut';
  }
  return 'hidden';
}

/** 判断门窗洞口在当前水平剖切面下的状态：被剖切打断墙体 / 高窗虚线（在剖切面之上） / 隐藏 */
export function evaluateOpeningCutStatus(
  opening: PlanOpening,
  wall: PlanWall,
  currentFloor: number,
  cutOffsetM: number,
  levels: FloorLevelInfo[],
): 'cut' | 'above-cut' | 'hidden' {
  const wallStatus = evaluateWallCutStatus(wall, currentFloor, cutOffsetM, levels);
  if (wallStatus === 'hidden') return 'hidden';
  const curLevel = levels.find((l) => l.floor === currentFloor);
  const wallLevel = levels.find((l) => l.floor === wall.floor);
  const cutZ = (curLevel?.elev ?? 0) + cutOffsetM;
  const openBottom = (wallLevel?.elev ?? 0) + Math.max(0, opening.sillHeightM);
  const openTop = openBottom + Math.max(0.2, opening.heightM);
  if (cutZ >= openBottom && cutZ <= openTop) return 'cut';
  if (wall.floor === currentFloor && openBottom > cutZ) return 'above-cut';
  return 'hidden';
}

/** 将点击坐标投影到墙体线段上，返回垂距与沿墙偏移量（米） */
export function projectPointOntoWall(
  px: number,
  py: number,
  wall: PlanWall,
): { dist: number; offsetM: number; wallLen: number } {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const lenSq = dx * dx + dy * dy;
  const wallLen = Math.sqrt(lenSq);
  if (wallLen < 0.05) return { dist: Math.hypot(px - wall.x1, py - wall.y1), offsetM: 0, wallLen: 0 };
  const t = Math.max(0, Math.min(1, ((px - wall.x1) * dx + (py - wall.y1) * dy) / lenSq));
  const projX = wall.x1 + t * dx;
  const projY = wall.y1 + t * dy;
  return {
    dist: Math.hypot(px - projX, py - projY),
    offsetM: Math.round(t * wallLen * 100) / 100,
    wallLen,
  };
}

/** 按当前被剖切到的门窗洞口自动打断墙段，返回剩余实墙子线段 */
export function splitWallByCutOpenings(
  wall: PlanWall,
  openings: PlanOpening[],
  currentFloor: number,
  cutOffsetM: number,
  levels: FloorLevelInfo[],
): { x1: number; y1: number; x2: number; y2: number }[] {
  const len = wallLengthM(wall);
  if (len < 0.05) return [];

  const intervals: [number, number][] = [];
  for (const op of openings) {
    if (op.wallId !== wall.id) continue;
    if (evaluateOpeningCutStatus(op, wall, currentFloor, cutOffsetM, levels) !== 'cut') continue;
    const half = op.widthM / 2;
    const s = Math.max(0.05, op.offsetM - half);
    const e = Math.min(len - 0.05, op.offsetM + half);
    if (e - s > 0.05) intervals.push([s, e]);
  }
  if (intervals.length === 0) {
    return [{ x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 }];
  }

  intervals.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [s, e] of intervals) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }

  const ux = (wall.x2 - wall.x1) / len;
  const uy = (wall.y2 - wall.y1) / len;
  const segments: { x1: number; y1: number; x2: number; y2: number }[] = [];
  let cursor = 0;
  for (const [s, e] of merged) {
    if (s - cursor > 0.05) {
      segments.push({
        x1: wall.x1 + ux * cursor,
        y1: wall.y1 + uy * cursor,
        x2: wall.x1 + ux * s,
        y2: wall.y1 + uy * s,
      });
    }
    cursor = Math.max(cursor, e);
  }
  if (len - cursor > 0.05) {
    segments.push({
      x1: wall.x1 + ux * cursor,
      y1: wall.y1 + uy * cursor,
      x2: wall.x2,
      y2: wall.y2,
    });
  }
  return segments;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function columnLocalPolygon(col: PlanColumn): [number, number][] | null {
  const w = Math.max(0.25, col.widthMm / 1000);
  const d = Math.max(0.25, col.depthMm / 1000);
  const arm = Math.max(0.18, w * 0.4);
  if (col.shape === 'l-shape') {
    return [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [w / 2, -d / 2 + arm],
      [-w / 2 + arm, -d / 2 + arm],
      [-w / 2 + arm, d / 2],
      [-w / 2, d / 2],
    ];
  }
  if (col.shape === 't-shape') {
    return [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [w / 2, -d / 2 + arm],
      [arm / 2, -d / 2 + arm],
      [arm / 2, d / 2],
      [-arm / 2, d / 2],
      [-arm / 2, -d / 2 + arm],
      [-w / 2, -d / 2 + arm],
    ];
  }
  return null;
}

function columnExtentsOnAxis(
  col: PlanColumn,
  ux: number,
  uy: number,
): { halfAlong: number; halfPerp: number } {
  const w = Math.max(0.25, col.widthMm / 1000);
  const d = Math.max(0.25, col.depthMm / 1000);
  if (col.shape === 'round') {
    const r = Math.max(w, d) / 2;
    return { halfAlong: r, halfPerp: r };
  }
  const rad = -((Number(col.rotDeg) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lux = ux * cos - uy * sin;
  const luy = ux * sin + uy * cos;
  return {
    halfAlong: (w / 2) * Math.abs(lux) + (d / 2) * Math.abs(luy),
    halfPerp: (w / 2) * Math.abs(luy) + (d / 2) * Math.abs(lux),
  };
}

function rayDistanceToColumnFace(
  col: PlanColumn,
  dirX: number,
  dirY: number,
  wallHalfT: number,
): number {
  const w = Math.max(0.25, col.widthMm / 1000);
  const d = Math.max(0.25, col.depthMm / 1000);
  const { halfAlong } = columnExtentsOnAxis(col, dirX, dirY);
  if (col.shape === 'round') {
    const r = Math.max(w, d) / 2;
    return r > wallHalfT ? Math.sqrt(r * r - wallHalfT * wallHalfT) : r * 0.5;
  }
  const poly = columnLocalPolygon(col);
  if (poly) {
    const rad = -((Number(col.rotDeg) || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const ldx = dirX * cos - dirY * sin;
    const ldy = dirX * sin + dirY * cos;
    let maxT = -1;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const denom = ldx * ey - ldy * ex;
      if (Math.abs(denom) < 1e-9) continue;
      const t = (a[0] * ey - a[1] * ex) / denom;
      const s = (a[0] * ldy - a[1] * ldx) / denom;
      if (t >= 0 && s >= -1e-6 && s <= 1 + 1e-6 && t > maxT) {
        maxT = t;
      }
    }
    if (maxT > 0.08) {
      return Math.min(halfAlong, maxT);
    }
  }
  return halfAlong;
}

function columnBlockedIntervalOnWall(
  wall: PlanWall,
  col: PlanColumn,
  clearanceM: number,
): [number, number] | null {
  if (wall.floor < col.startFloor || wall.floor > col.endFloor) return null;
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dy);
  if (len < 0.05) return null;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const wallHalfT = Math.max(0.08, wall.thicknessMm / 2000);
  const { halfAlong, halfPerp } = columnExtentsOnAxis(col, ux, uy);

  const tBase = (col.x - wall.x1) * ux + (col.y - wall.y1) * uy;
  const pBaseSigned = (col.x - wall.x1) * nx + (col.y - wall.y1) * ny;
  let minT = tBase;
  let maxT = tBase;
  let minPerp = Math.abs(pBaseSigned);

  if (col.shape === 'slanted') {
    const tx = col.x + Number(col.slantDx ?? 0.9);
    const ty = col.y + Number(col.slantDy ?? 0.4);
    const tTop = (tx - wall.x1) * ux + (ty - wall.y1) * uy;
    const pTopSigned = (tx - wall.x1) * nx + (ty - wall.y1) * ny;
    minT = Math.min(tBase, tTop);
    maxT = Math.max(tBase, tTop);
    minPerp =
      pBaseSigned * pTopSigned <= 0
        ? 0
        : Math.min(Math.abs(pBaseSigned), Math.abs(pTopSigned));
  }

  if (minPerp > halfPerp + wallHalfT + 0.08) return null;
  const start = minT - halfAlong - clearanceM;
  const end = maxT + halfAlong + clearanceM;
  if (end <= 0 || start >= len) return null;
  return [start, end];
}

function mergeIntervals(intervals: [number, number][]): [number, number][] {
  if (intervals.length <= 1) return intervals.map(([s, e]) => [s, e]);
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [s, e] of sorted) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

/** 计算指定墙体扣除所有相交结构柱截面及净距后的可用净跨区间列表（沿墙起点→终点，单位米）。 */
export function computeWallClearSpans(
  wall: PlanWall,
  columns: PlanColumn[],
  clearanceM = 0.15,
): [number, number][] {
  const len = wallLengthM(wall);
  const baseStart = 0.08;
  const baseEnd = len - 0.08;
  if (baseEnd - baseStart < 0.35) return [];

  const blocked: [number, number][] = [];
  for (const col of columns) {
    const iv = columnBlockedIntervalOnWall(wall, col, clearanceM);
    if (iv) blocked.push(iv);
  }
  const merged = mergeIntervals(blocked);

  const spans: [number, number][] = [];
  let cursor = baseStart;
  for (const [bs, be] of merged) {
    if (be <= cursor) continue;
    if (bs >= baseEnd) break;
    if (bs - cursor >= 0.35) {
      const s = Math.ceil(cursor * 100 - 1e-9) / 100;
      const e = Math.floor(Math.min(bs, baseEnd) * 100 + 1e-9) / 100;
      if (e - s >= 0.35) spans.push([s, e]);
    }
    cursor = Math.max(cursor, be);
  }
  if (baseEnd - cursor >= 0.35) {
    const s = Math.ceil(cursor * 100 - 1e-9) / 100;
    const e = Math.floor(baseEnd * 100 + 1e-9) / 100;
    if (e - s >= 0.35) spans.push([s, e]);
  }
  return spans;
}

export interface ColumnBay {
  id: string;
  colA: PlanColumn;
  colB: PlanColumn;
  centerX1: number;
  centerY1: number;
  centerX2: number;
  centerY2: number;
  /** 扣除两端柱截面后的净跨起止点（墙体落位坐标） */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  centerSpanM: number;
  clearSpanM: number;
  existingWallId: string | null;
  isExterior: boolean;
  orientation: 'horizontal' | 'vertical' | 'angled';
}

/** 扫描当前楼层所有相邻柱间净跨（不跨越中间柱、不横穿中庭/街道留白，并识别已有墙段）。 */
export function computeColumnBays(
  columns: PlanColumn[],
  walls: PlanWall[],
  floor: number,
  massing: Massing | null,
  wallThicknessMm = 240,
): ColumnBay[] {
  const active = columns.filter((c) => floor >= c.startFloor && floor <= c.endFloor);
  if (active.length < 2) return [];

  const activePolys = (massing?.blocks ?? [])
    .filter((b) => floor <= Math.max(1, Math.round(Number(b.layers) || 1)))
    .map((b) => getBlockFloorPolygonWorld(b, Math.max(0, floor - 1)))
    .filter((p) => p.length >= 3);

  const pairMap = new Map<string, [PlanColumn, PlanColumn]>();
  const addPair = (a: PlanColumn, b: PlanColumn) => {
    if (a.id === b.id) return;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    if (dist < 0.8 || dist > 26) return;
    const [first, second] = a.id < b.id ? [a, b] : [b, a];
    const key = `bay_${first.id}_${second.id}`;
    if (!pairMap.has(key)) pairMap.set(key, [first, second]);
  };

  const tol = 0.35;

  // 1) 水平方向相邻柱对
  const rows: PlanColumn[][] = [];
  for (const col of active) {
    const row = rows.find((r) => Math.abs(r[0]!.y - col.y) <= tol);
    if (row) row.push(col);
    else rows.push([col]);
  }
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    for (let i = 0; i < row.length - 1; i++) addPair(row[i]!, row[i + 1]!);
  }

  // 2) 竖直方向相邻柱对
  const colGroups: PlanColumn[][] = [];
  for (const col of active) {
    const grp = colGroups.find((g) => Math.abs(g[0]!.x - col.x) <= tol);
    if (grp) grp.push(col);
    else colGroups.push([col]);
  }
  for (const grp of colGroups) {
    grp.sort((a, b) => a.y - b.y);
    for (let i = 0; i < grp.length - 1; i++) addPair(grp[i]!, grp[i + 1]!);
  }

  // 3) 斜向/旋转体块边上的相邻柱对
  for (const poly of activePolys) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const edgeLen = Math.hypot(ex, ey);
      if (edgeLen < 0.8) continue;
      const eux = ex / edgeLen;
      const euy = ey / edgeLen;
      const onEdge: { col: PlanColumn; proj: number }[] = [];
      for (const col of active) {
        const d = pointToSegmentDist2D(col.x, col.y, a.x, a.y, b.x, b.y);
        if (d <= 0.45) {
          const proj = (col.x - a.x) * eux + (col.y - a.y) * euy;
          onEdge.push({ col, proj });
        }
      }
      onEdge.sort((p, q) => p.proj - q.proj);
      for (let k = 0; k < onEdge.length - 1; k++) addPair(onEdge[k]!.col, onEdge[k + 1]!.col);
    }
  }

  const wallHalfT = Math.max(0.08, wallThicknessMm / 2000);
  const floorWalls = walls.filter((w) => w.floor === floor);
  const bays: ColumnBay[] = [];

  for (const [id, [colA, colB]] of pairMap) {
    const dx = colB.x - colA.x;
    const dy = colB.y - colA.y;
    const centerSpan = Math.hypot(dx, dy);
    if (centerSpan < 0.8) continue;

    const midX = (colA.x + colB.x) / 2;
    const midY = (colA.y + colB.y) / 2;

    // 防止柱网跨过 L 形内庭或两个体块之间的街道留白
    if (activePolys.length > 0) {
      const aIn = activePolys.some((poly) => pointInPolygon2D(colA.x, colA.y, poly, 0.45));
      const bIn = activePolys.some((poly) => pointInPolygon2D(colB.x, colB.y, poly, 0.45));
      if (aIn && bIn) {
        const midIn = activePolys.some((poly) => pointInPolygon2D(midX, midY, poly, 0.45));
        if (!midIn) continue;
      }
    }

    const ux = dx / centerSpan;
    const uy = dy / centerSpan;
    const nx = -uy;
    const ny = ux;
    const trimA = rayDistanceToColumnFace(colA, ux, uy, wallHalfT);
    const trimB = rayDistanceToColumnFace(colB, -ux, -uy, wallHalfT);
    const clearSpan = centerSpan - trimA - trimB;
    if (clearSpan < 0.45) continue;

    const x1 = round2(colA.x + ux * trimA);
    const y1 = round2(colA.y + uy * trimA);
    const x2 = round2(colB.x - ux * trimB);
    const y2 = round2(colB.y - uy * trimB);

    const isExterior = activePolys.some((poly) => minDistToPolygonEdges(midX, midY, poly) <= 0.45);

    let existingWallId: string | null = null;
    const clearStartT = trimA;
    const clearEndT = centerSpan - trimB;
    for (const w of floorWalls) {
      const p1 = Math.abs((w.x1 - colA.x) * nx + (w.y1 - colA.y) * ny);
      const p2 = Math.abs((w.x2 - colA.x) * nx + (w.y2 - colA.y) * ny);
      if (p1 > 0.35 || p2 > 0.35) continue;
      const t1 = (w.x1 - colA.x) * ux + (w.y1 - colA.y) * uy;
      const t2 = (w.x2 - colA.x) * ux + (w.y2 - colA.y) * uy;
      const overlap = Math.min(Math.max(t1, t2), clearEndT) - Math.max(Math.min(t1, t2), clearStartT);
      if (overlap >= clearSpan * 0.5) {
        existingWallId = w.id;
        break;
      }
    }

    const orientation: ColumnBay['orientation'] =
      Math.abs(dy) <= 0.35 ? 'horizontal' : Math.abs(dx) <= 0.35 ? 'vertical' : 'angled';

    bays.push({
      id,
      colA,
      colB,
      centerX1: colA.x,
      centerY1: colA.y,
      centerX2: colB.x,
      centerY2: colB.y,
      x1,
      y1,
      x2,
      y2,
      centerSpanM: round2(centerSpan),
      clearSpanM: round2(clearSpan),
      existingWallId,
      isExterior,
      orientation,
    });
  }

  return bays;
}

/** 按屏幕容差查找距点击/悬停点最近的柱间净跨（略偏向空跨以便连续点放墙体）。 */
export function findNearestColumnBay(
  bays: readonly ColumnBay[],
  wx: number,
  wy: number,
  maxDistM: number,
): ColumnBay | null {
  let best: ColumnBay | null = null;
  let bestScore = Infinity;
  let bestDist = Infinity;
  for (const bay of bays) {
    const dist = pointToSegmentDist2D(wx, wy, bay.x1, bay.y1, bay.x2, bay.y2);
    if (dist > maxDistM) continue;
    const score = dist + (bay.existingWallId ? 0.12 : 0);
    if (score < bestScore || (Math.abs(score - bestScore) < 1e-4 && dist < bestDist)) {
      best = bay;
      bestScore = score;
      bestDist = dist;
    }
  }
  return best;
}

export interface WallBayOpeningPreview {
  wall: PlanWall;
  clearStart: number;
  clearEnd: number;
  clearSpanM: number;
  centerOffsetM: number;
  worldX: number;
  worldY: number;
  angleDeg: number;
  status: 'add' | 'replace' | 'remove' | 'too-narrow';
  existingOpening?: PlanOpening;
  candidateOpening?: PlanOpening;
  reason?: string;
}

/** 将门窗洞口的宽度、偏移、窗台高与洞高约束在宿主墙体有效范围内；传入 columns 时额外避开结构柱净距。 */
export function clampOpeningToWall(
  opening: PlanOpening,
  wall: PlanWall,
  columns?: PlanColumn[],
): PlanOpening {
  const len = Math.max(0.6, wallLengthM(wall));
  let spanStart = 0.08;
  let spanEnd = len - 0.08;

  if (columns && columns.length > 0) {
    const clearSpans = computeWallClearSpans(wall, columns, 0.15);
    const usable = clearSpans.filter(([s, e]) => e - s >= 0.4);
    const candidates = usable.length > 0 ? usable : clearSpans;
    if (candidates.length > 0) {
      let best = candidates[0]!;
      let bestDist = Infinity;
      for (const [s, e] of candidates) {
        const d = opening.offsetM < s ? s - opening.offsetM : opening.offsetM > e ? opening.offsetM - e : 0;
        if (d < bestDist || (d === bestDist && e - s > best[1] - best[0])) {
          best = [s, e];
          bestDist = d;
        }
      }
      spanStart = best[0];
      spanEnd = best[1];
    }
  }

  const availW = Math.max(0.4, round2(spanEnd - spanStart));
  const widthM = Math.max(0.4, Math.min(availW, round2(opening.widthM)));
  const half = widthM / 2;
  const minOff = spanStart + half;
  const maxOff = spanEnd - half;
  const offsetM =
    minOff <= maxOff
      ? round2(Math.max(minOff, Math.min(maxOff, opening.offsetM)))
      : round2((spanStart + spanEnd) / 2);

  const maxSill = Math.max(0, round2(wall.height - 0.35));
  const sillHeightM = Math.max(0, Math.min(maxSill, round2(opening.sillHeightM)));
  const maxH = Math.max(0.3, round2(wall.height - sillHeightM - 0.05));
  const heightM = Math.max(0.3, Math.min(maxH, round2(opening.heightM)));
  return { ...opening, widthM, offsetM, sillHeightM, heightM };
}

/** 将指定门窗精确对齐到所属柱间净跨的正中位置，并严格避开两端结构柱。 */
export function centerOpeningInClearSpan(
  opening: PlanOpening,
  wall: PlanWall,
  columns: PlanColumn[],
): PlanOpening {
  const clearSpans = computeWallClearSpans(wall, columns, 0.15);
  if (clearSpans.length === 0) return clampOpeningToWall(opening, wall, columns);
  let best = clearSpans[0]!;
  let bestDist = Infinity;
  for (const [s, e] of clearSpans) {
    const d = opening.offsetM < s ? s - opening.offsetM : opening.offsetM > e ? opening.offsetM - e : 0;
    if (d < bestDist) {
      best = [s, e];
      bestDist = d;
    }
  }
  const mid = round2((best[0] + best[1]) / 2);
  return clampOpeningToWall({ ...opening, offsetM: mid }, wall, columns);
}

/** 计算点击/悬停某段墙体时，对应的柱间单跨跨中放窗预览（确保绝不碰柱，同类型再点即移除）。 */
export function evaluateOpeningBayTarget(
  wall: PlanWall,
  columns: PlanColumn[],
  existingOpenings: PlanOpening[],
  clickOffsetM: number,
  kind: OpeningKind,
  openingIdSeed?: string,
): WallBayOpeningPreview | null {
  const len = wallLengthM(wall);
  if (len < 0.1) return null;
  const ux = (wall.x2 - wall.x1) / len;
  const uy = (wall.y2 - wall.y1) / len;
  const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
  const toWorld = (off: number) => ({
    worldX: round2(wall.x1 + ux * off),
    worldY: round2(wall.y1 + uy * off),
  });

  const clearSpans = computeWallClearSpans(wall, columns, 0.15);
  if (clearSpans.length === 0) {
    const mid = round2(len / 2);
    const { worldX, worldY } = toWorld(mid);
    return {
      wall,
      clearStart: 0,
      clearEnd: len,
      clearSpanM: 0,
      centerOffsetM: mid,
      worldX,
      worldY,
      angleDeg,
      status: 'too-narrow',
      reason: '该墙段被柱网占满，无法在不碰柱的前提下开洞',
    };
  }

  let best = clearSpans[0]!;
  let bestDist = Infinity;
  for (const [s, e] of clearSpans) {
    const d = clickOffsetM < s ? s - clickOffsetM : clickOffsetM > e ? clickOffsetM - e : 0;
    if (d < bestDist) {
      best = [s, e];
      bestDist = d;
    }
  }
  const [clearStart, clearEnd] = best;
  const clearSpanM = round2(clearEnd - clearStart);
  const centerOffsetM = round2((clearStart + clearEnd) / 2);
  const { worldX, worldY } = toWorld(centerOffsetM);

  const existing = existingOpenings.find(
    (o) => o.wallId === wall.id && o.offsetM >= clearStart - 0.15 && o.offsetM <= clearEnd + 0.15,
  );

  if (existing && existing.kind === kind) {
    return {
      wall,
      clearStart,
      clearEnd,
      clearSpanM,
      centerOffsetM,
      worldX,
      worldY,
      angleDeg,
      status: 'remove',
      existingOpening: existing,
    };
  }

  if (clearSpanM < 0.5) {
    return {
      wall,
      clearStart,
      clearEnd,
      clearSpanM,
      centerOffsetM,
      worldX,
      worldY,
      angleDeg,
      status: 'too-narrow',
      reason: `柱间净跨过窄（${clearSpanM}m），避免窗卡入柱体`,
    };
  }

  const meta = OPENING_KIND_META[kind];
  const maxW = Math.max(0.45, round2(clearSpanM - 0.1));
  const widthM = Math.max(0.45, Math.min(meta.defaultWidthM, maxW));
  const candidateOpening = clampOpeningToWall(
    {
      id: openingIdSeed ?? `op_${Date.now().toString(36)}_${existingOpenings.length + 1}`,
      wallId: wall.id,
      kind,
      offsetM: centerOffsetM,
      widthM,
      heightM: meta.defaultHeightM,
      sillHeightM: meta.defaultSillM,
      swingDir: existing?.swingDir ?? 1,
    },
    wall,
    columns,
  );

  return {
    wall,
    clearStart,
    clearEnd,
    clearSpanM,
    centerOffsetM: candidateOpening.offsetM,
    ...toWorld(candidateOpening.offsetM),
    angleDeg,
    status: existing ? 'replace' : 'add',
    existingOpening: existing,
    candidateOpening,
  };
}

/**
 * 为 3D 墙体 `ExtrudeGeometry` 清洗门窗开洞区间：
 * 1. 钳制在墙长与墙高内部（保留最小墙肋 0.05m）；
 * 2. 按起点排序并对重叠洞口自动留出 0.06m 最小窗间墙，避免相邻洞口相交导致三角化失败。
 */
export function sanitizeWallHoles(
  wallLen: number,
  wallHeight: number,
  openings: PlanOpening[],
): { s: number; e: number; y0: number; y1: number; op: PlanOpening }[] {
  if (wallLen < 0.3 || wallHeight < 0.3) return [];
  const raw: { s: number; e: number; y0: number; y1: number; op: PlanOpening }[] = [];
  for (const op of openings) {
    const s = Math.max(0.05, op.offsetM - op.widthM / 2);
    const e = Math.min(wallLen - 0.05, op.offsetM + op.widthM / 2);
    const y0 = Math.max(0, Math.min(wallHeight - 0.15, op.sillHeightM));
    const y1 = Math.max(y0 + 0.15, Math.min(wallHeight - 0.04, op.sillHeightM + op.heightM));
    if (e - s < 0.15 || y1 - y0 < 0.15) continue;
    raw.push({ s, e, y0, y1, op });
  }
  raw.sort((a, b) => a.s - b.s);

  const MIN_GAP = 0.06;
  const result: typeof raw = [];
  for (const item of raw) {
    const prev = result[result.length - 1];
    if (!prev) {
      result.push({ ...item });
      continue;
    }
    const minStart = prev.e + MIN_GAP;
    if (item.s < minStart) {
      if (item.e - minStart >= 0.15) {
        result.push({ ...item, s: minStart });
      }
    } else {
      result.push({ ...item });
    }
  }
  return result;
}

/** 判断楼梯间在当前楼层的 GB/T 50104 表达模式 */
export function evaluateStairFloorMode(
  stair: PlanStair,
  currentFloor: number,
): 'start' | 'middle' | 'top' | 'single' | 'hidden' {
  if (currentFloor < stair.startFloor || currentFloor > stair.endFloor) return 'hidden';
  if (stair.startFloor === stair.endFloor) return 'single';
  if (currentFloor === stair.startFloor) return 'start';
  if (currentFloor === stair.endFloor) return 'top';
  return 'middle';
}

/** 根据体块轮廓与 X/Y 柱网跨度自动生成规范建筑轴线与轴交点柱网（适配多边形与旋转角） */
export function generateAxesAndColumns(
  massing: Massing | null,
  gridX: number,
  gridY: number,
  maxFloor: number,
): { axes: AxisLine[]; columns: PlanColumn[] } {
  const gx = Math.max(3, Math.min(24, Number(gridX) || 8));
  const gy = Math.max(3, Math.min(24, Number(gridY) || 8));
  const blocks = massing?.blocks ?? [];
  const blockPolys = blocks.map((b) => getBlockFloorPolygonWorld(b, 0));

  let minX = 4;
  let maxX = 44;
  let minY = 4;
  let maxY = 32;
  if (blockPolys.length > 0) {
    const allPts = blockPolys.flat();
    if (allPts.length > 0) {
      minX = Math.min(...allPts.map((p) => p.x));
      maxX = Math.max(...allPts.map((p) => p.x));
      minY = Math.min(...allPts.map((p) => p.y));
      maxY = Math.max(...allPts.map((p) => p.y));
    }
  }

  const xCoords: number[] = [];
  for (let x = minX; x < maxX - 0.5; x += gx) {
    xCoords.push(Math.round(x * 100) / 100);
  }
  if (xCoords.length === 0 || maxX - xCoords[xCoords.length - 1]! > 1.2) {
    xCoords.push(Math.round(maxX * 100) / 100);
  }

  const yCoords: number[] = [];
  for (let y = minY; y < maxY - 0.5; y += gy) {
    yCoords.push(Math.round(y * 100) / 100);
  }
  if (yCoords.length === 0 || maxY - yCoords[yCoords.length - 1]! > 1.2) {
    yCoords.push(Math.round(maxY * 100) / 100);
  }

  const axes: AxisLine[] = [
    ...xCoords.map((coord, idx) => ({
      id: `ax_v_${idx + 1}`,
      label: formatVerticalAxisLabel(idx),
      orientation: 'vertical' as const,
      coord,
    })),
    ...yCoords.map((coord, idx) => ({
      id: `ax_h_${idx + 1}`,
      label: formatHorizontalAxisLabel(idx),
      orientation: 'horizontal' as const,
      coord,
    })),
  ];

  const columns: PlanColumn[] = [];
  let colIdx = 1;
  for (let xi = 0; xi < xCoords.length; xi++) {
    for (let yi = 0; yi < yCoords.length; yi++) {
      const x = xCoords[xi]!;
      const y = yCoords[yi]!;
      const matchingBlocks = blocks.filter((_, bIdx) =>
        pointInPolygon2D(x, y, blockPolys[bIdx]!, 0.35),
      );
      const inside = blockPolys.length === 0 || matchingBlocks.length > 0;
      if (!inside) continue;
      const colMaxFloor =
        matchingBlocks.length > 0
          ? Math.max(
              1,
              Math.min(
                Math.max(1, maxFloor),
                ...matchingBlocks.map((b) => Math.max(1, Math.round(Number(b.layers) || 1))),
              ),
            )
          : Math.max(1, maxFloor);
      // 取所有包含该柱点的体块中最高层数（避免阶梯体块矮裙房的黑柱悬空戳穿屋面）
      const resolvedEndFloor =
        matchingBlocks.length > 0
          ? Math.min(
              Math.max(1, maxFloor),
              Math.max(...matchingBlocks.map((b) => Math.max(1, Math.round(Number(b.layers) || 1)))),
            )
          : colMaxFloor;
      columns.push({
        id: `col_${colIdx++}`,
        x,
        y,
        axisRef: `${formatVerticalAxisLabel(xi)}-${formatHorizontalAxisLabel(yi)}`,
        shape: 'square',
        widthMm: 600,
        depthMm: 600,
        rotDeg: 0,
        startFloor: 1,
        endFloor: resolvedEndFloor,
      });
    }
  }

  // 逐体块补齐角柱与边柱：确保聚落/错位/L形/圆角/弧形体块每一面都有可点击的柱间墙跨
  // （对严格对齐全局柱网的矩形体块如 24×16 @ 8×8，1.2m 容差下新增 0 根柱，保持 100% 兼容）
  const maxEdgeSpan = Math.max(gx, gy) * 1.15;
  const subStep = Math.max(3, Math.min(gx, gy));
  for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
    const b = blocks[bIdx]!;
    const poly = blockPolys[bIdx]!;
    if (poly.length < 3) continue;
    const bEndFloor = Math.min(
      Math.max(1, maxFloor),
      Math.max(1, Math.round(Number(b.layers) || 1)),
    );
    const ensureCol = (px: number, py: number) => {
      const rx = round2(px);
      const ry = round2(py);
      const near = columns.find((c) => Math.hypot(c.x - rx, c.y - ry) <= 1.2);
      if (near) {
        if (bEndFloor > near.endFloor) near.endFloor = bEndFloor;
        return;
      }
      columns.push({
        id: `col_${colIdx++}`,
        x: rx,
        y: ry,
        shape: 'square',
        widthMm: 600,
        depthMm: 600,
        rotDeg: 0,
        startFloor: 1,
        endFloor: bEndFloor,
      });
    };

    for (const v of poly) ensureCol(v.x, v.y);
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i]!;
      const c = poly[(i + 1) % poly.length]!;
      const edgeLen = Math.hypot(c.x - a.x, c.y - a.y);
      if (edgeLen <= maxEdgeSpan) continue;
      const segs = Math.max(2, Math.ceil(edgeLen / subStep));
      for (let s = 1; s < segs; s += 1) {
        const t = s / segs;
        ensureCol(a.x + (c.x - a.x) * t, a.y + (c.y - a.y) * t);
      }
    }
  }

  return { axes, columns };
}

/** 按当前楼层的体块外轮廓一键生成外围承重墙；传入 columns 时自动按柱网分跨并去重重合边。 */
export function generateExteriorWallsFromMassing(
  massing: Massing | null,
  floor: number,
  floorHeight: number,
  existingCount = 0,
  columns?: PlanColumn[],
): PlanWall[] {
  const blocks = massing?.blocks ?? [];
  const walls: PlanWall[] = [];
  let seq = existingCount + 1;
  const ts = Date.now().toString(36);
  const h = Math.max(0.5, round2(floorHeight));
  const thicknessMm = 240;
  const wallHalfT = thicknessMm / 2000;
  const activeCols = columns
    ? columns.filter((c) => floor >= c.startFloor && floor <= c.endFloor)
    : [];

  const isDuplicateSeg = (x1: number, y1: number, x2: number, y2: number) =>
    walls.some(
      (w) =>
        (Math.hypot(w.x1 - x1, w.y1 - y1) <= 0.15 && Math.hypot(w.x2 - x2, w.y2 - y2) <= 0.15) ||
        (Math.hypot(w.x1 - x2, w.y1 - y2) <= 0.15 && Math.hypot(w.x2 - x1, w.y2 - y1) <= 0.15),
    );

  for (const b of blocks) {
    if (floor > b.layers) continue;
    const poly = getBlockFloorPolygonWorld(b, floor - 1);
    if (poly.length < 3) continue;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const c = poly[(i + 1) % poly.length]!;
      const ex = c.x - a.x;
      const ey = c.y - a.y;
      const edgeLen = Math.hypot(ex, ey);
      if (edgeLen < 0.4) continue;

      if (!columns) {
        walls.push({
          id: `wall_ext_${ts}_${seq++}`,
          floor,
          x1: round2(a.x),
          y1: round2(a.y),
          x2: round2(c.x),
          y2: round2(c.y),
          thicknessMm,
          height: h,
          kind: 'bearing',
        });
        continue;
      }

      const ux = ex / edgeLen;
      const uy = ey / edgeLen;
      const nx = -uy;
      const ny = ux;
      const blocked: [number, number][] = [];
      for (const col of activeCols) {
        const perp = Math.abs((col.x - a.x) * nx + (col.y - a.y) * ny);
        const { halfPerp } = columnExtentsOnAxis(col, ux, uy);
        if (perp > halfPerp + wallHalfT + 0.2) continue;
        const proj = (col.x - a.x) * ux + (col.y - a.y) * uy;
        const trimBack = rayDistanceToColumnFace(col, -ux, -uy, wallHalfT);
        const trimFwd = rayDistanceToColumnFace(col, ux, uy, wallHalfT);
        const s = proj - trimBack;
        const e = proj + trimFwd;
        if (e > 0 && s < edgeLen) blocked.push([s, e]);
      }

      const merged = mergeIntervals(blocked);
      let cursor = 0;
      const subSpans: [number, number][] = [];
      for (const [bs, be] of merged) {
        if (be <= cursor) continue;
        if (bs >= edgeLen) break;
        if (bs - cursor >= 0.5) subSpans.push([cursor, Math.min(bs, edgeLen)]);
        cursor = Math.max(cursor, be);
      }
      if (edgeLen - cursor >= 0.5) subSpans.push([cursor, edgeLen]);

      for (const [s0, s1] of subSpans) {
        const x1 = round2(a.x + ux * s0);
        const y1 = round2(a.y + uy * s0);
        const x2 = round2(a.x + ux * s1);
        const y2 = round2(a.y + uy * s1);
        if (Math.hypot(x2 - x1, y2 - y1) < 0.5) continue;
        if (isDuplicateSeg(x1, y1, x2, y2)) continue;
        walls.push({
          id: `wall_ext_${ts}_${seq++}`,
          floor,
          x1,
          y1,
          x2,
          y2,
          thicknessMm,
          height: h,
          kind: 'bearing',
        });
      }
    }
  }
  return walls;
}

/** 按当前楼层可见柱网一键生成双向结构主梁（沿 X/Y 轴连接相邻结构柱）。 */
export function generateBeamsFromColumns(
  columns: PlanColumn[],
  floor: number,
  existingCount = 0,
): PlanBeam[] {
  const active = columns.filter((c) => floor >= c.startFloor && floor <= c.endFloor);
  if (active.length < 2) return [];

  const beams: PlanBeam[] = [];
  let seq = existingCount + 1;
  const ts = Date.now().toString(36);
  const tol = 0.25;

  // 按 Y 分组生成水平主梁
  const rows: PlanColumn[][] = [];
  for (const col of active) {
    const row = rows.find((r) => Math.abs(r[0]!.y - col.y) <= tol);
    if (row) row.push(col);
    else rows.push([col]);
  }
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    for (let i = 0; i < row.length - 1; i++) {
      const a = row[i]!;
      const b = row[i + 1]!;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      if (dist < 0.5 || dist > 26) continue;
      beams.push({
        id: `beam_auto_${ts}_${seq++}`,
        floor,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        widthMm: 300,
        depthMm: 650,
        kind: 'primary',
        topOffsetM: 0,
      });
    }
  }

  // 按 X 分组生成纵向主梁
  const cols: PlanColumn[][] = [];
  for (const col of active) {
    const grp = cols.find((g) => Math.abs(g[0]!.x - col.x) <= tol);
    if (grp) grp.push(col);
    else cols.push([col]);
  }
  for (const grp of cols) {
    grp.sort((a, b) => a.y - b.y);
    for (let i = 0; i < grp.length - 1; i++) {
      const a = grp[i]!;
      const b = grp[i + 1]!;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      if (dist < 0.5 || dist > 26) continue;
      beams.push({
        id: `beam_auto_${ts}_${seq++}`,
        floor,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        widthMm: 300,
        depthMm: 650,
        kind: 'primary',
        topOffsetM: 0,
      });
    }
  }

  return beams;
}

/**
 * 一键生成整栋建筑基础围护与结构骨架：
 * - 每层按体块真实多边形与柱网自动切分为柱间净跨外围承重墙；
 * - 首层最宽柱间外墙居中开 1 扇双开主入口门；
 * - 其余净跨 >= 2.2m 的柱间外墙各在跨中布置 1 扇常规窗（严格避柱、绝不卡柱）；
 * - 按柱网自动生成每层结构主梁。
 */
export function generateFullBuildingShell(
  massing: Massing | null,
  levels: FloorLevelInfo[],
  columns: PlanColumn[],
): { walls: PlanWall[]; openings: PlanOpening[]; beams: PlanBeam[] } {
  const walls: PlanWall[] = [];
  const openings: PlanOpening[] = [];
  const beams: PlanBeam[] = [];
  const ts = Date.now().toString(36);
  let opSeq = 1;

  for (const lv of levels) {
    const floorWalls = generateExteriorWallsFromMassing(
      massing,
      lv.floor,
      lv.floorHeight,
      walls.length,
      columns,
    );
    walls.push(...floorWalls);

    // 挑选首层最宽柱间外墙居中设双开主入口门
    let entryWallId: string | null = null;
    if (lv.floor === 1 && floorWalls.length > 0) {
      let bestWall: PlanWall | null = null;
      let bestClear = 0;
      for (const w of floorWalls) {
        const spans = computeWallClearSpans(w, columns, 0.15);
        const maxSpan = spans.reduce((m, [s, e]) => Math.max(m, e - s), 0);
        if (maxSpan > bestClear) {
          bestClear = maxSpan;
          bestWall = w;
        }
      }
      if (bestWall && bestClear >= 2.2) {
        const door = createCenteredOpeningOnWall(bestWall, [], 'double-door', columns);
        if (door) {
          entryWallId = bestWall.id;
          openings.push({ ...door, id: `op_shell_${ts}_${opSeq++}` });
        }
      }
    }

    // 其余每段柱间外墙（净跨 >= 2.2m 且墙高 >= 2.6m）仅在单体跨中设 1 扇避柱常规窗
    for (const w of floorWalls) {
      if (w.id === entryWallId || w.height < 2.6) continue;
      const spans = computeWallClearSpans(w, columns, 0.15);
      const maxSpan = spans.reduce((m, [s, e]) => Math.max(m, e - s), 0);
      if (maxSpan < 2.2) continue;
      const win = createCenteredOpeningOnWall(w, [], 'window', columns);
      if (win) {
        openings.push({ ...win, id: `op_shell_${ts}_${opSeq++}` });
      }
    }

    beams.push(...generateBeamsFromColumns(columns, lv.floor, beams.length));
  }

  return { walls, openings, beams };
}

/** 将一段墙体从几何中点拆成两段独立墙体，并自动把宿主门窗按偏移归属重绑定。 */
export function splitWallAtMidpoint(
  wall: PlanWall,
  openings: PlanOpening[],
): { wallA: PlanWall; wallB: PlanWall; openings: PlanOpening[] } {
  const len = Math.max(0.2, wallLengthM(wall));
  const halfLen = len / 2;
  const mx = Math.round(((wall.x1 + wall.x2) / 2) * 100) / 100;
  const my = Math.round(((wall.y1 + wall.y2) / 2) * 100) / 100;
  const ts = Date.now().toString(36);

  const wallA: PlanWall = {
    ...wall,
    id: `${wall.id}_a_${ts}`,
    x2: mx,
    y2: my,
  };
  const wallB: PlanWall = {
    ...wall,
    id: `${wall.id}_b_${ts}`,
    x1: mx,
    y1: my,
  };

  const nextOpenings: PlanOpening[] = [];
  for (const op of openings) {
    if (op.wallId !== wall.id) {
      nextOpenings.push(op);
      continue;
    }
    if (op.offsetM < halfLen) {
      nextOpenings.push(clampOpeningToWall({ ...op, wallId: wallA.id }, wallA));
    } else {
      nextOpenings.push(
        clampOpeningToWall({ ...op, wallId: wallB.id, offsetM: op.offsetM - halfLen }, wallB),
      );
    }
  }

  return { wallA, wallB, openings: nextOpenings };
}

/** 在指定墙体的最宽空闲实墙段居中插入一扇指定类型的门/窗；传入 columns 时严格避开结构柱。 */
export function createCenteredOpeningOnWall(
  wall: PlanWall,
  existingOpenings: PlanOpening[],
  kind: OpeningKind,
  columns?: PlanColumn[],
): PlanOpening | null {
  const len = wallLengthM(wall);
  const meta = OPENING_KIND_META[kind];
  if (len < 0.7) return null;

  const baseSpans: [number, number][] =
    columns && columns.length > 0
      ? computeWallClearSpans(wall, columns, 0.15)
      : [[0.08, len - 0.08]];

  const occupied: [number, number][] = existingOpenings
    .filter((o) => o.wallId === wall.id)
    .map((o) => [Math.max(0, o.offsetM - o.widthM / 2), Math.min(len, o.offsetM + o.widthM / 2)]);
  occupied.sort((a, b) => a[0] - b[0]);

  const gaps: [number, number][] = [];
  for (const [spanStart, spanEnd] of baseSpans) {
    let cursor = spanStart;
    for (const [s, e] of occupied) {
      if (e + 0.08 <= cursor) continue;
      if (s - 0.08 >= spanEnd) break;
      if (s - 0.08 > cursor) gaps.push([cursor, Math.min(spanEnd, s - 0.08)]);
      cursor = Math.max(cursor, e + 0.08);
    }
    if (spanEnd > cursor) gaps.push([cursor, spanEnd]);
  }

  let bestGap: [number, number] | null = null;
  for (const g of gaps) {
    if (!bestGap || g[1] - g[0] > bestGap[1] - bestGap[0]) bestGap = g;
  }
  if (!bestGap || bestGap[1] - bestGap[0] < 0.55) return null;

  const availW = bestGap[1] - bestGap[0];
  const widthM = Math.max(0.5, Math.min(meta.defaultWidthM, round2(availW)));
  const offsetM = round2((bestGap[0] + bestGap[1]) / 2);

  return clampOpeningToWall(
    {
      id: `op_q_${Date.now().toString(36)}_${existingOpenings.length + 1}`,
      wallId: wall.id,
      kind,
      offsetM,
      widthM,
      heightM: meta.defaultHeightM,
      sillHeightM: meta.defaultSillM,
      swingDir: 1,
    },
    wall,
    columns,
  );
}

export interface FloorPlanStats {
  wallCount: number;
  wallTotalLengthM: number;
  wallElevationAreaSqm: number;
  openingCount: number;
  openingAreaSqm: number;
  wwrPct: number;
  columnCount: number;
  beamCount: number;
  roomCount: number;
  roomTotalAreaSqm: number;
  stairCount: number;
  slabVoidCount: number;
}

/** 汇总当前楼层的核心建筑指标（墙长、开洞面积、窗墙比 WWR、房间面积与构件数）。 */
export function computeFloorPlanStats(
  model: FloorPlanModel,
  currentFloor: number,
  levels: FloorLevelInfo[],
): FloorPlanStats {
  const floorWalls = model.walls.filter(
    (w) => evaluateWallCutStatus(w, currentFloor, model.cutOffsetM, levels) !== 'hidden',
  );
  const floorWallIds = new Set(floorWalls.map((w) => w.id));
  const wallTotalLengthM =
    Math.round(floorWalls.reduce((sum, w) => sum + wallLengthM(w), 0) * 100) / 100;
  const wallElevationAreaSqm =
    Math.round(floorWalls.reduce((sum, w) => sum + wallLengthM(w) * w.height, 0) * 10) / 10;

  const floorOpenings = (model.openings ?? []).filter((o) => floorWallIds.has(o.wallId));
  const openingAreaSqm =
    Math.round(floorOpenings.reduce((sum, o) => sum + o.widthM * o.heightM, 0) * 10) / 10;
  const wwrPct =
    wallElevationAreaSqm > 0
      ? Math.round((openingAreaSqm / wallElevationAreaSqm) * 1000) / 10
      : 0;

  const floorRooms = (model.rooms ?? []).filter((r) => evaluateRoomVisible(r, currentFloor));
  const roomTotalAreaSqm =
    Math.round(floorRooms.reduce((sum, r) => sum + roomAreaSqm(r), 0) * 10) / 10;

  return {
    wallCount: floorWalls.length,
    wallTotalLengthM,
    wallElevationAreaSqm,
    openingCount: floorOpenings.length,
    openingAreaSqm,
    wwrPct,
    columnCount: model.columns.filter(
      (c) => currentFloor >= c.startFloor && currentFloor <= c.endFloor,
    ).length,
    beamCount: (model.beams ?? []).filter((b) => evaluateBeamVisible(b, currentFloor)).length,
    roomCount: floorRooms.length,
    roomTotalAreaSqm,
    stairCount: model.stairs.filter(
      (s) => currentFloor >= s.startFloor && currentFloor <= s.endFloor,
    ).length,
    slabVoidCount: (model.slabVoids ?? []).filter((sv) =>
      evaluateSlabVoidVisible(sv, currentFloor),
    ).length,
  };
}

/** 初始化或从 project.site_data.floorPlan 恢复平面图参数模型 */
export function buildInitialFloorPlanModel(
  project: Project | undefined,
  massing: Massing | null,
  gridX: number,
  gridY: number,
): FloorPlanModel {
  const saved = project?.site_data?.floorPlan as Partial<FloorPlanModel> | undefined;
  if (
    saved &&
    saved.version === 1 &&
    Array.isArray(saved.walls) &&
    Array.isArray(saved.columns) &&
    Array.isArray(saved.stairs)
  ) {
    return {
      version: 1,
      cutOffsetM: Number(saved.cutOffsetM) || GB_DEFAULT_CUT_OFFSET_M,
      gridX: Number(saved.gridX) || Number(gridX) || 8,
      gridY: Number(saved.gridY) || Number(gridY) || 8,
      customLevels: Array.isArray(saved.customLevels) && saved.customLevels.length > 0 ? saved.customLevels : undefined,
      axes: Array.isArray(saved.axes) ? saved.axes : [],
      walls: saved.walls,
      openings: Array.isArray(saved.openings) ? saved.openings : [],
      columns: saved.columns,
      stairs: saved.stairs,
      beams: Array.isArray(saved.beams) ? saved.beams : [],
      slabVoids: Array.isArray(saved.slabVoids) ? saved.slabVoids : [],
      rooms: Array.isArray(saved.rooms) ? saved.rooms : [],
    };
  }

  const levels = deriveFloorLevels(massing);
  const maxFloor = levels.length;
  const { axes, columns } = generateAxesAndColumns(massing, gridX, gridY, maxFloor);

  // 自动放 1 个默认核心楼梯间（默认 1F → 顶层，落在最大体块中心附近）
  const primaryBlock =
    massing && massing.blocks.length > 0
      ? [...massing.blocks].sort((a, b) => b.mW * b.mD - a.mW * a.mD)[0]!
      : null;

  const stairs: PlanStair[] = [
    {
      id: 'stair_1',
      label: '1# 核心楼梯间',
      x: primaryBlock ? Math.round((primaryBlock.ox + primaryBlock.mW * 0.5) * 10) / 10 : 20,
      y: primaryBlock ? Math.round((primaryBlock.oy + primaryBlock.mD * 0.5) * 10) / 10 : 16,
      width: 3.6,
      depth: 6.6,
      rotDeg: 0,
      kind: 'double-flight',
      startFloor: 1,
      endFloor: maxFloor,
    },
  ];

  return {
    version: 1,
    cutOffsetM: GB_DEFAULT_CUT_OFFSET_M,
    gridX: Number(gridX) || 8,
    gridY: Number(gridY) || 8,
    axes,
    walls: [],
    openings: [],
    columns,
    stairs,
    beams: [],
    slabVoids: [],
    rooms: [],
  };
}

/** 计算体块+平面构件的画布边界（米） */
export function computePlanBounds(massing: Massing | null, model: FloorPlanModel) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const b of massing?.blocks ?? []) {
    const poly = getBlockFloorPolygonWorld(b, 0);
    for (const p of poly) {
      xs.push(p.x);
      ys.push(p.y);
    }
  }
  for (const a of model.axes) {
    if (a.orientation === 'vertical') xs.push(a.coord);
    else ys.push(a.coord);
  }
  for (const w of model.walls) {
    xs.push(w.x1, w.x2);
    ys.push(w.y1, w.y2);
  }
  for (const bm of model.beams ?? []) {
    xs.push(bm.x1, bm.x2);
    ys.push(bm.y1, bm.y2);
  }
  for (const sv of model.slabVoids ?? []) {
    xs.push(sv.x - sv.width / 2, sv.x + sv.width / 2);
    ys.push(sv.y - sv.depth / 2, sv.y + sv.depth / 2);
  }
  for (const rm of model.rooms ?? []) {
    xs.push(rm.x - rm.width / 2, rm.x + rm.width / 2);
    ys.push(rm.y - rm.depth / 2, rm.y + rm.depth / 2);
  }
  if (xs.length === 0 || ys.length === 0) {
    return { minX: 0, maxX: 50, minY: 0, maxY: 40, width: 50, height: 40 };
  }
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: Math.max(12, maxX - minX),
    height: Math.max(12, maxY - minY),
  };
}

/** 墙段 / 梁段长度（米） */
export function wallLengthM(wall: Pick<PlanWall, 'x1' | 'y1' | 'x2' | 'y2'>): number {
  return Math.round(Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) * 100) / 100;
}

/** 根据拖拽手柄（锚定对边/对角，支持任意旋转角）调整楼梯间宽高。 */
export function resizeStairFromHandle(
  orig: PlanStair,
  handle: StairResizeHandle,
  worldX: number,
  worldY: number,
  snapStep: number,
): PlanStair {
  const rad = ((Number(orig.rotDeg) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = worldX - orig.x;
  const dy = worldY - orig.y;
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;

  const step = snapStep > 0 ? snapStep : 0.05;
  const snapVal = (v: number) => Math.round(v / step) * step;
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

  if (orig.kind === 'spiral' || orig.kind === 'curved') {
    const rawDiam =
      handle === 'e' || handle === 'w'
        ? Math.abs(lx) * 2
        : handle === 'n' || handle === 's'
          ? Math.abs(ly) * 2
          : Math.hypot(lx, ly) * Math.SQRT2;
    const diam = round2(clamp(snapVal(rawDiam), 1.6, 12));
    return { ...orig, width: diam, depth: diam };
  }

  let left = -orig.width / 2;
  let right = orig.width / 2;
  let top = -orig.depth / 2;
  let bottom = orig.depth / 2;

  if (handle.includes('e')) {
    const w = clamp(snapVal(lx - left), 1.2, 16);
    right = left + w;
  }
  if (handle.includes('w')) {
    const w = clamp(snapVal(right - lx), 1.2, 16);
    left = right - w;
  }
  if (handle.includes('s')) {
    const d = clamp(snapVal(ly - top), 1.5, 24);
    bottom = top + d;
  }
  if (handle.includes('n')) {
    const d = clamp(snapVal(bottom - ly), 1.5, 24);
    top = bottom - d;
  }

  const localCx = (left + right) / 2;
  const localCy = (top + bottom) / 2;
  const nx = orig.x + localCx * cos - localCy * sin;
  const ny = orig.y + localCx * sin + localCy * cos;

  return {
    ...orig,
    x: round2(nx),
    y: round2(ny),
    width: round2(right - left),
    depth: round2(bottom - top),
  };
}

/**
 * 移动指定轴线到新坐标（必须从拖拽起点的 baseModel 快照计算，防止滑过他轴时误吞构件）。
 * linkStructure=true 时同步联动：轴上结构柱、梁端点、墙端点（含贴合柱面的柱间净跨墙）及门窗避柱居中。
 */
export function moveAxisInModel(
  baseModel: FloorPlanModel,
  axisId: string,
  nextCoord: number,
  linkStructure = true,
): FloorPlanModel {
  const target = baseModel.axes.find((a) => a.id === axisId);
  if (!target) return baseModel;
  const clampedCoord = round2(nextCoord);
  const delta = round2(clampedCoord - target.coord);
  if (Math.abs(delta) < 1e-4) return baseModel;

  const nextAxes = baseModel.axes.map((a) =>
    a.id === axisId ? { ...a, coord: clampedCoord } : a,
  );
  if (!linkStructure) {
    return { ...baseModel, axes: nextAxes };
  }

  const isVert = target.orientation === 'vertical';
  const origCoord = target.coord;
  const tol = 0.15;

  const linkedCols = baseModel.columns.filter((c) =>
    Math.abs((isVert ? c.x : c.y) - origCoord) <= tol,
  );
  const linkedColIds = new Set(linkedCols.map((c) => c.id));

  const nextColumns = baseModel.columns.map((c) => {
    if (!linkedColIds.has(c.id)) return c;
    return isVert ? { ...c, x: round2(c.x + delta) } : { ...c, y: round2(c.y + delta) };
  });

  const nextBeams = (baseModel.beams ?? []).map((bm) => {
    const move1 = Math.abs((isVert ? bm.x1 : bm.y1) - origCoord) <= tol;
    const move2 = Math.abs((isVert ? bm.x2 : bm.y2) - origCoord) <= tol;
    if (!move1 && !move2) return bm;
    return {
      ...bm,
      x1: move1 && isVert ? round2(bm.x1 + delta) : bm.x1,
      y1: move1 && !isVert ? round2(bm.y1 + delta) : bm.y1,
      x2: move2 && isVert ? round2(bm.x2 + delta) : bm.x2,
      y2: move2 && !isVert ? round2(bm.y2 + delta) : bm.y2,
    };
  });

  const endpointFollowsAxis = (px: number, py: number, wall: PlanWall): boolean => {
    if (Math.abs((isVert ? px : py) - origCoord) <= tol) return true;
    const wallHalfT = Math.max(0.08, wall.thicknessMm / 2000);
    for (const col of linkedCols) {
      if (wall.floor < col.startFloor || wall.floor > col.endFloor) continue;
      const ext = columnExtentsOnAxis(col, isVert ? 1 : 0, isVert ? 0 : 1);
      const dAlong = Math.abs((isVert ? px - col.x : py - col.y));
      const dPerp = Math.abs((isVert ? py - col.y : px - col.x));
      if (dAlong <= ext.halfAlong + tol && dPerp <= ext.halfPerp + wallHalfT + tol) {
        return true;
      }
    }
    return false;
  };

  const oldWallById = new Map(baseModel.walls.map((w) => [w.id, w]));
  const changedWallIds = new Set<string>();

  const nextWalls = baseModel.walls.map((w) => {
    const move1 = endpointFollowsAxis(w.x1, w.y1, w);
    const move2 = endpointFollowsAxis(w.x2, w.y2, w);
    if (!move1 && !move2) return w;
    changedWallIds.add(w.id);
    return {
      ...w,
      x1: move1 && isVert ? round2(w.x1 + delta) : w.x1,
      y1: move1 && !isVert ? round2(w.y1 + delta) : w.y1,
      x2: move2 && isVert ? round2(w.x2 + delta) : w.x2,
      y2: move2 && !isVert ? round2(w.y2 + delta) : w.y2,
    };
  });

  const nextWallById = new Map(nextWalls.map((w) => [w.id, w]));

  const nextOpenings = (baseModel.openings ?? []).map((op) => {
    if (!changedWallIds.has(op.wallId)) return op;
    const oldWall = oldWallById.get(op.wallId);
    const nextWall = nextWallById.get(op.wallId);
    if (!oldWall || !nextWall) return op;
    const oldSpans = computeWallClearSpans(oldWall, baseModel.columns, 0.15);
    const wasCentered = oldSpans.some(([s, e]) => Math.abs(op.offsetM - (s + e) / 2) <= 0.18);
    return wasCentered
      ? centerOpeningInClearSpan(op, nextWall, nextColumns)
      : clampOpeningToWall(op, nextWall, nextColumns);
  });

  return {
    ...baseModel,
    axes: nextAxes,
    columns: nextColumns,
    beams: nextBeams,
    walls: nextWalls,
    openings: nextOpenings,
  };
}

/** 从选中轴线平行偏移生成一条新轴线；linkColumns=true 时同步在垂直轴交点复制柱网。 */
export function addParallelAxisToModel(
  model: FloorPlanModel,
  sourceAxisId: string,
  offsetM = 4,
  linkColumns = true,
): { model: FloorPlanModel; axis: AxisLine } {
  const src = model.axes.find((a) => a.id === sourceAxisId);
  if (!src) {
    const fallback: AxisLine = {
      id: `ax_v_${Date.now().toString(36)}`,
      label: formatVerticalAxisLabel(model.axes.filter((a) => a.orientation === 'vertical').length),
      orientation: 'vertical',
      coord: 0,
    };
    return { model: { ...model, axes: [...model.axes, fallback] }, axis: fallback };
  }

  const isVert = src.orientation === 'vertical';
  const sameAxes = model.axes.filter((a) => a.orientation === src.orientation);
  const newCoord = round2(src.coord + offsetM);
  const ts = Date.now().toString(36);
  const newAxis: AxisLine = {
    id: `ax_${isVert ? 'v' : 'h'}_${ts}_${sameAxes.length + 1}`,
    label: isVert
      ? formatVerticalAxisLabel(sameAxes.length)
      : formatHorizontalAxisLabel(sameAxes.length),
    orientation: src.orientation,
    coord: newCoord,
  };

  let nextColumns = model.columns;
  if (linkColumns) {
    const perpAxes = model.axes.filter((a) => a.orientation !== src.orientation);
    const added: PlanColumn[] = [];
    let seq = model.columns.length + 1;
    for (const pAxis of perpAxes) {
      const srcCol = model.columns.find((c) => {
        const along = isVert ? c.x : c.y;
        const perp = isVert ? c.y : c.x;
        return Math.abs(along - src.coord) <= 0.15 && Math.abs(perp - pAxis.coord) <= 0.15;
      });
      if (!srcCol) continue;
      const cx = isVert ? newCoord : pAxis.coord;
      const cy = isVert ? pAxis.coord : newCoord;
      const exists = model.columns.some(
        (c) => Math.abs(c.x - cx) <= 0.25 && Math.abs(c.y - cy) <= 0.25,
      );
      if (exists) continue;
      added.push({
        ...srcCol,
        id: `col_ax_${ts}_${seq++}`,
        x: round2(cx),
        y: round2(cy),
        axisRef: isVert ? `${newAxis.label}-${pAxis.label}` : `${pAxis.label}-${newAxis.label}`,
      });
    }
    if (added.length > 0) nextColumns = [...model.columns, ...added];
  }

  return {
    model: {
      ...model,
      axes: [...model.axes, newAxis],
      columns: nextColumns,
    },
    axis: newAxis,
  };
}

/** 按坐标升序重排全部纵/横轴号（GB/T 50104，字母跳过 I/O/Z），并刷新柱子 axisRef。 */
export function relabelAxesByCoord(model: FloorPlanModel): FloorPlanModel {
  const vSorted = model.axes
    .filter((a) => a.orientation === 'vertical')
    .sort((a, b) => a.coord - b.coord)
    .map((a, idx) => ({ ...a, label: formatVerticalAxisLabel(idx) }));
  const hSorted = model.axes
    .filter((a) => a.orientation === 'horizontal')
    .sort((a, b) => a.coord - b.coord)
    .map((a, idx) => ({ ...a, label: formatHorizontalAxisLabel(idx) }));

  const byId = new Map<string, AxisLine>([...vSorted, ...hSorted].map((a) => [a.id, a]));
  const nextAxes = model.axes.map((a) => byId.get(a.id) ?? a);

  const nextColumns = model.columns.map((c) => {
    const vHit = vSorted.find((a) => Math.abs(a.coord - c.x) <= 0.15);
    const hHit = hSorted.find((a) => Math.abs(a.coord - c.y) <= 0.15);
    if (vHit && hHit) {
      return { ...c, axisRef: `${vHit.label}-${hHit.label}` };
    }
    return c;
  });

  return { ...model, axes: nextAxes, columns: nextColumns };
}
