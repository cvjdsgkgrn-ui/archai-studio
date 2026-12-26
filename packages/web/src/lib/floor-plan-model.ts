import type { Massing, MassingBlock, Project } from './types.js';

export type WallKind = 'bearing' | 'partition' | 'shear' | 'glass' | 'dwarf';
export type ColumnShape = 'square' | 'round' | 'l-shape' | 't-shape' | 'slanted' | 'tie';
export type StairKind = 'double-flight' | 'scissor' | 'spiral';
export type OpeningKind = 'door' | 'double-door' | 'sliding-door' | 'window' | 'french-window';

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
  rotDeg: number; // 0 | 90 | 180 | 270
  kind: StairKind;
  startFloor: number; // default 1
  endFloor: number; // default maxFloor
}

export interface FloorPlanModel {
  version: 1;
  /** GB/T 50104 水平剖切高度：本层楼面标高向上偏移（米），默认 1.2m */
  cutOffsetM: number;
  gridX: number;
  gridY: number;
  axes: AxisLine[];
  walls: PlanWall[];
  openings: PlanOpening[];
  columns: PlanColumn[];
  stairs: PlanStair[];
}

export const WALL_KIND_META: Record<
  WallKind,
  { label: string; defaultThicknessMm: number; color: string; stroke: string }
> = {
  bearing: { label: '承重墙', defaultThicknessMm: 240, color: '#334155', stroke: '#0f172a' },
  shear: { label: '剪力墙', defaultThicknessMm: 300, color: '#1e293b', stroke: '#020617' },
  partition: { label: '内隔墙', defaultThicknessMm: 120, color: '#64748b', stroke: '#334155' },
  glass: { label: '玻璃幕墙', defaultThicknessMm: 150, color: '#38bdf8', stroke: '#0284c7' },
  dwarf: { label: '矮墙 / 护栏', defaultThicknessMm: 180, color: '#94a3b8', stroke: '#475569' },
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

/** 将门窗洞口的宽度、偏移、窗台高与洞高约束在宿主墙体有效范围内，防止越界。 */
export function clampOpeningToWall(opening: PlanOpening, wall: PlanWall): PlanOpening {
  const len = Math.max(0.6, wallLengthM(wall));
  const maxW = Math.max(0.4, Math.round((len - 0.16) * 100) / 100);
  const widthM = Math.max(0.4, Math.min(maxW, Math.round(opening.widthM * 100) / 100));
  const half = widthM / 2;
  const offsetM =
    Math.round(Math.max(half + 0.08, Math.min(len - half - 0.08, opening.offsetM)) * 100) / 100;
  const maxSill = Math.max(0, Math.round((wall.height - 0.35) * 100) / 100);
  const sillHeightM = Math.max(0, Math.min(maxSill, Math.round(opening.sillHeightM * 100) / 100));
  const maxH = Math.max(0.3, Math.round((wall.height - sillHeightM - 0.05) * 100) / 100);
  const heightM = Math.max(0.3, Math.min(maxH, Math.round(opening.heightM * 100) / 100));
  return { ...opening, widthM, offsetM, sillHeightM, heightM };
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

function pointInBlock(x: number, y: number, block: MassingBlock, tol = 0.25): boolean {
  return (
    x >= block.ox - tol &&
    x <= block.ox + block.mW + tol &&
    y >= block.oy - tol &&
    y <= block.oy + block.mD + tol
  );
}

/** 根据体块轮廓与 X/Y 柱网跨度自动生成规范建筑轴线与轴交点柱网 */
export function generateAxesAndColumns(
  massing: Massing | null,
  gridX: number,
  gridY: number,
  maxFloor: number,
): { axes: AxisLine[]; columns: PlanColumn[] } {
  const gx = Math.max(3, Math.min(24, Number(gridX) || 8));
  const gy = Math.max(3, Math.min(24, Number(gridY) || 8));
  const blocks = massing?.blocks ?? [];

  let minX = 4;
  let maxX = 44;
  let minY = 4;
  let maxY = 32;
  if (blocks.length > 0) {
    minX = Math.min(...blocks.map((b) => b.ox));
    maxX = Math.max(...blocks.map((b) => b.ox + b.mW));
    minY = Math.min(...blocks.map((b) => b.oy));
    maxY = Math.max(...blocks.map((b) => b.oy + b.mD));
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
      const inside =
        blocks.length === 0 || blocks.some((b) => pointInBlock(x, y, b, 0.35));
      if (!inside) continue;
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
        endFloor: Math.max(1, maxFloor),
      });
    }
  }

  return { axes, columns };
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
      axes: Array.isArray(saved.axes) ? saved.axes : [],
      walls: saved.walls,
      openings: Array.isArray(saved.openings) ? saved.openings : [],
      columns: saved.columns,
      stairs: saved.stairs,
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
  };
}

/** 计算体块+平面构件的画布边界（米） */
export function computePlanBounds(massing: Massing | null, model: FloorPlanModel) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const b of massing?.blocks ?? []) {
    xs.push(b.ox, b.ox + b.mW);
    ys.push(b.oy, b.oy + b.mD);
  }
  for (const a of model.axes) {
    if (a.orientation === 'vertical') xs.push(a.coord);
    else ys.push(a.coord);
  }
  for (const w of model.walls) {
    xs.push(w.x1, w.x2);
    ys.push(w.y1, w.y2);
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

/** 墙段长度（米） */
export function wallLengthM(wall: Pick<PlanWall, 'x1' | 'y1' | 'x2' | 'y2'>): number {
  return Math.round(Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) * 100) / 100;
}
