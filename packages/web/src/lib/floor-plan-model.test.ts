import { describe, expect, it } from 'vitest';
import {
  GB_DEFAULT_CUT_OFFSET_M,
  buildInitialFloorPlanModel,
  clampOpeningToWall,
  computeCutElevation,
  deriveFloorLevels,
  evaluateOpeningCutStatus,
  evaluateStairFloorMode,
  evaluateWallCutStatus,
  formatHorizontalAxisLabel,
  formatVerticalAxisLabel,
  generateAxesAndColumns,
  projectPointOntoWall,
  sanitizeWallHoles,
  splitWallByCutOpenings,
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
});
