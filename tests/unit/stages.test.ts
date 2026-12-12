import { describe, expect, it } from 'vitest';
import { STAGES, stageByKey } from '@archai/core';

describe('阶段定义（@archai/core 唯一来源）', () => {
  it('阶段数等于最大序号，序号 1..N 连续', () => {
    // toHaveLength(STAGES.length) 恒真，改成和最大序号互校：漏写 index 或跳号都会被抓到。
    expect(STAGES).toHaveLength(STAGES[STAGES.length - 1]!.index);
    expect(STAGES.map((s) => s.index)).toEqual(STAGES.map((_, i) => i + 1));
  });

  it('key 唯一且可按 key 反查', () => {
    const keys = STAGES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(stageByKey('massing')?.label).toBe('体块');
    expect(stageByKey('nope')).toBeUndefined();
  });
});
