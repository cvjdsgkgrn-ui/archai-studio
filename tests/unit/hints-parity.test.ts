import { describe, expect, it } from 'vitest';
import {
  OBLIQUITY,
  FIRE_LANE_WIDTH,
  HUMAN_ONLY,
  winterNoonAltitude,
  shadowFactor,
  solarHint,
  fireAccessHint,
  constraintHints,
} from '@archai/core';
import fixture from '../fixtures/parity/hints.json' with { type: 'json' };

/**
 * 与 legacy 的对照基准**快照**（不是活体 import）。
 *
 * 快照是 legacy 在固定输入上的真实输出，由 scripts/freeze-parity-fixtures.mjs 采集。
 * 相比直接 import server/src/**，快照保留了证明力却不绑定目录 ——
 * legacy 删掉之后这张回归网还在。
 *
 * 要更新基准：确认新实现是权威，重跑采集脚本，然后**逐行看 git diff**。
 * 别看都没看就提交：这份文件一旦悄悄变了，等于把 bug 固化成「预期」。
 */
type Pair<A, B> = [A, B];

const CONST = (fixture as { constants: { obliquity: number; lane: number; human: unknown } }).constants;
const WINTER = (fixture as { winter: Pair<number, number | null>[] }).winter;
const SHADOW = (fixture as { shadow: Pair<number, number | null>[] }).shadow;
const SOLAR = (fixture as { solar: Pair<Record<string, unknown>, unknown>[] }).solar;
const FIRE = (fixture as { fire: Pair<Record<string, unknown>, unknown>[] }).fire;
const CONSTRAINTS = (fixture as { constraints: Pair<Record<string, unknown>, unknown>[] }).constraints;

describe('设计提示 · 对照基准', () => {
  it('常量与基准一致（改常量等于改全站结论）', () => {
    expect(OBLIQUITY).toBe(CONST.obliquity);
    expect(FIRE_LANE_WIDTH).toBe(CONST.lane);
    expect(HUMAN_ONLY).toEqual(CONST.human);
  });

  it('冬至正午太阳高度角逐纬度一致', () => {
    for (const [lat, expected] of WINTER) {
      expect(winterNoonAltitude(lat), `lat=${lat}`).toBe(expected);
    }
  });

  it('影长系数逐纬度一致', () => {
    for (const [lat, expected] of SHADOW) {
      expect(shadowFactor(lat), `lat=${lat}`).toBe(expected);
    }
  });

  it('solarHint 在每种输入上一致', () => {
    for (const [input, expected] of SOLAR) {
      expect(solarHint(input as never), JSON.stringify(input.latitude)).toEqual(expected);
    }
  });

  it('fireAccessHint 一致（含放不下消防车道的情形）', () => {
    for (const [input, expected] of FIRE) {
      expect(fireAccessHint(input as never), JSON.stringify(input.site)).toEqual(expected);
    }
  });

  it('constraintHints 一致', () => {
    for (const [input, expected] of CONSTRAINTS) {
      expect(constraintHints(input as never), JSON.stringify(input.site)).toEqual(expected);
    }
  });
});
