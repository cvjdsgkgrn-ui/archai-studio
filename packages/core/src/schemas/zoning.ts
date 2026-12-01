// 分区域：分区是「0–100 归一化矩形 + 真实基地换算」的产物。
import { z } from 'zod';
import { IdSchema, PctSchema, AreaSchema, PointSchema, IsoTimeSchema } from './common.js';
import { ZONE_KIND_KEYS } from './enums.js';

/**
 * 一块分区。
 * 关键约束（全部来自旧实现踩过的坑）：
 * - x/y 必须跟着 w/h 一起夹紧，否则 40 宽的分区会画到红线外，面积却按 40 算；
 * - area 是派生量，只要知道基地面积就按 w/h 重算，不采信传进来的值；
 * - polygon 只在概念平面里出现，丢掉它库里就只剩外接矩形。
 */
export const ZoneSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().min(1).max(30),
  kind: z.enum(ZONE_KIND_KEYS),
  // 这三个是「展示/切分用的默认值」，算法层不给，由 normalizeZones / zod parse 补。
  // 保持可选，搬迁过来的算法产出才与旧实现逐字段同形。
  weight: z.number().finite().optional(),
  floors: z.number().int().min(0).max(30).default(1),
  note: z.string().max(200).optional(),
  color: z.string().max(20).optional(),
  x: PctSchema,
  y: PctSchema,
  w: PctSchema,
  h: PctSchema,
  area: AreaSchema.default(0),
  polygon: z.array(PointSchema).min(3).optional(),
});

export type Zone = z.infer<typeof ZoneSchema>;

/** 判断某种分区是否抬得出体块：广场与绿地不行。 */
export function isBuildableZone(kind: string): boolean {
  return kind === 'volume' || kind === 'support';
}

/** 面积基准：一块分区在给定基地面积下的占地面积（㎡）。 */
export function zoneArea(w: number, h: number, siteArea: number): number {
  return (w * h) / 10000 * siteArea;
}

/** 分区方案。 */
export const ZoningSchema = z.object({
  id: IdSchema,
  project_id: IdSchema,
  name: z.string(),
  analysis: z.string(),
  zones: z.array(ZoneSchema),
  svg: z.string(),
  strategy: z.enum(['rule', 'ai', 'concept']),
  site_w: z.number().positive(),
  site_d: z.number().positive(),
  site_area: AreaSchema,
  revision: z.number().int().positive(),
  created_at: IsoTimeSchema,
  updated_at: IsoTimeSchema.nullable(),
});

export type Zoning = z.infer<typeof ZoningSchema>;

/** 生成分区的入参。site/brief 为空时由调用方回退到项目里的那一份。 */
export const CreateZoningSchema = z.object({
  site: z.string().max(20000).optional(),
  brief: z.string().max(20000).optional(),
  siteData: z.record(z.string(), z.unknown()).optional(),
  useAI: z.boolean().default(false),
  name: z.string().max(80).default(''),
});

export type CreateZoningInput = z.infer<typeof CreateZoningSchema>;

/** 改分区：允许拖动、改尺寸、改名、改层数、改类型。 */
export const UpdateZoningSchema = z.object({
  name: z.string().max(80).optional(),
  analysis: z.string().max(4000).optional(),
  zones: z.array(ZoneSchema.partial({ area: true })).optional(),
});

export type UpdateZoningInput = z.infer<typeof UpdateZoningSchema>;
