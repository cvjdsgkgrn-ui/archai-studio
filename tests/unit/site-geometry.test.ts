import { describe, expect, it } from 'vitest';
import {
  boundsOfPoints,
  closestPointOnSegment,
  defaultExtent,
  normalizePolygon,
  pointInPolygon,
  pointInSite,
  polygonArea,
  polygonCentroid,
  polygonPerimeter,
  polygonSelfIntersects,
  rectToPolygon,
} from '@archai/core';

describe('场地多边形几何', () => {
  it('矩形面积/周长/包围盒按米算', () => {
    const rect = rectToPolygon(0, 0, 60, 40);
    expect(polygonArea(rect)).toBe(2400);
    expect(polygonPerimeter(rect)).toBe(200);
    expect(boundsOfPoints(rect)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 60,
      maxY: 40,
      width: 60,
      height: 40,
    });
    expect(polygonCentroid(rect)).toEqual({ x: 30, y: 20 });
  });

  it('不规则五边形面积不等于外接矩形，算法按顶点算', () => {
    const polygon = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 42, y: 18 },
      { x: 18, y: 26 },
      { x: 0, y: 12 },
    ];
    expect(polygonArea(polygon)).toBeCloseTo(762, 6);
    expect(polygonArea(polygon)).toBeLessThan(42 * 26);
  });

  it('归一化去掉连续重复点与末尾闭合点，但不改形状', () => {
    expect(
      normalizePolygon([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 8 },
        { x: 0, y: 8 },
        { x: 0, y: 0 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 8 },
      { x: 0, y: 8 },
    ]);
  });

  it('边界上的点算内部，洞里的点算外部', () => {
    const boundary = rectToPolygon(0, 0, 60, 40);
    const hole = rectToPolygon(20, 15, 10, 10);
    expect(pointInPolygon({ x: 0, y: 0 }, boundary)).toBe(true);
    expect(pointInPolygon({ x: 30, y: 20 }, boundary)).toBe(true);
    expect(pointInSite({ x: 25, y: 20 }, boundary, [hole])).toBe(false);
    expect(pointInSite({ x: 10, y: 10 }, boundary, [hole])).toBe(true);
  });

  it('自交检测抓得到蝴蝶结，正常矩形不误报', () => {
    expect(polygonSelfIntersects(rectToPolygon(0, 0, 10, 10))).toBe(false);
    expect(
      polygonSelfIntersects([
        { x: 0, y: 0 },
        { x: 10, y: 10 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
      ]),
    ).toBe(true);
  });

  it('点到线段最近点用于双击边线插点', () => {
    expect(closestPointOnSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toEqual({
      x: 5,
      y: 0,
    });
    expect(closestPointOnSegment({ x: -5, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toEqual({
      x: 0,
      y: 0,
    });
  });

  it('默认出图范围按包围盒外扩 10 m', () => {
    const extent = defaultExtent(rectToPolygon(0, 0, 60, 40));
    expect(extent).toHaveLength(4);
    expect(boundsOfPoints(extent)).toMatchObject({
      minX: -10,
      minY: -10,
      maxX: 70,
      maxY: 50,
      width: 80,
      height: 60,
    });
  });
});
