import { describe, expect, it } from 'vitest';
import {
  ELEVATION_DXF_LAYERS,
  FACADE_PRESETS,
  ROOF_DXF_LAYERS,
  buildElevationDxf,
  buildInitialFacadeSpec,
  buildMultiViewElevationDxf,
  buildRoofPlanDxf,
  matchPresetFromStyleLeading,
  projectElevationView,
  projectRoofPlan,
} from './facade-elevation.js';
import type { FloorPlanModel } from './floor-plan-model.js';
import type { Massing, Project, StyleRecord } from './types.js';

const sampleMassing: Massing = {
  id: 11,
  project_id: 4,
  zoning_id: null,
  name: '双体块文化中心',
  blocks: [
    {
      id: 'b1',
      label: '主展馆',
      mW: 24,
      mD: 16,
      ox: 0,
      oy: 0,
      layers: 3,
      floorH: 4.0,
      heights: [4.5, 4.0, 4.0],
      mH: 12.5,
      baseElev: 0,
      color: '#cbd8ec',
      note: '',
      roof: { type: 'gable', height: 2.2 },
    },
  ],
  levels: [
    { id: 'l1', name: '1F', elev: 0 },
    { id: 'l2', name: '2F', elev: 4.5 },
    { id: 'l3', name: '3F', elev: 8.5 },
  ],
  rules: {},
  total_floor_area: 1152,
  created_at: '2026-12-25T10:00:00Z',
};

const steppedFlatMassing: Massing = {
  ...sampleMassing,
  id: 12,
  name: '退台露台综合体',
  blocks: [
    {
      id: 'b-podium',
      label: '裙房退台',
      mW: 24,
      mD: 16,
      ox: 0,
      oy: 0,
      layers: 2,
      floorH: 4.2,
      heights: [4.2, 4.2],
      mH: 8.4,
      baseElev: 0,
      color: '#cbd8ec',
      note: '',
      roof: { type: 'flat', height: 0 },
    },
    {
      id: 'b-tower',
      label: '主楼体块',
      mW: 12,
      mD: 12,
      ox: 0,
      oy: 0,
      layers: 3,
      floorH: 4.2,
      heights: [4.2, 4.2, 4.2],
      mH: 12.6,
      baseElev: 0,
      color: '#94a3b8',
      note: '',
      roof: { type: 'flat', height: 0 },
    },
  ],
};

const sampleFloorPlan: FloorPlanModel = {
  version: 1,
  cutOffsetM: 1.2,
  gridX: 8,
  gridY: 8,
  axes: [
    { id: 'ax-1', label: '1', orientation: 'vertical', coord: 0 },
    { id: 'ax-2', label: '2', orientation: 'vertical', coord: 12 },
    { id: 'ax-3', label: '3', orientation: 'vertical', coord: 24 },
    { id: 'ax-a', label: 'A', orientation: 'horizontal', coord: 0 },
    { id: 'ax-b', label: 'B', orientation: 'horizontal', coord: 16 },
  ],
  walls: [
    {
      id: 'w-south',
      floor: 1,
      x1: 0,
      y1: 16,
      x2: 24,
      y2: 16,
      thicknessMm: 240,
      height: 4.5,
      kind: 'bearing',
      label: '南外墙',
    },
    {
      id: 'w-east',
      floor: 1,
      x1: 24,
      y1: 0,
      x2: 24,
      y2: 16,
      thicknessMm: 240,
      height: 4.5,
      kind: 'bearing',
      label: '东外墙',
    },
  ],
  openings: [
    {
      id: 'op-win-1',
      wallId: 'w-south',
      kind: 'window',
      offsetM: 6,
      widthM: 4.0,
      heightM: 2.0,
      sillHeightM: 0.9,
      swingDir: 1,
    },
    {
      id: 'op-door-1',
      wallId: 'w-south',
      kind: 'double-door',
      offsetM: 14,
      widthM: 2.0,
      heightM: 2.4,
      sillHeightM: 0,
      swingDir: 1,
    },
  ],
  columns: [],
  stairs: [
    {
      id: 'st-1',
      label: '1#楼梯间',
      x: 18,
      y: 8,
      width: 3.6,
      depth: 6.0,
      rotDeg: 0,
      startFloor: 1,
      endFloor: 3,
      kind: 'double-flight',
    },
  ],
};

describe('facade-elevation', () => {
  it('能按主导风格关键词匹配立面与客装材质预设', () => {
    expect(matchPresetFromStyleLeading(['地域转译', '现代简约']).presetId).toBe('regional-courtyard');
    expect(matchPresetFromStyleLeading(['生态自然']).presetId).toBe('eco-timber');
    expect(matchPresetFromStyleLeading(['工业 Loft']).presetId).toBe('industrial-loft');
    expect(matchPresetFromStyleLeading(['先锋公建']).presetId).toBe('parametric-tech');
    expect(matchPresetFromStyleLeading(['中性']).presetId).toBe('modern-minimal');
  });

  it('buildInitialFacadeSpec 优先恢复项目已保存的 facadeSpec，否则按最新风格推导', () => {
    const style = {
      id: 2,
      project_id: 4,
      leading: ['生态自然'],
      dims: [],
      suggestion: '',
      mode: 'rules',
      created_at: '2026-12-25T10:00:00Z',
    } as StyleRecord;

    const derived = buildInitialFacadeSpec(undefined, style);
    expect(derived.presetId).toBe('eco-timber');

    const projectWithSaved = {
      id: 4,
      site_data: {
        facadeSpec: {
          ...FACADE_PRESETS[3]!,
          exteriorWallName: '自定义陶土砖',
        },
      },
    } as unknown as Project;
    const restored = buildInitialFacadeSpec(projectWithSaved, style);
    expect(restored.presetId).toBe('industrial-loft');
    expect(restored.exteriorWallName).toBe('自定义陶土砖');
  });

  it('projectElevationView 正确投影南立面（含标高、轴号、门窗洞口与实测窗墙比）', () => {
    const spec = FACADE_PRESETS[0]!;
    const proj = projectElevationView(sampleMassing, sampleFloorPlan, 'south', spec);

    expect(proj.spanM).toBe(24);
    expect(proj.maxHeightM).toBe(14.7);
    expect(proj.levels).toHaveLength(3);
    expect(proj.gridLines.map((g) => g.label)).toEqual(['1', '2', '3']);
    expect(proj.openings).toHaveLength(2);
    expect(proj.stairs).toHaveLength(0);
    // 南立面面积 24 * 12.5 = 300 m²，开洞面积 4*2 + 2*2.4 = 12.8 m² -> 4.3%
    expect(proj.facadeAreaM2).toBe(300);
    expect(proj.openingAreaM2).toBe(12.8);
    expect(proj.wwrPct).toBe(4.3);
  });

  it('projectElevationView 在 A-A 剖面模式下输出剖切体块与楼梯间折跑', () => {
    const spec = FACADE_PRESETS[1]!;
    const proj = projectElevationView(sampleMassing, sampleFloorPlan, 'section-aa', spec);

    expect(proj.blocks[0]?.isCut).toBe(true);
    expect(proj.stairs).toHaveLength(1);
    expect(proj.stairs[0]?.flights).toBe(3);
    expect(proj.stairs[0]?.z0).toBe(0);
    expect(proj.stairs[0]?.z1).toBe(12.5);
  });

  it('projectRoofPlan 正确投影第五立面（退台露台、顶盖构架、出屋面楼梯间与双向轴网）', () => {
    const spec = { ...FACADE_PRESETS[0]!, roofFinish: 'terrace' as const, terraceCanopy: 'pergola' as const };
    const roof = projectRoofPlan(steppedFlatMassing, sampleFloorPlan, spec);

    expect(roof.blocks).toHaveLength(2);
    expect(roof.blocks[0]?.id).toBe('b-podium');
    expect(roof.blocks[0]?.isTerrace).toBe(true);
    expect(roof.totalRoofAreaM2).toBe(528);
    expect(roof.terraceAreaM2).toBe(528);
    expect(roof.canopies).toHaveLength(2);
    expect(roof.canopyAreaM2).toBeGreaterThan(0);
    expect(roof.roofStairs).toHaveLength(1);
    expect(roof.gridXLines.map((g) => g.label)).toEqual(['1', '2', '3']);
    expect(roof.gridYLines.map((g) => g.label)).toEqual(['A', 'B']);
  });

  it('buildElevationDxf 与 buildRoofPlanDxf 均生成包含完整图层表与 EOF 的合法 R12 DXF', () => {
    const spec = FACADE_PRESETS[0]!;
    const proj = projectElevationView(sampleMassing, sampleFloorPlan, 'south', spec);
    const dxf = buildElevationDxf(proj, spec);

    expect(dxf).toContain('AC1009');
    for (const layer of ELEVATION_DXF_LAYERS) {
      expect(dxf).toContain(`\n${layer.name}\n`);
    }
    expect(dxf).toContain('SOUTH ELEVATION');
    expect(dxf).toContain('A-ELEV-OPEN');
    expect(dxf.trim().endsWith('EOF')).toBe(true);

    const roof = projectRoofPlan(steppedFlatMassing, sampleFloorPlan, spec);
    const roofDxf = buildRoofPlanDxf(roof, spec);
    expect(roofDxf).toContain('AC1009');
    for (const layer of ROOF_DXF_LAYERS) {
      expect(roofDxf).toContain(`\n${layer.name}\n`);
    }
    expect(roofDxf).toContain('ROOF PLAN (5TH FACADE)');
    expect(roofDxf).toContain('A-ROOF-CANOPY');
    expect(roofDxf.trim().endsWith('EOF')).toBe(true);
  });

  it('无实测门窗的楼层段补齐参数化 suggestedOpenings 且不污染 wwrPct 统计', () => {
    const spec = FACADE_PRESETS[0]!;
    const proj = projectElevationView(sampleMassing, sampleFloorPlan, 'south', spec);

    expect(proj.openings).toHaveLength(2);
    expect(proj.wwrPct).toBe(4.3);
    expect(proj.suggestedOpenings.length).toBeGreaterThan(0);
    expect(proj.suggestedOpenings.every((o) => o.isSuggested)).toBe(true);
    // 1F 已有实测门窗，不应再往 1F 重复塞示意窗
    expect(proj.suggestedOpenings.every((o) => o.z0 >= 4.0)).toBe(true);
    // 退台裙房在北/南立面有明确 depthRank 区分前背景
    const stepped = projectElevationView(steppedFlatMassing, sampleFloorPlan, 'south', spec);
    expect(stepped.blocks[0]?.depthRank).toBeLessThan(stepped.blocks[1]!.depthRank);
    expect(stepped.roofBulkheads).toHaveLength(1);
    expect(stepped.blocks[0]?.floorElevs).toEqual([4.2]);
  });

  it('buildMultiViewElevationDxf 导出四向立面 + 双剖面 2×3 合图且无 NaN/Infinity', () => {
    const spec = FACADE_PRESETS[0]!;
    const dxf = buildMultiViewElevationDxf(sampleMassing, sampleFloorPlan, spec, '街角小剧场');

    expect(dxf).toContain('AC1009');
    for (const layer of ELEVATION_DXF_LAYERS) {
      expect(dxf).toContain(`\n${layer.name}\n`);
    }
    expect(dxf).toContain('4 ELEVATIONS + 2 SECTIONS');
    for (const code of [
      'SOUTH ELEVATION',
      'NORTH ELEVATION',
      'EAST ELEVATION',
      'WEST ELEVATION',
      'SECTION A-A',
      'SECTION B-B',
    ]) {
      expect(dxf).toContain(code);
    }
    expect(dxf).not.toContain('NaN');
    expect(dxf).not.toContain('Infinity');
    expect(dxf.trim().endsWith('EOF')).toBe(true);
  });
});
