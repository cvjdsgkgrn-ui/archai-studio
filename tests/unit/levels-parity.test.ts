import { describe, expect, it } from 'vitest';
import { levelName, deriveLevels } from '@archai/core';
import fixture from '../fixtures/parity/levelstore.json' with { type: 'json' };

/**
 * Level 命名与合并的对照基准快照。
 * 基准由 legacy 采集（scripts/freeze-parity-fixtures.mjs），
 * 这里只验证新实现仍与那份输出一致 —— 不再 import server/src。
 */
const NAMES = (fixture as { names: [number, string][] }).names;
const DERIVED = (fixture as { derived: [Record<string, unknown>[], unknown][] }).derived;

describe('Level 存储 · 对照基准', () => {
  it('levelName 在每个标高上一致（负零、正负号、三位小数）', () => {
    for (const [elev, expected] of NAMES) {
      expect(levelName(elev), `elev=${elev}`).toBe(expected);
    }
  });

  it('deriveLevels 在每组 baseElev 上一致（同标高合并）', () => {
    for (const [blocks, expected] of DERIVED) {
      expect(deriveLevels(blocks as never), JSON.stringify(blocks)).toEqual(expected);
    }
  });
});
