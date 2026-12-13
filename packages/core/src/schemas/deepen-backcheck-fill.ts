// 回校回填：把实测值按 code（优先）或 label 配回 planBackcheck 产出的计划项上。
//
// 为什么需要这一层：deepen-backcheck-plan.ts 的 actual 是 `'' as unknown as number` 占位，
// 而 geometry/backcheck.ts 的 BackcheckCriterion.actual 要求真数字。占位只在计划文件里写一次，
// 到了这里必须换成量出来的数；没量到的项不能凑数进 backcheckRows（否则空串会被当成 0 参与比较）。
// 所以本函数按「填进去」和「答不上来」两路返回，答不上来的交给调用方补量或标未完成。

import type { BackcheckCriterion } from '../geometry/backcheck.js';

/** 只认自有属性：原型链上的键不算实测值。 */
function pickOwn(measured: Readonly<Record<string, number>>, key: string): number | undefined {
  return Object.prototype.hasOwnProperty.call(measured, key) ? measured[key] : undefined;
}

/**
 * 把实测值配到计划项上，键按 code 优先、label 兜底。
 *
 * 为什么 code 优先：label 是给人看的中文字符串（「主楼 构件数」），体块改名、空格或措辞一变
 * 就配不上；code 由 block.id 派生（见 deepen-backcheck-plan.ts），不随文案变化、全表唯一，
 * 外部读回脚本（SketchUp / Rhino）按 code 导出即可。label 只作为历史调用方（手写 criterion、
 * 前端表格仍按 label 存值）的兼容退路。
 *
 * 规则：
 *   · 先看 measured 有没有 item.code 这个键，有就用它的值；没有再看 item.label；
 *   · 拿到有限数字 → 产出一条 { code?, label, expected, actual, kind, unit, absTolerance? }，
 *     actual 取自 measured，不复用计划里的空串占位；absTolerance 仅当计划项设了值时才带上。
 *   · 取不到有限数字（缺失、非 number、NaN / Infinity）→ 不进 filled，标识记入 unanswered，
 *     由调用方决定补量还是判「量不出来」。unanswered 写 code（外部脚本认 code），
 *     仅当这条本来就没 code（历史手写 criterion）时退回 label。
 *
 * 命中即定：只要 code 键存在就用它，即使值不合法也不再回退 label——同一条两种键各有一个值时，
 * 静默挑能用的那个会把「按 code 量错了」掩盖成通过。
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
    // 不用 `measured[key] ?? undefined`：原型链上的键不算实测值，只认自有属性。
    // code 存在且实测里有这个键就用它；否则落到 label（没有 code 的历史项也走这条）。
    const value =
      item.code !== undefined && Object.prototype.hasOwnProperty.call(measured, item.code)
        ? measured[item.code]
        : pickOwn(measured, item.label);

    if (typeof value !== 'number' || !Number.isFinite(value)) {
      unanswered.push(item.code ?? item.label);
      continue;
    }

    // 重建对象而不是展开 item：计划里的 actual 是空串占位，展开会把占位一起带进来。
    // 代价是字段必须逐个列出，新增字段时容易漏——这是已知的脆点（absTolerance 就漏过一次，
    // 导致设了 0 的项回落成默认 50mm 容差）。加字段时记得同步这里。
    // code / absTolerance 用带条件展开，保持「没设就不出现」的语义，与计划侧一致。
    filled.push({
      ...(item.code === undefined ? {} : { code: item.code }),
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
