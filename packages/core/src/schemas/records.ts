// 思维链、素材、备忘录、附件：四个跟随项目的小域。
import { z } from 'zod';
import { IdSchema, IsoTimeSchema } from './common.js';
import { CHAIN_KIND_KEYS, ASSET_KIND_KEYS } from './enums.js';

/** 思维链条目：追加式，seq 在项目内单调递增。 */
export const ChainEntrySchema = z.object({
  id: IdSchema,
  project_id: IdSchema,
  seq: z.number().int().positive(),
  kind: z.enum(CHAIN_KIND_KEYS),
  title: z.string().max(200).default(''),
  body: z.string().max(12000).default(''),
  ref_type: z.string().max(40).default(''),
  ref_id: z.number().int().nullable().default(null),
  created_at: IsoTimeSchema,
});

export type ChainEntry = z.infer<typeof ChainEntrySchema>;

export const AppendEntrySchema = z.object({
  kind: z.enum(CHAIN_KIND_KEYS).default('note'),
  title: z.string().max(200).default(''),
  body: z.string().max(12000).default(''),
  refType: z.string().max(40).default(''),
  refId: z.number().int().nullable().default(null),
});

export type AppendEntryInput = z.infer<typeof AppendEntrySchema>;

/** 素材：要复用的模型、图纸、参考。 */
export const AssetSchema = z.object({
  id: IdSchema,
  project_id: IdSchema,
  name: z.string().min(1).max(120),
  kind: z.enum(ASSET_KIND_KEYS),
  path: z.string().max(1000).default(''),
  url: z.string().max(1000).default(''),
  note: z.string().max(600).default(''),
  tags: z.array(z.string()).max(12).default([]),
  created_at: IsoTimeSchema,
});

export type Asset = z.infer<typeof AssetSchema>;

export const CreateAssetSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(ASSET_KIND_KEYS).default('image'),
  path: z.string().max(1000).default(''),
  url: z.string().max(1000).default(''),
  note: z.string().max(600).default(''),
  tags: z.array(z.string()).max(12).default([]),
});

export type CreateAssetInput = z.infer<typeof CreateAssetSchema>;

/** 备忘录：随手的判断与疑问，可按项目累积成上下文。 */
export const MemoSchema = z.object({
  id: IdSchema,
  project_id: IdSchema,
  role: z.enum(['user', 'ai']),
  content: z.string().min(1).max(4000),
  pinned: z.number().int().min(0).max(1).default(0),
  created_at: IsoTimeSchema,
});

export type Memo = z.infer<typeof MemoSchema>;

export const CreateMemoSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  role: z.enum(['user', 'ai']).default('user'),
  pinned: z.number().int().min(0).max(1).default(0),
});

export type CreateMemoInput = z.infer<typeof CreateMemoSchema>;

/** 附件：按原始字节落盘，不 base64。文字型附件可抽正文。 */
export const AttachmentSchema = z.object({
  id: IdSchema,
  project_id: IdSchema,
  name: z.string().min(1).max(255),
  kind: z.enum(['file', 'image', 'pdf', 'doc', 'text']),
  file: z.string().max(1000),
  size: z.number().int().nonnegative(),
  mime: z.string().max(120).default(''),
  sha256: z.string().max(64).default(''),
  note: z.string().max(600).default(''),
  created_at: IsoTimeSchema,
});

export type Attachment = z.infer<typeof AttachmentSchema>;
