import { describe, expect, it } from 'vitest';
import { buildDeepenInstruction } from '../../packages/core/src/schemas/deepen-build.js';
import type { MassingBlock } from '../../packages/core/src/geometry/massing.js';

/**
 * 柱网（column）装配边界：
 *   1. 不传 columnGrid 时按 ADR-0004 的默认 8m × 8m 排柱；
 *   2. 传 columnGrid 时按传入柱距覆盖默认值；
 *   3. 柱数 = ceil(mW / grid.x) × ceil(mD / grid.y)；
 *   4. 跨度恰好等于一个柱距时算 1 根，不从 0 起排；
 *   5. 柱是通高构件，只挂首层。
 *
 * 只钉柱数与挂载楼层，不钉截面/柱高（当前 schema 不承载）。
 */

const PROJECT_ID = 42;

const LEVELS = [
  { name: '±0.000', elevation: 0 },
  { name: '+3.600', elevation: 3600 },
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

/** 取某层里 type 为 column 的构件；没有则返回 undefined。 */
function columnOf(floor: { components: readonly { id: string; type: string; qty: number }[] }) {
  return floor.components.find((component) => component.type === 'column');
}

function build(input: { block?: MassingBlock; columnGrid?: { x: number; y: number } } = {}) {
  return buildDeepenInstruction({
    projectId: PROJECT_ID,
    blocks: [input.block ?? makeBlock({ id: 'b1', label: '展厅' })],
    levels: LEVELS,
    ...(input.columnGrid ? { columnGrid: input.columnGrid } : {}),
  });
}

describe('柱网 columnGrid', () => {
  it('不传 columnGrid 时按默认 8×8 排柱（20m × 20m → 3×3 = 9）', () => {
    const block = makeBlock({ id: 'b1', label: '展厅', mW: 20, mD: 20 });

    const byDefault = columnOf(build({ block }).blocks[0].floors[0]);
    const byExplicit = columnOf(build({ block, columnGrid: { x: 8, y: 8 } }).blocks[0].floors[0]);

    expect(byDefault?.qty).toBe(9);
    expect(byDefault?.qty).toBe(byExplicit?.qty);
  });

  it('传 columnGrid { x: 4, y: 6 } 时按新柱距算柱数（16m × 12m → 4×2 = 8）', () => {
    const block = makeBlock({ id: 'b1', label: '展厅', mW: 16, mD: 12 });

    const custom = columnOf(build({ block, columnGrid: { x: 4, y: 6 } }).blocks[0].floors[0]);
    const byDefault = columnOf(build({ block }).blocks[0].floors[0]);

    expect(custom?.qty).toBe(8);
    // 覆盖生效：不能还停留在默认柱网的 2×2。
    expect(custom?.qty).not.toBe(byDefault?.qty);
  });

  it('16m × 12m 体块、默认柱网 → qty = 2 × 2 = 4', () => {
    const block = makeBlock({ id: 'b1', label: '展厅', mW: 16, mD: 12 });

    const column = columnOf(build({ block }).blocks[0].floors[0]);

    expect(column?.qty).toBe(4);
  });

  it('8m × 8m 体块、默认柱网 → qty = 1 × 1 = 1（边界恰好落柱）', () => {
    const block = makeBlock({ id: 'b1', label: '展厅', mW: 8, mD: 8 });

    const column = columnOf(build({ block }).blocks[0].floors[0]);

    expect(column?.qty).toBe(1);
  });

  it('column 只挂首层，第二层 components 里没有 column', () => {
    const block = makeBlock({ id: 'b1', label: '展厅', mW: 16, mD: 12, heights: [3.6, 3.6] });

    const result = build({ block });
    const [first, second] = result.blocks[0].floors;

    expect(first.components.some((component) => component.type === 'column')).toBe(true);
    expect(columnOf(first)?.qty).toBe(4);
    expect(second.components.some((component) => component.type === 'column')).toBe(false);
  });

  it('L 形多边形体块按真实多边形内点过滤柱网，不按外接矩形虚报柱数', () => {
    const lPoly = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 20 },
      { x: 0, y: 20 },
    ];
    const block = makeBlock({ id: 'b1', label: 'L形展厅', mW: 20, mD: 20, polygon: lPoly });

    // 10×10 柱网：外接矩形 2×2=4 个格心，右上缺角格心 (15,15) 落在多边形外 → 3 根柱。
    expect(columnOf(build({ block, columnGrid: { x: 10, y: 10 } }).blocks[0].floors[0])?.qty).toBe(3);
    // 5×5 柱网：外接矩形 4×4=16 个格心，右上缺角 4 个格心落在外 → 精确 12 根柱。
    expect(columnOf(build({ block, columnGrid: { x: 5, y: 5 } }).blocks[0].floors[0])?.qty).toBe(12);
  });

  it('矩形多边形体块柱数与纯矩形体块一致', () => {
    const rectPoly = [
      { x: 0, y: 0 },
      { x: 16, y: 0 },
      { x: 16, y: 12 },
      { x: 0, y: 12 },
    ];
    const plain = makeBlock({ id: 'b1', label: '展厅', mW: 16, mD: 12 });
    const poly = makeBlock({ id: 'b1', label: '展厅', mW: 16, mD: 12, polygon: rectPoly });

    expect(columnOf(build({ block: poly }).blocks[0].floors[0])?.qty).toBe(
      columnOf(build({ block: plain }).blocks[0].floors[0])?.qty,
    );
  });
});
