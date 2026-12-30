import { describe, expect, it } from 'vitest';
import {
  GB_DEFAULT_CUT_OFFSET_M,
  addParallelAxisToModel,
  buildInitialFloorPlanModel,
  clampOpeningToWall,
  computeColumnBays,
  computeCutElevation,
  computeWallClearSpans,
  centerOpeningInClearSpan,
  deriveFloorLevels,
  evaluateOpeningBayTarget,
  evaluateOpeningCutStatus,
  evaluateStairFloorMode,
  evaluateWallCutStatus,
  findNearestColumnBay,
  formatHorizontalAxisLabel,
  formatVerticalAxisLabel,
  generateAxesAndColumns,
  generateExteriorWallsFromMassing,
  generateFullBuildingShell,
  getStairCornersWorld,
  moveAxisInModel,
  projectPointOntoWall,
  relabelAxesByCoord,
  resizeStairFromHandle,
  sanitizeWallHoles,
  splitWallByCutOpenings,
  wallLengthM,
  type PlanOpening,
  type PlanStair,
  type PlanWall,
} from './floor-plan-model.js';
import type { Massing } from './types.js';

const sampleMassing: Massing = {
  id: 1,
  project_id: 1,
  zoning_id: 1,
  name: '文化馆草模',
  blocks: [
    {
      id: 'b1',
      label: '主展厅',
      mW: 24,
      mD: 16,
      ox: 0,
      oy: 0,
      layers: 3,
      floorH: 4.2,
      heights: [4.5, 4.2, 4.2],
      mH: 12.9,
      baseElev: 0,
      color: '#cbd8ec',
      note: '',
    },
  ],
  levels: [],
  rules: {},
  total_floor_area: 1152,
  created_at: '2026-12-26T00:00:00Z',
};

describe('floor-plan-model', () => {
  it('按 GB/T 50104 规范推导楼层标高与 +1.2m 默认水平剖切高度', () => {
    const levels = deriveFloorLevels(sampleMassing);
    expect(levels).toHaveLength(3);
    expect(levels[0]).toEqual({ floor: 1, label: '1F', elev: 0, floorHeight: 4.5 });
    expect(levels[1]).toEqual({ floor: 2, label: '2F', elev: 4.5, floorHeight: 4.2 });
    expect(computeCutElevation(levels[0]!, GB_DEFAULT_CUT_OFFSET_M)).toBe(1.2);
    expect(computeCutElevation(levels[1]!, GB_DEFAULT_CUT_OFFSET_M)).toBe(5.7);
  });

  it('按 GB/T 50104 生成轴号（字母轴自动跳过 I、O、Z）并在体块内落位柱网', () => {
    expect(formatVerticalAxisLabel(0)).toBe('①');
    expect(formatHorizontalAxisLabel(8)).toBe('J'); // 跳过 I
    expect(formatHorizontalAxisLabel(13)).toBe('P'); // 跳过 O

    const { axes, columns } = generateAxesAndColumns(sampleMassing, 8, 8, 3);
    const vAxes = axes.filter((a) => a.orientation === 'vertical');
    const hAxes = axes.filter((a) => a.orientation === 'horizontal');
    // 24m / 8m -> 0, 8, 16, 24 (4 条轴线)；16m / 8m -> 0, 8, 16 (3 条轴线)
    expect(vAxes).toHaveLength(4);
    expect(hAxes).toHaveLength(3);
    expect(columns).toHaveLength(12);
    expect(columns[0]?.axisRef).toBe('①-A');
  });

  it('墙体高度联动剖切面：高于剖切面为 cut，低于剖切面的矮墙为 below-cut，跨层高墙可被上层剖切', () => {
    const levels = deriveFloorLevels(sampleMassing);
    const dwarfWall: PlanWall = {
      id: 'w1',
      floor: 1,
      x1: 0,
      y1: 0,
      x2: 6,
      y2: 0,
      thicknessMm: 180,
      height: 1.0,
      kind: 'dwarf',
    };
    const doubleHeightWall: PlanWall = {
      id: 'w2',
      floor: 1,
      x1: 0,
      y1: 4,
      x2: 6,
      y2: 4,
      thicknessMm: 240,
      height: 8.4,
      kind: 'bearing',
    };

    expect(evaluateWallCutStatus(dwarfWall, 1, 1.2, levels)).toBe('below-cut');
    expect(evaluateWallCutStatus(dwarfWall, 1, 0.9, levels)).toBe('cut');
    expect(evaluateWallCutStatus(doubleHeightWall, 1, 1.2, levels)).toBe('cut');
    expect(evaluateWallCutStatus(doubleHeightWall, 2, 1.2, levels)).toBe('cut');
    expect(evaluateWallCutStatus(doubleHeightWall, 3, 1.2, levels)).toBe('hidden');
  });

  it('楼梯间默认 1F 到顶层，缩选楼层后能正确输出首层/中间层/顶层/隐藏状态', () => {
    const model = buildInitialFloorPlanModel(undefined, sampleMassing, 8, 8);
    expect(model.stairs[0]?.startFloor).toBe(1);
    expect(model.stairs[0]?.endFloor).toBe(3);

    const partialStair: PlanStair = { ...model.stairs[0]!, startFloor: 1, endFloor: 2 };
    expect(evaluateStairFloorMode(partialStair, 1)).toBe('start');
    expect(evaluateStairFloorMode(partialStair, 2)).toBe('top');
    expect(evaluateStairFloorMode(partialStair, 3)).toBe('hidden');
  });

  it('门窗开洞自动打断被剖切墙体，高窗（窗台高于剖切面）保持实墙并标记为 above-cut', () => {
    const levels = deriveFloorLevels(sampleMassing);
    const wall: PlanWall = {
      id: 'w_host',
      floor: 1,
      x1: 0,
      y1: 0,
      x2: 10,
      y2: 0,
      thicknessMm: 240,
      height: 4.2,
      kind: 'bearing',
    };
    const door: PlanOpening = {
      id: 'op_door',
      wallId: 'w_host',
      kind: 'door',
      offsetM: 3,
      widthM: 1.0,
      heightM: 2.1,
      sillHeightM: 0,
      swingDir: 1,
    };
    const highWindow: PlanOpening = {
      id: 'op_high',
      wallId: 'w_host',
      kind: 'window',
      offsetM: 7,
      widthM: 1.8,
      heightM: 0.9,
      sillHeightM: 2.0,
      swingDir: 1,
    };

    expect(evaluateOpeningCutStatus(door, wall, 1, 1.2, levels)).toBe('cut');
    expect(evaluateOpeningCutStatus(highWindow, wall, 1, 1.2, levels)).toBe('above-cut');

    // 在 +1.2m 剖切时，只有门打断墙线（分成 [0, 2.5] 与 [3.5, 10] 两段），高窗不打断
    const segs = splitWallByCutOpenings(wall, [door, highWindow], 1, 1.2, levels);
    expect(segs).toHaveLength(2);
    expect(segs[0]?.x2).toBeCloseTo(2.5, 2);
    expect(segs[1]?.x1).toBeCloseTo(3.5, 2);

    // 投影吸附验证
    const proj = projectPointOntoWall(4.2, 0.3, wall);
    expect(proj.dist).toBeCloseTo(0.3, 2);
    expect(proj.offsetM).toBeCloseTo(4.2, 2);
  });

  it('clampOpeningToWall 与 sanitizeWallHoles 自动约束越界门窗并隔离重叠洞口，防止 3D ExtrudeGeometry 退化', () => {
    const shortWall: PlanWall = {
      id: 'w_short',
      floor: 1,
      x1: 0,
      y1: 0,
      x2: 4,
      y2: 0,
      thicknessMm: 240,
      height: 2.6,
      kind: 'bearing',
    };
    const oversized: PlanOpening = {
      id: 'op_big',
      wallId: 'w_short',
      kind: 'window',
      offsetM: 0.1,
      widthM: 6,
      heightM: 3.5,
      sillHeightM: 0.9,
      swingDir: 1,
    };
    const clamped = clampOpeningToWall(oversized, shortWall);
    expect(clamped.widthM).toBeLessThanOrEqual(3.85);
    expect(clamped.offsetM - clamped.widthM / 2).toBeGreaterThanOrEqual(0.05);
    expect(clamped.offsetM + clamped.widthM / 2).toBeLessThanOrEqual(3.95);
    expect(clamped.sillHeightM + clamped.heightM).toBeLessThanOrEqual(shortWall.height);

    // 两个重叠洞口经过 sanitizeWallHoles 后必须保持 >= 0.06m 墙垛间距且不越界
    const overlapping: PlanOpening[] = [
      {
        id: 'op1',
        wallId: 'w_short',
        kind: 'door',
        offsetM: 1.5,
        widthM: 1.4,
        heightM: 2.1,
        sillHeightM: 0,
        swingDir: 1,
      },
      {
        id: 'op2',
        wallId: 'w_short',
        kind: 'window',
        offsetM: 2.0,
        widthM: 1.4,
        heightM: 1.4,
        sillHeightM: 0.9,
        swingDir: 1,
      },
    ];
    const holes = sanitizeWallHoles(4, 2.6, overlapping);
    expect(holes).toHaveLength(2);
    expect(holes[0]!.s).toBeGreaterThanOrEqual(0.05);
    expect(holes[1]!.s - holes[0]!.e).toBeGreaterThanOrEqual(0.059);
    expect(holes[1]!.e).toBeLessThanOrEqual(3.95);
  });

  it('支持自定义楼层标高联动重算、一键生成体块外墙与柱网主梁、楼板洞口世界角点', async () => {
    const mod = await import('./floor-plan-model.js');
    const custom = mod.resolveFloorLevels(sampleMassing, [
      { floor: 1, label: '1F', elev: 0.45, floorHeight: 5.0 },
      { floor: 2, label: '2F', elev: 0, floorHeight: 4.0 },
    ]);
    expect(custom[0]).toEqual({ floor: 1, label: '1F', elev: 0.45, floorHeight: 5.0 });
    expect(custom[1]).toEqual({ floor: 2, label: '2F', elev: 5.45, floorHeight: 4.0 });

    const extWalls = mod.generateExteriorWallsFromMassing(sampleMassing, 1, 4.5);
    expect(extWalls).toHaveLength(4);
    expect(extWalls[0]?.height).toBe(4.5);

    const { columns } = generateAxesAndColumns(sampleMassing, 8, 8, 3);
    const beams = mod.generateBeamsFromColumns(columns, 1);
    expect(beams.length).toBeGreaterThan(0);
    expect(beams[0]?.kind).toBe('primary');

    const corners = mod.getSlabVoidCornersWorld({
      id: 'v1',
      label: '中庭挑空',
      x: 10,
      y: 8,
      width: 6,
      depth: 4,
      rotDeg: 0,
      startFloor: 2,
      endFloor: 3,
      hasRailing: true,
    });
    expect(corners).toHaveLength(4);
    expect(corners[0]).toEqual({ x: 7, y: 6 });
    expect(corners[2]).toEqual({ x: 13, y: 10 });
  });

  it('支持旋转体块落柱、轴线尺寸链、多级磁吸优先级、楼梯井轮廓与房间面积判定', async () => {
    const mod = await import('./floor-plan-model.js');
    const rotatedMassing: Massing = {
      ...sampleMassing,
      blocks: [{ ...sampleMassing.blocks[0]!, ox: 0, oy: 0, mW: 20, mD: 12, rotDeg: 45 }],
    };
    const { axes, columns } = generateAxesAndColumns(rotatedMassing, 6, 6, 2);
    expect(axes.length).toBeGreaterThanOrEqual(6);
    const poly = mod.getBlockFloorPolygonWorld(rotatedMassing.blocks[0]!, 0);
    // 所有柱子必须落在旋转后的真实多边形内（容差 0.36m）
    for (const col of columns) {
      expect(mod.pointInPolygon2D(col.x, col.y, poly, 0.36)).toBe(true);
    }

    // 轴线尺寸链（24m / 8m -> 3 跨 8000mm，总长 24000mm）
    const { axes: rectAxes } = generateAxesAndColumns(sampleMassing, 8, 8, 2);
    const dims = mod.computeAxisDimensions(rectAxes);
    expect(dims.vertical.spans.map((s) => s.lengthMm)).toEqual([8000, 8000, 8000]);
    expect(dims.vertical.total?.lengthMm).toBe(24000);
    expect(dims.horizontal.spans.map((s) => s.lengthMm)).toEqual([8000, 8000]);
    expect(dims.horizontal.total?.lengthMm).toBe(16000);

    // 磁吸优先级：endpoint > column > axis > midpoint > wall-line
    const hostWall: PlanWall = {
      id: 'w_snap',
      floor: 1,
      x1: 0,
      y1: 0,
      x2: 10,
      y2: 0,
      thicknessMm: 240,
      height: 4,
      kind: 'bearing',
    };
    const colAtOrigin = {
      id: 'c_snap',
      x: 0,
      y: 0,
      shape: 'square' as const,
      widthMm: 600,
      depthMm: 600,
      rotDeg: 0,
      startFloor: 1,
      endFloor: 2,
    };
    const hitEp = mod.findBestPlanSnap(0.1, 0.1, {
      walls: [hostWall],
      beams: [],
      columns: [colAtOrigin],
      axes: rectAxes,
      currentFloor: 1,
      tolerance: 0.6,
    });
    expect(hitEp?.kind).toBe('endpoint');

    const hitMid = mod.findBestPlanSnap(5.05, 0.1, {
      walls: [hostWall],
      beams: [],
      columns: [],
      axes: [],
      currentFloor: 1,
      tolerance: 0.6,
    });
    expect(hitMid?.kind).toBe('midpoint');

    const hitWallLine = mod.findBestPlanSnap(3.2, 0.2, {
      walls: [hostWall],
      beams: [],
      columns: [],
      axes: [],
      currentFloor: 1,
      tolerance: 0.6,
    });
    expect(hitWallLine?.kind).toBe('wall-line');
    expect(hitWallLine?.x).toBeCloseTo(3.2, 1);
    expect(hitWallLine?.y).toBeCloseTo(0, 1);

    // 楼梯井多边形 & 重叠判定
    const spiralPts = mod.getStairCornersWorld({
      id: 'st_sp',
      label: '旋梯',
      x: 10,
      y: 10,
      width: 4,
      depth: 4,
      rotDeg: 0,
      kind: 'spiral',
      startFloor: 1,
      endFloor: 2,
    });
    expect(spiralPts).toHaveLength(16);
    const rectA = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ];
    const rectB = [
      { x: 3, y: 3 },
      { x: 7, y: 3 },
      { x: 7, y: 7 },
      { x: 3, y: 7 },
    ];
    const rectC = [
      { x: 10, y: 10 },
      { x: 14, y: 10 },
      { x: 14, y: 14 },
      { x: 10, y: 14 },
    ];
    expect(mod.polygonsOverlap2D(rectA, rectB)).toBe(true);
    expect(mod.polygonsOverlap2D(rectA, rectC)).toBe(false);

    // 房间面积与可见性
    const room = { id: 'r1', floor: 1, name: '主展厅', x: 8, y: 6, width: 6.5, depth: 4.2 };
    expect(mod.roomAreaSqm(room)).toBe(27.3);
    expect(mod.evaluateRoomVisible(room, 1)).toBe(true);
    expect(mod.evaluateRoomVisible(room, 2)).toBe(false);
  });

  it('阶梯体块柱高自动匹配所在最高体块，支持一键全楼建模、中点拆墙、居中开洞与本层指标统计', async () => {
    const mod = await import('./floor-plan-model.js');
    const steppedMassing: Massing = {
      ...sampleMassing,
      blocks: [
        { ...sampleMassing.blocks[0]!, id: 'low', label: '裙房', ox: 0, oy: 0, mW: 16, mD: 12, layers: 1, heights: [4.2], mH: 4.2 },
        { ...sampleMassing.blocks[0]!, id: 'high', label: '主楼', ox: 16, oy: 0, mW: 16, mD: 12, layers: 3, heights: [4.2, 3.6, 3.6], mH: 11.4 },
      ],
    };
    const levels = deriveFloorLevels(steppedMassing);
    const { columns } = generateAxesAndColumns(steppedMassing, 8, 6, levels.length);
    const lowCol = columns.find((c) => c.x === 0 && c.y === 0);
    const highCol = columns.find((c) => c.x === 32 && c.y === 0);
    expect(lowCol?.endFloor).toBe(1);
    expect(highCol?.endFloor).toBe(3);

    const shell = mod.generateFullBuildingShell(steppedMassing, levels, columns);
    expect(shell.walls.length).toBeGreaterThanOrEqual(8);
    expect(shell.openings.some((o) => o.kind === 'double-door')).toBe(true);
    expect(shell.openings.some((o) => o.kind === 'window')).toBe(true);
    expect(shell.beams.length).toBeGreaterThan(0);

    // 墙体中点拆分与门窗重绑定
    const hostWall: PlanWall = {
      id: 'w_split',
      floor: 1,
      x1: 0,
      y1: 0,
      x2: 12,
      y2: 0,
      thicknessMm: 240,
      height: 4.2,
      kind: 'bearing',
    };
    const leftOp: PlanOpening = {
      id: 'op_l',
      wallId: 'w_split',
      kind: 'door',
      offsetM: 3,
      widthM: 1,
      heightM: 2.1,
      sillHeightM: 0,
      swingDir: 1,
    };
    const rightOp: PlanOpening = {
      id: 'op_r',
      wallId: 'w_split',
      kind: 'window',
      offsetM: 9,
      widthM: 1.8,
      heightM: 1.5,
      sillHeightM: 0.9,
      swingDir: 1,
    };
    const splitRes = mod.splitWallAtMidpoint(hostWall, [leftOp, rightOp]);
    expect(splitRes.wallA.x2).toBe(6);
    expect(splitRes.wallB.x1).toBe(6);
    expect(splitRes.openings.find((o) => o.id === 'op_l')?.wallId).toBe(splitRes.wallA.id);
    expect(splitRes.openings.find((o) => o.id === 'op_r')?.wallId).toBe(splitRes.wallB.id);
    expect(splitRes.openings.find((o) => o.id === 'op_r')?.offsetM).toBeCloseTo(3, 1);

    // 空闲墙段居中开洞
    const centered = mod.createCenteredOpeningOnWall(splitRes.wallB, splitRes.openings, 'window');
    expect(centered).not.toBeNull();
    expect(centered!.wallId).toBe(splitRes.wallB.id);

    // 指标统计
    const stats = mod.computeFloorPlanStats(
      {
        version: 1,
        cutOffsetM: 1.2,
        gridX: 8,
        gridY: 6,
        axes: [],
        walls: shell.walls,
        openings: shell.openings,
        columns,
        stairs: [],
        beams: shell.beams,
        rooms: [{ id: 'rm1', floor: 1, name: '门厅', x: 4, y: 4, width: 8, depth: 5 }],
      },
      1,
      levels,
    );
    expect(stats.wallCount).toBeGreaterThanOrEqual(4);
    expect(stats.wwrPct).toBeGreaterThan(0);
    expect(stats.roomTotalAreaSqm).toBe(40);
  });

  it('柱间净跨识别与放墙：扣减柱截面、不跳柱、不横穿中庭街道留白、识别已有墙体', () => {
    const { columns } = generateAxesAndColumns(sampleMassing, 8, 8, 3);
    const bays = computeColumnBays(columns, [], 1, sampleMassing, 240);
    // 4×3 柱网：3×3 水平跨 + 4×2 竖直跨 = 17 跨
    expect(bays).toHaveLength(17);

    const firstBay = bays.find(
      (b) =>
        b.colA.x === 0 && b.colA.y === 0 && b.colB.x === 8 && b.colB.y === 0,
    );
    expect(firstBay).toBeDefined();
    expect(firstBay!.x1).toBeCloseTo(0.3, 2);
    expect(firstBay!.x2).toBeCloseTo(7.7, 2);
    expect(firstBay!.clearSpanM).toBeCloseTo(7.4, 2);
    expect(firstBay!.existingWallId).toBeNull();
    expect(firstBay!.isExterior).toBe(true);

    // 放入该跨净跨墙后应识别 existingWallId
    const bayWall: PlanWall = {
      id: 'w_bay_1',
      floor: 1,
      x1: firstBay!.x1,
      y1: firstBay!.y1,
      x2: firstBay!.x2,
      y2: firstBay!.y2,
      thicknessMm: 240,
      height: 4.5,
      kind: 'bearing',
    };
    const baysWithWall = computeColumnBays(columns, [bayWall], 1, sampleMassing, 240);
    const updatedFirst = baysWithWall.find((b) => b.id === firstBay!.id);
    expect(updatedFirst?.existingWallId).toBe('w_bay_1');

    // 两个分离体块中间留有街道（gap 8m）时不应生成横穿街道的无效跨
    const splitMassing: Massing = {
      ...sampleMassing,
      blocks: [
        { ...sampleMassing.blocks[0]!, id: 'bL', label: '西楼', ox: 0, oy: 0, mW: 8, mD: 8, layers: 2 },
        { ...sampleMassing.blocks[0]!, id: 'bR', label: '东楼', ox: 16, oy: 0, mW: 8, mD: 8, layers: 2 },
      ],
    };
    const splitCols = [
      { id: 'c1', x: 0, y: 0, shape: 'square' as const, widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 2 },
      { id: 'c2', x: 8, y: 0, shape: 'square' as const, widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 2 },
      { id: 'c3', x: 16, y: 0, shape: 'square' as const, widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 2 },
      { id: 'c4', x: 24, y: 0, shape: 'square' as const, widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 2 },
    ];
    const splitBays = computeColumnBays(splitCols, [], 1, splitMassing, 240);
    expect(splitBays).toHaveLength(2);
    expect(splitBays.some((b) => Math.min(b.colA.x, b.colB.x) === 8 && Math.max(b.colA.x, b.colB.x) === 16)).toBe(false);
  });

  it('跨中放窗与避柱约束：净跨居中、多跨连墙不碰中柱、窄跨禁放、同型再点移除、异型替换', () => {
    const cols = [
      { id: 'c0', x: 0, y: 0, shape: 'square' as const, widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 2 },
      { id: 'c8', x: 8, y: 0, shape: 'square' as const, widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 2 },
      { id: 'c16', x: 16, y: 0, shape: 'square' as const, widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 2 },
    ];

    // 1) 单跨净跨墙 [0.3, 7.7]（长 7.40m），窗口应精确居中于 offset=3.70（世界 x=4.00）
    const singleWall: PlanWall = {
      id: 'w_single',
      floor: 1,
      x1: 0.3,
      y1: 0,
      x2: 7.7,
      y2: 0,
      thicknessMm: 240,
      height: 4.2,
      kind: 'bearing',
    };
    const singlePreview = evaluateOpeningBayTarget(singleWall, cols, [], 1.2, 'window', 'op_s1');
    expect(singlePreview?.status).toBe('add');
    expect(singlePreview?.candidateOpening?.offsetM).toBeCloseTo(3.7, 2);
    expect(singlePreview?.worldX).toBeCloseTo(4.0, 2);

    // 2) 同跨再次点击相同窗型 → remove；点击不同类型 → replace 且仍在跨中
    const placed = singlePreview!.candidateOpening!;
    expect(evaluateOpeningBayTarget(singleWall, cols, [placed], 2.0, 'window')?.status).toBe('remove');
    const replaced = evaluateOpeningBayTarget(singleWall, cols, [placed], 2.0, 'french-window');
    expect(replaced?.status).toBe('replace');
    expect(replaced?.candidateOpening?.offsetM).toBeCloseTo(3.7, 2);

    // 3) 历史遗留 16m 长墙横穿 x=8 中柱：点左侧任意位置都落在 x=4.0，点右侧任意位置都落在 x=12.0，绝不碰 x=8 柱
    const longWall: PlanWall = {
      id: 'w_long',
      floor: 1,
      x1: 0,
      y1: 0,
      x2: 16,
      y2: 0,
      thicknessMm: 240,
      height: 4.2,
      kind: 'bearing',
    };
    const spans = computeWallClearSpans(longWall, cols, 0.15);
    expect(spans).toHaveLength(2);
    expect(spans[0]![1]).toBeLessThanOrEqual(7.55); // 8 - 0.3 - 0.15
    expect(spans[1]![0]).toBeGreaterThanOrEqual(8.45); // 8 + 0.3 + 0.15

    const leftHit = evaluateOpeningBayTarget(longWall, cols, [], 6.8, 'window');
    expect(leftHit?.worldX).toBeCloseTo(4.0, 1);
    const rightHit = evaluateOpeningBayTarget(longWall, cols, [], 10.5, 'window');
    expect(rightHit?.worldX).toBeCloseTo(12.0, 1);

    // clampOpeningToWall 强行把窗拖到 x=8 中柱位置时，必须被挤回柱间净跨内
    const forced: PlanOpening = {
      id: 'op_forced',
      wallId: 'w_long',
      kind: 'window',
      offsetM: 8.0,
      widthM: 1.8,
      heightM: 1.5,
      sillHeightM: 0.9,
      swingDir: 1,
    };
    const clamped = clampOpeningToWall(forced, longWall, cols);
    const opStart = clamped.offsetM - clamped.widthM / 2;
    const opEnd = clamped.offsetM + clamped.widthM / 2;
    const hitsMiddleCol = opStart < 8.45 - 1e-6 && opEnd > 7.55 + 1e-6;
    expect(hitsMiddleCol).toBe(false);

    const recentered = centerOpeningInClearSpan(clamped, longWall, cols);
    expect(recentered.offsetM === 4.0 || recentered.offsetM === 12.0).toBe(true);

    // 4) 窄跨（柱距 1.0m、柱宽 600mm → 墙净长 0.4m）禁放避柱
    const narrowCols = [
      { id: 'nc1', x: 0, y: 0, shape: 'square' as const, widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 1 },
      { id: 'nc2', x: 1.0, y: 0, shape: 'square' as const, widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 1 },
    ];
    const narrowWall: PlanWall = {
      id: 'w_narrow',
      floor: 1,
      x1: 0,
      y1: 0,
      x2: 1.0,
      y2: 0,
      thicknessMm: 240,
      height: 4.2,
      kind: 'bearing',
    };
    const narrowPreview = evaluateOpeningBayTarget(narrowWall, narrowCols, [], 0.5, 'window');
    expect(narrowPreview?.status).toBe('too-narrow');
  });

  it('generateExteriorWallsFromMassing(含柱网) 与 generateFullBuildingShell 严格按柱分跨且零门窗碰柱', () => {
    const { columns } = generateAxesAndColumns(sampleMassing, 8, 8, 3);
    const bayWalls = generateExteriorWallsFromMassing(sampleMassing, 1, 4.5, 0, columns);
    // 24×16m 周长 3+2+3+2 = 10 个柱间净跨外墙
    expect(bayWalls).toHaveLength(10);
    for (const w of bayWalls) {
      expect(wallLengthM(w)).toBeCloseTo(7.4, 2);
    }

    const levels = deriveFloorLevels(sampleMassing);
    const shell = generateFullBuildingShell(sampleMassing, levels, columns);
    // 3 层 × 10 跨 = 30 段外墙
    expect(shell.walls).toHaveLength(30);
    // 每段外墙最多 1 个洞口，且每个洞口都精确位于净跨中心、与任何同层柱子零重叠
    for (const op of shell.openings) {
      const host = shell.walls.find((w) => w.id === op.wallId)!;
      expect(host).toBeDefined();
      const wLen = wallLengthM(host);
      expect(op.offsetM).toBeCloseTo(wLen / 2, 1);

      const ux = (host.x2 - host.x1) / wLen;
      const uy = (host.y2 - host.y1) / wLen;
      const opCenterX = host.x1 + ux * op.offsetM;
      const opCenterY = host.y1 + uy * op.offsetM;
      for (const col of columns) {
        if (host.floor < col.startFloor || host.floor > col.endFloor) continue;
        const dx = Math.abs(opCenterX - col.x);
        const dy = Math.abs(opCenterY - col.y);
        const colHalf = Math.max(col.widthMm, col.depthMm) / 2000;
        const along = Math.abs((opCenterX - col.x) * ux + (opCenterY - col.y) * uy);
        const perp = Math.abs((opCenterX - col.x) * -uy + (opCenterY - col.y) * ux);
        if (perp <= colHalf + host.thicknessMm / 2000 + 0.05) {
          expect(along).toBeGreaterThanOrEqual(colHalf + op.widthM / 2 + 0.14);
        }
        expect(dx + dy).toBeGreaterThan(colHalf);
      }
    }
  });

  it('resizeStairFromHandle：锚定对边/对角、支持旋转角、边界钳制与旋梯同步直径', () => {
    const base: PlanStair = {
      id: 'st_1',
      label: '1# 楼梯间',
      x: 10,
      y: 10,
      width: 4,
      depth: 6,
      rotDeg: 0,
      kind: 'double-flight',
      startFloor: 1,
      endFloor: 3,
    };
    // 拖东边 +2m：左边缘固定在 x=8，新中心 x=11，宽 6m，深不变
    const pulledE = resizeStairFromHandle(base, 'e', 14, 10, 0.5);
    expect(pulledE.width).toBeCloseTo(6, 2);
    expect(pulledE.depth).toBeCloseTo(6, 2);
    expect(pulledE.x).toBeCloseTo(11, 2);

    // 拖西北角缩小到超小：钳制在最小 [1.2, 1.5]，右下角 (12, 13) 锚定不变
    const tinyNW = resizeStairFromHandle(base, 'nw', 20, 20, 0);
    expect(tinyNW.width).toBeCloseTo(1.2, 2);
    expect(tinyNW.depth).toBeCloseTo(1.5, 2);
    expect(tinyNW.x + tinyNW.width / 2).toBeCloseTo(12, 2);
    expect(tinyNW.y + tinyNW.depth / 2).toBeCloseTo(13, 2);

    // 旋转 90° 后拖南边（局部 +Y 对应世界 -X）
    const rot90: PlanStair = { ...base, rotDeg: 90 };
    const pulledRotS = resizeStairFromHandle(rot90, 's', 5, 10, 0.5);
    expect(pulledRotS.depth).toBeCloseTo(8, 2);
    expect(pulledRotS.width).toBeCloseTo(4, 2);

    // 旋梯拖拽保持圆形直径同步
    const spiral: PlanStair = { ...base, kind: 'spiral', width: 3.2, depth: 3.2 };
    const pulledSpiral = resizeStairFromHandle(spiral, 'e', 12.5, 10, 0.25);
    expect(pulledSpiral.width).toBeCloseTo(5.0, 2);
    expect(pulledSpiral.depth).toBeCloseTo(5.0, 2);
  });

  it('moveAxisInModel：联动柱网/墙端点/梁端点/跨中窗避柱、不联动模式与拖拽快照防误吞', () => {
    const { axes, columns } = generateAxesAndColumns(sampleMassing, 8, 8, 3);
    const axis2 = axes.find((a) => a.orientation === 'vertical' && a.coord === 8)!;
    expect(axis2).toBeDefined();

    const baseModel = {
      version: 1 as const,
      cutOffsetM: 1.2,
      gridX: 8,
      gridY: 8,
      axes,
      columns,
      walls: [
        // 轴①-② 净跨墙 [0.3, 7.7]
        { id: 'w_left', floor: 1, x1: 0.3, y1: 0, x2: 7.7, y2: 0, thicknessMm: 240, height: 4.5, kind: 'bearing' as const },
        // 轴②-③ 净跨墙 [8.3, 15.7]
        { id: 'w_right', floor: 1, x1: 8.3, y1: 0, x2: 15.7, y2: 0, thicknessMm: 240, height: 4.5, kind: 'bearing' as const },
        // 沿轴② 纵向墙 x=8
        { id: 'w_vert', floor: 1, x1: 8, y1: 0.3, x2: 8, y2: 7.7, thicknessMm: 240, height: 4.5, kind: 'bearing' as const },
      ],
      openings: [
        // w_left 跨中常规窗 (offset=3.7 -> world x=4.0)
        { id: 'op_l', wallId: 'w_left', kind: 'window' as const, offsetM: 3.7, widthM: 1.8, heightM: 1.5, sillHeightM: 0.9, swingDir: 1 as const },
      ],
      beams: [
        { id: 'bm_l', floor: 1, x1: 0, y1: 0, x2: 8, y2: 0, widthMm: 300, depthMm: 650, kind: 'primary' as const },
      ],
      stairs: [],
    };

    // 1) 联动模式：轴② 从 x=8 移至 x=9.5 (+1.5m)
    const moved = moveAxisInModel(baseModel, axis2.id, 9.5, true);
    expect(moved.axes.find((a) => a.id === axis2.id)?.coord).toBe(9.5);
    expect(moved.columns.filter((c) => Math.abs(c.x - 9.5) < 0.01)).toHaveLength(3);
    expect(moved.walls.find((w) => w.id === 'w_left')?.x2).toBeCloseTo(9.2, 2);
    expect(moved.walls.find((w) => w.id === 'w_right')?.x1).toBeCloseTo(9.8, 2);
    expect(moved.walls.find((w) => w.id === 'w_vert')?.x1).toBeCloseTo(9.5, 2);
    expect(moved.beams![0]?.x2).toBeCloseTo(9.5, 2);
    // 左墙拉伸为 8.9m，原来居中的窗自动跟随保持新跨中 (4.45m)
    expect(moved.openings![0]?.offsetM).toBeCloseTo(4.45, 2);

    // 2) 非联动模式：仅移轴线，不碰柱/墙/梁
    const unlinked = moveAxisInModel(baseModel, axis2.id, 10.5, false);
    expect(unlinked.axes.find((a) => a.id === axis2.id)?.coord).toBe(10.5);
    expect(unlinked.columns.filter((c) => Math.abs(c.x - 8) < 0.01)).toHaveLength(3);
    expect(unlinked.walls.find((w) => w.id === 'w_left')?.x2).toBeCloseTo(7.7, 2);

    // 3) 快照防误吞：从 baseModel 拖到 x=16（重叠轴③）再拖回 x=10，轴③ 原柱 (x=16) 纹丝不动
    const draggedTo16 = moveAxisInModel(baseModel, axis2.id, 16, true);
    expect(draggedTo16.columns.filter((c) => Math.abs(c.x - 16) < 0.01)).toHaveLength(6);
    const draggedBackTo10 = moveAxisInModel(baseModel, axis2.id, 10, true);
    expect(draggedBackTo10.columns.filter((c) => Math.abs(c.x - 16) < 0.01)).toHaveLength(3);
    expect(draggedBackTo10.columns.filter((c) => Math.abs(c.x - 10) < 0.01)).toHaveLength(3);

    // 4) 新增平行轴线并重排轴号
    const added = addParallelAxisToModel(baseModel, axis2.id, 4, true);
    expect(added.axis.coord).toBe(12);
    expect(added.model.axes).toHaveLength(baseModel.axes.length + 1);
    expect(added.model.columns.filter((c) => Math.abs(c.x - 12) < 0.01)).toHaveLength(3);
    const relabeled = relabelAxesByCoord(added.model);
    expect(relabeled.axes.find((a) => a.coord === 12)?.label).toBe('③');
    expect(relabeled.axes.find((a) => a.coord === 16)?.label).toBe('④');
  });

  it('错位多体块自动补齐角柱/边柱、findNearestColumnBay 容差吸附、玻璃木墙与弧形梯兼容', () => {
    // 错位体块不落在 8×8 网格交点上，补全柱网后仍必须在四角生成柱子与可点击跨
    const offsetMassing: Massing = {
      ...sampleMassing,
      blocks: [
        { ...sampleMassing.blocks[0]!, id: 'off1', label: '错位展亭', ox: 3, oy: 2, mW: 11, mD: 7, layers: 2 },
        { ...sampleMassing.blocks[0]!, id: 'off2', label: '副楼', ox: 22, oy: 12, mW: 10, mD: 8, layers: 1 },
      ],
    };
    const { columns } = generateAxesAndColumns(offsetMassing, 8, 8, 2);
    // 两个体块的四角 (3,2) / (14,2) / (22,12) / (32,20) 都应有柱
    expect(columns.some((c) => Math.hypot(c.x - 3, c.y - 2) <= 0.2)).toBe(true);
    expect(columns.some((c) => Math.hypot(c.x - 14, c.y - 2) <= 0.2)).toBe(true);
    expect(columns.some((c) => Math.hypot(c.x - 22, c.y - 12) <= 0.2)).toBe(true);
    expect(columns.some((c) => Math.hypot(c.x - 32, c.y - 20) <= 0.2)).toBe(true);

    const bays = computeColumnBays(columns, [], 1, offsetMassing, 180);
    expect(bays.length).toBeGreaterThanOrEqual(8);

    // 偏离中心 1.5m 也能通过 findNearestColumnBay 命中，过远返回 null
    const sampleBay = bays[0]!;
    const mx = (sampleBay.x1 + sampleBay.x2) / 2;
    const my = (sampleBay.y1 + sampleBay.y2) / 2;
    expect(findNearestColumnBay(bays, mx, my + 1.0, 2.2)?.id).toBe(sampleBay.id);
    expect(findNearestColumnBay(bays, 200, 200, 2.2)).toBeNull();

    // 玻璃木墙与弧形景观梯参数化兼容
    const tgWall: PlanWall = {
      id: 'w_tg',
      floor: 1,
      x1: sampleBay.x1,
      y1: sampleBay.y1,
      x2: sampleBay.x2,
      y2: sampleBay.y2,
      thicknessMm: 180,
      height: 4.2,
      kind: 'timber-glass',
    };
    expect(computeWallClearSpans(tgWall, columns, 0.15).length).toBeGreaterThanOrEqual(1);

    const curved: PlanStair = {
      id: 'st_curved',
      label: '弧形景观梯',
      x: 10,
      y: 10,
      width: 4.8,
      depth: 4.8,
      rotDeg: 0,
      kind: 'curved',
      startFloor: 1,
      endFloor: 2,
    };
    expect(getStairCornersWorld(curved)).toHaveLength(16);
    const resizedCurved = resizeStairFromHandle(curved, 'e', 13.0, 10, 0.2);
    expect(resizedCurved.width).toBeCloseTo(6.0, 1);
    expect(resizedCurved.depth).toBeCloseTo(resizedCurved.width, 2);
  });
});
