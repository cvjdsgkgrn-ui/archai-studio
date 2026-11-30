// 分区：解析基地条件 → 生成不重叠的功能分区 → 出图（SVG）。
// 坐标约定：x 自西向东、y 自北向南，均归一化到 0–100；面积按真实基地尺寸换算。
import { all, one, run, touchProject } from '../db.mjs';
import { HttpError, notFound } from '../http.mjs';
import { nowIso, clamp, round, sliceRect, cnNumber } from '../util.mjs';
import { buildAreaBudget, parseBudgetHints, parseExplicitPrograms } from '../area-budget.mjs';
import { normalizeSetbacks, parseSetbacksFromText, buildableRect, checkConstraints } from './constraints.mjs';
import { generate, aiStatus } from '../ai.mjs';
import { appendEntry } from './chain.mjs';

export const ZONE_KINDS = {
  volume: { label: '建筑体量', fill: '#c3ccd4', hatch: 'diag' },
  support: { label: '辅助空间', fill: '#d8cbb6', hatch: 'diag2' },
  plaza: { label: '入口广场', fill: '#e6d9b4', hatch: 'dots' },
  landscape: { label: '景观绿地', fill: '#bfcdb6', hatch: 'cross' },
  circulation: { label: '交通组织', fill: '#d6d2c8', hatch: 'none' },
};

const PALETTE = ['#c3ccd4', '#d8cbb6', '#cfd6c7', '#d9cfc0', '#c9d2d6', '#dcd2bd'];

const PROGRAMS = [
  { kw: ['剧场', '剧院', '演出', '舞台'], label: '剧场', kind: 'volume', weight: 30, floors: 4 },
  { kw: ['黑匣子', '排练'], label: '排练 / 黑匣子', kind: 'volume', weight: 18, floors: 2 },
  { kw: ['展厅', '展览', '陈列'], label: '展厅', kind: 'volume', weight: 20, floors: 2 },
  { kw: ['图书', '阅览', '阅读'], label: '阅览', kind: 'volume', weight: 26, floors: 3 },
  { kw: ['教室', '教学', '培训'], label: '教学单元', kind: 'volume', weight: 24, floors: 3 },
  { kw: ['办公', '工作室', '研究'], label: '办公 / 工作室', kind: 'volume', weight: 20, floors: 4 },
  { kw: ['客房', '民宿', '住宿', '酒店'], label: '客房单元', kind: 'volume', weight: 28, floors: 3 },
  { kw: ['住宅', '公寓', '居住'], label: '居住单元', kind: 'volume', weight: 30, floors: 5 },
  { kw: ['咖啡', '茶室', '餐厅', '餐饮'], label: '咖啡 / 餐饮', kind: 'support', weight: 10, floors: 1 },
  { kw: ['商业', '商店', '零售'], label: '商业', kind: 'support', weight: 12, floors: 2 },
  { kw: ['报告厅', '多功能', '会议'], label: '多功能厅', kind: 'volume', weight: 18, floors: 2 },
  { kw: ['体育', '健身', '运动'], label: '运动空间', kind: 'volume', weight: 24, floors: 2 },
];

// 场地竖向的最小模型：只记「高差多少、低侧在哪、±0.000 暂按哪侧、地下几层什么用途」。
// 不推断地形，也不做挡土墙/结构计算；人工给 siteData.vertical 时优先用人工值。
function normalizeVertical(input, street) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const drop = Number(input.drop);
  const basement = input.basement && typeof input.basement === 'object' ? input.basement : null;
  const floors = Number(basement?.floors);
  const uses = Array.isArray(basement?.uses)
    ? basement.uses.filter((use) => typeof use === 'string').slice(0, 6)
    : [];
  if (!(drop > 0) && !(floors > 0)) return null;
  return {
    drop: drop > 0 ? round(drop, 2) : null,
    lowSide: typeof input.lowSide === 'string' ? input.lowSide : (street || 'south'),
    datum: input.datum === 'low' ? 'low' : 'high',
    basement: floors > 0 ? { floors: Math.round(floors), uses } : null,
    note: typeof input.note === 'string' ? input.note.slice(0, 160) : '',
  };
}

function parseVertical(text, street) {
  const source = String(text || '');
  const dropMatch = /(?:高差|落差)\s*(?:约|为|：|:)?\s*(\d+(?:\.\d+)?)\s*(?:m|米)/i.exec(source)
    || /(\d+(?:\.\d+)?)\s*(?:m|米)\s*(?:的)?\s*(?:高差|落差)/i.exec(source);
  const floorMatch = /地下\s*([一二三四五六七八九十\d]+)\s*层/.exec(source);
  const uses = ['设备房', '机房', '车库', '停车库', '库房'].filter((use) => source.includes(use));
  return normalizeVertical({
    drop: dropMatch ? Number(dropMatch[1]) : null,
    lowSide: street || 'south',
    datum: 'high',
    basement: floorMatch ? { floors: cnNumber(floorMatch[1]), uses } : null,
    note: '±0.000 暂按高侧；低侧为临街侧，需现场确认',
  }, street);
}

function verticalSentence(vertical) {
  if (!vertical) return '';
  const parts = [];
  if (vertical.drop) parts.push(`高差约 ${vertical.drop} m`);
  parts.push(`低侧为${streetName(vertical.lowSide)}`);
  parts.push(`±0.000 暂按${vertical.datum === 'low' ? '低侧' : '高侧'}`);
  if (vertical.basement) {
    const uses = vertical.basement.uses.length ? `（${vertical.basement.uses.join('、')}）` : '';
    parts.push(`地下 ${vertical.basement.floors} 层${uses}`);
  }
  return `场地竖向：${parts.join('，')}。`;
}

export function parseSite({ site = '', brief = '', siteData = {} } = {}) {
  const text = `${site}\n${brief}`;
  let width = Number(siteData.width) || 0;
  let depth = Number(siteData.depth) || 0;

  const dim = /(\d+(?:\.\d+)?)\s*(?:m|米)?\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(?:m|米)?/.exec(text);
  if ((!width || !depth) && dim) {
    width = width || Number(dim[1]);
    depth = depth || Number(dim[2]);
  }

  // 面积优先级：显式 site_data.area > 宽×进深 > 文本里第一个「数字+㎡」。
  // 早先让文本里的 ㎡ 压过宽×进深，结果「约3500㎡」（总建面）把 40×25=1000㎡
  // 的基地面积顶掉了——分区与体块全按 3500 算，比没面积更糟。
  const areaMatch = /(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平方米|平米)/i.exec(text);
  let area = Number(siteData.area) || 0;
  if (!area && width > 0 && depth > 0) area = width * depth;
  if (!area && areaMatch) area = Number(areaMatch[1]);
  if ((!width || !depth) && area) {
    // 未给尺寸时按 4:3 推定，保证面积口径可用
    depth = Math.sqrt(area / (4 / 3));
    width = area / depth;
  }
  if (!width || !depth) {
    width = 80;
    depth = 60;
  }
  if (!area) area = width * depth;

  const has = (words) => words.some((w) => text.includes(w));
  const streets = [];
  if (has(['南侧临街', '南临街', '南侧为街', '南向临街', '南面街道'])) streets.push('south');
  if (has(['北侧临街', '北临街', '北侧为街'])) streets.push('north');
  if (has(['东侧临街', '东临街', '东侧为街'])) streets.push('east');
  if (has(['西侧临街', '西临街', '西侧为街'])) streets.push('west');
  let street = String(siteData.street || '');
  if (!street && streets.length) street = streets[0];
  if (!street) {
    if (has(['临街', '主干道', '街道', '街角', '路口'])) street = 'south';
  }

  const features = [];
  if (has(['水', '河', '湖', '溪', '海'])) features.push('water');
  if (has(['公园', '绿地', '树林', '古树', '山', '坡'])) features.push('green');
  if (has(['历史', '文脉', '古建', '遗产', '祠堂'])) features.push('heritage');
  if (has(['地铁', '车站', '交通'])) features.push('transit');
  if (has(['坡', '山'])) features.push('slope');

  const vertical = normalizeVertical(siteData.vertical, street || 'south') || parseVertical(text, street || 'south');
  const setbacks = normalizeSetbacks(siteData.setbacks, { width, depth }) || parseSetbacksFromText(text);

  return {
    width: round(width, 1),
    depth: round(depth, 1),
    area: round(area, 1),
    street: street || 'south',
    north: String(siteData.north || 'up'),
    features,
    hasWater: features.includes('water'),
    hasGreen: features.includes('green'),
    vertical,
    setbacks: setbacks && !setbacks.invalid ? setbacks : null,
    setbacksInvalid: Boolean(setbacks?.invalid),
    raw: String(site || '').slice(0, 400),
  };
}

function pickPrograms(brief) {
  const text = String(brief || '');
  const picked = PROGRAMS.filter((p) => p.kw.some((k) => text.includes(k)));
  // 任务书里没写具体功能时，给一组通用组合，避免空图
  if (!picked.length) {
    return [
      { label: '主体功能', kind: 'volume', weight: 34, floors: 4 },
      { label: '辅助空间', kind: 'support', weight: 14, floors: 2 },
    ];
  }
  return picked.slice(0, 4).map(({ label, kind, weight, floors }) => ({ label, kind, weight, floors }));
}

function sumWeight(items) {
  return items.reduce((s, i) => s + (Number(i.weight) || 1), 0);
}

function bandRect(street) {
  const depth = 15;
  if (street === 'north') return { x: 0, y: 0, w: 100, h: depth, edge: 'north' };
  if (street === 'east') return { x: 100 - depth, y: 0, w: depth, h: 100, edge: 'east' };
  if (street === 'west') return { x: 0, y: 0, w: depth, h: 100, edge: 'west' };
  return { x: 0, y: 100 - depth, w: 100, h: depth, edge: 'south' };
}

function remainderAfter(rect) {
  // 只处理一条靠边带；剩余区域取对侧整块
  if (rect.edge === 'south') return { x: 0, y: 0, w: 100, h: 100 - rect.h };
  if (rect.edge === 'north') return { x: 0, y: rect.h, w: 100, h: 100 - rect.h };
  if (rect.edge === 'east') return { x: 0, y: 0, w: 100 - rect.w, h: 100 };
  return { x: rect.w, y: 0, w: 100 - rect.w, h: 100 };
}

const roundZone = (z) => ({
  ...z,
  x: round(z.x, 2),
  y: round(z.y, 2),
  w: round(z.w, 2),
  h: round(z.h, 2),
});

export function planZones({ brief = '', site = '', siteData = {} } = {}) {
  const info = parseSite({ site, brief, siteData });
  // 任务书带总建面时，先分面积预算再切几何；没有总建面的旧任务书仍走固定 weight。
  // 基地面积必须按宽×进深算：brief 里的「3500㎡」是总建面，不能被 parseSite 当成基地面积。
  const hints = parseBudgetHints(`${site}\n${brief}`);
  // 任务书里写明的「门厅 320㎡」这类清单直接进预算，替代按关键词查面积库。
  // 早先只认 7 组关键词，14 个功能丢一半，剩下全靠「未分配面积」兜底（实测占掉半张图）。
  const explicit = parseExplicitPrograms(`${site}\n${brief}`);
  if (explicit.length) hints.programs = explicit;
  // 有总建面，或任务书给了明确的功能面积清单，都走面积预算。
  if (hints.totalGfa || explicit.length) {
    const budgetInfo = { ...info, area: round(info.width * info.depth, 1) };
    const budget = buildAreaBudget({ site: budgetInfo, hints, setbacks: info.setbacks });
    const zones = budget.zones.map((zone, index) => ({
      ...zone,
      color: zone.color || PALETTE[index % PALETTE.length],
      note: zone.note || (zone.kind === 'volume' ? '按面积预算落位，需结合结构跨度与消防分区深化' : '按面积预算落位'),
    }));
    const entry = zones.find((zone) => zone.kind === 'plaza');
    if (entry && /檐下广场/.test(`${site}\n${brief}`)) entry.label = '室外檐下广场';
    const vertical = budgetInfo.vertical ? verticalSentence(budgetInfo.vertical) : '';
    const rect = buildableRect(budgetInfo, budgetInfo.setbacks);
    const constraints = checkConstraints({ site: budgetInfo, setbacks: budgetInfo.setbacks });
    const setbackNote = budgetInfo.setbacks
      ? `退线：北 ${budgetInfo.setbacks.north} / 南 ${budgetInfo.setbacks.south} / 东 ${budgetInfo.setbacks.east} / 西 ${budgetInfo.setbacks.west} m，可建范围 ${rect.w}×${rect.d} m（${rect.area} m²）。`
      : '';
    const conflictNote = constraints.conflicts.length ? `硬约束冲突：${constraints.conflicts.join('；')}。` : '';
    return {
      info: budgetInfo,
      zones,
      analysis: `${budget.analysis}${setbackNote}${conflictNote}${vertical}`,
      budget: budget.budget,
      constraints: { ...constraints, setbacks: budgetInfo.setbacks || null },
    };
  }

  const programs = pickPrograms(brief);

  const zones = [];
  let idx = 0;
  const add = (zone) => {
    zones.push(roundZone({
      id: zone.id || `z${idx + 1}`,
      label: zone.label,
      kind: ZONE_KINDS[zone.kind] ? zone.kind : 'volume',
      weight: Number(zone.weight) || 10,
      floors: Number(zone.floors) || 1,
      note: zone.note || '',
      color: zone.color || PALETTE[idx % PALETTE.length],
      ...zone.rect,
    }));
    idx += 1;
  };

  // 1) 临街带：入口广场（+ 门厅紧邻）
  const entry = bandRect(info.street);
  add({ label: '入口广场', kind: 'plaza', weight: 8, floors: 0, note: `临${streetName(info.street)}，作为城市界面与集散`, rect: entry, color: '#e6d9b4', id: 'entry' });

  // 2) 景观带：临水/近绿时，在对侧留一条连续绿地
  const landscapeEdge = info.hasWater ? 'north' : info.hasGreen ? 'north' : null;
  let work = remainderAfter(entry);
  if (landscapeEdge) {
    const depth = 18;
    const lr = { x: 0, y: 0, w: 100, h: depth };
    if (work.h > depth + 25) {
      add({ label: info.hasWater ? '滨水景观' : '集中绿地', kind: 'landscape', weight: 10, floors: 0, note: '保留连续开放空间，兼作疏散与活动场地', rect: lr, color: '#bfcdb6', id: 'green' });
      work = { x: 0, y: depth, w: 100, h: work.h - depth };
    }
  }

  // 3) 建筑与辅助：门厅贴临街带，其余按权重大小排布
  const lobby = { label: '门厅 / 接待', kind: 'support', weight: 9, floors: 1, note: '与入口广场直接衔接，兼作问询与等候' };
  const items = [lobby, ...programs];
  const totalWeight = sumWeight(items);
  // 面积过小的零碎功能合并，避免出现无法使用的窄条
  const normalized = items.map((item) => ({
    ...item,
    weight: Math.max(6, Math.round((item.weight / totalWeight) * 100)),
  }));

  const axis = work.w >= work.h ? 'x' : 'y';
  const placed = sliceRect(work, normalized, axis);
  for (const zone of placed) {
    add({
      ...zone,
      rect: { x: zone.x, y: zone.y, w: zone.w, h: zone.h },
      note: zone.note || (zone.kind === 'volume' ? '主体使用空间，需结合结构跨度与消防分区深化' : '辅助与配套空间'),
    });
  }

  // 4) 后勤交通：取主体块最小的一块边上切 6%，保证图上有明确的后勤入口
  const serviceIndex = zones.findIndex((z) => z.kind === 'support' && z.id !== 'entry');
  if (serviceIndex >= 0 && zones[serviceIndex].w > 18 && zones[serviceIndex].h > 18) {
    const host = zones[serviceIndex];
    const sw = host.w * 0.28;
    zones[serviceIndex] = roundZone({ ...host, w: host.w - sw });
    add({
      label: '后勤 / 设备', kind: 'circulation', weight: 4, floors: 1,
      note: '独立出入口，货运与设备管线集中',
      rect: { x: host.x + host.w - sw, y: host.y, w: sw, h: host.h },
      color: '#d6d2c8',
      id: 'service',
    });
  }

  const totalArea = info.area;
  for (const zone of zones) {
    zone.area = round((zone.w * zone.h) / 10000 * totalArea, 1);
    zone.floors = zone.kind === 'plaza' || zone.kind === 'landscape' ? 0 : Math.max(1, zone.floors);
  }

  return { info, zones, analysis: buildAnalysis(info, zones) };
}

function streetName(key) {
  return { south: '南侧街道', north: '北侧街道', east: '东侧街道', west: '西侧街道' }[key] || '街道';
}

function buildAnalysis(info, zones) {
  const parts = [];
  parts.push(`基地约 ${info.width}×${info.depth} m（${info.area} m²）`);
  if (info.street) parts.push(`主入口设于${streetName(info.street)}`);
  if (info.hasWater) parts.push('西/北侧有水体，宜留滨水开放带');
  else if (info.hasGreen) parts.push('周边有绿地或古树，宜保留集中绿带');
  if (info.features.includes('heritage')) parts.push('涉及历史文脉，新建体量需控制高度与界面');
  if (info.features.includes('transit')) parts.push('靠近公共交通，可强化步行接驳');

  const built = zones.filter((z) => z.kind === 'volume' || z.kind === 'support');
  const footprint = built.reduce((s, z) => s + z.area, 0);
  const gfa = built.reduce((s, z) => s + z.area * Math.max(1, z.floors), 0);
  if (footprint > 0) {
    parts.push(`建筑基底约 ${round(footprint, 0)} m²，按建议层数估算建筑面积约 ${round(gfa, 0)} m²，容积率约 ${round(gfa / info.area, 2)}`);
  }
  if (info.vertical) {
    parts.push(verticalSentence(info.vertical).replace(/。$/, ''));
    // 有高差时给一句「半地下落在哪」的量级判断，避免只能靠人去猜。
    const drop = Number(info.vertical.drop) || 0;
    if (drop > 0) {
      const ground = info.vertical.datum === 'low' ? drop : 0;
      const net = 3.4;
      const semiLo = round((ground - net / 2) * -1, 2);
      const semiHi = round((ground - net / 3) * -1, 2);
      parts.push(`半地下判定：楼面在 ${semiLo}–${semiHi} m 之间按半地下（净高 ${net} m、埋深 1/3–1/2），更低的算地下`);
    }
  }
  parts.push('分区为概念阶段的布局示意，退距、消防车道、日照与结构跨度需在方案深化时按当地规范复核');
  return parts.join('；') + '。';
}

// AI 只负责「功能构成与层数建议」，几何布局仍由确定性算法完成，避免不可复现的图形。
export async function planWithAI({ brief, site, siteData }) {
  if (aiStatus().provider === 'mock') return null;
  const data = await generate({
    task: 'zoning',
    json: true,
    system: '你是建筑方案设计师，只输出 JSON。',
    prompt: `根据任务书与基地，给出概念阶段的功能构成。不要画图，只给功能项。
任务书：${brief.slice(0, 1200)}
基地：${site.slice(0, 600)}
只返回 JSON：
{"programs":[{"label":"功能名","kind":"volume|support","weight":1-40的相对面积,"floors":层数,"note":"一句话空间策略"}],"analysis":"80 字以内的布局判断"}`,
  }).catch(() => null);
  if (!data || !Array.isArray(data.programs) || !data.programs.length) return null;
  const programs = data.programs
    .filter((p) => p && typeof p.label === 'string')
    .slice(0, 5)
    .map((p) => ({
      label: p.label.slice(0, 20),
      kind: p.kind === 'support' ? 'support' : 'volume',
      weight: clamp(Number(p.weight) || 20, 6, 50),
      floors: clamp(Number(p.floors) || 2, 1, 12),
      note: typeof p.note === 'string' ? p.note.slice(0, 80) : '',
    }));
  return { programs, analysis: typeof data.analysis === 'string' ? data.analysis.slice(0, 300) : '' };
}

function escXml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

// 出图：红线、网格、分区填充、标注、指北针、比例尺。
export function buildSvg({ zones = [], info = {}, title = '功能分区', analysis = '' } = {}) {
  const W = 960;
  const H = 700;
  const margin = { l: 64, r: 64, t: 84, b: 88 };
  const areaW = W - margin.l - margin.r;
  const areaH = H - margin.t - margin.b;
  const scale = Math.min(areaW / info.width, areaH / info.depth);
  const sw = info.width * scale;
  const sh = info.depth * scale;
  const ox = margin.l + (areaW - sw) / 2;
  const oy = margin.t + (areaH - sh) / 2;

  const px = (z) => ({
    x: ox + (z.x / 100) * sw,
    y: oy + (z.y / 100) * sh,
    w: (z.w / 100) * sw,
    h: (z.h / 100) * sh,
  });

  const gridStep = info.width >= 100 ? 20 : info.width >= 60 ? 10 : 5;
  const grid = [];
  for (let g = gridStep; g < info.width; g += gridStep) {
    const x = ox + (g / info.width) * sw;
    grid.push(`<line x1="${x.toFixed(1)}" y1="${oy}" x2="${x.toFixed(1)}" y2="${(oy + sh).toFixed(1)}"/>`);
  }
  for (let g = gridStep; g < info.depth; g += gridStep) {
    const y = oy + (g / info.depth) * sh;
    grid.push(`<line x1="${ox}" y1="${y.toFixed(1)}" x2="${(ox + sw).toFixed(1)}" y2="${y.toFixed(1)}"/>`);
  }

  const defs = ZONE_KINDS;
  const hatchDefs = Object.entries(defs).map(([key, k]) => {
    if (k.hatch === 'none') return '';
    const pattern = {
      diag: '<path d="M0,6 l6,-6 M-2,2 l6,-6 M2,10 l6,-6" stroke="#6b6b63" stroke-width="0.8"/>',
      diag2: '<path d="M0,0 l6,6 M0,6 l6,6" stroke="#6b6b63" stroke-width="0.7"/>',
      dots: '<circle cx="3" cy="3" r="0.9" fill="#6b6b63"/><circle cx="9" cy="7" r="0.9" fill="#6b6b63"/>',
      cross: '<path d="M0,6 l6,-6 M-2,2 l6,-6 M2,10 l6,-6 M0,0 l6,6" stroke="#5c6b57" stroke-width="0.6" opacity="0.7"/>',
    }[k.hatch] || '';
    return `<pattern id="h-${key}" width="10" height="10" patternUnits="userSpaceOnUse">${pattern}</pattern>`;
  }).join('');

  const shapes = zones.map((z) => {
    const r = px(z);
    const kind = defs[z.kind] ? z.kind : 'volume';
    const label = escXml(z.label);
    const fontSize = r.w > 120 ? 15 : r.w > 70 ? 13 : 11;
    const showArea = Boolean(z.area) && r.w > 62 && r.h > 30;
    return `<g class="zone">
      <rect x="${r.x.toFixed(1)}" y="${r.y.toFixed(1)}" width="${r.w.toFixed(1)}" height="${r.h.toFixed(1)}" fill="${z.color || defs[kind].fill}" stroke="#3c3c36" stroke-width="0.8"/>
      <rect x="${r.x.toFixed(1)}" y="${r.y.toFixed(1)}" width="${r.w.toFixed(1)}" height="${r.h.toFixed(1)}" fill="url(#h-${kind})" opacity="0.55"/>
      <text x="${(r.x + r.w / 2).toFixed(1)}" y="${(r.y + r.h / 2 - (showArea ? 4 : 0)).toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="${fontSize}" fill="#23231f">${label}</text>
      ${showArea ? `<text x="${(r.x + r.w / 2).toFixed(1)}" y="${(r.y + r.h / 2 + 14).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#55554c">${Math.round(z.area)} m²${z.floors ? ` · ${z.floors}F` : ''}</text>` : ''}
    </g>`;
  }).join('\n');

  const scaleBarLen = info.width >= 100 ? 20 : 10;
  const barPx = (scaleBarLen / info.width) * sw;
  const northX = W - margin.r - 18;
  const northY = 46;
  // 图例按分区数量分摊宽度。固定 128 px 一列时，8 个分区就会把最后一个标签挤出画布右侧，
  // 导出 SVG 里直接看不到「后勤 / 设备」这类末位项。
  const legendStep = Math.min(128, (W - margin.l - margin.r) / Math.max(1, zones.length));
  const legendText = (label) => {
    const text = String(label ?? '');
    return text.length > 8 ? `${text.slice(0, 8)}…` : text;
  };

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escXml(title)}">
  <defs>${hatchDefs}</defs>
  <rect width="${W}" height="${H}" fill="#f7f4ec"/>
  <text x="${margin.l}" y="38" font-family="Songti SC, Noto Serif CJK SC, serif" font-size="22" fill="#1f1f1b">${escXml(title)}</text>
  <text x="${margin.l}" y="60" font-family="PingFang SC, sans-serif" font-size="11.5" fill="#6a6a60">${escXml(`红线范围 ${info.width} × ${info.depth} m　用地 ${info.area} m²　${analysis || ''}`).slice(0, 260)}</text>
  <g stroke="#dcd6c8" stroke-width="0.5">${grid.join('')}</g>
  <rect x="${ox}" y="${oy}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" fill="none" stroke="#b0392b" stroke-width="1.2" stroke-dasharray="9 5"/>
  <rect x="${(ox - 5).toFixed(1)}" y="${(oy - 5).toFixed(1)}" width="${(sw + 10).toFixed(1)}" height="${(sh + 10).toFixed(1)}" fill="none" stroke="#b0392b" stroke-width="0.6" stroke-dasharray="3 4" opacity="0.6"/>
  ${shapes}
  <g transform="translate(${northX},${northY})">
    <path d="M0,-18 L7,8 L0,3 L-7,8 Z" fill="#23231f"/>
    <text x="0" y="22" text-anchor="middle" font-size="10" fill="#23231f" font-family="PingFang SC, sans-serif">N</text>
  </g>
  <g transform="translate(${margin.l},${H - 40})">
    <line x1="0" y1="0" x2="${barPx.toFixed(1)}" y2="0" stroke="#23231f" stroke-width="1.2"/>
    <line x1="0" y1="-4" x2="0" y2="4" stroke="#23231f" stroke-width="1.2"/>
    <line x1="${barPx.toFixed(1)}" y1="-4" x2="${barPx.toFixed(1)}" y2="4" stroke="#23231f" stroke-width="1.2"/>
    <text x="${(barPx / 2).toFixed(1)}" y="-8" text-anchor="middle" font-size="10" fill="#23231f">${scaleBarLen} m</text>
  </g>
  ${zones.map((z, i) => `<g transform="translate(${(margin.l + i * legendStep).toFixed(1)},${H - 16})"><rect x="0" y="-8" width="10" height="10" fill="${z.color || defs[z.kind]?.fill || '#c3ccd4'}" stroke="#3c3c36" stroke-width="0.5"/><text x="15" y="1" font-size="10" fill="#55554c" font-family="PingFang SC, sans-serif">${escXml(legendText(z.label))}</text></g>`).join('')}
</svg>`;
}

// 旧版分区只存了 name/label/x/y/w/h/color，没有 id、kind、floors。
// 直接塞给前端会全部命中 `undefined` 这个键（点击、拖拽、改尺寸都会失灵），
// 所以读库时统一补齐，并按名称猜一次 kind。
const KIND_BY_WORD = [
  [/广场|入口|集散|前场/, 'plaza'],
  [/庭园|绿地|景观|水|公园|院/, 'landscape'],
  [/后勤|设备|服务|停车|库房|辅助|门厅|接待/, 'support'],
  [/道路|交通|车道|步行|流线/, 'circulation'],
];

function guessKind(label = '') {
  for (const [re, kind] of KIND_BY_WORD) if (re.test(label)) return kind;
  return 'volume';
}

function normalizeZones(list, info = {}) {
  const used = new Set();
  const area = Number(info.area) || 0;
  // 读库时可能碰到历史脏数据（数组里混进 null），这里跳过而不是整篇 500；
  // 写入侧由 assertZonesInput 提前拦成 400。
  const rows = (Array.isArray(list) ? list : []).filter((z) => z && typeof z === 'object' && !Array.isArray(z));
  return rows.map((z, i) => {
    const label = String(z.label || z.name || '未命名').slice(0, 30);
    let id = z.id ? String(z.id) : `z${i + 1}`;
    while (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    // 概念平面的多边形要原样留住：前端要画真实形状，体块要知道斜边从哪来。
    // 归一化时丢掉它，库里就只剩外接矩形，和普通分区没区别了。
    const polygon = Array.isArray(z.polygon)
      ? z.polygon.filter((p) => p && typeof p === 'object'
        && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
        .map((p) => ({ x: round(Number(p.x), 2), y: round(Number(p.y), 2) }))
      : null;
    const w = clamp(z.w, 1, 100);
    const h = clamp(z.h, 1, 100);
    const floors = z.floors === undefined || z.floors === null || z.floors === '' ? 1 : clamp(z.floors, 0, 30);
    return {
      id,
      label,
      kind: ZONE_KINDS[z.kind] ? z.kind : guessKind(label),
      weight: Number(z.weight) || 10,
      floors,
      ...(polygon && polygon.length >= 3 ? { polygon } : {}),
      note: String(z.note || '').slice(0, 200),
      color: z.color || PALETTE[i % PALETTE.length],
      // 位置必须跟着尺寸一起夹紧：只夹 x 到 0–100 的话，x=95 宽 40 的分区会画到红线外面，
      // 而面积却是按 40 宽算的，图纸和数字对不上。
      x: clamp(z.x, 0, 100 - w),
      y: clamp(z.y, 0, 100 - h),
      w,
      h,
      // 面积是派生量：只要知道基地面积就按 w/h 重算，不采信传进来的 area。
      // 否则改了基地尺寸后，客户端带回来的旧面积会被原样写库，和图纸比例尺对不上。
      area: area > 0 ? round((w * h) / 10000 * area, 1) : round(Number(z.area) || 0, 1),
    };
  });
}

// 写接口的入参校验：必须是对象数组，不能混进 null / 字符串 / 嵌套数组。
// 不拦的话归一化时读 z.label 会直接抛 TypeError，变成 500。
function assertZonesInput(zones) {
  if (!Array.isArray(zones)) throw new HttpError(400, '分区数据必须是数组');
  if (zones.some((z) => !z || typeof z !== 'object' || Array.isArray(z))) {
    throw new HttpError(400, '分区数据里有一项不是有效对象');
  }
}

// 旧分区行没有 site_w/site_d/site_area（这三列是迁移时补的，默认 0），
// 空着会让比例尺和网格算出 NaN，取项目任务书里的基地条件补一次。
function fillSite(row) {
  if (Number(row.site_w) > 0 && Number(row.site_d) > 0) return row;
  const project = one('SELECT site, brief, site_data FROM projects WHERE id = ?', row.project_id);
  if (!project) return row;
  let siteData = {};
  try { siteData = JSON.parse(project.site_data || '{}'); } catch { siteData = {}; }
  const info = parseSite({ site: project.site || '', brief: project.brief || '', siteData });
  return { ...row, site_w: info.width, site_d: info.depth, site_area: info.area };
}

function hydrate(row) {
  const filled = fillSite(row);
  let zones = [];
  let siteData = {};
  try { zones = JSON.parse(filled.zones || '[]'); } catch { zones = []; }
  try { siteData = JSON.parse(filled.site_data || '{}'); } catch { siteData = {}; }
  const info = {
    width: Number(filled.site_w) || 0,
    depth: Number(filled.site_d) || 0,
    area: Number(filled.site_area) || 0,
  };
  const normalized = normalizeZones(zones, info);
  return {
    ...filled,
    zones: normalized,
    site_data: siteData,
    zone_count: normalized.length,
    legacy_note: zoneFillNote(normalized, Number(filled.site_area) || 0),
  };
}

// 旧版手工分区的坐标是示意值（越界、重叠、不铺满），新版算法生成的才铺满。
// 读出来时判一下，让界面与导出能区分「旧示意图」与「新生成的分区」。
function zoneFillNote(zones = [], area = 0) {
  if (!area || !zones.length) return '';
  const sum = zones.reduce((s, z) => s + (Number(z.area) || 0), 0);
  const ratio = sum / area;
  if (ratio > 0.95 && ratio < 1.05) return '';
  const overlaps = [];
  for (let i = 0; i < zones.length; i += 1) {
    for (let j = i + 1; j < zones.length; j += 1) {
      const a = zones[i];
      const b = zones[j];
      if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) {
        overlaps.push(`${a.label}×${b.label}`);
      }
    }
  }
  return `旧版手工分区的坐标为示意值：面积合计 ${Math.round(sum)} m² ≈ 基地的 ${Math.round(ratio * 100)}%`
    + (overlaps.length ? `，且有 ${overlaps.length} 处重叠（${overlaps.slice(0, 3).join('、')}）` : '')
    + '；新版算法生成的会铺满且不重叠，建议重新生成一版。';
}

export function listZonings(projectId) {
  return all('SELECT * FROM zonings WHERE project_id = ? ORDER BY id DESC', projectId).map(hydrate);
}

export function getZoning(id) {
  const row = one('SELECT * FROM zonings WHERE id = ?', id);
  if (!row) throw notFound('分区不存在');
  const zoning = hydrate(row);
  // 旧行存的 SVG 是按旧画布画的，和现在拿到的 zones 对不上；
  // 单条读取时按当前数据重画，保证「导出 SVG」和屏幕上看到的一致。
  zoning.svg = buildSvg({
    zones: zoning.zones,
    info: {
      width: Number(zoning.site_w) || 80,
      depth: Number(zoning.site_d) || 60,
      area: Number(zoning.site_area) || 4800,
    },
    title: zoning.name || '功能分区',
    analysis: zoning.analysis || '',
  });
  return zoning;
}

// 取分区，不存在就返回 null。
// 存在的理由：体块比它的分区活得久——分区删了体块还在，此时只是拿不到基地尺寸，
// 不该让「改个名字」「导出 OBJ」这种只读操作直接 404。
export function findZoning(id) {
  const row = one('SELECT * FROM zonings WHERE id = ?', id);
  return row ? hydrate(row) : null;
}

export async function createZoning(projectId, { site = '', brief = '', siteData = {}, useAI = false, name = '' } = {}) {
  let base = planZones({ brief, site, siteData });
  // planZones 在预算路径里会把 base 面积改成宽×进深，落库与出图都用这一份，避免 3500 被写成基地面积。
  const info = base.info;

  let strategy = 'rule';
  if (useAI) {
    const aiPlan = await planWithAI({ brief, site, siteData });
    if (aiPlan) {
      strategy = 'ai';
      // 用 AI 的功能构成重建一次布局，几何仍由确定性算法给出
      const custom = {
        ...base,
        zones: base.zones.filter((z) => ['plaza', 'landscape', 'circulation'].includes(z.kind)),
        analysis: aiPlan.analysis || base.analysis,
      };
      const items = [
        { label: '门厅 / 接待', kind: 'support', weight: 9, floors: 1, note: '与入口广场衔接' },
        ...aiPlan.programs,
      ];
      const entry = custom.zones.find((z) => z.kind === 'plaza');
      let work = entry ? remainderAfter({ ...entry, edge: info.street }) : { x: 0, y: 0, w: 100, h: 100 };
      const green = custom.zones.find((z) => z.kind === 'landscape');
      if (green) work = { x: 0, y: green.h, w: 100, h: work.h - green.h };
      const placed = sliceRect(work, items, work.w >= work.h ? 'x' : 'y');
      const rebuilt = custom.zones.filter((z) => z.kind === 'plaza' || z.kind === 'landscape').concat(
        placed.map((z, i) => ({
          id: `p${i + 1}`, label: z.label, kind: z.kind === 'support' ? 'support' : 'volume',
          weight: z.weight, floors: z.floors || 2, note: z.note || '', color: PALETTE[i % PALETTE.length], ...z,
        })),
      ).map((z) => ({ ...z, area: round((z.w * z.h) / 10000 * info.area, 1) }));
      base = { info, zones: rebuilt, analysis: custom.analysis };
    }
  }

  const title = name || `${info.width}×${info.depth} m 分区`;
  const svg = buildSvg({ zones: base.zones, info, title, analysis: base.analysis });
  // 竖向信息要跟着分区一起落库，体块阶段才能从 site_data 读到同一份高差/地下层。
  const storedSiteData = info.vertical ? { ...(siteData || {}), vertical: info.vertical } : (siteData || {});
  const ts = nowIso();
  const { lastId } = run(
    `INSERT INTO zonings (project_id, name, analysis, zones, svg, strategy, site_w, site_d, site_area, revision, site_data, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    projectId,
    title.slice(0, 80),
    base.analysis,
    JSON.stringify(base.zones),
    svg,
    strategy,
    info.width,
    info.depth,
    info.area,
    JSON.stringify(storedSiteData),
    ts,
    ts,
  );
  touchProject(projectId);
  appendEntry(projectId, {
    kind: 'zoning',
    title: strategy === 'ai' ? 'AI 辅助分区' : '生成分区',
    body: `${base.analysis}\n分区：${base.zones.map((z) => `${z.label}（${z.kind === 'plaza' || z.kind === 'landscape' ? '开放空间' : `${z.floors}F`}）`).join('、')}`,
    refType: 'zoning',
    refId: lastId,
  });
  return getZoning(lastId);
}

// 概念平面落库：ADR-0013 的四步管线算出多边形后，存成一份普通分区。
//
// 已存的 zones 是这套不规则单元的「外接矩形」—— 前端分区页、体块、
// 剖面、OBJ/DXF/IFC 全都按轴对齐盒子算几何，直接吃多边形会得到互相穿插的体块。
// 所以这次只把「形状证据」存进去（polygon + 偏差指标），体块仍按矩形落位，
// 并在分析句里说明这一层差别，不假装体块已经是不规则形态。
export function saveConceptZoning(projectId, { site = '', brief = '', siteData = {}, name = '' } = {}, concept) {
  const info = parseSite({ site, brief, siteData });
  // plan.box 的字段是 { w, h }（h 是进深），不是 d —— 写成 box.d 会得到 undefined，
  // 缩放系数变 NaN，所有单元被夹到原点叠在一起。
  const rawBox = concept?.plan?.box || { w: info.width, h: info.depth };
  const box = { w: Number(rawBox.w) || info.width, d: Number(rawBox.h) || Number(rawBox.d) || info.depth };
  // 体块用「单元块」而不是多边形：blocks 是管线第 5 步就排好、验证过零重叠的矩形，
  // 而多边形是它们切出来的形状。体块、剖面、OBJ/DXF/IFC 全按轴对齐盒子算，
  // 拿外接矩形会让咬合的多边形互相重叠（实测 12 对），拿内接矩形又太小（22 对）。
  const cells = new Map((concept?.plan?.cells || []).map((c) => [c.id, c]));
  const units = (concept?.plan?.blocksInBox || []).map((block) => {
    const cell = cells.get(block.id);
    return { block, cell, x: block.x, y: block.y, w: block.w, h: block.d };
  }).filter((unit) => unit.w > 0.5 && unit.h > 0.5);
  if (!units.length) throw new HttpError(400, '概念平面没有产出任何单元，先检查功能表');

  // 概念平面的 box 是「面积预算后的基地」：边长按功能面积×1.43 反推，
  // 与项目基地同一量级但不等值。要落进分区表（0–100 归一化 + 真实 site_area），
  // 必须按项目的宽深换算，不能用 box 自己的宽深 —— 否则 1% 的场地宽度
  // 对应的米数不对，面积整体偏大 43%（实测需求 2000㎡ 落成 2856㎡）。
  const sx = 100 / Math.max(1, info.width);
  const sy = 100 / Math.max(1, info.depth);
  // 场地归一化后单元会缩到 (box/基地) 的尺寸上，宽深比一致时拓扑不变。
  void box;
  const zones = units.map((unit, index) => {
    const { cell, block } = unit;
    const id = cell?.id || block.id;
    const program = (concept.plan.program || []).find((p) => p.id === id);
    // 层数取概念平面给的（任务书面积按单层），没有才留 0 让体块按功能名查表。
    // 早先一律留 0，任务书的房间面积被乘上 2–4 层，GFA 凭空变到 5467㎡。
    const floors = Math.max(0, Number(program?.floors) || 0);
    const w = round(unit.w * sx, 2);
    const h = round(unit.h * sy, 2);
    const area = round((w * h) / 10000 * info.area, 1);
    return {
      id,
      label: cell?.label || block.label || id,
      // 街区内部的功能都按建筑体量落位；开放空间由 outdoor 单独画，不在这里。
      kind: ['public', 'service'].includes(cell?.kind) ? 'support' : 'volume',
      floors,
      weight: area,
      x: round(unit.x * sx, 2),
      y: round(unit.y * sy, 2),
      w,
      h,
      area,
      color: PALETTE[index % PALETTE.length],
      note: `目标 ${cell?.needArea ?? program?.area ?? '—'} m²，单元块 ${round((unit.w * unit.h) , 1)} m²，多边形 ${round(cell?.area ?? 0, 1)} m²`,
      // 多边形是最终形状，块是它的矩形近似。两个都存：前端画形状，
      // 体块读矩形。换算成 0–100 是线性缩放，不改拓扑。
      ...(cell && Array.isArray(cell.poly) && cell.poly.length >= 3
        ? { polygon: cell.poly.map((p) => ({ x: round(p.x * sx, 2), y: round(p.y * sy, 2) })) }
        : {}),
    };
  });

  // 附着型小功能（卫生间 90㎡、咖啡 120㎡ 这类）面积已并入宿主单元，
  // 不会单独占一块体块。这里是它们唯一能被看见的地方——不写出来就等于丢了。
  const attached = (concept?.plan?.attached || []).filter((a) => a.host);
  const attachByHost = new Map();
  for (const a of attached) {
    if (!attachByHost.has(a.host)) attachByHost.set(a.host, []);
    attachByHost.get(a.host).push(`${a.label} ${a.area}㎡`);
  }
  for (const zone of zones) {
    const list = attachByHost.get(zone.id);
    if (list) zone.note = `${zone.note}；含附着 ${list.join('、')}`;
  }

  const report = concept.report || {};
  // 单元块的尺寸由 layoutBlocks 按面积开方估出来，不是精确面积，
  // 合计通常小于功能需求。这个缺口必须明说，否则用户拿到的是一份偷偷缩水的方案。
  const needArea = round((concept.plan.program || []).reduce((sum, p) => sum + (Number(p.area) || 0), 0), 1);
  const drawnArea = round(zones.reduce((sum, z) => sum + (Number(z.area) || 0), 0), 1);
  const shortfall = round(needArea - drawnArea, 1);
  const analysis = [
    `概念平面（骨架驱动）：主轴 ${(report.spine || []).join(' → ') || '—'}`,
    `${report.blockCount} 个单元块，面积偏差均值 ${report.areaDeviation}%（最差 ${report.worstDeviation}%），可开门 ${report.doorwayOk}/${report.doorwayTotal}`,
    `吸附 ${report.snapped} 条轴向 / 保留 ${report.keptDiagonal} 条斜边（${report.snapRatio}%）`,
    shortfall > 1
      ? `单元块合计 ${drawnArea} ㎡，比功能需求 ${needArea} ㎡ 少 ${shortfall} ㎡ —— 块尺寸是按面积开方估的，不是精确面积；缺的部分要靠层数叠上去，或人工调整块的大小`
      : `单元块合计 ${drawnArea} ㎡，功能需求 ${needArea} ㎡`,
    (report.shrunk || []).length
      ? `以下功能因场地拥挤被缩到 60% 落位：${report.shrunk.map((d) => d.label).join('、')}`
      : '',
    attached.length
      ? `附着型小功能 ${attached.length} 项已并入宿主：${attached.map((a) => `${a.label}→${a.hostLabel || a.host}`).join('、')}`
      : '',
    '分区同时存矩形（体块用）与多边形（形状用）；体块按矩形落位，斜边尚未进入体量。',
    '疏散距离与分区面积是几何估算，不构成规范合规判定。',
  ].filter(Boolean).join('\n');

  const ts = nowIso();
  const { lastId } = run(
    `INSERT INTO zonings (project_id, name, analysis, zones, svg, strategy, site_w, site_d, site_area, revision, site_data, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    projectId,
    String(name || `概念平面 ${info.width}×${info.depth} m`).slice(0, 80),
    analysis,
    JSON.stringify(zones),
    concept.svg || '',
    'concept',
    info.width,
    info.depth,
    info.area,
    JSON.stringify(siteData || {}),
    ts,
    ts,
  );
  touchProject(projectId);
  appendEntry(projectId, {
    kind: 'zoning',
    title: '概念平面（骨架驱动）',
    body: `${zones.length} 个功能单元，面积偏差均值 ${report.areaDeviation}%，可开门 ${report.doorwayOk}/${report.doorwayTotal}。`,
    refType: 'zoning',
    refId: lastId,
  });
  return getZoning(lastId);
}

export function updateZoning(id, patch) {
  const current = getZoning(id);
  if (patch.zones !== undefined) assertZonesInput(patch.zones);
  const zones = Array.isArray(patch.zones) ? patch.zones : current.zones;
  const nextW = Number(patch.site_w) || 0;
  const nextD = Number(patch.site_d) || 0;
  const width = nextW || Number(current.site_w) || 80;
  const depth = nextD || Number(current.site_d) || 60;
  // 面积口径：显式给就用；只有宽或进深「真的变了」才按新尺寸重算。
  // 判据不能只看请求里带没带尺寸——客户端每次保存都会带上当前宽高，
  // 若按「带了就重算」处理，像 100×50 但实际用地 6000 m² 这种非矩形基地，
  // 每存一次就被拉回 5000，用户在面积框里填的数悄悄丢了。
  const resized = (nextW > 0 && nextW !== Number(current.site_w))
    || (nextD > 0 && nextD !== Number(current.site_d));
  const area = Number(patch.site_area) || (resized ? 0 : Number(current.site_area)) || round(width * depth, 1);
  const info = {
    width,
    depth,
    area,
    street: current.site_data?.street || 'south',
  };
  // 与 create / 读库走同一套归一化：缺省层数、id 去重、weight 保留都只在 normalizeZones 里定义一次。
  const normalized = normalizeZones(zones, info);
  const title = patch.name !== undefined ? String(patch.name).slice(0, 80) : current.name;
  const analysis = patch.analysis !== undefined ? String(patch.analysis).slice(0, 2000) : current.analysis;
  const svg = buildSvg({ zones: normalized, info, title, analysis });
  run(
    `UPDATE zonings SET name = ?, analysis = ?, zones = ?, svg = ?, site_w = ?, site_d = ?, site_area = ?, revision = ?, updated_at = ? WHERE id = ?`,
    title,
    analysis,
    JSON.stringify(normalized),
    svg,
    info.width,
    info.depth,
    info.area,
    (Number(current.revision) || 1) + 1,
    nowIso(),
    id,
  );
  touchProject(current.project_id);
  return getZoning(id);
}

export function deleteZoning(id) {
  const row = getZoning(id);
  run('DELETE FROM zonings WHERE id = ?', id);
  return { ok: true, deleted: row.id };
}

// 复制是「拷贝当前这份」，不是「按任务书再生成一份」。
// 早先这里调 createZoning({ brief: '' })，会把用户改过的分区整份丢掉，
// 换成一堆由通用规则生成的「主体功能 / 辅助空间」。
export function duplicateZoning(id) {
  const row = getZoning(id);
  const zones = Array.isArray(row.zones) ? row.zones : [];
  const info = {
    width: Number(row.site_w) || 80,
    depth: Number(row.site_d) || 60,
    area: Number(row.site_area) || 80 * 60,
  };
  const title = `${row.name || '分区'} 副本`.slice(0, 80);
  const svg = buildSvg({ zones, info, title, analysis: row.analysis || '' });
  const ts = nowIso();
  const { lastId } = run(
    `INSERT INTO zonings (project_id, name, analysis, zones, svg, strategy, site_w, site_d, site_area, revision, site_data, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    row.project_id,
    title,
    row.analysis || '',
    JSON.stringify(zones),
    svg,
    row.strategy || 'rule',
    info.width,
    info.depth,
    info.area,
    JSON.stringify(row.site_data || {}),
    ts,
    ts,
  );
  touchProject(row.project_id);
  appendEntry(row.project_id, {
    kind: 'zoning',
    title: '复制分区',
    body: `从「${row.name}」复制，共 ${zones.length} 个分区`,
    refType: 'zoning',
    refId: lastId,
  });
  return getZoning(lastId);
}
