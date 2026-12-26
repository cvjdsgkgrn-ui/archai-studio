// 体块：把分区转成可建造的灰盒（OBJ）、轴测图、参数规则。
// 关键点：体块必须落在分区对应的平面位置上，导出到 SketchUp / Rhino 后不能叠在原点。
//
// 三条不能破的口径：
// 1. footprint = 分区边界，不含出图间距（ADR-0001）；
// 2. GFA = 各层实际轮廓累加，另附包络口径（ADR-0008）；
// 3. 标高是独立实体，构件用 levelId 引用（ADR-0005）。
import { round, clamp } from '../schemas/common.js';
import { levelsOf, summarizeLevels, outdoorGround, DEFAULT_SLAB } from './levels.js';
import { constraintHints } from '../metrics/hints.js';
import {
  toComponent,
  componentSummary,
  type BlockForComponent,
} from './components.js';
import type { StoredLevel } from './levelstore.js';
import { buildProperties, psetsSummary } from './properties.js';
import { type ClampAdjustment, nearlyEqual, recordAdjustment } from './adjustments.js';
import { polygonArea, polygonCentroid, type XY } from '../site/geometry.js';
import {
  ensureCcw,
  insetPolygon,
  normalizeBlockPolygon,
  triangulatePolygon,
} from './polygon-prism.js';

const LAYERS_BY_LABEL: readonly { kw: readonly string[]; layers: number }[] = [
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

function defaultLayers(block: { label?: string; kind?: string }): number {
  const found = LAYERS_BY_LABEL.find((item) => item.kw.some((k) => (block.label ?? '').includes(k)));
  if (found) return found.layers;
  return block.kind === 'support' ? 2 : 4;
}

export interface SiteInfo {
  width: number;
  depth: number;
  area: number;
  vertical?: Record<string, unknown> | null;
  setbacks?: { north?: number; south?: number; east?: number; west?: number } | null;
  latitude?: number;
}

export interface ZoningLike {
  site_w?: number;
  site_d?: number;
  site_area?: number;
  site_data?: { vertical?: Record<string, unknown> | null } | null;
  zones?: readonly {
    id?: string;
    label?: string;
    kind?: string;
    floors?: number;
    x: number;
    y: number;
    w: number;
    h: number;
    color?: string;
    note?: string;
    baseElev?: number;
    polygon?: readonly XY[];
  }[];
}

export function siteOf(zoning: ZoningLike): SiteInfo {
  return {
    width: Number(zoning?.site_w) || 80,
    depth: Number(zoning?.site_d) || 60,
    area:
      Number(zoning?.site_area) ||
      (Number(zoning?.site_w) || 80) * (Number(zoning?.site_d) || 60),
    vertical: zoning?.site_data?.vertical || null,
  };
}

/**
 * 体块比它的分区活得久：分区删掉之后，基地尺寸只能从生成时写进 rules.site 的那一份里取。
 * 早先这里一律回落到 80×60，结果导出的 OBJ 红线、轴测底图、规则里的容积率全部按假基地算，
 * 和屏幕上（前端读的正是 rules.site）显示的对不上。
 */
export function siteOfMassing(
  massing: { rules?: { site?: Partial<SiteInfo> } } | null,
  zoning: ZoningLike | null = null,
): SiteInfo {
  // core 不做 DB 查询：分区由调用方查好后传进来；没传就退回 rules.site 快照。
  if (zoning) return siteOf(zoning);
  const saved = massing?.rules?.site;
  const width = Number(saved?.width) || 0;
  const depth = Number(saved?.depth) || 0;
  if (width > 0 && depth > 0) {
    const area = Number(saved?.area) || width * depth;
    return {
      width,
      depth,
      area: area > 0 ? area : width * depth,
      vertical: (saved?.vertical as Record<string, unknown> | null) ?? null,
    };
  }
  return { width: 80, depth: 60, area: 4800, vertical: null };
}

export interface DerivedBlock {
  id: string;
  zone_id: string;
  label: string;
  kind: 'volume' | 'support';
  mW: number;
  mD: number;
  ox: number;
  oy: number;
  layers: number;
  floorH: number;
  baseElev: number;
  color: string;
  note: string;
  heights: number[];
  mH: number;
  polygon?: XY[];
}

export function deriveBlocks(zoning: ZoningLike): { site: SiteInfo; blocks: DerivedBlock[] } {
  const site = siteOf(zoning);
  const buildable = (zoning.zones ?? []).filter((z) => z.kind === 'volume' || z.kind === 'support');
  const blocks = buildable.map((zone, i): DerivedBlock => {
    // 体块直接落在分区边界上：早先的 6% 退让只是出图间距（便于读图），
    // 却把建筑面积砍掉约 23%，导致体块 GFA 与分区估算对不上（#13）。
    // 真正的建筑退距应作为显式输入，而不是统一乘在几何上。
    const w = (zone.w / 100) * site.width;
    const d = (zone.h / 100) * site.depth;
    const ox = (zone.x / 100) * site.width;
    const oy = (zone.y / 100) * site.depth;
    // floors 为 0 表示「按功能名查层数表」：概念平面落库时把这一步留给体块，
    // 因为层数取决于建筑类型而不是画图时的层号。
    const layers = Math.max(1, Number(zone.floors) || defaultLayers(zone));
    const baseElev = Number(zone.baseElev) || 0;
    const heights = normalizeHeights(null, layers, 3.6);
    const rawPoly =
      Array.isArray(zone.polygon) && zone.polygon.length >= 3
        ? zone.polygon.map((p) => ({
            x: (p.x / 100) * site.width,
            y: (p.y / 100) * site.depth,
          }))
        : undefined;
    const polygon = rawPoly ? normalizeBlockPolygon(rawPoly, site) : undefined;
    return {
      id: zone.id || `b${i + 1}`,
      zone_id: zone.id || '',
      label: zone.label ?? `体块 ${i + 1}`,
      kind: zone.kind === 'support' ? 'support' : 'volume',
      mW: round(w, 1),
      mD: round(d, 1),
      ox: round(ox, 1),
      oy: round(oy, 1),
      layers,
      floorH: 3.6,
      // 楼面基准标高：默认 ±0.000；地下层由调用方给负值。
      baseElev,
      color: zone.color || '#c3ccd4',
      note: zone.note || '',
      heights,
      mH: round(heights.reduce((sum, h) => sum + h, 0), 1),
      ...(polygon ? { polygon } : {}),
    };
  });
  return { site, blocks };
}

/** 每层的四边收进量（米）：正数是收进，负数是悬挑。未给时全 0，即「每层同一轮廓」。 */
export function normalizeInsets(input: unknown, layers = 1): { n: number; s: number; e: number; w: number }[] {
  const list = Array.isArray(input) ? input : [];
  const target = Math.max(1, Math.round(Number(layers) || 1));
  return Array.from({ length: target }, (_, i) => {
    const raw = (list[i] && typeof list[i] === 'object' ? list[i] : {}) as Record<string, unknown>;
    const pick = (key: string): number => round(clamp(Number(raw[key]) || 0, -6, 50), 2);
    return { n: pick('n'), s: pick('s'), e: pick('e'), w: pick('w') };
  });
}

function baseFootprintArea(block: { mW?: number; mD?: number; polygon?: readonly XY[] }): number {
  if (Array.isArray(block?.polygon) && block.polygon.length >= 3) {
    return polygonArea(block.polygon);
  }
  return (Number(block?.mW) || 0) * (Number(block?.mD) || 0);
}

/** 某层实际轮廓：首层轮廓减去该层四边收进量；带 polygon 时同步退台并按真实多边形算面积。 */
export function footprintOf(
  block: { mW?: number; mD?: number; ox?: number; oy?: number; insets?: unknown; polygon?: readonly XY[] },
  index = 0,
): { w: number; d: number; ox: number; oy: number; area: number; polygon?: XY[] } {
  const insets = Array.isArray(block?.insets) && block.insets[index]
    ? (block.insets[index] as Record<string, number>)
    : { n: 0, s: 0, e: 0, w: 0 };
  const baseW = Number(block?.mW) || 0;
  const baseD = Number(block?.mD) || 0;
  const baseOx = Number(block?.ox) || 0;
  const baseOy = Number(block?.oy) || 0;
  const w = Math.max(0.5, baseW - (Number(insets.w) || 0) - (Number(insets.e) || 0));
  const d = Math.max(0.5, baseD - (Number(insets.n) || 0) - (Number(insets.s) || 0));
  const ox = baseOx + (Number(insets.w) || 0);
  const oy = baseOy + (Number(insets.n) || 0);
  if (Array.isArray(block?.polygon) && block.polygon.length >= 3) {
    const poly = insetPolygon(
      block.polygon,
      { ox: baseOx, oy: baseOy, mW: baseW, mD: baseD },
      {
        n: Number(insets.n) || 0,
        s: Number(insets.s) || 0,
        e: Number(insets.e) || 0,
        w: Number(insets.w) || 0,
      },
    );
    return {
      w: round(w, 2),
      d: round(d, 2),
      ox: round(ox, 2),
      oy: round(oy, 2),
      area: round(polygonArea(poly), 2),
      polygon: poly,
    };
  }
  return { w: round(w, 2), d: round(d, 2), ox: round(ox, 2), oy: round(oy, 2), area: round(w * d, 2) };
}

/** GFA 两种口径：各层实际轮廓累加（默认）与首层 × 层数（旧口径，忽略退台）。 */
export function gfaOf(block: {
  mW?: number;
  mD?: number;
  layers?: number;
  insets?: unknown;
  polygon?: readonly XY[];
}): { actual: number; prism: number; diff: number; setback: boolean } {
  const floors = Math.max(1, Number(block?.layers) || 1);
  let actual = 0;
  for (let i = 0; i < floors; i += 1) actual += footprintOf(block, i).area;
  const prism = baseFootprintArea(block) * floors;
  return {
    actual: round(actual, 2),
    prism: round(prism, 2),
    diff: round(prism - actual, 2),
    setback: actual < prism - 0.01,
  };
}

/**
 * 每层高度：数组长度必须与 layers 一致才采信；不一致就按单值层高重排。
 * 约定：调用方改逐层高度时要同时给 layers = heights.length —— 否则分不清
 * 是「要 4 层渐变」还是「只改层数、旧的高度数组作废」，服务端不猜。
 */
export function normalizeHeights(input: unknown, layers = 1, floorH = 3.6): number[] {
  const list = Array.isArray(input)
    ? input.map((value) => clamp(Number(value) || floorH, 2.2, 8))
    : [];
  const uniform = clamp(Number(floorH) || 3.6, 2.2, 8);
  if (list.length && layers && list.length !== Math.round(Number(layers))) {
    return normalizeHeights(null, layers, uniform);
  }
  const target = Math.max(1, Math.round(clamp(Number(layers) || list.length || 1, 1, 40)));
  while (list.length < target) list.push(uniform);
  return list.slice(0, target).map((value) => round(value, 2));
}

/** 逐层累计标高：轴测与 OBJ 都用这一份，避免两处各算一遍。 */
export function floorsOf(block: { heights?: unknown; layers?: number; floorH?: number }): {
  index: number;
  height: number;
  bottom: number;
  top: number;
}[] {
  const heights = Array.isArray(block?.heights) && block.heights.length
    ? (block.heights as number[])
    : normalizeHeights(null, block?.layers || 1, block?.floorH || 3.6);
  let top = 0;
  return heights.map((height, index) => {
    const bottom = top;
    top = round(top + height, 2);
    return { index, height: round(height, 2), bottom, top };
  });
}
function safeObjName(label: string): string {
  return String(label || 'block').replace(/\s+/g, '_').replace(/[^\w\u4e00-\u9fa5-]/g, '') || 'block';
}

/** OBJ 文件头：两种方式共用。 */
function objHeader(site: SiteInfo, name: string, mode: string): string[] {
  const vertical = site.vertical as
    | { drop?: number; lowSide?: string; datum?: string; basement?: { floors?: number; uses?: string[] } }
    | undefined
    | null;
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

const OBJ_FACES: readonly (readonly [number, number, number, number])[] = [
  [0, 1, 2, 3], // 底面
  [4, 7, 6, 5], // 顶面
  [0, 4, 5, 1], // 南
  [1, 5, 6, 2], // 东
  [2, 6, 7, 3], // 北
  [3, 7, 4, 0], // 西
];

/** 前端可改层数/层高/占地；这里统一夹紧到合理区间，防止导出 0 高或超高层。 */
export interface NormalizeBlocksResult {
  blocks: MassingBlock[];
  adjustments: ClampAdjustment[];
}

/**
 * 归一化的「带账本」版本：除了把越界值夹回合法范围，还把每一次夹紧的
 * 原值 / 采用值 / 原因记下来，供 PATCH 响应回给前端。
 *
 * 只记录真正的越界；四舍五入（如 3.604 → 3.6）不算夹紧，避免一次保存刷出几十条噪音。
 */
export function normalizeBlocksWithAdjustments(blocks: unknown, site: SiteInfo): NormalizeBlocksResult {
  const adjustments: ClampAdjustment[] = [];
  // 读库/脏入参里可能混进 null，跳过而不是整个接口 500；写入侧由 assertBlocksInput 拦成 400。
  const rows = (Array.isArray(blocks) ? blocks : []).filter(
    (b): b is Record<string, unknown> => Boolean(b) && typeof b === 'object' && !Array.isArray(b),
  );
  const out = rows.map((b, i) => {
    const id = String(b.id || `b${i + 1}`);
    const report = (field: string, requested: unknown, applied: unknown, reason: string) =>
      recordAdjustment(adjustments, { target: id, field, requested, applied, reason });

    const rawMW = Number(b.mW);
    const wantedMW = Number.isFinite(rawMW) && rawMW !== 0 ? rawMW : 6;
    const cappedMW = clamp(wantedMW, 2, site.width);
    const mW = round(cappedMW, 1);
    if (Number.isFinite(rawMW) && rawMW !== 0 && !nearlyEqual(rawMW, cappedMW)) {
      report(
        'mW',
        rawMW,
        mW,
        rawMW < 2 ? '体块宽度不能小于 2 m' : `体块宽度不能大于基地宽度 ${site.width} m`,
      );
    }

    const rawMD = Number(b.mD);
    const wantedMD = Number.isFinite(rawMD) && rawMD !== 0 ? rawMD : 6;
    const cappedMD = clamp(wantedMD, 2, site.depth);
    const mD = round(cappedMD, 1);
    if (Number.isFinite(rawMD) && rawMD !== 0 && !nearlyEqual(rawMD, cappedMD)) {
      report(
        'mD',
        rawMD,
        mD,
        rawMD < 2 ? '体块进深不能小于 2 m' : `体块进深不能大于基地进深 ${site.depth} m`,
      );
    }

    const rawOX = Number(b.ox);
    const wantedOX = Number.isFinite(rawOX) ? rawOX : 0;
    const cappedOX = clamp(wantedOX, 0, Math.max(0, site.width - mW));
    const ox = round(cappedOX, 1);
    if (Number.isFinite(rawOX) && !nearlyEqual(rawOX, cappedOX)) {
      report('ox', rawOX, ox, rawOX < 0 ? '体块位置不能为负' : '体块宽度加位置超出了基地红线');
    }

    const rawOY = Number(b.oy);
    const wantedOY = Number.isFinite(rawOY) ? rawOY : 0;
    const cappedOY = clamp(wantedOY, 0, Math.max(0, site.depth - mD));
    const oy = round(cappedOY, 1);
    if (Number.isFinite(rawOY) && !nearlyEqual(rawOY, cappedOY)) {
      report('oy', rawOY, oy, rawOY < 0 ? '体块位置不能为负' : '体块进深加位置超出了基地红线');
    }

    const rawLayers = Number(b.layers);
    const wantedLayers = Number.isFinite(rawLayers) && rawLayers !== 0 ? Math.round(rawLayers) : 1;
    const cappedLayers = Math.round(clamp(wantedLayers, 1, 40));
    if (Number.isFinite(rawLayers) && rawLayers !== 0 && cappedLayers !== wantedLayers) {
      report('layers', rawLayers, cappedLayers, '层数需在 1–40 之间');
    }

    const rawFloorH = Number(b.floorH);
    const wantedFloorH = Number.isFinite(rawFloorH) && rawFloorH !== 0 ? rawFloorH : 3.6;
    const cappedFloorH = round(clamp(wantedFloorH, 2.2, 8), 2);
    if (Number.isFinite(rawFloorH) && rawFloorH !== 0 && !nearlyEqual(rawFloorH, cappedFloorH)) {
      report('floorH', rawFloorH, cappedFloorH, '层高需在 2.2–8 m 之间');
    }

    const heights = normalizeHeights(b.heights, Math.max(1, cappedLayers), cappedFloorH);
    const rawHeights = Array.isArray(b.heights) ? b.heights.map((v) => Number(v)) : null;
    if (rawHeights?.length) {
      const bad =
        rawHeights.length !== heights.length ||
        rawHeights.some((v, index) => !Number.isFinite(v) || !nearlyEqual(clamp(v, 2.2, 8), heights[index]!, 0.011));
      if (bad) report('heights', rawHeights, heights, '逐层高度需为 2.2–8 m，且数量与层数一致');
    }

    const rawBaseElev = Number(b.baseElev);
    const wantedBaseElev = Number.isFinite(rawBaseElev) ? rawBaseElev : 0;
    const cappedBaseElev = round(clamp(wantedBaseElev, -60, 60), 2);
    if (Number.isFinite(rawBaseElev) && !nearlyEqual(rawBaseElev, cappedBaseElev)) {
      report('baseElev', rawBaseElev, cappedBaseElev, '底标高需在 -60–60 m 之间');
    }

    // 逐层四边收进：不填就是全 0（每层同轮廓），旧数据不需要迁移。
    const insets = normalizeInsets(b.insets, heights.length);
    let insetBad = false;
    for (let floor = 0; floor < insets.length; floor += 1) {
      const raw = (Array.isArray(b.insets) ? b.insets[floor] : null) as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object') continue;
      for (const key of ['n', 's', 'e', 'w'] as const) {
        const value = Number(raw[key]);
        if (Number.isFinite(value) && !nearlyEqual(clamp(value, -6, 50), insets[floor]![key])) {
          insetBad = true;
        }
      }
    }
    if (insetBad) report('insets', b.insets, insets, '逐层退进 / 悬挑需在 -6–50 m 之间');

    const rawLabel = String(b.label || `体块 ${i + 1}`);
    const label = rawLabel.slice(0, 30);
    if (rawLabel.length > 30) report('label', rawLabel, label, '体块名称最长 30 字');

    const rawNote = String(b.note || '');
    const note = rawNote.slice(0, 200);
    if (rawNote.length > 200) report('note', rawNote, note, '备注最长 200 字');

    const polygon = normalizeBlockPolygon(b.polygon, site);
    const rawRot = Number(b.rotDeg);
    const rotDeg =
      Number.isFinite(rawRot) && Math.abs(rawRot) > 0.01
        ? round((((rawRot + 180) % 360) + 360) % 360 - 180, 1)
        : undefined;
    const rawRoof = b.roof as { type?: unknown; height?: unknown } | undefined;
    const roofType = rawRoof?.type;
    const roof =
      rawRoof && (roofType === 'flat' || roofType === 'shed' || roofType === 'gable' || roofType === 'hip')
        ? {
            type: roofType,
            height: round(clamp(Number(rawRoof.height) || 2.4, 0.5, 15), 1),
          }
        : undefined;
    return {
      id,
      zone_id: String(b.zone_id || ''),
      label,
      kind: b.kind === 'support' ? 'support' : 'volume',
      mW,
      mD,
      ox,
      oy,
      layers: heights.length,
      floorH: round(heights.reduce((sum, h) => sum + h, 0) / heights.length, 2),
      heights,
      mH: round(heights.reduce((sum, h) => sum + h, 0), 2),
      baseElev: cappedBaseElev,
      insets,
      // 保留 Level 引用：丢了它，改 Level 标高时块会被当成「没挂过」重新挂到新 Level 上。
      levelId: String(b.levelId || '').slice(0, 12),
      slabThickness: round(clamp(Number(b.slabThickness) || DEFAULT_SLAB, 0.1, 0.6), 2),
      color: String(b.color || '#c3ccd4'),
      note,
      ...(polygon ? { polygon } : {}),
      ...(rotDeg !== undefined ? { rotDeg } : {}),
      ...(roof ? { roof } : {}),
    } as MassingBlock;
  });
  return { blocks: out, adjustments };
}

export function normalizeBlocks(blocks: unknown, site: SiteInfo): MassingBlock[] {
  return normalizeBlocksWithAdjustments(blocks, site).blocks;
}

export interface MassingBlock extends DerivedBlock {
  insets?: { n: number; s: number; e: number; w: number }[];
  levelId?: string;
  slabThickness?: number;
  rotDeg?: number;
  roof?: { type: 'flat' | 'shed' | 'gable' | 'hip'; height: number };
}

/** 将任意简单多边形（含 L 形等凹多边形）沿 [y0, y1] 挤出为闭合水密棱柱，法线朝外。 */
function appendPolygonPrismObj(
  lines: string[],
  offset: number,
  poly: readonly XY[],
  y0: number,
  y1: number,
): number {
  const ccw = ensureCcw(poly);
  const n = ccw.length;
  for (const p of ccw) {
    lines.push(`v ${p.x.toFixed(2)} ${y0.toFixed(2)} ${p.y.toFixed(2)}`);
  }
  for (const p of ccw) {
    lines.push(`v ${p.x.toFixed(2)} ${y1.toFixed(2)} ${p.y.toFixed(2)}`);
  }
  const tris = triangulatePolygon(ccw);
  // 底面法线 -y（(x,z) 平面 CCW）
  for (const [a, b, c] of tris) {
    lines.push(`f ${offset + a + 1} ${offset + b + 1} ${offset + c + 1}`);
  }
  // 顶面法线 +y（反转绕向）
  for (const [a, b, c] of tris) {
    lines.push(`f ${offset + n + a + 1} ${offset + n + c + 1} ${offset + n + b + 1}`);
  }
  // 侧面四角面，外法线指向棱柱外部
  for (let i = 0; i < n; i += 1) {
    const next = (i + 1) % n;
    lines.push(`f ${offset + i + 1} ${offset + n + i + 1} ${offset + n + next + 1} ${offset + next + 1}`);
  }
  return offset + 2 * n;
}

/**
 * 逐层出块：矩形体块每层出 8 顶点 6 面；多边形体块按真实轮廓三角化顶底盖并挤出闭合棱柱。
 * 退台后各层轮廓不同，这是唯一能量出真实逐层尺寸的方式。
 */
export function buildObjPerFloor(blocks: readonly MassingBlock[], site: SiteInfo, name = 'massing'): string {
  const lines = objHeader(site, name, '逐层出块（每层按实际轮廓出 8 顶点 6 面）');
  let offset = 4;
  for (const b of blocks) {
    const floors = levelsOf(b, site);
    for (const floor of floors) {
      const fp = footprintOf(b, floor.index);
      const y0 = floor.elevation;
      const y1 = floor.top;
      const setback = fp.w < b.mW - 0.01 || fp.d < b.mD - 0.01;
      lines.push(`o ${safeObjName(b.label)}_F${floor.index + 1}${setback ? '_退台' : ''}`);
      if (fp.polygon && fp.polygon.length >= 3) {
        lines.push(
          `# 第 ${floor.index + 1} 层：多边形（${fp.polygon.length} 顶点），面积 ${fp.area.toFixed(2)} m²，层高 ${floor.height.toFixed(2)} m，楼面 ${y0.toFixed(2)} m，${floor.label}`,
        );
        offset = appendPolygonPrismObj(lines, offset, fp.polygon, y0, y1);
      } else {
        const x0 = fp.ox;
        const x1 = fp.ox + fp.w;
        const z0 = fp.oy;
        const z1 = fp.oy + fp.d;
        lines.push(
          `# 第 ${floor.index + 1} 层：${fp.w.toFixed(2)} × ${fp.d.toFixed(2)} m，层高 ${floor.height.toFixed(2)} m，楼面 ${y0.toFixed(2)} m，${floor.label}`,
        );
        for (const [x, y, z] of [
          [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
          [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
        ] as const) {
          lines.push(`v ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
        }
        for (const f of OBJ_FACES) lines.push(`f ${f.map((i) => i + offset + 1).join(' ')}`);
        offset += 8;
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}

/**
 * 整体包络：退台信息全丢，只保留「首层轮廓 + 总高」的一个闭合体。
 * 矩形体块保住 8 顶点 6 面旧约定；多边形体块按首层真实轮廓整高挤出。
 */
export function buildObjEnvelope(blocks: readonly MassingBlock[], site: SiteInfo, name = 'massing'): string {
  const lines = objHeader(site, name, '整体包络（每块 8 顶点 6 面，丢弃退台）');
  let offset = 4;
  for (const b of blocks) {
    const y0 = Number(b.baseElev) || 0;
    const h = y0 + b.mH;
    const gfa = gfaOf(b);
    lines.push(`o ${safeObjName(b.label)}`);
    if (gfa.setback) {
      lines.push(`# 注意：这块有退台，包络取首层轮廓；实际 GFA ${gfa.actual} m²，包络折算 ${gfa.prism} m²`);
    }
    if (b.polygon && b.polygon.length >= 3) {
      offset = appendPolygonPrismObj(lines, offset, b.polygon, y0, h);
    } else {
      const x0 = b.ox;
      const x1 = b.ox + b.mW;
      const z0 = b.oy;
      const z1 = b.oy + b.mD;
      for (const [x, y, z] of [
        [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
        [x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1],
      ] as const) {
        lines.push(`v ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
      }
      for (const f of OBJ_FACES) lines.push(`f ${f.map((i) => i + offset + 1).join(' ')}`);
      offset += 8;
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** 默认导出走逐层出块（GFA 口径已定为各层累加，几何必须对得上）。 */
export function buildObj(
  blocks: readonly MassingBlock[],
  site: SiteInfo,
  name = 'massing',
  mode: 'per-floor' | 'envelope' = 'per-floor',
): string {
  return mode === 'envelope'
    ? buildObjEnvelope(blocks, site, name)
    : buildObjPerFloor(blocks, site, name);
}

const ISO_COS = Math.cos(Math.PI / 6);
const ISO_SIN = 0.5;

export function projectIso(x: number, y: number, z: number): { x: number; y: number } {
  return {
    x: (x - z) * ISO_COS,
    y: (x + z) * ISO_SIN - y,
  };
}

function shade(hex: string, percent: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '#c3ccd4'));
  if (!m) return hex;
  const num = Number.parseInt(m[1]!, 16);
  const amt = Math.round(2.55 * percent);
  const r = clamp(((num >> 16) & 0xff) + amt, 0, 255);
  const g = clamp(((num >> 8) & 0xff) + amt, 0, 255);
  const b = clamp((num & 0xff) + amt, 0, 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function escapeXml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 轴测图：按沿视线的深度从远到近画（画家算法），画顶面 + 近侧两面（x1 / z1）。
 * 排序键取块的近角 (ox+oy)：近角小 = 整块更远 = 先画。换视角必须同时改排序键。
 */
export function buildAxo(blocks: readonly MassingBlock[], site: SiteInfo, name = 'massing'): string {
  const W = 960;
  const H = 620;
  const pad = 70;
  const cx = site.width / 2;
  const cz = site.depth / 2;
  const maxH = Math.max(1, ...blocks.map((b) => b.mH));
  const project = (x: number, y: number, z: number): { x: number; y: number } => {
    const p = projectIso(x - cx, y, z - cz);
    return { x: p.x, y: p.y };
  };

  // 先算包围盒，再统一缩放
  const probe: { x: number; y: number }[] = [];
  for (const b of blocks) {
    const yb = Number(b.baseElev) || 0;
    const yt = yb + b.mH;
    if (b.polygon && b.polygon.length >= 3) {
      for (const p of b.polygon) {
        probe.push(project(p.x, yb, p.y));
        probe.push(project(p.x, yt, p.y));
      }
    } else {
      for (const [x, y, z] of [
        [b.ox, yb, b.oy],
        [b.ox + b.mW, yb, b.oy],
        [b.ox, yb, b.oy + b.mD],
        [b.ox + b.mW, yb, b.oy + b.mD],
        [b.ox, yt, b.oy],
        [b.ox + b.mW, yt, b.oy],
        [b.ox, yt, b.oy + b.mD],
        [b.ox + b.mW, yt, b.oy + b.mD],
      ] as const) {
        probe.push(project(x, y, z));
      }
    }
  }
  for (const [x, z] of [
    [0, 0], [site.width, 0], [0, site.depth], [site.width, site.depth],
  ] as const) {
    probe.push(project(x, 0, z));
  }
  const minX = Math.min(...probe.map((p) => p.x));
  const maxX = Math.max(...probe.map((p) => p.x));
  const minY = Math.min(...probe.map((p) => p.y));
  const maxY = Math.max(...probe.map((p) => p.y));
  const scale = Math.min(
    (W - pad * 2) / Math.max(1, maxX - minX),
    (H - pad * 2) / Math.max(1, maxY - minY),
  );
  const toScreen = (p: { x: number; y: number }): { x: number; y: number } => ({
    x: pad + (p.x - minX) * scale + ((W - pad * 2) - (maxX - minX) * scale) / 2,
    y: pad + (p.y - minY) * scale + ((H - pad * 2) - (maxY - minY) * scale) / 2,
  });

  const ground = ([[0, 0], [site.width, 0], [site.width, site.depth], [0, site.depth]] as const)
    .map(([x, z]) => {
      const p = toScreen(project(x, 0, z));
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  // 画家算法：远→近升序。投影 sy=(x+z)*0.5-y，SVG 里 y 向下增大，
  // 所以 x+z 越大 = 屏幕上越靠下 = 越靠近观察者。排序键取块的近角 (ox+oy)。
  const order = [...blocks].sort((a, b) => a.ox + a.oy - (b.ox + b.oy));
  const parts = order
    .map((b) => {
      const yb = Number(b.baseElev) || 0;
      const h = yb + b.mH;
      const pts = (arr: readonly (readonly [number, number, number])[]): string =>
        arr
          .map(([x, y, z]) => {
            const p = toScreen(project(x, y, z));
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          })
          .join(' ');

      if (b.polygon && b.polygon.length >= 3) {
        const ccw = ensureCcw(b.polygon);
        const visibleEdges: { a: XY; b: XY; nx: number; nz: number; depth: number }[] = [];
        for (let i = 0; i < ccw.length; i += 1) {
          const p1 = ccw[i]!;
          const p2 = ccw[(i + 1) % ccw.length]!;
          const nx = p2.y - p1.y;
          const nz = -(p2.x - p1.x);
          if (nx + nz > 1e-6) {
            visibleEdges.push({
              a: p1,
              b: p2,
              nx,
              nz,
              depth: (p1.x + p2.x) / 2 + (p1.y + p2.y) / 2,
            });
          }
        }
        visibleEdges.sort((e1, e2) => e1.depth - e2.depth);
        const sidePolys = visibleEdges.map((edge) => {
          const quad = pts([
            [edge.a.x, yb, edge.a.y],
            [edge.b.x, yb, edge.b.y],
            [edge.b.x, h, edge.b.y],
            [edge.a.x, h, edge.a.y],
          ]);
          const fill = edge.nx > edge.nz ? shade(b.color, -18) : b.color;
          return `<polygon points="${quad}" fill="${fill}" stroke="#41413a" stroke-width="0.9" opacity="0.94"/>`;
        });
        const top = pts(ccw.map((p) => [p.x, h, p.y] as const));
        const floorLines: string[] = [];
        for (const floor of levelsOf(b, site).slice(0, -1)) {
          const y = floor.top;
          for (const edge of visibleEdges) {
            const s1 = toScreen(project(edge.a.x, y, edge.a.y));
            const s2 = toScreen(project(edge.b.x, y, edge.b.y));
            floorLines.push(
              `<line x1="${s1.x.toFixed(1)}" y1="${s1.y.toFixed(1)}" x2="${s2.x.toFixed(1)}" y2="${s2.y.toFixed(1)}" stroke="#5b5b52" stroke-width="0.5" opacity="0.45"/>`,
            );
          }
        }
        const center = polygonCentroid(ccw) ?? { x: b.ox + b.mW / 2, y: b.oy + b.mD / 2 };
        const anchor = toScreen(project(center.x, h + 0.4, center.y));
        const big = baseFootprintArea(b) > (site.width * site.depth) / 90;
        return `<g>
      ${sidePolys.join('\n      ')}
      <polygon points="${top}" fill="${shade(b.color, 16)}" stroke="#41413a" stroke-width="0.9"/>
      ${floorLines.join('')}
      ${big ? `<text x="${anchor.x.toFixed(1)}" y="${anchor.y.toFixed(1)}" text-anchor="middle" font-size="11" fill="#23231f" font-family="PingFang SC, sans-serif">${escapeXml(b.label)} · ${b.layers}F</text>` : ''}
    </g>`;
      }

      const x0 = b.ox;
      const x1 = b.ox + b.mW;
      const z0 = b.oy;
      const z1 = b.oy + b.mD;
      const top = pts([[x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1]]);
      // 观察者在 +x / +z 一侧，看得见的是近侧两面：x=x1 与 z=z1。
      const nearX = pts([[x1, yb, z0], [x1, yb, z1], [x1, h, z1], [x1, h, z0]]);
      const nearZ = pts([[x0, yb, z1], [x1, yb, z1], [x1, h, z1], [x0, h, z1]]);
      // 楼层线：按逐层累计标高画，层高不均匀时线间距也跟着变。
      const floorLines: string[] = [];
      for (const floor of levelsOf(b, site).slice(0, -1)) {
        const y = floor.top;
        const p1 = toScreen(project(x0, y, z0));
        const p2 = toScreen(project(x1, y, z0));
        const p3 = toScreen(project(x0, y, z1));
        floorLines.push(
          `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="#5b5b52" stroke-width="0.5" opacity="0.5"/>`,
        );
        floorLines.push(
          `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p3.x.toFixed(1)}" y2="${p3.y.toFixed(1)}" stroke="#5b5b52" stroke-width="0.5" opacity="0.35"/>`,
        );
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
    })
    .join('\n');

  const scaleBar = 10;
  // 轴测里 +x 在屏幕上被压成 cos30，10 m 的线段投影后只有 8.66 个绘图单位，
  // 比例尺长度必须按投影长度算，不能再乘一次基地尺寸（那一步会自己约掉）。
  const barPx = scaleBar * scale * ISO_COS;
  const drop = (site.vertical as { drop?: number } | null)?.drop;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="体块轴测">
  <rect width="${W}" height="${H}" fill="#f7f4ec"/>
  <text x="${pad}" y="34" font-family="Songti SC, Noto Serif CJK SC, serif" font-size="20" fill="#1f1f1b">${escapeXml(name)}</text>
  <text x="${pad}" y="54" font-family="PingFang SC, sans-serif" font-size="11" fill="#6a6a60">体块轴测 · 基地 ${round(site.width, 1)} × ${round(site.depth, 1)} m · 最高 ${round(maxH, 1)} m${drop ? ` · 高差 ${drop} m` : ''} · 单位：米</text>
  <polygon points="${ground}" fill="#e9e4d7" stroke="#b0392b" stroke-width="1" stroke-dasharray="8 4"/>
  ${parts}
  <g transform="translate(${pad},${H - 34})">
    <line x1="0" y1="0" x2="${barPx.toFixed(1)}" y2="0" stroke="#23231f" stroke-width="1.2"/>
    <text x="${(barPx / 2).toFixed(1)}" y="-6" text-anchor="middle" font-size="10" fill="#23231f">${scaleBar} m</text>
  </g>
  </svg>`;
}
export interface MassingRules {
  project: string;
  unit: string;
  site: {
    width: number;
    depth: number;
    area: number;
    vertical: Record<string, unknown> | null;
    outdoorGround: number;
  };
  summary: {
    blocks: number;
    footprint: number;
    gfa: number;
    gfaEnvelope: number;
    gfaDiff: number;
    far: number;
    density: number;
    maxHeight: number;
  };
  blocks: Record<string, unknown>[];
  heightOrder: string[];
  hints: ReturnType<typeof constraintHints>;
  components: ReturnType<typeof toComponent>[];
  componentSummary: ReturnType<typeof componentSummary>;
  levels: StoredLevel[];
  propertySets: {
    schema: string;
    units: Record<string, string>;
    summary: ReturnType<typeof psetsSummary>;
  };
  levelBasisNote: string;
  areaBasis: string;
  heightBasis: string;
  levelBasis: string;
  objBasis: string;
  tip: string;
}

export function buildRules(
  blocks: readonly MassingBlock[],
  site: SiteInfo,
  name = '',
  levels: readonly StoredLevel[] = [],
): MassingRules {
  const footprint = blocks.reduce((s, b) => s + baseFootprintArea(b), 0);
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
        return {
          index: i,
          w: fp.w,
          d: fp.d,
          area: fp.area,
          insets: (b.insets || [])[i] || { n: 0, s: 0, e: 0, w: 0 },
        };
      }),
      setback: round(b.mH * 0.1 + 1, 1),
      note: b.note || '',
      ...(b.polygon?.length ? { polygon: b.polygon } : {}),
    })),
    heightOrder: order.map((b) => b.label),
    hints: constraintHints({ site: site as never, blocks: blocks as never }),
    // 构件视角：每个体块映射成一个有类型的构件（type + 类型参数 + 实例参数 + 溯源）。
    components: blocks.map((block, index) => toComponent(block as unknown as BlockForComponent, index)),
    componentSummary: componentSummary(blocks as unknown as BlockForComponent[]),
    // 标高实体：构件引用 Level，改 Level 标高时整层跟着动。
    levels: levels.length ? [...levels] : [],
    propertySets: (() => {
      const props = buildProperties({
        blocks: blocks as unknown as BlockForComponent[],
        levels,
        site: site as unknown as Record<string, unknown>,
        projectName: name,
      });
      return { schema: props.schema, units: props.units, summary: psetsSummary(props) };
    })(),
    levelBasisNote: levels.length
      ? `构件通过 levelId 引用标高；改 Level 标高会联动所有引用它的构件（${levels.length} 个标高）`
      : '这批体块还没挂 Level，楼面标高来自各自的 baseElev',
    areaBasis:
      '体块 footprint = 分区边界，不含出图间距；GFA = 各层实际 footprint 累加（退台按每层轮廓算），另附包络口径',
    heightBasis: '层高可逐层不同；height = 各层高度之和，floorHeight 为均值',
    levelBasis:
      '楼面标高相对 ±0.000（OBJ 的 y=0）；地下/半地下按 GB 50352-2019 的「埋深 ÷ 净高」判定，室外地坪取高侧从严',
    objBasis:
      '两种导出：逐层出块（每层按实际轮廓 8 顶点 6 面，能量退台）与整体包络（每块 8 顶点 6 面，丢退台）',
    tip: [
      order.length > 1
        ? `以 ${order[0]!.label} 作为体量统领，${order.slice(1).map((b) => b.label).join('、')} 依次退让；高度落差 ${round(order[0]!.mH - order[order.length - 1]!.mH, 1)} m。`
        : `${order[0]?.label || '体块'} 为唯一体量。`,
      ...constraintHints({ site: site as never, blocks: blocks as never }).messages,
    ].join(' '),
  };
}

/** 体块的全部导出：两种 OBJ + 轴测 + 剖面可选 + 规则。 */
export function massingExports(
  massing: { name?: string; blocks: MassingBlock[]; levels?: StoredLevel[] },
  site: SiteInfo,
): {
  obj: string;
  objEnvelope: string;
  axo: string;
  rules: MassingRules;
} {
  return {
    // 两种 OBJ 都给：obj 是逐层出块（与 GFA 口径一致），objEnvelope 保住 8 点 6 面。
    obj: buildObjPerFloor(massing.blocks, site, massing.name ?? 'massing'),
    objEnvelope: buildObjEnvelope(massing.blocks, site, massing.name ?? 'massing'),
    axo: buildAxo(massing.blocks, site, massing.name ?? 'massing'),
    rules: buildRules(massing.blocks, site, massing.name ?? 'massing', massing.levels ?? []),
  };
}