import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  DXF_LAYER_SPECS,
  buildGroupedFloorPlanDxf,
  buildMultiFloorSheetDxf,
  serializeGroupedObj,
  serializeGroupedObjWithMtl,
  serializeLayeredSvg,
} from './floor-plan-export.js';
import { deriveFloorLevels, type FloorPlanModel } from './floor-plan-model.js';
import type { Massing } from './types.js';

const sampleMassing: Massing = {
  id: 1,
  project_id: 1,
  zoning_id: 1,
  name: '展馆草模',
  blocks: [
    {
      id: 'b1',
      label: '主馆',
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
    },
  ],
  levels: [],
  rules: {},
  total_floor_area: 768,
  created_at: '2026-12-26T00:00:00Z',
};

const sampleModel: FloorPlanModel = {
  version: 1,
  cutOffsetM: 1.2,
  gridX: 8,
  gridY: 8,
  axes: [
    { id: 'ax_v_1', label: '①', orientation: 'vertical', coord: 0 },
    { id: 'ax_h_1', label: 'A', orientation: 'horizontal', coord: 0 },
  ],
  walls: [
    {
      id: 'w1',
      floor: 1,
      x1: 0,
      y1: 0,
      x2: 10,
      y2: 0,
      thicknessMm: 240,
      height: 4.2,
      kind: 'bearing',
    },
  ],
  openings: [
    {
      id: 'op1',
      wallId: 'w1',
      kind: 'door',
      offsetM: 5,
      widthM: 1.2,
      heightM: 2.1,
      sillHeightM: 0,
      swingDir: 1,
    },
  ],
  columns: [
    {
      id: 'c1',
      x: 0,
      y: 0,
      axisRef: '①-A',
      shape: 'slanted',
      widthMm: 600,
      depthMm: 600,
      rotDeg: 0,
      startFloor: 1,
      endFloor: 2,
      slantDx: 0.9,
      slantDy: 0.4,
    },
  ],
  stairs: [
    {
      id: 's1',
      label: '1# 楼梯间',
      x: 12,
      y: 8,
      width: 3.6,
      depth: 6.6,
      rotDeg: 0,
      kind: 'double-flight',
      startFloor: 1,
      endFloor: 2,
    },
  ],
};

describe('floor-plan-export', () => {
  it('生成的 AutoCAD DXF 包含全部建筑标准图层并有效闭合 ENTITIES 与 EOF', () => {
    const levels = deriveFloorLevels(sampleMassing);
    const dxf = buildGroupedFloorPlanDxf(sampleMassing, sampleModel, levels, 1);

    for (const spec of DXF_LAYER_SPECS) {
      expect(dxf).toContain(`\n2\n${spec.name}\n`);
    }
    expect(dxf).toContain('A-WALL-CUT');
    expect(dxf).toContain('A-DOOR');
    expect(dxf).toContain('\nARC\n');
    expect(dxf).toContain('A-COLS');
    expect(dxf).toContain('A-STAIR');
    expect(dxf).toContain('1F FLOOR PLAN');
    expect(dxf.trimEnd().endsWith('EOF')).toBe(true);
  });

  it('DXF 支持高窗标注与 L 形柱真实轮廓多边形', () => {
    const levels = deriveFloorLevels(sampleMassing);
    const richModel: FloorPlanModel = {
      ...sampleModel,
      openings: [
        ...sampleModel.openings,
        {
          id: 'op_high',
          wallId: 'w1',
          kind: 'window',
          offsetM: 8,
          widthM: 1.5,
          heightM: 0.8,
          sillHeightM: 2.2,
          swingDir: 1,
        },
      ],
      columns: [
        {
          id: 'c_l',
          x: 4,
          y: 4,
          shape: 'l-shape',
          widthMm: 800,
          depthMm: 800,
          rotDeg: 90,
          startFloor: 1,
          endFloor: 2,
        },
      ],
    };
    const dxf = buildGroupedFloorPlanDxf(sampleMassing, richModel, levels, 1);
    expect(dxf).toContain('HIGH-W');
    expect(dxf).toContain('A-COLS');
  });

  it('生成的分组 3D OBJ + MTL 保留完整层级分组（g / o）、材质库引用与颜色透明度', () => {
    const root = new THREE.Group();
    root.name = 'FloorPlan_Model';

    const wallsGroup = new THREE.Group();
    wallsGroup.name = '01_Walls';
    const bearingGroup = new THREE.Group();
    bearingGroup.name = 'Bearing';
    const wallMesh = new THREE.Mesh(
      new THREE.BoxGeometry(4, 3, 0.24),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }),
    );
    wallMesh.name = 'Wall_1F_01';
    bearingGroup.add(wallMesh);
    wallsGroup.add(bearingGroup);

    const glassGroup = new THREE.Group();
    glassGroup.name = '02_Openings';
    const glassMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 1.4, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 }),
    );
    glassMesh.name = 'Window_01';
    glassGroup.add(glassMesh);

    root.add(wallsGroup, glassGroup);

    const objOnly = serializeGroupedObj(root);
    expect(objOnly).toContain('g 01_Walls__Bearing');
    expect(objOnly).toContain('o Wall_1F_01');

    const { obj, mtl } = serializeGroupedObjWithMtl(root, 'plan.mtl');
    expect(obj).toContain('mtllib plan.mtl');
    expect(obj).toContain('usemtl ');
    expect(obj).toMatch(/^v /m);
    expect(obj).toMatch(/^f \d+ \d+ \d+/m);
    expect(mtl).toContain('newmtl ');
    expect(mtl).toContain('Kd ');
    expect(mtl).toContain('d 0.450');
  });

  it('serializeLayeredSvg 自动补齐 xmlns 与指定画幅尺寸以便离屏光栅化', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('id', '03_Walls_墙体');
    svg.appendChild(g);

    const out = serializeLayeredSvg(svg, { width: 2400, height: 1504 });
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(out).toContain('width="2400"');
    expect(out).toContain('height="1504"');
    expect(out).toContain('03_Walls_墙体');
  });

  it('DXF 支持 A-DIMS 轴线尺寸链、A-ROOM 房间面积、A-BEAM、A-VOID 与螺旋梯 CIRCLE 实体', () => {
    const levels = deriveFloorLevels(sampleMassing);
    const enriched: FloorPlanModel = {
      ...sampleModel,
      axes: [
        { id: 'ax_v_1', label: '①', orientation: 'vertical', coord: 0 },
        { id: 'ax_v_2', label: '②', orientation: 'vertical', coord: 8 },
        { id: 'ax_h_1', label: 'A', orientation: 'horizontal', coord: 0 },
        { id: 'ax_h_2', label: 'B', orientation: 'horizontal', coord: 6 },
      ],
      beams: [
        {
          id: 'bm1',
          floor: 1,
          x1: 0,
          y1: 0,
          x2: 8,
          y2: 0,
          widthMm: 300,
          depthMm: 650,
          kind: 'primary',
        },
      ],
      slabVoids: [
        {
          id: 'sv1',
          label: '中庭挑空',
          x: 12,
          y: 8,
          width: 4,
          depth: 4,
          rotDeg: 0,
          startFloor: 1,
          endFloor: 2,
        },
      ],
      rooms: [
        {
          id: 'rm1',
          floor: 1,
          name: '前厅',
          x: 4,
          y: 3,
          width: 8,
          depth: 6,
        },
      ],
      stairs: [
        {
          id: 's_spiral',
          label: '旋梯',
          x: 18,
          y: 10,
          width: 4,
          depth: 4,
          rotDeg: 0,
          kind: 'spiral',
          startFloor: 1,
          endFloor: 2,
        },
      ],
    };
    const dxf = buildGroupedFloorPlanDxf(sampleMassing, enriched, levels, 1);
    expect(dxf).toContain('A-DIMS');
    expect(dxf).toContain('\n8000\n');
    expect(dxf).toContain('\n6000\n');
    expect(dxf).toContain('A-ROOM');
    expect(dxf).toContain('前厅');
    expect(dxf).toContain('48m2');
    expect(dxf).toContain('A-BEAM');
    expect(dxf).toContain('A-VOID');
    expect(dxf).toContain('SPIRAL');
    expect(dxf).toContain('0\nCIRCLE\n8\nA-STAIR');
  });

  it('serializeLayeredSvg 支持传入 fullViewBox 并自动剥离 data-editor-overlay 编辑覆盖层', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '10 10 20 20');
    const wallLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    wallLayer.setAttribute('id', '03_Walls_墙体');
    const handle = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    handle.setAttribute('data-editor-overlay', 'true');
    handle.setAttribute('id', 'temp-handle');
    svg.appendChild(wallLayer);
    svg.appendChild(handle);

    const out = serializeLayeredSvg(svg, undefined, '-10 -10 80 60');
    expect(out).toContain('viewBox="-10 -10 80 60"');
    expect(out).toContain('03_Walls_墙体');
    expect(out).not.toContain('temp-handle');
  });

  it('buildMultiFloorSheetDxf 横向排布全部楼层图框并保持合法 R12 结构与零 NaN', () => {
    const levels = deriveFloorLevels(sampleMassing);
    expect(levels.length).toBeGreaterThanOrEqual(2);
    const dxf = buildMultiFloorSheetDxf(sampleMassing, sampleModel, levels, '街角小剧场');

    expect(dxf).toContain('AC1009');
    expect(dxf).toContain('街角小剧场 · 1F FLOOR PLAN');
    expect(dxf).toContain('街角小剧场 · 2F FLOOR PLAN');
    expect(dxf).toContain('SCALE 1:100');
    expect(dxf).not.toContain('NaN');
    expect(dxf).not.toContain('Infinity');
    expect(dxf.trim().endsWith('EOF')).toBe(true);
    // 确认多图框存在明显横向偏移，不会叠放在原点
    expect(dxf.indexOf('2F FLOOR PLAN')).toBeGreaterThan(dxf.indexOf('1F FLOOR PLAN'));
  });
});
