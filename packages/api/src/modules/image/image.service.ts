// 图片服务：库侧读写 + 本地缓存。纯函数（提取/分组/预设）在 core。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { GROUP_DEFS, GROUP_LABELS, autoTag, groupStoryboard } from '@archai/core';
import { images } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { HttpError, badRequest, notFound } from '../../common/http-error.js';
import { parseJsonColumn } from '../../common/parse-json.js';
import type { AppConfig, AppPaths } from '../../config.js';
import type { ImageFetcherPort } from './image.ports.js';

type Db = BetterSQLite3Database<typeof schema>;

function nowIso(): string {
  return new Date().toISOString();
}

/** 归一化 URL 后做指纹：同一张图带不同查询串要算同一张。 */
function normalizeUrl(src: string): string {
  try {
    const url = new URL(src);
    url.hash = '';
    url.search = '';
    return `${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return String(src);
  }
}

export function fingerprint(src: string): string {
  return createHash('sha256').update(normalizeUrl(src)).digest('hex');
}

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

export interface ImageRow {
  id: number;
  case_id: number | null;
  project_id: number | null;
  url: string | null;
  alt: string | null;
  context: string | null;
  auto_tags: string | null;
  group_type: string | null;
  group_source: string | null;
  group_reason: string | null;
  group_history: string | null;
  sort: number | null;
  status: string | null;
  cache_path: string | null;
  mime: string | null;
  bytes: number | null;
  created_at: string | null;
}

export interface HydratedImage {
  id: number;
  case_id: number | null;
  project_id: number | null;
  url: string;
  alt: string;
  context: string;
  auto_tags: string[];
  group_type: string;
  group_source: string;
  group_reason: string;
  group_history: { from: string; to: string; at: string; source: string; reason: string }[];
  sort: number;
  status: string;
  mime: string;
  bytes: number;
  created_at: string;
  cached: boolean;
}

export class ImageService {
  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
    private readonly paths: AppPaths,
    private readonly fetcher?: ImageFetcherPort,
  ) {}

  /** 本地缓存路径属于服务端细节，不返回给前端。 */
  private hydrate(row: ImageRow): HydratedImage {
    const tags = parseJsonColumn<unknown>(row.auto_tags, []);
    const history = parseJsonColumn<unknown>(row.group_history, []);
    return {
      id: row.id,
      case_id: row.case_id,
      project_id: row.project_id,
      url: String(row.url ?? ''),
      alt: String(row.alt ?? ''),
      context: String(row.context ?? ''),
      auto_tags: Array.isArray(tags) ? (tags as string[]) : [],
      group_type: String(row.group_type ?? '未归类'),
      group_source: row.group_source || 'auto',
      group_reason: String(row.group_reason ?? ''),
      group_history: Array.isArray(history) ? (history as HydratedImage['group_history']) : [],
      sort: Number(row.sort ?? 0),
      status: String(row.status ?? 'remote'),
      mime: String(row.mime ?? ''),
      bytes: Number(row.bytes ?? 0),
      created_at: String(row.created_at ?? ''),
      cached: Boolean(row.cache_path),
    };
  }

  private row(id: number): ImageRow {
    const row = this.db.select().from(images).where(eq(images.id, id)).get();
    if (!row) throw notFound('图片不存在');
    return row as ImageRow;
  }

  get(id: number): HydratedImage {
    return this.hydrate(this.row(id));
  }

  listByCase(caseId: number): HydratedImage[] {
    return this.db
      .select()
      .from(images)
      .where(eq(images.case_id, caseId))
      .orderBy(asc(images.sort), asc(images.id))
      .all()
      .map((r) => this.hydrate(r as ImageRow));
  }

  listByProject(projectId: number): HydratedImage[] {
    return this.db
      .select()
      .from(images)
      .where(eq(images.project_id, projectId))
      .orderBy(sql`${images.id} DESC`)
      .all()
      .map((r) => this.hydrate(r as ImageRow));
  }

  count(projectId: number): number {
    const row = this.db
      .select({ c: sql<number>`COUNT(*)` })
      .from(images)
      .where(eq(images.project_id, projectId))
      .get();
    return Number(row?.c ?? 0);
  }

  storyboard(caseId: number) {
    const list = this.listByCase(caseId);
    const groups = groupStoryboard(list);
    const ungrouped = list.filter((i) => !GROUP_DEFS.some((g) => g.label === i.group_type)).length;
    return {
      case_id: caseId,
      total: list.length,
      groups,
      ungrouped,
      judging: this.regroupCandidates(caseId),
    };
  }

  /** 复看：一张图最近一次人工改判之后，同案例里还有多少张没被改过。 */
  regroupCandidates(caseId: number) {
    const list = this.listByCase(caseId);
    const corrected = list.filter((image) => image.group_source === 'person');
    const pending = list.filter((image) => image.group_source !== 'person');
    return {
      case_id: caseId,
      total: list.length,
      corrected: corrected.length,
      pending: pending.length,
      lastCorrections: corrected
        .flatMap((image) => image.group_history.map((item) => ({ ...item, image_id: image.id, url: image.url })))
        .slice(-10)
        .reverse(),
    };
  }

  /**
   * 加一张图（按指纹去重）。
   *
   * 去重**只在本案例内**：不同案例引用同一张图是合理需求。
   * 返回 duplicate 而不是抛错 —— 抓取时重复是常态，不是异常。
   */
  add(input: {
    projectId: number;
    caseId: number;
    src: string;
    alt?: string;
    context?: string;
    sort?: number | null;
  }): { image: HydratedImage; duplicate: boolean } {
    const { projectId, caseId, src, alt = '', context = '', sort = null } = input;
    if (!src || !/^https?:\/\//i.test(src)) throw badRequest('图片地址无效');
    const fp = fingerprint(src);
    const dup = this.db
      .select()
      .from(images)
      .where(and(eq(images.case_id, caseId), eq(images.fingerprint, fp)))
      .get() as ImageRow | undefined;
    if (dup) return { image: this.hydrate(dup), duplicate: true };

    const { tags, group_type, reason } = autoTag({ alt, context, src });
    const maxSort = this.db
      .select({ s: sql<number>`COALESCE(MAX(${images.sort}), -1)` })
      .from(images)
      .where(eq(images.case_id, caseId))
      .get();
    const nextSort = sort ?? Number(maxSort?.s ?? -1) + 1;
    const inserted = this.db
      .insert(images)
      .values({
        case_id: caseId,
        project_id: projectId,
        url: src,
        // fingerprint 必须在这里写：漏了它库里全是空串，去重条件永远不成立，
        // 抓同一页面两次就会得到双份图。查询和写入用的必须是同一个 hash。
        fingerprint: fp,
        alt: String(alt || '').slice(0, 300),
        context: String(context || '').slice(0, 600),
        auto_tags: JSON.stringify(tags),
        group_type,
        sort: nextSort,
        status: 'remote',
        group_source: 'auto',
        group_reason: String(reason || '').slice(0, 200),
        group_history: '[]',
        created_at: nowIso(),
      })
      .returning({ id: images.id })
      .get();
    return { image: this.get(inserted!.id), duplicate: false };
  }

  /** 人工改判时留一条历史：从哪个组改到哪个组、什么时候、依据是什么。 */
  setGroup(id: number, groupType: string, options: { reason?: string } = {}): HydratedImage {
    if (!GROUP_LABELS.includes(groupType)) throw badRequest('未知的图组');
    const row = this.row(id);
    const history = parseJsonColumn<unknown>(row.group_history, []);
    const list = Array.isArray(history) ? history : [];
    list.push({
      from: row.group_type || '未归类',
      to: groupType,
      at: nowIso(),
      source: 'person',
      reason: String(options.reason || '').slice(0, 200),
    });
    this.db
      .update(images)
      .set({
        group_type: groupType,
        group_source: 'person',
        group_reason: String(options.reason || '').slice(0, 200),
        group_history: JSON.stringify(list.slice(-20)),
      })
      .where(eq(images.id, id))
      .run();
    return this.get(id);
  }

  update(id: number, patch: Record<string, unknown>): HydratedImage {
    const current = this.get(id);
    const groupType = (patch.group_type as string | undefined) ?? current.group_type;
    if (!GROUP_LABELS.includes(groupType)) throw badRequest('未知的图组');
    if (patch.group_type !== undefined && groupType !== current.group_type) {
      return this.setGroup(id, groupType, { reason: '在故事板里手动改判' });
    }
    const alt = patch.alt !== undefined ? String(patch.alt).slice(0, 300) : current.alt;
    const sort = patch.sort !== undefined ? Number(patch.sort) || 0 : current.sort;
    this.db.update(images).set({ alt, sort }).where(eq(images.id, id)).run();
    return this.get(id);
  }

  async remove(id: number): Promise<{ ok: true }> {
    const row = this.row(id);
    if (row.cache_path) await unlink(row.cache_path).catch(() => undefined);
    this.db.delete(images).where(eq(images.id, id)).run();
    return { ok: true };
  }

  /** 把远程图缓存到本地：热链失效或断网时故事板仍然可用。 */
  async cache(id: number): Promise<HydratedImage> {
    const row = this.row(id);
    if (row.cache_path) return this.get(id);
    if (!this.fetcher) throw new HttpError(503, '图片下载未接入：fetcher 端口尚未提供');
    const url = String(row.url ?? '');
    const res = await this.fetcher.fetchImage(url, {
      timeoutMs: this.config.fetchTimeoutMs,
      maxBytes: this.config.imageMaxBytes,
      headers: { Referer: new URL(url).origin },
    });
    if (!res.ok) throw new Error(`图片下载失败：HTTP ${res.status}`);
    const mime = String(res.contentType || '').split(';')[0]!.toLowerCase();
    if (!mime.startsWith('image/')) throw new Error('返回内容不是图片');
    if (res.buffer.length < 512) throw new Error('图片内容为空');
    const ext = EXT_BY_MIME[mime] ?? path.extname(new URL(url).pathname) ?? '.img';
    mkdirSync(path.join(this.paths.cache, 'images'), { recursive: true });
    const file = path.join(
      this.paths.cache,
      'images',
      `${createHash('sha1').update(url).digest('hex').slice(0, 16)}${ext}`,
    );
    await writeFile(file, res.buffer);
    this.db
      .update(images)
      .set({
        cache_path: file,
        mime,
        bytes: res.buffer.length,
        status: 'cached',
        fetched_at: nowIso(),
      })
      .where(eq(images.id, id))
      .run();
    return this.get(id);
  }

  /** 解析缓存图在当前机器上的路径，兼容跨平台迁移后的旧 cache_path。 */
  private resolveCachePath(rawPath: string | null | undefined): string | null {
    const raw = String(rawPath ?? '').trim();
    if (!raw) return null;
    if (existsSync(raw)) return raw;
    const base = raw.split(/[\\/]/).pop() ?? '';
    if (!base || base === '.' || base === '..') return null;
    const cacheRoot = path.resolve(this.paths.cache, 'images');
    const candidate = path.resolve(cacheRoot, base);
    if (!candidate.startsWith(`${cacheRoot}${path.sep}`)) return null;
    return existsSync(candidate) ? candidate : null;
  }

  /**
   * 取可发送的本地文件，必要时先下载。
   *
   * cache_path 只是「曾经缓存过」的标记：缓存目录被手动清空、或换了机器恢复数据库之后，
   * 路径还在但文件已经不在了。优先按文件名回退到当前 cache/images 目录；仍不存在时再清标记重下。
   */
  async ensureFile(id: number): Promise<{ file: string; mime: string }> {
    const row = this.row(id);
    const resolved = this.resolveCachePath(row.cache_path);
    if (resolved) {
      return { file: resolved, mime: String(row.mime ?? 'application/octet-stream') };
    }
    if (row.cache_path) {
      this.db.update(images).set({ cache_path: '', status: 'remote' }).where(eq(images.id, id)).run();
    }
    const updated = await this.cache(id);
    const fresh = this.row(id);
    return { file: String(fresh.cache_path ?? ''), mime: updated.mime || 'application/octet-stream' };
  }
}