// 底图矢量资产：大几何独立落盘，sites.layers 只留元数据。
//
// 资产是“源图单位 + 源坐标”的快照，不烘焙图层 transform；同一份资产可以被
// 多个 display layer 以不同比例/旋转复用。文件落 dataDir/site-assets/<project>/<asset>.json.gz。
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  SiteLayerAssetSchema,
  type SiteLayerAsset,
} from '@archai/core';
import { siteLayerAssets } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { HttpError, notFound } from '../../common/http-error.js';
import type { AppConfig } from '../../config.js';
import { gzipSync, gunzipSync } from 'node:zlib';

type Db = BetterSQLite3Database<typeof schema>;
type AssetRow = typeof siteLayerAssets.$inferSelect;

export interface SiteAssetInput {
  layerId: string;
  units: string;
  unitScale: number;
  bounds: SiteLayerAsset['bounds'];
  vectorLayers: SiteLayerAsset['vectorLayers'];
  vectorSource: SiteLayerAsset['vectorSource'];
  entities: SiteLayerAsset['entities'];
}

export interface SavedSiteAsset {
  assetId: string;
  checksum: string;
  byteSize: number;
  entityCount: number;
  pointCount: number;
  bounds: SiteLayerAsset['bounds'];
  vectorLayers: SiteLayerAsset['vectorLayers'];
}

export interface ReadSiteAsset {
  asset: SiteLayerAsset;
  checksum: string;
  byteSize: number;
}

function nowIso(): string {
  return new Date().toISOString();
}

function pointCount(entities: SiteLayerAsset['entities']): number {
  return entities.reduce((sum, entity) => sum + entity.points.length, 0);
}

export class SiteAssetService {
  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
  ) {}

  async save(projectId: number, input: SiteAssetInput): Promise<SavedSiteAsset> {
    // 校验与 API 同一份 schema：超过 1M 点、50k 实体或非法坐标在这里拒绝。
    const asset = SiteLayerAssetSchema.parse({
      version: 1,
      layerId: input.layerId,
      format: input.vectorSource.format,
      units: input.units,
      unitScale: input.unitScale,
      bounds: input.bounds,
      vectorLayers: input.vectorLayers,
      vectorSource: input.vectorSource,
      entities: input.entities,
    });
    const json = JSON.stringify(asset);
    const checksum = createHash('sha256').update(json).digest('hex');
    const compressed = gzipSync(Buffer.from(json, 'utf8'));
    const assetId = randomUUID();
    const storageKey = `site-assets/${projectId}/${assetId}.json.gz`;
    const file = this.fileFor(storageKey);
    await mkdir(path.dirname(file), { recursive: true });

    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, compressed, { mode: 0o600 });
    await rename(tmp, file);

    const count = asset.entities.length;
    const points = pointCount(asset.entities);
    try {
      this.db
        .insert(siteLayerAssets)
        .values({
          id: assetId,
          project_id: projectId,
          layer_id: asset.layerId,
          format: asset.format,
          units: asset.units,
          unit_scale: asset.unitScale,
          bounds_json: JSON.stringify(asset.bounds),
          vector_layers_json: JSON.stringify(asset.vectorLayers),
          entity_count: count,
          point_count: points,
          byte_size: compressed.length,
          checksum,
          storage_key: storageKey,
          created_at: nowIso(),
        })
        .run();
    } catch (error) {
      // 数据库失败时不能留下一个前端永远读不到的孤文件。
      await unlink(file).catch(() => undefined);
      throw error;
    }

    return {
      assetId,
      checksum,
      byteSize: compressed.length,
      entityCount: count,
      pointCount: points,
      bounds: asset.bounds,
      vectorLayers: asset.vectorLayers,
    };
  }

  async read(projectId: number, assetId: string): Promise<ReadSiteAsset> {
    const row = this.db
      .select()
      .from(siteLayerAssets)
      .where(and(eq(siteLayerAssets.project_id, projectId), eq(siteLayerAssets.id, assetId)))
      .get();
    if (!row) throw notFound('底图资产不存在');
    return this.readRow(row);
  }

  async readRow(row: AssetRow): Promise<ReadSiteAsset> {
    const file = this.fileFor(row.storage_key);
    let compressed: Buffer;
    try {
      compressed = await readFile(file);
    } catch {
      throw notFound('底图资产文件已丢失');
    }
    const json = gunzipSync(compressed).toString('utf8');
    const actual = createHash('sha256').update(json).digest('hex');
    if (actual !== row.checksum) {
      throw new HttpError(500, '底图资产校验失败；请重新导入该图层');
    }
    const asset = SiteLayerAssetSchema.parse(JSON.parse(json));
    return { asset, checksum: row.checksum, byteSize: row.byte_size };
  }

  /** 查一个图层当前引用的资产记录；不存在返回 null。 */
  findForLayer(projectId: number, layerId: string): AssetRow | null {
    return (
      (this.db
        .select()
        .from(siteLayerAssets)
        .where(
          and(eq(siteLayerAssets.project_id, projectId), eq(siteLayerAssets.layer_id, layerId)),
        )
        .orderBy(desc(siteLayerAssets.created_at))
        .get() as AssetRow | undefined) ?? null
    );
  }

  async delete(projectId: number, assetId: string): Promise<boolean> {
    const row = this.db
      .select()
      .from(siteLayerAssets)
      .where(and(eq(siteLayerAssets.project_id, projectId), eq(siteLayerAssets.id, assetId)))
      .get();
    if (!row) return false;
    this.db
      .delete(siteLayerAssets)
      .where(and(eq(siteLayerAssets.project_id, projectId), eq(siteLayerAssets.id, assetId)))
      .run();
    await unlink(this.fileFor(row.storage_key)).catch(() => undefined);
    return true;
  }

  /** 项目删除/重建时清掉整个资产目录；DB 行由外键级联或单独清理兜底。 */
  async deleteProject(projectId: number): Promise<void> {
    this.db.delete(siteLayerAssets).where(eq(siteLayerAssets.project_id, projectId)).run();
    await rm(path.join(this.config.dataDir, 'site-assets', String(projectId)), {
      recursive: true,
      force: true,
    });
  }

  private fileFor(storageKey: string): string {
    const root = path.resolve(this.config.dataDir, 'site-assets');
    const file = path.resolve(this.config.dataDir, storageKey);
    // storage_key 由服务端生成；这里仍做一次根目录校验，防未来有人把用户输入写进来。
    if (file !== root && !file.startsWith(`${root}${path.sep}`)) {
      throw new HttpError(500, '底图资产路径非法');
    }
    return file;
  }
}
