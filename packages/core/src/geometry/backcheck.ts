// 批量复核（backcheck）：把「期望值 vs 实测值」成组过一遍容差尺子。
// 供深化报告与验收脚本输出逐行结论，避免每处各写一遍比较与差值文案。
//
// 口径全部复用 tolerance.ts，本文件不另立一套：
//   · pct 行 ≡ withinPct(actual, expected, 5)，5 是百分数语义（5%，不是 0.05）。
//   · abs 行 ≡ withinAbs(actual, expected, 50)，expected/actual 按毫米传入；
//     无量纲小量级（如构件个数）可在该行传 absTolerance 覆盖这 50。
//   · delta 一律交给 formatDelta，符号、小数位、单位间距不在别处重写。
//   · NaN / Infinity 沿用 tolerance 的「量不出来」语义：verdict 为 fail，delta 为「—」。

import { formatDelta, withinAbs, withinPct } from './tolerance.js';

/** 复核项：kind 决定用哪把尺子；abs 行的 expected/actual 默认按毫米传入。 */
export interface BackcheckCriterion {
  /**
   * 机器可读的稳定标识：外部读回脚本（SketchUp / Rhino）按它匹配，不依赖 label 文案
   * ——体块改名、空格变动都不影响匹配。计划阶段每条都必带（见 deepen-backcheck-plan.ts）；
   * 历史调用方手写 criterion 时没有这个字段，故声明为可选，backcheckRows 也不参与比较。
   */
  code?: string;
  label: string;
  expected: number;
  actual: number;
  kind: 'pct' | 'abs';
  unit: string;
  /**
   * abs 行专用：自定义绝对容差，量纲同 expected/actual。
   * 不传则沿用毫米口径的 50；kind 为 pct 时忽略。
   */
  absTolerance?: number;
}

/** 复核结论：delta 是 actual - expected 的带单位文案。 */
export interface BackcheckRow {
  label: string;
  expected: number;
  actual: number;
  delta: string;
  verdict: 'ok' | 'fail';
}

export interface BackcheckInput {
  criteria: BackcheckCriterion[];
}

/** 相对容差：5%（百分数语义）。 */
const PCT_TOLERANCE = 5;

/** 绝对容差：50 mm。 */
const ABS_TOLERANCE_MM = 50;

/**
 * 批量复核：逐条判定并生成结论，顺序与入参一致。
 *
 * 返回新数组，不修改入参；空 criteria 返回空数组。
 */
export function backcheckRows(input: BackcheckInput): BackcheckRow[] {
  return input.criteria.map((criterion) => {
    const ok =
      criterion.kind === 'pct'
        ? withinPct(criterion.actual, criterion.expected, PCT_TOLERANCE)
        : withinAbs(
            criterion.actual,
            criterion.expected,
            criterion.absTolerance ?? ABS_TOLERANCE_MM,
          );

    const verdict: BackcheckRow['verdict'] = ok ? 'ok' : 'fail';

    return {
      label: criterion.label,
      expected: criterion.expected,
      actual: criterion.actual,
      delta: formatDelta(criterion.actual, criterion.expected, criterion.unit),
      verdict,
    };
  });
}
