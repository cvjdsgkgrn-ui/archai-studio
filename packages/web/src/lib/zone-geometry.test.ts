import { describe, expect, it } from 'vitest';
import {
  MIN_M,
  clamp,
  nearestEdge,
  rectToZone,
  snapEdge,
  snapSpan,
  unionRect,
  zoneArea,
  zoneRect,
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
});
