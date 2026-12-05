import { describe, expect, it } from 'vitest';
import { roundtrip } from '../../packages/core/src/schemas/deepen-roundtrip.js';

/**
 * 深化指令稳定序列化的三条契约：
 *   1. 同一输入重复调用，输出逐字节相同（可做缓存键 / 幂等校验）；
 *   2. 对象键序被打乱不改变输出（数组顺序是语义，必须保留）；
 *   3. 非法对象在序列化前就被 schema 拦下并抛错。
 *
 * 只钉字符串相等与「是否抛错」，不钉报错文案 —— 文案随 zod 版本变，不算回归。
 */
const VALID = {
  version: 'archai-deepen/1',
  projectId: 'p-001',
  units: 'mm',
  datum: { level: '±0.000', elevation: 0 },
  tolerance: { areaPct: 5, heightPct: 5, coveragePct: 5, elevationMm: 50 },
  blocks: [
    {
      id: 'b1',
      name: '观众厅',
      floors: [
        { level: '±0.000', heightMm: 6000, components: [{ id: 'c1', type: 'wall', qty: 4 }] },
        { level: '+3.600', heightMm: 4200, components: [{ id: 'c2', type: 'column', qty: 8 }] },
      ],
    },
  ],
};

/** 递归反转每一层对象的键序；数组保持原顺序（reverse 只作用于 entries，不碰元素）。 */
function reversedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reversedKeys);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([key, item]) => [key, reversedKeys(item)]),
    );
  }
  return value;
}

describe('deepen roundtrip', () => {
  it('同一输入连续两次调用，输出完全相同', () => {
    const first = roundtrip(VALID);
    const second = roundtrip(VALID);
    expect(second).toBe(first);
  });

  it('键顺序被打乱后，序列化结果与原对象一致', () => {
    const original = roundtrip(VALID);
    const shuffled = reversedKeys(VALID);

    // 先确认键序确实变了，否则下面的相等断言可能只是空转。
    expect(JSON.stringify(shuffled)).not.toBe(JSON.stringify(VALID));
    expect(roundtrip(shuffled)).toBe(original);
  });

  it('非法对象抛错', () => {
    expect(() => roundtrip({ ...VALID, version: 'archai-deepen/2' })).toThrow();
    expect(() => roundtrip({ ...VALID, units: 'cm' })).toThrow();
    expect(() =>
      roundtrip({ ...VALID, datum: { level: '±0.000', elevation: 200000 } }),
    ).toThrow();
  });
});
