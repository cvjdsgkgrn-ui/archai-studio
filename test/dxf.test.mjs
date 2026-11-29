// DXF 导出的接缝测试：不验格式完美，验「量得准」这条硬约束。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toDxf, dxfSummary } from '../server/src/services/dxf.mjs';

const site = { w: 40, d: 25 };

const block = {
  id: 'b1', label: '剧场', mW: 10, mD: 8, layers: 2, floorH: 3.6, baseElev: 0,
  insets: [{ n: 0, s: 0, e: 0, w: 0 }, { n: 0, s: 0, e: 0, w: 0 }],
  heights: [3.6, 3.6],
  ox: 5, oy: 3,
};

test('DXF 有完整头尾，单位是毫米', () => {
  const dxf = toDxf({ blocks: [block] }, site);
  assert.ok(dxf.includes('$ACADVER'));
  assert.ok(dxf.includes('AC1015'), '应为 R2000');
  assert.ok(dxf.includes('$INSUNITS'));
  assert.ok(dxf.trimEnd().endsWith('EOF'));
  // $INSUNITS 的值紧跟其后
  const idx = dxf.indexOf('$INSUNITS');
  const after = dxf.slice(idx, idx + 40);
  assert.ok(after.includes('6'), 'INSUNITS 应为 6（毫米）');
});

test('坐标是毫米：10 m 宽导出为 10000', () => {
  const dxf = toDxf({ blocks: [block] }, site);
  // 找到 5 m 起点 => 5000
  assert.ok(dxf.includes('5000'), 'x 起点 5 m 应为 5000 mm');
  assert.ok(dxf.includes('15000'), 'x 终点 15 m 应为 15000 mm');
});

test('两层体块导出对应数量的面', () => {
  const s = dxfSummary({ blocks: [block] }, site);
  assert.equal(s.faces, 2 * 7 + 1, '两层×7面 + 基地 1 面');
  assert.equal(s.maxZ, 7.2);
  assert.equal(s.minZ, 0);
});

test('退台（insets）会缩进轮廓', () => {
  // 第二层四边各退 1 m：宽 10-1-1=8 m，起点 x 从 5 移到 6
  const stepped = { ...block, insets: [{ n: 0, s: 0, e: 0, w: 0 }, { n: 1, s: 1, e: 1, w: 1 }] };
  const a = toDxf({ blocks: [block] }, site);
  const b = toDxf({ blocks: [stepped] }, site);
  assert.notEqual(a, b, '退台后坐标应不同');
  // 坐标是绝对值：退台层 x 从 6000 起，到 14000 止
  assert.ok(b.includes('6000'), '退台层起点应为 6000 mm');
  assert.ok(b.includes('14000'), '退台层终点应为 14000 mm');
  // 未退台那份不该有这两个值
  assert.ok(!a.includes('14000'), '未退台不应出现 14000');
});

test('地下室负标高保留符号', () => {
  const underground = { ...block, baseElev: -3, layers: 1, heights: [3.6] };
  const s = dxfSummary({ blocks: [underground] }, site);
  assert.equal(s.minZ, -3);
  assert.equal(s.maxZ, 0.6);
  const dxf = toDxf({ blocks: [underground] }, site);
  assert.ok(dxf.includes('-3000'), '负标高应为 -3000 mm');
});

test('空体块不崩，只有基地面', () => {
  const dxf = toDxf({ blocks: [] }, site);
  assert.ok(dxf.includes('ARCHAI-SITE'));
  assert.ok(dxf.trimEnd().endsWith('EOF'));
  const s = dxfSummary({ blocks: [] }, site);
  assert.equal(s.blocks, 0);
  assert.equal(s.faces, 1);
});

test('三个图层都定义了', () => {
  const dxf = toDxf({ blocks: [block] }, site);
  for (const layer of ['ARCHAI-MASS', 'ARCHAI-SLAB', 'ARCHAI-SITE']) {
    assert.ok(dxf.includes(layer), '缺图层 ' + layer);
  }
});