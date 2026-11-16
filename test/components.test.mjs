// 构件类型：类型注册表、默认值、现有 block 的无损映射、类型汇总。
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  COMPONENT_TYPES, COMPONENT_TYPE_KEYS, typeForBlock, toComponent, listComponentTypes, componentSummary,
} = await import('../server/src/services/components.mjs');

const THEATER = { id: 'b1', label: '剧场', kind: 'volume', mW: 20, mD: 15, layers: 2, baseElev: -1.5, mH: 7.2, zone_id: 'p1' };

test('类型注册表：四类构件，各有类型参数与实例参数', () => {
  assert.deepEqual(COMPONENT_TYPE_KEYS.sort(), ['column', 'mass', 'slab', 'wall']);
  for (const key of COMPONENT_TYPE_KEYS) {
    const def = COMPONENT_TYPES[key];
    assert.ok(def.label, `${key} 缺 label`);
    assert.ok(def.ifcLike, `${key} 缺 IFC 对应名`);
    assert.ok(Object.keys(def.typeParams).length > 0, `${key} 缺类型参数`);
    assert.ok(Object.keys(def.instanceParams).length > 0, `${key} 缺实例参数`);
  }
});

test('现有 block 默认映射为 mass，也可以显式指定', () => {
  assert.equal(typeForBlock(THEATER), 'mass');
  assert.equal(typeForBlock({ componentType: 'slab' }), 'slab');
  assert.equal(typeForBlock({ componentType: '不存在的类型' }), 'mass');
});

test('映射无损：尺寸、层数、标高、总高、溯源都在', () => {
  const component = toComponent(THEATER);
  assert.equal(component.type, 'mass');
  assert.equal(component.id, 'b1');
  assert.equal(component.name, '剧场');
  assert.deepEqual(component.instanceParams, { w: 20, d: 15, floors: 2, elevation: -1.5, height: 7.2 });
  assert.deepEqual(component.source, { blockId: 'b1', zoneId: 'p1', kind: 'volume', levelId: '' });
});

test('类型参数取默认值，且数值被夹紧', () => {
  const slab = toComponent({ label: '板', componentType: 'slab', mW: 8, mD: 6, baseElev: 0 });
  assert.equal(slab.typeParams.thickness, 0.2, '板厚默认 0.2');
  assert.equal(slab.typeParams.material, '');
  assert.equal(slab.typeParams.fireRating, '');

  const thick = toComponent({ label: '厚板', componentType: 'slab', typeParams: { thickness: 5 } });
  assert.equal(thick.typeParams.thickness, 0.6, '板厚夹到上限 0.6');

  const custom = toComponent({ label: '板', componentType: 'slab', typeParams: { material: '清水混凝土', fireRating: '一级' } });
  assert.equal(custom.typeParams.material, '清水混凝土');
  assert.equal(custom.typeParams.fireRating, '一级');
});

test('类型汇总与清单', () => {
  const summary = componentSummary([THEATER, { id: 'b2', componentType: 'slab' }]);
  assert.equal(summary.total, 2);
  assert.deepEqual(summary.byType.map((x) => x.type).sort(), ['mass', 'slab']);

  const list = listComponentTypes();
  assert.equal(list.length, 4);
  assert.ok(list.every((item) => item.key && item.label && item.typeParams));
});
