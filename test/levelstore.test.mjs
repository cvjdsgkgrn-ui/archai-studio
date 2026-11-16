// 标高实体：自动生成、挂载、改 Level 整层联动、旧数据兼容。
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  levelName, deriveLevels, normalizeLevels, resolveBlockLevels, attachLevels, setLevelElevation,
} = await import('../server/src/services/levelstore.mjs');

const BLOCKS = [
  { id: 'b1', label: '剧场', baseElev: 0 },
  { id: 'b2', label: '黑匣子', baseElev: 0 },
  { id: 'b3', label: '车库', baseElev: -5.1 },
];

test('Level 命名：±0.000、正负号与三位小数', () => {
  assert.equal(levelName(0), '±0.000');
  assert.equal(levelName(3.6), '+3.600');
  assert.equal(levelName(-5.1), '−5.100');
});

test('从 baseElev 自动生成：同标高合并，按标高排序', () => {
  const levels = deriveLevels(BLOCKS);
  assert.equal(levels.length, 2, '0 和 −5.1 应合成两个 Level');
  assert.deepEqual(levels.map((l) => l.elevation), [-5.1, 0]);
  assert.deepEqual(levels.map((l) => l.kind), ['below', 'ground']);
});

test('挂载：同标高的块共用一个 Level，不同标高分属不同 Level', () => {
  const { blocks, levels } = attachLevels(BLOCKS, []);
  assert.equal(blocks[0].levelId, blocks[1].levelId, '同标高应共用 Level');
  assert.notEqual(blocks[0].levelId, blocks[2].levelId, '不同标高应分开');
  assert.ok(levels.every((level) => level.id && level.name));
});

test('改一个 Level 标高，引用它的块整层跟着动，其他层不动', () => {
  const attached = attachLevels(BLOCKS, []);
  const ground = attached.levels.find((level) => level.elevation === 0);
  const result = setLevelElevation(attached.levels, attached.blocks, ground.id, -1.5);

  assert.deepEqual(result.moved.sort(), ['b1', 'b2'], '只有引用该 Level 的块动');
  const moved = result.blocks.filter((block) => block.baseElev === -1.5);
  assert.equal(moved.length, 2);
  assert.equal(result.blocks.find((block) => block.id === 'b3').baseElev, -5.1, '车库不受影响');
  assert.equal(result.levels.find((level) => level.id === ground.id).elevation, -1.5);
});

test('旧数据兼容：没有 levels 时按 baseElev 现推，不丢标高', () => {
  const attached = attachLevels(BLOCKS, []);
  assert.equal(attached.blocks.length, 3);
  for (const block of attached.blocks) {
    assert.ok(block.levelId, `${block.id} 应有 levelId`);
    assert.ok(Number.isFinite(block.baseElev));
  }
  // 已有的 levelId 不会被重挂
  const again = attachLevels(attached.blocks, attached.levels);
  assert.deepEqual(again.blocks.map((b) => b.levelId), attached.blocks.map((b) => b.levelId));
});

test('Level 标高夹紧到 −60–60，id 冲突会去重', () => {
  const levels = normalizeLevels([
    { id: 'L1', elevation: 999 },
    { id: 'L1', elevation: -999 },
  ], []);
  assert.equal(levels.length, 2);
  assert.equal(levels[0].elevation, -60);
  assert.equal(levels[1].elevation, 60);
  assert.notEqual(levels[0].id, levels[1].id, 'id 应去重');
});
