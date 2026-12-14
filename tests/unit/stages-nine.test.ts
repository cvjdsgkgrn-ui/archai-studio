import { describe, expect, it } from 'vitest';
import { STAGES } from '@archai/core';

describe('十阶段契约（@archai/core 唯一来源）', () => {
  it('阶段总数为 10', () => {
    expect(STAGES).toHaveLength(10);
  });

  it('第 1 个阶段是 site，第 2 个是 brief', () => {
    expect(STAGES[0]?.key).toBe('site');
    expect(STAGES[0]?.index).toBe(1);
    expect(STAGES[1]?.key).toBe('brief');
    expect(STAGES[1]?.index).toBe(2);
  });

  it('最后一个阶段是 deepen，序号 10', () => {
    const last = STAGES[STAGES.length - 1];
    expect(last).toBeDefined();
    expect(last?.key).toBe('deepen');
    expect(last?.index).toBe(10);
  });

  it('序号从 1 连续递增、无重复', () => {
    const indexes = STAGES.map((s) => s.index);
    expect(indexes).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(indexes).size).toBe(indexes.length);
  });

  it('所有 key 唯一', () => {
    const keys = STAGES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
