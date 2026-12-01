import { describe, expect, it } from 'vitest';
import { parseSite, planZones, buildSvg } from '@archai/core';
import fixture from '../fixtures/parity/zoning.json' with { type: 'json' };
import { decodeSpecial } from '../helpers/snapshot.js';

/**
 * 分区算法的对照基准快照。
 *
 * 分区是整个应用的骨架：它错了，体块、剖面、导出全错。
 * 基准是 legacy 在固定任务书上的真实输出，所以「相等」这句话是有内容的。
 *
 * 深排序后比对：键序不该影响结论，但值的差异一个都不能放过。
 */
/**
 * 深排序 + 还原快照里的特殊值。
 *
 * 快照用 {__t:'undef'} 之类的标记表示 JSON 存不下的值（undefined / NaN / Infinity）。
 * 不还原的话，快照里的标记会和实现返回的 undefined 不相等 —— 看起来像实现变了，
 * 实际是解码没做。
 */
function normalize(value: unknown): unknown {
  const d = decodeSpecial(value);
  if (Array.isArray(d)) return d.map(normalize);
  if (d && typeof d === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(d as Record<string, unknown>).sort()) {
      out[key] = normalize((d as Record<string, unknown>)[key]);
    }
    return out;
  }
  return d;
}

const BRIEF = '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。总建筑面积 3500㎡。基地 60×40 m，南侧临街。';
const SITE_TEXT = '基地 60m×40m，南侧临街';

type F = { parseSite: unknown; planZones: unknown; svg: string };
const FIX = fixture as F;

describe('分区 · 对照基准', () => {
  it('parseSite 与基准一致', () => {
    expect(normalize(parseSite(SITE_TEXT, { width: 60, depth: 40 }))).toEqual(normalize(FIX.parseSite));
  });

  it('planZones 的分区与面积口径与基准一致', () => {
    const siteInfo = parseSite(SITE_TEXT, { width: 60, depth: 40 });
    const mine = planZones({ site: siteInfo, brief: BRIEF });
    expect(normalize(mine)).toEqual(normalize(FIX.planZones));
  });

  it('buildSvg 与基准逐字节相等（图上的坐标就是算法结论）', () => {
    const siteInfo = parseSite(SITE_TEXT, { width: 60, depth: 40 });
    const mine = planZones({ site: siteInfo, brief: BRIEF });
    expect(buildSvg(mine)).toBe(FIX.svg);
  });
});