// 通用基础类型与校验规则：所有域共用，改一处全站生效。
import { z } from 'zod';

/** 数据库自增主键：正整数。 */
export const IdSchema = z.number().int().positive();

/** 归一化坐标（0–100）：分区几何一律用它，不直接存米。 */
export const PctSchema = z.number().min(0).max(100);

/** 米制长度：正数，保留两位。 */
export const MetersSchema = z.number().finite();

/** 面积（㎡）：非负。 */
export const AreaSchema = z.number().finite().min(0);

/** ISO 时间戳字符串（库里存文本，不存 Date）。 */
export const IsoTimeSchema = z.string().min(10).max(40);

/** 项目名、素材名这类短标签的统一上限。 */
export const ShortNameSchema = z.string().trim().min(1).max(80);

/** 任务书、基地描述这类长文本：允许空串，但有硬上限。 */
export const LongTextSchema = z.string().max(20000);

/** JSON 列里读出来的值：库里可能是字符串，hydrate 后是对象。 */
export const JsonObjectSchema = z.record(z.string(), z.unknown());

/**
 * 从库里读 JSON 列：脏数据不抛错，退回兜底值。
 * 旧库里有 NULL、空串、半个 JSON，任何一个都不该让整个接口 500。
 */
export function parseJsonColumn<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * 数值夹紧。与旧 util.clamp 逐字节同语义：
 * 非有限值（NaN / Infinity / 空串转出来的 NaN）一律退回 min，而不是把 NaN 传下去。
 * 这条差异会让分区坐标和体块面积整体漂移，别「顺手优化」掉。
 */
export function clamp(n: number, min: number, max: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

/** 保留小数位。与旧 util.round 同语义：非数字按 0 处理，避免 === 比较出现 NaN。 */
export function round(n: number, digits = 1): number {
  const p = 10 ** digits;
  return Math.round((Number(n) || 0) * p) / p;
}

/**
 * 中文数字 1–99（「四层」「十二层」）。
 * 任务书解析与预填共用，避免两份各写一遍。
 */
export function cnNumber(text: string): number {
  const raw = String(text ?? '').trim();
  if (/^\d+$/.test(raw)) return Number(raw);
  const digits: Record<string, number> = {
    一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  };
  if (raw === '十') return 10;
  const ten = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/.exec(raw);
  if (ten) return (digits[ten[1] ?? ''] ?? 1) * 10 + (digits[ten[2] ?? ''] ?? 0);
  return digits[raw] ?? 0;
}

/** 截断并加省略号。 */
export function truncate(text: unknown, max = 4000): string {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** 归一化到 0–100 的矩形。x 自西向东、y 自北向南。 */
export const RectSchema = z.object({
  x: PctSchema,
  y: PctSchema,
  w: PctSchema,
  h: PctSchema,
});

export type Rect = z.infer<typeof RectSchema>;

/** 米制矩形（用于体块落位）。 */
export const SiteRectSchema = z.object({
  ox: MetersSchema,
  oy: MetersSchema,
  mW: MetersSchema,
  mD: MetersSchema,
});

/** 多边形的点（分区斜边用）。 */
export const PointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});
