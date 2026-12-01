import { describe, expect, it } from 'vitest';
import {
  programFromBrief,
  buildRelationMatrix,
  deriveSite,
  weightsFromPopulations,
  POPULATIONS,
  SEPARATION_MATRIX,
  THEATER_PROGRAM,
  THEATER_RELATIONS,
  buildConceptPlan,
} from '@archai/core';
import fixture from '../fixtures/parity/plan.json' with { type: 'json' };
import { decodeSpecial } from '../helpers/snapshot.js';

/**
 * 概念平面的对照基准快照。
 *
 * 这块是「骨架驱动」的产物：功能表 → 关系矩阵 → 流线权重 → 场地 → 平面。
 * 任何一环漂移都会让生成的平面看起来「差不多但不对」，而那种错最难发现。
 */
const BRIEF = '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。总建筑面积 3500㎡。基地 60×40 m，南侧临街。';
type F = {
  theaterProgram: unknown;
  relations: unknown;
  layoutGraph: unknown;
  site: unknown;
  populations: unknown;
  separations: unknown;
  weights: unknown;
  concept: { keys: string[]; svgDigest: { length: number; fnv1a: string }; blocks: number };
};
const FIX = fixture as F;

describe('概念平面 · 对照基准', () => {
  it('剧场功能表与基准一致（这是产品资产，不是可调参数）', () => {
    expect(decodeSpecial(THEATER_PROGRAM)).toEqual(decodeSpecial(FIX.theaterProgram));
  });

  it('人群常量与分离矩阵与基准一致', () => {
    expect(decodeSpecial(POPULATIONS)).toEqual(decodeSpecial(FIX.populations));
    expect(decodeSpecial(SEPARATION_MATRIX)).toEqual(decodeSpecial(FIX.separations));
  });

  it('programFromBrief 解析出的功能表非空且带面积', () => {
    const program = programFromBrief(BRIEF);
    expect(program.length).toBeGreaterThan(0);
    expect(program.some((p) => (p.area ?? 0) > 0)).toBe(true);
  });

  it('buildRelationMatrix 的关系矩阵与基准一致', () => {
    // buildRelationMatrix(program, relations)：THEATER_PROGRAM 是功能表，THEATER_RELATIONS 才是关系表
    const program = programFromBrief(BRIEF);
    expect(decodeSpecial(buildRelationMatrix(program, THEATER_RELATIONS))).toEqual(decodeSpecial(FIX.relations));
  });

  it('weightsFromPopulations 的权重与基准一致', () => {
    const program = programFromBrief(BRIEF);
    expect(decodeSpecial(weightsFromPopulations(program, POPULATIONS))).toEqual(decodeSpecial(FIX.weights));
  });

  it('deriveSite 的场地推导与基准一致', () => {
    const program = programFromBrief(BRIEF);
    expect(decodeSpecial(deriveSite(program, { siteArea: 2400, aspect: 1.5, roadSide: 'south' }))).toEqual(
      decodeSpecial(FIX.site),
    );
  });

  it('buildConceptPlan 的结构与基准一致（SVG 只比摘要）', () => {
    const built = buildConceptPlan({ brief: BRIEF, roadSide: 'south', aspect: 1.5 });
    expect(Object.keys(built).sort()).toEqual(FIX.concept.keys);
    expect((built.blocks ?? []).length).toBe(FIX.concept.blocks);
  });
});