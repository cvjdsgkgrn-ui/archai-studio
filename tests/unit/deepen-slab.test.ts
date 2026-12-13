import { describe, expect, it } from 'vitest';
import { buildDeepenInstruction } from '../../packages/core/src/schemas/deepen-build.js';
import type { MassingBlock } from '../../packages/core/src/geometry/massing.js';

/**
 * 逐层 slab 的装配口径（ADR-0004）：
 *   1. mass 是整块实体，只挂首层；
 *   2. slab 可以从每层 footprint 推出，逐层都挂，id 带层序号；
 *   3. 构件只有 id/type/qty 三个字段，板厚不进指令。
 *
 * 构造写法沿用 deepen-build.test.ts。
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

/** 传一个 2 层体块：第 1 层 ±0.000、第 2 层 +3.600。 */
function buildTwoLayer() {
  return buildDeepenInstruction({
    projectId: PROJECT_ID,
    blocks: [makeBlock({ id: 'b1', label: '观众厅', heights: [3.6, 3.6] })],
    levels: LEVELS,
  });
}

/** 2 层 + 3 层两个体块：用来钉 slab 总数 = Σ layers。 */
function buildMulti() {
  return buildDeepenInstruction({
    projectId: PROJECT_ID,
    blocks: [
      makeBlock({ id: 'b1', label: '观众厅', heights: [3.6, 3.6] }),
      makeBlock({ id: 'b2', label: '门厅', heights: [3.6, 3.6, 3.6], baseElev: 3.6 }),
    ],
    levels: LEVELS,
  });
}

/** 取某层唯一的那块 slab。 */
function slabOf(floor: { components: { id: string; type: string; qty: number }[] }) {
  return floor.components.find((component) => component.type === 'slab');
}

describe('buildDeepenInstruction — 逐层 slab', () => {
  it('第 1 层 components 里同时有 mass 和 slab', () => {
    const floor = buildTwoLayer().blocks[0]!.floors[0]!;
    const types = floor.components.map((component) => component.type);

    expect(types).toContain('mass');
    expect(types).toContain('slab');
  });

  it('第 2 层没有 mass（mass 只挂首层），但有 slab', () => {
    const floor = buildTwoLayer().blocks[0]!.floors[1]!;
    const types = floor.components.map((component) => component.type);

    expect(types).not.toContain('mass');
    expect(types).toEqual(['slab']);
  });

  it('每层的 slab id 都不同，且带层序号', () => {
    const floors = buildTwoLayer().blocks[0]!.floors;
    const slabIds = floors.map((floor) => slabOf(floor)!.id);

    expect(new Set(slabIds).size).toBe(floors.length);
    expect(slabIds[0]).toBe('b1_slab_L1');
    expect(slabIds[1]).toBe('b1_slab_L2');
  });

  it('slab 的 type 是 slab，qty 是 1', () => {
    for (const floor of buildTwoLayer().blocks[0]!.floors) {
      const slab = slabOf(floor);

      expect(slab).toBeDefined();
      expect(slab!.type).toBe('slab');
      expect(slab!.qty).toBe(1);
    }
  });

  it('slab 总数等于各体块层数之和', () => {
    const result = buildMulti();
    const totalSlabs = result.blocks
      .flatMap((block) => block.floors)
      .flatMap((floor) => floor.components)
      .filter((component) => component.type === 'slab').length;
    const totalLayers = result.blocks.reduce((sum, block) => sum + block.floors.length, 0);

    expect(totalSlabs).toBe(totalLayers);
    // 2 层 + 3 层 = 5，防止两边同时错。
    expect(totalSlabs).toBe(5);
  });
});
