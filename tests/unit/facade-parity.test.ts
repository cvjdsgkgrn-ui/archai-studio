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
      // 跨平台浮点 libm（macOS arm64 vs Linux x64 glibc）在原始三角函数第 16 位有效数字偶有 1 ULP 差异，
      // 仅在冻结基准的 darwin 平台做原始 JSON 指纹断言；其余平台严格断言结构、参数与首片浮点容差。
      if (process.platform === 'darwin') {
        expect(digestOf({ faces: built.faces, fins: built.fins, params: built.params }), style).toEqual(
          expected.digest,
        );
        expect((built.faces ?? [])[0], style).toEqual(expected.firstFace);
      } else {
        const actualFirst = (built.faces ?? [])[0] as Array<{ x: number; y: number; z: number }>;
        const expectFirst = expected.firstFace as Array<{ x: number; y: number; z: number }>;
        expect(actualFirst.length, style).toBe(expectFirst.length);
        actualFirst.forEach((pt, idx) => {
          expect(pt.x, `${style}[${idx}].x`).toBeCloseTo(expectFirst[idx]!.x, 11);
          expect(pt.y, `${style}[${idx}].y`).toBeCloseTo(expectFirst[idx]!.y, 11);
          expect(pt.z, `${style}[${idx}].z`).toBeCloseTo(expectFirst[idx]!.z, 11);
        });
      }
    }
  });
});