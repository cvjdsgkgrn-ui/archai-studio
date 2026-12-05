import { describe, expect, it } from 'vitest';
import { backcheckRows } from '@archai/core';
import type { BackcheckCriterion } from '@archai/core';

/**
 * backcheckRows 的批量复核单测。
 *
 * 它把「期望 vs 实测」成组过容差尺子，是深化报告与验收脚本的逐行结论来源。
 * 这里只钉判定边界：容差内全 ok、越界的那一项单独 fail、标高 ±50 mm 的
 * 「恰好与刚越界」两点、以及空入参的空输出。
 */

/** pct 行：expected/actual 按同一计量单位传，容差固定 5%（百分数语义）。 */
const pctRow = (
  label: string,
  expected: number,
  actual: number,
  unit = '%',
): BackcheckCriterion => ({ label, expected, actual, kind: 'pct', unit });

/** abs 行：expected/actual 按毫米传，容差固定 50 mm。 */
const absRow = (label: string, expected: number, actual: number): BackcheckCriterion => ({
  label,
  expected,
  actual,
  kind: 'abs',
  unit: 'mm',
});

describe('backcheckRows · 批量复核', () => {
  it('全部落在容差内时，每一行都是 ok，且顺序与入参一致', () => {
    const rows = backcheckRows({
      criteria: [
        pctRow('绿地率', 100, 104), // +4%，在 5% 内
        pctRow('容积率', 100, 95.5), // -4.5%，在 5% 内
        absRow('檐口标高', 1000, 1020), // +20 mm，在 50 mm 内
      ],
    });

    expect(rows.map((row) => row.verdict)).toEqual(['ok', 'ok', 'ok']);
    expect(rows.map((row) => row.label)).toEqual(['绿地率', '容积率', '檐口标高']);
    // 判定之外，原值原样带回，供报告直接引用
    expect(rows[1]).toMatchObject({ expected: 100, actual: 95.5, verdict: 'ok' });
  });

  it('只有超出 5% 的那一项 fail，其余仍 ok', () => {
    const rows = backcheckRows({
      criteria: [
        pctRow('绿地率', 100, 102), // +2%，ok
        pctRow('建筑密度', 100, 106), // +6%，越界
        pctRow('容积率', 100, 98), // -2%，ok
      ],
    });

    expect(rows.map((row) => row.verdict)).toEqual(['ok', 'fail', 'ok']);
    expect(rows.filter((row) => row.verdict === 'fail').map((row) => row.label)).toEqual([
      '建筑密度',
    ]);
  });

  it('标高差 50.1 mm 判 fail，差 49.9 mm 判 ok', () => {
    const rows = backcheckRows({
      criteria: [absRow('屋面标高', 1000, 1050.1), absRow('地面标高', 1000, 1049.9)],
    });

    expect(rows.map((row) => row.verdict)).toEqual(['fail', 'ok']);
    // mm 差值文案取整到整数，50.1 与 49.9 都显示「+50 mm」：
    // 是否越界只能看 verdict，不能从 delta 的字面数字反推。
    expect(rows.map((row) => row.delta)).toEqual(['+50 mm', '+50 mm']);
  });

  it('空 criteria 返回空数组', () => {
    expect(backcheckRows({ criteria: [] })).toEqual([]);
  });
});
