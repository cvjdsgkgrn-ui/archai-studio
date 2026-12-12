import { describe, expect, it } from 'vitest';

import { planBackcheck } from '../../packages/core/src/schemas/deepen-backcheck-plan.js';
import {
  DeepenInstructionSchema,
  type DeepenInstruction,
} from '../../packages/core/src/schemas/deepen.js';

/**
 * 计划阶段回校清单：
 *   · 两个体块各一层 → 至少 4 条（体块 + 层高 + 正负零 + 构件总数）；
 *   · 正负零与构件总数是最低限度的全局项；
 *   · 每个体块名都要出现在某条 label 里；
 *   · 计划阶段一律未实测，actual 必须是空串占位。
 */
function makeInstruction(): DeepenInstruction {
  return DeepenInstructionSchema.parse({
    version: 'archai-deepen/1',
    projectId: 'test-project',
    units: 'm',
    datum: { level: '±0.000', elevation: 0 },
    tolerance: { areaPct: 5, heightPct: 5, coveragePct: 5, elevationMm: 50 },
    blocks: [
      {
        id: 'b1',
        name: '主楼',
        floors: [
          {
            level: '±0.000',
            heightMm: 4200,
            components: [{ id: 'c1', type: 'wall', qty: 12 }],
          },
        ],
      },
      {
        id: 'b2',
        name: '裙房',
        floors: [
          {
            level: '±0.000',
            heightMm: 3900,
            components: [{ id: 'c2', type: 'column', qty: 8 }],
          },
        ],
      },
    ],
  });
}

describe('planBackcheck', () => {
  it('两个体块各一层时至少给出 4 条清单项', () => {
    expect(planBackcheck(makeInstruction()).length).toBeGreaterThanOrEqual(4);
  });

  it('包含正负零标高：kind 为 abs、unit 为 mm', () => {
    const datum = planBackcheck(makeInstruction()).find((row) => row.label === '正负零标高');

    expect(datum).toBeDefined();
    expect(datum?.kind).toBe('abs');
    expect(datum?.unit).toBe('mm');
    expect(datum?.expected).toBe(0);
  });

  it('包含构件总数', () => {
    const total = planBackcheck(makeInstruction()).find((row) => row.label === '构件总数');

    expect(total).toBeDefined();
    expect(total?.expected).toBe(20);
  });

  it('每个体块名都出现在某条 label 里', () => {
    const instruction = makeInstruction();
    const rows = planBackcheck(instruction);

    for (const block of instruction.blocks) {
      expect(rows.some((row) => row.label.includes(block.name))).toBe(true);
    }
  });

  it('所有项 actual 都是空字符串', () => {
    const rows = planBackcheck(makeInstruction());

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(typeof row.actual).toBe('string');
      expect(row.actual as unknown as string).toBe('');
    }
  });
});
