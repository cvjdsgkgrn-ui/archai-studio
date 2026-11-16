// 楼层标高与地下/半地下判定：埋深 ÷ 净高的 1/2、1/3 阈值，以及室外地坪取高侧从严。
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  levelsOf, summarizeLevels, classifyLevel, outdoorGround, DEFAULT_SLAB,
} = await import('../server/src/services/levels.mjs');

const high = { vertical: { drop: 3, datum: 'high' } };
const low = { vertical: { drop: 3, datum: 'low' } };

test('室外地坪：±0.000 取高侧为 0，取低侧为 +drop（从严）', () => {
  assert.equal(outdoorGround(high), 0);
  assert.equal(outdoorGround(low), 3);
  assert.equal(outdoorGround({}), 0);
});

test('阈值：超过净高 1/2 为地下，1/3–1/2 为半地下，其余地上', () => {
  const net = 3.4; // 3.6 层高 − 0.2 楼板；half = 1.7，third ≈ 1.13
  assert.equal(classifyLevel(1.8, net), 'under');
  assert.equal(classifyLevel(1.7, net), 'semi', '正好一半算半地下');
  assert.equal(classifyLevel(1.5, net), 'semi');
  assert.equal(classifyLevel(1.2, net), 'semi');
  assert.equal(classifyLevel(1.1, net), 'above');
  assert.equal(classifyLevel(-2, net), 'above');
});

test('−1.5 m 楼面在 3 m 高差下判为半地下，并写出埋深与比值', () => {
  const [floor] = levelsOf({ heights: [3.6], baseElev: -1.5 }, high);
  assert.equal(floor.elevation, -1.5);
  assert.equal(floor.netHeight, 3.6 - DEFAULT_SLAB);
  assert.equal(floor.embedDepth, 1.5);
  assert.equal(floor.embedRatio, 0.44);
  assert.equal(floor.level, 'semi');
  assert.equal(floor.label, '半地下');
  assert.equal(floor.top, 2.1);
});

test('同一楼面按低侧基准判定会更严（埋深更大）', () => {
  const [onHigh] = levelsOf({ heights: [3.6], baseElev: -1.5 }, high);
  const [onLow] = levelsOf({ heights: [3.6], baseElev: -1.5 }, low);
  assert.equal(onHigh.level, 'semi');
  assert.equal(onLow.embedDepth, 4.5);
  assert.equal(onLow.level, 'under');
});

test('逐层累计：楼面标高、顶标高、层数构成', () => {
  const floors = levelsOf({ heights: [6, 4.5, 4, 3.6], baseElev: 0 }, high);
  assert.deepEqual(floors.map((f) => f.elevation), [0, 6, 10.5, 14.5]);
  assert.deepEqual(floors.map((f) => f.top), [6, 10.5, 14.5, 18.1]);
  assert.ok(floors.every((f) => f.level === 'above'));

  const mixed = levelsOf({ heights: [3.6, 3.6, 3.6], baseElev: -1.5 }, high);
  const summary = summarizeLevels(mixed);
  assert.equal(summary.semi, 1);
  assert.equal(summary.above, 2);
  assert.equal(summary.deepest, 1.5);
});
