// 风格服务的持久化层：算法在 core 的 metrics/style.ts，这里只读写库。
//
// AI 部分（scoreWithAI / 建议生成）依赖 generate()，属 P5。当前只走规则路径，
// 但把注入口留好：将来 P5 只需注入一个 AiPort，不用改这个文件的结构。
import { desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  offlineSuggestion,
  scoreStyle,
  type StyleCase,
  type StyleResult,
} from '@archai/core';
import { projects, styles } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { notFound } from '../../common/http-error.js';
import { parseJsonColumn } from '../../common/parse-json.js';
import { ChainService } from '../project/chain.service.js';

type Db = BetterSQLite3Database<typeof schema>;

function nowIso(): string {
  return new Date().toISOString();
}

export interface StyleRow {
  id: number;
  project_id: number;
  dims: string | null;
  leading: string | null;
  suggestion: string | null;
  mode: string | null;
  created_at: string | null;
}

export interface HydratedStyle extends Omit<StyleRow, 'dims' | 'leading'> {
  dims: unknown[];
  leading: string[];
}

function parseArray(raw: unknown): unknown[] {
  const value = parseJsonColumn(raw, [] as unknown[]);
  return Array.isArray(value) ? value : [];
}

export class StyleService {
  private readonly chain: ChainService;

  constructor(
    private readonly db: Db,
    chain?: ChainService,
  ) {
    this.chain = chain ?? new ChainService(db);
  }

  list(projectId: number): HydratedStyle[] {
    return this.db
      .select()
      .from(styles)
      .where(eq(styles.project_id, projectId))
      .orderBy(desc(styles.id))
      .all()
      .map((r) => this.hydrate(r as StyleRow));
  }

  get(id: number): HydratedStyle | null {
    const row = this.db.select().from(styles).where(eq(styles.id, id)).get();
    return row ? this.hydrate(row as StyleRow) : null;
  }

  private hydrate(row: StyleRow): HydratedStyle {
    return {
      ...row,
      dims: parseArray(row.dims),
      leading: parseArray(row.leading) as string[],
    };
  }

  /** 项目里的案例语料（供 style 打分用）。cases 模块未搬完前先用最小查询。 */
  private caseCorpus(projectId: number): StyleCase[] {
    type Row = { title: string | null; content: string | null };
    const rows = this.db
      .select({ title: schema.cases.title, content: schema.cases.content })
      .from(schema.cases)
      .where(eq(schema.cases.project_id, projectId))
      .all() as Row[];
    return rows.map((r) => ({ title: String(r.title ?? ''), content: String(r.content ?? '') }));
  }

  /** 规则评估：不经模型，只按关键词命中打分（可复现）。 */
  create(projectId: number, input: { enabledLabels?: readonly string[] } = {}): HydratedStyle {
    const project = this.db
      .select({ brief: projects.brief, site: projects.site })
      .from(projects)
      .where(eq(projects.id, projectId))
      .get();
    const brief = String(project?.brief ?? '');
    const site = String(project?.site ?? '');
    const cases = this.caseCorpus(projectId);

    const result: StyleResult = scoreStyle({ brief, site, cases }, input.enabledLabels ?? []);
    const suggestion = result.suggestion || offlineSuggestion(result.leading);

    const inserted = this.db
      .insert(styles)
      .values({
        project_id: projectId,
        dims: JSON.stringify(result.dims),
        leading: JSON.stringify(result.leading),
        suggestion,
        // 当前只有规则路径；P5 接上 AI 后这里会是 'ai'。
        mode: 'rule',
        created_at: nowIso(),
      })
      .returning({ id: styles.id })
      .get();
    this.touchProject(projectId);
    this.chain.append(projectId, {
      kind: 'style',
      title: '风格评估',
      body: `倾向：${result.leading.join('、') || '中性'}\n${result.note || ''}\n建议：${suggestion}`,
      refType: 'style',
      refId: inserted!.id,
    });
    return this.get(inserted!.id)!;
  }

  remove(id: number): { ok: true } {
    // 和别的删除接口保持一致：不存在就 404，而不是回一个「成功了」让人以为删掉了什么。
    const row = this.db.select({ id: styles.id }).from(styles).where(eq(styles.id, id)).get();
    if (!row) throw notFound('风格记录不存在');
    this.db.delete(styles).where(eq(styles.id, id)).run();
    return { ok: true };
  }

  private touchProject(projectId: number): void {
    if (!projectId) return;
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }
}