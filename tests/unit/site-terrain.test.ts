import { describe, expect, it } from 'vitest';
import {
  extractTerrainFromVectorLayer,
  interpolateElevation,
  parseSpotLevelsCsv,
  summarizeTerrain,
  type SiteLayer,
  type Terrain,
} from '@archai/core';

describe('地形高程点与等高线基础', () => {
  it('解析 x,y,z 与 id,x,y,z 格式 CSV，自动跳过表头与注释行', () => {
    const csv = [
      '# 测绘高程点',
      'id,x,y,z',
      'P1, 0, 0, 10.5',
      'P2, 40, 0, 14.5',
      '20 30 12.25',
      'bad-line',
    ].join('\n');
    const result = parseSpotLevelsCsv(csv);
    expect(result.spotLevels).toEqual([
      { x: 0, y: 0, z: 10.5 },
      { x: 40, y: 0, z: 14.5 },
      { x: 20, y: 30, z: 12.25 },
    ]);
    expect(result.skipped).toBe(2);
    expect(result.warnings).toEqual([]);
  });

  it('统计高差、坡度并在高差 >= 3m 或坡度 >= 8% 时给出总图提醒', () => {
    const terrain: Terrain = {
      kind: 'contours',
      contours: [
        {
          elevation: 10,
          points: [
            { x: 0, y: 0 },
            { x: 0, y: 40 },
          ],
        },
        {
          elevation: 15,
          points: [
            { x: 40, y: 0 },
            { x: 40, y: 40 },
          ],
        },
      ],
      spotLevels: [{ x: 20, y: 20, z: 12.5 }],
      quality: '',
    };
    const stats = summarizeTerrain(terrain);
    expect(stats.minElevation).toBe(10);
    expect(stats.maxElevation).toBe(15);
    expect(stats.relief).toBe(5);
    expect(stats.avgSlopePercent).toBeGreaterThan(8);
    expect(stats.slopeGrade).toBe('moderate');
    expect(stats.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('从 DXF 矢量图层提取非零 Z 高程，默认跳过 z=0 平面线并按单位换算', () => {
    const layer: SiteLayer = {
      id: 'dxf-1',
      kind: 'dxf',
      name: 'topo.dxf',
      url: '',
      attachmentId: 1,
      width: 1,
      height: 1,
      transform: { scale: 0.001, rotation: 0, tx: 10, ty: 20 },
      opacity: 0.8,
      visible: true,
      locked: true,
      zIndex: 1,
      license: '',
      calibration: null,
      assetId: 'asset-1',
      assetRevision: 1,
      assetChecksum: 'abc',
      entityCount: 3,
      page: 1,
      pageCount: 1,
      pageRotation: 0,
      renderAttachmentId: null,
      vectors: [
        {
          type: 'polyline',
          layer: 'CONTOUR',
          points: [
            { x: 0, y: 0 },
            { x: 10000, y: 0 },
          ],
          closed: false,
          elevation: 12500,
        },
        {
          type: 'point',
          layer: 'SPOT',
          points: [{ x: 5000, y: 5000 }],
          closed: false,
          elevation: 13000,
        },
        {
          type: 'line',
          layer: 'ROAD',
          points: [
            { x: 0, y: 0 },
            { x: 1000, y: 1000 },
          ],
          closed: false,
          elevation: 0,
        },
      ],
      vectorLayers: [
        { name: 'CONTOUR', color: 2, visible: true, entityCount: 1, bounds: null },
        { name: 'SPOT', color: 3, visible: true, entityCount: 1, bounds: null },
        { name: 'ROAD', color: 7, visible: true, entityCount: 1, bounds: null },
      ],
      vectorSource: {
        format: 'dxf',
        units: 'mm',
        unitScale: 0.001,
        counts: [],
        warnings: [],
      },
    };

    const extracted = extractTerrainFromVectorLayer(layer);
    expect(extracted.skippedZero).toBe(1);
    expect(extracted.contours).toHaveLength(1);
    expect(extracted.contours[0]!.elevation).toBe(12.5);
    expect(extracted.contours[0]!.points).toEqual([
      { x: 10, y: 20 },
      { x: 20, y: 20 },
    ]);
    expect(extracted.spotLevels).toEqual([{ x: 15, y: 25, z: 13 }]);
  });

  it('IDW 高程插值在采样点处精确命中并在中点平滑过渡', () => {
    const terrain: Terrain = {
      kind: 'underlay',
      contours: [],
      spotLevels: [
        { x: 0, y: 0, z: 10 },
        { x: 20, y: 0, z: 20 },
      ],
      quality: '',
    };
    expect(interpolateElevation({ x: 0, y: 0 }, terrain)).toBe(10);
    expect(interpolateElevation({ x: 10, y: 0 }, terrain)).toBeCloseTo(15, 3);
    expect(interpolateElevation({ x: 0, y: 0 }, null)).toBeNull();
  });
});
