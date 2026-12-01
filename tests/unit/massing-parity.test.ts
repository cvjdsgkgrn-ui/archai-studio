import { describe, expect, it } from 'vitest';
import {
  parseSite,
  planZones,
  siteOf,
  deriveBlocks,
  normalizeBlocks,
  buildRules,
  gfaOf,
  footprintOf,
  projectIso,
  buildAxo,
} from '@archai/core';
import fixture from '../fixtures/parity/massing.json' with { type: 'json' };
import { decodeSpecial } from '../helpers/snapshot.js';

/**
 * 体块算法的对照基准快照。
 *
 * 层数、层高、GFA、容积率的口径一旦漂移，用户不会立刻发现，
 * 但导出的报告和报建数都会错。基准是 legacy 的真实输出。
 */
/** 深排序 + 还原快照里的特殊值（NaN/Infinity 在 JSON 里会退化成 null）。 */
function normalize(value: unknown): unknown {
  const decoded = decodeSpecial(value);
  if (Array.isArray(decoded)) return decoded.map(normalize);
  if (decoded && typeof decoded === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(decoded as Record<string, unknown>).sort()) {
      out[key] = normalize((decoded as Record<string, unknown>)[key]);
    }
    return out;
  }
  return decoded;
}

const BRIEF = '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。总建筑面积 3500㎡。基地 60×40 m，南侧临街。';
const SITE_TEXT = '基地 60m×40m，南侧临街';

type F = {
  siteOf: unknown;
  deriveBlocks: { blocks: unknown[] };
  normalized: unknown[];
  rules: unknown;
  gfa: unknown;
  footprint: unknown;
  summaries: { iso: { x: number; y: number }[]; axo: { length: number; head: string; tail: string } };
};
const FIX = fixture as F;

function buildInput() {
  const siteInfo = parseSite(SITE_TEXT, { width: 60, depth: 40 });
  const planned = planZones({ site: siteInfo, brief: BRIEF });
  return {
    site_w: siteInfo.width,
    site_d: siteInfo.depth,
    site_area: siteInfo.area,
    site_data: {},
    zones: planned.zones,
  };
}

describe('体块 · 对照基准', () => {
  it('siteOf 与基准一致', () => {
    expect(normalize(siteOf(buildInput() as never))).toEqual(normalize(FIX.siteOf));
  });

  it('deriveBlocks 的体块数与几何与基准一致', () => {
    const mine = deriveBlocks(buildInput() as never);
    expect(mine.blocks.length).toBe(FIX.deriveBlocks.blocks.length);
    expect(normalize(mine)).toEqual(normalize(FIX.deriveBlocks));
  });

  it('normalizeBlocks 的层高夹紧结果与基准一致', () => {
    const input = buildInput();
    const site = siteOf(input as never);
    const derived = deriveBlocks(input as never);
    expect(normalize(normalizeBlocks(derived.blocks as never, site as never))).toEqual(normalize(FIX.normalized));
  });

  it('buildRules 的面积与限高口径与基准一致', () => {
    const input = buildInput();
    const site = siteOf(input as never);
    const derived = deriveBlocks(input as never);
    const blocks = normalizeBlocks(derived.blocks as never, site as never);
    expect(normalize(buildRules(blocks as never, site as never, '基准项目', []))).toEqual(normalize(FIX.rules));
  });

  it('gfaOf 与 footprintOf 与基准一致', () => {
    const input = buildInput();
    const site = siteOf(input as never);
    const blocks = normalizeBlocks(deriveBlocks(input as never).blocks as never, site as never);
    expect(normalize(gfaOf(blocks as never))).toEqual(normalize(FIX.gfa));
    expect(normalize(footprintOf(blocks as never))).toEqual(normalize(FIX.footprint));
  });

  it('projectIso 单点投影与基准一致（含负值）', () => {
    const points: [number, number, number][] = [
      [0, 0, 0],
      [10, 0, 0],
      [0, 5, 0],
      [0, 0, 7],
      [28, 12, 22],
    ];
    const mine = points.map(([x, y, z]) => normalize(projectIso(x, y, z)));
    expect(mine).toEqual(normalize(FIX.summaries.iso));
  });

  it('buildAxo 的长度与首尾片段与基准一致', () => {
    const input = buildInput();
    const site = siteOf(input as never);
    const blocks = normalizeBlocks(deriveBlocks(input as never).blocks as never, site as never);
    const svg = buildAxo(blocks as never, site as never, 'massing');
    expect(svg.length).toBe(FIX.summaries.axo.length);
    expect(svg.slice(0, 120)).toBe(FIX.summaries.axo.head);
    expect(svg.slice(-80)).toBe(FIX.summaries.axo.tail);
  });
});