// 回校回填：把实测值按 label 配回 planBackcheck 产出的计划项上。
//
// 为什么需要这一层：deepen-backcheck-plan.ts 的 actual 是 `'' as unknown as number` 占位，
// 而 geometry/backcheck.ts 的 BackcheckCriterion.actual 要求真数字。占位只在计划文件里写一次，
// 到了这里必须换成量出来的数；没量到的项不能凑数进 backcheckRows（否则空串会被当成 0 参与比较）。
// 所以本函数按「填进去」和「答不上来」两路返回，答不上来的交给调用方补量或标未完成。

import type { BackcheckCriterion } from '../geometry/backcheck.js';

/**
 * 把实测值按 label 配到计划项上。
 *
 * 规则：
 *   · planned 里的 label 在 measured 中有有限数字 → 产出一条 { label, expected, actual, kind, unit, absTolerance? }，
 *     actual 取自 measured，不复用计划里的空串占位；absTolerance 仅当计划项设了值时才带上。
 *   · 没有对应数字（缺失、非 number、NaN / Infinity）→ 不进 filled，label 记入 unanswered，
 *     由调用方决定补量还是判「量不出来」。
 *
 * 顺序与 planned 一致；filled 与 unanswered 合起来正好覆盖 planned 的每一项。
 * 纯函数：不修改 planned、不修改 measured，返回新数组。
 */
export function fillActuals(
  planned: readonly BackcheckCriterion[],
  measured: Readonly<Record<string, number>>,
): { filled: BackcheckCriterion[]; unanswered: string[] } {
  const filled: BackcheckCriterion[] = [];
  const unanswered: string[] = [];

  for (const item of planned) {
    // 不用 `measured[item.label] ?? undefined`：原型链上的键不算实测值，只认自有属性。
    const value = Object.prototype.hasOwnProperty.call(measured, item.label)
      ? measured[item.label]
      : undefined;

    if (typeof value !== 'number' || !Number.isFinite(value)) {
      unanswered.push(item.label);
      continue;
    }

    // 重建对象而不是展开 item：计划里的 actual 是空串占位，展开会把占位一起带进来。
    // 代价是字段必须逐个列出，新增字段时容易漏——这是已知的脆点（absTolerance 就漏过一次，
    // 导致设了 0 的项回落成默认 50mm 容差）。加字段时记得同步这里。
    // absTolerance 用带条件展开，保持「没设就不出现」的语义，与计划侧一致。
    filled.push({
      label: item.label,
      expected: item.expected,
      actual: value,
      kind: item.kind,
      unit: item.unit,
      ...(item.absTolerance === undefined ? {} : { absTolerance: item.absTolerance }),
    });
  }

  return { filled, unanswered };
}
