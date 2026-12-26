// 体块域：分区抬起成立的米制灰盒。
import { z } from 'zod';
import { IdSchema, MetersSchema, AreaSchema, PointSchema, IsoTimeSchema } from './common.js';
import { COMPONENT_KIND_KEYS } from './enums.js';

/** 每一层的四边收进量（米）：正数收进，负数悬挑。 */
export const InsetSchema = z.object({
  n: z.number().min(-6).max(50),
  s: z.number().min(-6).max(50),
  e: z.number().min(-6).max(50),
  w: z.number().min(-6).max(50),
});

export type Inset = z.infer<typeof InsetSchema>;

/** 屋顶形态与坡高（米）。 */
export const RoofSchema = z.object({
  type: z.enum(['flat', 'shed', 'gable', 'hip']).default('flat'),
  height: z.number().min(0.5).max(15).default(2.4),
});

export type Roof = z.infer<typeof RoofSchema>;

/**
 * 一个体块。
 * 硬约束：heights 的长度必须等于 layers，否则退台会沿用旧数组（这是旧实现修过的 bug）。
 */
export const BlockSchema = z.object({
  id: z.string().min(1).max(20),
  zone_id: z.string().max(40).default(''),
  label: z.string().min(1).max(30),
  kind: z.enum(['volume', 'support']),
  mW: MetersSchema.min(2),
  mD: MetersSchema.min(2),
  ox: MetersSchema.min(0),
  oy: MetersSchema.min(0),
  layers: z.number().int().min(1).max(40),
  floorH: MetersSchema.min(2.2).max(8),
  heights: z.array(MetersSchema.min(2.2).max(8)).min(1).max(40),
  mH: MetersSchema.min(0),
  baseElev: z.number().min(-60).max(60).default(0),
  insets: z.array(InsetSchema).max(40).default([]),
  levelId: z.string().max(12).default(''),
  slabThickness: z.number().min(0.1).max(0.6).default(0.2),
  color: z.string().max(20).default('#c3ccd4'),
  note: z.string().max(200).default(''),
  polygon: z.array(PointSchema).min(3).optional(),
  rotDeg: z.number().min(-180).max(180).optional(),
  roof: RoofSchema.optional(),
});

export type Block = z.infer<typeof BlockSchema>;

/** 标高实体：构件用 levelId 引用它，改标高整层跟着动。 */
export const LevelSchema = z.object({
  id: z.string().min(1).max(12),
  name: z.string().max(20),
  elevation: z.number(),
});

export type Level = z.infer<typeof LevelSchema>;

/** 指标：这是「数字不由 AI 编」的落点。 */
export const MassingSummarySchema = z.object({
  blocks: z.number().int().nonnegative(),
  footprint: AreaSchema,
  gfa: AreaSchema,
  gfaEnvelope: AreaSchema,
  gfaDiff: z.number(),
  far: z.number().nonnegative(),
  density: z.number().nonnegative(),
  maxHeight: z.number().nonnegative(),
});

export type MassingSummary = z.infer<typeof MassingSummarySchema>;

export const MassingSchema = z.object({
  id: IdSchema,
  project_id: IdSchema,
  zoning_id: IdSchema.nullable(),
  name: z.string(),
  blocks: z.array(BlockSchema),
  levels: z.array(LevelSchema).default([]),
  rules: z.record(z.string(), z.unknown()),
  total_floor_area: AreaSchema.default(0),
  created_at: IsoTimeSchema,
  updated_at: IsoTimeSchema.nullable(),
});

export type Massing = z.infer<typeof MassingSchema>;

/** 生成体块的入参：不给 blocks 就按分区推导。 */
export const CreateMassingSchema = z.object({
  zoningId: IdSchema.nullable().default(null),
  blocks: z.array(z.record(z.string(), z.unknown())).min(1).optional(),
  name: z.string().max(80).default(''),
  useAI: z.boolean().default(false),
});

export type CreateMassingInput = z.infer<typeof CreateMassingSchema>;

/** 改体块：只允许改这些，几何合法性由 core 的 normalizeBlocks 收口。 */
export const UpdateMassingSchema = z.object({
  name: z.string().max(80).optional(),
  blocks: z.array(BlockSchema).min(1).optional(),
  levels: z.array(LevelSchema).optional(),
});

export type UpdateMassingInput = z.infer<typeof UpdateMassingSchema>;

/** 构件类型是封闭集合（ADR-0004）：没有输入就不凭空造墙和柱。 */
export const ComponentTypeSchema = z.enum(COMPONENT_KIND_KEYS);
