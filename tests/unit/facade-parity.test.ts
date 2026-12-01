import { describe, expect, it } from 'vitest';
import { parseSite, planZones, siteOf, deriveBlocks, normalizeBlocks, buildFacade, FACADE_DEFAULTS } from '@archai/core';
import fixture from '../fixtures/parity/facade.json' with { type: 'json' };
import { digestOf } from '../helpers/snapshot.js';

/**
 * 参数化表皮的对照基准快照。
 *
 * 逐面片坐标有 800KB+，不适合进仓库；这里比对「面数 + 内容指纹 + 第一片」。
 * 面片几何的字节级一致由 export.json 的 OBJ/DXF 负责，两者配合才完整。
 */
const BRIEF = '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。总建筑面积 3500㎡。基地 60×40 m，南侧临街。';
const SITE_TEXT = '基地 60m×40m，南侧临街';

type Built = {
  style?: string;
  params?: unknown;
  faces?: unknown[];
  facesCount?: number;
  fins?: number;
};
type F = {
  defaults: unknown;
  styles: [
    string,
    {
      facesCount: number;
      fins: number;
      params: unknown;
      digest: { length: number; fnv1a: string };
      firstFace: unknown;
    },
  ][];
};

const FIX = fixture as F;

function fixtureBlocks() {
  const siteInfo = parseSite(SITE_TEXT, { width: 60, depth: 40 });
  const planned = planZones({ site: siteInfo, brief: BRIEF });
  const input = {
    site_w: siteInfo.width, site_d: siteInfo.depth, site_area: siteInfo.area, site_data: {}, zones: planned.zones,
  };
  const site = siteOf(input as never);
  const blocks = normalizeBlocks(deriveBlocks(input as never).blocks as never, site as never);
  return blocks;
}

describe('参数化表皮 · 对照基准', () => {
  it('默认参数与基准一致（改默认值等于改所有项目的立面）', () => {
    expect(FACADE_DEFAULTS).toEqual(FIX.defaults);
  });

  it('三种风格的面数、指纹与首片与基准一致', () => {
    const block = fixtureBlocks()[0];
    expect(block, '基准需要至少一个体块').toBeTruthy();
    for (const [style, expected] of FIX.styles) {
      const built = buildFacade(block!, { style } as never) as Built;
      expect(built.facesCount, style).toBe(expected.facesCount);
      expect(built.fins, style).toBe(expected.fins);
      // 参数归一化也要一致：夹紧区间变了，立面形态就变了
      expect(built.params, style).toEqual(expected.params);
      // 指纹只算 faces / fins / params，与采集端同一份实现
      expect(digestOf({ faces: built.faces, fins: built.fins, params: built.params }), style).toEqual(
        expected.digest,
      );
      expect((built.faces ?? [])[0], style).toEqual(expected.firstFace);
    }
  });
});