import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FACADE_PRESETS } from '../../../lib/facade-elevation.js';
import { buildFacade3DScene, disposeFacade3DGroup } from './facade-3d-builders.js';
import type { Massing } from '../../../lib/types.js';

const polygonalMassing: Massing = {
  id: 21,
  project_id: 5,
  zoning_id: null,
  name: '多边形退台文化中心',
  blocks: [
    {
      id: 'b-main',
      label: 'L形主楼',
      mW: 24,
      mD: 18,
      ox: 0,
      oy: 0,
      layers: 3,
      floorH: 4.0,
      heights: [4.2, 3.8, 3.8],
      mH: 11.8,
      baseElev: 0,
      color: '#cbd8ec',
      note: '',
      polygon: [
        { x: 0, y: 0 },
        { x: 24, y: 0 },
        { x: 24, y: 10 },
        { x: 12, y: 10 },
        { x: 12, y: 18 },
        { x: 0, y: 18 },
      ],
      insets: [
        { n: 0, s: 0, e: 0, w: 0 },
        { n: 0, s: 0, e: 0, w: 0 },
        { n: 1.5, s: 1.5, e: 1.5, w: 1.5 },
      ],
      roof: { type: 'flat', height: 0 },
    },
    {
      id: 'b-pitch',
      label: '坡顶展厅',
      mW: 16,
      mD: 12,
      ox: 28,
      oy: 4,
      layers: 2,
      floorH: 4.0,
      heights: [4.0, 4.0],
      mH: 8.0,
      baseElev: 0,
      color: '#d8cbb6',
      note: '',
      roof: { type: 'gable', height: 2.2 },
    },
  ],
  levels: [
    { id: 'l1', name: '1F', elev: 0 },
    { id: 'l2', name: '2F', elev: 4.2 },
    { id: 'l3', name: '3F', elev: 8.0 },
  ],
  rules: {},
  total_floor_area: 1200,
  created_at: '2026-12-30T10:00:00Z',
};

describe('facade-3d-builders', () => {
  it('能为 L 形多边形退台与坡屋顶体块构建完整 3D 立面模型并安全释放', () => {
    const spec = { ...FACADE_PRESETS[0]!, roofFinish: 'solar' as const, terraceCanopy: 'pergola' as const };
    const { root, bounds } = buildFacade3DScene({
      massing: polygonalMassing,
      floorPlan: null,
      spec,
      view: 'south',
      renderStyle: 'textured',
      showSuggestedOpenings: true,
      showEntourage: true,
    });

    expect(root.getObjectByName('Block_b-main')).toBeDefined();
    expect(root.getObjectByName('Block_b-pitch')).toBeDefined();
    expect(bounds.maxX).toBeGreaterThanOrEqual(44);
    expect(bounds.maxY).toBeGreaterThan(12);

    let meshCount = 0;
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) meshCount += 1;
    });
    expect(meshCount).toBeGreaterThan(40);

    disposeFacade3DGroup(root);
    expect(root.children).toHaveLength(0);
  });

  it('在全部 5 套预设、全部遮阳形式和剖切平面下均可稳定构建', () => {
    const clip = [new THREE.Plane(new THREE.Vector3(0, 0, -1), 10)];
    for (const preset of FACADE_PRESETS) {
      const { root } = buildFacade3DScene({
        massing: null,
        floorPlan: null,
        spec: preset,
        view: 'section-aa',
        renderStyle: preset.presetId === 'modern-minimal' ? 'clay' : 'textured',
        showSuggestedOpenings: true,
        showEntourage: true,
        sectionClipPlanes: clip,
      });
      expect(root.children.length).toBeGreaterThan(0);
      disposeFacade3DGroup(root);
    }
  });
});
