import { describe, expect, it } from 'vitest';
import { GROUP_DEFS, extractImageUrls, autoTag, scoreGroups, groupStoryboard } from '@archai/core';
import fixture from '../fixtures/parity/images.json' with { type: 'json' };
import { decodeSpecial } from '../helpers/snapshot.js';

/**
 * 图片抽取与自动归类的对照基准快照。
 *
 * 归类结果写进库（group_type）。改了词表，老项目与新项目的图片会分到不同组，
 * 用户会以为数据坏了 —— 所以词表与判定都要与基准一致。
 */
const HTML = '<img src="https://x/floor-plan.jpg" alt="平面图"><img src="https://x/model.jpg" alt="体块"><img src="https://x/site.jpg" alt="总平面">';
type F = {
  groups: { key: string; label: string }[];
  extracted: { src: string; alt: string }[];
  autoTag: [Record<string, unknown>, { group_type: string }][];
};
const FIX = fixture as F;

/** 深排序后解码：快照存的是排好序的形态，实现返回的是声明顺序，直接比会全是键序差异。 */
function canon(value: unknown): unknown {
  const d = decodeSpecial(value);
  if (Array.isArray(d)) return d.map(canon);
  if (d && typeof d === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(d as Record<string, unknown>).sort()) out[key] = canon((d as Record<string, unknown>)[key]);
    return out;
  }
  return d;
}

describe('图片管线 · 对照基准', () => {
  it('图组定义与基准一致（词表改了等于改归类口径）', () => {
    expect(canon(GROUP_DEFS)).toEqual(canon(FIX.groups));
  });

  it('extractImageUrls 抽出的地址与顺序与基准一致', () => {
    const mine = extractImageUrls(HTML);
    expect(canon(mine.map((m) => ({ src: m.src, alt: m.alt })))).toEqual(canon(FIX.extracted));
  });

  it('autoTag 的图组判定与基准一致', () => {
    for (const [input, expected] of FIX.autoTag) {
      expect(canon(autoTag(input as never)), JSON.stringify(input).slice(0, 40)).toEqual(canon(expected));
    }
  });

  it('scoreGroups 与 groupStoryboard 在同一批候选上不崩且结构稳定', () => {
    const mined = extractImageUrls(HTML);
    const scored = scoreGroups(mined as never);
    expect(Array.isArray(scored)).toBe(true);
    const board = groupStoryboard(mined as never);
    expect(typeof board).toBe('object');
  });
});