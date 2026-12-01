import { describe, expect, it } from 'vitest';
import { toDxf, dxfSummary, toIfc, ifcSummary, buildZip } from '@archai/core';
import fixture from '../fixtures/parity/export.json' with { type: 'json' };

/**
 * 导出格式的对照基准快照 —— **字节级**。
 *
 * 这是整个搬迁里最关键的一条：OBJ/DXF/IFC 是要导入 CAD / BIM 的，
 * 差一个小数位或换一个换行符都可能导致对方读不进去。
 *
 * 基准是 legacy 的真实输出，所以「逐字节相等」这句话有实际含义，
 * 而不是「两次都跑同一个新实现，当然相等」。
 */
const SITE = { width: 60, depth: 40, area: 2400 };
const BLOCKS = [
  { id: 'b1', label: '观众厅', mW: 28, mD: 22, layers: 2, floorH: 6, heights: [6, 6], baseElev: 0, ox: 0, oy: 0, color: '#c3ccd4' },
  { id: 'b2', label: '门厅', mW: 10, mD: 8, layers: 1, floorH: 4.5, heights: [4.5], baseElev: 0, ox: 30, oy: 2, color: '#d8cbb6' },
];

type F = {
  dxf: string;
  dxfSummary: unknown;
  ifc: string;
  ifcSummary: unknown;
  zipBase64: string;
};
const FIX = fixture as F;

describe('导出格式 · 对照基准（字节级）', () => {
  it('DXF 与基准逐字节相等', () => {
    expect(toDxf({ blocks: BLOCKS } as never, SITE as never)).toBe(FIX.dxf);
  });

  it('DXF 摘要一致', () => {
    expect(dxfSummary({ blocks: BLOCKS } as never, SITE as never)).toEqual(FIX.dxfSummary);
  });

  it('IFC 与基准逐字节相等', () => {
    expect(toIfc({ blocks: BLOCKS } as never)).toBe(FIX.ifc);
  });

  it('IFC 摘要一致', () => {
    expect(ifcSummary({ blocks: BLOCKS } as never)).toEqual(FIX.ifcSummary);
  });

  it('zip 与基准逐字节相等（CRC 与结构都不能变）', () => {
    const mine = Buffer.from(buildZip([{ name: 'a.txt', data: 'hello' }]));
    expect(mine.toString('base64')).toBe(FIX.zipBase64);
  });
});
