// 概念平面生成（ADR-0013）四步管线封装。
//
// 输入：功能表 + 场地条件
// 输出：{ svg, plan, report }
//
// 与旧 zoning 的关系：旧的走递归二分切分（规整矩形），
// 这条走骨架驱动（先关系后形状）。两条并存。
//
// 这一步是纯计算：输入功能表，输出 SVG 与报告。
// 读库、落盘、写思维链都在 api 的 service 里。
import { deriveSite, placeOutdoor, netBuildableArea, type ProgramItem } from './site.js';
import { splitAttached, attachToHosts, applyAttached } from './attach.js';
import { buildSkeleton } from './skeleton.js';
import { layoutBlocks, checkBlocks } from './blocks.js';
import { fitAreas } from './power.js';
import { snapAllCells } from './snap.js';
import { checkAdjacency } from './adjacency.js';
import type { RelationEdge } from './program.js';
import { flowControlPoints } from './flowpath.js';
import { renderPlan } from './render.js';
import { THEATER_PROGRAM } from './program.js';
import {
  POPULATIONS,
  weightsFromPopulations,
  checkAllCrossings,
  SEPARATION_MATRIX,
  type Flow,
} from './flows.js';
import { parseExplicitPrograms } from '../metrics/area-budget.js';

const r2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * 任务书里的功能名 → 剧场功能表的 id。
 * 流线（POPULATIONS）按 id 认站，名字对不上整条流线会被截断，
 * 所以这里做一张别名表，而不是直接把「主舞台」当新 id 塞进去。
 */
const ID_ALIAS: readonly (readonly [readonly string[], string])[] = [
  [['门厅', '前厅', '入口'], 'foyer'],
  [['售票'], 'ticket'],
  [['观众厅', '剧场', '剧院', '报告厅'], 'hall'],
  [['主舞台', '舞台'], 'stage'],
  [['侧台', '后台'], 'backstage'],
  [['化妆'], 'dressing'],
  [['排练'], 'rehearsal'],
  [['黑匣子'], 'blackbox'],
  [['咖啡', '茶室', '餐饮'], 'cafe'],
  [['卫生间', '洗手间'], 'wc'],
  [['办公', '办公区', '工作室'], 'office'],
  [['设备', '机房'], 'plant'],
  [['卸货', '仓储', '库房'], 'loading'],
];

/** 从任务书里取功能表。写明了「观众厅 620㎡」就用它，取不到才退回剧场默认表。 */
export function programFromBrief(brief = ''): ProgramItem[] | null {
  const explicit = parseExplicitPrograms(brief);
  if (!explicit.length) return null;
  const used = new Set<string>();
  return explicit.map((item) => {
    const alias = ID_ALIAS.find(([kws]) => kws.some((kw) => item.label.includes(kw)));
    let id = alias ? alias[1] : `p${explicit.indexOf(item) + 1}`;
    while (used.has(id)) id = `${id}_${used.size}`;
    used.add(id);
    // 任务书写的是「观众厅 620㎡」这种房间面积，按单层理解。
    // 不写 floors 的话体块按功能名猜 2–4 层，GFA 被乘成 5467㎡，
    // 超过任务书 3500 的硬约束 —— 那是凭空变出来的面积。
    // 与 area-budget 对显式面积的口径保持一致。
    return {
      id,
      label: item.label,
      area: item.area,
      floors: 1,
      level: 0,
      kind: alias ? undefined : 'public',
    };
  }).map((p) => ({
    ...p,
    kind: p.kind || (['plant', 'loading'].includes(p.id) ? 'service' : 'public'),
  }));
}

export interface ConceptInput {
  program?: ProgramItem[];
  brief?: string;
  roadSide?: string;
  aspect?: number;
  snapDeg?: number;
  siteW?: number;
  siteD?: number;
  siteArea?: number;
  mustPass?: string[];
}

export interface ConceptMeta {
  coverage: number;
  blockOverlap: number;
  blockOutOfBounds: number;
  fitErr: number | null;
  worstErr: number | null;
  snap: { snapped: number; kept: number; ratio: number };
  snapDeg: number;
  dropped: { id: string; label: string; area: number }[];
  shrunk: { id: string; label: string; area: number }[];
}

/**
 * 分区单元：Power 切分结果 + 功能语义（标签/类型/需求面积）。
 * 不继承 PowerCell —— 吸附后的多边形已经没有「种子」的概念，
 * 要求 seed 只会逼调用方造一个假种子。
 */
export interface ConceptCell {
  id: string;
  poly: { x: number; y: number }[];
  area: number;
  centroid: { x: number; y: number };
  needArea: number | null;
  label: string;
  kind: string;
}

export interface ConceptPlan {
  box: { w: number; h: number };
  site: ReturnType<typeof deriveSite>;
  outdoor: ReturnType<typeof placeOutdoor>;
  netArea: number;
  program: readonly ProgramItem[];
  attached: ReturnType<typeof attachToHosts>;
  skeleton: { spine: string[]; source: string };
  blocks: ReturnType<typeof layoutBlocks>['blocks'];
  blocksInBox: ReturnType<typeof layoutBlocks>['blocks'];
  cells: ConceptCell[];
  flows: Flow[];
  entries: { label: string; kind: string; x: number; y: number; serves: string }[];
  crossings: ReturnType<typeof checkAllCrossings>;
  adjacency: ReturnType<typeof checkAdjacency>;
  meta: ConceptMeta;
}

export interface ConceptReport {
  site: { w: number; d: number; area: number };
  programArea: number;
  circulation: number;
  structure: number;
  outdoor: number;
  spine: string[];
  spineSource: string;
  blockCount: number;
  programCount: number;
  coverage: number;
  blockOverlap: number;
  blockOutOfBounds: number;
  areaDeviation: number;
  worstDeviation: number;
  snapped: number;
  keptDiagonal: number;
  snapRatio: number;
  doorwayOk: number;
  doorwayTotal: number;
  wallOnly: number;
  unconnected: number;
  hardCrossings: number;
  dropped: { id: string; label: string; area: number }[];
  shrunk: { id: string; label: string; area: number }[];
  hints: string[];
}

function separationLevel(a: string, b: string): number {
  const key = a < b ? a + '|' + b : b + '|' + a;
  const rule = SEPARATION_MATRIX[key];
  if (!rule || rule.level === 'none') return 0;
  return rule.level === 'hard' ? 7 : 3;
}

function makeReport(d: ConceptPlan): ConceptReport {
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
    areaDeviation: r2((d.meta.fitErr ?? 0) * 100),
    worstDeviation: r2((d.meta.worstErr ?? 0) * 100),
    snapped: d.meta.snap.snapped,
    keptDiagonal: d.meta.snap.kept,
    snapRatio: r2(d.meta.snap.ratio * 100),
    doorwayOk: dw.filter((r) => r.status === 'doorway').length,
    doorwayTotal: dw.length,
    wallOnly: d.adjacency.wallOnly,
    unconnected: d.adjacency.unconnected,
    hardCrossings: hardX.length,
    // 放不下的功能要报出来：早先静默丢弃，清单 8 项只落 6 块也没人知道。
    dropped: d.meta.dropped,
    shrunk: d.meta.shrunk,
    hints: [
      '疏散距离与分区面积是几何估算，不构成规范合规判定。',
      '日照、消防间距、耐火等级需注册建筑师复核。',
    ],
  };
}

function pointInPoly(pt: { x: number; y: number }, poly: readonly { x: number; y: number }[]): boolean {
  if (!poly || poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const xi = poly[i]!.x;
    const yi = poly[i]!.y;
    const xj = poly[j]!.x;
    const yj = poly[j]!.y;
    if (yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * 入口定位：开在宿主单元「贴着场地边界」的边上。
 *
 * 两次错误都记在这里：
 *   ① 取门厅质心的 x、把 y 投到场地南边界 —— 门厅在左上，
 *      南边界那一段是卫生间，主入口跑进了卫生间。
 *   ② 改成「找朝道路方向的边」—— 门厅朝南的边外面是卫生间，
 *      入口虽然落在门厅边界上，门却开在邻居墙上。
 *
 * 正解：入口必须同时满足两条 ——
 *   a) 边属于该单元自己
 *   b) 边的外侧是场地（不是邻居）
 * 所以先找「贴场地边界的边」，优先朝道路方向。
 */
function placeEntries(
  cells: readonly { id: string; poly: { x: number; y: number }[] }[],
  box: { w: number; d: number },
  side: string,
): { label: string; kind: string; x: number; y: number; serves: string }[] {
  const out: { label: string; kind: string; x: number; y: number; serves: string }[] = [];
  const dirMap: Record<string, [number, number]> = {
    south: [0, -1],
    north: [0, 1],
    east: [1, 0],
    west: [-1, 0],
  };
  const backFaceMap: Record<string, string> = { south: 'north', north: 'south', east: 'west', west: 'east' };
  const backFace = backFaceMap[side] ?? 'north';
  const sideFace = side === 'south' ? 'east' : side === 'north' ? 'west' : 'south';
  const roadDir = dirMap[side];

  function outsideIsSite(mx: number, my: number, nx: number, ny: number, selfId: string): boolean {
    const probe = { x: mx + nx * 0.8, y: my + ny * 0.8 };
    if (probe.x < -0.5 || probe.y < -0.5 || probe.x > box.w + 0.5 || probe.y > box.d + 0.5) return true;
    return !cells.some((c) => c.id !== selfId && pointInPoly(probe, c.poly));
  }

  function distToSiteEdge(x: number, y: number): number {
    return Math.min(x, y, box.w - x, box.d - y);
  }

  function bestEdge(
    cell: { id: string; poly: { x: number; y: number }[] } | undefined,
    preferDir: [number, number] | undefined,
  ): { x: number; y: number; score: number; edgeDist: number } | null {
    if (!cell || !cell.poly || cell.poly.length < 3) return null;
    const poly = cell.poly;
    let best: { x: number; y: number; score: number; edgeDist: number } | null = null;
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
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

  const put = (
    label: string,
    kind: string,
    id: string,
    preferDir: [number, number] | undefined,
  ): void => {
    const cell = cells.find((c) => c.id === id);
    if (!cell) return;
    const e = bestEdge(cell, preferDir);
    if (!e) return;
    out.push({ label, kind, x: r2(e.x), y: r2(e.y), serves: id });
  };

  put('主入口', 'entry-main', 'foyer', roadDir);
  put('次入口', 'entry-secondary', 'blackbox', dirMap[sideFace]);
  put('后勤货运口', 'service', 'loading', dirMap[backFace]);
  put('办公入口', 'entry-admin', 'office', dirMap[sideFace]);
  return out;
}

export interface ConceptResult {
  svg: string;
  plan: ConceptPlan;
  report: ConceptReport;
}

/** 概念平面生成：骨架驱动的四步管线。 */
export function buildConceptPlan(input: ConceptInput = {}): ConceptResult {
  const program =
    input.program && input.program.length
      ? input.program
      : programFromBrief(input.brief) || (THEATER_PROGRAM as ProgramItem[]);
  const roadSide = input.roadSide || 'south';
  const aspect = Number(input.aspect) || 1.6;
  const snapDeg = Number(input.snapDeg) || 12;

  // 1 场地
  // 项目里有真实基地尺寸时必须用它：早先只按功能面积反推，
  // 于是「分区/概念平面」算的是另一块地，和任务书写的 85.5×53.5 对不上。
  const site = deriveSite(program, {
    aspect,
    roadSide,
    siteW: Number(input.siteW) || undefined,
    siteD: Number(input.siteD) || undefined,
    siteArea: Number(input.siteArea) || undefined,
  });
  const outdoor = placeOutdoor(site, { roadSide });
  const netArea = netBuildableArea(site, outdoor);

  // 2 权重
  const w = weightsFromPopulations(program, POPULATIONS);
  const score = w.score;
  const evidence = w.evidence;
  // 用 RelationEdge：骨架/布排要读 acoustic 与 strength，
  // 只给 AdjRelation 那几个字段会在下游拿不到。
  const edges: RelationEdge[] = [];
  for (const [k, v] of score) {
    const ab = k.split('|');
    const sep = separationLevel(ab[0]!, ab[1]!);
    edges.push({
      a: ab[0]!,
      b: ab[1]!,
      flow: v,
      service: 0,
      acoustic: 0,
      strength: v - sep * 1.5,
      hard: v >= 10,
      reason: evidence.get(k) || '',
    });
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
  // 块要交给体块用，必须严格不重叠。blockBox 的比例是 box 的 1.5 倍
  // （w = √(面积×1.5×aspect)），所以分轴缩放会把不重叠的块拉成互相重叠（实测 6 对）。
  // 这里改用单一缩放系数并居中，矩形关系原样保留。
  const fitScale = Math.min(box.w / blockBox.w, box.d / blockBox.d);
  const offsetX = (box.w - blockBox.w * fitScale) / 2;
  const offsetY = (box.d - blockBox.d * fitScale) / 2;
  const blocksInBox = layout.blocks.map((b) => ({
    ...b,
    x: b.x * fitScale + offsetX,
    y: b.y * fitScale + offsetY,
    w: b.w * fitScale,
    d: b.d * fitScale,
  }));
  const seeds = layout.seeds.map((s) => ({ ...s, x: s.x * fitScale + offsetX, y: s.y * fitScale + offsetY }));

  // 6 分区 + 吸附
  const needById = new Map(programForLayout.map((p) => [p.id, p.area]));
  const fitted = fitAreas(seeds, box, (s) => needById.get(s.id) || (s.area ?? 0), { rounds: 300 });
  const snapped = snapAllCells(fitted.cells, snapDeg);
  // 显式声明形状：用 Record 强转会把 poly / centroid 这些字段在类型上抹掉，
  // 下游 checkAdjacency / renderPlan 就全部报"缺少属性"。
  const cells: ConceptCell[] = snapped.cells.map((c) => {
    const orig = program.find((p) => p.id === c.id);
    return {
      id: c.id,
      poly: c.poly,
      area: c.area,
      centroid: c.centroid,
      needArea: orig ? orig.area : null,
      label: orig ? orig.label : c.id,
      kind: orig?.kind ?? 'public',
    };
  });

  // 7 交接 + 流线
  const adjacency = checkAdjacency(cells, edges);
  const idToPoint = new Map(cells.map((c) => [c.id, { x: c.centroid.x, y: c.centroid.y }]));
  const entries = placeEntries(cells, box, roadSide);

  // 入口点绑进 idToPoint，否则流线的第一站（ENTRY_MAIN 等）取不到坐标，
  // 整条路径会被截断成「门厅 → 观众厅」（实测丢掉了主入口与售票）。
  const bind = (key: string, kind: string): void => {
    const e = entries.find((x) => x.kind === kind);
    if (e) idToPoint.set(key, { x: e.x, y: e.y });
  };
  bind('ENTRY_MAIN', 'entry-main');
  bind('EXIT_MAIN', 'entry-main');
  bind('ENTRY_STAFF', 'entry-secondary');
  bind('ENTRY_SERVICE', 'service');
  bind('ENTRY_ADMIN', 'entry-admin');

  const attachedHost = new Map(attachedList.filter((a) => a.host).map((a) => [a.id, a.host as string]));
  const flows: Flow[] = ['audience', 'staff', 'performer', 'service'].map((pid) => {
    const pop = POPULATIONS[pid]!;
    return { ...pop, points: flowControlPoints(pop.stops, idToPoint, cells, attachedHost) };
  });
  const crossings = checkAllCrossings(flows);

  const diagram: ConceptPlan = {
    box: { w: box.w, h: box.d },
    site,
    outdoor,
    netArea,
    program: programForLayout,
    attached: attachedList,
    skeleton: { spine: skeleton.spine, source: skeleton.spineSource },
    blocks: layout.blocks,
    blocksInBox,
    cells,
    flows,
    entries,
    crossings,
    adjacency,
    meta: {
      coverage: layout.coverage,
      blockOverlap: blockCheck.overlap,
      blockOutOfBounds: blockCheck.outOfBounds,
      fitErr: fitted.meanErr,
      worstErr: fitted.worstErr,
      snap: snapped.stats,
      snapDeg,
      dropped: layout.dropped,
      shrunk: layout.shrunk,
    },
  };

  const svg = renderPlan({
    box: { w: box.w, h: box.d },
    cells,
    nodes: cells.map((c) => ({ id: c.id, label: c.label, kind: c.kind })),
    flows,
    entries,
    stairs: [],
  });
  const report = makeReport(diagram);
  // 一条块都排不出来时不能说「成了」。早先直接在空骨架上出图，
  // 前端拿到一张只有场地红线的 SVG 和 0 个分区，看不出是失败了。
  if (!cells.length) {
    const why = report.spine.length
      ? `概念平面排不出单元：主轴 ${report.spine.join('→')} 诸元面积不足，检查功能表的面积`
      : '概念平面排不出单元：功能之间没有足够的关系强度定出主轴。这条管线面向有明确人流关系的建筑（剧场、展馆、交通建筑），住宅、办公这类以房间重复为主的类型请用规则分区';
    throw new Error(why);
  }
  return { svg, plan: diagram, report };
}