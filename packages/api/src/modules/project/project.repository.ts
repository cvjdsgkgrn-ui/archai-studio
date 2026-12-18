// 项目仓储：项目是全部产物的根，删除时由外键级联清理。
//
// 这一层用 Drizzle 表达查询，但**错误语义与 legacy 完全一致**：
// 校验顺序、错误文案、截断长度、链记录写入条件，逐条照抄。
// 改这些等于改 API 契约，前端的 toast 文案和分支都依赖它。
import { desc, eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { projects, chainEntries, sites, cases, zonings } from '../../db/schema.js';
import { HttpError, badRequest, notFound } from '../../common/http-error.js';
import * as schema from '../../db/schema.js';
import type { SiteAssetService } from '../site/site-asset.service.js';
import type { StageStatus } from '@archai/core';

type Db = BetterSQLite3Database<typeof schema>;

export interface ProjectRow {
  id: number;
  name: string;
  brief: string | null;
  site: string | null;
  site_data: string | Record<string, unknown>;
  status: string | null;
  archived: number | null;
  created_at: string | null;
  updated_at: string | null;
  [key: string]: unknown;
}

export interface Project extends Omit<ProjectRow, 'site_data'> {
  site_data: Record<string, unknown>;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nowIso(): string {
  return new Date().toISOString();
}

/** 读库时把 site_data 从 TEXT 解成对象；解不开就当空对象，不抛错。 */
function decorate(row: ProjectRow): Project {
  const raw = row.site_data;
  let parsed: Record<string, unknown>;
  if (isPlainObject(raw)) {
    parsed = raw;
  } else if (typeof raw === 'string') {
    try {
      const value = JSON.parse(raw) as unknown;
      parsed = isPlainObject(value) ? value : {};
    } catch {
      parsed = {};
    }
  } else {
    parsed = {};
  }
  return { ...row, site_data: parsed } as Project;
}

export class ProjectRepository {
  constructor(
    private readonly db: Db,
    private readonly assets?: SiteAssetService,
  ) {}

  list({ includeArchived = false }: { includeArchived?: boolean } = {}): Project[] {
    const rows = this.db
      .select({
        id: projects.id,
        name: projects.name,
        brief: projects.brief,
        site: projects.site,
        site_data: projects.site_data,
        status: projects.status,
        archived: projects.archived,
        created_at: projects.created_at,
        updated_at: projects.updated_at,
        // 必须写全表名 projects.id：Drizzle 把 ${projects.id} 渲染成不带表名的 "id"，
        // 在相关子查询里会被绑定到内层表（cases.id），条件退化成 c.project_id = c.id。
        // legacy 用 `p.id`（外层有别名 p）所以没这个问题。
        case_count: sql<number>`(SELECT COUNT(*) FROM cases c WHERE c.project_id = projects.id)`,
        zoning_count: sql<number>`(SELECT COUNT(*) FROM zonings z WHERE z.project_id = projects.id)`,
        image_count: sql<number>`(SELECT COUNT(*) FROM images i WHERE i.project_id = projects.id)`,
      })
      .from(projects)
      .where(includeArchived ? sql`1 = 1` : sql`COALESCE(${projects.archived}, 0) = 0`)
      .orderBy(desc(sql`COALESCE(${projects.updated_at}, ${projects.created_at})`), desc(projects.id))
      .all();
    return rows.map((r) => decorate(r as ProjectRow));
  }

  get(id: number): Project {
    const row = this.db.select().from(projects).where(eq(projects.id, id)).get();
    if (!row) throw notFound('项目不存在');
    return decorate(row as ProjectRow);
  }

  create(input: { name?: unknown; brief?: unknown; site?: unknown; siteData?: unknown }): Project {
    const { name, brief = '', site = '', siteData = {} } = input;
    // 校验顺序照抄 legacy：先类型、再空、再长度。顺序变了错误文案就变了。
    if (asText(name) === null || asText(brief) === null || asText(site) === null) {
      throw badRequest('项目名称、任务书、基地信息都必须是文本');
    }
    const cleanName: string = String(name ?? '').trim();
    if (!cleanName) throw badRequest('项目名称不能为空');
    if (cleanName.length > 80) throw badRequest('项目名称不超过 80 字');
    const ts = nowIso();
    const inserted = this.db
      .insert(projects)
      .values({
        name: cleanName,
        brief: String(brief ?? '').slice(0, 20000),
        site: String(site ?? '').slice(0, 20000),
        site_data: JSON.stringify(siteData ?? {}),
        status: 'active',
        archived: 0,
        created_at: ts,
        updated_at: ts,
      })
      .returning({ id: projects.id })
      .get();
    return this.get(inserted!.id);
  }

  update(id: number, patch: Record<string, unknown>): Project {
    const current = this.get(id);
    for (const field of ['name', 'brief', 'site']) {
      if (patch[field] !== undefined && asText(patch[field]) === null) {
        throw new HttpError(400, '项目名称、任务书、基地信息都必须是文本');
      }
    }
    const name: string =
      patch.name !== undefined ? String(patch.name).trim() : String(current.name ?? '');
    if (!name) throw new HttpError(400, '项目名称不能为空');
    if (name.length > 80) throw new HttpError(400, '项目名称不超过 80 字');
    const brief: string =
      patch.brief !== undefined ? String(patch.brief).slice(0, 20000) : String(current.brief ?? '');
    const site: string =
      patch.site !== undefined ? String(patch.site).slice(0, 20000) : String(current.site ?? '');
    let siteData = current.site_data;
    if (patch.site_data !== undefined) {
      // 这里不能默默换成 {}：site_data 存着宽/进深/临街面，静默清空会让分区页
      // 一打开就是默认 80×60，用户看不出是自己哪一步把数据弄丢的。
      if (patch.site_data !== null && !isPlainObject(patch.site_data)) {
        throw new HttpError(400, '基地数据必须是对象');
      }
      siteData = (patch.site_data as Record<string, unknown>) || {};
    }
    const archived =
      patch.archived !== undefined ? (patch.archived ? 1 : 0) : current.archived ? 1 : 0;
    const ts = nowIso();
    this.db
      .update(projects)
      .set({
        name,
        brief,
        site,
        site_data: JSON.stringify(siteData),
        archived,
        updated_at: ts,
      })
      .where(eq(projects.id, id))
      .run();

    // 任务书发生实质变化时，在思维链留下一条痕迹（相同内容不重复记）。
    if (patch.brief !== undefined && brief !== current.brief) {
      const maxSeq = this.db
        .select({ v: sql<number>`COALESCE(MAX(${chainEntries.seq}), 0)` })
        .from(chainEntries)
        .where(eq(chainEntries.project_id, id))
        .get();
      this.db
        .insert(chainEntries)
        .values({
          project_id: id,
          seq: Number(maxSeq?.v ?? 0) + 1,
          kind: 'brief',
          title: '任务书更新',
          body: `任务书更新为：${brief.slice(0, 500) || '（空）'}`,
          created_at: ts,
        })
        .run();
    }
    return this.get(id);
  }

  remove(id: number): { ok: true; deleted: number } {
    const project = this.get(id);
    this.db.delete(projects).where(eq(projects.id, id)).run();
    // 项目行删除后数据库资产行会级联消失，但 dataDir 里的 gzip 文件不会；
    // 这里异步清目录，失败不回滚项目删除。
    if (this.assets) void this.assets.deleteProject(id).catch(() => undefined);
    return { ok: true, deleted: Number(project.id) };
  }

  /**
   * 每阶段的「完成」口径：改这里等于改全站显示，前端只读 stages 的状态值。
   * 与 stages.ts 里的 done 描述一一对应，改动时两边一起改。
   * 返回 StageStatus 而不是布尔：'needs-human' 已在值域里留好，
   * 但触发规则尚未定义，当前不会有任何阶段返回它。
   */
  stageDone(project: Project, counts: Record<string, unknown>): Record<string, StageStatus> {
    const done = (ok: boolean): StageStatus => (ok ? 'done' : 'pending');
    const massingDone = Number(counts.massings_filled) > 0;
    return {
      site: done(Number(counts.sites_with_boundary) > 0),
      brief: done(Boolean(String(project.brief ?? '').trim())),
      cases: done(Number(counts.cases) > 0),
      debate: done(Number(counts.debates_resolved) > 0),
      zoning: done(Number(counts.zonings_filled) > 0),
      massing: done(massingDone),
      style: done(Number(counts.styles_filled) > 0),
      chain: done(Number(counts.chain) > 0),
      assets: done(Number(counts.assets) > 0),
      // 有体块就能生成深化指令，所以深化随体块完成而完成。
      deepen: done(massingDone),
    };
  }

  /** 概览的计数部分：一条 SQL 拿全部，与 legacy 的 13 个占位参数等价。 */
  counts(id: number): Record<string, number> {
    const row = this.db
      .select({
        sites_with_boundary: sql<number>`(SELECT COUNT(*) FROM sites WHERE project_id = ${id} AND TRIM(boundary) NOT IN ('', '[]'))`,
        cases: sql<number>`(SELECT COUNT(*) FROM cases WHERE project_id = ${id})`,
        images: sql<number>`(SELECT COUNT(*) FROM images WHERE project_id = ${id})`,
        debates: sql<number>`(SELECT COUNT(*) FROM debates WHERE project_id = ${id})`,
        zonings: sql<number>`(SELECT COUNT(*) FROM zonings WHERE project_id = ${id})`,
        massings: sql<number>`(SELECT COUNT(*) FROM massings WHERE project_id = ${id})`,
        styles: sql<number>`(SELECT COUNT(*) FROM styles WHERE project_id = ${id})`,
        assets: sql<number>`(SELECT COUNT(*) FROM assets WHERE project_id = ${id})`,
        attachments: sql<number>`(SELECT COUNT(*) FROM project_attachments WHERE project_id = ${id})`,
        memos: sql<number>`(SELECT COUNT(*) FROM memoranda WHERE project_id = ${id})`,
        debates_resolved: sql<number>`(SELECT COUNT(*) FROM debates WHERE project_id = ${id} AND TRIM(resolution) != '')`,
        zonings_filled: sql<number>`(SELECT COUNT(*) FROM zonings WHERE project_id = ${id} AND TRIM(zones) NOT IN ('', '[]'))`,
        massings_filled: sql<number>`(SELECT COUNT(*) FROM massings WHERE project_id = ${id} AND TRIM(blocks) NOT IN ('', '[]'))`,
        styles_filled: sql<number>`(SELECT COUNT(*) FROM styles WHERE project_id = ${id} AND TRIM(dims) NOT IN ('', '[]'))`,
        chain: sql<number>`(SELECT COUNT(*) FROM chain_entries WHERE project_id = ${id})`,
      })
      .from(sql`(SELECT 1)`)
      .get();
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(row ?? {})) out[k] = Number(v ?? 0);
    return out;
  }

  touch(id: number): void {
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, id)).run();
  }

  /** 克隆项目：复制基础信息、第 1 阶段场地边界、案例及分区方案，便于开多方案对比。 */
  duplicate(id: number, customName?: string): Project {
    const src = this.get(id);
    const ts = nowIso();
    const copyName =
      String(customName ?? '').trim().slice(0, 80) || `${String(src.name).slice(0, 75)} (副本)`;

    const createdId = this.db.transaction((tx) => {
      const inserted = tx
        .insert(projects)
        .values({
          name: copyName,
          brief: String(src.brief ?? ''),
          site: String(src.site ?? ''),
          site_data: JSON.stringify(src.site_data ?? {}),
          status: 'active',
          archived: 0,
          created_at: ts,
          updated_at: ts,
        })
        .returning({ id: projects.id })
        .get();
      const nextId = inserted!.id;

      const srcSite = tx.select().from(sites).where(eq(sites.project_id, id)).get();
      if (srcSite) {
        tx.insert(sites)
          .values({
            project_id: nextId,
            name: `${srcSite.name || src.name} 场地`,
            boundary: srcSite.boundary ?? '[]',
            holes: srcSite.holes ?? '[]',
            origin: srcSite.origin ?? '{"x":0,"y":0}',
            north_angle: srcSite.north_angle ?? 0,
            crs: srcSite.crs ?? '',
            extent: srcSite.extent ?? null,
            layers: '[]',
            terrain: srcSite.terrain ?? null,
            settings: srcSite.settings ?? '{"unit":"m","grid":5,"snap":true}',
            revision: 1,
            created_at: ts,
            updated_at: ts,
          })
          .run();
      }

      const srcCases = tx.select().from(cases).where(eq(cases.project_id, id)).all();
      for (const c of srcCases) {
        tx.insert(cases)
          .values({
            project_id: nextId,
            url: c.url ?? '',
            title: c.title,
            source: c.source ?? '',
            content: c.content ?? '',
            external_meta: c.external_meta ?? '{}',
            tags: c.tags ?? '[]',
            category_shape: c.category_shape ?? '',
            category_function: c.category_function ?? '',
            note: c.note ?? '',
            fetched_at: c.fetched_at ?? ts,
            sort: c.sort ?? 0,
            created_at: ts,
          })
          .run();
      }

      const srcZonings = tx.select().from(zonings).where(eq(zonings.project_id, id)).all();
      for (const z of srcZonings) {
        tx.insert(zonings)
          .values({
            project_id: nextId,
            name: z.name ?? '',
            analysis: z.analysis ?? '',
            zones: z.zones ?? '[]',
            svg: z.svg ?? '',
            strategy: z.strategy ?? 'rule',
            site_w: z.site_w ?? 0,
            site_d: z.site_d ?? 0,
            site_area: z.site_area ?? 0,
            revision: 1,
            site_data: z.site_data ?? '{}',
            created_at: ts,
            updated_at: ts,
          })
          .run();
      }

      tx.insert(chainEntries)
        .values({
          project_id: nextId,
          seq: 1,
          kind: 'note',
          title: '克隆项目',
          body: `从「${src.name}」克隆创建，用于并行方案对比。`,
          created_at: ts,
        })
        .run();

      return nextId;
    });

    return this.get(createdId);
  }
}