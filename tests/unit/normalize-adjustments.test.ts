import { describe, expect, it } from 'vitest';
import { normalizeBlocksWithAdjustments, normalizeZones, zoneAdjustments } from '../../packages/core/src/index.js';

const site = { width: 40, depth: 25, area: 1000 };

describe('normalizeBlocksWithAdjustments', () => {
  it('合法体块不产生任何夹紧提示', () => {
    const result = normalizeBlocksWithAdjustments(
      [{ id: 'b1', mW: 10, mD: 8, ox: 2, oy: 3, layers: 2, floorH: 3.6 }],
      site,
    );
    expect(result.blocks).toHaveLength(1);
    expect(result.adjustments).toEqual([]);
  });

  it('越界的宽/深/位置/层数/层高/标高逐条记录原值与采用值', () => {
    const result = normalizeBlocksWithAdjustments(
      [
        {
          id: 'b1',
          mW: 80,
          mD: 1,
          ox: 39,
          oy: -2,
          layers: 50,
          floorH: 1,
          baseElev: 99,
        },
      ],
      site,
    );
    const [block] = result.blocks;
    expect(block!.mW).toBe(40);
    expect(block!.mD).toBe(2);
    expect(block!.layers).toBe(40);
    expect(block!.baseElev).toBe(60);

    const fields = result.adjustments.map((a) => a.field);
    expect(fields).toEqual(expect.arrayContaining(['mW', 'mD', 'ox', 'oy', 'layers', 'floorH', 'baseElev']));
    const width = result.adjustments.find((a) => a.field === 'mW');
    expect(width?.requested).toBe(80);
    expect(width?.applied).toBe(40);
    expect(width?.target).toBe('b1');
    expect(width?.reason).toContain('基地宽度');
  });

  it('逐层高度数量与层数不一致时退回等层高，并说明原因', () => {
    const result = normalizeBlocksWithAdjustments(
      [{ id: 'b2', mW: 8, mD: 6, layers: 3, heights: [4] }],
      site,
    );
    const height = result.adjustments.find((a) => a.field === 'heights');
    expect(height).toBeDefined();
    expect(result.blocks[0]!.heights).toHaveLength(3);
  });
});

describe('zoneAdjustments', () => {
  it('越界位置与层数被夹紧后给出提示', () => {
    const input = [
      { id: 'z1', label: '剧场', kind: 'volume', w: 40, h: 20, x: 95, y: 0, floors: 31 },
    ];
    const normalized = normalizeZones(input, { area: 1000 });
    const adjustments = zoneAdjustments(input, normalized);
    const fields = adjustments.map((a) => a.field);
    expect(fields).toContain('x');
    expect(fields).toContain('floors');
    expect(normalized[0]!.x).toBe(60);
    expect(normalized[0]!.floors).toBe(30);
  });

  it('合法输入没有提示', () => {
    const input = [{ id: 'z1', label: '剧场', kind: 'volume', w: 40, h: 20, x: 10, y: 10, floors: 4 }];
    expect(zoneAdjustments(input, normalizeZones(input, { area: 1000 }))).toEqual([]);
  });
});
