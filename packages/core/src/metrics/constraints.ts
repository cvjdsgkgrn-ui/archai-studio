// 分区硬约束：只把「退线」与「覆盖率」放进模型，间距与日照留给人工判断。
// 取舍理由见 docs/adr/0002-zoning-setbacks.md；约束不满足只报冲突，不悄悄挪几何。
import { round } from '../schemas/common.js';

const SIDES = ['north', 'south', 'east', 'west'] as const;
export type Side = (typeof SIDES)[number];

export interface Setbacks {
  north: number;
  south: number;
  east: number;
  west: number;
  invalid?: boolean;
}

export interface ConstraintsSite {
  width?: number;
  depth?: number;
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * 退线：site_data.setbacks 或 siteData.setback（统一退四边）都能用；单位米。
 * 退线之和超过基地尺寸时返回 { invalid: true }——报冲突，不悄悄把几何挪成 0。
 */
export function normalizeSetbacks(input: unknown, site: ConstraintsSite = {}): Setbacks | null {
  const width = num(site.width) || 0;
  const depth = num(site.depth) || 0;
  let raw: Record<string, unknown> | null;
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    raw = { ...(input as Record<string, unknown>) };
  } else if (input !== undefined && input !== null && input !== '') {
    const uniform = num(input);
    raw = { north: uniform, south: uniform, east: uniform, west: uniform };
  } else {
    return null;
  }
  const out = {} as Setbacks;
  const known = width > 0 && depth > 0;
  for (const side of SIDES) {
    const value = num(raw[side]);
    out[side] = round(known ? Math.min(value, width, depth) : value, 2);
  }
  if (known && (out.north + out.south >= depth || out.east + out.west >= width)) {
    return { ...out, invalid: true };
  }
  return out;
}

export function parseSetbacksFromText(text = ''): Setbacks | null {
  const source = String(text || '');
  // 先试分侧写法（「南侧退线 5m」），再退回统一写法（「四周退线 4m」），
  // 否则分侧的第一条会被当成统一退线，把其余三边也设成同一个数。
  const directional: Record<string, number> = {};
  const re = /(北|南|东|西)(?:侧)?退线\s*(?:约|为|：|:)?\s*(\d+(?:\.\d+)?)\s*(?:m|米)/g;
  let hit = re.exec(source);
  while (hit) {
    const key = ({ 北: 'north', 南: 'south', 东: 'east', 西: 'west' } as Record<string, string>)[hit[1]!]!;
    directional[key] = Number(hit[2]);
    hit = re.exec(source);
  }
  if (Object.keys(directional).length) {
    return normalizeSetbacks({ north: 0, south: 0, east: 0, west: 0, ...directional });
  }
  const uniform = /(?:四周|退线)\s*(?:约|为|：|:)?\s*(\d+(?:\.\d+)?)\s*(?:m|米)/i.exec(source);
  if (uniform) return normalizeSetbacks(Number(uniform[1]));
  return null;
}

export interface BuildableRect {
  x: number;
  y: number;
  w: number;
  d: number;
  area: number;
}

/** 可建边界：扣除退线后的矩形（米）。 */
export function buildableRect(site: ConstraintsSite = {}, setbacks: Setbacks | null = null): BuildableRect {
  const width = num(site.width) || 80;
  const depth = num(site.depth) || 60;
  const s = setbacks && !setbacks.invalid ? setbacks : { north: 0, south: 0, east: 0, west: 0 };
  const x0 = s.west;
  const y0 = s.north;
  const w = Math.max(0, width - s.west - s.east);
  const d = Math.max(0, depth - s.north - s.south);
  return { x: x0, y: y0, w, d, area: round(w * d, 1) };
}

export interface ConstraintCheck {
  rect: BuildableRect;
  conflicts: string[];
  ok: boolean;
}

/** 冲突检查：只报「看得见的问题」，不改几何。 */
export function checkConstraints({
  site = {},
  setbacks = null,
}: { site?: ConstraintsSite; setbacks?: Setbacks | null } = {}): ConstraintCheck {
  const conflicts: string[] = [];
  if (setbacks?.invalid) {
    conflicts.push('退线之和超过基地尺寸，可建范围为空');
  }
  const rect = buildableRect(site, setbacks);
  if (rect.w <= 0 || rect.d <= 0) {
    if (!conflicts.length) conflicts.push('退线后没有可建范围');
  } else if (rect.w < 6 || rect.d < 6) {
    conflicts.push(`退线后只剩 ${round(rect.w, 1)}×${round(rect.d, 1)} m，放不下建筑`);
  }
  return { rect, conflicts, ok: conflicts.length === 0 };
}