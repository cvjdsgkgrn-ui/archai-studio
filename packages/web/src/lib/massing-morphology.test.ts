import { describe, expect, it } from 'vitest';
import {
  applySchemePrototype,
  carveLShapeBlock,
  chamferBlock,
  createSkybridgeBlock,
  evaluateDesignTargets,
  roundCornersBlock,
  sculptCourtyardUBlock,
  sculptOrganicPodBlock,
  toggleBlockSteppedTerrace,
  toggleGroundDoubleHeight,
  togglePilotiLift,
  toggleSplitLevelBlock,
  toggleTopCantilever,
} from './massing-morphology.js';
import type { MassingBlock } from './types.js';

const BASE_BLOCK: MassingBlock = {
  id: 'b1',
  label: '主展厅',
  kind: 'volume',
  mW: 24,
  mD: 16,
  ox: 10,
  oy: 10,
  layers: 3,
  floorH: 4,
  heights: [4, 4, 4],
  mH: 12,
  baseElev: 0,
  color: '#a3b9dc',
  note: '',
};

describe('massing-morphology', () => {
  it('平面切角与 L 形凹口可生成多边形且再次点击可还原矩形', () => {
    const chamfered = chamferBlock(BASE_BLOCK);
    expect(chamfered.polygon).toHaveLength(8);
    const restoredFromChamfer = chamferBlock(chamfered);
    expect(restoredFromChamfer.polygon).toBeUndefined();

    const lShaped = carveLShapeBlock(BASE_BLOCK);
    expect(lShaped.polygon).toHaveLength(6);
    const restoredFromL = carveLShapeBlock(lShaped);
    expect(restoredFromL.polygon).toBeUndefined();
  });

  it('首层挑高、底层架空、顶部悬挑与南向退台可切换且数值合理', () => {
    const doubleGround = toggleGroundDoubleHeight(BASE_BLOCK);
    expect(doubleGround.heights[0]).toBeGreaterThanOrEqual(5.4);
    expect(doubleGround.heights[1]).toBe(4);
    expect(toggleGroundDoubleHeight(doubleGround).heights[0]).toBe(4);

    const lifted = togglePilotiLift(BASE_BLOCK);
    expect(lifted.baseElev).toBe(4.5);
    expect(togglePilotiLift(lifted).baseElev).toBe(0);

    const cantilevered = toggleTopCantilever(BASE_BLOCK);
    expect(cantilevered.insets?.[2]?.s).toBeLessThan(0);
    expect(toggleTopCantilever(cantilevered).insets?.[2]?.s).toBe(0);

    const terraced = toggleBlockSteppedTerrace(BASE_BLOCK);
    expect(terraced.insets?.[0]?.s).toBe(0);
    expect(terraced.insets?.[2]?.s).toBeGreaterThan(terraced.insets?.[1]?.s ?? 0);
    expect(toggleBlockSteppedTerrace(terraced).insets?.[2]?.s).toBe(0);
  });

  it('可在两块体量间生成架空空中连廊，并支持 4 种整案形态原型', () => {
    const b2: MassingBlock = { ...BASE_BLOCK, id: 'b2', label: '辅楼', ox: 42, oy: 12, mW: 16, mD: 14 };
    const bridge = createSkybridgeBlock([BASE_BLOCK, b2], ['b1', 'b2'], 80, 60);
    expect(bridge).not.toBeNull();
    expect(bridge?.kind).toBe('support');
    expect(bridge?.layers).toBe(1);
    expect(bridge?.baseElev).toBeGreaterThanOrEqual(3.2);

    const pitched = applySchemePrototype([BASE_BLOCK, b2], 'pitched');
    expect(pitched[0]?.roof?.type).toBe('gable');
    expect(pitched[1]?.roof?.type).toBe('shed');

    const cantilever = applySchemePrototype([BASE_BLOCK, b2], 'cantilever');
    expect(cantilever[0]?.heights[0]).toBeGreaterThanOrEqual(5.4);
    expect(cantilever[1]?.baseElev).toBeGreaterThan(0);
  });

  it('实时校核前序限高、容积率、任务书建面目标与第 4 阶段决策单', () => {
    const report = evaluateDesignTargets(
      { gfa: 3200, footprint: 1100, far: 2.1, maxHeight: 28, density: 0.45 },
      {
        maxHeight: 24,
        far: 1.8,
        coverage: 0.4,
        brief_spec: { programs: [{ area: 1500 }, { area: 1500 }] },
        debateDecisions: {
          spacePrinciples: ['南向退台留出公共屋顶花园'],
          hardConstraints: ['主入口保持首层通高'],
        },
      },
    );
    expect(report.failCount).toBe(3); // 限高 + 容积率 + 密度超标
    expect(report.items.find((i) => i.key === 'maxHeight')?.status).toBe('fail');
    expect(report.items.find((i) => i.key === 'far')?.status).toBe('fail');
    expect(report.items.find((i) => i.key === 'gfa')?.status).toBe('ok');
    expect(report.debatePrinciples).toEqual(['南向退台留出公共屋顶花园']);
    expect(report.debateConstraints).toEqual(['主入口保持首层通高']);
  });

  it('支持圆角流线体、椭圆异形体、U 形呼吸院、错层 +1.8m 及 biophilic/organic 整案原型', () => {
    const rounded = roundCornersBlock(BASE_BLOCK);
    expect(rounded.polygon).toHaveLength(16);
    expect(roundCornersBlock(rounded).polygon).toBeUndefined();

    const organicPod = sculptOrganicPodBlock(BASE_BLOCK);
    expect(organicPod.polygon).toHaveLength(16);
    expect(sculptOrganicPodBlock(organicPod).polygon).toBeUndefined();

    const uCourt = sculptCourtyardUBlock(BASE_BLOCK);
    expect(uCourt.polygon).toHaveLength(8);
    expect(sculptCourtyardUBlock(uCourt).polygon).toBeUndefined();

    const split = toggleSplitLevelBlock(BASE_BLOCK);
    expect(split.baseElev).toBe(1.8);
    expect(toggleSplitLevelBlock(split).baseElev).toBe(0);

    const b2: MassingBlock = { ...BASE_BLOCK, id: 'b2', label: '辅楼', ox: 42, oy: 12, mW: 16, mD: 14 };
    const bio = applySchemePrototype([BASE_BLOCK, b2], 'biophilic');
    expect(bio[0]?.polygon).toHaveLength(8);
    expect(bio[0]?.insets?.[2]?.s).toBeGreaterThan(0);
    expect(bio[1]?.baseElev).toBe(1.8);

    const org = applySchemePrototype([BASE_BLOCK, b2], 'organic');
    expect(org[0]?.polygon).toHaveLength(16);
    expect(org[1]?.polygon).toHaveLength(16);
  });
});
