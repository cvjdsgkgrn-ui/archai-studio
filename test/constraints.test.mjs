// 分区硬约束：退线只扣可建范围、冲突只报不挪几何、无退线时行为不变。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ARCHAI_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'archai-unit-constraints-'));

const {
  normalizeSetbacks, parseSetbacksFromText, buildableRect, checkConstraints,
} = await import('../server/src/services/constraints.mjs');
const { planZones } = await import('../server/src/services/zoning.mjs');

const SITE = { width: 40, depth: 25, area: 1000 };
const BRIEF = '含300座小剧场、100座黑匣子、排练厅、咖啡厅。约3500㎡，地下一层设备房+车库，地上四层。';

test('退线统一值与分侧值都能解析，越界判为无效', () => {
  assert.deepEqual(normalizeSetbacks(3, SITE), { north: 3, south: 3, east: 3, west: 3 });
  assert.deepEqual(normalizeSetbacks({ north: 5, south: 3 }, SITE), { north: 5, south: 3, east: 0, west: 0 });
  assert.equal(normalizeSetbacks({ north: 20, south: 10 }, SITE).invalid, true);
  assert.equal(normalizeSetbacks(null, SITE), null);
});

test('从任务书文本读退线', () => {
  assert.deepEqual(parseSetbacksFromText('南侧退线 5m，北侧退线 3m'), { north: 3, south: 5, east: 0, west: 0 });
  assert.deepEqual(parseSetbacksFromText('四周退线约 4 米'), { north: 4, south: 4, east: 4, west: 4 });
  assert.equal(parseSetbacksFromText('没有退线要求'), null);
});

test('可建范围扣除退线，米制与归一化一致', () => {
  const rect = buildableRect(SITE, { north: 3, south: 2, east: 4, west: 1 });
  assert.equal(rect.w, 35);
  assert.equal(rect.d, 20);
  assert.equal(rect.area, 700);
});

test('退线吃掉基地时只报冲突，不改几何', () => {
  const eaten = checkConstraints({ site: SITE, setbacks: { north: 12, south: 12, east: 0, west: 0 } });
  assert.equal(eaten.ok, false);
  assert.match(eaten.conflicts[0], /退线后/);

  const ok = checkConstraints({ site: SITE, setbacks: { north: 3, south: 3, east: 3, west: 3 } });
  assert.equal(ok.ok, true);
});

test('分区：给了退线就扣可建范围，并在分析里写出', () => {
  const plan = planZones({
    site: '基地 40×25m，南侧临街，南侧退线 5m',
    brief: BRIEF,
  });
  assert.equal(plan.info.setbacks.south, 5);
  assert.match(plan.analysis, /退线：北 0 \/ 南 5/);
  assert.match(plan.analysis, /可建范围 40×20 m/);
  const total = plan.zones.reduce((sum, zone) => sum + zone.area, 0);
  assert.ok(total <= 800 + 1, `退线后分区面积 ${total} 超过 800㎡`);
});

test('没给退线时与之前一致，不多写一句', () => {
  const plan = planZones({ site: '基地 40×25m，南侧临街', brief: BRIEF });
  assert.equal(plan.info.setbacks, null);
  assert.ok(!plan.analysis.includes('退线：'));
});
