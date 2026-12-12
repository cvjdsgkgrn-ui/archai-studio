import { describe, expect, it } from 'vitest';

import { fillActuals } from '../../packages/core/src/schemas/deepen-backcheck-fill.js';
import type { BackcheckCriterion } from '../../packages/core/src/geometry/backcheck.js';

/**
 * 回校回填：把实测值按 label 配回 planBackcheck 产出的计划项。
 *   · 全填满 → filled 与 planned 等长、unanswered 为空数组；
 *   · 缺一半 → unanswered 恰好列出缺的那几个 label；
 *   · filled 的 actual 必须是 number（typeof 断言），不能是计划里的空串占位；
 *   · 空计划 → { filled: [], unanswered: [] }；
 *   · 空实测对象 → filled 为空、unanswered 等于全部 label。
 *
 * planned 直接用手写对象字面量，不跑 planBackcheck：
 * actual 用 `'' as unknown as number` 复刻计划阶段的占位，确保回填换掉的是真数字。
 */
function makePlanned(): BackcheckCriterion[] {
  return [
    { label: '主楼 构件数', expected: 128, actual: '' as unknown as number, kind: 'abs', unit: '个' },
    { label: '主楼 L1 层高', expected: 3600, actual: '' as unknown as number, kind: 'abs', unit: 'mm' },
    { label: '主楼 覆盖率', expected: 42.5, actual: '' as unknown as number, kind: 'pct', unit: '%' },
    { label: '正负零', expected: 0, actual: '' as unknown as number, kind: 'abs', unit: 'mm' },
  ];
}

describe('fillActuals', () => {
  it('全部 label 都有实测值：filled 与 planned 等长，unanswered 为空', () => {
    const planned = makePlanned();
    const measured = {
      '主楼 构件数': 131,
      '主楼 L1 层高': 3580,
      '主楼 覆盖率': 43.1,
      正负零: 12,
    };

    const { filled, unanswered } = fillActuals(planned, measured);

    expect(filled).toHaveLength(planned.length);
    expect(unanswered).toEqual([]);
  });

  it('缺一半实测值：unanswered 恰好列出缺的那几个 label', () => {
    const planned = makePlanned();
    const measured = {
      '主楼 构件数': 131,
      '主楼 覆盖率': 43.1,
    };

    const { filled, unanswered } = fillActuals(planned, measured);

    expect(unanswered).toEqual(['主楼 L1 层高', '正负零']);
    expect(filled.map((item) => item.label)).toEqual(['主楼 构件数', '主楼 覆盖率']);
  });

  it('filled 里每条的 actual 都是 number 类型', () => {
    const planned = makePlanned();
    const measured = {
      '主楼 构件数': 131,
      '主楼 L1 层高': 3580,
      '主楼 覆盖率': 43.1,
      正负零: 12,
    };

    const { filled } = fillActuals(planned, measured);

    expect(filled.length).toBeGreaterThan(0);
    for (const item of filled) {
      expect(typeof item.actual).toBe('number');
    }
    expect(filled.map((item) => item.actual)).toEqual([131, 3580, 43.1, 12]);
  });

  it('planned 为空：返回 { filled: [], unanswered: [] }', () => {
    expect(fillActuals([], { '主楼 构件数': 131 })).toEqual({ filled: [], unanswered: [] });
  });

  it('空对象作 measured：filled 为空，unanswered 等于全部 label', () => {
    const planned = makePlanned();

    const { filled, unanswered } = fillActuals(planned, {});

    expect(filled).toEqual([]);
    expect(unanswered).toEqual(planned.map((item) => item.label));
  });
});
