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