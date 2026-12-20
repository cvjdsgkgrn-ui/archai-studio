// 项目级场地：不规则的用地边界、底图图层、地形与出图范围。
//
// 关键边界：场地存米制世界坐标，不再用 width/height 代表基地。
// 旧项目的 site_data.width/depth 只在迁移时读一次，之后以 boundary 为准。
import { z } from 'zod';
import { IdSchema, IsoTimeSchema, PointSchema } from './common.js';

/** 闭合多边形至少 3 点；上限防脏数据把接口和渲染拖死。 */
const PolygonSchema = z.array(PointSchema).min(3).max(2000);

/**
 * 单个矢量底图的顶点总预算。
 *
 * 不是“实体数上限”的替代：十万条两点线也只有二十万点，但一条 1 万点的
 * 多段线加 5 万条实体就会把 JSON 和 SVG path 同时撑爆。这个总量在
 * 解析器和 API 两侧都按同一口径收口。
 */
export const MAX_LAYER_VECTOR_POINTS = 1_000_000;

/** 源坐标包围盒；与 geometry/Bounds 同形，但允许宽高为 0（单点图层）。 */
export const BoundsSchema = z.object({
  minX: z.number().finite(),
  minY: z.number().finite(),
  maxX: z.number().finite(),
  maxY: z.number().finite(),
  width: z.number().finite().min(0),
  height: z.number().finite().min(0),
});

export const SiteLayerKindSchema = z.enum(['raster', 'dxf', 'svg', 'geojson', 'csv', 'pdf']);

/**
 * 底图像素坐标 (px, py) 到场地米制坐标的相似变换：
 * world = T + scale * R(rotation) * (px, -py)。
 * rotation 按顺时针为正，和 north_angle 的约定一致。
 *
 * width/height 是源图像素尺寸，不是世界尺寸；这样同一张图放大后
 * 不需要改像素坐标，只用改 scale。calibration 保留配准时的两个源点，
 * 方便以后重新校准或在属性面板里复查。
 */
export const LayerCalibrationSchema = z.object({
  points: z.tuple([PointSchema, PointSchema]),
  distance: z.number().finite().positive().max(100000),
  bearing: z.number().finite().nullable().default(null),
});

/**
 * 矢量底图实体（DXF / 后续 SVG 共用同一套折线形状）。
 * 坐标仍保留源图单位与源坐标；由图层 transform 统一换算到场地米制世界，
 * 这样 S2 等高线可以在不破坏原始高程/单位的前提下从同一份数据里取。
 */
export const SiteVectorEntitySchema = z.object({
  type: z.enum(['line', 'polyline', 'point', 'text']),
  layer: z.string().max(160).default('0'),
  points: z.array(PointSchema).min(1).max(10000),
  closed: z.boolean().default(false),
  elevation: z.number().finite().nullable().default(null),
  /** TEXT / MTEXT 的正文与字高；非文字实体不填。 */
  text: z.string().max(2000).optional(),
  height: z.number().finite().positive().max(100000).optional(),
  rotation: z.number().finite().optional(),
});

export const SiteVectorLayerSchema = z.object({
  name: z.string().min(1).max(160),
  /** DXF ACI 颜色索引；0/256 交给渲染兜底。 */
  color: z.number().int().min(-256).max(256).default(7),
  visible: z.boolean().default(true),
  entityCount: z.number().int().min(0).max(100000).default(0),
  /** 原始源单位下的包围盒；用于不拉完整矢量也能 fit。 */
  bounds: BoundsSchema.nullable().default(null),
});

export const SiteVectorSourceSchema = z.object({
  format: z.enum(['dxf', 'svg']),
  units: z.string().max(40).default('unitless'),
  unitScale: z.number().finite().positive().max(1000000).default(1),
  counts: z
    .array(z.object({ type: z.string().max(40), count: z.number().int().min(0) }))
    .max(50)
    .default([]),
  warnings: z.array(z.string().max(500)).max(40).default([]),
});

/** 独立底图资产的响应体：源单位坐标，不烘焙图层 transform。 */
export const SiteLayerAssetSchema = z
  .object({
    version: z.literal(1),
    layerId: z.string().min(1).max(60),
    format: z.enum(['dxf', 'svg']),
    units: z.string().max(40),
    unitScale: z.number().finite().positive().max(1000000),
    bounds: BoundsSchema.nullable(),
    vectorLayers: z.array(SiteVectorLayerSchema).max(500).default([]),
    vectorSource: SiteVectorSourceSchema,
    entities: z.array(SiteVectorEntitySchema).max(50000).default([]),
  })
  .superRefine((asset, ctx) => {
    const totalPoints = asset.entities.reduce((sum, entity) => sum + entity.points.length, 0);
    if (totalPoints > MAX_LAYER_VECTOR_POINTS) {
      ctx.addIssue({
        code: 'custom',
        path: ['entities'],
        message: `资产顶点总数 ${totalPoints} 超过 ${MAX_LAYER_VECTOR_POINTS}`,
      });
    }
  });

export const SiteLayerSchema = z.object({
  id: z.string().min(1).max(60),
  kind: SiteLayerKindSchema,
  name: z.string().max(160).default(''),
  url: z.string().max(8000).default(''),
  attachmentId: z.number().int().positive().nullable().default(null),
  width: z.number().finite().positive().max(200000).default(1),
  height: z.number().finite().positive().max(200000).default(1),
  transform: z
    .object({
      scale: z.number().finite().positive().default(1),
      rotation: z.number().finite().default(0),
      tx: z.number().finite().default(0),
      ty: z.number().finite().default(0),
    })
    .default({ scale: 1, rotation: 0, tx: 0, ty: 0 }),
  opacity: z.number().min(0).max(1).default(0.6),
  visible: z.boolean().default(true),
  locked: z.boolean().default(true),
  zIndex: z.number().int().min(0).max(100).default(0),
  license: z.string().max(160).default(''),
  calibration: LayerCalibrationSchema.nullable().default(null),
  /**
   * 独立资产指针：新导入的 DXF 只存 assetId，不再把 entities 塞进 site JSON。
   * vectors 只保留给 v4 旧数据回退，首次保存/启动迁移后应清空。
   */
  assetId: z.string().min(1).max(80).nullable().default(null),
  assetRevision: z.number().int().positive().nullable().default(null),
  assetChecksum: z.string().max(64).nullable().default(null),
  entityCount: z.number().int().min(0).max(100000).default(0),
  /**
   * PDF 底图：原 PDF 与当前页的渲染图分开存。
   * 原文件用于切页/重渲染，renderAttachmentId 是当前页的 PNG；
   * pageRotation 记录 PDF 页面自带的旋转，像素已经按它渲染好，
   * 图层 transform 仍是用户配准得到的连续旋转，两者不混用。
   */
  page: z.number().int().min(1).max(5000).default(1),
  pageCount: z.number().int().min(1).max(5000).default(1),
  pageRotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  renderAttachmentId: z.number().int().positive().nullable().default(null),
  /** DXF 等矢量底图的几何；单位仍是源图单位，见 transform/vectorSource。 */
  vectors: z.array(SiteVectorEntitySchema).max(50000).default([]),
  vectorLayers: z.array(SiteVectorLayerSchema).max(500).default([]),
  vectorSource: SiteVectorSourceSchema.nullable().default(null),
}).superRefine((layer, ctx) => {
  // 单实体有上限，但 5 万条实体各带 1 万点仍能拼出 5 亿点，
  // 既会撑爆 API body，也会让一次 pan 卡死浏览器。这里用总量兜底。
  const totalPoints = layer.vectors.reduce((sum, entity) => sum + entity.points.length, 0);
  if (totalPoints > MAX_LAYER_VECTOR_POINTS) {
    ctx.addIssue({
      code: 'custom',
      path: ['vectors'],
      message: `矢量顶点总数 ${totalPoints} 超过 ${MAX_LAYER_VECTOR_POINTS}，请按图层拆分后再导入`,
    });
  }
  if (layer.kind === 'pdf') {
    if (!layer.renderAttachmentId) {
      ctx.addIssue({
        code: 'custom',
        path: ['renderAttachmentId'],
        message: 'PDF 底图缺当前页渲染附件',
      });
    }
    if (layer.page > layer.pageCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['page'],
        message: '当前页不能大于总页数',
      });
    }
    if (!layer.url) {
      ctx.addIssue({
        code: 'custom',
        path: ['url'],
        message: 'PDF 底图缺当前页图片地址',
      });
    }
  }
});

export const TerrainContourSchema = z.object({
  elevation: z.number().finite(),
  points: z.array(PointSchema).min(2).max(5000),
});

export const TerrainSchema = z.object({
  kind: z.enum(['underlay', 'contours', 'tin', 'dem']).default('underlay'),
  contours: z.array(TerrainContourSchema).max(5000).default([]),
  spotLevels: z
    .array(z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() }))
    .max(5000)
    .default([]),
  quality: z.string().max(300).default(''),
});

export const SiteSettingsSchema = z.object({
  unit: z.literal('m').default('m'),
  grid: z.number().positive().max(50).default(5),
  snap: z.boolean().default(true),
});

/** 数据库/API 返回的场地：JSON 列 hydrate 之后的对象。 */
export const ProjectSiteSchema = z.object({
  id: IdSchema,
  project_id: IdSchema,
  name: z.string().max(160),
  boundary: PolygonSchema,
  holes: z.array(PolygonSchema).max(50).default([]),
  origin: PointSchema,
  north_angle: z.number().finite(),
  crs: z.string().max(80).default(''),
  /** null = 不固定图框，按边界默认外扩；显式多边形 = 用户保存的图框。 */
  extent: PolygonSchema.nullable().default(null),
  layers: z.array(SiteLayerSchema).max(50).default([]),
  terrain: TerrainSchema.nullable().default(null),
  settings: SiteSettingsSchema,
  area: z.number().finite().min(0),
  perimeter: z.number().finite().min(0),
  revision: z.number().int().positive(),
  created_at: IsoTimeSchema,
  updated_at: IsoTimeSchema.nullable(),
});

export type ProjectSite = z.infer<typeof ProjectSiteSchema>;
export type SiteLayer = z.infer<typeof SiteLayerSchema>;
export type SiteLayerAsset = z.infer<typeof SiteLayerAssetSchema>;
export type LayerCalibration = z.infer<typeof LayerCalibrationSchema>;
export type SiteVectorEntity = z.infer<typeof SiteVectorEntitySchema>;
export type SiteVectorLayer = z.infer<typeof SiteVectorLayerSchema>;
export type SiteVectorSource = z.infer<typeof SiteVectorSourceSchema>;
export type Terrain = z.infer<typeof TerrainSchema>;

/**
 * 写接口：只接受可编辑字段。
 * 不接受 area/perimeter：这两个是几何派生量，客户端传什么都不采信。
 */
export const SitePatchSchema = z.object({
  name: z.string().max(160).optional(),
  boundary: PolygonSchema.optional(),
  holes: z.array(PolygonSchema).max(50).optional(),
  origin: PointSchema.optional(),
  north_angle: z.number().finite().optional(),
  crs: z.string().max(80).optional(),
  extent: PolygonSchema.nullable().optional(),
  layers: z.array(SiteLayerSchema).max(50).optional(),
  terrain: TerrainSchema.nullable().optional(),
  settings: SiteSettingsSchema.partial().optional(),
});

export type SitePatch = z.infer<typeof SitePatchSchema>;
