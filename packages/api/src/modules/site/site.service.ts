// 项目级场地服务：默认从旧 site_data 迁移成矩形，之后以 sites.boundary 为准。
//
// 所有几何派生量（面积、周长、默认出图范围）都走 @archai/core 的纯函数，
// 服务层不重写一套，否则前后端会各算一个数。
import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  SiteLayerSchema,
  SitePatchSchema,
  SiteSettingsSchema,
  TerrainSchema,
  normalizePolygon,
  parseJsonColumn,
  polygonArea,
  polygonPerimeter,
  polygonSelfIntersects,
  rectToPolygon,
  type ProjectSite,
  type SiteLayer,
  type Terrain,
  type XY,
} from '@archai/core';
import { projects, sites } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { HttpError, badRequest, notFound } from '../../common/http-error.js';
import { ChainService } from '../project/chain.service.js';
import type { SiteAssetService } from './site-asset.service.js';

type Db = BetterSQLite3Database<typeof schema>;

const DEFAULT_SETTINGS = { unit: 'm' as const, grid: 5, snap: true };
const MIN_AREA = 0.01;

function nowIso(): string {
  return new Date().toISOString();
}

function positive(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function angle(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return ((n % 360) + 360) % 360;
}

/** 旧 site_data.north 只有四向，映射到北向角（+Y 为 0°，顺时针）。 */
function legacyNorth(value: unknown): number {
  return ({ up: 0, right: 90, down: 180, left: 270 } as Record<string, number>)[String(value)] ?? 0;
}

function parsePoint(raw: unknown, fallback: XY): XY {
  const value = parseJsonColumn<Record<string, unknown>>(raw, {});
  const x = Number(value.x);
  const y = Number(value.y);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : fallback;
}

export interface SiteRow {
  id: number;
  project_id: number;
  name: string | null;
  boundary: string | null;
  holes: string | null;
  origin: string | null;
  north_angle: number | null;
  crs: string | null;
  extent: string | null;
  layers: string | null;
  terrain: string | null;
  settings: string | null;
  revision: number | null;
  created_at: string | null;
  updated_at: string | null;
}

export class SiteService {
  private readonly chain: ChainService;

  constructor(
    private readonly db: Db,
    chain?: ChainService,
    private readonly assets?: SiteAssetService,
  ) {
    this.chain = chain ?? new ChainService(db);
  }

  get(projectId: number): ProjectSite {
    const row = this.readRow(projectId);
    if (!row) return this.createDefault(projectId);
    return this.hydrate(row);
  }

  update(projectId: number, patch: Record<string, unknown>): ProjectSite {
    const parsed = SitePatchSchema.safeParse(patch);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      throw badRequest(
        `场地数据不合法：${first?.path.join('.') || 'body'} ${first?.message || ''}`.trim(),
      );
    }
    const row = this.readRow(projectId);
    if (!row) this.createDefault(projectId);
    const current = this.hydrate(this.readRow(projectId)!);
    const input = parsed.data;

    const boundary =
      input.boundary !== undefined
        ? SiteService.assertPolygon('用地边界', input.boundary)
        : current.boundary;
    const holes =
      input.holes !== undefined
        ? input.holes.map((hole, index) => SiteService.assertPolygon(`洞 ${index + 1}`, hole))
        : current.holes;
    const origin = input.origin ?? current.origin;
    const northAngle =
      input.north_angle !== undefined ? angle(input.north_angle) : current.north_angle;
    const crs = input.crs ?? current.crs;
    const name = input.name !== undefined ? String(input.name).slice(0, 160) : current.name;
    const extent =
      input.extent !== undefined
        ? input.extent
          ? SiteService.assertPolygon('出图范围', input.extent)
          : null
        : current.extent;
    const layers =
      input.layers !== undefined ? SiteService.assertLayers(input.layers) : current.layers;
    const terrain =
      input.terrain !== undefined ? SiteService.assertTerrain(input.terrain) : current.terrain;
    const settingsParsed = SiteSettingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      ...current.settings,
      ...(input.settings ?? {}),
    });
    if (!settingsParsed.success) {
      const first = settingsParsed.error.issues[0];
      throw badRequest(
        `场地设置不合法：${first?.path.join('.') || ''} ${first?.message || ''}`.trim(),
      );
    }
    const settings = settingsParsed.data;

    const ts = nowIso();
    const next = this.db.transaction(() => {
      this.db
        .update(sites)
        .set({
          name,
          boundary: JSON.stringify(boundary),
          holes: JSON.stringify(holes),
          origin: JSON.stringify(origin),
          north_angle: northAngle,
          crs,
          extent: extent ? JSON.stringify(extent) : null,
          layers: JSON.stringify(layers),
          terrain: JSON.stringify(terrain),
          settings: JSON.stringify(settings),
          revision: (Number(current.revision) || 1) + 1,
          updated_at: ts,
        })
        .where(eq(sites.project_id, projectId))
        .run();

      this.touchProject(projectId);
      const after = this.get(projectId);
      if (
        JSON.stringify(boundary) !== JSON.stringify(current.boundary) ||
        JSON.stringify(holes) !== JSON.stringify(current.holes)
      ) {
        this.chain.append(projectId, {
          kind: 'zoning',
          title: '更新场地边界',
          body: `${boundary.length} 个顶点，面积 ${after.area} ㎡，周长 ${after.perimeter} m。`,
          refType: 'site',
          refId: after.id,
        });
      }
      if (JSON.stringify(layers) !== JSON.stringify(current.layers)) {
        this.chain.append(projectId, {
          kind: 'asset',
          title: '更新底图图层',
          body: `${layers.length} 个图层，${layers.filter((layer) => layer.visible).length} 个可见。`,
          refType: 'site',
          refId: after.id,
        });
      }
      // 场地行、项目时间戳和 chain 记录同库同连接：任何一条失败一起回滚，
      // 不会留下“场地已改、却没有对应记录”的半截状态。
      return after;
    });
    // 图层被删除后，对应资产文件也不该继续留在 dataDir；DB 行同步删，
    // 文件 unlink 失败只记日志，不回滚已经成功的场地保存。
    const nextAssetIds = new Set(layers.map((layer) => layer.assetId).filter(Boolean));
    const removedAssetIds = current.layers
      .map((layer) => layer.assetId)
      .filter((assetId): assetId is string => Boolean(assetId) && !nextAssetIds.has(assetId));
    for (const assetId of removedAssetIds) {
      if (this.assets) void this.assets.delete(projectId, assetId).catch(() => false);
    }
    return next;
  }

  private readRow(projectId: number): SiteRow | null {
    return (
      (this.db.select().from(sites).where(eq(sites.project_id, projectId)).get() as
        SiteRow | undefined) ?? null
    );
  }

  private createDefault(projectId: number): ProjectSite {
    const project = this.db
      .select({ name: projects.name, site_data: projects.site_data })
      .from(projects)
      .where(eq(projects.id, projectId))
      .get();
    if (!project) throw notFound('项目不存在');
    const data = parseJsonColumn<Record<string, unknown>>(project.site_data, {});
    const width = positive(data.width, 80);
    const depth = positive(data.depth, 60);
    const boundary = rectToPolygon(0, 0, width, depth);
    const ts = nowIso();
    this.db
      .insert(sites)
      .values({
        project_id: projectId,
        name: `${String(project.name).slice(0, 120)} 场地`,
        boundary: JSON.stringify(boundary),
        holes: '[]',
        origin: JSON.stringify({ x: 0, y: 0 }),
        north_angle: legacyNorth(data.north),
        crs: '',
        extent: null,
        layers: '[]',
        terrain: null,
        settings: JSON.stringify(DEFAULT_SETTINGS),
        revision: 1,
        created_at: ts,
        updated_at: ts,
      })
      .onConflictDoNothing()
      .run();
    const row = this.readRow(projectId);
    if (!row) throw new HttpError(500, '场地初始化失败');
    return this.hydrate(row);
  }

  private hydrate(row: SiteRow): ProjectSite {
    const boundary = normalizePolygon(parseJsonColumn<XY[]>(row.boundary, []));
    const holes = parseJsonColumn<XY[][]>(row.holes, []).map((hole) => normalizePolygon(hole));
    const origin = parsePoint(row.origin, { x: 0, y: 0 });
    const extentRaw = parseJsonColumn<XY[] | null>(row.extent, null);
    // null 表示“自动按边界外扩”，由前端/渲染方用 defaultExtent 补齐；
    // 只有用户显式保存过图框时才返回固定多边形。
    const extent = extentRaw ? normalizePolygon(extentRaw) : null;
    const layersRaw = parseJsonColumn<unknown>(row.layers, []);
    const layers = Array.isArray(layersRaw)
      ? layersRaw
          .map((layer) => SiteLayerSchema.safeParse(layer))
          .filter((result): result is { success: true; data: SiteLayer } => result.success)
          .map((result) => result.data)
      : [];
    const terrainRaw = parseJsonColumn<unknown>(row.terrain, null);
    const terrainParsed = TerrainSchema.safeParse(terrainRaw);
    const terrain: Terrain | null = terrainParsed.success ? terrainParsed.data : null;
    const settingsParsed = SiteSettingsSchema.safeParse(
      parseJsonColumn<Record<string, unknown>>(row.settings, DEFAULT_SETTINGS),
    );
    const settings = settingsParsed.success ? settingsParsed.data : DEFAULT_SETTINGS;
    return {
      id: Number(row.id),
      project_id: Number(row.project_id),
      name: String(row.name ?? ''),
      boundary,
      holes,
      origin,
      north_angle: angle(row.north_angle),
      crs: String(row.crs ?? ''),
      extent,
      layers,
      terrain,
      settings,
      area: Math.round(polygonArea(boundary) * 100) / 100,
      perimeter: Math.round(polygonPerimeter(boundary) * 100) / 100,
      revision: Number(row.revision) || 1,
      created_at: String(row.created_at ?? ''),
      updated_at: row.updated_at ?? null,
    };
  }

  private touchProject(projectId: number): void {
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }

  private static assertPolygon(label: string, points: XY[]): XY[] {
    const normalized = normalizePolygon(points);
    if (normalized.length < 3) throw badRequest(`${label}至少需要 3 个不重复顶点`);
    if (polygonArea(normalized) < MIN_AREA) throw badRequest(`${label}面积过小，检查顶点是否共线`);
    if (polygonSelfIntersects(normalized)) throw badRequest(`${label}存在自交，请调整顶点顺序`);
    return normalized;
  }

  private static assertLayers(input: unknown): SiteLayer[] {
    if (!Array.isArray(input)) throw badRequest('底图图层必须是数组');
    const ids = new Set<string>();
    return input.map((layer, index) => {
      const parsed = SiteLayerSchema.safeParse(layer);
      if (!parsed.success) {
        const first = parsed.error.issues[0];
        throw badRequest(
          `底图图层 ${index + 1} 不合法：${first?.path.join('.') || ''} ${first?.message || ''}`.trim(),
        );
      }
      if (ids.has(parsed.data.id)) {
        throw badRequest(`底图图层 id 重复：${parsed.data.id}`);
      }
      ids.add(parsed.data.id);
      return parsed.data;
    });
  }

  private static assertTerrain(input: unknown): Terrain | null {
    if (input === null) return null;
    const parsed = TerrainSchema.safeParse(input);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      throw badRequest(
        `地形数据不合法：${first?.path.join('.') || ''} ${first?.message || ''}`.trim(),
      );
    }
    return parsed.data;
  }
}
