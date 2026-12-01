// 案例域：抓取或手录的参考项目，含正文、图片与两维分类。
import { z } from 'zod';
import { IdSchema, IsoTimeSchema } from './common.js';
import { SHAPE_DIM_KEYS, FUNCTION_DIM_KEYS, IMAGE_GROUP_KEYS } from './enums.js';

/** 案例：两维分类（外形结构 × 功能组织）只能取枚举里的标签或「待定」。 */
export const CaseSchema = z.object({
  id: IdSchema,
  project_id: IdSchema,
  url: z.string().max(2000).default(''),
  title: z.string().min(1).max(200),
  source: z.string().max(200).default(''),
  content: z.string().max(200000).default(''),
  external_meta: z.record(z.string(), z.unknown()).default({}),
  tags: z.array(z.string()).default([]),
  category_shape: z.string().max(20).default(''),
  category_function: z.string().max(20).default(''),
  note: z.string().max(2000).default(''),
  fetched_at: IsoTimeSchema.nullable().default(null),
  sort: z.number().int().default(0),
  created_at: IsoTimeSchema,
});

export type Case = z.infer<typeof CaseSchema>;

export const CreateCaseSchema = z.object({
  title: z.string().trim().min(1).max(200),
  url: z.string().max(2000).default(''),
  content: z.string().max(200000).default(''),
  note: z.string().max(2000).default(''),
  classify: z.boolean().default(true),
});

export type CreateCaseInput = z.infer<typeof CreateCaseSchema>;

export const UpdateCaseSchema = z.object({
  title: z.string().max(200).optional(),
  content: z.string().max(200000).optional(),
  note: z.string().max(2000).optional(),
  tags: z.array(z.string()).optional(),
  category_shape: z.string().max(20).optional(),
  category_function: z.string().max(20).optional(),
});

export type UpdateCaseInput = z.infer<typeof UpdateCaseSchema>;

/** 分类结果：via 说明是 AI 判的还是关键词猜的，不许混着说。 */
export const ClassificationSchema = z.object({
  shape: z.string(),
  function: z.string(),
  confidence: z.number().min(0).max(1).nullable(),
  via: z.enum(['heuristic', 'ai']),
  reason: z.string().optional(),
});

export type Classification = z.infer<typeof ClassificationSchema>;

export const SHAPE_KEYS = SHAPE_DIM_KEYS;
export const FUNCTION_KEYS = FUNCTION_DIM_KEYS;

/** 图片：抓取时进库，本地缓存后 status 从 remote 变 cached。 */
export const CaseImageSchema = z.object({
  id: IdSchema,
  case_id: IdSchema.nullable(),
  project_id: IdSchema.nullable(),
  url: z.string().max(4000),
  file: z.string().max(1000).default(''),
  fingerprint: z.string().max(64).default(''),
  alt: z.string().max(500).default(''),
  context: z.string().max(2000).default(''),
  auto_tags: z.array(z.string()).default([]),
  group_type: z.enum(IMAGE_GROUP_KEYS),
  group_source: z.enum(['auto', 'manual']).default('auto'),
  group_reason: z.string().max(200).default(''),
  sort: z.number().int().default(0),
  width: z.number().int().nonnegative().default(0),
  height: z.number().int().nonnegative().default(0),
  status: z.enum(['remote', 'cached', 'missing']).default('remote'),
  cache_path: z.string().max(1000).default(''),
  mime: z.string().max(80).default(''),
  bytes: z.number().int().nonnegative().default(0),
  created_at: IsoTimeSchema,
});

export type CaseImage = z.infer<typeof CaseImageSchema>;

export const UpdateImageSchema = z.object({
  group_type: z.enum(IMAGE_GROUP_KEYS).optional(),
  alt: z.string().max(500).optional(),
  sort: z.number().int().optional(),
});

export type UpdateImageInput = z.infer<typeof UpdateImageSchema>;

/** 辩论：四维正反 + 收敛结论 + 置信度。 */
export const DebateRoundSchema = z.object({
  dimension: z.string().max(20),
  pro: z.string().max(4000),
  con: z.string().max(4000),
  stance: z.enum(['support', 'oppose', 'neutral']),
  weight: z.number().min(0).max(5),
  offline: z.boolean().optional(),
});

export type DebateRound = z.infer<typeof DebateRoundSchema>;

export const DebateSchema = z.object({
  id: IdSchema,
  project_id: IdSchema,
  case_ids: z.array(IdSchema).default([]),
  direction: z.string().max(1000),
  rounds: z.array(DebateRoundSchema).default([]),
  resolution: z.string().max(4000).default(''),
  confidence: z.number().min(0).max(1).default(0),
  model: z.string().max(80).default(''),
  created_at: IsoTimeSchema,
});

export type Debate = z.infer<typeof DebateSchema>;

export const CreateDebateSchema = z.object({
  direction: z.string().trim().min(1).max(1000),
  caseIds: z.array(IdSchema).max(20).default([]),
});

export type CreateDebateInput = z.infer<typeof CreateDebateSchema>;
