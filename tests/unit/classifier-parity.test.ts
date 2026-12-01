import { describe, expect, it } from 'vitest';
import { heuristicClassify } from '@archai/core';
import fixture from '../fixtures/parity/classifier.json' with { type: 'json' };

/**
 * 案例分类的对照基准快照。
 *
 * 分类结果写进库（category_shape / category_function），改了它会让老项目的
 * 分类与新项目不一致 —— 用户会以为数据坏了。所以拿 legacy 输出当基准。
 */
const F = fixture as { heuristic: [Record<string, unknown>, unknown][] };

describe('案例分类 · 对照基准', () => {
  it('heuristicClassify 在每种输入上一致', () => {
    for (const [input, expected] of F.heuristic) {
      expect(heuristicClassify(input as never), JSON.stringify(input).slice(0, 40)).toEqual(expected);
    }
  });
});
