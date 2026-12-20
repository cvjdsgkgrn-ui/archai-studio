// SVG 矢量底图的确定性解析：零外部依赖、无 DOM，输出与 parseDxf 同形的矢量契约。
//
// 安全边界：
// - 只提取纯数值几何（line / rect / polyline / polygon / circle / ellipse / path），
//   在词法扫描前剥离 <script> / <style> / <defs> / <foreignObject> / <clipPath> / <mask> 等，
//   落盘资产只含数值坐标 JSON，绝不把原始 SVG 当作 HTML/脚本回吐。
// - 坐标统一翻成 Y 向上（与场地世界坐标和 DXF 一致），保留源图单位到 unitScale。
import type { Bounds, XY } from './geometry.js';
import { MAX_LAYER_VECTOR_POINTS } from '../schemas/site.js';
import type {
  SiteVectorEntity,
  SiteVectorLayer,
  SiteVectorSource,
} from '../schemas/site.js';

const MAX_ENTITIES = 50_000;
const MAX_VERTICES = 10_000;
const MAX_CIRCLE_STEPS = 64;
const CUBIC_STEPS = 16;
const QUAD_STEPS = 12;
const MAX_ARC_STEPS = 64;
const EPS = 1e-9;

export interface SvgParseOptions {
  maxEntities?: number;
  maxVertices?: number;
  maxTotalPoints?: number;
}

export interface SvgParseResult {
  units: string;
  unitScale: number;
  layers: SiteVectorLayer[];
  entities: SiteVectorEntity[];
  source: SiteVectorSource;
  bounds: Bounds;
}

export class SvgParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SvgParseError';
  }
}

/** 2D 仿射矩阵 [a, b, c, d, e, f]：x' = a*x + c*y + e, y' = b*x + d*y + f。 */
type Mat2D = readonly [number, number, number, number, number, number];
const IDENTITY: Mat2D = [1, 0, 0, 1, 0, 0];

function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat(m: Mat2D, x: number, y: number): XY {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

const PHYS_UNIT_TO_METERS: Record<string, { name: string; meters: number }> = {
  mm: { name: 'mm', meters: 0.001 },
  cm: { name: 'cm', meters: 0.01 },
  m: { name: 'm', meters: 1 },
  in: { name: 'inch', meters: 0.0254 },
  pt: { name: 'pt', meters: 0.0254 / 72 },
  pc: { name: 'pc', meters: 0.0254 / 6 },
};

function parseLength(raw: string | undefined): { value: number; unit: string } | null {
  if (!raw) return null;
  const match = raw.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([a-zA-Z%]*)$/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = (match[2] ?? '').toLowerCase();
  if (unit === '%') return null;
  return { value, unit };
}

function parseNumbers(raw: string | undefined): number[] {
  if (!raw) return [];
  const matches = raw.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
  if (!matches) return [];
  const out: number[] = [];
  for (const token of matches) {
    const n = Number(token);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function parseTransform(raw: string | undefined): Mat2D {
  if (!raw) return IDENTITY;
  let current = IDENTITY;
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    const fn = match[1]!.toLowerCase();
    const nums = parseNumbers(match[2]);
    let local: Mat2D | null = null;
    if (fn === 'matrix' && nums.length >= 6) {
      local = [nums[0]!, nums[1]!, nums[2]!, nums[3]!, nums[4]!, nums[5]!];
    } else if (fn === 'translate' && nums.length >= 1) {
      local = [1, 0, 0, 1, nums[0]!, nums[1] ?? 0];
    } else if (fn === 'scale' && nums.length >= 1) {
      const sx = nums[0]!;
      const sy = nums[1] ?? sx;
      local = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0]! * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      if (nums.length >= 3) {
        const cx = nums[1]!;
        const cy = nums[2]!;
        local = mulMat(
          mulMat([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]),
          [1, 0, 0, 1, -cx, -cy],
        );
      } else {
        local = [cos, sin, -sin, cos, 0, 0];
      }
    } else if (fn === 'skewx' && nums.length >= 1) {
      local = [1, 0, Math.tan((nums[0]! * Math.PI) / 180), 1, 0, 0];
    } else if (fn === 'skewy' && nums.length >= 1) {
      local = [1, Math.tan((nums[0]! * Math.PI) / 180), 0, 1, 0, 0];
    }
    if (local) current = mulMat(current, local);
  }
  return current;
}

/** 从 SVG 标签属性串里提取 key="value" / key='value'。 */
function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    const name = match[1]!.toLowerCase();
    attrs[name] = (match[2] ?? match[3] ?? '').trim();
  }
  return attrs;
}

function styleValue(style: string | undefined, prop: string): string | undefined {
  if (!style) return undefined;
  for (const part of style.split(';')) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    const key = part.slice(0, colon).trim().toLowerCase();
    if (key === prop) return part.slice(colon + 1).trim();
  }
  return undefined;
}

function isHidden(attrs: Record<string, string>): boolean {
  const display = (attrs.display ?? styleValue(attrs.style, 'display') ?? '').toLowerCase();
  const visibility = (attrs.visibility ?? styleValue(attrs.style, 'visibility') ?? '').toLowerCase();
  return display === 'none' || visibility === 'hidden';
}

const NAMED_ACI: Record<string, number> = {
  red: 1,
  crimson: 1,
  orange: 2,
  yellow: 2,
  gold: 2,
  green: 3,
  lime: 3,
  cyan: 4,
  teal: 4,
  aqua: 4,
  blue: 5,
  navy: 5,
  magenta: 6,
  purple: 6,
  fuchsia: 6,
  black: 7,
  gray: 8,
  grey: 8,
  silver: 9,
};

const ACI_PALETTE: ReadonlyArray<readonly [number, number, number, number]> = [
  [1, 220, 38, 38],
  [2, 217, 119, 6],
  [3, 22, 163, 74],
  [4, 8, 145, 178],
  [5, 37, 99, 235],
  [6, 192, 38, 211],
  [7, 51, 65, 85],
  [8, 100, 116, 139],
  [9, 148, 163, 184],
];

/** 把 SVG stroke 颜色粗映射到最近的 ACI 索引，方便前端复用图层色点。 */
function strokeToAci(attrs: Record<string, string>): number | null {
  const raw = (attrs.stroke ?? styleValue(attrs.style, 'stroke') ?? '').trim().toLowerCase();
  if (!raw || raw === 'none' || raw === 'transparent' || raw.startsWith('url(')) return null;
  if (NAMED_ACI[raw] !== undefined) return NAMED_ACI[raw]!;
  let r: number;
  let g: number;
  let b: number;
  const hex6 = raw.match(/^#([0-9a-f]{6})$/);
  const hex3 = raw.match(/^#([0-9a-f]{3})$/);
  const rgb = raw.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/);
  if (hex6) {
    const n = parseInt(hex6[1]!, 16);
    r = (n >> 16) & 255;
    g = (n >> 8) & 255;
    b = n & 255;
  } else if (hex3) {
    r = parseInt(hex3[1]![0]! + hex3[1]![0]!, 16);
    g = parseInt(hex3[1]![1]! + hex3[1]![1]!, 16);
    b = parseInt(hex3[1]![2]! + hex3[1]![2]!, 16);
  } else if (rgb) {
    r = Number(rgb[1]);
    g = Number(rgb[2]);
    b = Number(rgb[3]);
  } else {
    return null;
  }
  let best = 7;
  let bestDist = Infinity;
  for (const [aci, pr, pg, pb] of ACI_PALETTE) {
    const dist = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = aci;
    }
  }
  return best;
}

/** 清理注释与非几何/脚本子树；绝不执行或保留可执行内容。 */
function sanitizeSvgXml(raw: string): string {
  const clean = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (clean.includes('\u0000')) {
    throw new SvgParseError('SVG 含 NUL 字符，不是合法的文本 SVG');
  }
  const stripped = clean
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, ' ')
    .replace(/<\?[\s\S]*?\?>/g, ' ')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, ' ');

  const ignoredTags =
    'script|style|defs|clipPath|mask|foreignObject|filter|marker|pattern|symbol|linearGradient|radialGradient|title|desc|metadata';
  return stripped
    .replace(new RegExp(`<(${ignoredTags})\\b[^>]*/>`, 'gi'), ' ')
    .replace(new RegExp(`<(${ignoredTags})\\b[^>]*>[\\s\\S]*?</\\1\\s*>`, 'gi'), ' ');
}

function cubicPoints(p0: XY, p1: XY, p2: XY, p3: XY, steps: number): XY[] {
  const out: XY[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    const x =
      mt * mt * mt * p0.x +
      3 * mt * mt * t * p1.x +
      3 * mt * t * t * p2.x +
      t * t * t * p3.x;
    const y =
      mt * mt * mt * p0.y +
      3 * mt * mt * t * p1.y +
      3 * mt * t * t * p2.y +
      t * t * t * p3.y;
    out.push({ x, y });
  }
  return out;
}

function quadPoints(p0: XY, p1: XY, p2: XY, steps: number): XY[] {
  const out: XY[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
  return out;
}

/** SVG 1.1 F.6.5/F.6.6 椭圆弧端点参数化转折线。 */
function arcToPoints(
  p0: XY,
  rxRaw: number,
  ryRaw: number,
  xAxisRotDeg: number,
  largeArc: number,
  sweep: number,
  p1: XY,
): XY[] {
  let rx = Math.abs(rxRaw);
  let ry = Math.abs(ryRaw);
  if (rx < EPS || ry < EPS) return [p1];
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < EPS) return [];

  const phi = (xAxisRotDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx2 = (p0.x - p1.x) / 2;
  const dy2 = (p0.y - p1.y) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const x1p2 = x1p * x1p;
  const y1p2 = y1p * y1p;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2);
  const den = rx2 * y1p2 + ry2 * x1p2;
  if (den < EPS) return [p1];
  const factor = (largeArc === sweep ? -1 : 1) * Math.sqrt(num / den);
  const cxp = (factor * rx * y1p) / ry;
  const cyp = (-factor * ry * x1p) / rx;

  const cx = cosPhi * cxp - sinPhi * cyp + (p0.x + p1.x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (p0.y + p1.y) / 2;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const cos = Math.max(-1, Math.min(1, dot / Math.max(len, EPS)));
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    return sign * Math.acos(cos);
  };

  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;
  const theta1 = vecAngle(1, 0, ux, uy);
  let dTheta = vecAngle(ux, uy, vx, vy);
  if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweep && dTheta < 0) dTheta += Math.PI * 2;

  const steps = Math.max(2, Math.min(MAX_ARC_STEPS, Math.ceil(Math.abs(dTheta) / (Math.PI / 16))));
  const out: XY[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const angle = theta1 + (dTheta * i) / steps;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    out.push({
      x: cx + cosPhi * rx * cosA - sinPhi * ry * sinA,
      y: cy + sinPhi * rx * cosA + cosPhi * ry * sinA,
    });
  }
  return out;
}

interface PathSubpath {
  points: XY[];
  closed: boolean;
}

/** 词法读取器：支持 SVG path 紧凑数字与 A/a 的 0/1 单字符 flag。 */
class PathCursor {
  private i = 0;
  constructor(private readonly d: string) {}

  skipSep(): void {
    while (this.i < this.d.length) {
      const ch = this.d[this.i]!;
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === ',') {
        this.i += 1;
      } else {
        break;
      }
    }
  }

  eof(): boolean {
    this.skipSep();
    return this.i >= this.d.length;
  }

  peekCommand(): string | null {
    this.skipSep();
    if (this.i >= this.d.length) return null;
    const ch = this.d[this.i]!;
    return /[a-zA-Z]/.test(ch) ? ch : null;
  }

  readCommand(): string | null {
    const cmd = this.peekCommand();
    if (cmd) this.i += 1;
    return cmd;
  }

  readNumber(): number | null {
    this.skipSep();
    const slice = this.d.slice(this.i);
    const match = slice.match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
    if (!match) return null;
    this.i += match[0].length;
    const n = Number(match[0]);
    return Number.isFinite(n) ? n : null;
  }

  readFlag(): number | null {
    this.skipSep();
    if (this.i >= this.d.length) return null;
    const ch = this.d[this.i]!;
    if (ch === '0' || ch === '1') {
      this.i += 1;
      return ch === '1' ? 1 : 0;
    }
    return null;
  }
}

function parsePathData(d: string, maxVertices: number): PathSubpath[] {
  const cursor = new PathCursor(d);
  const subpaths: PathSubpath[] = [];
  let current: PathSubpath | null = null;
  let cur: XY = { x: 0, y: 0 };
  let start: XY = { x: 0, y: 0 };
  let lastCubicCtrl: XY | null = null;
  let lastQuadCtrl: XY | null = null;
  let cmd = '';

  const flush = (): void => {
    if (current && current.points.length >= 2) {
      if (current.points.length <= maxVertices) subpaths.push(current);
    }
    current = null;
  };

  const pushPoint = (pt: XY): void => {
    if (!current) current = { points: [{ ...cur }], closed: false };
    if (current.points.length <= maxVertices) current.points.push(pt);
    cur = pt;
  };

  while (!cursor.eof()) {
    const nextCmd = cursor.readCommand();
    if (nextCmd) {
      cmd = nextCmd;
    } else if (!cmd) {
      break;
    }

    const upper = cmd.toUpperCase();
    const rel = cmd !== upper;

    if (upper === 'Z') {
      if (current) {
        current.closed = true;
        flush();
      }
      cur = { ...start };
      lastCubicCtrl = null;
      lastQuadCtrl = null;
      cmd = '';
      continue;
    }

    if (upper === 'M') {
      const x = cursor.readNumber();
      const y = cursor.readNumber();
      if (x === null || y === null) break;
      flush();
      cur = rel ? { x: cur.x + x, y: cur.y + y } : { x, y };
      start = { ...cur };
      current = { points: [{ ...cur }], closed: false };
      lastCubicCtrl = null;
      lastQuadCtrl = null;
      // SVG 规范：M 后紧跟的额外坐标对按 L/l 处理。
      cmd = rel ? 'l' : 'L';
      continue;
    }

    if (upper === 'L') {
      const x = cursor.readNumber();
      const y = cursor.readNumber();
      if (x === null || y === null) break;
      pushPoint(rel ? { x: cur.x + x, y: cur.y + y } : { x, y });
      lastCubicCtrl = null;
      lastQuadCtrl = null;
      continue;
    }

    if (upper === 'H') {
      const x = cursor.readNumber();
      if (x === null) break;
      pushPoint({ x: rel ? cur.x + x : x, y: cur.y });
      lastCubicCtrl = null;
      lastQuadCtrl = null;
      continue;
    }

    if (upper === 'V') {
      const y = cursor.readNumber();
      if (y === null) break;
      pushPoint({ x: cur.x, y: rel ? cur.y + y : y });
      lastCubicCtrl = null;
      lastQuadCtrl = null;
      continue;
    }

    if (upper === 'C') {
      const x1 = cursor.readNumber();
      const y1 = cursor.readNumber();
      const x2 = cursor.readNumber();
      const y2 = cursor.readNumber();
      const x = cursor.readNumber();
      const y = cursor.readNumber();
      if (x1 === null || y1 === null || x2 === null || y2 === null || x === null || y === null) {
        break;
      }
      const p1 = rel ? { x: cur.x + x1, y: cur.y + y1 } : { x: x1, y: y1 };
      const p2 = rel ? { x: cur.x + x2, y: cur.y + y2 } : { x: x2, y: y2 };
      const p3 = rel ? { x: cur.x + x, y: cur.y + y } : { x, y };
      for (const pt of cubicPoints(cur, p1, p2, p3, CUBIC_STEPS)) pushPoint(pt);
      lastCubicCtrl = p2;
      lastQuadCtrl = null;
      continue;
    }

    if (upper === 'S') {
      const x2 = cursor.readNumber();
      const y2 = cursor.readNumber();
      const x = cursor.readNumber();
      const y = cursor.readNumber();
      if (x2 === null || y2 === null || x === null || y === null) break;
      const p1: XY = lastCubicCtrl
        ? { x: 2 * cur.x - lastCubicCtrl.x, y: 2 * cur.y - lastCubicCtrl.y }
        : { ...cur };
      const p2 = rel ? { x: cur.x + x2, y: cur.y + y2 } : { x: x2, y: y2 };
      const p3 = rel ? { x: cur.x + x, y: cur.y + y } : { x, y };
      for (const pt of cubicPoints(cur, p1, p2, p3, CUBIC_STEPS)) pushPoint(pt);
      lastCubicCtrl = p2;
      lastQuadCtrl = null;
      continue;
    }

    if (upper === 'Q') {
      const x1 = cursor.readNumber();
      const y1 = cursor.readNumber();
      const x = cursor.readNumber();
      const y = cursor.readNumber();
      if (x1 === null || y1 === null || x === null || y === null) break;
      const p1 = rel ? { x: cur.x + x1, y: cur.y + y1 } : { x: x1, y: y1 };
      const p2 = rel ? { x: cur.x + x, y: cur.y + y } : { x, y };
      for (const pt of quadPoints(cur, p1, p2, QUAD_STEPS)) pushPoint(pt);
      lastQuadCtrl = p1;
      lastCubicCtrl = null;
      continue;
    }

    if (upper === 'T') {
      const x = cursor.readNumber();
      const y = cursor.readNumber();
      if (x === null || y === null) break;
      const p1: XY = lastQuadCtrl
        ? { x: 2 * cur.x - lastQuadCtrl.x, y: 2 * cur.y - lastQuadCtrl.y }
        : { ...cur };
      const p2 = rel ? { x: cur.x + x, y: cur.y + y } : { x, y };
      for (const pt of quadPoints(cur, p1, p2, QUAD_STEPS)) pushPoint(pt);
      lastQuadCtrl = p1;
      lastCubicCtrl = null;
      continue;
    }

    if (upper === 'A') {
      const rx = cursor.readNumber();
      const ry = cursor.readNumber();
      const rot = cursor.readNumber();
      const largeArc = cursor.readFlag();
      const sweep = cursor.readFlag();
      const x = cursor.readNumber();
      const y = cursor.readNumber();
      if (
        rx === null ||
        ry === null ||
        rot === null ||
        largeArc === null ||
        sweep === null ||
        x === null ||
        y === null
      ) {
        break;
      }
      const end = rel ? { x: cur.x + x, y: cur.y + y } : { x, y };
      for (const pt of arcToPoints(cur, rx, ry, rot, largeArc, sweep, end)) pushPoint(pt);
      lastCubicCtrl = null;
      lastQuadCtrl = null;
      continue;
    }

    break;
  }

  flush();
  return subpaths;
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

interface GroupFrame {
  tag: string;
  layer: string;
  matrix: Mat2D;
  hidden: boolean;
  color: number;
}

export function parseSvg(text: string, options: SvgParseOptions = {}): SvgParseResult {
  const maxEntities = Math.max(1, Math.min(MAX_ENTITIES, options.maxEntities ?? MAX_ENTITIES));
  const maxVertices = Math.max(3, Math.min(MAX_VERTICES, options.maxVertices ?? MAX_VERTICES));
  const maxTotalPoints = Math.max(
    1,
    Math.min(MAX_LAYER_VECTOR_POINTS, options.maxTotalPoints ?? MAX_LAYER_VECTOR_POINTS),
  );

  const xml = sanitizeSvgXml(text);
  const rootMatch = xml.match(/<svg\b([^>]*)>/i);
  if (!rootMatch) {
    throw new SvgParseError('未找到 <svg> 根节点，不是合法的 SVG 文件');
  }
  const rootAttrs = parseAttrs(rootMatch[1] ?? '');
  const viewBoxNums = parseNumbers(rootAttrs.viewbox);
  const viewBox =
    viewBoxNums.length >= 4 && viewBoxNums[2]! > 0 && viewBoxNums[3]! > 0
      ? {
          minX: viewBoxNums[0]!,
          minY: viewBoxNums[1]!,
          width: viewBoxNums[2]!,
          height: viewBoxNums[3]!,
        }
      : null;

  const widthLen = parseLength(rootAttrs.width);
  const heightLen = parseLength(rootAttrs.height);
  const warnings: string[] = [];
  const note = (message: string): void => {
    if (warnings.length < 40 && !warnings.includes(message)) warnings.push(message);
  };

  let units: string;
  let unitScale: number;
  const phys = widthLen ? PHYS_UNIT_TO_METERS[widthLen.unit] : undefined;
  if (phys && widthLen) {
    units = phys.name;
    unitScale = viewBox
      ? (widthLen.value * phys.meters) / viewBox.width
      : phys.meters;
  } else {
    units = widthLen?.unit === 'px' ? 'px' : 'unitless';
    unitScale = 1;
    note('SVG 未声明物理单位；按 1 图形单位 = 1 m 处理，导入后请核对比例。');
  }

  // SVG Y 轴向下，场地世界 Y 轴向上：以 viewBox 高度或 height 做镜像翻转。
  const flipOrigin = viewBox
    ? 2 * viewBox.minY + viewBox.height
    : heightLen
      ? heightLen.value
      : 0;

  const toSitePoints = (pts: XY[], mat: Mat2D): XY[] =>
    pts.map((pt) => {
      const mapped = applyMat(mat, pt.x, pt.y);
      return { x: mapped.x, y: flipOrigin - mapped.y };
    });

  const layers: SiteVectorLayer[] = [];
  const layerMap = new Map<string, SiteVectorLayer>();
  const entities: SiteVectorEntity[] = [];
  const counts = new Map<string, number>();
  const unsupported = new Set<string>();
  let truncated = 0;
  let budgetDropped = 0;
  let totalPoints = 0;

  const ensureLayer = (name: string, color: number, visible: boolean): SiteVectorLayer => {
    const cleanName = name.slice(0, 160) || '0';
    const existing = layerMap.get(cleanName);
    if (existing) return existing;
    const created: SiteVectorLayer = {
      name: cleanName,
      color,
      visible,
      entityCount: 0,
      bounds: null,
    };
    layers.push(created);
    layerMap.set(cleanName, created);
    return created;
  };

  const pushEntity = (
    type: SiteVectorEntity['type'],
    svgTag: string,
    rawPoints: XY[],
    closed: boolean,
    mat: Mat2D,
    layerName: string,
    color: number,
    visible: boolean,
  ): void => {
    if (rawPoints.length < 2 || rawPoints.length > maxVertices) return;
    const points = toSitePoints(rawPoints, mat);
    if (points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return;
    if (entities.length >= maxEntities) {
      truncated += 1;
      return;
    }
    if (totalPoints + points.length > maxTotalPoints) {
      budgetDropped += 1;
      return;
    }
    const layer = ensureLayer(layerName, color, visible);
    entities.push({
      type,
      layer: layer.name,
      points,
      closed,
      elevation: null,
    });
    totalPoints += points.length;
    layer.entityCount += 1;
    addCount(counts, svgTag);
  };

  const stack: GroupFrame[] = [
    {
      tag: 'svg',
      layer: '0',
      matrix: IDENTITY,
      hidden: false,
      color: 7,
    },
  ];

  const tagRe = /<(\/?)([a-zA-Z][\w:.-]*)\b([^>]*?)(\/?)>/g;
  let match: RegExpExecArray | null;
  let rootSeen = false;

  while ((match = tagRe.exec(xml)) !== null) {
    const isClose = match[1] === '/';
    const tag = match[2]!.toLowerCase();
    const attrStr = match[3] ?? '';
    const selfClosing = match[4] === '/';

    if (isClose) {
      for (let idx = stack.length - 1; idx >= 1; idx -= 1) {
        if (stack[idx]!.tag === tag) {
          stack.length = idx;
          break;
        }
      }
      continue;
    }

    if (tag === 'svg' && !rootSeen) {
      rootSeen = true;
      continue;
    }

    const parent = stack[stack.length - 1]!;
    const attrs = parseAttrs(attrStr);
    const localMat = parseTransform(attrs.transform);
    const mat = mulMat(parent.matrix, localMat);
    const hidden = parent.hidden || isHidden(attrs);
    const color = strokeToAci(attrs) ?? parent.color;

    if (tag === 'g' || tag === 'svg' || tag === 'a') {
      const label = attrs['inkscape:label'] || attrs.id || parent.layer;
      if (!selfClosing) {
        stack.push({ tag, layer: label, matrix: mat, hidden, color });
      }
      continue;
    }

    const layerName = parent.layer;
    const visible = !hidden;

    if (tag === 'line') {
      const x1 = Number(attrs.x1 ?? 0);
      const y1 = Number(attrs.y1 ?? 0);
      const x2 = Number(attrs.x2 ?? 0);
      const y2 = Number(attrs.y2 ?? 0);
      if (Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(x2) && Number.isFinite(y2)) {
        pushEntity('line', 'LINE', [{ x: x1, y: y1 }, { x: x2, y: y2 }], false, mat, layerName, color, visible);
      }
    } else if (tag === 'rect') {
      const x = Number(attrs.x ?? 0);
      const y = Number(attrs.y ?? 0);
      const w = Number(attrs.width ?? 0);
      const h = Number(attrs.height ?? 0);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
        pushEntity(
          'polyline',
          'RECT',
          [
            { x, y },
            { x: x + w, y },
            { x: x + w, y: y + h },
            { x, y: y + h },
          ],
          true,
          mat,
          layerName,
          color,
          visible,
        );
      }
    } else if (tag === 'polyline' || tag === 'polygon') {
      const nums = parseNumbers(attrs.points);
      const pts: XY[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        pts.push({ x: nums[i]!, y: nums[i + 1]! });
      }
      if (pts.length >= 2) {
        pushEntity('polyline', tag.toUpperCase(), pts, tag === 'polygon', mat, layerName, color, visible);
      }
    } else if (tag === 'circle') {
      const cx = Number(attrs.cx ?? 0);
      const cy = Number(attrs.cy ?? 0);
      const r = Number(attrs.r ?? 0);
      if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(r) && r > 0) {
        const steps = Math.min(MAX_CIRCLE_STEPS, maxVertices - 1);
        const pts: XY[] = [];
        for (let i = 0; i < steps; i += 1) {
          const angle = (i * Math.PI * 2) / steps;
          pts.push({ x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
        }
        pushEntity('polyline', 'CIRCLE', pts, true, mat, layerName, color, visible);
      }
    } else if (tag === 'ellipse') {
      const cx = Number(attrs.cx ?? 0);
      const cy = Number(attrs.cy ?? 0);
      const rx = Number(attrs.rx ?? 0);
      const ry = Number(attrs.ry ?? 0);
      if (
        Number.isFinite(cx) &&
        Number.isFinite(cy) &&
        Number.isFinite(rx) &&
        Number.isFinite(ry) &&
        rx > 0 &&
        ry > 0
      ) {
        const steps = Math.min(MAX_CIRCLE_STEPS, maxVertices - 1);
        const pts: XY[] = [];
        for (let i = 0; i < steps; i += 1) {
          const angle = (i * Math.PI * 2) / steps;
          pts.push({ x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) });
        }
        pushEntity('polyline', 'ELLIPSE', pts, true, mat, layerName, color, visible);
      }
    } else if (tag === 'path' && attrs.d) {
      const subpaths = parsePathData(attrs.d, maxVertices);
      for (const sub of subpaths) {
        pushEntity('polyline', 'PATH', sub.points, sub.closed, mat, layerName, color, visible);
      }
    } else if (tag === 'use' || tag === 'image' || tag === 'text') {
      unsupported.add(tag.toUpperCase());
      addCount(counts, tag.toUpperCase());
    }
  }

  if (unsupported.size) {
    note(`当前不解析：${[...unsupported].slice(0, 8).join(' / ')}，仅提取矢量路径与基本图形。`);
  }
  if (truncated) {
    note(`实体超过 ${maxEntities} 条，已截断 ${truncated} 条；请按图层拆分后再导入。`);
  }
  if (budgetDropped) {
    note(`矢量顶点总数超过 ${maxTotalPoints}，已丢弃 ${budgetDropped} 条实体；请按图层拆分后再导入。`);
  }

  const allPoints = entities.flatMap((entity) => entity.points);
  const bounds = fallbackBounds(allPoints);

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
      format: 'svg',
      units,
      unitScale,
      counts: [...counts.entries()].slice(0, 50).map(([type, count]) => ({ type, count })),
      warnings,
    },
    bounds,
  };
}
