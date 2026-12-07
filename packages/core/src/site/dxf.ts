// ASCII DXF 的确定性解析：先取单位、图层、实体与坏文件诊断，再谈配准。
//
// 边界：
// - 只解析 ASCII DXF 的 ENTITIES/TABLES/HEADER 段，不展开 INSERT 块，
//   不做 SPLINE/ELLIPSE/HATCH 的曲面近似；这些会进入 warnings 和 counts，
//   由 UI 明确告诉用户，而不是悄悄画错。
// - 实体坐标保留源图单位与源坐标。单位换算放在图层 transform.scale，
//   这样 S2 的等高线高程、平面图的真实尺寸都不会因为“先缩放到画布”被破坏。
// - 纯函数、无 DOM；上传解析和渲染在 web，核心算法可单测。
import type { Bounds, XY } from './geometry.js';
import { MAX_LAYER_VECTOR_POINTS } from '../schemas/site.js';
import type {
  SiteVectorEntity,
  SiteVectorLayer,
  SiteVectorSource,
} from '../schemas/site.js';

const MAX_PAIRS = 2_000_000;
const MAX_ENTITIES = 50_000;
const MAX_VERTICES = 10_000;
const MAX_ARC_STEPS = 256;
const EPS = 1e-9;

/** 常见 ACI 索引的 UI 近似色；不是 CAD 真彩色，只为让图层可辨认。 */
const ACI_COLORS: Record<number, string> = {
  1: '#dc2626',
  2: '#d97706',
  3: '#16a34a',
  4: '#0891b2',
  5: '#2563eb',
  6: '#c026d3',
  7: '#334155',
  8: '#64748b',
  9: '#94a3b8',
  250: '#1e293b',
  251: '#334155',
  252: '#475569',
  253: '#64748b',
  254: '#94a3b8',
  255: '#cbd5e1',
};

export function dxfAciToHex(color: number): string {
  return ACI_COLORS[Math.abs(Math.trunc(color))] ?? '#64748b';
}

export interface DxfParseOptions {
  maxEntities?: number;
  maxVertices?: number;
  maxTotalPoints?: number;
}

export interface DxfParseResult {
  units: string;
  unitScale: number;
  layers: SiteVectorLayer[];
  entities: SiteVectorEntity[];
  source: SiteVectorSource;
  bounds: Bounds;
}

export class DxfParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DxfParseError';
  }
}

interface DxfPair {
  code: number;
  value: string;
}

interface DxfRecord {
  type: string;
  pairs: DxfPair[];
}

const UNIT_BY_CODE: Record<number, { name: string; scale: number }> = {
  1: { name: 'inch', scale: 0.0254 },
  2: { name: 'ft', scale: 0.3048 },
  3: { name: 'mile', scale: 1609.344 },
  4: { name: 'mm', scale: 0.001 },
  5: { name: 'cm', scale: 0.01 },
  6: { name: 'm', scale: 1 },
  7: { name: 'km', scale: 1000 },
  8: { name: 'microinch', scale: 2.54e-8 },
  9: { name: 'mil', scale: 2.54e-5 },
  10: { name: 'yard', scale: 0.9144 },
  11: { name: 'angstrom', scale: 1e-10 },
  12: { name: 'nm', scale: 1e-9 },
  13: { name: 'micron', scale: 1e-6 },
  14: { name: 'dm', scale: 0.1 },
  15: { name: 'dam', scale: 10 },
  16: { name: 'hm', scale: 100 },
  17: { name: 'gm', scale: 1e9 },
  18: { name: 'au', scale: 1.495978707e11 },
  19: { name: 'ly', scale: 9.4607e15 },
  20: { name: 'pc', scale: 3.0857e16 },
};

/** DXF 关键字的大小写不敏感；只做 ASCII 折返，不引入 locale。 */
function key(value: string): string {
  return value.trim().toUpperCase();
}

function finite(value: string | undefined): number | null {
  if (value === undefined) return null;
  const raw = value.trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function firstNumber(record: DxfRecord, code: number): number | null {
  for (const pair of record.pairs) if (pair.code === code) return finite(pair.value);
  return null;
}

function firstText(record: DxfRecord, code: number): string | null {
  for (const pair of record.pairs) if (pair.code === code) return pair.value.trim();
  return null;
}

/**
 * 把 code/value 两行一对的 DXF 拆成 pair 列表。
 * 空行跳过；非整数 code 直接判坏文件，不“猜一个”。
 */
function tokenize(text: string): DxfPair[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (clean.includes('\u0000')) throw new DxfParseError('DXF 含 NUL 字符，不是合法的 ASCII DXF');
  const lines = clean.split('\n');
  const pairs: DxfPair[] = [];
  let i = 0;
  while (i < lines.length) {
    const codeLine = lines[i]!.trim();
    if (!codeLine) {
      i += 1;
      continue;
    }
    const code = Number(codeLine);
    if (!Number.isInteger(code) || code < 0 || code > 1071) {
      throw new DxfParseError(`DXF 第 ${i + 1} 行不是组码：${codeLine.slice(0, 40)}`);
    }
    const value = lines[i + 1] ?? '';
    pairs.push({ code, value: value.replace(/\r$/, '').trim() });
    if (pairs.length > MAX_PAIRS) throw new DxfParseError('DXF 组码过多，拒绝继续解析');
    i += 2;
  }
  if (pairs.length < 4) throw new DxfParseError('DXF 内容不完整');
  return pairs;
}

/** 按 SECTION 切段，保留每段的原始 pair。 */
function splitSections(pairs: DxfPair[]): Map<string, DxfPair[]> {
  const sections = new Map<string, DxfPair[]>();
  let current: DxfPair[] | null = null;
  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i]!;
    if (pair.code === 0 && key(pair.value) === 'SECTION') {
      const name = pairs[i + 1];
      if (name?.code === 2) {
        current = [];
        sections.set(key(name.value), current);
        i += 1;
      }
      continue;
    }
    if (pair.code === 0 && key(pair.value) === 'ENDSEC') {
      current = null;
      continue;
    }
    if (current) current.push(pair);
  }
  return sections;
}

/** 把段里的 code 0 记录拆开；LAYER / LINE / VERTEX 都靠这个。 */
function splitRecords(pairs: DxfPair[]): DxfRecord[] {
  const records: DxfRecord[] = [];
  let current: DxfRecord | null = null;
  for (const pair of pairs) {
    if (pair.code === 0) {
      if (current) records.push(current);
      current = { type: key(pair.value), pairs: [] };
    } else if (current) {
      current.pairs.push(pair);
    }
  }
  if (current) records.push(current);
  return records;
}

function headerUnit(header: DxfPair[]): { code: number; measurement: number } {
  let code = 0;
  let measurement = 0;
  for (let i = 0; i < header.length; i += 1) {
    const pair = header[i]!;
    if (pair.code !== 9) continue;
    const variable = key(pair.value);
    const next = header[i + 1];
    if (variable === '$INSUNITS' && next?.code === 70) {
      const value = finite(next.value);
      if (value !== null) code = Math.trunc(value);
    }
    if (variable === '$MEASUREMENT' && next?.code === 70) {
      const value = finite(next.value);
      if (value !== null) measurement = Math.trunc(value);
    }
  }
  return { code, measurement };
}

function layerFromRecord(record: DxfRecord): SiteVectorLayer | null {
  const name = firstText(record, 2);
  if (!name) return null;
  const rawColor = firstNumber(record, 62) ?? 7;
  const flags = firstNumber(record, 70) ?? 0;
  return {
    name,
    color: Math.trunc(rawColor),
    // 负颜色表示关闭；flags 第 1 位表示冻结。冻结层和关闭层都不显示，
    // 否则用户会在底图上看到一张自己关掉过的图。
    visible: rawColor >= 0 && (flags & 1) === 0,
    entityCount: 0,
    bounds: null,
  };
}

function lineEntity(record: DxfRecord): SiteVectorEntity | null {
  const x1 = firstNumber(record, 10);
  const y1 = firstNumber(record, 20);
  const x2 = firstNumber(record, 11);
  const y2 = firstNumber(record, 21);
  if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
  const z1 = firstNumber(record, 30);
  const z2 = firstNumber(record, 31);
  return {
    type: 'line',
    layer: firstText(record, 8) || '0',
    points: [{ x: x1, y: y1 }, { x: x2, y: y2 }],
    closed: false,
    elevation: z1 !== null && z2 !== null && Math.abs(z1 - z2) < EPS ? z1 : null,
  };
}

/**
 * LWPOLYLINE 的 10/20 是重复组，42 是上一个顶点的 bulge。
 * 这里先收集顶点，再把 bulge 展成折线；不让圆弧在渲染时才临时猜。
 */
function lwPolylineEntity(record: DxfRecord, maxVertices: number): SiteVectorEntity | null {
  const points: XY[] = [];
  const bulges: number[] = [];
  let current: { x: number; y: number } | null = null;
  for (const pair of record.pairs) {
    if (pair.code === 10) {
      const x = finite(pair.value);
      if (x === null) continue;
      current = { x, y: 0 };
      points.push(current);
      bulges.push(0);
    } else if (pair.code === 20 && current) {
      const y = finite(pair.value);
      if (y !== null) current.y = y;
    } else if (pair.code === 42 && bulges.length) {
      const bulge = finite(pair.value);
      if (bulge !== null) bulges[bulges.length - 1] = bulge;
    }
  }
  if (points.length < 2) return null;
  const flags = firstNumber(record, 70) ?? 0;
  const closed = (flags & 1) === 1;
  const expanded = expandBulges(points, bulges, maxVertices, closed);
  if (!expanded) return null;
  return {
    type: 'polyline',
    layer: firstText(record, 8) || '0',
    points: expanded,
    closed,
    elevation: firstNumber(record, 38),
  };
}

/** 老式 POLYLINE 的 VERTEX 是独立记录，必须按 SEQEND 收口。 */
function polylineEntity(
  record: DxfRecord,
  vertices: DxfRecord[],
  maxVertices: number,
): SiteVectorEntity | null {
  const points: XY[] = [];
  const bulges: number[] = [];
  for (const vertex of vertices) {
    const x = firstNumber(vertex, 10);
    const y = firstNumber(vertex, 20);
    if (x === null || y === null) continue;
    points.push({ x, y });
    bulges.push(firstNumber(vertex, 42) ?? 0);
  }
  if (points.length < 2) return null;
  const flags = firstNumber(record, 70) ?? 0;
  const expanded = expandBulges(points, bulges, maxVertices, (flags & 1) === 1);
  if (!expanded) return null;
  return {
    type: 'polyline',
    layer: firstText(record, 8) || '0',
    points: expanded,
    closed: (flags & 1) === 1,
    elevation: firstNumber(record, 30),
  };
}

/** 一个圆/圆弧转成折线；钉死步数，避免超大半径把点数打爆。 */
function circleEntity(record: DxfRecord, arc: boolean, maxVertices: number): SiteVectorEntity | null {
  const cx = firstNumber(record, 10);
  const cy = firstNumber(record, 20);
  const radius = firstNumber(record, 40);
  if (cx === null || cy === null || radius === null || radius <= 0) return null;
  const start = arc ? (firstNumber(record, 50) ?? 0) : 0;
  const end = arc ? (firstNumber(record, 51) ?? 360) : 360;
  const span = arc ? ((end - start + 360) % 360 || 360) : 360;
  const steps = Math.max(2, Math.min(MAX_ARC_STEPS, Math.ceil(span / 5), maxVertices - 1));
  const points: XY[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = ((start + (span * i) / steps) * Math.PI) / 180;
    points.push({ x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) });
  }
  if (span >= 359.999) {
    // 闭合圆不在末尾重复首点，closed 交给渲染。
    points.pop();
  }
  return {
    type: 'polyline',
    layer: firstText(record, 8) || '0',
    points,
    closed: span >= 359.999,
    elevation: firstNumber(record, 30),
  };
}

function pointEntity(record: DxfRecord): SiteVectorEntity | null {
  const x = firstNumber(record, 10);
  const y = firstNumber(record, 20);
  if (x === null || y === null) return null;
  return {
    type: 'point',
    layer: firstText(record, 8) || '0',
    points: [{ x, y }],
    closed: false,
    elevation: firstNumber(record, 30),
  };
}

/**
 * bulge = tan(圆弧包角/4)；正值按弦左侧鼓出。
 * 公式先在纯函数里展开，渲染只吃折线，浏览器不重复算圆弧。
 */
function expandBulges(
  points: XY[],
  bulges: number[],
  maxVertices: number,
  closed: boolean,
): XY[] | null {
  const out: XY[] = [];
  const segments = closed ? points.length : points.length - 1;
  for (let i = 0; i < segments; i += 1) {
    const start = points[i]!;
    const end = points[(i + 1) % points.length]!;
    const bulge = bulges[i] ?? 0;
    out.push({ ...start });
    if (Math.abs(bulge) > EPS && Math.hypot(end.x - start.x, end.y - start.y) > EPS) {
      const arc = arcPoints(start, end, bulge);
      for (let j = 1; j < arc.length - 1; j += 1) {
        if (out.length >= maxVertices) return null;
        out.push(arc[j]!);
      }
    }
    if (out.length > maxVertices) return null;
  }
  if (!closed) out.push({ ...points[points.length - 1]! });
  if (out.length > maxVertices) return null;
  return out;
}

function arcPoints(start: XY, end: XY, bulge: number): XY[] {
  const chord = Math.hypot(end.x - start.x, end.y - start.y);
  const theta = 4 * Math.atan(bulge);
  if (!Number.isFinite(theta) || Math.abs(theta) < EPS) return [start, end];
  const radius = Math.abs(chord / (2 * Math.sin(theta / 2)));
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const normal = { x: -(end.y - start.y) / chord, y: (end.x - start.x) / chord };
  const centerOffset = chord / 2 / Math.tan(theta / 2);
  const center = {
    x: mid.x + normal.x * centerOffset,
    y: mid.y + normal.y * centerOffset,
  };
  const startAngle = Math.atan2(start.y - center.y, start.x - center.x);
  const steps = Math.max(2, Math.min(MAX_ARC_STEPS, Math.ceil(Math.abs(theta) / (Math.PI / 32))));
  const points: XY[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = startAngle + (theta * i) / steps;
    points.push({
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    });
  }
  return points;
}

function addCount(counts: Map<string, number>, type: string): void {
  counts.set(type, (counts.get(type) ?? 0) + 1);
}

function fallbackBounds(points: XY[]): Bounds {
  if (!points.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * 对外的唯一入口。
 *
 * 返回的 entities 已经按 maxVertices 截断；超过上限的实体整条丢弃并警告，
 * 不返回“半个圆弧”——半个几何比没有几何更难排查。
 */
export function parseDxf(text: string, options: DxfParseOptions = {}): DxfParseResult {
  const maxEntities = Math.max(1, Math.min(MAX_ENTITIES, options.maxEntities ?? MAX_ENTITIES));
  const maxVertices = Math.max(3, Math.min(MAX_VERTICES, options.maxVertices ?? MAX_VERTICES));
  const maxTotalPoints = Math.max(
    1,
    Math.min(MAX_LAYER_VECTOR_POINTS, options.maxTotalPoints ?? MAX_LAYER_VECTOR_POINTS),
  );
  const pairs = tokenize(text);
  const sections = splitSections(pairs);
  const header = sections.get('HEADER') ?? [];
  const unit = headerUnit(header);
  const unitInfo = UNIT_BY_CODE[unit.code];
  const units = unitInfo?.name ?? 'unitless';
  const unitScale = unitInfo?.scale ?? 1;
  const warnings: string[] = [];
  const note = (message: string): void => {
    if (warnings.length < 40 && !warnings.includes(message)) warnings.push(message);
  };
  if (!unitInfo) {
    note(
      unit.code === 0
        ? 'DXF 未声明 $INSUNITS；按 1 图形单位 = 1 m 处理，导入后请核对比例。'
        : `DXF 单位代码 ${unit.code} 不认识；按 1 图形单位 = 1 m 处理，请核对比例。`,
    );
  }
  const layerRecords = splitRecords(sections.get('TABLES') ?? []).filter((r) => r.type === 'LAYER');
  const layers: SiteVectorLayer[] = [];
  for (const record of layerRecords) {
    const layer = layerFromRecord(record);
    if (layer) layers.push(layer);
  }
  const layerMap = new Map(layers.map((layer) => [layer.name, layer]));
  const layerLookup = new Map(layers.map((layer) => [layer.name.trim().toUpperCase(), layer]));

  const entityRecords = splitRecords(sections.get('ENTITIES') ?? []);
  if (!entityRecords.length) {
    note('DXF 的 ENTITIES 段为空；可能是只有图块/外部参照，当前不展开 INSERT。');
  }
  const entities: SiteVectorEntity[] = [];
  const counts = new Map<string, number>();
  const unsupported = new Set<string>();
  let truncated = 0;
  let budgetDropped = 0;
  let totalPoints = 0;
  let blocks = 0;

  const ensureLayer = (name: string): SiteVectorLayer => {
    const existing = layerMap.get(name) ?? layerLookup.get(name.trim().toUpperCase());
    if (existing) return existing;
    const created: SiteVectorLayer = {
      name,
      color: 7,
      visible: true,
      entityCount: 0,
      bounds: null,
    };
    layers.push(created);
    layerMap.set(name, created);
    layerLookup.set(name.trim().toUpperCase(), created);
    return created;
  };

  const pushEntity = (entity: SiteVectorEntity | null, type: string): void => {
    if (!entity) {
      note(`${type} 实体缺坐标或退化，已跳过。`);
      return;
    }
    if (entities.length >= maxEntities) {
      truncated += 1;
      return;
    }
    if (totalPoints + entity.points.length > maxTotalPoints) {
      budgetDropped += 1;
      return;
    }
    entities.push(entity);
    totalPoints += entity.points.length;
    addCount(counts, type);
    const layer = ensureLayer(entity.layer);
    if (layer.name !== entity.layer) entity.layer = layer.name;
    layer.entityCount += 1;
  };

  for (let i = 0; i < entityRecords.length; i += 1) {
    const record = entityRecords[i]!;
    if (record.type === 'LINE') {
      pushEntity(lineEntity(record), 'LINE');
    } else if (record.type === 'LWPOLYLINE') {
      pushEntity(lwPolylineEntity(record, maxVertices), 'LWPOLYLINE');
    } else if (record.type === 'POLYLINE') {
      const vertices: DxfRecord[] = [];
      let j = i + 1;
      while (j < entityRecords.length && entityRecords[j]!.type === 'VERTEX') {
        vertices.push(entityRecords[j]!);
        j += 1;
      }
      if (j < entityRecords.length && entityRecords[j]!.type === 'SEQEND') j += 1;
      pushEntity(polylineEntity(record, vertices, maxVertices), 'POLYLINE');
      i = j - 1;
    } else if (record.type === 'CIRCLE' || record.type === 'ARC') {
      pushEntity(circleEntity(record, record.type === 'ARC', maxVertices), record.type);
    } else if (record.type === 'POINT') {
      pushEntity(pointEntity(record), 'POINT');
    } else if (record.type === 'INSERT') {
      blocks += 1;
      addCount(counts, 'INSERT');
    } else if (record.type === 'VERTEX' || record.type === 'SEQEND') {
      // 已被 POLYLINE 收口；孤立 VERTEX 不画。
    } else if (record.type) {
      unsupported.add(record.type);
      addCount(counts, record.type);
    }
  }

  if (blocks) {
    note(`DXF 含 ${blocks} 个 INSERT 图块，当前不展开；图块内的家具/标注不会显示。`);
  }
  if (unsupported.size) {
    note(`当前不解析：${[...unsupported].slice(0, 8).join(' / ')}${unsupported.size > 8 ? ' 等' : ''}。`);
  }
  if (truncated) {
    note(`实体超过 ${maxEntities} 条，已截断 ${truncated} 条；请按图层拆分后再导入。`);
  }
  if (budgetDropped) {
    note(
      `矢量顶点总数超过 ${maxTotalPoints}，已丢弃 ${budgetDropped} 条实体；请按图层拆分后再导入。`,
    );
  }

  const allPoints = entities.flatMap((entity) => entity.points);
  const bounds = fallbackBounds(allPoints);

  // 图层级包围盒用于前端 fit：不拉完整资产也能判断当前可见 CAD 图层的范围。
  // 这里按实体逐点累加，避免再给每个图层复制一份 point 数组。
  const layerExtents = new Map<string, { minX: number; minY: number; maxX: number; maxY: number }>();
  for (const entity of entities) {
    let extent = layerExtents.get(entity.layer);
    if (!extent) {
      extent = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      layerExtents.set(entity.layer, extent);
    }
    for (const point of entity.points) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      extent.minX = Math.min(extent.minX, point.x);
      extent.minY = Math.min(extent.minY, point.y);
      extent.maxX = Math.max(extent.maxX, point.x);
      extent.maxY = Math.max(extent.maxY, point.y);
    }
  }
  return {
    units,
    unitScale,
    layers: layers.map((layer) => {
      const extent = layerExtents.get(layer.name);
      return {
        ...layer,
        bounds:
          extent && Number.isFinite(extent.minX)
            ? {
                minX: extent.minX,
                minY: extent.minY,
                maxX: extent.maxX,
                maxY: extent.maxY,
                width: extent.maxX - extent.minX,
                height: extent.maxY - extent.minY,
              }
            : null,
      };
    }),
    entities,
    source: {
      format: 'dxf',
      units,
      unitScale,
      counts: [...counts.entries()]
        .slice(0, 50)
        .map(([type, count]) => ({ type, count })),
      warnings,
    },
    bounds,
  };
}
