// 体块测试：分区位置必须进入 OBJ，不能全部叠在原点。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ARCHAI_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'archai-unit-massing-'));

const {
  deriveBlocks, normalizeBlocks, buildObj, buildAxo, buildRules, siteOfMassing, floorsOf,
  footprintOf, gfaOf, normalizeInsets,
} = await import('../server/src/services/massing.mjs');
const { round } = await import('../server/src/util.mjs');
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

test('OBJ 顶点使用米制坐标并包含基地边界（两种方式都要有边界）', () => {
  const { blocks, site } = sample();
  for (const mode of ['per-floor', 'envelope']) {
    const obj = buildObj(blocks, site, '测试', mode);
    assert.ok(obj.includes('o site_boundary'), `${mode} 缺 site_boundary`);
    assert.ok(obj.includes('l 1 2 3 4 1'), `${mode} 缺红线`);
    assert.ok(obj.includes('# 单位：米'), `${mode} 缺单位说明`);
  }
  const obj = buildObj(blocks, site, '测试', 'envelope');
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

test('轴测立面画近侧：立方体的投影高度必须等于真实几何高度', () => {
  // 回归（实测出来的一条）：旧实现画的是 x=x0 与 z=z0（远侧背面），
  // 近侧两面缺失，立方体看起来是翻开的空盒子。
  // 表面看只是「不好看」，但投影包围盒会明显变矮 —— 这是可判定的：
  // 正确 349.1，画错面 261.8。所以这里钉住投影高度。
  const site = { width: 40, depth: 40 };
  const cube = { id: 1, label: 'C', ox: 12, oy: 12, mW: 16, mD: 16, layers: 1, floorH: 16, mH: 16, baseElev: 0, color: '#cccccc' };
  const svg = buildAxo([cube], site, 'c');
  const polys = svg.split('<polygon').slice(1).map((t) => /points="([^"]+)"/.exec(t)[1]);
  const body = polys.slice(1);
  assert.equal(body.length, 3, '体块应为顶面 + 两个立面');
  let minY = Infinity;
  let maxY = -Infinity;
  for (const poly of body) {
    for (const pair of poly.trim().split(/\s+/)) {
      const y = Number(pair.split(',')[1]);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const drawn = maxY - minY;
  // 正确几何：底边 sy=(12+12)*0.5=12，顶边 sy=(28+28)*0.5-16=12，跨度含两侧立面
  // 实测基准值 349.1（缩放前）；画远侧面时只有 261.8。
  assert.ok(drawn > 330, `投影高度 ${drawn.toFixed(1)} 偏小，立面很可能画到了远侧：立方体前面的两个面是空的`);
});

test('轴测排序：远处先画、近处后画，换输入顺序结果不变', () => {
  const site = { width: 40, depth: 40 };
  const far = { id: 2, label: 'F', ox: 5, oy: 5, mW: 8, mD: 8, layers: 1, floorH: 4, mH: 4, baseElev: 0, color: '#0000ff' };
  const near = { id: 3, label: 'N', ox: 20, oy: 20, mW: 8, mD: 8, layers: 1, floorH: 4, mH: 4, baseElev: 0, color: '#ff0000' };
  const seq = (blocks) => buildAxo(blocks, site).split('<g>').slice(1).map((g) => {
    const m = /<polygon points="[^"]+" fill="(#[0-9a-f]{6})"/i.exec(g);
    return m ? m[1] : '?';
  });
  const a = seq([near, far]);
  const b = seq([far, near]);
  assert.deepEqual(a, b, '换输入顺序后绘制顺序变了，导出物不能抖');
  assert.equal(a[0], '#0000ff', '远处的块（x+z 小）必须先画');
  assert.equal(a[a.length - 1], '#ff0000', '近处的块必须最后画，否则会被远处的盖住');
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

test('逐层高度：mH 是各层之和，floorH 是均值，OBJ 每层一条线环', () => {
  const site = { width: 40, depth: 25, area: 1000, vertical: null };
  const blocks = normalizeBlocks([
    { label: '剧场', kind: 'volume', mW: 20, mD: 15, ox: 0, oy: 0, layers: 4, heights: [6, 4.5, 4, 3.6] },
  ], site);
  const block = blocks[0];
  assert.equal(block.layers, 4);
  assert.equal(block.mH, 18.1, '总高应为逐层之和');
  assert.equal(block.floorH, 4.53, 'floorH 应为均值');
  assert.deepEqual(block.heights, [6, 4.5, 4, 3.6]);

  const floors = floorsOf(block);
  assert.deepEqual(floors.map((f) => f.top), [6, 10.5, 14.5, 18.1]);

  // 逐层出块：4 层 × 6 面 = 24 面，每层一个 o
  const perFloor = buildObj(blocks, site, '测试', 'per-floor');
  assert.equal((perFloor.match(/^f /gm) || []).length, 24);
  assert.equal((perFloor.match(/^o /gm) || []).length, 1 + 4, '红线 + 4 层');
  assert.match(perFloor, /# 第 1 层：20\.00 × 15\.00 m，层高 6\.00 m/);

  // 整体包络：1 块 × 6 面 = 6 面，仍是 8 顶点
  const envelope = buildObj(blocks, site, '测试', 'envelope');
  assert.equal((envelope.match(/^f /gm) || []).length, 6);
  assert.equal((envelope.match(/^v /gm) || []).length, 4 + 8, '红线 4 点 + 体块 8 点');
});

test('改了层数就按新层数重排，不留旧的高度数组', () => {
  const site = { width: 40, depth: 25, area: 1000 };
  const blocks = normalizeBlocks([
    { label: '剧场', kind: 'volume', mW: 20, mD: 15, ox: 0, oy: 0, layers: 3, heights: [6, 4.5, 4, 3.6] },
  ], site);
  assert.equal(blocks[0].layers, 3);
  assert.equal(blocks[0].heights.length, 3);
  assert.equal(blocks[0].mH, 3 * blocks[0].floorH);
});

test('逐层高度夹紧到 2.2–8 m，rules 带 floorHeights', () => {
  const site = { width: 40, depth: 25, area: 1000 };
  const blocks = normalizeBlocks([
    { label: '黑匣子', kind: 'volume', mW: 12, mD: 12, ox: 0, oy: 0, layers: 3, heights: [1, 12, 5] },
  ], site);
  assert.deepEqual(blocks[0].heights, [2.2, 8, 5]);
  const rules = buildRules(blocks, site, '测试');
  assert.deepEqual(rules.blocks[0].floorHeights, [2.2, 8, 5]);
  assert.equal(rules.blocks[0].height, 15.2);
  assert.match(rules.heightBasis, /逐层不同/);
});

test('基准标高：负标高的体块在 OBJ 里真往下走，rules 逐层判定', () => {
  const site = {
    width: 40, depth: 25, area: 1000,
    vertical: { drop: 3, lowSide: 'south', datum: 'high', basement: { floors: 1, uses: ['设备房', '车库'] } },
  };
  const blocks = normalizeBlocks([
    // 首层 3.6 m：净高 3.4 m，埋深 1.5 m ≈ 0.44 → 半地下；
    // 若首层是 6 m 通高，净高 5.8 m，同一埋深只有 0.26，按规范反而算地上。
    { label: '半地下剧场', kind: 'volume', mW: 20, mD: 15, ox: 0, oy: 0, layers: 2, heights: [3.6, 4.5], baseElev: -1.5 },
    { label: '地下车库', kind: 'support', mW: 12, mD: 10, ox: 22, oy: 0, layers: 1, heights: [3.6], baseElev: -5.1 },
  ], site);
  assert.equal(blocks[0].baseElev, -1.5);

  for (const mode of ['per-floor', 'envelope']) {
    const obj = buildObj(blocks, site, '测试', mode);
    const ys = obj.split('\n').filter((l) => l.startsWith('v ')).map((l) => Number(l.split(/\s+/)[2]));
    assert.ok(ys.some((y) => y < 0), `${mode} 没有负标高顶点`);
    assert.ok(ys.includes(-1.5), `${mode} 半地下体块底面应在 −1.5`);
    assert.ok(ys.includes(-5.1), `${mode} 地下体块底面应在 −5.1`);
  }
  // 逐层出块带每层判定；包络只给块级说明
  assert.match(buildObj(blocks, site, '测试', 'per-floor'), /半地下/);
  assert.match(buildObj(blocks, site, '测试', 'envelope'), /半地下/);

  const rules = buildRules(blocks, site, '测试');
  assert.equal(rules.site.outdoorGround, 0);
  assert.equal(rules.blocks[0].baseElevation, -1.5);
  assert.equal(rules.blocks[0].topElevation, 6.6);
  assert.deepEqual(rules.blocks[0].levels.map((l) => l.label), ['半地下', '地上']);
  assert.equal(rules.blocks[1].levelSummary.under, 1);
  assert.equal(rules.blocks[1].levelSummary.deepest, 5.1);
  assert.match(rules.levelBasis, /埋深 ÷ 净高/);
});

test('退台：GFA 按各层累加，包络另存，两种 OBJ 面数不同', () => {
  const site = { width: 40, depth: 25, area: 1000, vertical: null };
  const blocks = normalizeBlocks([
    {
      label: '剧场', kind: 'volume', mW: 20, mD: 15, ox: 0, oy: 0, layers: 4,
      heights: [6, 4.5, 4, 3.6],
      // 每层四边各退 1.2 m
      insets: [{}, { n: 1.2, e: 1.2, w: 1.2, s: 1.2 }, { n: 2.4, e: 2.4, w: 2.4, s: 2.4 }, { n: 3.6, e: 3.6, w: 3.6, s: 3.6 }],
    },
  ], site);
  const block = blocks[0];

  // 逐层轮廓：20→17.6→15.2→12.8，进深 15→12.6→10.2→7.8
  assert.deepEqual([0, 1, 2, 3].map((i) => footprintOf(block, i).w), [20, 17.6, 15.2, 12.8]);

  const gfa = gfaOf(block);
  assert.equal(gfa.prism, 1200, '首层 × 层数 = 20×15×4');
  assert.ok(gfa.actual < gfa.prism, '退台后各层累加应小于包络');
  assert.equal(gfa.setback, true);

  // GFA 用各层累加（口径已定），包络另存
  const rules = buildRules(blocks, site, '测试');
  // summary 是 1 位小数，gfaOf 是 2 位——比较时统一到 1 位
  assert.equal(rules.summary.gfa, round(gfa.actual, 1));
  assert.equal(rules.summary.gfaEnvelope, round(gfa.prism, 1));
  assert.equal(rules.blocks[0].hasSetback, true);
  assert.equal(rules.blocks[0].setback, round(block.mH * 0.1 + 1, 1), 'setback 仍是建议退让米数，不被布尔覆盖');
  assert.equal(rules.blocks[0].floors.length, 4);

  // 两种 OBJ
  const perFloor = buildObj(blocks, site, '测试', 'per-floor');
  const envelope = buildObj(blocks, site, '测试', 'envelope');
  assert.equal((perFloor.match(/^f /gm) || []).length, 24, '逐层 4 层 × 6 面');
  assert.equal((envelope.match(/^f /gm) || []).length, 6, '包络 1 块 × 6 面');
  assert.match(perFloor, /_F2_退台/, '退台层要标出来');
  assert.match(envelope, /这块有退台/, '包络要写明丢了退台');
});

test('不退台的块：两口径相等，OBJ 不带退台标记', () => {
  const site = { width: 40, depth: 25, area: 1000 };
  const blocks = normalizeBlocks([
    { label: '黑匣子', kind: 'volume', mW: 12, mD: 12, ox: 0, oy: 0, layers: 2, heights: [5, 5] },
  ], site);
  const gfa = gfaOf(blocks[0]);
  assert.equal(gfa.actual, gfa.prism, '不退台时两口径应该相等');
  assert.equal(gfa.setback, false);
  const rules = buildRules(blocks, site, '测试');
  assert.equal(rules.summary.gfaDiff, 0);
  assert.ok(!buildObj(blocks, site, '测试', 'per-floor').includes('_退台'));
});
