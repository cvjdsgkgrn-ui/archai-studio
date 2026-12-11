import { describe, expect, it } from 'vitest';
import { fromPythonShape } from '../../packages/core/src/schemas/deepen-adapter.js';
import { DeepenInstructionSchema } from '../../packages/core/src/schemas/deepen.js';

/**
 * bridge（Python）产物 → 本项目深化契约的四条边界：
 *   1. 典型输入能落下 blocks / floors / components，且层高按单位换算正确；
 *   2. 缺 levels 直接抛错，不静默当零层；
 *   3. components 为空时 blocks 落成空数组，不伪造体块；
 *   4. 转出结果必须能过 DeepenInstructionSchema —— 适配器不能自己发明契约外的字段。
 *
 * 只钉结构与数值，不钉报错文案 —— 文案属于实现细节，不算回归。
 */

/** 按 bridge 的真实写法：标识可能是数字，几何数值按 units.length 声明。 */
const PY_TYPICAL = {
  schema: 'archai-deepen/1',
  project: { id: 42 },
  units: { length: 'm' },
  levels: [
    { id: 1, name: '±0.000', elevation: 0 },
    { id: 2, name: '+3.600', elevation: 3.6 },
  ],
  components: [
    // mass 决定块名与顶层封顶高度；它自己也占一条构件。
    {
      id: 'm-1',
      type: 'mass',
      name: '观众厅',
      levelId: 1,
      heightZ: 7.2,
      source: { blockId: 'b1' },
    },
    { id: 'w-1', type: 'wall', name: '外墙', levelId: 1, source: { blockId: 'b1' } },
    { id: 'c-1', type: 'column', name: null, levelId: 2, source: { blockId: 'b1' } },
  ],
};

describe('fromPythonShape', () => {
  it('典型输入转出合法的 blocks → floors → components', () => {
    const result = fromPythonShape(PY_TYPICAL);

    // 顶层字段由适配器补齐：版本、单位、datum、tolerance 都是契约常量。
    expect(result.version).toBe('archai-deepen/1');
    expect(result.projectId).toBe('42');
    expect(result.units).toBe('m');
    expect(result.datum).toEqual({ level: '±0.000', elevation: 0 });
    expect(result.tolerance).toEqual({
      areaPct: 5,
      heightPct: 5,
      coveragePct: 5,
      elevationMm: 50,
    });

    // 一个 blockId 一个体块，块名取自 mass 构件的 name。
    expect(result.blocks).toHaveLength(1);
    const block = result.blocks[0]!;
    expect(block.id).toBe('b1');
    expect(block.name).toBe('观众厅');

    // floors 按标高升序，层高由相邻标高差派生、顶层用 heightZ 封顶，并换算成毫米。
    expect(block.floors.map((f) => f.level)).toEqual(['±0.000', '+3.600']);
    expect(block.floors.map((f) => f.heightMm)).toEqual([3600, 3600]);

    // 构件按 levelId 归层，「一物一条」qty 恒为 1；几何字段不搬运。
    expect(block.floors[0]!.components).toEqual([
      { id: 'm-1', type: 'mass', qty: 1 },
      { id: 'w-1', type: 'wall', qty: 1 },
    ]);
    expect(block.floors[1]!.components).toEqual([{ id: 'c-1', type: 'column', qty: 1 }]);
    expect(block.floors[0]!.components[0]).not.toHaveProperty('heightZ');
  });

  it('缺 levels 抛错', () => {
    const { levels: _levels, ...withoutLevels } = PY_TYPICAL;
    expect(() => fromPythonShape(withoutLevels)).toThrow(/levels/);
  });

  it('空 components 转成空 blocks 数组', () => {
    const result = fromPythonShape({ ...PY_TYPICAL, components: [] });
    expect(result.blocks).toEqual([]);
  });

  it('转出结果能过 DeepenInstructionSchema', () => {
    const result = fromPythonShape(PY_TYPICAL);
    const parsed = DeepenInstructionSchema.parse(result);
    // parse 走成功即证明字段齐全；再确认没有多出契约外的键。
    expect(parsed).toEqual(result);
    expect(Object.keys(parsed).sort()).toEqual(
      ['blocks', 'datum', 'projectId', 'tolerance', 'units', 'version'].sort(),
    );
  });
});
