// 项目仓储：项目是全部产物的根，删除时由外键级联清理。
//
// 这一层用 Drizzle 表达查询，但**错误语义与 legacy 完全一致**：
// 校验顺序、错误文案、截断长度、链记录写入条件，逐条照抄。
// 改这些等于改 API 契约，前端的 toast 文案和分支都依赖它。
import { desc, eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  assets,
  cases,
  chainEntries,
  debates,
  massings,
  projects,
  sites,
  styles,
  zonings,
} from '../../db/schema.js';
import { HttpError, badRequest, notFound } from '../../common/http-error.js';
import { parseJsonColumn } from '../../common/parse-json.js';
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

export interface StageStaleInfo {
  reasons: string[];
  upstream: string[];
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

/** 把 ISO-8601 或 SQLite datetime('now') 统一解析成毫秒时间戳；解析失败返回 null。 */
function parseIsoMs(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(text)
    ? `${text.replace(' ', 'T')}Z`
    : text;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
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
      // 这里不能默默换成 {}：site_data 存着宽/进深/临街面与规划退线，静默清空会让下游
      // 丢失参数；传普通对象时按键浅合并，避免多标签页分别保存任务书与退线时互相覆盖。
      if (patch.site_data !== null && !isPlainObject(patch.site_data)) {
        throw new HttpError(400, '基地数据必须是对象');
      }
      siteData =
        patch.site_data === null
          ? {}
          : { ...current.site_data, ...(patch.site_data as Record<string, unknown>) };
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

    // 任务书或基地文字条件发生实质变化时，在思维链留下一条痕迹（相同内容不重复记），同时作为第 2 阶段更新时间锚点。
    const briefChanged = patch.brief !== undefined && brief !== current.brief;
    const siteTextChanged = patch.site !== undefined && site !== current.site;
    if (briefChanged || siteTextChanged) {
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
          title: briefChanged ? '任务书更新' : '基地条件更新',
          body: briefChanged
            ? `任务书更新为：${brief.slice(0, 500) || '（空）'}`
            : `基地条件更新为：${site.slice(0, 500) || '（空）'}`,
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
   * 跨阶段过期状态检测：基于上下游产物的真实更新时间判断下游是否待同步。
   * 只标记已有产物的阶段，不把尚未生成的 pending 阶段误标成过期。
   */
  staleStages(id: number, counts: Record<string, unknown>): Record<string, StageStaleInfo> {
    const zoningDone = Number(counts.zonings_filled) > 0;
    const massingDone = Number(counts.massings_filled) > 0;
    if (!zoningDone && !massingDone) return {};

    const row = this.db
      .select({
        site_at: sql<string | null>`(SELECT MAX(COALESCE(updated_at, created_at)) FROM sites WHERE project_id = ${id} AND TRIM(boundary) NOT IN ('', '[]'))`,
        brief_at: sql<string | null>`(SELECT MAX(created_at) FROM chain_entries WHERE project_id = ${id} AND kind = 'brief')`,
        zoning_at: sql<string | null>`(SELECT MAX(COALESCE(updated_at, created_at)) FROM zonings WHERE project_id = ${id} AND TRIM(zones) NOT IN ('', '[]'))`,
        massing_at: sql<string | null>`(SELECT MAX(COALESCE(updated_at, created_at)) FROM massings WHERE project_id = ${id} AND TRIM(blocks) NOT IN ('', '[]'))`,
      })
      .from(sql`(SELECT 1)`)
      .get();

    let backcheckAt: string | null = null;
    try {
      const bc = this.db
        .select({
          at: sql<string | null>`(SELECT MAX(created_at) FROM backcheck_runs WHERE project_id = ${id})`,
        })
        .from(sql`(SELECT 1)`)
        .get();
      backcheckAt = bc?.at ?? null;
    } catch {
      /* 历史库若尚未建回校表则忽略 */
    }

    const siteMs = parseIsoMs(row?.site_at);
    const briefMs = parseIsoMs(row?.brief_at);
    const zoningMs = parseIsoMs(row?.zoning_at);
    const massingMs = parseIsoMs(row?.massing_at);
    const backcheckMs = parseIsoMs(backcheckAt);

    const stale: Record<string, StageStaleInfo> = {};

    if (zoningDone && zoningMs !== null) {
      const reasons: string[] = [];
      const upstream: string[] = [];
      if (siteMs !== null && siteMs > zoningMs) {
        reasons.push('场地红线已更新');
        upstream.push('site');
      }
      if (briefMs !== null && briefMs > zoningMs) {
        reasons.push('任务书已更新');
        upstream.push('brief');
      }
      if (reasons.length) stale.zoning = { reasons, upstream };
    }

    if (massingDone && massingMs !== null) {
      const reasons: string[] = [];
      const upstream: string[] = [];
      if (zoningMs !== null && zoningMs > massingMs) {
        reasons.push('功能分区已更新');
        upstream.push('zoning');
      }
      if (siteMs !== null && siteMs > massingMs) {
        reasons.push('场地红线已更新');
        upstream.push('site');
      }
      if (briefMs !== null && briefMs > massingMs) {
        reasons.push('任务书已更新');
        upstream.push('brief');
      }
      if (reasons.length) stale.massing = { reasons, upstream };
    }

    if (massingDone) {
      if (stale.massing) {
        stale.deepen = { reasons: ['上游体块待同步'], upstream: ['massing'] };
      } else if (backcheckMs !== null && massingMs !== null && massingMs > backcheckMs) {
        stale.deepen = { reasons: ['体块已更新，需重新回校'], upstream: ['massing'] };
      }
    }

    return stale;
  }

  /** 最近一次模型读回/Worker 回校是否触发 needs-human（未恢复前锁定深化三态）。 */
  private latestDeepenEscalation(projectId: number): 'needs-human' | 'done' | null {
    try {
      const rows = this.db.all(
        sql`SELECT payload FROM backcheck_runs WHERE project_id = ${projectId} ORDER BY id DESC LIMIT 10`,
      ) as Array<{ payload: string }>;
      for (const row of rows) {
        let parsed: Record<string, unknown> | null = null;
        try {
          parsed = JSON.parse(row.payload) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (parsed?.kind !== 'model-readback' && parsed?.kind !== 'worker-run') continue;
        const esc = parsed.escalation as Record<string, unknown> | undefined;
        if (esc?.stageStatus === 'needs-human') return 'needs-human';
        if (esc?.stageStatus === 'done') return 'done';
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * 每阶段的「完成」口径：改这里等于改全站显示，前端只读 stages 的状态值。
   * 与 stages.ts 里的 done 描述一一对应，改动时两边一起改。
   * 当上游场地/任务书/分区/体块发生更新且下游尚未同步时，下游状态降级为 'needs-human'；
   * 若最近一次模型读回/Worker 回校触发转人工，则深化阶段保持 'needs-human' 直至重新回校通过。
   */
  stageDone(
    project: Project,
    counts: Record<string, unknown>,
    staleOverride?: Record<string, StageStaleInfo>,
  ): Record<string, StageStatus> {
    const stale = staleOverride ?? this.staleStages(Number(project.id), counts);
    const statusOf = (key: string, ok: boolean): StageStatus =>
      !ok ? 'pending' : stale[key] ? 'needs-human' : 'done';
    const massingDone = Number(counts.massings_filled) > 0;
    const baseDeepen = statusOf('deepen', massingDone);
    const escalated = massingDone ? this.latestDeepenEscalation(Number(project.id)) : null;
    const deepenStatus: StageStatus =
      baseDeepen === 'pending'
        ? 'pending'
        : escalated === 'needs-human'
          ? 'needs-human'
          : baseDeepen;
    return {
      site: statusOf('site', Number(counts.sites_with_boundary) > 0),
      brief: statusOf('brief', Boolean(String(project.brief ?? '').trim())),
      cases: statusOf('cases', Number(counts.cases) > 0),
      debate: statusOf('debate', Number(counts.debates_resolved) > 0),
      zoning: statusOf('zoning', Number(counts.zonings_filled) > 0),
      massing: statusOf('massing', massingDone),
      style: statusOf('style', Number(counts.styles_filled) > 0),
      chain: statusOf('chain', Number(counts.chain) > 0),
      assets: statusOf('assets', Number(counts.assets) > 0),
      deepen: deepenStatus,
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

  /** 概览最新产物摘要：返回当前项目最新的分区、体块、辩论与风格记录（未生成时为 null）。 */
  latestArtifacts(id: number): {
    zoning: Record<string, unknown> | null;
    massing: Record<string, unknown> | null;
    debate: Record<string, unknown> | null;
    style: Record<string, unknown> | null;
  } {
    const zRow = this.db
      .select()
      .from(zonings)
      .where(eq(zonings.project_id, id))
      .orderBy(desc(zonings.id))
      .limit(1)
      .get();
    const zoning = zRow
      ? (() => {
          const zones = parseJsonColumn<unknown[]>(zRow.zones, []);
          const list = Array.isArray(zones) ? zones : [];
          return {
            id: Number(zRow.id),
            project_id: Number(zRow.project_id),
            name: String(zRow.name ?? ''),
            analysis: String(zRow.analysis ?? ''),
            zones: list,
            zone_count: list.length,
            strategy: String(zRow.strategy ?? 'rule'),
            site_w: Number(zRow.site_w ?? 0),
            site_d: Number(zRow.site_d ?? 0),
            site_area: Number(zRow.site_area ?? 0),
            revision: Number(zRow.revision ?? 1),
            created_at: String(zRow.created_at ?? ''),
            updated_at: String(zRow.updated_at ?? ''),
          };
        })()
      : null;

    const mRow = this.db
      .select()
      .from(massings)
      .where(eq(massings.project_id, id))
      .orderBy(desc(massings.id))
      .limit(1)
      .get();
    const massing = mRow
      ? (() => {
          const blocks = parseJsonColumn<unknown[]>(mRow.blocks, []);
          const rules = parseJsonColumn<Record<string, unknown>>(mRow.rules, {});
          const levels = parseJsonColumn<unknown[]>(mRow.levels, []);
          const summary = isPlainObject(rules.summary) ? rules.summary : undefined;
          return {
            id: Number(mRow.id),
            project_id: Number(mRow.project_id),
            zoning_id: mRow.zoning_id ?? null,
            name: String(mRow.name ?? ''),
            blocks: Array.isArray(blocks) ? blocks : [],
            rules,
            levels: Array.isArray(levels) ? levels : [],
            total_floor_area: Number(summary?.gfa ?? 0),
            revision: Number(mRow.revision ?? 1),
            created_at: String(mRow.created_at ?? ''),
            updated_at: String(mRow.updated_at ?? ''),
          };
        })()
      : null;

    const dRow = this.db
      .select()
      .from(debates)
      .where(eq(debates.project_id, id))
      .orderBy(desc(debates.id))
      .limit(1)
      .get();
    const debate = dRow
      ? (() => {
          const parsedCaseIds = parseJsonColumn<unknown>(dRow.case_ids, []);
          const rawDraft = parseJsonColumn<unknown>(dRow.draft, []);
          const isV2 = isPlainObject(rawDraft);
          const rounds = Array.isArray(rawDraft)
            ? rawDraft
            : isV2 && Array.isArray(rawDraft.rounds)
              ? rawDraft.rounds
              : [];
          return {
            id: Number(dRow.id),
            project_id: Number(dRow.project_id),
            case_ids: Array.isArray(parsedCaseIds) ? parsedCaseIds : [],
            direction: String(dRow.direction ?? ''),
            mode: isV2 && rawDraft.mode === 'ab' ? 'ab' : 'single',
            optionA: isV2 ? String(rawDraft.optionA ?? '') : '',
            optionB: isV2 ? String(rawDraft.optionB ?? '') : '',
            rounds,
            decision: isV2 && isPlainObject(rawDraft.decision) ? rawDraft.decision : null,
            resolution: String(dRow.resolution ?? ''),
            confidence: Number(dRow.confidence ?? 0),
            model: String(dRow.model ?? 'offline'),
            created_at: String(dRow.created_at ?? ''),
          };
        })()
      : null;

    const sRow = this.db
      .select()
      .from(styles)
      .where(eq(styles.project_id, id))
      .orderBy(desc(styles.id))
      .limit(1)
      .get();
    const style = sRow
      ? {
          id: Number(sRow.id),
          project_id: Number(sRow.project_id),
          dims: parseJsonColumn<unknown[]>(sRow.dims, []),
          leading: parseJsonColumn<string[]>(sRow.leading, []),
          suggestion: String(sRow.suggestion ?? ''),
          mode: String(sRow.mode ?? 'rule'),
          created_at: String(sRow.created_at ?? ''),
        }
      : null;

    return { zoning, massing, debate, style };
  }

  touch(id: number): void {
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, id)).run();
  }

  /** 克隆项目：完整复制场地、案例、辩论、分区、体块（含外键重映射）、风格与素材，便于开多方案对比。 */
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

      const caseIdMap = new Map<number, number>();
      const srcCases = tx.select().from(cases).where(eq(cases.project_id, id)).all();
      for (const c of srcCases) {
        const createdCase = tx
          .insert(cases)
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
          .returning({ id: cases.id })
          .get();
        if (createdCase) caseIdMap.set(Number(c.id), Number(createdCase.id));
      }

      const srcDebates = tx.select().from(debates).where(eq(debates.project_id, id)).all();
      for (const d of srcDebates) {
        const oldIds = parseJsonColumn<number[]>(d.case_ids, []);
        const remappedIds = Array.isArray(oldIds)
          ? oldIds.map((cid) => caseIdMap.get(Number(cid))).filter((n): n is number => n !== undefined)
          : [];
        tx.insert(debates)
          .values({
            project_id: nextId,
            case_ids: JSON.stringify(remappedIds),
            direction: d.direction ?? '',
            draft: d.draft ?? '[]',
            resolution: d.resolution ?? '',
            confidence: d.confidence ?? 0,
            model: d.model ?? 'offline',
            created_at: ts,
          })
          .run();
      }

      const zoningIdMap = new Map<number, number>();
      const srcZonings = tx.select().from(zonings).where(eq(zonings.project_id, id)).all();
      for (const z of srcZonings) {
        const createdZoning = tx
          .insert(zonings)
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
          .returning({ id: zonings.id })
          .get();
        if (createdZoning) zoningIdMap.set(Number(z.id), Number(createdZoning.id));
      }

      const srcMassings = tx.select().from(massings).where(eq(massings.project_id, id)).all();
      for (const m of srcMassings) {
        const remappedZoningId = m.zoning_id ? (zoningIdMap.get(Number(m.zoning_id)) ?? null) : null;
        tx.insert(massings)
          .values({
            project_id: nextId,
            zoning_id: remappedZoningId,
            name: m.name ?? '',
            blocks: m.blocks ?? '[]',
            rules: m.rules ?? '{}',
            levels: m.levels ?? '[]',
            revision: 1,
            created_at: ts,
            updated_at: ts,
          })
          .run();
      }

      const srcStyles = tx.select().from(styles).where(eq(styles.project_id, id)).all();
      for (const s of srcStyles) {
        tx.insert(styles)
          .values({
            project_id: nextId,
            dims: s.dims ?? '[]',
            leading: s.leading ?? '[]',
            suggestion: s.suggestion ?? '',
            mode: s.mode ?? 'rule',
            created_at: ts,
          })
          .run();
      }

      const srcAssets = tx.select().from(assets).where(eq(assets.project_id, id)).all();
      for (const a of srcAssets) {
        tx.insert(assets)
          .values({
            project_id: nextId,
            name: a.name,
            kind: a.kind ?? 'image',
            path: a.path ?? '',
            url: a.url ?? '',
            note: a.note ?? '',
            tags: a.tags ?? '[]',
            created_at: ts,
          })
          .run();
      }

      tx.insert(chainEntries)
        .values({
          project_id: nextId,
          seq: 1,
          kind: 'note',
          title: '克隆项目',
          body: `从「${src.name}」克隆创建（含 ${srcCases.length} 案例、${srcDebates.length} 辩论、${srcZonings.length} 分区、${srcMassings.length} 体块、${srcStyles.length} 风格、${srcAssets.length} 素材），用于并行方案对比。`,
          created_at: ts,
        })
        .run();

      return nextId;
    });

    return this.get(createdId);
  }
}