// 风格域：六维语义打分。分数只是提示，不是结论。
import { z } from 'zod';
import { IdSchema, IsoTimeSchema } from './common.js';
import { STYLE_DIM_KEYS } from './enums.js';

/** 一条证据：必须能在原文里找到，模型编的句子一律丢掉。 */
export const StyleEvidenceSchema = z.object({
  source: z.string().max(60),
  kind: z.enum(['brief', 'site', 'case']),
  keyword: z.string().max(40).default(''),
  text: z.string().max(200),
});

export type StyleEvidence = z.infer<typeof StyleEvidenceSchema>;

/**
 * 一个维度的得分。
 * basis 说明分数从哪来，四档不能混：
 * - keyword：关键词命中（可复现）
 * - ai-text：AI 给了分，且证据能在原文里核对上
 * - semantic：AI 给了分但没有可核对依据——必须标注
 * - none：没有线索
 */
export const StyleDimSchema = z.object({
  key: z.enum(STYLE_DIM_KEYS),
  label: z.string().max(20),
  hits: z.array(z.string()).default([]),
  score: z.number().min(0).max(10),
  evidence: z.array(StyleEvidenceSchema).max(3).default([]),
  basis: z.enum(['keyword', 'ai-text', 'semantic', 'none']),
});

export type StyleDim = z.infer<typeof StyleDimSchema>;

export const StyleSchema = z.object({
  id: IdSchema,
  project_id: IdSchema,
  dims: z.array(StyleDimSchema),
  leading: z.array(z.string()).max(2).default([]),
  suggestion: z.string().max(600).default(''),
  mode: z.enum(['rule', 'ai']),
  created_at: IsoTimeSchema,
});

export type Style = z.infer<typeof StyleSchema>;
