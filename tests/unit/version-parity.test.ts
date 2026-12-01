import { describe, expect, it } from 'vitest';
import { compareVersion } from '@archai/core';
import fixture from '../fixtures/parity/version.json' with { type: 'json' };

/**
 * 版本比较的对照基准快照。
 *
 * 这个函数同时被「检查更新」和「数据库版本闸门」用：结论错了，
 * 轻则提示不该提示的升级，重则让新版误判旧库可以打开。
 */
const PAIRS = (fixture as { pairs: [string, string, number][] }).pairs;

describe('版本比较 · 对照基准', () => {
  it('15 组输入的三向结果与基准一致', () => {
    const mismatches = PAIRS.filter(([a, b, expected]) => compareVersion(a, b) !== expected).map(
      ([a, b, expected]) => `${a || '(空)'} vs ${b || '(空)'}: 期望 ${expected}，实际 ${compareVersion(a, b)}`,
    );
    expect(mismatches).toEqual([]);
  });

  it('坏输入不抛错', () => {
    expect(() => compareVersion('x.y.z', '1.0.0')).not.toThrow();
    expect(compareVersion(null, undefined)).toBe(0);
  });
});
