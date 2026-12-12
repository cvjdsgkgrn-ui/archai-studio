import { describe, expect, it } from 'vitest';
import { STAGES } from '@archai/core';

describe('九阶段契约（@archai/core 唯一来源）', () => {
  it('阶段总数为 9', () => {
    expect(STAGES).toHaveLength(9);
  });

  it('最后一个阶段是 deepen，序号 9', () => {
    const last = STAGES[STAGES.length - 1];
    expect(last).toBeDefined();
    expect(last?.key).toBe('deepen');
    expect(last?.index).toBe(9);
  });

  it('序号从 1 连续递增、无重复', () => {
    const indexes = STAGES.map((s) => s.index);
    expect(indexes).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(indexes).size).toBe(indexes.length);
  });

  it('所有 key 唯一', () => {
    const keys = STAGES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
