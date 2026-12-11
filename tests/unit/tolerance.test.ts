import { describe, expect, it } from 'vitest';
import { withinPct, withinAbs, formatDelta } from '@archai/core';

/**
 * 容差口径的单测。
 *
 * 这三个函数是验收报告、深化单和界面共用的「同一把尺子」：
 * 判通过的边界、写差值的符号和单位，任何一处偏一点，三处数字就对不上。
 * 所以边界取「恰好」和「刚越界」两个点，而不是各挑一个宽松的中间值。
 */

describe('withinPct · 相对容差', () => {
  it('±5% 边界：恰好 5% 通过，刚越界不通过', () => {
    expect(withinPct(105, 100, 5)).toBe(true);
    expect(withinPct(95, 100, 5)).toBe(true);
    expect(withinPct(105.1, 100, 5)).toBe(false);
    expect(withinPct(94.9, 100, 5)).toBe(false);
  });

  it('expected 为 0：actual 必须也为 0', () => {
    expect(withinPct(0, 0, 5)).toBe(true);
    expect(withinPct(0.001, 0, 5)).toBe(false);
  });

  it('负容差是调用方的编程错误，一律不通过', () => {
    expect(withinPct(100, 100, -1)).toBe(false);
  });
});

describe('withinAbs · 绝对容差（毫米）', () => {
  it('±50 mm 边界：正好 50 通过，50.1 不通过', () => {
    expect(withinAbs(1050, 1000, 50)).toBe(true);
    expect(withinAbs(950, 1000, 50)).toBe(true);
    expect(withinAbs(1050.1, 1000, 50)).toBe(false);
    expect(withinAbs(949.9, 1000, 50)).toBe(false);
  });

  it('负容差同样不猜意图，直接不通过', () => {
    expect(withinAbs(1000, 1000, -1)).toBe(false);
  });
});

describe('formatDelta · 差值文案', () => {
  it('正负号与单位拼接', () => {
    expect(formatDelta(130, 10, 'mm')).toBe('+120 mm');
    expect(formatDelta(9.65, 10, 'm²')).toBe('-0.35 m²');
    // 百分号贴数字，其余单位空一格
    expect(formatDelta(0.5, 0, '%')).toBe('+0.50%');
    // 空单位不拖空格
    expect(formatDelta(1.234, 1, '')).toBe('+0.23');
  });

  it('按单位取整：mm 取整、m 三位、未知单位两位', () => {
    expect(formatDelta(10.5, 10, 'mm')).toBe('+1 mm');
    expect(formatDelta(9.6, 10, 'mm')).toBe('0 mm');
    expect(formatDelta(2.3456, 2, 'm')).toBe('+0.346 m');
    expect(formatDelta(105.1, 100, 'x')).toBe('+5.10 x');
  });

  it('恰好相等写 ±0，取整后为 0 不写符号，绝不出现 -0', () => {
    expect(formatDelta(10, 10, 'mm')).toBe('±0 mm');
    expect(formatDelta(9.999, 10, 'mm')).toBe('0 mm');
    // 输入本身是 -0，也不该写成 -0 mm（恰好相等一律按 ±0）
    expect(formatDelta(-0, 0, 'mm')).toBe('±0 mm');
    // 保留两位时同理：0.00 前面不带负号
    expect(formatDelta(1.004, 1, 'm²')).toBe('0.00 m²');
  });
});

describe('NaN / Infinity · 安全返回', () => {
  it('withinPct 任一参数非有限都判不通过', () => {
    expect(withinPct(NaN, 100, 5)).toBe(false);
    expect(withinPct(100, NaN, 5)).toBe(false);
    expect(withinPct(100, 100, NaN)).toBe(false);
    expect(withinPct(Infinity, 100, 5)).toBe(false);
    expect(withinPct(100, -Infinity, 5)).toBe(false);
  });

  it('withinAbs 任一参数非有限都判不通过', () => {
    expect(withinAbs(NaN, 1000, 50)).toBe(false);
    expect(withinAbs(1000, NaN, 50)).toBe(false);
    expect(withinAbs(1000, 1000, NaN)).toBe(false);
    expect(withinAbs(Infinity, 1000, 50)).toBe(false);
    expect(withinAbs(1000, Infinity, 50)).toBe(false);
  });

  it('formatDelta 非有限输入给破折号，不给像测量值的数字', () => {
    expect(formatDelta(NaN, 10, 'mm')).toBe('—');
    expect(formatDelta(10, NaN, 'mm')).toBe('—');
    expect(formatDelta(Infinity, 10, 'mm')).toBe('—');
    expect(formatDelta(10, -Infinity, 'mm')).toBe('—');
  });
});
