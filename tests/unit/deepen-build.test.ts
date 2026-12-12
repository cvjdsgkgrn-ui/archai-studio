import { describe, expect, it } from 'vitest';
import { buildDeepenInstruction } from '../../packages/core/src/schemas/deepen-build.js';
import { DeepenInstructionSchema } from '../../packages/core/src/schemas/deepen.js';
import type { MassingBlock } from '../../packages/core/src/geometry/massing.js';

/**
 * buildDeepenInstruction 的装配边界：
 *   1. 体块数只跟 blocks 走，与 levels 条数无关；
 *   2. 版本号是契约常量 archai-deepen/1；
 *   3. 产物必须自带过 DeepenInstructionSchema 的能力 —— 装配端不能漏字段；
 *   4. projectId 落库为字符串，数值入参要对得上。
 *
 * 只钉结构与顶层常量，不钉楼层命名/毫米换算的细节。
 */

const PROJECT_ID = 42;

/** 标高按毫米声明：buildDeepenInstruction 拿它和毫米累加值比最近邻。 */
const LEVELS = [
  { name: '±0.000', elevation: 0 },
  { name: '+3.600', elevation: 3600 },
  { name: '+7.200', elevation: 7200 },
];

/** 最小体块：必填字段齐全，退台/开洞不参与。 */
function makeBlock(overrides: Partial<MassingBlock> & Pick<MassingBlock, 'id' | 'label'>): MassingBlock {
  const heights = overrides.heights ?? [3.6];
  return {
    id: overrides.id,
    zone_id: `z-${overrides.id}`,
    label: overrides.label,
    kind: 'volume',
    mW: 10,
    mD: 8,
    ox: 0,
    oy: 0,
    layers: heights.length,
    floorH: heights[0] ?? 3.6,
    baseElev: 0,
    color: '#c3ccd4',
    note: '',
    heights,
    mH: heights.reduce((sum, h) => sum + h, 0),
    ...overrides,
  };
}

function build() {
  return buildDeepenInstruction({
    projectId: PROJECT_ID,
    blocks: [
      makeBlock({ id: 'b1', label: '观众厅', heights: [6, 6] }),
      // 二层门厅：挂在 +3.600，验证标高起始值不吞掉层数。
      makeBlock({ id: 'b2', label: '门厅', heights: [4.5], baseElev: 3.6 }),
    ],
    levels: LEVELS,
  });
}

describe('buildDeepenInstruction', () => {
  it('传 2 个体块、3 个标高，blocks 只出 2 条', () => {
    const result = build();

    expect(result.blocks).toHaveLength(2);
  });

  it('version 是 archai-deepen/1', () => {
    const result = build();

    expect(result.version).toBe('archai-deepen/1');
  });

  it('返回结果能通过 DeepenInstructionSchema.parse', () => {
    const result = build();

    expect(() => DeepenInstructionSchema.parse(result)).not.toThrow();
  });

  it('projectId 与传入一致（契约存字符串）', () => {
    const result = build();

    expect(result.projectId).toBe(String(PROJECT_ID));
  });
});
