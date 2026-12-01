// 素材库：登记建模/出图要复用的文件、链接与参考。
import { desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { assets, projects } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { badRequest, notFound } from '../../common/http-error.js';
import { parseJsonColumn } from '../../common/parse-json.js';
import { ChainService } from '../project/chain.service.js';

type Db = BetterSQLite3Database<typeof schema>;

export const ASSET_KINDS = [
  { key: 'image', label: '图片' },
  { key: 'model', label: '模型' },
  { key: 'drawing', label: '图纸' },
  { key: 'reference', label: '参考资料' },
  { key: 'link', label: '链接' },
] as const;

const ASSET_KEYS = ASSET_KINDS.map((k) => k.key) as unknown as string[];

function nowIso(): string {
  return new Date().toISOString();
}

function hydrate(row: Record<string, unknown>): Record<string, unknown> {
  const tags = parseJsonColumn(row.tags, [] as unknown[]);
  return { ...row, tags: Array.isArray(tags) ? tags : [] };
}

export class AssetService {
  private readonly chain: ChainService;

  constructor(
    private readonly db: Db,
    chain?: ChainService,
  ) {
    this.chain = chain ?? new ChainService(db);
  }

  list(projectId: number) {
    return this.db
      .select()
      .from(assets)
      .where(eq(assets.project_id, projectId))
      .orderBy(desc(assets.id))
      .all()
      .map((r) => hydrate(r as Record<string, unknown>));
  }

  create(
    projectId: number,
    input: { name?: unknown; kind?: string; path?: string; url?: string; note?: string; tags?: unknown } = {},
  ) {
    const { name, kind = 'image', path = '', url = '', note = '', tags = [] } = input;
    const cleanName = String(name || '').trim();
    if (!cleanName) throw badRequest('素材名称不能为空');
    // 和 update 用同一套判定：不合法的类型直接退回 400，不静默改成「参考资料」，
    // 否则用户选的值被悄悄换掉，还看不出来。
    if (!ASSET_KEYS.includes(kind)) throw badRequest('素材类型不在可选范围内');
    const inserted = this.db
      .insert(assets)
      .values({
        project_id: projectId,
        name: cleanName.slice(0, 120),
        kind,
        path: String(path || '').slice(0, 1000),
        url: String(url || '').slice(0, 1000),
        note: String(note || '').slice(0, 600),
        tags: JSON.stringify(Array.isArray(tags) ? tags.map(String).slice(0, 12) : []),
        created_at: nowIso(),
      })
      .returning({ id: assets.id })
      .get();
    this.touchProject(projectId);
    this.chain.append(projectId, {
      kind: 'asset',
      title: '登记素材',
      body: cleanName,
      refType: 'asset',
      refId: inserted!.id,
    });
    return this.get(inserted!.id);
  }

  private get(id: number) {
    const row = this.db.select().from(assets).where(eq(assets.id, id)).get();
    if (!row) throw notFound('素材不存在');
    return hydrate(row as Record<string, unknown>);
  }

  update(id: number, patch: Record<string, unknown>) {
    const current = this.get(id);
    const name = patch.name !== undefined ? String(patch.name).trim() : String(current.name ?? '');
    if (!name) throw badRequest('素材名称不能为空');
    // 新建时校验过 kind，改的时候也要校验：否则前端选择框会被写进一个不存在的类型，
    // 列表里这一行的类型标签就变成空白。
    const kind =
      patch.kind === undefined
        ? String(current.kind ?? '')
        : ASSET_KEYS.includes(String(patch.kind))
          ? String(patch.kind)
          : null;
    if (!kind) throw badRequest('素材类型不在可选范围内');
    const currentTags = parseJsonColumn(current.tags, [] as unknown[]);
    this.db
      .update(assets)
      .set({
        name: name.slice(0, 120),
        kind,
        path: patch.path !== undefined ? String(patch.path).slice(0, 1000) : String(current.path ?? ''),
        url: patch.url !== undefined ? String(patch.url).slice(0, 1000) : String(current.url ?? ''),
        note: patch.note !== undefined ? String(patch.note).slice(0, 600) : String(current.note ?? ''),
        tags: JSON.stringify(Array.isArray(patch.tags) ? patch.tags.map(String) : currentTags),
      })
      .where(eq(assets.id, id))
      .run();
    this.touchProject(Number(current.project_id));
    return this.get(id);
  }

  remove(id: number): { ok: true } {
    this.get(id);
    this.db.delete(assets).where(eq(assets.id, id)).run();
    return { ok: true };
  }

  private touchProject(projectId: number): void {
    if (!projectId) return;
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }
}