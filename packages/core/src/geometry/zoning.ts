// 分区：解析基地条件 → 生成不重叠的功能分区 → 出图（SVG）。
// 坐标约定：x 自西向东、y 自北向南，均归一化到 0–100；面积按真实基地尺寸换算。
//
// 这一层只做纯计算；读写库、调模型、写思维链都在 api 的 service 里。
import { round, clamp, cnNumber } from '../schemas/common.js';
import { sliceRect } from '../geometry/slice.js';
import {
  buildAreaBudget,
  parseBudgetHints,
  parseExplicitPrograms,
} from '../metrics/area-budget.js';
import {
  normalizeSetbacks,
  parseSetbacksFromText,
  buildableRect,
  checkConstraints,
  type Setbacks,
} from '../metrics/constraints.js';
import type { Zone } from '../schemas/zoning.js';
import type { Rect } from '../schemas/common.js';
import { polygonArea, polygonCentroid, type XY } from '../site/geometry.js';
import { type ClampAdjustment, nearlyEqual, recordAdjustment } from './adjustments.js';
import { normalizeSiteToZoning } from './site-clip.js';

/** 分区类型注册表（与 schemas/enums 的 ZONE_KINDS 语义不同：这里带出图样式）。 */
export const ZONE_STYLES: Record<string, { label: string; fill: string; hatch: string }> = {
  volume: { label: '建筑体量', fill: '#c3ccd4', hatch: 'diag' },
  support: { label: '辅助空间', fill: '#d8cbb6', hatch: 'diag2' },
  plaza: { label: '入口广场', fill: '#e6d9b4', hatch: 'dots' },
  landscape: { label: '景观绿地', fill: '#bfcdb6', hatch: 'cross' },
  circulation: { label: '交通组织', fill: '#d6d2c8', hatch: 'none' },
};

/** 分区配色：算法生成与 api 层落库必须用同一份，否则同一份数据两处颜色不同。 */
export const ZONE_PALETTE = ['#c3ccd4', '#d8cbb6', '#cfd6c7', '#d9cfc0', '#c9d2d6', '#dcd2bd'];
const PALETTE = ZONE_PALETTE;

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

export interface Vertical {
  drop: number | null;
  lowSide: string;
  datum: 'low' | 'high';
  basement: { floors: number; uses: string[] } | null;
  note: string;
}

/**
 * 场地竖向的最小模型：只记「高差多少、低侧在哪、±0.000 暂按哪侧、地下几层什么用途」。
 * 不推断地形，也不做挡土墙/结构计算；人工给 siteData.vertical 时优先用人工值。
 */
export function normalizeVertical(input: unknown, street = 'south'): Vertical | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const record = input as Record<string, unknown>;
  const drop = Number(record.drop);
  const basement = record.basement && typeof record.basement === 'object'
    ? (record.basement as Record<string, unknown>)
    : null;
  const floors = Number(basement?.floors);
  const uses = Array.isArray(basement?.uses)
    ? (basement.uses as unknown[]).filter((use): use is string => typeof use === 'string').slice(0, 6)
    : [];
  if (!(drop > 0) && !(floors > 0)) return null;
  return {
    drop: drop > 0 ? round(drop, 2) : null,
    lowSide: typeof record.lowSide === 'string' ? record.lowSide : street || 'south',
    datum: record.datum === 'low' ? 'low' : 'high',
    basement: floors > 0 ? { floors: Math.round(floors), uses } : null,
    note: typeof record.note === 'string' ? record.note.slice(0, 160) : '',
  };
}

export function parseVertical(text: string, street = 'south'): Vertical | null {
  const source = String(text || '');
  const dropMatch =
    /(?:高差|落差)\s*(?:约|为|：|:)?\s*(\d+(?:\.\d+)?)\s*(?:m|米)/i.exec(source) ||
    /(\d+(?:\.\d+)?)\s*(?:m|米)\s*(?:的)?\s*(?:高差|落差)/i.exec(source);
  const floorMatch = /地下\s*([一二三四五六七八九十\d]+)\s*层/.exec(source);
  const uses = ['设备房', '机房', '车库', '停车库', '库房'].filter((use) => source.includes(use));
  return normalizeVertical(
    {
      drop: dropMatch ? Number(dropMatch[1]) : null,
      lowSide: street || 'south',
      datum: 'high',
      basement: floorMatch ? { floors: cnNumber(floorMatch[1]!), uses } : null,
      note: '±0.000 暂按高侧；低侧为临街侧，需现场确认',
    },
    street,
  );
}

function streetName(key: string): string {
  return (
    ({ south: '南侧街道', north: '北侧街道', east: '东侧街道', west: '西侧街道' } as Record<string, string>)[
      key
    ] || '街道'
  );
}

export function verticalSentence(vertical: Vertical | null): string {
  if (!vertical) return '';
  const parts: string[] = [];
  if (vertical.drop) parts.push(`高差约 ${vertical.drop} m`);
  parts.push(`低侧为${streetName(vertical.lowSide)}`);
  parts.push(`±0.000 暂按${vertical.datum === 'low' ? '低侧' : '高侧'}`);
  if (vertical.basement) {
    const uses = vertical.basement.uses.length ? `（${vertical.basement.uses.join('、')}）` : '';
    parts.push(`地下 ${vertical.basement.floors} 层${uses}`);
  }
  return `场地竖向：${parts.join('，')}。`;
}

export interface ZoningSiteInfo {
  width: number;
  depth: number;
  area: number;
  street: string;
  north: string;
  features: string[];
  hasWater: boolean;
  hasGreen: boolean;
  vertical: Vertical | null;
  setbacks: Setbacks | null;
  setbacksInvalid: boolean;
  raw: string;
}

export function parseSite({
  site = '',
  brief = '',
  siteData = {},
}: { site?: string; brief?: string; siteData?: Record<string, unknown> } = {}): ZoningSiteInfo {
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

  const has = (words: string[]): boolean => words.some((w) => text.includes(w));
  const streets: string[] = [];
  if (has(['南侧临街', '南临街', '南侧为街', '南向临街', '南面街道'])) streets.push('south');
  if (has(['北侧临街', '北临街', '北侧为街'])) streets.push('north');
  if (has(['东侧临街', '东临街', '东侧为街'])) streets.push('east');
  if (has(['西侧临街', '西临街', '西侧为街'])) streets.push('west');
  let street = String(siteData.street || '');
  if (!street && streets.length) street = streets[0]!;
  if (!street) {
    if (has(['临街', '主干道', '街道', '街角', '路口'])) street = 'south';
  }

  const features: string[] = [];
  if (has(['水', '河', '湖', '溪', '海'])) features.push('water');
  if (has(['公园', '绿地', '树林', '古树', '山', '坡'])) features.push('green');
  if (has(['历史', '文脉', '古建', '遗产', '祠堂'])) features.push('heritage');
  if (has(['地铁', '车站', '交通'])) features.push('transit');
  if (has(['坡', '山'])) features.push('slope');

  const vertical =
    normalizeVertical(siteData.vertical, street || 'south') || parseVertical(text, street || 'south');
  const setbacks =
    normalizeSetbacks(siteData.setbacks, { width, depth }) || parseSetbacksFromText(text);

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
export interface PlannedZone extends Zone {
  area: number;
}

export interface PlanResult {
  info: ZoningSiteInfo & { area: number };
  zones: PlannedZone[];
  analysis: string;
  budget?: ReturnType<typeof buildAreaBudget>['budget'];
  constraints?: ReturnType<typeof checkConstraints> & { setbacks: Setbacks | null };
}

function pickPrograms(brief: string): { label: string; kind: string; weight: number; floors: number }[] {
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

function sumWeight(items: { weight?: number }[]): number {
  return items.reduce((s, i) => s + (Number(i.weight) || 1), 0);
}

function bandRect(street: string): Rect & { edge: string } {
  const depth = 15;
  if (street === 'north') return { x: 0, y: 0, w: 100, h: depth, edge: 'north' };
  if (street === 'east') return { x: 100 - depth, y: 0, w: depth, h: 100, edge: 'east' };
  if (street === 'west') return { x: 0, y: 0, w: depth, h: 100, edge: 'west' };
  return { x: 0, y: 100 - depth, w: 100, h: depth, edge: 'south' };
}

function remainderAfter(rect: Rect & { edge: string }): Rect {
  // 只处理一条靠边带；剩余区域取对侧整块
  if (rect.edge === 'south') return { x: 0, y: 0, w: 100, h: 100 - rect.h };
  if (rect.edge === 'north') return { x: 0, y: rect.h, w: 100, h: 100 - rect.h };
  if (rect.edge === 'east') return { x: 0, y: 0, w: 100 - rect.w, h: 100 };
  return { x: rect.w, y: 0, w: 100 - rect.w, h: 100 };
}

const roundZone = (z: Zone): Zone => ({
  ...z,
  x: round(z.x, 2),
  y: round(z.y, 2),
  w: round(z.w, 2),
  h: round(z.h, 2),
});

/**
 * 生成分区几何：有总建面或显式面积清单走面积预算，否则按关键词权重递归二分。
 * 两条路径都保证「铺满且不重叠」，差别只在面积怎么分配。
 */
export function planZones({
  brief = '',
  site = '',
  siteData = {},
}: { brief?: string; site?: string; siteData?: Record<string, unknown> } = {}): PlanResult {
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
    const budget = buildAreaBudget({
      site: budgetInfo,
      hints: hints as never,
      setbacks: info.setbacks,
    });
    const zones: PlannedZone[] = budget.zones.map((zone, index) => ({
      ...zone,
      color: zone.color || PALETTE[index % PALETTE.length],
      note:
        zone.note ||
        (zone.kind === 'volume'
          ? '按面积预算落位，需结合结构跨度与消防分区深化'
          : '按面积预算落位'),
    })) as PlannedZone[];
    const entry = zones.find((zone) => zone.kind === 'plaza');
    if (entry && /檐下广场/.test(`${site}\n${brief}`)) entry.label = '室外檐下广场';
    const vertical = budgetInfo.vertical ? verticalSentence(budgetInfo.vertical) : '';
    const rect = buildableRect(budgetInfo, budgetInfo.setbacks);
    const constraints = checkConstraints({ site: budgetInfo, setbacks: budgetInfo.setbacks });
    const setbackNote = budgetInfo.setbacks
      ? `退线：北 ${budgetInfo.setbacks.north} / 南 ${budgetInfo.setbacks.south} / 东 ${budgetInfo.setbacks.east} / 西 ${budgetInfo.setbacks.west} m，可建范围 ${rect.w}×${rect.d} m（${rect.area} m²）。`
      : '';
    const conflictNote = constraints.conflicts.length
      ? `硬约束冲突：${constraints.conflicts.join('；')}。`
      : '';
    return {
      info: budgetInfo,
      zones,
      analysis: `${budget.analysis}${setbackNote}${conflictNote}${vertical}`,
      budget: budget.budget,
      constraints: { ...constraints, setbacks: budgetInfo.setbacks || null },
    };
  }

  const programs = pickPrograms(brief);

  const zones: PlannedZone[] = [];
  let idx = 0;
  const add = (zone: {
    id?: string;
    label: string;
    kind: string;
    weight?: number;
    floors?: number;
    note?: string;
    color?: string;
    rect: Rect;
  }): void => {
    zones.push(
      roundZone({
        id: zone.id || `z${idx + 1}`,
        label: zone.label,
        kind: ZONE_STYLES[zone.kind] ? (zone.kind as Zone['kind']) : 'volume',
        weight: Number(zone.weight) || 10,
        floors: Number(zone.floors) || 1,
        note: zone.note || '',
        color: zone.color || PALETTE[idx % PALETTE.length],
        // 旧实现是 `...zone.rect`，会把 bandRect 拿到的 edge 一起带进 zone。
        // edge 是内部字段，但照抄形状才能与旧实现逐字段一致。
        ...zone.rect,
        area: 0,
      }) as PlannedZone,
    );
    idx += 1;
  };

  // 1) 临街带：入口广场（+ 门厅紧邻）
  const entry = bandRect(info.street);
  add({
    label: '入口广场',
    kind: 'plaza',
    weight: 8,
    floors: 0,
    note: `临${streetName(info.street)}，作为城市界面与集散`,
    rect: entry,
    color: '#e6d9b4',
    id: 'entry',
  });

  // 2) 景观带：临水/近绿时，在对侧留一条连续绿地
  const landscapeEdge = info.hasWater ? 'north' : info.hasGreen ? 'north' : null;
  let work = remainderAfter(entry);
  if (landscapeEdge) {
    const depth = 18;
    const lr: Rect = { x: 0, y: 0, w: 100, h: depth };
    if (work.h > depth + 25) {
      add({
        label: info.hasWater ? '滨水景观' : '集中绿地',
        kind: 'landscape',
        weight: 10,
        floors: 0,
        note: '保留连续开放空间，兼作疏散与活动场地',
        rect: lr,
        color: '#bfcdb6',
        id: 'green',
      });
      work = { x: 0, y: depth, w: 100, h: work.h - depth };
    }
  }

  // 3) 建筑与辅助：门厅贴临街带，其余按权重大小排布
  const lobby = {
    label: '门厅 / 接待',
    kind: 'support',
    weight: 9,
    floors: 1,
    note: '与入口广场直接衔接，兼作问询与等候',
  };
  const items = [lobby, ...programs];
  const totalWeight = sumWeight(items);
  // 面积过小的零碎功能合并，避免出现无法使用的窄条
  const normalized = items.map((item) => ({
    ...item,
    weight: Math.max(6, Math.round((item.weight / totalWeight) * 100)),
  }));

  const axis: 'x' | 'y' = work.w >= work.h ? 'x' : 'y';
  const placed = sliceRect(work, normalized, axis);
  for (const zone of placed) {
    add({
      label: zone.label,
      kind: zone.kind,
      weight: zone.weight,
      floors: zone.floors,
      note:
        (zone as { note?: string }).note ||
        (zone.kind === 'volume'
          ? '主体使用空间，需结合结构跨度与消防分区深化'
          : '辅助与配套空间'),
      rect: { x: zone.x, y: zone.y, w: zone.w, h: zone.h },
    });
  }

  // 4) 后勤交通：取主体块最小的一块边上切 28%，保证图上有明确的后勤入口
  const serviceIndex = zones.findIndex((z) => z.kind === 'support' && z.id !== 'entry');
  const hostZone = serviceIndex >= 0 ? zones[serviceIndex] : undefined;
  if (hostZone && hostZone.w > 18 && hostZone.h > 18) {
    const sw = hostZone.w * 0.28;
    zones[serviceIndex] = roundZone({ ...hostZone, w: hostZone.w - sw }) as PlannedZone;
    add({
      label: '后勤 / 设备',
      kind: 'circulation',
      weight: 4,
      floors: 1,
      note: '独立出入口，货运与设备管线集中',
      rect: { x: hostZone.x + hostZone.w - sw, y: hostZone.y, w: sw, h: hostZone.h },
      color: '#d6d2c8',
      id: 'service',
    });
  }

  const totalArea = info.area;
  for (const zone of zones) {
    zone.area = round(((zone.w * zone.h) / 10000) * totalArea, 1);
    zone.floors = zone.kind === 'plaza' || zone.kind === 'landscape' ? 0 : Math.max(1, zone.floors);
  }

  return { info, zones, analysis: buildAnalysis(info, zones) };
}

export function buildAnalysis(info: ZoningSiteInfo, zones: readonly Zone[]): string {
  const parts: string[] = [];
  parts.push(`基地约 ${info.width}×${info.depth} m（${info.area} m²）`);
  if (info.street) parts.push(`主入口设于${streetName(info.street)}`);
  if (info.hasWater) parts.push('西/北侧有水体，宜留滨水开放带');
  else if (info.hasGreen) parts.push('周边有绿地或古树，宜保留集中绿带');
  if (info.features.includes('heritage')) parts.push('涉及历史文脉，新建体量需控制高度与界面');
  if (info.features.includes('transit')) parts.push('靠近公共交通，可强化步行接驳');

  const built = zones.filter((z) => z.kind === 'volume' || z.kind === 'support');
  const footprint = built.reduce((s, z) => s + (z.area || 0), 0);
  const gfa = built.reduce((s, z) => s + (z.area || 0) * Math.max(1, z.floors || 1), 0);
  if (footprint > 0) {
    parts.push(
      `建筑基底约 ${round(footprint, 0)} m²，按建议层数估算建筑面积约 ${round(gfa, 0)} m²，容积率约 ${round(
        gfa / info.area,
        2,
      )}`,
    );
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
      parts.push(
        `半地下判定：楼面在 ${semiLo}–${semiHi} m 之间按半地下（净高 ${net} m、埋深 1/3–1/2），更低的算地下`,
      );
    }
  }
  parts.push('分区为概念阶段的布局示意，退距、消防车道、日照与结构跨度需在方案深化时按当地规范复核');
  return `${parts.join('；')}。`;
}
function escXml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 出图：红线、网格、分区填充、标注、指北针、比例尺。 */
export function buildSvg({
  zones = [],
  info = { width: 80, depth: 60, area: 4800 },
  title = '功能分区',
  analysis = '',
  boundary,
  holes,
}: {
  zones?: readonly Zone[];
  info?: { width: number; depth: number; area: number };
  title?: string;
  analysis?: string;
  boundary?: readonly XY[];
  holes?: readonly (readonly XY[])[];
} = {}): string {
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

  const px = (z: Zone): { x: number; y: number; w: number; h: number } => ({
    x: ox + (z.x / 100) * sw,
    y: oy + (z.y / 100) * sh,
    w: (z.w / 100) * sw,
    h: (z.h / 100) * sh,
  });

  const gridStep = info.width >= 100 ? 20 : info.width >= 60 ? 10 : 5;
  const grid: string[] = [];
  for (let g = gridStep; g < info.width; g += gridStep) {
    const x = ox + (g / info.width) * sw;
    grid.push(`<line x1="${x.toFixed(1)}" y1="${oy}" x2="${x.toFixed(1)}" y2="${(oy + sh).toFixed(1)}"/>`);
  }
  for (let g = gridStep; g < info.depth; g += gridStep) {
    const y = oy + (g / info.depth) * sh;
    grid.push(`<line x1="${ox}" y1="${y.toFixed(1)}" x2="${(ox + sw).toFixed(1)}" y2="${y.toFixed(1)}"/>`);
  }

  const defs = ZONE_STYLES;
  const hatchDefs = Object.entries(defs)
    .map(([key, k]) => {
      if (k.hatch === 'none') return '';
      const pattern = ({
        diag: '<path d="M0,6 l6,-6 M-2,2 l6,-6 M2,10 l6,-6" stroke="#6b6b63" stroke-width="0.8"/>',
        diag2: '<path d="M0,0 l6,6 M0,6 l6,6" stroke="#6b6b63" stroke-width="0.7"/>',
        dots: '<circle cx="3" cy="3" r="0.9" fill="#6b6b63"/><circle cx="9" cy="7" r="0.9" fill="#6b6b63"/>',
        cross:
          '<path d="M0,6 l6,-6 M-2,2 l6,-6 M2,10 l6,-6 M0,0 l6,6" stroke="#5c6b57" stroke-width="0.6" opacity="0.7"/>',
      } as Record<string, string>)[k.hatch] || '';
      return `<pattern id="h-${key}" width="10" height="10" patternUnits="userSpaceOnUse">${pattern}</pattern>`;
    })
    .join('');

  const normSite = boundary && boundary.length >= 3 ? normalizeSiteToZoning(boundary, holes ?? []) : null;
  const irregularSiteOverlay = normSite && !normSite.isAxisAlignedRect
    ? `
  <polygon points="${normSite.boundary.map((p) => `${(ox + (p.x / 100) * sw).toFixed(1)},${(oy + (p.y / 100) * sh).toFixed(1)}`).join(' ')}" fill="none" stroke="#b0392b" stroke-width="1.6" stroke-dasharray="9 5"/>` +
      normSite.holes
        .map(
          (ring) =>
            `
  <polygon points="${ring.map((p) => `${(ox + (p.x / 100) * sw).toFixed(1)},${(oy + (p.y / 100) * sh).toFixed(1)}`).join(' ')}" fill="#f7f4ec" stroke="#b0392b" stroke-width="1.2" stroke-dasharray="5 4"/>`,
        )
        .join('')
    : '';

  const shapes = zones
    .map((z) => {
      const r = px(z);
      const kind = defs[z.kind] ? z.kind : 'volume';
      const label = escXml(z.label);
      const fontSize = r.w > 120 ? 15 : r.w > 70 ? 13 : 11;
      const showArea = Boolean(z.area) && r.w > 62 && r.h > 30;
      if (z.polygon && z.polygon.length >= 3) {
        const pts = z.polygon
          .map((p) => `${(ox + (p.x / 100) * sw).toFixed(1)},${(oy + (p.y / 100) * sh).toFixed(1)}`)
          .join(' ');
        const c = polygonCentroid(z.polygon);
        const cx = c ? ox + (c.x / 100) * sw : r.x + r.w / 2;
        const cy = c ? oy + (c.y / 100) * sh : r.y + r.h / 2;
        return `<g class="zone">
      <polygon points="${pts}" fill="${z.color || defs[kind]!.fill}" stroke="#3c3c36" stroke-width="0.8"/>
      <polygon points="${pts}" fill="url(#h-${kind})" opacity="0.55"/>
      <text x="${cx.toFixed(1)}" y="${(cy - (showArea ? 4 : 0)).toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="${fontSize}" fill="#23231f">${label}</text>
      ${showArea ? `<text x="${cx.toFixed(1)}" y="${(cy + 14).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#55554c">${Math.round(z.area || 0)} m²${z.floors ? ` · ${z.floors}F` : ''}</text>` : ''}
    </g>`;
      }
      return `<g class="zone">
      <rect x="${r.x.toFixed(1)}" y="${r.y.toFixed(1)}" width="${r.w.toFixed(1)}" height="${r.h.toFixed(1)}" fill="${z.color || defs[kind]!.fill}" stroke="#3c3c36" stroke-width="0.8"/>
      <rect x="${r.x.toFixed(1)}" y="${r.y.toFixed(1)}" width="${r.w.toFixed(1)}" height="${r.h.toFixed(1)}" fill="url(#h-${kind})" opacity="0.55"/>
      <text x="${(r.x + r.w / 2).toFixed(1)}" y="${(r.y + r.h / 2 - (showArea ? 4 : 0)).toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="${fontSize}" fill="#23231f">${label}</text>
      ${showArea ? `<text x="${(r.x + r.w / 2).toFixed(1)}" y="${(r.y + r.h / 2 + 14).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#55554c">${Math.round(z.area || 0)} m²${z.floors ? ` · ${z.floors}F` : ''}</text>` : ''}
    </g>`;
    })
    .join('\n');

  const scaleBarLen = info.width >= 100 ? 20 : 10;
  const barPx = (scaleBarLen / info.width) * sw;
  const northX = W - margin.r - 18;
  const northY = 46;
  // 图例按分区数量分摊宽度。固定 128 px 一列时，8 个分区就会把最后一个标签挤出画布右侧，
  // 导出 SVG 里直接看不到「后勤 / 设备」这类末位项。
  const legendStep = Math.min(128, (W - margin.l - margin.r) / Math.max(1, zones.length));
  const legendText = (label: string): string => (label.length > 8 ? `${label.slice(0, 8)}…` : label);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escXml(title)}">
  <defs>${hatchDefs}</defs>
  <rect width="${W}" height="${H}" fill="#f7f4ec"/>
  <text x="${margin.l}" y="38" font-family="Songti SC, Noto Serif CJK SC, serif" font-size="22" fill="#1f1f1b">${escXml(title)}</text>
  <text x="${margin.l}" y="60" font-family="PingFang SC, sans-serif" font-size="11.5" fill="#6a6a60">${escXml(`红线范围 ${info.width} × ${info.depth} m\u3000用地 ${info.area} m²\u3000${analysis || ''}`).slice(0, 260)}</text>
  <g stroke="#dcd6c8" stroke-width="0.5">${grid.join('')}</g>
  <rect x="${ox}" y="${oy}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" fill="none" stroke="#b0392b" stroke-width="1.2" stroke-dasharray="9 5"/>
  <rect x="${(ox - 5).toFixed(1)}" y="${(oy - 5).toFixed(1)}" width="${(sw + 10).toFixed(1)}" height="${(sh + 10).toFixed(1)}" fill="none" stroke="#b0392b" stroke-width="0.6" stroke-dasharray="3 4" opacity="0.6"/>
  ${shapes}${irregularSiteOverlay}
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
  ${zones
    .map(
      (z, i) =>
        `<g transform="translate(${(margin.l + i * legendStep).toFixed(1)},${H - 16})"><rect x="0" y="-8" width="10" height="10" fill="${z.color || defs[z.kind]?.fill || '#c3ccd4'}" stroke="#3c3c36" stroke-width="0.5"/><text x="15" y="1" font-size="10" fill="#55554c" font-family="PingFang SC, sans-serif">${escXml(legendText(z.label))}</text></g>`,
    )
    .join('')}
</svg>`;
}

// 旧版分区只存了 name/label/x/y/w/h/color，没有 id、kind、floors。
// 直接塞给前端会全部命中 `undefined` 这个键（点击、拖拽、改尺寸都会失灵），
// 所以读库时统一补齐，并按名称猜一次 kind。
const KIND_BY_WORD: readonly [RegExp, string][] = [
  [/广场|入口|集散|前场/, 'plaza'],
  [/庭园|绿地|景观|水|公园|院/, 'landscape'],
  [/后勤|设备|服务|停车|库房|辅助|门厅|接待/, 'support'],
  [/道路|交通|车道|步行|流线/, 'circulation'],
];

export function guessKind(label = ''): string {
  for (const [re, kind] of KIND_BY_WORD) if (re.test(label)) return kind;
  return 'volume';
}

/**
 * 读库时的归一化：补齐 id / kind / floors / color，并把坐标夹紧到 0–100。
 * 注意这一层是**读侧容错**，不是写入校验——schema 管写入，这里管历史脏数据。
 */
export function normalizeZones(
  list: unknown,
  info: { width?: number; depth?: number; area?: number } = {},
): Zone[] {
  const used = new Set<string>();
  const area = Number(info.area) || 0;
  const bboxArea = Number(info.width) > 0 && Number(info.depth) > 0 ? Number(info.width) * Number(info.depth) : 0;
  // 读库时可能碰到历史脏数据（数组里混进 null），这里跳过而不是整篇 500；
  // 写入侧由 schema 提前拦成 400。
  const rows = (Array.isArray(list) ? list : []).filter(
    (z): z is Record<string, unknown> => Boolean(z) && typeof z === 'object' && !Array.isArray(z),
  );
  return rows.map((z, i) => {
    const label = String(z.label || z.name || '未命名').slice(0, 30);
    let id = z.id ? String(z.id) : `z${i + 1}`;
    while (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    // 概念平面与不规则红线裁剪后的多边形要原样留住：前端要画真实形状，面积也按真实多边形算。
    const polygon = Array.isArray(z.polygon)
      ? (z.polygon as unknown[])
          .filter(
            (p): p is { x: number; y: number } =>
              Boolean(p) &&
              typeof p === 'object' &&
              Number.isFinite(Number((p as { x: unknown }).x)) &&
              Number.isFinite(Number((p as { y: unknown }).y)),
          )
          .map((p) => ({ x: round(Number(p.x), 2), y: round(Number(p.y), 2) }))
      : null;
    const w = clamp(z.w as number, 1, 100);
    const h = clamp(z.h as number, 1, 100);
    const floors = z.floors === undefined || z.floors === null || z.floors === ''
      ? 1
      : clamp(z.floors as number, 0, 30);
    const hasPoly = Boolean(polygon && polygon.length >= 3);
    const computedArea = hasPoly && bboxArea > 0
      ? round((polygonArea(polygon!) / 10000) * bboxArea, 1)
      : area > 0
        ? round(((w * h) / 10000) * area, 1)
        : round(Number(z.area) || 0, 1);
    return {
      id,
      label,
      kind: (ZONE_STYLES[String(z.kind)] ? String(z.kind) : guessKind(label)) as Zone['kind'],
      weight: Number(z.weight) || 10,
      floors,
      ...(hasPoly ? { polygon: polygon! } : {}),
      note: String(z.note || '').slice(0, 200),
      color: (z.color as string) || PALETTE[i % PALETTE.length],
      // 位置必须跟着尺寸一起夹紧：只夹 x 到 0–100 的话，x=95 宽 40 的分区会画到红线外面，
      // 而面积却是按 40 宽算的，图纸和数字对不上。
      x: clamp(z.x as number, 0, 100 - w),
      y: clamp(z.y as number, 0, 100 - h),
      w,
      h,
      // 面积是派生量：有真实 polygon 时按多边形面积重算，否则按矩形占基地比例重算。
      area: computedArea,
    } as Zone;
  });
}

/**
 * 对比用户提交的分区与归一化后的结果，把越界夹紧逐条记下来。
 * 只报告真正被改过的字段；四舍五入与面积派生的差异不算。
 */
export function zoneAdjustments(input: unknown, normalized: readonly Zone[]): ClampAdjustment[] {
  const adjustments: ClampAdjustment[] = [];
  const rows = (Array.isArray(input) ? input : []).filter(
    (z): z is Record<string, unknown> => Boolean(z) && typeof z === 'object' && !Array.isArray(z),
  );
  rows.forEach((z, i) => {
    const applied = normalized[i];
    if (!applied) return;
    const report = (field: string, requested: number, value: number, reason: string) =>
      recordAdjustment(adjustments, {
        target: applied.id,
        field,
        requested,
        applied: value,
        reason,
      });

    const rawW = Number(z.w);
    if (Number.isFinite(rawW) && !nearlyEqual(rawW, applied.w)) {
      report('w', rawW, applied.w, rawW < 1 ? '分区宽度不能小于 1（基地百分比）' : '分区宽度不能大于 100（基地百分比）');
    }
    const rawH = Number(z.h);
    if (Number.isFinite(rawH) && !nearlyEqual(rawH, applied.h)) {
      report('h', rawH, applied.h, rawH < 1 ? '分区进深不能小于 1（基地百分比）' : '分区进深不能大于 100（基地百分比）');
    }
    const rawX = Number(z.x);
    if (Number.isFinite(rawX) && !nearlyEqual(rawX, applied.x)) {
      report('x', rawX, applied.x, '分区位置需让整块留在基地红线内');
    }
    const rawY = Number(z.y);
    if (Number.isFinite(rawY) && !nearlyEqual(rawY, applied.y)) {
      report('y', rawY, applied.y, '分区位置需让整块留在基地红线内');
    }
    const rawFloors = Number(z.floors);
    if (Number.isFinite(rawFloors) && !nearlyEqual(rawFloors, applied.floors)) {
      report('floors', rawFloors, applied.floors, '层数需在 0–30 之间');
    }
    const rawLabel = String(z.label || z.name || '未命名');
    if (rawLabel.length > 30) report('label', rawLabel.length, applied.label.length, '分区名称最长 30 字');
    const rawNote = String(z.note || '');
    if (rawNote.length > 200) report('note', rawNote.length, String(applied.note ?? '').length, '备注最长 200 字');
  });
  return adjustments;
}

/**
 * 旧版手工分区的坐标是示意值（越界、重叠、不铺满），新版算法生成的才铺满。
 * 读出来时判一下，让界面与导出能区分「旧示意图」与「新生成的分区」。
 */
export function zoneFillNote(zones: readonly Zone[] = [], area = 0): string {
  if (!area || !zones.length) return '';
  const sum = zones.reduce((s, z) => s + (Number(z.area) || 0), 0);
  const ratio = sum / area;
  if (ratio > 0.95 && ratio < 1.05) return '';
  const overlaps: string[] = [];
  for (let i = 0; i < zones.length; i += 1) {
    for (let j = i + 1; j < zones.length; j += 1) {
      const a = zones[i]!;
      const b = zones[j]!;
      if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) {
        overlaps.push(`${a.label}×${b.label}`);
      }
    }
  }
  return (
    `旧版手工分区的坐标为示意值：面积合计 ${Math.round(sum)} m² ≈ 基地的 ${Math.round(ratio * 100)}%` +
    (overlaps.length ? `，且有 ${overlaps.length} 处重叠（${overlaps.slice(0, 3).join('、')}）` : '') +
    '；新版算法生成的会铺满且不重叠，建议重新生成一版。'
  );
}