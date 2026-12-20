import { describe, expect, it } from 'vitest';
import {
  buildSvg,
  clipPolygonToRect,
  clipZonesToSite,
  normalizeSiteToZoning,
  planZones,
  polygonArea,
  zoneExceedsSite,
  type XY,
  type Zone,
} from '@archai/core';

describe('不规则场地红线与内洞裁剪 (site-clip)', () => {
  const lShape: XY[] = [
    { x: 0, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 20 },
    { x: 30, y: 20 },
    { x: 30, y: 40 },
    { x: 0, y: 40 },
  ]; // 60×40 外接框中去掉右上 30×20，净面积 1800 m²

  const trapezoid: XY[] = [
    { x: 10, y: 5 },
    { x: 70, y: 5 },
    { x: 55, y: 45 },
    { x: 10, y: 45 },
  ]; // 非零原点直角梯形，宽 60，高 40，净面积 (60+45)/2 * 40 = 2100 m²

  it('无洞轴对齐矩形原样返回，不影响旧分区基准', () => {
    const rect: XY[] = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 40 },
      { x: 0, y: 40 },
    ];
    const plan = planZones({ site: '基地 60×40m，南侧临街', brief: '小剧场' });
    const res = clipZonesToSite(plan.zones, rect);
    expect(res.clippedCount).toBe(0);
    expect(res.droppedCount).toBe(0);
    expect(res.holeAvoidedCount).toBe(0);
    expect(res.zones).toEqual(plan.zones);
  });

  it('L 形不规则场地裁剪后所有分区落入红线内，且面积之和与净用地一致', () => {
    const plan = planZones({
      site: '基地 60×40m，南侧临街',
      brief: '社区文化中心。展厅 400㎡、阅览 300㎡、咖啡 150㎡。',
    });
    const res = clipZonesToSite(plan.zones, lShape);
    expect(res.clippedCount + res.droppedCount).toBeGreaterThan(0);
    expect(res.zones.length).toBeGreaterThan(0);

    const totalArea = res.zones.reduce((sum, z) => sum + z.area, 0);
    expect(totalArea).toBeGreaterThan(1750);
    expect(totalArea).toBeLessThan(1850);

    for (const z of res.zones) {
      expect(zoneExceedsSite(z, lShape)).toBe(false);
    }
  });

  it('非零原点梯形场地正确对齐原点、裁剪出斜边并由 buildSvg 输出 polygon', () => {
    const norm = normalizeSiteToZoning(trapezoid);
    expect(norm).not.toBeNull();
    expect(norm!.isAxisAlignedRect).toBe(false);

    const fullZone: Zone = {
      id: 'z1',
      label: '主体',
      kind: 'volume',
      floors: 2,
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      area: 2400,
    };
    const res = clipZonesToSite([fullZone], trapezoid);
    expect(res.clippedCount).toBe(1);
    expect(res.zones).toHaveLength(1);
    expect(res.zones[0]!.polygon?.length).toBe(4);
    expect(res.zones[0]!.area).toBeCloseTo(2100, 0);
    expect(zoneExceedsSite(res.zones[0]!, trapezoid)).toBe(false);

    const svg = buildSvg({
      zones: res.zones,
      info: { width: 60, depth: 40, area: 2100 },
      boundary: trapezoid,
    });
    expect(svg).toContain('<polygon points=');
  });

  it('存在场地内洞时自动避让内洞，不侵入洞口范围', () => {
    const rect: XY[] = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 40 },
      { x: 0, y: 40 },
    ];
    const courtyardHole: XY[] = [
      { x: 25, y: 15 },
      { x: 35, y: 15 },
      { x: 35, y: 25 },
      { x: 25, y: 25 },
    ];
    const centerZone: Zone = {
      id: 'z1',
      label: '中央展厅',
      kind: 'volume',
      floors: 2,
      x: 20,
      y: 20,
      w: 60,
      h: 60,
      area: 864,
    };
    const res = clipZonesToSite([centerZone], rect, [courtyardHole]);
    expect(res.holeAvoidedCount).toBe(1);
    expect(res.zones).toHaveLength(1);
    expect(zoneExceedsSite(res.zones[0]!, rect, [courtyardHole])).toBe(false);
    expect(res.zones[0]!.area).toBeGreaterThan(200);
  });

  it('clipPolygonToRect 对凹多边形裁剪面积精确', () => {
    const norm = normalizeSiteToZoning(lShape)!;
    const clipped = clipPolygonToRect(norm.boundary, { x: 0, y: 0, w: 100, h: 100 });
    expect(polygonArea(clipped)).toBeCloseTo(7500, 1);
  });
});
