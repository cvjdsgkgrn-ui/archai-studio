// 思维链：追加式记录。每次生成/修改都留一条，可追溯、可导出。
import { asc, eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { chainEntries, projects } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { notFound } from '../../common/http-error.js';

type Db = BetterSQLite3Database<typeof schema>;

export const CHAIN_KINDS = [
  { key: 'brief', label: '任务书' },
  { key: 'case', label: '案例' },
  { key: 'debate', label: '辩论' },
  { key: 'zoning', label: '分区' },
  { key: 'model', label: '体块' },
  { key: 'style', label: '风格' },
  { key: 'asset', label: '素材' },
  { key: 'note', label: '笔记' },
] as const;

const KIND_KEYS = new Set<string>(CHAIN_KINDS.map((k) => k.key));

function nowIso(): string {
  return new Date().toISOString();
}

export interface AppendInput {
  kind?: string;
  title?: string;
  body?: string;
  refType?: string;
  refId?: number | null;
}

export class ChainService {
  constructor(private readonly db: Db) {}

  count(projectId: number): number {
    const row = this.db
      .select({ c: sql<number>`COUNT(*)` })
      .from(chainEntries)
      .where(eq(chainEntries.project_id, projectId))
      .get();
    return Number(row?.c ?? 0);
  }

  list(projectId: number) {
    return this.db
      .select()
      .from(chainEntries)
      .where(eq(chainEntries.project_id, projectId))
      .orderBy(asc(chainEntries.seq), asc(chainEntries.id))
      .all();
  }

  append(projectId: number, input: AppendInput = {}) {
    const { kind = 'note', title = '', body = '', refType = '', refId = null } = input;
    const maxSeq = this.db
      .select({ s: sql<number>`COALESCE(MAX(${chainEntries.seq}), 0)` })
      .from(chainEntries)
      .where(eq(chainEntries.project_id, projectId))
      .get();
    const seq = Number(maxSeq?.s ?? 0) + 1;
    const ts = nowIso();
    const inserted = this.db
      .insert(chainEntries)
      .values({
        project_id: projectId,
        seq,
        // 未知 kind 落回 note：前端传了脏值不该让整条记录写不进去。
        kind: KIND_KEYS.has(kind) ? kind : 'note',
        title: String(title || '').slice(0, 200),
        body: String(body || '').slice(0, 12000),
        ref_type: String(refType || ''),
        ref_id: refId || null,
        created_at: ts,
      })
      .returning({ id: chainEntries.id })
      .get();
    this.touch(projectId);
    return this.db.select().from(chainEntries).where(eq(chainEntries.id, inserted!.id)).get();
  }

  remove(id: number): { ok: true } {
    const row = this.db.select().from(chainEntries).where(eq(chainEntries.id, id)).get();
    if (!row) throw notFound('记录不存在');
    this.db.delete(chainEntries).where(eq(chainEntries.id, id)).run();
    return { ok: true };
  }

  private touch(projectId: number): void {
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }
}
