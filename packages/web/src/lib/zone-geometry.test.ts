import { describe, expect, it } from 'vitest';
import {
  MIN_M,
  addCorridorSpacing,
  clamp,
  distributeRects,
  nearestEdge,
  polygonAreaPct,
  rectToZone,
  rectsIntersect,
  snapEdge,
  snapSpan,
  unionRect,
  updateZonePolygon,
  zoneArea,
  zoneRect,
  zoneShapePreset,
  zonesOverlap,
} from './zone-geometry.js';

describe('zone geometry', () => {
  it('面积按基地比例计算并保留一位小数', () => {
    expect(zoneArea(30, 25, 1000)).toBe(75);
    expect(zoneArea(13.33, 7.41, 1000)).toBe(9.9);
  });

  it('边缘吸附优先取阈值内最近的目标，超阈值落 0.5 m 网格', () => {
    expect(nearestEdge(9.6, [10, 20])).toBe(10);
    expect(nearestEdge(7.4, [10, 20])).toBeNull();
    expect(snapEdge(9.6, [10])).toBe(10);
    expect(snapEdge(7.4, [10])).toBe(7.5);
  });

  it('平移吸附比较左右两侧，取更近的一侧', () => {
    expect(snapSpan(9.6, 4, [10])).toBe(10); // 左边贴 10
    expect(snapSpan(16.2, 4, [20])).toBe(16); // 右边贴 20
    expect(snapSpan(3.2, 4, [10])).toBe(3); // 都没命中落网格
  });

  it('夹紧不会越过上下界', () => {
    expect(clamp(-2, 0, 10)).toBe(0);
    expect(clamp(12, 0, 10)).toBe(10);
    expect(clamp(4, 0, 10)).toBe(4);
  });

  it('归一化与米制互相换算，矩形不越界时保持可逆', () => {
    const siteW = 40;
    const siteD = 25;
    const rect = zoneRect({ x: 25, y: 20, w: 30, h: 20 }, siteW, siteD);
    expect(rect).toEqual({ x: 10, y: 5, w: 12, h: 5 });

    const zone = rectToZone({ x: 25, y: 20, w: 30, h: 20, area: 0 }, rect, siteW, siteD, 1000);
    expect(zone.x).toBe(25);
    expect(zone.y).toBe(20);
    expect(zone.w).toBe(30);
    expect(zone.h).toBe(20);
    expect(zone.area).toBe(60);
  });

  it('最小边长常量与后端一致，避免 UI 允许拖出 0 宽', () => {
    expect(MIN_M).toBe(1);
  });

  it('多选外接框覆盖全部矩形', () => {
    const union = unionRect([
      { x: 2, y: 3, w: 4, h: 2 },
      { x: 10, y: 1, w: 5, h: 8 },
    ]);
    expect(union).toEqual({ x: 2, y: 1, w: 13, h: 8 });
    expect(unionRect([])).toBeNull();
  });

  it('rectsIntersect 准确判断框选矩形与分区是否相交', () => {
    const marquee = { x: 5, y: 5, w: 10, h: 10 };
    expect(rectsIntersect(marquee, { x: 10, y: 10, w: 8, h: 8 })).toBe(true);
    expect(rectsIntersect(marquee, { x: 15, y: 5, w: 5, h: 5 })).toBe(false);
    expect(rectsIntersect(marquee, { x: 0, y: 0, w: 4, h: 4 })).toBe(false);
  });

  it('distributeRects 锁定首尾并沿水平/垂直轴均匀分配间距', () => {
    const h = distributeRects(
      [
        { id: 'c', rect: { x: 20, y: 0, w: 4, h: 4 } },
        { id: 'a', rect: { x: 0, y: 0, w: 4, h: 4 } },
        { id: 'b', rect: { x: 5, y: 0, w: 4, h: 4 } },
      ],
      'horizontal',
    );
    expect(h.a!.x).toBe(0);
    expect(h.b!.x).toBe(10);
    expect(h.c!.x).toBe(20);

    const v = distributeRects(
      [
        { id: 'a', rect: { x: 0, y: 0, w: 4, h: 2 } },
        { id: 'b', rect: { x: 0, y: 3, w: 4, h: 4 } },
        { id: 'c', rect: { x: 0, y: 12, w: 4, h: 2 } },
      ],
      'vertical',
    );
    expect(v.a!.y).toBe(0);
    expect(v.b!.y).toBe(5);
    expect(v.c!.y).toBe(12);
  });

  it('polygonAreaPct / updateZonePolygon / zoneShapePreset 正确处理非矩形轮廓与真实面积', () => {
    const base: { x: number; y: number; w: number; h: number; area: number; polygon?: { x: number; y: number }[] } = {
      x: 10,
      y: 10,
      w: 40,
      h: 40,
      area: 160,
    };
    const lZone = zoneShapePreset(base, 'l-shape', 1000);
    expect(lZone.polygon).toHaveLength(6);
    expect(lZone.area).toBeLessThan(160);
    expect(polygonAreaPct(lZone.polygon!)).toBeCloseTo(1600 * (1 - 0.42 * 0.42), 0);

    const moved = updateZonePolygon(
      lZone,
      [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 20 },
      ],
      1000,
    );
    expect(moved.area).toBe(20);
    expect(moved.x).toBe(0);
    expect(moved.w).toBe(20);

    const backRect = zoneShapePreset(lZone, 'rect', 1000);
    expect(backRect.polygon).toBeUndefined();
    expect(backRect.area).toBe(160);
  });

  it('zonesOverlap 对嵌入 L 形缺口内的庭院不误报重叠，对真实相交则报错', () => {
    const lZone = zoneShapePreset({ x: 10, y: 10, w: 40, h: 40, area: 0 }, 'l-shape', 1000);
    const courtyard = { x: 35, y: 35, w: 14, h: 14, area: 19.6 };
    const realHit = { x: 15, y: 15, w: 10, h: 10, area: 10 };
    expect(zonesOverlap(lZone, courtyard)).toBe(false);
    expect(zonesOverlap(lZone, realHit)).toBe(true);
  });

  it('addCorridorSpacing 在相邻分区之间收缩留出路网间距', () => {
    const z1 = { x: 0, y: 0, w: 50, h: 50, area: 250 };
    const z2 = { x: 50, y: 0, w: 50, h: 50, area: 250 };
    const spaced = addCorridorSpacing([z1, z2], 4, 40, 40, 1600);
    expect(spaced[0]!.x + spaced[0]!.w).toBeLessThan(spaced[1]!.x);
  });

  it('zoneShapePreset capsule 生成 12 顶点平滑圆角流线分区', () => {
    const base: { x: number; y: number; w: number; h: number; area: number; polygon?: { x: number; y: number }[] } = {
      x: 10,
      y: 10,
      w: 40,
      h: 30,
      area: 120,
    };
    const z = zoneShapePreset(base, 'capsule', 1000);
    expect(z.polygon).toHaveLength(12);
    expect(z.area).toBeLessThan(120);
  });
});
