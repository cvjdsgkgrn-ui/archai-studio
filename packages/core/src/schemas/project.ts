// 项目域：项目是全部产物的根。
import { z } from 'zod';
import { LongTextSchema, ShortNameSchema, IsoTimeSchema, IdSchema } from './common.js';

/**
 * 基地数据。存在 projects.site_data 这一列里。
 * 关键约束：宽与进深必须同时给或同时不给——只给一个会让分区按 4:3 推定，
 * 用户看不出自己哪一步把数据弄丢了。
 */
export const SiteLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  zoom: z.number().int().min(3).max(20).optional(),
  address: z.string().max(200).optional(),
  climateZone: z.string().max(60).optional(),
});
export type SiteLocation = z.infer<typeof SiteLocationSchema>;

export const SiteContextBuildingSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().max(80).default('周边建筑'),
  polygon: z
    .array(z.object({ x: z.number().finite(), y: z.number().finite() }))
    .min(3)
    .max(64),
  height: z.number().positive().max(400).default(18),
  floors: z.number().int().min(1).max(120).optional(),
  usage: z
    .enum(['residential', 'commercial', 'office', 'public', 'preserved', 'other'])
    .optional(),
});
export type SiteContextBuilding = z.infer<typeof SiteContextBuildingSchema>;

export const SiteFeatureKindSchema = z.enum([
  'viewpoint',
  'focal',
  'preserved',
  'renovatable',
]);
export type SiteFeatureKind = z.infer<typeof SiteFeatureKindSchema>;

export const SiteFeatureSchema = z.object({
  id: z.string().min(1).max(64),
  kind: SiteFeatureKindSchema,
  name: z.string().max(80),
  x: z.number().finite(),
  y: z.number().finite(),
  radius: z.number().min(0).max(500).optional(),
  azimuth: z.number().min(0).max(360).optional(),
  note: z.string().max(300).optional(),
  action: z.string().max(200).optional(),
});
export type SiteFeature = z.infer<typeof SiteFeatureSchema>;

export const SiteEnvironmentSchema = z.object({
  summerWindDeg: z.number().min(0).max(360).optional(),
  winterWindDeg: z.number().min(0).max(360).optional(),
  noiseSide: z.enum(['north', 'south', 'east', 'west', 'none']).optional(),
  notes: z.string().max(400).optional(),
});
export type SiteEnvironment = z.infer<typeof SiteEnvironmentSchema>;

export const SiteDataSchema = z
  .object({
    width: z.number().positive().optional(),
    depth: z.number().positive().optional(),
    area: z.number().positive().optional(),
    street: z.enum(['south', 'north', 'east', 'west']).optional(),
    north: z.enum(['up', 'down', 'left', 'right']).optional(),
    setbacks: z
      .object({
        north: z.number().min(0).optional(),
        south: z.number().min(0).optional(),
        east: z.number().min(0).optional(),
        west: z.number().min(0).optional(),
      })
      .optional(),
    vertical: z
      .object({
        drop: z.number().min(0).optional(),
        lowSide: z.enum(['south', 'north', 'east', 'west']).optional(),
        datum: z.enum(['low', 'high']).optional(),
        basement: z
          .object({
            floors: z.number().int().min(0).max(6).optional(),
            uses: z.array(z.string().max(20)).max(6).optional(),
          })
          .optional(),
        note: z.string().max(160).optional(),
      })
      .optional(),
    location: SiteLocationSchema.optional(),
    contextBuildings: z.array(SiteContextBuildingSchema).max(120).optional(),
    features: z.array(SiteFeatureSchema).max(120).optional(),
    environment: SiteEnvironmentSchema.optional(),
  })
  .partial()
  .default({});

export type SiteData = z.infer<typeof SiteDataSchema>;

/** 创建一个项目。名称必填，正文可为空（任务书可以后补）。 */
export const CreateProjectSchema = z.object({
  name: ShortNameSchema,
  brief: LongTextSchema.default(''),
  site: LongTextSchema.default(''),
  siteData: SiteDataSchema.optional(),
});

export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

/** 更新项目：所有字段可选，但给了就必须合法。 */
export const UpdateProjectSchema = z.object({
  name: ShortNameSchema.optional(),
  brief: LongTextSchema.optional(),
  site: LongTextSchema.optional(),
  siteData: SiteDataSchema.optional(),
  archived: z.boolean().optional(),
});

export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;

/** 项目行（hydrate 之后：site_data 是对象不是字符串）。 */
export const ProjectSchema = z.object({
  id: IdSchema,
  name: z.string(),
  brief: z.string(),
  site: z.string(),
  site_data: SiteDataSchema,
  status: z.string(),
  archived: z.number().int(),
  created_at: IsoTimeSchema,
  updated_at: IsoTimeSchema.nullable(),
  case_count: z.number().int().optional(),
  zoning_count: z.number().int().optional(),
  image_count: z.number().int().optional(),
});

export type Project = z.infer<typeof ProjectSchema>;

/** 各阶段产物计数：驱动流程条与完成口径。 */
export const ProjectCountsSchema = z.object({
  cases: z.number().int().nonnegative(),
  sites_with_boundary: z.number().int().nonnegative(),
  images: z.number().int().nonnegative(),
  debates: z.number().int().nonnegative(),
  zonings: z.number().int().nonnegative(),
  massings: z.number().int().nonnegative(),
  styles: z.number().int().nonnegative(),
  assets: z.number().int().nonnegative(),
  attachments: z.number().int().nonnegative(),
  memos: z.number().int().nonnegative(),
  chain: z.number().int().nonnegative(),
  debates_resolved: z.number().int().nonnegative(),
  zonings_filled: z.number().int().nonnegative(),
  massings_filled: z.number().int().nonnegative(),
  styles_filled: z.number().int().nonnegative(),
});

export type ProjectCounts = z.infer<typeof ProjectCountsSchema>;

/** 阶段完成布尔表：key 与 @archai/core 的 STAGE_KEYS 一一对应。 */
export const StageDoneSchema = z.record(z.string(), z.boolean());

export type StageDone = z.infer<typeof StageDoneSchema>;

/** 概览接口的返回形状。 */
export const ProjectOverviewSchema = z.object({
  project: ProjectSchema,
  counts: ProjectCountsSchema,
  stages: StageDoneSchema,
});

export type ProjectOverview = z.infer<typeof ProjectOverviewSchema>;

/**
 * 阶段完成口径：改这里等于改全站显示。
 * 与 stages.ts 里每个 stage 的 `done` 描述一一对应，改动时两边一起改。
 */
export function computeStageDone(
  project: { brief?: string | null },
  counts: ProjectCounts,
): Record<string, boolean> {
  return {
    site: counts.sites_with_boundary > 0,
    brief: Boolean(String(project.brief ?? '').trim()),
    cases: counts.cases > 0,
    debate: counts.debates_resolved > 0,
    zoning: counts.zonings_filled > 0,
    massing: counts.massings_filled > 0,
    style: counts.styles_filled > 0,
    chain: counts.chain > 0,
    assets: counts.assets > 0,
  };
}
