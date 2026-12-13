// 深化回校计划：把一条深化指令展开成「回校时该量什么」的清单。
// 本文件只产出期望值，不做任何比对——比较交给 geometry/backcheck.ts 的 backcheckRows。
//
// 口径：
//   · 每个体块一项：abs / 个，expected 为该体块所有楼层构件数之和；这是构件数，不是面积。
//     构件数是整数计数，差一个就是错，故 absTolerance 传 0，不吃默认的 50。
//   · 每个非零层高一项：pct / mm，expected 为该层 heightMm；heightMm 为 0 的层不量。
//     层高 label 带楼层序号（floors 下标 + 1），避免同块同层高时 label 重名。
//   · 一条正负零：abs / mm，expected 为 datum.elevation；沿用默认 50mm 容差。
//   · 一条构件总数：abs / 个，expected 为全部 components 的 qty 之和；同样 absTolerance 传 0。
//   · actual 一律留空串：计划阶段还没量，实测值由回校步骤回填。
//   · 每条都带 code：机器可读的稳定标识，供外部读回脚本（SketchUp / Rhino）按 code 匹配，
//     不依赖中文 label——体块改名、空格变动都配得上。规则写死、无随机：
//       体块构件数 `<block.id>_qty`；层高 `<block.id>_L<楼层序号>_h`；
//       正负零 `datum_elev`；构件总数 `total_qty`。
//     block.id 在 schema 里本身唯一，故 code 全表唯一。

import type { BackcheckCriterion } from '../geometry/backcheck.js';
import type { DeepenInstruction } from './deepen.js';

/**
 * 计划阶段的「未实测」占位。
 *
 * BackcheckCriterion.actual 声明为 number，但计划阶段确实没有数；本文件是唯一
 * 产生这种半成品的边界，所以断言只在这里写一次，而不是散在每个字面量上。
 * 回填时必须换成真实数字；漏填的行在 backcheckRows 里会被判 fail（量不出来即不合格），
 * 不会静默通过。
 */
const NOT_MEASURED = '' as unknown as number;

/**
 * 计划阶段的复核项：code 收紧为必填——每一条都必须带稳定标识，漏了在类型层就报错。
 * 共享的 BackcheckCriterion 里 code 仍可选，回填等历史调用方手写对象时不必凭空编 code。
 */
type PlannedBackcheckCriterion = BackcheckCriterion & { code: string };

/**
 * 组装一条复核项：统一补上「未实测」的 actual，避免逐条重复。
 * 只有需要偏离默认毫米容差的行才传 absTolerance（如整数计数的 0）；
 * 不传时字段直接缺席，回校侧仍按默认 50 走。
 */
function criterion(
  code: string,
  label: string,
  expected: number,
  kind: BackcheckCriterion['kind'],
  unit: string,
  absTolerance?: number,
): PlannedBackcheckCriterion {
  return {
    code,
    label,
    expected,
    actual: NOT_MEASURED,
    kind,
    unit,
    ...(absTolerance === undefined ? {} : { absTolerance }),
  };
}

/** 一个体块的构件数之和（单位：个，不是面积）。 */
function blockQuantity(block: DeepenInstruction['blocks'][number]): number {
  return block.floors.reduce(
    (sum, floor) => sum + floor.components.reduce((inner, component) => inner + component.qty, 0),
    0,
  );
}

/**
 * 把一条深化指令展开成回校清单，顺序固定：
 * 体块（按 blocks 顺序）→ 层高（按块、按层）→ 正负零 → 构件总数。
 *
 * 每项的 code 由 block.id 与序号拼出，不含随机、不随 label 文案变化；全表唯一。
 * 纯函数：不修改入参，返回新数组；blocks 为空时仍会给出正负零与构件总数两项。
 */
export function planBackcheck(instruction: DeepenInstruction): PlannedBackcheckCriterion[] {
  const planned: PlannedBackcheckCriterion[] = [];

  for (const block of instruction.blocks) {
    planned.push(
      criterion(`${block.id}_qty`, `${block.name} 构件数`, blockQuantity(block), 'abs', '个', 0),
    );
  }

  for (const block of instruction.blocks) {
    for (const [index, floor] of block.floors.entries()) {
      if (floor.heightMm === 0) continue;
      planned.push(
        criterion(
          `${block.id}_L${index + 1}_h`,
          `${block.name} L${index + 1} 层高`,
          floor.heightMm,
          'pct',
          'mm',
        ),
      );
    }
  }

  planned.push(criterion('datum_elev', '正负零标高', instruction.datum.elevation, 'abs', 'mm'));

  const totalQty = instruction.blocks.reduce((sum, block) => sum + blockQuantity(block), 0);
  planned.push(criterion('total_qty', '构件总数', totalQty, 'abs', '个', 0));

  return planned;
}
