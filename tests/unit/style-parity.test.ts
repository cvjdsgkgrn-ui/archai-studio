import { describe, expect, it } from 'vitest';
import { STYLE_DIMS, scoreStyle } from '@archai/core';
import fixture from '../fixtures/parity/style.json' with { type: 'json' };
import { decodeSpecial } from '../helpers/snapshot.js';

/**
 * 风格评分的对照基准快照。
 *
 * 打分是确定性的：同一份任务书每次结果相同。基准是 legacy 的真实输出，
 * 所以「相等」意味着文案词表与权重都没漂。
 */
const BRIEF = '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。总建筑面积 3500㎡。基地 60×40 m，南侧临街。';
const FIX = fixture as { dims: { key: string; label: string }[]; scored: unknown };

describe('风格评分 · 对照基准', () => {
  it('维度表与基准一致（改维度等于改六维口径）', () => {
    expect(STYLE_DIMS.map((d) => ({ key: d.key, label: d.label }))).toEqual(FIX.dims);
  });

  it('同一份任务书的评分与基准一致', () => {
    expect(decodeSpecial(scoreStyle(BRIEF))).toEqual(decodeSpecial(FIX.scored));
  });
});
