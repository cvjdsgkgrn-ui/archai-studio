// 旧数据迁移：v4 把 DXF 实体直接塞在 sites.layers 里，v5 改成 assetId 指针。
//
// 迁移必须可重复执行：只处理 kind=dxf、有 inline vectors、还没有 assetId 的图层；
// 单个图层失败就保留 inline 回退，不阻塞应用启动，也不把整张场地弄坏。
import { Logger, type OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  SiteLayerSchema,
  SiteVectorSourceSchema,
  parseJsonColumn,
  type Bounds,
  type SiteLayer,
  type SiteVectorEntity,
  type SiteVectorLayer,
  type SiteVectorSource,
} from '@archai/core';
import { sites } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import type { SiteAssetService } from './site-asset.service.js';

type Db = BetterSQLite3Database<typeof schema>;

interface MigrationReport {
  migrated: number;
  skipped: number;
  failed: number;
  layers: string[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function boundsOf(entities: SiteVectorEntity[]): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const entity of entities) {
    for (const point of entity.points) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function deriveVectorLayers(
  entities: SiteVectorEntity[],
  existing: SiteVectorLayer[],
  bounds: Bounds,
): SiteVectorLayer[] {
  const meta = new Map(existing.map((layer) => [layer.name, layer]));
  const stats = new Map<string, { count: number; bounds: Bounds }>();
  for (const entity of entities) {
    let stat = stats.get(entity.layer);
    if (!stat) {
      stat = { count: 0, bounds: boundsOf([entity]) };
      stats.set(entity.layer, stat);
    }
    stat.count += 1;
    for (const point of entity.points) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      stat.bounds.minX = Math.min(stat.bounds.minX, point.x);
      stat.bounds.minY = Math.min(stat.bounds.minY, point.y);
      stat.bounds.maxX = Math.max(stat.bounds.maxX, point.x);
      stat.bounds.maxY = Math.max(stat.bounds.maxY, point.y);
      stat.bounds.width = stat.bounds.maxX - stat.bounds.minX;
      stat.bounds.height = stat.bounds.maxY - stat.bounds.minY;
    }
  }
  if (!stats.size) {
    return existing.length ? existing : [{ name: '0', color: 7, visible: true, entityCount: 0, bounds }];
  }
  return [...stats.entries()].map(([name, stat]) => {
    const old = meta.get(name);
    return {
      name,
      color: old?.color ?? 7,
      visible: old?.visible ?? true,
      entityCount: stat.count,
      bounds: stat.bounds,
    };
  });
}

function deriveSource(entities: SiteVectorEntity[]): SiteVectorSource {
  const counts = new Map<string, number>();
  for (const entity of entities) counts.set(entity.type, (counts.get(entity.type) ?? 0) + 1);
  return SiteVectorSourceSchema.parse({
    format: 'dxf',
    units: 'unitless',
    unitScale: 1,
    counts: [...counts.entries()].slice(0, 50).map(([type, count]) => ({ type, count })),
    warnings: ['旧数据迁移：原图层没有 vectorSource，按 unitless 处理。'],
  });
}

export class SiteMigrationService implements OnModuleInit {
  private readonly logger = new Logger(SiteMigrationService.name);

  constructor(
    private readonly db: Db,
    private readonly assets: SiteAssetService,
  ) {}

  async onModuleInit(): Promise<void> {
    const report = await this.migrate().catch((error) => {
      // 启动迁移失败不能把整个 API 打死；旧 inline vectors 还能继续用。
      this.logger.error(`底图资产迁移失败：${error instanceof Error ? error.message : String(error)}`);
      return null;
    });
    if (report && (report.migrated || report.failed)) {
      this.logger.log(
        `底图资产迁移：迁移 ${report.migrated} 个图层，跳过 ${report.skipped}，失败 ${report.failed}`,
      );
    }
  }

  async migrate(): Promise<MigrationReport> {
    const report: MigrationReport = { migrated: 0, skipped: 0, failed: 0, layers: [] };
    const rows = this.db.select().from(sites).all();
    for (const row of rows) {
      const layersRaw = parseJsonColumn<unknown>(row.layers, []);
      if (!Array.isArray(layersRaw)) continue;
      const layers: SiteLayer[] = layersRaw
        .map((layer) => SiteLayerSchema.safeParse(layer))
        .filter((result): result is { success: true; data: SiteLayer } => result.success)
        .map((result) => result.data);

      let changed = false;
      const savedIds: string[] = [];
      for (let index = 0; index < layers.length; index += 1) {
        const layer = layers[index]!;
        if (layer.kind !== 'dxf' || layer.assetId || layer.vectors.length === 0) {
          report.skipped += 1;
          continue;
        }
        try {
          const bounds = boundsOf(layer.vectors);
          const vectorLayers = deriveVectorLayers(layer.vectors, layer.vectorLayers, bounds);
          const vectorSource = layer.vectorSource ?? deriveSource(layer.vectors);
          const saved = await this.assets.save(Number(row.project_id), {
            layerId: layer.id,
            units: vectorSource.units,
            unitScale: vectorSource.unitScale,
            bounds,
            vectorLayers,
            vectorSource,
            entities: layer.vectors,
          });
          layers[index] = {
            ...layer,
            assetId: saved.assetId,
            assetRevision: 1,
            assetChecksum: saved.checksum,
            entityCount: saved.entityCount,
            // 关键：从 sites.layers 里清掉大几何，只留指针和图层元数据。
            vectors: [],
            vectorLayers: saved.vectorLayers,
            vectorSource,
          };
          changed = true;
          savedIds.push(saved.assetId);
          report.migrated += 1;
          report.layers.push(`${row.project_id}:${layer.id}`);
        } catch (error) {
          report.failed += 1;
          this.logger.warn(
            `图层 ${row.project_id}:${layer.id} 迁移失败，保留 inline 回退：${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }

      if (!changed) continue;
      const nextRevision = (Number(row.revision) || 1) + 1;
      try {
        this.db
          .update(sites)
          .set({
            layers: JSON.stringify(layers),
            revision: nextRevision,
            updated_at: nowIso(),
          })
          .where(eq(sites.project_id, Number(row.project_id)))
          .run();
      } catch (error) {
        report.failed += 1;
        this.logger.error(
          `项目 ${row.project_id} 的 site.layers 更新失败，保留旧行：${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        // 只清掉本次新建、但没能写进图层的资产，不能动项目里已有的有效资产。
        for (const assetId of savedIds) {
          await this.assets.delete(Number(row.project_id), assetId).catch(() => false);
        }
      }
    }
    return report;
  }
}
