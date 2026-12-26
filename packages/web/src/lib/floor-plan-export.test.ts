import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  DXF_LAYER_SPECS,
  buildGroupedFloorPlanDxf,
  serializeGroupedObj,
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
    expect(dxf).toContain('A-COLS');
    expect(dxf).toContain('A-STAIR');
    expect(dxf).toContain('1F FLOOR PLAN');
    expect(dxf.trimEnd().endsWith('EOF')).toBe(true);
  });

  it('生成的分组 3D OBJ 保留完整层级分组（g / o）且顶点与三角面有效', () => {
    const root = new THREE.Group();
    root.name = 'FloorPlan_Model';

    const wallsGroup = new THREE.Group();
    wallsGroup.name = '01_Walls';
    const bearingGroup = new THREE.Group();
    bearingGroup.name = 'Bearing';
    const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.24));
    wallMesh.name = 'Wall_1F_01';
    bearingGroup.add(wallMesh);
    wallsGroup.add(bearingGroup);

    const colsGroup = new THREE.Group();
    colsGroup.name = '03_Columns';
    const colMesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 4.2, 0.6));
    colMesh.name = 'Col_Slanted_01';
    colsGroup.add(colMesh);

    root.add(wallsGroup, colsGroup);

    const obj = serializeGroupedObj(root);
    expect(obj).toContain('g 01_Walls__Bearing');
    expect(obj).toContain('o Wall_1F_01');
    expect(obj).toContain('g 03_Columns');
    expect(obj).toContain('o Col_Slanted_01');
    expect(obj).toMatch(/^v /m);
    expect(obj).toMatch(/^f \d+ \d+ \d+/m);
  });
});
