// 体块：把分区转成可建造的灰盒（OBJ）、轴测图、参数规则。
// 关键点：体块必须落在分区对应的平面位置上，导出到 SketchUp / Rhino 后不能叠在原点。
import { all, one, run, touchProject } from '../db.mjs';
import { HttpError, notFound } from '../http.mjs';
import { nowIso, clamp, round } from '../util.mjs';
import { generate, aiStatus } from '../ai.mjs';
import { appendEntry } from './chain.mjs';
import { getZoning, findZoning } from './zoning.mjs';
import { levelsOf, summarizeLevels, outdoorGround, DEFAULT_SLAB } from './levels.mjs';
import { constraintHints } from './hints.mjs';
import { toComponent, componentSummary, listComponentTypes } from './components.mjs';
import { attachLevels, normalizeLevels, setLevelElevation } from './levelstore.mjs';
import { buildProperties, psetsSummary } from './properties.mjs';
import { buildSection } from './section.mjs';

const LAYERS_BY_LABEL = [
  { kw: ['剧场', '剧院'], layers: 4 },
  { kw: ['展厅', '展览'], layers: 2 },
  { kw: ['阅览', '图书'], layers: 3 },
  { kw: ['教室', '教学'], layers: 3 },
  { kw: ['办公', '工作室'], layers: 4 },
  { kw: ['客房', '民宿'], layers: 3 },
  { kw: ['住宅', '公寓'], layers: 6 },
  { kw: ['门厅', '接待'], layers: 1 },
  { kw: ['咖啡', '餐饮'], layers: 1 },
  { kw: ['商业'], layers: 2 },
  { kw: ['多功能', '报告厅'], layers: 2 },
  { kw: ['排练', '黑匣子'], layers: 2 },
  { kw: ['后勤', '设备'], layers: 1 },
];

function defaultLayers(block) {
  const found = LAYERS_BY_LABEL.find((item) => item.kw.some((k) => block.label.includes(k)));
  if (found) return found.layers;
  return block.kind === 'support' ? 2 : 4;
}

export function siteOf(zoning) {
  return {
    width: Number(zoning?.site_w) || 80,
    depth: Number(zoning?.site_d) || 60,
    area: Number(zoning?.site_area) || (Number(zoning?.site_w) || 80) * (Number(zoning?.site_d) || 60),
    vertical: zoning?.site_data?.vertical || null,
  };
}

// 体块比它的分区活得久：分区删掉之后，基地尺寸只能从生成时写进 rules.site 的那一份里取。
// 早先这里一律回落到 80×60，结果导出的 OBJ 红线、轴测底图、规则里的容积率全部按假基地算，
// 和屏幕上（前端读的正是 rules.site）显示的对不上。
export function siteOfMassing(massing, zoning = undefined) {
  const zone = zoning !== undefined
    ? zoning
    : (massing?.zoning_id ? findZoning(massing.zoning_id) : null);
  if (zone) return siteOf(zone);
  const saved = massing?.rules?.site;
  const width = Number(saved?.width) || 0;
  const depth = Number(saved?.depth) || 0;
  if (width > 0 && depth > 0) {
    const area = Number(saved?.area) || width * depth;
    return { width, depth, area: area > 0 ? area : width * depth, vertical: saved?.vertical || null };
  }
  return { width: 80, depth: 60, area: 4800, vertical: null };
}

export function deriveBlocks(zoning, brief = '') {
  const site = siteOf(zoning);
  const buildable = (zoning.zones || []).filter((z) => z.kind === 'volume' || z.kind === 'support');
  const blocks = buildable.map((zone, i) => {
    // 体块直接落在分区边界上：早先的 6% 退让只是出图间距（便于读图），
    // 却把建筑面积砍掉约 23%，导致体块 GFA 与分区估算对不上（#13）。
    // 真正的建筑退距应作为显式输入，而不是统一乘在几何上。
    const w = (zone.w / 100) * site.width;
    const d = (zone.h / 100) * site.depth;
    const ox = (zone.x / 100) * site.width;
    const oy = (zone.y / 100) * site.depth;
    const block = {
      id: zone.id || `b${i + 1}`,
      zone_id: zone.id || '',
      label: zone.label,
      kind: zone.kind,
      mW: round(w, 1),
      mD: round(d, 1),
      ox: round(ox, 1),
      oy: round(oy, 1),
      // floors 为 0 表示「按功能名查层数表」：概念平面落库时把这一步留给体块，
      // 因为层数取决于建筑类型而不是画图时的层号。
      layers: Math.max(1, Number(zone.floors) || defaultLayers(zone)),
      floorH: 3.6,
      // 楼面基准标高：默认 ±0.000；地下层由调用方给负值。
      baseElev: Number(zone.baseElev) || 0,
      color: zone.color || '#c3ccd4',
      note: zone.note || '',
    };
    block.heights = normalizeHeights(null, block.layers, block.floorH);
    block.mH = round(block.heights.reduce((sum, h) => sum + h, 0), 1);
    return block;
  });
  return { site, blocks };
}

// 前端可改层数/层高/占地；这里统一夹紧到合理区间，防止导出 0 高或超高层。
export function normalizeBlocks(blocks, site) {
  // 读库/脏入参里可能混进 null，跳过而不是整个接口 500；写入侧由 assertBlocksInput 拦成 400。
  return (Array.isArray(blocks) ? blocks : [])
    .filter((b) => b && typeof b === 'object' && !Array.isArray(b))
    .map((b, i) => {
      const mW = clamp(Number(b.mW) || 6, 2, site.width);
      const mD = clamp(Number(b.mD) || 6, 2, site.depth);
      const ox = clamp(Number(b.ox) || 0, 0, Math.max(0, site.width - mW));
      const oy = clamp(Number(b.oy) || 0, 0, Math.max(0, site.depth - mD));
      // 层高既能给单值 floorH，也能给每层一个高度 heights；heights 优先。
      const layers = Math.round(clamp(Number(b.layers) || 1, 1, 40));
      const floorH = clamp(Number(b.floorH) || 3.6, 2.2, 8);
      const heights = normalizeHeights(b.heights, layers, floorH);
      return {
        id: String(b.id || `b${i + 1}`),
        zone_id: String(b.zone_id || ''),
        label: String(b.label || `体块 ${i + 1}`).slice(0, 30),
        kind: b.kind === 'support' ? 'support' : 'volume',
        mW: round(mW, 1),
        mD: round(mD, 1),
        ox: round(ox, 1),
        oy: round(oy, 1),
        layers: heights.length,
        floorH: round(heights.reduce((sum, h) => sum + h, 0) / heights.length, 2),
        heights,
        mH: round(heights.reduce((sum, h) => sum + h, 0), 2),
        baseElev: round(clamp(Number(b.baseElev) || 0, -60, 60), 2),
        // 逐层四边收进：不填就是全 0（每层同轮廓），旧数据不需要迁移。
        insets: normalizeInsets(b.insets, heights.length),
        // 保留 Level 引用：丢了它，改 Level 标高时块会被当成「没挂过」重新挂到新 Level 上。
        levelId: String(b.levelId || '').slice(0, 12),
        slabThickness: round(clamp(Number(b.slabThickness) || DEFAULT_SLAB, 0.1, 0.6), 2),
        color: String(b.color || '#c3ccd4'),
        note: String(b.note || '').slice(0, 200),
      };
    });
}

// 每层的四边收进量（米）：正数是收进，负数是悬挑。
// 未给时全 0，即「每层同一轮廓」——现有数据无需迁移。
export function normalizeInsets(input, layers = 1) {
  const list = Array.isArray(input) ? input : [];
  const target = Math.max(1, Math.round(Number(layers) || 1));
  return Array.from({ length: target }, (_, i) => {
    const raw = list[i] && typeof list[i] === 'object' ? list[i] : {};
    const pick = (key) => round(clamp(Number(raw[key]) || 0, -6, 50), 2);
    return { n: pick('n'), s: pick('s'), e: pick('e'), w: pick('w') };
  });
}

// 某层实际轮廓：首层轮廓减去该层四边收进量。
export function footprintOf(block, index = 0) {
  const insets = Array.isArray(block?.insets) && block.insets[index]
    ? block.insets[index]
    : { n: 0, s: 0, e: 0, w: 0 };
  const w = Math.max(0.5, (Number(block?.mW) || 0) - (Number(insets.w) || 0) - (Number(insets.e) || 0));
  const d = Math.max(0.5, (Number(block?.mD) || 0) - (Number(insets.n) || 0) - (Number(insets.s) || 0));
  const ox = (Number(block?.ox) || 0) + (Number(insets.w) || 0);
  const oy = (Number(block?.oy) || 0) + (Number(insets.n) || 0);
  return { w: round(w, 2), d: round(d, 2), ox: round(ox, 2), oy: round(oy, 2), area: round(w * d, 2) };
}

// GFA 两种口径：各层实际轮廓累加（默认）与首层 × 层数（旧口径，忽略退台）。
export function gfaOf(block) {
  const insets = Array.isArray(block?.insets) ? block.insets : [];
  const floors = Math.max(1, Number(block?.layers) || 1);
  let actual = 0;
  for (let i = 0; i < floors; i += 1) actual += footprintOf(block, i).area;
  const prism = (Number(block?.mW) || 0) * (Number(block?.mD) || 0) * floors;
  return {
    actual: round(actual, 2),
    prism: round(prism, 2),
    diff: round(prism - actual, 2),
    setback: actual < prism - 0.01,
  };
}

// 每层高度：数组长度必须与 layers 一致才采信；不一致就按单值层高重排。
// 约定：调用方改逐层高度时要同时给 layers = heights.length —— 否则分不清
// 是「要 4 层渐变」还是「只改层数、旧的高度数组作废」，服务端不猜。
export function normalizeHeights(input, layers = 1, floorH = 3.6) {
  const list = Array.isArray(input) ? input.map((value) => clamp(Number(value) || floorH, 2.2, 8)) : [];
  const uniform = clamp(Number(floorH) || 3.6, 2.2, 8);
  if (list.length && layers && list.length !== Math.round(Number(layers))) {
    return normalizeHeights(null, layers, uniform);
  }
  const target = Math.max(1, Math.round(clamp(Number(layers) || list.length || 1, 1, 40)));
  while (list.length < target) list.push(uniform);
  return list.slice(0, target).map((value) => round(value, 2));
}

// 逐层累计标高：轴测与 OBJ 都用这一份，避免两处各算一遍。
export function floorsOf(block) {
  const heights = Array.isArray(block?.heights) && block.heights.length
    ? block.heights
    : normalizeHeights(null, block?.layers || 1, block?.floorH || 3.6);
  let top = 0;
  return heights.map((height, index) => {
    const bottom = top;
    top = round(top + height, 2);
    return { index, height: round(height, 2), bottom, top };
  });
}

// 写接口的入参校验：必须是对象数组。混进 null 时归一化会读到 b.mW 直接抛 TypeError，
// 那会变成 500，而这本该是一次 400。
function assertBlocksInput(blocks) {
  if (!Array.isArray(blocks)) throw new HttpError(400, '体块数据必须是数组');
  if (blocks.some((b) => !b || typeof b !== 'object' || Array.isArray(b))) {
    throw new HttpError(400, '体块数据里有一项不是有效对象');
  }
  if (!blocks.length) throw new HttpError(400, '至少要保留一个体块，否则导出的模型是空的');
}

function safeObjName(label) {
  return String(label || 'block').replace(/\s+/g, '_').replace(/[^\w\u4e00-\u9fa5-]/g, '') || 'block';
}

// OBJ 文件头：两种方式共用。
function objHeader(site, name, mode) {
  const vertical = site.vertical;
  const verticalLine = vertical
    ? `# 竖向：${vertical.drop ? `高差约 ${vertical.drop} m，` : ''}低侧 ${vertical.lowSide || '未定'}，±0.000 按${vertical.datum === 'low' ? '低侧' : '高侧'}${vertical.basement ? `，地下 ${vertical.basement.floors} 层${vertical.basement.uses?.length ? `（${vertical.basement.uses.join('、')}）` : ''}` : ''}`
    : null;
  return [
    `# ArchAI Studio · ${name}`,
    '# 单位：米；原点：基地西南角；+x 向东，+z 向北，+y 向上',
    `# 基地：${round(site.width, 1)} × ${round(site.depth, 1)} m`,
    ...(verticalLine ? [verticalLine] : []),
    `# 导出方式：${mode}`,
    '',
    'o site_boundary',
    'v 0 0 0',
    `v ${round(site.width, 1)} 0 0`,
    `v ${round(site.width, 1)} 0 ${round(site.depth, 1)}`,
    `v 0 0 ${round(site.depth, 1)}`,
    'l 1 2 3 4 1',
    '',
  ];
}

const OBJ_FACES = [
  [0, 1, 2, 3], // 底面
  [4, 7, 6, 5], // 顶面
  [0, 4, 5, 1], // 南
  [1, 5, 6, 2], // 东
  [2, 6, 7, 3], // 北
  [3, 7, 4, 0], // 西
];

// 逐层出块：每层按实际轮廓出 8 顶点 6 面。
// 退台后各层轮廓不同，这是唯一能量出真实逐层尺寸的方式；代价是面数 = 层数 × 6。
export function buildObjPerFloor(blocks, site, name = 'massing') {
  const lines = objHeader(site, name, '逐层出块（每层按实际轮廓出 8 顶点 6 面）');
  let offset = 4;
  for (const b of blocks) {
    const floors = levelsOf(b, site);
    for (const floor of floors) {
      const fp = footprintOf(b, floor.index);
      const x0 = fp.ox;
      const x1 = fp.ox + fp.w;
      const z0 = fp.oy;
      const z1 = fp.oy + fp.d;
      const y0 = floor.elevation;
      const y1 = floor.top;
      const setback = fp.w < b.mW - 0.01 || fp.d < b.mD - 0.01;
      lines.push(`o ${safeObjName(b.label)}_F${floor.index + 1}${setback ? '_退台' : ''}`);
      lines.push(`# 第 ${floor.index + 1} 层：${fp.w.toFixed(2)} × ${fp.d.toFixed(2)} m，层高 ${floor.height.toFixed(2)} m，楼面 ${y0.toFixed(2)} m，${floor.label}`);
      for (const [x, y, z] of [
        [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
        [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
      ]) lines.push(`v ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
      for (const f of OBJ_FACES) lines.push(`f ${f.map((i) => i + offset + 1).join(' ')}`);
      offset += 8;
      lines.push('');
    }
  }
  return lines.join('\n');
}

// 整体包络：退台信息全丢，只保留「首层轮廓 + 总高」的一个 8 点 6 面。
// 保住旧导入约定（体块永远 8 顶点），代价是量不出退台；GFA 只能用首层 × 层数。
export function buildObjEnvelope(blocks, site, name = 'massing') {
  const lines = objHeader(site, name, '整体包络（每块 8 顶点 6 面，丢弃退台）');
  let offset = 4;
  for (const b of blocks) {
    const x0 = b.ox;
    const x1 = b.ox + b.mW;
    const z0 = b.oy;
    const z1 = b.oy + b.mD;
    const y0 = Number(b.baseElev) || 0;
    const h = y0 + b.mH;
    const gfa = gfaOf(b);
    lines.push(`o ${safeObjName(b.label)}`);
    if (gfa.setback) {
      lines.push(`# 注意：这块有退台，包络取首层轮廓；实际 GFA ${gfa.actual} m²，包络折算 ${gfa.prism} m²`);
    }
    for (const [x, y, z] of [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1],
    ]) lines.push(`v ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
    for (const f of OBJ_FACES) lines.push(`f ${f.map((i) => i + offset + 1).join(' ')}`);
    offset += 8;
    lines.push('');
  }
  return lines.join('\n');
}

// 默认导出走逐层出块（GFA 口径已定为各层累加，几何必须对得上）。
// 需要 8 点 6 面时用 buildObjEnvelope。
export function buildObj(blocks, site, name = 'massing', mode = 'per-floor') {
  return mode === 'envelope'
    ? buildObjEnvelope(blocks, site, name)
    : buildObjPerFloor(blocks, site, name);
}

// 旧实现保留名字给不关心退台的调用方（等价于 envelope + 逐层楼层线）。
function buildObjLegacy(blocks, site, name = 'massing') {
  const vertical = site.vertical;
  const verticalLine = vertical
    ? `# 竖向：${vertical.drop ? `高差约 ${vertical.drop} m，` : ''}低侧 ${vertical.lowSide || '未定'}，±0.000 按${vertical.datum === 'low' ? '低侧' : '高侧'}${vertical.basement ? `，地下 ${vertical.basement.floors} 层${vertical.basement.uses?.length ? `（${vertical.basement.uses.join('、')}）` : ''}` : ''}`
    : null;
  const lines = [
    `# ArchAI Studio · ${name}`,
    '# 单位：米；原点：基地西南角；+x 向东，+z 向北，+y 向上',
    `# 基地：${round(site.width, 1)} × ${round(site.depth, 1)} m`,
    ...(verticalLine ? [verticalLine] : []),
    '',
    'o site_boundary',
    `v 0 0 0`,
    `v ${round(site.width, 1)} 0 0`,
    `v ${round(site.width, 1)} 0 ${round(site.depth, 1)}`,
    `v 0 0 ${round(site.depth, 1)}`,
    'l 1 2 3 4 1',
    '',
  ];
  let offset = 4; // 已写入 4 个边界顶点
  for (const b of blocks) {
    const x0 = b.ox;
    const x1 = b.ox + b.mW;
    const z0 = b.oy;
    const z1 = b.oy + b.mD;
    // 楼面基准标高：普通体块是 0，地下体块是负值；高度仍是 mH。
    const y0 = Number(b.baseElev) || 0;
    const h = y0 + b.mH;
    const verts = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1],
    ];
    lines.push(`o ${safeObjName(b.label)}`);
    for (const [x, y, z] of verts) {
      lines.push(`v ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
    }
    const faces = [
      [0, 1, 2, 3], // 底面
      [4, 7, 6, 5], // 顶面
      [0, 4, 5, 1], // 南
      [1, 5, 6, 2], // 东
      [2, 6, 7, 3], // 北
      [3, 7, 4, 0], // 西
    ];
    for (const f of faces) {
      lines.push(`f ${f.map((i) => i + offset + 1).join(' ')}`);
    }
    offset += 8;
    // 楼层线：外围仍是 8 顶点 6 面，每层另加 4 个顶点 + 一个 l 环，
    // 导入 SketchUp / Rhino 后能直接量出每层层高。
    const floors = levelsOf(b, site);
    if (floors.length > 1) {
      for (const floor of floors.slice(0, -1)) {
        lines.push(`# 第 ${floor.index + 1} 层：层高 ${floor.height.toFixed(2)} m，楼面 ${floor.elevation.toFixed(2)} m，${floor.label}（埋深 ${floor.embedDepth.toFixed(2)} m ÷ 净高 ${floor.netHeight.toFixed(2)} m）`);
        const ring = [[x0, floor.top, z0], [x1, floor.top, z0], [x1, floor.top, z1], [x0, floor.top, z1]];
        for (const [x, y, z] of ring) lines.push(`v ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
        lines.push(`l ${offset + 1} ${offset + 2} ${offset + 3} ${offset + 4} ${offset + 1}`);
        offset += 4;
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}

const ISO_COS = Math.cos(Math.PI / 6);
const ISO_SIN = 0.5;

export function projectIso(x, y, z) {
  return {
    x: (x - z) * ISO_COS,
    y: (x + z) * ISO_SIN - y,
  };
}

// 轴测图：按沿视线的深度从远到近画（画家算法），画顶面 + 近侧两面（x1 / z1）。
export function buildAxo(blocks, site, name = 'massing') {
  const W = 960;
  const H = 620;
  const pad = 70;
  const cx = site.width / 2;
  const cz = site.depth / 2;
  const maxH = Math.max(1, ...blocks.map((b) => b.mH));
  const project = (x, y, z) => {
    const p = projectIso(x - cx, y, z - cz);
    return { x: p.x, y: p.y };
  };

  // 先算包围盒，再统一缩放
  const probe = [];
  for (const b of blocks) {
    for (const [x, y, z] of [
      [b.ox, Number(b.baseElev) || 0, b.oy], [b.ox + b.mW, Number(b.baseElev) || 0, b.oy], [b.ox, Number(b.baseElev) || 0, b.oy + b.mD], [b.ox + b.mW, Number(b.baseElev) || 0, b.oy + b.mD],
      [b.ox, (Number(b.baseElev) || 0) + b.mH, b.oy], [b.ox + b.mW, (Number(b.baseElev) || 0) + b.mH, b.oy], [b.ox, (Number(b.baseElev) || 0) + b.mH, b.oy + b.mD], [b.ox + b.mW, (Number(b.baseElev) || 0) + b.mH, b.oy + b.mD],
    ]) probe.push(project(x, y, z));
  }
  for (const [x, z] of [[0, 0], [site.width, 0], [0, site.depth], [site.width, site.depth]]) probe.push(project(x, 0, z));
  const minX = Math.min(...probe.map((p) => p.x));
  const maxX = Math.max(...probe.map((p) => p.x));
  const minY = Math.min(...probe.map((p) => p.y));
  const maxY = Math.max(...probe.map((p) => p.y));
  const scale = Math.min((W - pad * 2) / Math.max(1, maxX - minX), (H - pad * 2) / Math.max(1, maxY - minY));
  const toScreen = (p) => ({
    x: pad + (p.x - minX) * scale + ((W - pad * 2) - (maxX - minX) * scale) / 2,
    y: pad + (p.y - minY) * scale + ((H - pad * 2) - (maxY - minY) * scale) / 2,
  });

  const ground = [[0, 0], [site.width, 0], [site.width, site.depth], [0, site.depth]]
    .map(([x, z]) => { const p = toScreen(project(x, 0, z)); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; })
    .join(' ');

  // 画家算法：远→近升序。
  // 投影 sy=(x+z)*0.5-y，SVG 里 y 向下增大，所以 x+z 越大 = 屏幕上越靠下 = 越靠近观察者。
  // 排序键取块的近角 (ox+oy)：近角小 = 整块更远 = 先画。
  const order = [...blocks].sort((a, b) => (a.ox + a.oy) - (b.ox + b.oy));
  const parts = order.map((b) => {
    const x0 = b.ox; const x1 = b.ox + b.mW;
    const z0 = b.oy; const z1 = b.oy + b.mD;
    const yb = Number(b.baseElev) || 0;
    const h = yb + b.mH;
    const pts = (arr) => arr.map(([x, y, z]) => {
      const p = toScreen(project(x, y, z));
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(' ');

    const top = pts([[x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1]]);
    // 观察者在 +x / +z 一侧（屏幕越靠下 x+z 越大），看得见的是近侧两面：x=x1 与 z=z1。
    // 旧实现画的是 x0 / z0（远侧背面），所以立方体前面的两个立面是空的。
    const nearX = pts([[x1, yb, z0], [x1, yb, z1], [x1, h, z1], [x1, h, z0]]);
    const nearZ = pts([[x0, yb, z1], [x1, yb, z1], [x1, h, z1], [x0, h, z1]]);
    // 楼层线：按逐层累计标高画，层高不均匀时线间距也跟着变。
    const floorLines = [];
    for (const floor of levelsOf(b, site).slice(0, -1)) {
      const y = floor.top;
      const p1 = toScreen(project(x0, y, z0));
      const p2 = toScreen(project(x1, y, z0));
      const p3 = toScreen(project(x0, y, z1));
      floorLines.push(`<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="#5b5b52" stroke-width="0.5" opacity="0.5"/>`);
      floorLines.push(`<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p3.x.toFixed(1)}" y2="${p3.y.toFixed(1)}" stroke="#5b5b52" stroke-width="0.5" opacity="0.35"/>`);
    }
    const anchor = toScreen(project((x0 + x1) / 2, h + 0.4, (z0 + z1) / 2));
    const big = b.mW * b.mD > (site.width * site.depth) / 90;
    return `<g>
      <polygon points="${nearZ}" fill="${b.color}" stroke="#41413a" stroke-width="0.9" opacity="0.92"/>
      <polygon points="${nearX}" fill="${shade(b.color, -18)}" stroke="#41413a" stroke-width="0.9" opacity="0.95"/>
      <polygon points="${top}" fill="${shade(b.color, 16)}" stroke="#41413a" stroke-width="0.9"/>
      ${floorLines.join('')}
      ${big ? `<text x="${anchor.x.toFixed(1)}" y="${anchor.y.toFixed(1)}" text-anchor="middle" font-size="11" fill="#23231f" font-family="PingFang SC, sans-serif">${escapeXml(b.label)} · ${b.layers}F</text>` : ''}
    </g>`;
  }).join('\n');

  const scaleBar = 10;
  // 轴测里 +x 在屏幕上被压成 cos30，10 m 的线段投影后只有 8.66 个绘图单位，
  // 比例尺长度必须按投影长度算，不能再乘一次基地尺寸（那一步会自己约掉）。
  const barPx = scaleBar * scale * ISO_COS;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="体块轴测">
  <rect width="${W}" height="${H}" fill="#f7f4ec"/>
  <text x="${pad}" y="34" font-family="Songti SC, Noto Serif CJK SC, serif" font-size="20" fill="#1f1f1b">${escapeXml(name)}</text>
  <text x="${pad}" y="54" font-family="PingFang SC, sans-serif" font-size="11" fill="#6a6a60">体块轴测 · 基地 ${round(site.width, 1)} × ${round(site.depth, 1)} m · 最高 ${round(maxH, 1)} m${site.vertical?.drop ? ` · 高差 ${site.vertical.drop} m` : ''} · 单位：米</text>
  <polygon points="${ground}" fill="#e9e4d7" stroke="#b0392b" stroke-width="1" stroke-dasharray="8 4"/>
  ${parts}
  <g transform="translate(${pad},${H - 34})">
    <line x1="0" y1="0" x2="${barPx.toFixed(1)}" y2="0" stroke="#23231f" stroke-width="1.2"/>
    <text x="${(barPx / 2).toFixed(1)}" y="-6" text-anchor="middle" font-size="10" fill="#23231f">${scaleBar} m</text>
  </g>
  </svg>`;
}

function shade(hex, percent) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '#c3ccd4'));
  if (!m) return hex;
  const num = Number.parseInt(m[1], 16);
  const amt = Math.round(2.55 * percent);
  const r = clamp(((num >> 16) & 0xff) + amt, 0, 255);
  const g = clamp(((num >> 8) & 0xff) + amt, 0, 255);
  const b = clamp((num & 0xff) + amt, 0, 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function escapeXml(text) {
  return String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function buildRules(blocks, site, name = '', levels = []) {
  const footprint = blocks.reduce((s, b) => s + b.mW * b.mD, 0);
  // GFA 口径已定：各层实际 footprint 累加（#18）。包络口径另存，便于对照。
  const gfa = blocks.reduce((s, b) => s + gfaOf(b).actual, 0);
  const gfaEnvelope = blocks.reduce((s, b) => s + gfaOf(b).prism, 0);
  const maxHeight = Math.max(0, ...blocks.map((b) => b.mH));
  const order = [...blocks].sort((a, b) => b.mH - a.mH);
  return {
    project: name,
    unit: 'm',
    site: {
      width: round(site.width, 1),
      depth: round(site.depth, 1),
      area: round(site.area, 1),
      vertical: site.vertical || null,
      // 判定地下/半地下时用的室外地坪标高（高侧为 0，低侧为 +drop）
      outdoorGround: outdoorGround(site),
    },
    summary: {
      blocks: blocks.length,
      footprint: round(footprint, 1),
      gfa: round(gfa, 1),
      gfaEnvelope: round(gfaEnvelope, 1),
      gfaDiff: round(gfaEnvelope - gfa, 1),
      far: round(gfa / Math.max(1, site.area), 2),
      density: round(footprint / Math.max(1, site.area), 2),
      maxHeight: round(maxHeight, 1),
    },
    blocks: blocks.map((b) => ({
      label: b.label,
      position: { x: b.ox, y: b.oy },
      size: { w: b.mW, d: b.mD },
      layers: b.layers,
      floorHeight: b.floorH,
      floorHeights: levelsOf(b, site).map((floor) => floor.height),
      baseElevation: Number(b.baseElev) || 0,
      topElevation: round((Number(b.baseElev) || 0) + b.mH, 2),
      // 逐层楼面标高与地下/半地下判定（GB 50352-2019 2.0.15/2.0.16）
      levels: levelsOf(b, site).map((floor) => ({
        index: floor.index,
        elevation: floor.elevation,
        height: floor.height,
        netHeight: floor.netHeight,
        embedDepth: floor.embedDepth,
        embedRatio: floor.embedRatio,
        level: floor.level,
        label: floor.label,
      })),
      levelSummary: summarizeLevels(levelsOf(b, site)),
      height: b.mH,
      gfa: gfaOf(b).actual,
      gfaEnvelope: gfaOf(b).prism,
      // hasSetback 是「这块退没退台」的布尔；setback 是「建议退让距离」的米数——
      // 两个都叫 setback 会互相覆盖，实测发现过，这里拆开。
      hasSetback: gfaOf(b).setback,
      floors: Array.from({ length: Math.max(1, b.layers) }, (_, i) => {
        const fp = footprintOf(b, i);
        return { index: i, w: fp.w, d: fp.d, area: fp.area, insets: (b.insets || [])[i] || { n: 0, s: 0, e: 0, w: 0 } };
      }),
      setback: round(b.mH * 0.1 + 1, 1),
      note: b.note || '',
    })),
    heightOrder: order.map((b) => b.label),
    hints: constraintHints({ site, blocks }),
    // 构件视角：每个体块映射成一个有类型的构件（type + 类型参数 + 实例参数 + 溯源）。
    components: blocks.map((block, index) => toComponent(block, index)),
    componentSummary: componentSummary(blocks),
    // 标高实体：构件引用 Level，改 Level 标高时整层跟着动。
    levels: levels.length ? levels : [],
    propertySets: (() => {
      const props = buildProperties({ blocks, levels, site, projectName: name });
      return { schema: props.schema, units: props.units, summary: psetsSummary(props) };
    })(),
    levelBasisNote: levels.length
      ? `构件通过 levelId 引用标高；改 Level 标高会联动所有引用它的构件（${levels.length} 个标高）`
      : '这批体块还没挂 Level，楼面标高来自各自的 baseElev',
    areaBasis: '体块 footprint = 分区边界，不含出图间距；GFA = 各层实际 footprint 累加（退台按每层轮廓算），另附包络口径',
    heightBasis: '层高可逐层不同；height = 各层高度之和，floorHeight 为均值',
    levelBasis: '楼面标高相对 ±0.000（OBJ 的 y=0）；地下/半地下按 GB 50352-2019 的「埋深 ÷ 净高」判定，室外地坪取高侧从严',
    objBasis: '两种导出：逐层出块（每层按实际轮廓 8 顶点 6 面，能量退台）与整体包络（每块 8 顶点 6 面，丢退台）',
    tip: [
      order.length > 1
        ? `以 ${order[0].label} 作为体量统领，${order.slice(1).map((b) => b.label).join('、')} 依次退让；高度落差 ${round(order[0].mH - order[order.length - 1].mH, 1)} m。`
        : `${order[0]?.label || '体块'} 为唯一体量。`,
      ...constraintHints({ site, blocks }).messages,
    ].join(' '),
  };
}

async function inferHeights(blocks, brief) {
  if (aiStatus().provider === 'mock') return null;
  const list = blocks.map((b) => `${b.label}（占地 ${b.mW}×${b.mD} m）`).join('、');
  const data = await generate({
    task: 'massing',
    json: true,
    system: '你是建筑方案设计师，只输出 JSON。',
    prompt: `为下列体块建议层数与层高，并给一句空间策略。
体块：${list}
任务书：${String(brief || '').slice(0, 1000)}
只返回 JSON：{"blocks":{"体块名":{"layers":数字,"floorH":数字,"note":"..."}}}`,
  }).catch(() => null);
  if (!data?.blocks) return null;
  return data.blocks;
}

export async function createMassing(projectId, { zoningId = null, blocks = null, name = '', useAI = false, brief = '' } = {}) {
  // 只读一次库：getZoning 已经把 zones 归一化好了，不需要再 hydrate 一遍（那会多画一次 SVG）。
  let zoning = zoningId ? getZoning(zoningId) : null;
  if (!zoning) {
    const row = one('SELECT id FROM zonings WHERE project_id = ? ORDER BY id DESC', projectId);
    zoning = row ? getZoning(row.id) : null;
  }
  if (!zoning) throw new HttpError(400, '还没有分区，请先在「分区」里生成一版');
  if (Number(zoning.project_id) !== Number(projectId)) {
    throw new HttpError(400, '这个分区属于别的项目，不能在当前项目里生成体块');
  }
  const site = siteOf(zoning);

  let nextBlocks;
  if (Array.isArray(blocks) && blocks.length) {
    assertBlocksInput(blocks);
    nextBlocks = normalizeBlocks(blocks, site);
  } else {
    nextBlocks = deriveBlocks(zoning, brief).blocks;
    if (useAI) {
      const ai = await inferHeights(nextBlocks, brief);
      if (ai) {
        nextBlocks = nextBlocks.map((b) => {
          const suggestion = ai[b.label];
          if (!suggestion) return b;
          const layers = clamp(Number(suggestion.layers) || b.layers, 1, 40);
          const floorH = clamp(Number(suggestion.floorH) || b.floorH, 2.2, 8);
          return { ...b, layers, floorH, mH: round(layers * floorH, 2), note: suggestion.note || b.note };
        });
      }
    }
    nextBlocks = normalizeBlocks(nextBlocks, site);
  }

  // 只有广场和绿地的分区抬不出体块。早先会静默建出一份 0 体块的记录，
  // 用户点进去只看到空图，所以这里直接说清楚缺什么。
  if (!nextBlocks.length) {
    throw new HttpError(400, '这个分区里没有可建体量（只有广场或绿地），先把主体功能划成建筑体量再生成体块');
  }

  const modelName = String(name || `${zoning.name || '体块'} 灰盒`).slice(0, 80);
  // 生成时按 baseElev 自动挂 Level：之后改 Level 标高就能整层联动。
  const attached = attachLevels(nextBlocks, []);
  nextBlocks = attached.blocks;
  const levels = attached.levels;
  const rules = buildRules(nextBlocks, site, modelName, levels);
  const ts = nowIso();
  const { lastId } = run(
    `INSERT INTO massings (project_id, zoning_id, name, blocks, rules, levels, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    projectId,
    zoning.id,
    modelName,
    JSON.stringify(nextBlocks),
    JSON.stringify(rules),
    JSON.stringify(levels),
    ts,
    ts,
  );
  touchProject(projectId);
  appendEntry(projectId, {
    kind: 'model',
    title: '生成体块',
    body: `${modelName}：${nextBlocks.length} 个体块，最高 ${rules.summary.maxHeight} m，估算容积率 ${rules.summary.far}。${rules.tip}`,
    refType: 'massing',
    refId: lastId,
  });
  return getMassing(lastId);
}

function hydrate(row) {
  let blocks = [];
  let rules = {};
  let levels = [];
  try { blocks = JSON.parse(row.blocks || '[]'); } catch { blocks = []; }
  try { rules = JSON.parse(row.rules || '{}'); } catch { rules = {}; }
  try { levels = JSON.parse(row.levels || '[]'); } catch { levels = []; }
  // 旧记录没有 levels 列：按 baseElev 现推一份，读出来就能用，不要求用户重建数据。
  if (!Array.isArray(levels)) levels = [];
  if (!levels.length) {
    const attached = attachLevels(blocks, []);
    blocks = attached.blocks;
    levels = attached.levels;
  }
  return { ...row, blocks, rules, levels, total_floor_area: rules?.summary?.gfa || 0 };
}

export function listMassings(projectId) {
  return all('SELECT * FROM massings WHERE project_id = ? ORDER BY id DESC', projectId).map(hydrate);
}

export function getMassing(id) {
  const row = one('SELECT * FROM massings WHERE id = ?', id);
  if (!row) throw notFound('体块模型不存在');
  return hydrate(row);
}

export function updateMassing(id, patch) {
  const current = getMassing(id);
  const site = siteOfMassing(current);
  if (patch.blocks !== undefined && patch.blocks !== null) assertBlocksInput(patch.blocks);
  let blocks = normalizeBlocks(Array.isArray(patch.blocks) ? patch.blocks : current.blocks, site);
  // Level 可以先改：改完再拿它去解析构件的 baseElev，这样「改标高整层跟着动」才成立。
  const levels = patch.levels !== undefined
    ? normalizeLevels(patch.levels, blocks)
    : normalizeLevels(current.levels, blocks);
  const attached = attachLevels(blocks, levels);
  blocks = attached.blocks;
  const name = patch.name !== undefined ? String(patch.name).slice(0, 80) : current.name;
  const rules = buildRules(blocks, site, name, attached.levels);
  run(
    'UPDATE massings SET name = ?, blocks = ?, rules = ?, levels = ?, updated_at = ? WHERE id = ?',
    name,
    JSON.stringify(blocks),
    JSON.stringify(rules),
    JSON.stringify(attached.levels),
    nowIso(),
    id,
  );
  touchProject(current.project_id);
  return getMassing(id);
}

export function deleteMassing(id) {
  const row = getMassing(id);
  run('DELETE FROM massings WHERE id = ?', id);
  return { ok: true, deleted: row.id };
}

export function massingExports(massing) {
  const site = siteOfMassing(massing);
  return {
    // 两种 OBJ 都给：obj 是逐层出块（与 GFA 口径一致），objEnvelope 保住 8 点 6 面。
    obj: buildObjPerFloor(massing.blocks, site, massing.name),
    objEnvelope: buildObjEnvelope(massing.blocks, site, massing.name),
    axo: buildAxo(massing.blocks, site, massing.name),
    // 剖面：两条都出——横剖与纵剖，各自自动选能切到最多体块的切线。
    section: buildSection(massing.blocks, site, massing.name, { direction: 'ns' }).svg,
    sectionEw: buildSection(massing.blocks, site, massing.name, { direction: 'ew' }).svg,
    rules: buildRules(massing.blocks, site, massing.name, massing.levels || []),
  };
}
