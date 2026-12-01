#!/usr/bin/env node
// 对照基准冻结：把 legacy 在固定输入上的输出写成 JSON 快照。
//
// 为什么需要：15 个 parity 测试目前直接 import server/src/**，靠「新实现与旧实现逐字段相等」
// 证明搬迁没走样。这个证明力很强，但**绑定了 legacy 代码的存在** —— 删掉 server/ 就等于
// 删掉对照基准。
//
// 正确形态是快照：legacy 还在的时候跑一次，把它在固定输入上的输出存进
// tests/fixtures/parity/*.json；之后测试比对快照，不再依赖 legacy 源码。
// 对照的证明力保留（快照就是旧实现的真实输出），但不再绑死目录。
//
// 用法：node scripts/freeze-parity-fixtures.mjs
// 只在确认新实现是权威时重跑，跑完必须人工看 git diff。
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
// 指纹与特殊值编码必须与测试端共用：差一个字符，比对就永远不等。
import { canonical, digestOf } from '../tests/helpers/snapshot.ts';

const OUT = path.resolve(import.meta.dirname, '..', 'tests', 'fixtures', 'parity');
mkdirSync(OUT, { recursive: true });

/** 固定输入：与旧测试保持一致，换掉就失去对照意义。 */
const SITE = { width: 60, depth: 40, area: 2400 };
const LEVELS = [{ id: 'L1', name: '1F', elev: 0 }, { id: 'L2', name: '2F', elev: 6 }];
const BLOCKS = [
  { id: 'b1', label: '观众厅', mW: 28, mD: 22, layers: 2, floorH: 6, heights: [6, 6], baseElev: 0, ox: 0, oy: 0, color: '#c3ccd4' },
  { id: 'b2', label: '门厅', mW: 10, mD: 8, layers: 1, floorH: 4.5, heights: [4.5], baseElev: 0, ox: 30, oy: 2, color: '#d8cbb6' },
];
const LATITUDES = [0, 23.5, 31.3, 39.9, 45, 60, 66.5];
const ELEVS = [-10, -6.05, -6, -3.15, -0.001, 0, 0.001, 3.6, 7.2, 12, 100];




function save(name, data) {
  const file = path.join(OUT, name + '.json');
  writeFileSync(file, JSON.stringify(canonical(data), null, 1), 'utf8');
  console.log('  ' + name + '.json  ' + (JSON.stringify(data).length / 1024).toFixed(1) + ' KB');
}

console.log('采集 legacy 输出作为对照基准…');

const hints = await import('../server/src/services/design/hints.mjs');
save('hints', {
  constants: { obliquity: hints.OBLIQUITY, lane: hints.FIRE_LANE_WIDTH, human: hints.HUMAN_ONLY },
  winter: LATITUDES.map((lat) => [lat, hints.winterNoonAltitude(lat)]),
  shadow: LATITUDES.map((lat) => [lat, hints.shadowFactor(lat)]),
  solar: [
    { site: SITE, blocks: BLOCKS, latitude: 31.3 },
    { site: SITE, blocks: BLOCKS, latitude: 39.9 },
    { site: {}, blocks: [], latitude: 31.3 },
  ].map((input) => [input, hints.solarHint(input)]),
  fire: [
    { site: SITE, blocks: BLOCKS },
    { site: { width: 10, depth: 8 }, blocks: BLOCKS },
    { site: {}, blocks: [] },
  ].map((input) => [input, hints.fireAccessHint(input)]),
  constraints: [
    { site: SITE, blocks: BLOCKS },
    { site: { width: 200, depth: 200, area: 40000 }, blocks: BLOCKS },
  ].map((input) => [input, hints.constraintHints(input)]),
});

const store = await import('../server/src/services/massing/levelstore.mjs');
save('levelstore', {
  names: ELEVS.map((e) => [e, store.levelName(e)]),
  derived: [
    [{ baseElev: 0 }, { baseElev: 0 }, { baseElev: 12 }],
    [{ baseElev: 0 }, { baseElev: 3.6 }, { baseElev: 7.2 }],
    [{ baseElev: -6 }, { baseElev: 0 }],
    [],
  ].map((blocks) => [blocks, store.deriveLevels(blocks)]),
});

const props = await import('../server/src/services/massing/properties.mjs');
save('properties', {
  psets: BLOCKS.map((b) => [b.label, props.psetsForComponent(b, { levels: LEVELS, site: SITE })]),
  built: props.buildProperties({ blocks: BLOCKS, levels: LEVELS, site: SITE, projectName: '基准项目' }),
});

const dxf = await import('../server/src/services/export/dxf.mjs');
const ifc = await import('../server/src/services/export/ifc.mjs');
const pkg = await import('../server/src/services/export/package.mjs');
save('export', {
  dxf: dxf.toDxf({ blocks: BLOCKS }, SITE),
  dxfSummary: dxf.dxfSummary({ blocks: BLOCKS }, SITE),
  ifc: ifc.toIfc({ blocks: BLOCKS }),
  ifcSummary: ifc.ifcSummary({ blocks: BLOCKS }),
  zipBase64: Buffer.from(pkg.buildZip([{ name: 'a.txt', data: 'hello' }])).toString('base64'),
});

const crawler = await import('../server/src/services/case/crawler.mjs');
const PAGES = [
  '<html><head><title>某美术馆 &mdash; ArchDaily</title></head><body><p>正文段落一</p></body></html>',
  '<head><meta property="og:title" content="og 标题"></head><body><article>' + '内'.repeat(400) + '</article></body>',
  '<body><script>var x = 1;</script><h1>一级标题</h1><div>内容</div></body>',
  '<p>&amp; &lt; &#65; &#x4e2d; &unknown;</p>',
];
save('crawler', {
  decode: PAGES.map((h) => [h, crawler.decodeEntities(h)]),
  text: PAGES.map((h) => [h, crawler.htmlToText(h)]),
  title: PAGES.map((h) => [h, crawler.extractTitle(h)]),
  content: PAGES.map((h) => [h, crawler.extractContent(h)]),
  host: ['https://www.archdaily.com/1', 'http://WWW.Example.COM:8080/a'].map((u) => [u, crawler.hostOf(u)]),
});

const cls = await import('../server/src/services/case/classifier.mjs');
save('classifier', {
  heuristic: [
    { title: '单一体块的美术馆', content: '整体盒子，封闭立面，中庭串联' },
    { title: '分散体量的学校', content: '多个体块，连廊串联，院落组织' },
    { title: '', content: '' },
  ].map((input) => [input, cls.heuristicClassify(input)]),
});



// ── 分区 ──
const zoning = await import('../server/src/services/design/zoning.mjs');
const BRIEF = '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。总建筑面积 3500㎡。基地 60×40 m，南侧临街。';
const SITE_TEXT = '基地 60m×40m，南侧临街';
const siteInfo = zoning.parseSite(SITE_TEXT, { width: 60, depth: 40 });
const planned = zoning.planZones({ site: siteInfo, brief: BRIEF });
save('zoning', {
  parseSite: siteInfo,
  planZones: planned,
  svg: zoning.buildSvg(planned),
});

// ── 体块 ──
const massingMod = await import('../server/src/services/massing/massing.mjs');
const siteIn = {
  site_w: siteInfo.width, site_d: siteInfo.depth, site_area: siteInfo.area,
  site_data: {}, zones: planned.zones,
};
const siteOf = massingMod.siteOf(siteIn);
const derived = massingMod.deriveBlocks(siteIn);
const norm = massingMod.normalizeBlocks(derived.blocks, siteOf);
save('massing', {
  siteOf,
  deriveBlocks: derived,
  normalized: norm,
  // buildRules 的签名是 (blocks, site, name, levels)，不是对象
  rules: massingMod.buildRules(norm, siteOf, '基准项目', []),
  gfa: massingMod.gfaOf(norm),
  footprint: massingMod.footprintOf(norm),
  summaries: {
    // projectIso 是单点投影 (x, y, z) → 屏幕坐标，不是整块投影
    iso: [[0, 0, 0], [10, 0, 0], [0, 5, 0], [0, 0, 7], [28, 12, 22]].map(([x, y, z]) =>
      massingMod.projectIso(x, y, z),
    ),
    // 轴测 SVG 体积大，存摘要：长度 + 首尾片段足以发现格式变化
    axo: (() => {
      const svg = massingMod.buildAxo(norm, siteOf, 'massing');
      return { length: svg.length, head: svg.slice(0, 120), tail: svg.slice(-80) };
    })(),
  },
});

// ── 剖面 ──
const section = await import('../server/src/services/massing/section.mjs');
const cutNs = section.defaultCut(siteOf, 'ns', norm);
save('section', {
  directions: section.SECTION_DIRECTIONS,
  cutNs,
  cutEw: section.defaultCut(siteOf, 'ew', norm),
  pickDirection: section.pickDirection(siteOf, norm),
  built: section.buildSection(norm, siteOf, '基准剖面', { direction: 'ns', cut: cutNs }),
});

// ── 立面 ──
const facade = await import('../server/src/services/massing/facade.mjs');
// 立面逐面片的坐标有 800KB+，不适合进仓库；存摘要 + 校验和。
// 面片几何的字节级一致性由 export.json（OBJ/DXF）负责，这里只锁「面数、边界、参数归一化」。
save('facade', {
  defaults: facade.DEFAULTS,
  // buildFacade 返回 { style, params, faces, facesCount, fins }，不是数组
  styles: ['fin', 'eave', 'louver'].map((style) => {
    const built = facade.buildFacade(norm[0], { style });
    return [
      style,
      {
        facesCount: built.facesCount,
        fins: built.fins,
        params: built.params,
        digest: digestOf({ faces: built.faces, fins: built.fins, params: built.params }),
        firstFace: (built.faces ?? [])[0],
      },
    ];
  }),
  all: { panels: facade.buildFacadeAll(norm, siteOf).length, digest: digestOf(facade.buildFacadeAll(norm, siteOf)) },
});

// ── 风格 ──
const styleMod = await import('../server/src/services/design/style.mjs');
save('style', {
  dims: styleMod.STYLE_DIMS.map((d) => ({ key: d.key, label: d.label })),
  scored: styleMod.scoreStyle(BRIEF),
});

// ── 面积预算 ──
const budget = await import('../server/src/area-budget.mjs');
const bgHints = budget.parseBudgetHints(BRIEF);
const bgPrograms = budget.parseExplicitPrograms(BRIEF);
save('area-budget', {
  hints: bgHints,
  programs: bgPrograms,
  built: budget.buildAreaBudget({
    site: { width: 60, depth: 40, area: 2400 },
    hints: bgHints,
    programs: bgPrograms,
  }),
  basement: budget.estimateBasement({ hints: bgHints, site: { width: 60, depth: 40, area: 2400 } }),
});

// ── SSRF 守卫判定 ──
const netMod = await import('../server/src/security/net.mjs');
const ADDRS = [
  '0.0.0.0','10.0.0.1','100.64.0.1','127.0.0.1','169.254.1.1','172.16.0.1','192.0.2.1',
  '192.168.0.1','198.18.0.1','203.0.113.1','224.0.0.1','240.0.0.1','255.255.255.255',
  '1.1.1.1','8.8.8.8','93.184.216.34','172.15.0.1','172.32.0.1',
  '::','::1','fe80::1','febf::1','fc00::1','fdff::1','ff02::1','2001:db8::1','100::1',
  '::ffff:127.0.0.1','::ffff:8.8.8.8','::ffff:192.168.1.1',
  '64:ff9b::127.0.0.1','64:ff9b::8.8.8.8','2001:4860:4860::8888',
  'not-an-ip','','999.1.1.1','example.com',
];
save('net-guard', { blocked: ADDRS.map((ip) => [ip, netMod.isBlockedIp(ip)]) });

// ── 版本比较 ──
const upd = await import('../server/src/services/system/update.mjs');
const PAIRS = [
  ['1.0.0','1.0.1'],['1.0.1','1.0.0'],['1.0.0','1.0.0'],['2.0.0','1.9.9'],
  ['1.2','1.2.0'],['1.2.0','1.2'],['1','1.0.0.0'],['v1.2.3','1.2.4'],
  ['V2.0.0','2.0.0'],['1.10.0','1.9.0'],['','1.0.0'],['1.0.0',''],
  ['not-a-version','1.0.0'],['0.0.0','0.0.0'],['10.0.0','9.99.99'],
];
save('version', { pairs: PAIRS.map(([a, b]) => [a, b, upd.compareVersion(a, b)]) });

// ── 概念平面 ──
const planSite = await import('../server/src/services/plan/plan-site.mjs');
const planProgram = await import('../server/src/services/plan/plan-program.mjs');
const planFlows = await import('../server/src/services/plan/plan-flows.mjs');
const planPower = await import('../server/src/services/plan/plan-power.mjs');
const planSkeleton = await import('../server/src/services/plan/plan-skeleton.mjs');
const planBlocks = await import('../server/src/services/plan/plan-blocks.mjs');
const planRender = await import('../server/src/services/plan/plan-render.mjs');
const planConcept = await import('../server/src/services/plan/plan-concept.mjs');

const planTheater = planProgram.THEATER_PROGRAM;
const pProgram = planConcept.programFromBrief(BRIEF);
save('plan', {
  theaterProgram: planTheater,
  relations: planProgram.buildRelationMatrix(pProgram, planProgram.THEATER_RELATIONS),
  layoutGraph: planProgram.layoutGraph(pProgram, planProgram.THEATER_RELATIONS),
  // deriveSite 的签名是 (program, opts)，不是对象
  site: planSite.deriveSite(pProgram, { siteArea: 2400, aspect: 1.5, roadSide: 'south' }),
  populations: planFlows.POPULATIONS,
  separations: planFlows.SEPARATION_MATRIX,
  // weightsFromPopulations(program, populations) 两个参数都要
  weights: planFlows.weightsFromPopulations(pProgram, planFlows.POPULATIONS),
  // buildConceptPlan 内部会自己推场地；concept 的 SVG 体积大，只存摘要
  concept: (() => {
    const c = planConcept.buildConceptPlan({ brief: BRIEF, roadSide: 'south', aspect: 1.5 });
    return { keys: Object.keys(c).sort(), svgDigest: digestOf(c.svg ?? ''), blocks: (c.blocks ?? []).length };
  })(),
});

// ── 图片管线 ──
const imgMod = await import('../server/src/services/case/images.mjs');
const HTML = '<img src="https://x/floor-plan.jpg" alt="平面图"><img src="https://x/model.jpg" alt="体块"><img src="https://x/site.jpg" alt="总平面">';
save('images', {
  groups: imgMod.GROUP_DEFS,
  extracted: imgMod.extractImageUrls(HTML).map((m) => ({ src: m.src, alt: m.alt })),
  autoTag: [
    { src: 'https://x/floor-plan-2f.jpg', alt: '', context: '' },
    { src: 'https://x/a.jpg', alt: '总平面图', context: '' },
    { src: 'https://x/b.jpg', alt: '', context: '剖透视 内部空间' },
  ].map((input) => [input, imgMod.autoTag(input)]),
});

console.log('完成：写出到 ' + OUT);