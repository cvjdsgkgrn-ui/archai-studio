import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildGhostUpperGroup,
  buildProminentSectionCutGroup,
  computeSlantedColumnCutCenter,
} from './floor-plan-3d-section.js';
import type { FloorLevelInfo, FloorPlanModel, PlanColumn } from '../../../lib/floor-plan-model.js';

const levels: FloorLevelInfo[] = [
  { floor: 1, label: '1F', elev: 0, floorHeight: 4.0 },
  { floor: 2, label: '2F', elev: 4.0, floorHeight: 4.0 },
];

const model: FloorPlanModel = {
  version: 1,
  cutOffsetM: 1.2,
  gridX: 8,
  gridY: 8,
  axes: [],
  walls: [
    {
      id: 'w1',
      floor: 1,
      x1: 0,
      y1: 0,
      x2: 12,
      y2: 0,
      thicknessMm: 240,
      height: 4.0,
      kind: 'bearing',
      label: 'W1',
    },
    {
      id: 'w2',
      floor: 1,
      x1: 12,
      y1: 0,
      x2: 12,
      y2: 8,
      thicknessMm: 200,
      height: 4.0,
      kind: 'glass',
      label: 'W2',
    },
  ],
  openings: [],
  columns: [
    { id: 'c1', x: 0, y: 0, shape: 'square', widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 2 },
    { id: 'c2', x: 6, y: 0, shape: 'l-shape', widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 2 },
    { id: 'c3', x: 12, y: 0, shape: 'round', widthMm: 600, depthMm: 600, rotDeg: 0, startFloor: 1, endFloor: 2 },
    {
      id: 'c4',
      x: 4,
      y: 4,
      shape: 'slanted',
      widthMm: 500,
      depthMm: 500,
      rotDeg: 0,
      startFloor: 1,
      endFloor: 2,
      slantDx: 2.0,
      slantDy: 1.0,
    },
  ],
  stairs: [
    { id: 's1', label: 'ST1', x: 8, y: 4, width: 3.2, depth: 6.0, rotDeg: 0, kind: 'double-flight', startFloor: 1, endFloor: 2 },
  ],
};

describe('floor-plan-3d-section', () => {
  it('computeSlantedColumnCutCenter 沿柱高线性插值剖切截心', () => {
    const col: PlanColumn = model.columns[3]!;
    expect(computeSlantedColumnCutCenter(col, 0, 8, 2)).toEqual({ x: 4.5, y: 4.25 });
    expect(computeSlantedColumnCutCenter(col, 0, 8, 8)).toEqual({ x: 6, y: 5 });
    expect(computeSlantedColumnCutCenter(col, 0, 8, -2)).toEqual({ x: 4, y: 4 });
  });

  it('buildGhostUpperGroup 深拷贝几何并剥离拾取标记、禁用投影且使用上切平面', () => {
    const srcRoot = new THREE.Group();
    const wallsGrp = new THREE.Group();
    wallsGrp.name = '01_Walls_墙体';
    const srcGeo = new THREE.BoxGeometry(4, 6, 0.24);
    const srcMesh = new THREE.Mesh(srcGeo, new THREE.MeshStandardMaterial({ color: '#ffffff' }));
    srcMesh.name = 'Wall_1F_01_Body';
    srcMesh.castShadow = true;
    srcMesh.userData.pickTarget = { type: 'wall', id: 'w1' };
    wallsGrp.add(srcMesh);
    srcRoot.add(wallsGrp);

    const upperPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.2);
    const ghost = buildGhostUpperGroup(srcRoot, upperPlane, false);

    let clonedMesh: THREE.Mesh | null = null;
    ghost.traverse((obj) => {
      if (obj instanceof THREE.Mesh) clonedMesh = obj;
    });
    expect(clonedMesh).not.toBeNull();
    expect(clonedMesh!.geometry).not.toBe(srcGeo);
    expect(clonedMesh!.castShadow).toBe(false);
    expect(clonedMesh!.receiveShadow).toBe(false);
    expect(clonedMesh!.userData.pickTarget).toBeUndefined();
    const mat = clonedMesh!.material as THREE.MeshStandardMaterial;
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.opacity).toBeLessThan(0.25);
    expect(mat.clippingPlanes).toEqual([upperPlane]);
  });

  it('buildProminentSectionCutGroup 生成参考框、四角标及所有柱型/墙段/楼梯的实心封口与描边', () => {
    const grp = buildProminentSectionCutGroup({
      bounds: { minX: 0, maxX: 12, minY: 0, maxY: 8, width: 12, height: 8 },
      cutZ: 1.2,
      currentFloor: 1,
      model,
      levels,
      layers: {
        slabs: true,
        roof: true,
        walls: true,
        openings: true,
        columns: true,
        stairs: true,
        beams: true,
        axes: true,
      },
      selection: null,
    });

    expect(grp.name).toBe('SectionCut_Visual');
    const poche = grp.getObjectByName('CutPoche_剖切封口');
    expect(poche).toBeDefined();
    // 2 堵墙 + 4 根柱（含 L 形和斜柱）各自生成封口 Mesh 与描边 LineSegments + 1 座楼梯轮廓
    const meshes = poche!.children.filter((c) => c instanceof THREE.Mesh);
    const lines = poche!.children.filter((c) => c instanceof THREE.LineSegments);
    expect(meshes.length).toBeGreaterThanOrEqual(6);
    expect(lines.length).toBeGreaterThanOrEqual(7);
  });
});
