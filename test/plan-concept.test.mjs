import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildConceptPlan } from '../server/src/services/plan-concept.mjs';
import { THEATER_PROGRAM } from '../server/src/services/plan-program.mjs';

test('概念平面：四步管线跑通，产出 SVG 与报告', () => {
  const r = buildConceptPlan({});
  assert.ok(r.svg.startsWith('<svg'), 'SVG 应有效');
  assert.ok(r.report, '应有报告');
  assert.ok(Array.isArray(r.report.spine), '主轴应为数组');
});

test('概念平面：主轴按 mustPass 的观演序列生成', () => {
  const r = buildConceptPlan({});
  assert.deepEqual(r.report.spine, ['foyer', 'hall', 'stage', 'backstage']);
  assert.equal(r.report.spineSource, 'mustPass');
});

test('概念平面：全部功能都有单元块（不丢功能）', () => {
  const r = buildConceptPlan({});
  assert.equal(r.report.blockCount, r.report.programCount, '每个功能都应有块');
  assert.equal(r.report.blockOverlap, 0, '块不应重叠');
  assert.equal(r.report.blockOutOfBounds, 0, '块不应出界');
});

test('概念平面：面积总和接近功能需求总和', () => {
  const r = buildConceptPlan({});
  const cellSum = r.plan.cells.reduce((a, c) => a + c.area, 0);
  const needSum = r.plan.program.reduce((a, p) => a + p.area, 0);
  const rel = Math.abs(cellSum - needSum) / needSum;
  assert.ok(rel < 0.02, '面积总和应接近需求总和，实差 ' + (rel * 100).toFixed(1) + '%');
});

test('概念平面：面积偏差在合理范围（均值 < 15%）', () => {
  const r = buildConceptPlan({});
  assert.ok(r.report.areaDeviation < 15, '均值偏差 ' + r.report.areaDeviation + '%');
});

test('概念平面：强关系多数能开门（>= 70%）', () => {
  const r = buildConceptPlan({});
  const ratio = r.report.doorwayOk / Math.max(1, r.report.doorwayTotal);
  assert.ok(ratio >= 0.7, '可开门比例 ' + (ratio * 100).toFixed(0) + '%');
});

test('概念平面：选择性吸附既保留斜边也吸成轴向', () => {
  const r = buildConceptPlan({});
  assert.ok(r.report.snapped > 0, '应有边被吸成轴向');
  assert.ok(r.report.keptDiagonal > 0, '应有斜边保留');
});

test('概念平面：四类人群都有流线', () => {
  const r = buildConceptPlan({});
  assert.equal(r.plan.flows.length, 4);
  for (const f of r.plan.flows) {
    assert.ok(f.points.length >= 2, f.label + ' 流线应至少两点');
  }
});

test('概念平面：观众流线经过售票', () => {
  const r = buildConceptPlan({});
  const audience = r.plan.flows.find((f) => f.id === 'audience');
  const hasTicket = audience.points.some((p) => p.id === 'ticket');
  assert.ok(hasTicket, '观众流线必须经过售票');
});

test('概念平面：报告带局限声明', () => {
  const r = buildConceptPlan({});
  assert.ok(r.report.hints.length >= 2);
  assert.ok(r.report.hints.some((h) => h.includes('不构成')));
});

test('概念平面：同输入同输出（确定性）', () => {
  const a = buildConceptPlan({});
  const b = buildConceptPlan({});
  assert.equal(a.svg, b.svg, '同输入应产出同 SVG');
});

test('概念平面：自定义功能表也能跑', () => {
  const custom = [
    { id: 'foyer', label: '门厅', area: 200, kind: 'public' },
    { id: 'hall', label: '大厅', area: 400, kind: 'public' },
    { id: 'stage', label: '舞台', area: 200, kind: 'performance' },
    { id: 'backstage', label: '后台', area: 100, kind: 'back' },
  ];
  const r = buildConceptPlan({ program: custom });
  assert.ok(r.svg.startsWith('<svg'));
  assert.ok(r.report.blockCount >= 4);
});

test('概念平面：默认功能表是剧场 13 项', () => {
  assert.equal(THEATER_PROGRAM.length, 13);
});
test('概念平面：入口开在宿主单元自己的场地边界上（不落进邻居）', () => {
  const r = buildConceptPlan({});
  const inPoly = (pt, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
      const xi = poly[i].x; const yi = poly[i].y;
      const xj = poly[j].x; const yj = poly[j].y;
      if ((yi > pt.y) !== (yj > pt.y) && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  assert.ok(r.plan.entries.length >= 3, '至少三个入口');
  for (const e of r.plan.entries) {
    const intruders = r.plan.cells.filter((c) => c.id !== e.serves && inPoly({ x: e.x, y: e.y }, c.poly));
    assert.equal(intruders.length, 0, e.label + ' 不应落进 ' + intruders.map((c) => c.label).join('/'));
  }
});

test('概念平面：主入口服务于门厅且贴场地边界（这是曾落进卫生间的 bug）', () => {
  const r = buildConceptPlan({});
  const main = r.plan.entries.find((e) => e.kind === 'entry-main');
  assert.ok(main, '应有主入口');
  assert.equal(main.serves, 'foyer', '主入口必须服务于门厅');
  const edge = Math.min(main.x, main.y, r.plan.box.w - main.x, r.plan.box.h - main.y);
  assert.ok(edge < 6, '主入口应贴场地边界，实际距边 ' + edge.toFixed(1) + 'm');
});
test('概念平面：项目真实基地尺寸优先于按功能面积反推', () => {
  const r = buildConceptPlan({ siteW: 85.54, siteD: 53.46 });
  assert.ok(Math.abs(r.report.site.w - 85.54) < 0.2, '场地宽应取项目基地，实为 ' + r.report.site.w);
  assert.ok(Math.abs(r.report.site.d - 53.46) < 0.2, '场深应取项目基地，实为 ' + r.report.site.d);
});

test('概念平面：任务书写明的功能面积进功能表，不是内置剧场表', () => {
  const brief = '观众厅 620㎡、主舞台 400㎡、门厅 320㎡、排练厅 200㎡、咖啡 120㎡、办公 140㎡、卸货仓储 110㎡、卫生间 90㎡。';
  const r = buildConceptPlan({ brief });
  assert.equal(r.report.programCount, 8, '应按任务书的 8 个功能排');
  const hall = r.plan.program.find((p) => p.id === 'hall');
  assert.ok(hall && Math.abs(hall.area - 620) < 1, '观众厅面积应取 620');
});

test('概念平面：单元块之间不重叠（体块直接吃它）', () => {
  const r = buildConceptPlan({});
  const bs = r.plan.blocksInBox;
  assert.ok(bs.length > 0, '应有单元块');
  let worst = 0;
  for (let i = 0; i < bs.length; i += 1) {
    for (let j = i + 1; j < bs.length; j += 1) {
      const a = bs[i];
      const b = bs[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
      if (ox > 0.3 && oy > 0.3) worst += 1;
    }
  }
  assert.equal(worst, 0, '单元块重叠 ' + worst + ' 对（容差 0.3 m）');
});

test('概念平面：单元块落在场地内', () => {
  const r = buildConceptPlan({});
  const box = r.plan.box;
  for (const b of r.plan.blocksInBox) {
    assert.ok(b.x >= -0.5 && b.y >= -0.5, b.id + ' 出界');
    assert.ok(b.x + b.w <= box.w + 0.5, b.id + ' 超出东西边界');
    assert.ok(b.y + b.d <= box.h + 0.5, b.id + ' 超出南北边界');
  }
});


test('概念平面：任务书的 8 个功能一个都不丢（曾静默丢舞台与卸货仓储）', () => {
  const brief = '观众厅 620㎡、主舞台 400㎡、门厅 320㎡、排练厅 200㎡、咖啡 120㎡、办公 140㎡、卸货仓储 110㎡、卫生间 90㎡。';
  const r = buildConceptPlan({ brief });
  assert.equal(r.report.programCount, 8);
  assert.equal(r.report.blockCount, 8, '块数应与功能数一致，实为 ' + r.report.blockCount);
  assert.deepEqual(r.report.dropped, [], '不应有被丢弃的功能：' + JSON.stringify(r.report.dropped));
  const ids = r.plan.blocks.map((b) => b.id);
  for (const need of ['stage', 'loading']) assert.ok(ids.includes(need), '缺少 ' + need);
});

test('概念平面：功能表里没有 backstage 时，主轴仍包含舞台', () => {
  const brief = '观众厅 620㎡、主舞台 400㎡、门厅 320㎡。';
  const r = buildConceptPlan({ brief });
  assert.deepEqual(r.report.spine, ['foyer', 'hall', 'stage']);
  assert.equal(r.report.spineSource, 'mustPass');
});


test('概念平面：关系强度不足以定主轴时报错，不出空方案', () => {
  const brief = '展厅 400㎡、咖啡 100㎡、办公 200㎡、储藏 80㎡。';
  assert.throws(() => buildConceptPlan({ brief }), /排不出单元/);
});

