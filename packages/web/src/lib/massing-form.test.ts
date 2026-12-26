import { describe, expect, it } from 'vitest';
import {
  buildPolygonRoofTriangles,
  buildRoofTriangles,
  facadeQuadsToPositions,
  normalizeRoof,
  normalizeRotDeg,
} from './massing-form.js';

describe('massing-form', () => {
  it('normalizeRotDeg 将角度归一化到 [-180, 180]', () => {
    expect(normalizeRotDeg(undefined)).toBe(0);
    expect(normalizeRotDeg(45)).toBe(45);
    expect(normalizeRotDeg(270)).toBe(-90);
    expect(normalizeRotDeg(-200)).toBe(160);
    expect(normalizeRotDeg(180)).toBe(180);
  });

  it('normalizeRoof 兜底类型并钳制坡高', () => {
    expect(normalizeRoof(null)).toEqual({ type: 'flat', height: 2.4 });
    expect(normalizeRoof({ type: 'gable', height: 30 })).toEqual({ type: 'gable', height: 15 });
    expect(normalizeRoof({ type: 'hip', height: 0.1 })).toEqual({ type: 'hip', height: 0.5 });
  });

  it('buildRoofTriangles 对平屋顶返回空数组，对单坡/双坡/四坡返回闭合三角面', () => {
    expect(buildRoofTriangles(0, 0, 20, 12, 10, { type: 'flat', height: 3 }).length).toBe(0);

    const shed = buildRoofTriangles(0, 0, 20, 12, 10, { type: 'shed', height: 3 });
    expect(shed.length).toBe(6 * 9); // 2 个矩形面(4三角) + 2 个侧三角

    const gable = buildRoofTriangles(0, 0, 20, 12, 10, { type: 'gable', height: 3.5 });
    expect(gable.length).toBe(6 * 9); // 2 个坡面(4三角) + 2 个山墙三角

    const hip = buildRoofTriangles(0, 0, 20, 12, 10, { type: 'hip', height: 3 });
    expect(hip.length).toBe(6 * 9); // 2 个梯形坡面(4三角) + 2 个三角坡面

    const pyramid = buildRoofTriangles(0, 0, 12, 12, 8, { type: 'hip', height: 4 });
    expect(pyramid.length).toBe(4 * 9); // 正方形退化为 4 三角四棱锥

    let maxY = -Infinity;
    let minY = Infinity;
    for (let i = 1; i < gable.length; i += 3) {
      maxY = Math.max(maxY, gable[i]!);
      minY = Math.min(minY, gable[i]!);
    }
    expect(minY).toBe(10);
    expect(maxY).toBe(13.5);
  });

  it('buildPolygonRoofTriangles 贴合异形多边形生成单坡与质心四坡屋顶', () => {
    const lShape = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 20 },
      { x: 0, y: 20 },
    ];
    expect(buildPolygonRoofTriangles(lShape, 10, { type: 'flat', height: 3 }).length).toBe(0);

    const hip = buildPolygonRoofTriangles(lShape, 10, { type: 'hip', height: 4 });
    expect(hip.length).toBe(lShape.length * 9);

    const shed = buildPolygonRoofTriangles(lShape, 10, { type: 'shed', height: 3 });
    expect(shed.length).toBe(lShape.length * 3 * 9); // 每条边 1 顶面三角 + 2 围裙三角
  });

  it('facadeQuadsToPositions 将 core z-up 坐标映射为 Three.js y-up', () => {
    const pos = facadeQuadsToPositions([
      [
        { x: 1, y: 2, z: 3 },
        { x: 4, y: 5, z: 6 },
        { x: 7, y: 8, z: 9 },
        { x: 10, y: 11, z: 12 },
      ],
    ]);
    expect(pos.length).toBe(18);
    expect(Array.from(pos.slice(0, 9))).toEqual([1, 3, 2, 4, 6, 5, 7, 9, 8]);
    expect(Array.from(pos.slice(9, 18))).toEqual([1, 3, 2, 7, 9, 8, 10, 12, 11]);
  });
});
