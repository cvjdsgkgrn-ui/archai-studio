// 体块服务：算法全在 @archai/core，这里只做「读库 → 调 core → 落库 → 写链」。
//
// 与 zoning.service 同一条规矩：不重算几何。
// buildObjPerFloor / buildObjEnvelope / buildAxo / buildSection / buildRules
// 都已经在 P2 做过字节级对照，这里再算一遍就是两份真源。
import { desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  attachLevels,
  buildAxo,
  buildObjEnvelope,
  buildObjPerFloor,
  buildRules,
  buildSection,
  deriveBlocks,
  normalizeBlocks,
  normalizeBlocksWithAdjustments,
  normalizeLevels,
  siteOf,
  siteOfMassing,
  type ClampAdjustment,
  type MassingBlock,
  type StoredLevel,
  type ZoningSiteInfo,
  type ZoningLike,
  type SiteInfo,
} from '@archai/core';
import { massings, projects } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { HttpError, badRequest, notFound } from '../../common/http-error.js';
import { parseJsonColumn } from '../../common/parse-json.js';
import { ZoningService } from '../zoning/zoning.service.js';
import { ChainService } from '../project/chain.service.js';

type Db = BetterSQLite3Database<typeof schema>;

function nowIso(): string {
  return new Date().toISOString();
}

export interface MassingRow {
  id: number;
  project_id: number;
  zoning_id: number | null;
  name: string | null;
  blocks: string | null;
  rules: string | null;
  levels: string | null;
  revision: number | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface HydratedMassing extends Omit<MassingRow, 'blocks' | 'rules' | 'levels'> {
  blocks: MassingBlock[];
  rules: Record<string, unknown>;
  levels: StoredLevel[];
  total_floor_area: number;
}

export interface MassingUpdateResult extends HydratedMassing {
  /** 本次 PATCH 中被后端夹紧的字段；没有越界就是空数组。 */
  adjustments: ClampAdjustment[];
}

export interface MassingExports {
  obj: string;
  objEnvelope: string;
  axo: string;
  section: string;
  sectionEw: string;
  rules: Record<string, unknown>;
}

export class MassingService {
  private readonly chain: ChainService;

  constructor(
    private readonly db: Db,
    private readonly zoning: ZoningService,
    chain?: ChainService,
  ) {
    this.chain = chain ?? new ChainService(db);
  }

  list(projectId: number): HydratedMassing[] {
    return this.db
      .select()
      .from(massings)
      .where(eq(massings.project_id, projectId))
      .orderBy(desc(massings.id))
      .all()
      .map((r) => this.hydrate(r as MassingRow));
  }

  get(id: number): HydratedMassing {
    const row = this.db.select().from(massings).where(eq(massings.id, id)).get();
    if (!row) throw notFound('体块模型不存在');
    return this.hydrate(row as MassingRow);
  }

  private hydrate(row: MassingRow): HydratedMassing {
    let blocks = parseJsonColumn(row.blocks, [] as MassingBlock[]);
    const rules = parseJsonColumn(row.rules, {} as Record<string, unknown>);
    let levels = parseJsonColumn(row.levels, [] as StoredLevel[]);
    if (!Array.isArray(levels)) levels = [];
    // 旧记录没有 levels 列：按 baseElev 现推一份，读出来就能用，不要求用户重建数据。
    if (!levels.length) {
      const attached = attachLevels(blocks, []);
      blocks = attached.blocks as MassingBlock[];
      levels = attached.levels as StoredLevel[];
    }
    const summary = rules.summary as { gfa?: number } | undefined;
    return { ...row, blocks, rules, levels, total_floor_area: summary?.gfa || 0 };
  }

  /**
   * 生成体块。
   *
   * 分区选择规则照抄 legacy：显式 zoningId 优先，否则取项目最新一版；
   * 都没有就 400 而不是静默建一份空记录 —— 空记录让用户点进去只看到空图，
   * 比直接报错难查得多。
   */
  create(
    projectId: number,
    input: {
      zoningId?: number | null;
      blocks?: unknown;
      name?: string;
      brief?: string;
    } = {},
  ): HydratedMassing {
    // brief 在 legacy 的 deriveBlocks 里是未使用的旧签名参数，核心算法不读它。
    // 这里保留入参（前端仍在传）但不解构，避免 lint 报「赋值未使用」。
    const { zoningId = null, blocks = null, name = '' } = input;
    // 只读一次库：zoning.get 已经把 zones 归一化好了，不需要再 hydrate 一遍（那会多画一次 SVG）。
    let zoning = zoningId ? this.zoning.get(zoningId) : null;
    if (!zoning) {
      const row = this.db
        .select({ id: schema.zonings.id })
        .from(schema.zonings)
        .where(eq(schema.zonings.project_id, projectId))
        .orderBy(desc(schema.zonings.id))
        .get();
      zoning = row ? this.zoning.get(row.id) : null;
    }
    if (!zoning) throw new HttpError(400, '还没有分区，请先在「分区」里生成一版');
    if (Number(zoning.project_id) !== Number(projectId)) {
      throw new HttpError(400, '这个分区属于别的项目，不能在当前项目里生成体块');
    }
    // deriveBlocks 要读 zones 才能出体块；只传宽深会得到「没有可建体量」。
    // siteOf 也要 site_data 里的竖向信息，所以整行透传。
    const zoningForSite = {
      site_w: zoning.site_w,
      site_d: zoning.site_d,
      site_area: zoning.site_area,
      site_data: zoning.site_data as { vertical?: Record<string, unknown> | null },
      zones: zoning.zones,
    };
    const site = siteOf(zoningForSite as unknown as ZoningSiteInfo as unknown as ZoningLike);

    let nextBlocks: MassingBlock[];
    if (Array.isArray(blocks) && blocks.length) {
      MassingService.assertBlocksInput(blocks);
      nextBlocks = normalizeBlocks(blocks as MassingBlock[], site) as MassingBlock[];
    } else {
      nextBlocks = deriveBlocks(zoningForSite as never).blocks as MassingBlock[];
      nextBlocks = normalizeBlocks(nextBlocks, site) as MassingBlock[];
    }

    // 只有广场和绿地的分区抬不出体块。早先会静默建出一份 0 体块的记录，
    // 用户点进去只看到空图，所以这里直接说清楚缺什么。
    if (!nextBlocks.length) {
      throw new HttpError(400, '这个分区里没有可建体量（只有广场或绿地），先把主体功能划成建筑体量再生成体块');
    }

    const modelName = String(name || `${zoning.name || '体块'} 灰盒`).slice(0, 80);
    // 生成时按 baseElev 自动挂 Level：之后改 Level 标高就能整层联动。
    const attached = attachLevels(nextBlocks, []);
    nextBlocks = attached.blocks as MassingBlock[];
    const levels = attached.levels as StoredLevel[];
    const rules = buildRules(nextBlocks, site, modelName, levels) as unknown as Record<string, unknown>;
    const ts = nowIso();
    const inserted = this.db
      .insert(massings)
      .values({
        project_id: projectId,
        zoning_id: zoning.id,
        name: modelName,
        blocks: JSON.stringify(nextBlocks),
        rules: JSON.stringify(rules),
        levels: JSON.stringify(levels),
        revision: 1,
        created_at: ts,
        updated_at: ts,
      })
      .returning({ id: massings.id })
      .get();
    this.touchProject(projectId);
    const summary = rules.summary as { maxHeight?: number; far?: number } | undefined;
    this.chain.append(projectId, {
      kind: 'model',
      title: '生成体块',
      body: `${modelName}：${nextBlocks.length} 个体块，最高 ${summary?.maxHeight} m，估算容积率 ${summary?.far}。${String(rules.tip ?? '')}`,
      refType: 'massing',
      refId: inserted!.id,
    });
    return this.get(inserted!.id);
  }

  /** 取体块的基地尺寸：先看它挂的分区，分区没了就退回生成时写进 rules.site 的快照。 */
  private siteFor(massing: HydratedMassing): SiteInfo {
    const zoning = massing.zoning_id ? this.zoning.find(massing.zoning_id) : null;
    // 注意：查不到时必须传 undefined 让 core 走 rules.site 快照；
    // 传一个「宽深都为 null 的假分区」会让 siteOf 回落到 80×60，
    // 于是 OBJ 红线、轴测底图、容积率全按假基地算 —— 正是 legacy 注释里记的那个坑。
    return siteOfMassing(
      { rules: massing.rules as { site?: Record<string, unknown> } },
      zoning
        ? ({
            site_w: zoning.site_w,
            site_d: zoning.site_d,
            site_area: zoning.site_area,
            site_data: zoning.site_data,
          } as unknown as ZoningSiteInfo as unknown as ZoningLike)
        : null,
    );
  }

  update(id: number, patch: Record<string, unknown>): MassingUpdateResult {
    const current = this.get(id);
    const site = this.siteFor(current);
    if (patch.blocks !== undefined && patch.blocks !== null) MassingService.assertBlocksInput(patch.blocks);
    const normalized = normalizeBlocksWithAdjustments(
      Array.isArray(patch.blocks) ? (patch.blocks as MassingBlock[]) : current.blocks,
      site,
    );
    let blocks = normalized.blocks;
    const adjustments = patch.blocks === undefined || patch.blocks === null ? [] : normalized.adjustments;
    // Level 可以先改：改完再拿它去解析构件的 baseElev，这样「改标高整层跟着动」才成立。
    const levels = normalizeLevels(
      patch.levels !== undefined ? patch.levels : current.levels,
      blocks,
    ) as StoredLevel[];
    const attached = attachLevels(blocks, levels);
    blocks = attached.blocks as MassingBlock[];
    const name = patch.name !== undefined ? String(patch.name).slice(0, 80) : (current.name ?? '');
    const rules = buildRules(blocks, site, name, attached.levels as StoredLevel[]) as unknown as Record<
      string,
      unknown
    >;

    const existingFormMeta =
      current.rules.formMeta && typeof current.rules.formMeta === 'object'
        ? (current.rules.formMeta as Record<string, unknown>)
        : undefined;
    const incomingFormMeta =
      patch.form_meta && typeof patch.form_meta === 'object' && !Array.isArray(patch.form_meta)
        ? (patch.form_meta as Record<string, unknown>)
        : undefined;
    const mergedFormMeta =
      existingFormMeta || incomingFormMeta
        ? { ...(existingFormMeta ?? {}), ...(incomingFormMeta ?? {}) }
        : undefined;
    if (mergedFormMeta) {
      rules.formMeta = mergedFormMeta;
    }

    // 若本次标记为主推方案，则清除同项目其他体块的主推标记，确保唯一主推草模。
    if (incomingFormMeta?.preferred === true) {
      const siblings = this.list(Number(current.project_id));
      for (const sibling of siblings) {
        if (sibling.id === id) continue;
        const sibMeta = sibling.rules.formMeta as Record<string, unknown> | undefined;
        if (sibMeta?.preferred) {
          const nextRules = {
            ...sibling.rules,
            formMeta: { ...sibMeta, preferred: false },
          };
          this.db
            .update(massings)
            .set({ rules: JSON.stringify(nextRules) })
            .where(eq(massings.id, sibling.id))
            .run();
        }
      }
    }

    this.db
      .update(massings)
      .set({
        name,
        blocks: JSON.stringify(blocks),
        rules: JSON.stringify(rules),
        levels: JSON.stringify(attached.levels),
        revision: (Number(current.revision) || 1) + 1,
        updated_at: nowIso(),
      })
      .where(eq(massings.id, id))
      .run();
    this.touchProject(Number(current.project_id));
    return { ...this.get(id), adjustments };
  }

  duplicate(id: number): HydratedMassing {
    const src = this.get(id);
    const copyName = `${src.name || '体块方案'} 副本`.slice(0, 80);
    const nextRules = { ...src.rules };
    if (nextRules.formMeta && typeof nextRules.formMeta === 'object') {
      nextRules.formMeta = {
        ...(nextRules.formMeta as Record<string, unknown>),
        preferred: false,
      };
    }
    const ts = nowIso();
    const inserted = this.db
      .insert(massings)
      .values({
        project_id: src.project_id,
        zoning_id: src.zoning_id,
        name: copyName,
        blocks: JSON.stringify(src.blocks),
        rules: JSON.stringify(nextRules),
        levels: JSON.stringify(src.levels),
        revision: 1,
        created_at: ts,
        updated_at: ts,
      })
      .returning({ id: massings.id })
      .get();
    this.touchProject(Number(src.project_id));
    this.chain.append(Number(src.project_id), {
      kind: 'model',
      title: '复制体块方案',
      body: `基于「${src.name || '体块'}」创建形体草模分支「${copyName}」（${src.blocks.length} 块）。`,
      refType: 'massing',
      refId: inserted!.id,
    });
    return this.get(inserted!.id);
  }

  remove(id: number): { ok: true; deleted: number } {
    const row = this.get(id);
    this.db.delete(massings).where(eq(massings.id, id)).run();
    return { ok: true, deleted: Number(row.id) };
  }

  /** 全部导出：两种 OBJ + 轴测 + 两张剖面 + 规则。 */
  exports(id: number): MassingExports {
    const massing = this.get(id);
    const site = this.siteFor(massing);
    return {
      // 两种 OBJ 都给：obj 是逐层出块（与 GFA 口径一致），objEnvelope 保住 8 点 6 面。
      obj: buildObjPerFloor(massing.blocks, site, massing.name ?? 'massing'),
      objEnvelope: buildObjEnvelope(massing.blocks, site, massing.name ?? 'massing'),
      axo: buildAxo(massing.blocks, site, massing.name ?? 'massing'),
      // 剖面：两条都出——横剖与纵剖，各自自动选能切到最多体块的切线。
      section: buildSection(massing.blocks, site, massing.name ?? 'massing', { direction: 'ns' }).svg,
      sectionEw: buildSection(massing.blocks, site, massing.name ?? 'massing', { direction: 'ew' }).svg,
      rules: buildRules(massing.blocks, site, massing.name ?? 'massing', massing.levels) as unknown as Record<
        string,
        unknown
      >,
    };
  }

  private touchProject(projectId: number): void {
    if (!projectId) return;
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }

  private static assertBlocksInput(blocks: unknown): void {
    if (!Array.isArray(blocks)) throw badRequest('体块数据必须是数组');
    if (blocks.some((b) => !b || typeof b !== 'object' || Array.isArray(b))) {
      throw badRequest('体块数据里有一项不是有效对象');
    }
    if (!blocks.length) throw badRequest('至少要保留一个体块，否则导出的模型是空的');
  }
}