// 概念平面生成（ADR-0013）四步管线封装。
//
// 输入：功能表 + 场地条件
// 输出：{ svg, plan, report }
//
// 与旧 zoning.mjs 的关系：旧的是递归二分切分（规整矩形），
// 这条是骨架驱动（先关系后形状）。两条并存。

import { deriveSite, placeOutdoor, netBuildableArea } from './plan-site.mjs';
import { splitAttached, attachToHosts, applyAttached } from './plan-attach.mjs';
import { buildSkeleton } from './plan-skeleton.mjs';
import { layoutBlocks, checkBlocks } from './plan-blocks.mjs';
import { fitAreas } from './plan-power.mjs';
import { snapAllCells } from './plan-snap.mjs';
import { checkAdjacency } from './plan-adjacency.mjs';
import { flowControlPoints } from './plan-flowpath.mjs';
import { renderPlan } from './plan-render.mjs';
import { THEATER_PROGRAM } from './plan-program.mjs';
import { POPULATIONS, weightsFromPopulations, checkAllCrossings, SEPARATION_MATRIX } from './plan-flows.mjs';

const r2 = (v) => Math.round(v * 100) / 100;

export function buildConceptPlan(input = {}) {
  const program = input.program && input.program.length ? input.program : THEATER_PROGRAM;
  const roadSide = input.roadSide || 'south';
  const aspect = Number(input.aspect) || 1.6;
  const snapDeg = Number(input.snapDeg) || 12;

  // 1 场地
  const site = deriveSite(program, { aspect, roadSide });
  const outdoor = placeOutdoor(site, { roadSide });
  const netArea = netBuildableArea(site, outdoor);

  // 2 权重
  const w = weightsFromPopulations(program, POPULATIONS);
  const score = w.score;
  const evidence = w.evidence;
  const edges = [];
  for (const [k, v] of score) {
    const ab = k.split('|');
    const sep = separationLevel(ab[0], ab[1]);
    edges.push({ a: ab[0], b: ab[1], flow: v, service: 0, strength: v - sep * 1.5, hard: v >= 10, reason: evidence.get(k) || '' });
  }

  // 3 小功能附着
  const programSum = program.reduce((a, p) => a + p.area, 0);
  const split = splitAttached(program, programSum);
  const attachedList = attachToHosts(split.attached, split.main, score);
  const programForLayout = applyAttached(split.main, attachedList);

  // 4 骨架
  const skeleton = buildSkeleton(programForLayout, edges, {
    anchor: 'foyer',
    mustPass: input.mustPass || ['foyer', 'hall', 'stage', 'backstage'],
  });

  // 5 块布局 + 中心映射
  const programAreaForPartition = programForLayout.reduce((a, p) => a + p.area, 0);
  const netW = Math.sqrt(programAreaForPartition * aspect);
  const netD = programAreaForPartition / netW;
  const box = { x: 0, y: 0, w: netW, d: netD };
  const blockBox = { x: 0, y: 0, w: Math.sqrt(programAreaForPartition * 1.5 * aspect), d: 0 };
  blockBox.d = (programAreaForPartition * 1.5) / blockBox.w;
  const layout = layoutBlocks(skeleton, programForLayout, blockBox, { roadSide });
  const blockCheck = checkBlocks(layout, blockBox);
  const mapScale = { x: box.w / blockBox.w, y: box.d / blockBox.d };
  const seeds = layout.seeds.map((s) => ({ ...s, x: s.x * mapScale.x, y: s.y * mapScale.y }));

  // 6 分区 + 吸附
  const needById = new Map(programForLayout.map((p) => [p.id, p.area]));
  const fitted = fitAreas(seeds, box, (s) => needById.get(s.id) || s.area, { rounds: 300 });
  const snapped = snapAllCells(fitted.cells, snapDeg);
  const cells = snapped.cells.map((c) => {
    const orig = program.find((p) => p.id === c.id);
    return { ...c, needArea: orig ? orig.area : null, label: orig ? orig.label : c.id, kind: orig ? orig.kind : 'public' };
  });

  // 7 交接 + 流线
  const adjacency = checkAdjacency(cells, edges);
  const idToPoint = new Map(cells.map((c) => [c.id, { x: c.centroid.x, y: c.centroid.y }]));
  const entries = placeEntries(cells, box, roadSide);

  // 入口点绑进 idToPoint，否则流线的第一站（ENTRY_MAIN 等）取不到坐标，
  // 整条路径会被截断成「门厅 → 观众厅」（实测丢掉了主入口与售票）。
  const bind = (key, kind) => {
    const e = entries.find((x) => x.kind === kind);
    if (e) idToPoint.set(key, { x: e.x, y: e.y });
  };
  bind('ENTRY_MAIN', 'entry-main');
  bind('EXIT_MAIN', 'entry-main');
  bind('ENTRY_STAFF', 'entry-secondary');
  bind('ENTRY_SERVICE', 'service');
  bind('ENTRY_ADMIN', 'entry-admin');

  const attachedHost = new Map(attachedList.filter((a) => a.host).map((a) => [a.id, a.host]));
  const flows = ['audience', 'staff', 'performer', 'service'].map((pid) => {
    const pop = POPULATIONS[pid];
    return { ...pop, points: flowControlPoints(pop.stops, idToPoint, cells, attachedHost) };
  });
  const crossings = checkAllCrossings(flows);

  const diagram = {
    box: { w: box.w, h: box.d },
    site, outdoor, netArea,
    program: programForLayout,
    attached: attachedList,
    skeleton: { spine: skeleton.spine, source: skeleton.spineSource },
    blocks: layout.blocks,
    cells, flows, entries,
    crossings, adjacency,
    meta: {
      coverage: layout.coverage,
      blockOverlap: blockCheck.overlap,
      blockOutOfBounds: blockCheck.outOfBounds,
      fitErr: fitted.meanErr,
      worstErr: fitted.worstErr,
      snap: snapped.stats,
      snapDeg,
    },
  };

  const svg = renderPlan(diagram);
  return { svg, plan: diagram, report: makeReport(diagram) };
}

function separationLevel(a, b) {
  const key = a < b ? a + '|' + b : b + '|' + a;
  const rule = SEPARATION_MATRIX[key];
  if (!rule || rule.level === 'none') return 0;
  return rule.level === 'hard' ? 7 : 3;
}

function makeReport(d) {
  const dw = d.adjacency.results.filter((r) => r.need === 'doorway');
  const hardX = d.crossings.filter((i) => i.severity === 'must-fix');
  return {
    site: { w: d.site.w, d: d.site.d, area: d.site.siteArea },
    programArea: d.site.programArea,
    circulation: d.site.circulation,
    structure: d.site.structure,
    outdoor: d.site.outdoor,
    spine: d.skeleton.spine,
    spineSource: d.skeleton.source,
    blockCount: d.blocks.length,
    programCount: d.program.length,
    coverage: r2(d.meta.coverage),
    blockOverlap: d.meta.blockOverlap,
    blockOutOfBounds: d.meta.blockOutOfBounds,
    areaDeviation: r2(d.meta.fitErr * 100),
    worstDeviation: r2(d.meta.worstErr * 100),
    snapped: d.meta.snap.snapped,
    keptDiagonal: d.meta.snap.kept,
    snapRatio: r2(d.meta.snap.ratio * 100),
    doorwayOk: dw.filter((r) => r.status === 'doorway').length,
    doorwayTotal: dw.length,
    wallOnly: d.adjacency.wallOnly,
    unconnected: d.adjacency.unconnected,
    hardCrossings: hardX.length,
    hints: [
      '疏散距离与分区面积是几何估算，不构成规范合规判定。',
      '日照、消防间距、耐火等级需注册建筑师复核。',
    ],
  };
}

// 入口定位：必须落在宿主单元自己的边界边上。
//
// 之前的 bug：取门厅质心的 x，再把 y 投到场地南边界。
// 门厅在左上、南边界那一段是卫生间，于是「主入口」落进了卫生间。
// 根因是把「朝向道路」当成了「沿直线投影到场地边」，没检查投影穿过哪些单元。
//
// 正解：在该单元自己的多边形里找一条朝外的边，
// 边中点就是入口位置 —— 入口必然在自己单元边界上，不会跑进邻居。
function pointInPoly(pt, poly) {
  if (!poly || poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const xi = poly[i].x; const yi = poly[i].y;
    const xj = poly[j].x; const yj = poly[j].y;
    if ((yi > pt.y) !== (yj > pt.y) && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// 入口定位：开在宿主单元「贴着场地边界」的边上。
//
// 两次错误都记在这里：
//   ① 取门厅质心的 x、把 y 投到场地南边界 —— 门厅在左上，
//      南边界那一段是卫生间，主入口跑进了卫生间。
//   ② 改成「找朝道路方向的边」—— 门厅朝南的边外面是卫生间，
//      入口虽然落在门厅边界上，门却开在邻居墙上。
//
// 正解：入口必须同时满足两条 ——
//   a) 边属于该单元自己
//   b) 边的外侧是场地（不是邻居）
// 所以先找「贴场地边界的边」，优先朝道路方向。
function placeEntries(cells, box, side) {
  const out = [];
  const dirOf = (s) => ({ south: [0, -1], north: [0, 1], east: [1, 0], west: [-1, 0] }[s]);
  const backFace = { south: 'north', north: 'south', east: 'west', west: 'east' }[side];
  const sideFace = side === 'south' ? 'east' : (side === 'north' ? 'west' : 'south');
  const roadDir = dirOf(side);

  function outsideIsSite(mx, my, nx, ny, selfId) {
    const probe = { x: mx + nx * 0.8, y: my + ny * 0.8 };
    if (probe.x < -0.5 || probe.y < -0.5 || probe.x > box.w + 0.5 || probe.y > box.d + 0.5) return true;
    return !cells.some((c) => c.id !== selfId && pointInPoly(probe, c.poly));
  }

  function distToSiteEdge(x, y) {
    return Math.min(x, y, box.w - x, box.d - y);
  }

  function bestEdge(cell, preferDir) {
    if (!cell || !cell.poly || cell.poly.length < 3) return null;
    const poly = cell.poly;
    let best = null;
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1.0) continue;
      const nx = dy / len;
      const ny = -dx / len;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (!outsideIsSite(mx, my, nx, ny, cell.id)) continue;
      const edgeDist = distToSiteEdge(mx, my);
      const towardRoad = preferDir ? nx * preferDir[0] + ny * preferDir[1] : 0;
      const score = edgeDist - towardRoad * 3 - len * 0.02;
      if (!best || score < best.score) best = { x: mx, y: my, score, edgeDist };
    }
    return best;
  }

  const put = (label, kind, id, preferDir) => {
    const cell = cells.find((c) => c.id === id);
    if (!cell) return;
    const e = bestEdge(cell, preferDir);
    if (!e) return;
    out.push({ label, kind, x: r2(e.x), y: r2(e.y), serves: id });
  };

  put('主入口', 'entry-main', 'foyer', roadDir);
  put('次入口', 'entry-secondary', 'blackbox', dirOf(sideFace));
  put('后勤货运口', 'service', 'loading', dirOf(backFace));
  put('办公入口', 'entry-admin', 'office', dirOf(sideFace));
  return out;
}
