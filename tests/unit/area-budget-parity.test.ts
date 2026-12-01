import { describe, expect, it } from 'vitest';
import { parseBudgetHints, parseExplicitPrograms, buildAreaBudget, estimateBasement } from '@archai/core';
import fixture from '../fixtures/parity/area-budget.json' with { type: 'json' };
import { decodeSpecial } from '../helpers/snapshot.js';

/**
 * 面积预算的对照基准快照。
 *
 * 「总建面被当成基地面积」是这类工具最常见的错，而且错了还会一本正经地给出
 * 一份看起来合理的预算表。基准锁住解析结果与预算结构。
 */
const BRIEF = '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。总建筑面积 3500㎡。基地 60×40 m，南侧临街。';
const SITE = { width: 60, depth: 40, area: 2400 };
type F = { hints: unknown; programs: unknown; built: unknown; basement: unknown };
const FIX = fixture as F;

describe('面积预算 · 对照基准', () => {
  it('parseBudgetHints 与基准一致（总建面与基地面积不能混）', () => {
    expect(decodeSpecial(parseBudgetHints(BRIEF))).toEqual(decodeSpecial(FIX.hints));
  });

  it('parseExplicitPrograms 与基准一致', () => {
    expect(decodeSpecial(parseExplicitPrograms(BRIEF))).toEqual(decodeSpecial(FIX.programs));
  });

  it('buildAreaBudget 的预算结构与基准一致', () => {
    const mine = buildAreaBudget({
      site: SITE,
      hints: parseBudgetHints(BRIEF),
      programs: parseExplicitPrograms(BRIEF),
    });
    expect(decodeSpecial(mine)).toEqual(decodeSpecial(FIX.built));
  });

  it('estimateBasement 与基准一致', () => {
    const mine = estimateBasement({ hints: parseBudgetHints(BRIEF), site: SITE });
    expect(decodeSpecial(mine)).toEqual(decodeSpecial(FIX.basement));
  });
});
