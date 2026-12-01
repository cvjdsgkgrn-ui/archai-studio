import { describe, expect, it } from 'vitest';
import { STAGES, stageByKey } from '@archai/core';

describe('阶段定义（@archai/core 唯一来源）', () => {
  it('八阶段，序号 1..8 连续', () => {
    expect(STAGES).toHaveLength(8);
    expect(STAGES.map((s) => s.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('key 唯一且可按 key 反查', () => {
    const keys = STAGES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(stageByKey('massing')?.label).toBe('体块');
    expect(stageByKey('nope')).toBeUndefined();
  });
});
