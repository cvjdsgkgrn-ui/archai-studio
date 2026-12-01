import { describe, expect, it } from 'vitest';
import { parseSite, planZones, siteOf, deriveBlocks, normalizeBlocks, defaultCut, pickDirection, buildSection, SECTION_DIRECTIONS } from '@archai/core';
import fixture from '../fixtures/parity/section.json' with { type: 'json' };
import { decodeSpecial } from '../helpers/snapshot.js';

/**
 * 剖面算法的对照基准快照。
 *
 * 「切线落在两块之间的缝里」是这块最容易错的边界 ——
 * 错了的后果是剖面上少画一个体块，而用户很难一眼看出来。
 */
function normalize(value: unknown): unknown {
  const d = decodeSpecial(value);
  if (Array.isArray(d)) return d.map(normalize);
  if (d && typeof d === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(d as Record<string, unknown>).sort()) out[key] = normalize((d as Record<string, unknown>)[key]);
    return out;
  }
  return d;
}

const BRIEF = '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。总建筑面积 3500㎡。基地 60×40 m，南侧临街。';
const SITE_TEXT = '基地 60m×40m，南侧临街';

type F = {
  directions: unknown;
  cutNs: unknown;
  cutEw: unknown;
  pickDirection: string;
  built: { svg: string; sliced: unknown[] };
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
  return { site, blocks };
}

describe('剖面 · 对照基准', () => {
  it('方向表与基准一致', () => {
    expect(normalize(SECTION_DIRECTIONS)).toEqual(normalize(FIX.directions));
  });

  it('defaultCut 的 ns / ew 切线位置与基准一致', () => {
    const { site, blocks } = fixtureBlocks();
    expect(normalize(defaultCut(site as never, 'ns', blocks as never))).toEqual(normalize(FIX.cutNs));
    expect(normalize(defaultCut(site as never, 'ew', blocks as never))).toEqual(normalize(FIX.cutEw));
  });

  it('pickDirection 自动选向与基准一致', () => {
    const { site, blocks } = fixtureBlocks();
    expect(pickDirection(site as never, blocks as never)).toBe(FIX.pickDirection);
  });

  it('buildSection 的切片、缝隙与 SVG 与基准一致', () => {
    const { site, blocks } = fixtureBlocks();
    const cut = defaultCut(site as never, 'ns', blocks as never);
    const mine = buildSection(blocks as never, site as never, '基准剖面', { direction: 'ns', cut });
    expect(mine.svg).toBe(FIX.built.svg);
    expect(normalize(mine.sliced)).toEqual(normalize(FIX.built.sliced));
  });
});
