// 属性集：Pset 命名、单位、不编造缺失字段、与 rules 的分工。
import test from 'node:test';
import assert from 'node:assert/strict';

const { buildProperties, psetsSummary, PSET_NAMES } = await import('../server/src/services/properties.mjs');

const LEVELS = [{ id: 'L1', name: '−1.500', elevation: -1.5, kind: 'below' }];
const THEATER = {
  id: 'b1', label: '剧场', kind: 'volume', mW: 20, mD: 15, layers: 2, mH: 7.2,
  baseElev: -1.5, levelId: 'L1', typeParams: { material: '清水混凝土', fireRating: '一级' },
};

test('顶层结构：schema、单位、Level 清单、构件数组', () => {
  const props = buildProperties({ blocks: [THEATER], levels: LEVELS, projectName: '测试' });
  assert.equal(props.schema, 'archai-properties/1');
  assert.deepEqual(props.units, { length: 'm', area: 'm²', floors: '层' });
  assert.equal(props.levels.length, 1);
  assert.equal(props.levels[0].unit, 'm');
  assert.equal(props.components.length, 1);
});

test('构件带 Level 引用与 Pset_* 四个属性集', () => {
  const props = buildProperties({ blocks: [THEATER], levels: LEVELS, projectName: '测试' });
  const component = props.components[0];
  assert.equal(component.componentId, 'b1');
  assert.equal(component.levelId, 'L1');
  assert.equal(component.levelName, '−1.500');
  assert.equal(component.ifcExportAs, 'IfcBuildingElementProxy');

  const names = Object.keys(component.psets).sort();
  assert.deepEqual(names, ['Pset_Common', 'Pset_FireSafety', 'Pset_Geometry', 'Pset_Material']);
  assert.equal(component.psets.Pset_Geometry.Width.value, 20);
  assert.equal(component.psets.Pset_Geometry.Width.unit, 'm');
  assert.equal(component.psets.Pset_Geometry.GrossFloorArea.value, 600, '20×15×2');
  assert.equal(component.psets.Pset_Material.Name.value, '清水混凝土');
});

test('缺失的字段不编造：没有材质就不放 Material 集', () => {
  const plain = { id: 'b2', label: '体块', mW: 10, mD: 8, layers: 1, mH: 3.6, baseElev: 0 };
  const props = buildProperties({ blocks: [plain], levels: [], projectName: '测试' });
  const component = props.components[0];
  assert.equal(component.psets.Pset_Material, undefined, '没有材质就不该有 Material 集');
  assert.equal(component.psets.Pset_FireSafety, undefined, '没有防火等级就不该有 FireSafety 集');
  assert.ok(component.psets.Pset_Geometry, '几何一定有');
  assert.equal(component.levelId, '', '没挂 Level 就留空');
});

test('地下室面积提示：负标高才带 GB 55037 的核对提醒', () => {
  const under = { id: 'b3', label: '车库', mW: 12, mD: 10, layers: 1, mH: 3.6, baseElev: -5.1, levelId: 'L2' };
  const levels = [{ id: 'L2', name: '−5.100', elevation: -5.1, kind: 'below' }];
  const props = buildProperties({ blocks: [under], levels, projectName: '测试' });
  const fire = props.components[0].psets.Pset_FireSafety;
  assert.ok(fire?.Note, '应有地下防火分区提示');
  assert.match(fire.Note.value, /GB 55037-2022/);
});

test('摘要：每个属性集覆盖多少构件', () => {
  const props = buildProperties({ blocks: [THEATER], levels: LEVELS, projectName: '测试' });
  const summary = psetsSummary(props);
  assert.equal(summary.components, 1);
  assert.equal(summary.psets.length, 4);
  assert.ok(summary.psets.every((item) => item.components === 1));
  assert.deepEqual(Object.values(PSET_NAMES).sort(), ['Pset_Common', 'Pset_FireSafety', 'Pset_Geometry', 'Pset_Material']);
});
