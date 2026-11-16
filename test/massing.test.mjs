// 体块测试：分区位置必须进入 OBJ，不能全部叠在原点。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ARCHAI_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'archai-unit-massing-'));

const {
  deriveBlocks, normalizeBlocks, buildObj, buildAxo, buildRules, siteOfMassing,
} = await import('../server/src/services/massing.mjs');
const { planZones } = await import('../server/src/services/zoning.mjs');

function sample() {
  const plan = planZones({ site: '基地 40×25m，南侧临街', brief: '剧场、排练厅、咖啡厅' });
  const zoning = {
    zones: plan.zones,
    site_w: plan.info.width,
    site_d: plan.info.depth,
    site_area: plan.info.area,
  };
  return { zoning, ...deriveBlocks(zoning) };
}

test('体块只从可建分区生成，广场与绿地不抬起来', () => {
  const { zoning, blocks } = sample();
  assert.ok(blocks.length > 0);
  for (const b of blocks) {
    assert.notEqual(b.kind, 'plaza');
    assert.notEqual(b.kind, 'landscape');
  }
  const zoneIds = new Set(zoning.zones.map((z) => z.id));
  for (const b of blocks) assert.ok(zoneIds.has(b.zone_id), '体块必须能追溯回分区');
});

test('体块位置与分区位置对应，且不都在原点', () => {
  const { blocks, site } = sample();
  const positions = new Set(blocks.map((b) => `${b.ox},${b.oy}`));
  assert.ok(positions.size > 1, '所有体块位置相同，说明没有使用分区坐标');
  for (const b of blocks) {
    assert.ok(b.ox >= 0 && b.ox + b.mW <= site.width + 0.2);
    assert.ok(b.oy >= 0 && b.oy + b.mD <= site.depth + 0.2);
  }
});

test('OBJ 顶点使用米制坐标并包含基地边界', () => {
  const { blocks, site } = sample();
  const obj = buildObj(blocks, site, '测试');
  const verts = obj.split('\n')
    .filter((line) => line.startsWith('v '))
    .map((line) => line.split(/\s+/).slice(1).map(Number));

  assert.ok(obj.includes('o site_boundary'));
  assert.ok(obj.includes('l 1 2 3 4 1'));
  assert.ok(obj.includes('# 单位：米'));

  // 前 4 个顶点是基地边界
  assert.deepEqual(verts.slice(0, 4), [
    [0, 0, 0],
    [site.width, 0, 0],
    [site.width, 0, site.depth],
    [0, 0, site.depth],
  ]);

  // 第一个体块的第一个顶点应等于它的西南下角
  const first = verts[4];
  assert.ok(Math.abs(first[0] - blocks[0].ox) < 0.01);
  assert.ok(Math.abs(first[1]) < 0.01);
  assert.ok(Math.abs(first[2] - blocks[0].oy) < 0.01);

  const faces = obj.split('\n').filter((line) => line.startsWith('f '));
  assert.equal(faces.length, blocks.length * 6);
});

test('OBJ 的面朝向闭合，六个面共享八个顶点', () => {
  const { blocks, site } = sample();
  const obj = buildObj(blocks.slice(0, 1), site, '单块');
  const indices = obj.split('\n')
    .filter((line) => line.startsWith('f '))
    .map((line) => line.split(/\s+/).slice(1).map(Number));
  const used = new Set(indices.flat());
  assert.equal(used.size, 8);
  // 每个面 4 个顶点，每个顶点至少出现在 3 个面上（角点）
  for (const i of used) {
    const count = indices.filter((face) => face.includes(i)).length;
    assert.ok(count >= 3, `顶点 ${i} 只出现在 ${count} 个面上`);
  }
});

test('参数规则给出基底、建筑面积与容积率', () => {
  const { blocks, site } = sample();
  const rules = buildRules(blocks, site, '测试');
  assert.equal(rules.summary.blocks, blocks.length);
  assert.ok(rules.summary.gfa > rules.summary.footprint);
  assert.ok(rules.summary.far > 0);
  assert.equal(rules.heightOrder.length, blocks.length);
  assert.ok(rules.tip.length > 0);
});

test('normalizeBlocks 把异常输入夹到合理范围', () => {
  const site = { width: 40, depth: 25, area: 1000 };
  const [b] = normalizeBlocks([{
    label: '异常块', mW: 999, mD: -3, ox: 100, oy: -5, layers: 0, floorH: 99,
  }], site);
  assert.ok(b.mW <= site.width);
  assert.ok(b.mD >= 2);
  assert.ok(b.ox <= site.width - b.mW);
  assert.ok(b.oy >= 0);
  assert.equal(b.layers, 1);
  assert.ok(b.floorH <= 8);
  assert.equal(b.mH, b.layers * b.floorH);
});

test('轴测图输出合法 SVG', () => {
  const { blocks, site } = sample();
  const svg = buildAxo(blocks, site, '轴测');
  assert.match(svg, /^<svg/);
  assert.match(svg, /<\/svg>$/);
  assert.ok(svg.includes('polygon'));
});

test('分区没了以后，体块仍按生成时的基地尺寸导出', () => {
  const { blocks, site } = sample();
  const rules = buildRules(blocks, site, '测试');
  // 没有 zoning_id 可查（分区已删），只能靠 rules.site
  const orphan = { id: 1, zoning_id: 999, blocks, rules };
  const kept = siteOfMassing(orphan);
  assert.equal(kept.width, site.width, '退回默认 80 宽了，导出的红线会歪');
  assert.equal(kept.depth, site.depth);
  assert.equal(kept.area, site.area);

  // 分区还在时以分区为准（用户可能改过基地尺寸）
  const zoning = { site_w: 100, site_d: 80, site_area: 8000 };
  const preferred = siteOfMassing(orphan, zoning);
  assert.equal(preferred.width, 100);
  assert.equal(preferred.area, 8000);

  // 两条路都没有才用默认值
  assert.deepEqual(siteOfMassing({ rules: {} }), { width: 80, depth: 60, area: 4800, vertical: null });
});


test('体块 rules 与 OBJ 带竖向说明', () => {
  const site = {
    width: 40, depth: 25, area: 1000,
    vertical: { drop: 3, lowSide: 'south', datum: 'high', basement: { floors: 1, uses: ['设备房', '车库'] } },
  };
  const blocks = normalizeBlocks([
    { label: '剧场', kind: 'volume', mW: 20, mD: 15, ox: 0, oy: 0, layers: 2, floorH: 4 },
  ], site);
  const rules = buildRules(blocks, site, '测试');
  assert.equal(rules.site.vertical.drop, 3);
  assert.equal(rules.site.vertical.basement.floors, 1);

  const obj = buildObj(blocks, site, '测试');
  assert.match(obj, /# 竖向：高差约 3 m/);
  assert.match(obj, /地下 1 层/);
});

test('体块 footprint 与分区面积一致，6% 不再吃面积', () => {
  const { zoning, blocks, site } = sample();
  const zoneFootprint = zoning.zones
    .filter((zone) => zone.kind === 'volume' || zone.kind === 'support')
    .reduce((sum, zone) => sum + zone.area, 0);
  const blockFootprint = blocks.reduce((sum, block) => sum + block.mW * block.mD, 0);
  assert.ok(Math.abs(blockFootprint - zoneFootprint) < 2, `体块 ${blockFootprint}㎡ 与分区 ${zoneFootprint}㎡ 不一致`);

  const rules = buildRules(blocks, site, '测试');
  assert.ok(Math.abs(rules.summary.footprint - zoneFootprint) < 2);
  assert.match(rules.areaBasis, /不含出图间距/);
});
