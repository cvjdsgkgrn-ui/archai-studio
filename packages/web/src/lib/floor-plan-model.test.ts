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
});
