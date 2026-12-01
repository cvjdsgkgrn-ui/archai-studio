import { describe, expect, it } from 'vitest';
import { buildProperties, psetsForComponent } from '@archai/core';
import fixture from '../fixtures/parity/properties.json' with { type: 'json' };
import { decodeSpecial } from '../helpers/snapshot.js';

/**
 * 构件属性集的对照基准快照。
 *
 * Pset 的字段名与单位是对外契约：改了它，导入 Revit 就会丢属性，
 * 而且不会报错。所以这里逐字段比对 legacy 的真实输出。
 */
const LEVELS = [{ id: 'L1', name: '1F', elev: 0 }, { id: 'L2', name: '2F', elev: 6 }];
const SITE = { width: 60, depth: 40, area: 2400 };
const BLOCKS = [
  { id: 'b1', label: '观众厅', mW: 28, mD: 22, layers: 2, floorH: 6, heights: [6, 6], baseElev: 0, ox: 0, oy: 0, color: '#c3ccd4' },
  { id: 'b2', label: '门厅', mW: 10, mD: 8, layers: 1, floorH: 4.5, heights: [4.5], baseElev: 0, ox: 30, oy: 2, color: '#d8cbb6' },
];

const PSETS = (fixture as { psets: [string, unknown][] }).psets;
const BUILT = (fixture as { built: unknown }).built;

/** 深排序 + 还原特殊值标记。 */
function canon(value: unknown): unknown {
  const d = decodeSpecial(value);
  if (Array.isArray(d)) return d.map(canon);
  if (d && typeof d === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(d as Record<string, unknown>).sort()) out[key] = canon((d as Record<string, unknown>)[key]);
    return out;
  }
  return d;
}

describe('构件属性集 · 对照基准', () => {
  it('每个构件的 Pset 与基准一致', () => {
    for (const [label, expected] of PSETS) {
      const block = BLOCKS.find((b) => b.label === label);
      expect(block, `基准里出现了未定义的构件 ${label}`).toBeTruthy();
      expect(canon(psetsForComponent(block!, { levels: LEVELS, site: SITE })), label).toEqual(canon(expected));
    }
  });

  it('buildProperties 的整份输出与基准一致', () => {
    expect(canon(buildProperties({ blocks: BLOCKS, levels: LEVELS, site: SITE, projectName: '基准项目' }))).toEqual(canon(BUILT));
  });
});