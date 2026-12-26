// 案例服务：网页抓取或手动录入，自动分类，正文图片进故事板，多源检索初筛与批量采纳。
//
// 分类的**维度定义与关键词打分在 core**（metrics/classifier.ts），
// AI 打分在这里（要调模型）。
import { desc, eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  classificationFromAi,
  heuristicClassify,
  type ClassifyResult,
} from '@archai/core';
import { cases, projects } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { HttpError, badRequest, notFound } from '../../common/http-error.js';
import { ChainService } from '../project/chain.service.js';
import type { CaseAiPort, CaseCrawlerPort, ImagePort } from './case.ports.js';
import {
  discoverCases,
  type CaseDiscoveryCandidate,
  type DiscoverCasesResult,
  type DiscoverySourceId,
} from './case-discovery.js';

type Db = BetterSQLite3Database<typeof schema>;

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * 解析库里存成 TEXT 的 JSON 列，解不开就用默认值。
 *
 * 单独抽出来是因为这个「let 初值 + try/catch 双赋值」的写法我在这几个模块里反复写过，
 * 每次都要被 no-useless-assignment 抓一遍，而且每处都可能写得不一致。
 */
function parseJsonColumn<T>(raw: unknown, fallback: T): T {
  try {
    const value = JSON.parse(String(raw ?? '')) as unknown;
    return (value ?? fallback) as T;
  } catch {
    return fallback;
  }
}

function asText(value: unknown): string | null {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : null;
}

function sourceOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export interface CaseRow {
  id: number;
  project_id: number | null;
  title: string | null;
  url: string | null;
  source: string | null;
  content: string | null;
  note: string | null;
  tags: string | null;
  external_meta: string | null;
  category_shape: string | null;
  category_function: string | null;
  created_at: string | null;
}

export interface HydratedCase extends Omit<CaseRow, 'tags' | 'external_meta'> {
  id: number;
  tags: string[];
  external_meta: Record<string, unknown>;
  image_count?: number;
  cover_image_id?: number | null;
}

function hydrate(row: CaseRow & { id: number }): HydratedCase {
  const tags = parseJsonColumn(row.tags, [] as string[]);
  const meta = parseJsonColumn(row.external_meta, {} as Record<string, unknown>);
  return {
    ...row,
    tags: Array.isArray(tags) ? tags : [],
    external_meta: meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : {},
  };
}

export class CaseService {
  private readonly chain: ChainService;

  constructor(
    private readonly db: Db,
    chain?: ChainService,
    private readonly ai?: CaseAiPort,
    private readonly crawler?: CaseCrawlerPort,
    private readonly images?: ImagePort,
  ) {
    this.chain = chain ?? new ChainService(db);
  }

  list(projectId: number): HydratedCase[] {
    const rows = this.db
      .select({
        id: cases.id,
        project_id: cases.project_id,
        title: cases.title,
        url: cases.url,
        source: cases.source,
        content: cases.content,
        note: cases.note,
        tags: cases.tags,
        external_meta: cases.external_meta,
        category_shape: cases.category_shape,
        category_function: cases.category_function,
        created_at: cases.created_at,
        // 必须写全表名 cases.id：Drizzle 把 ${cases.id} 渲染成不带表名的 "id"，
        // 相关子查询里会被绑到内层表 images.id，条件退化成 i.case_id = i.id。
        image_count: sql<number>`(SELECT COUNT(*) FROM images i WHERE i.case_id = cases.id)`,
        cover_image_id: sql<number | null>`(SELECT i.id FROM images i WHERE i.case_id = cases.id ORDER BY i.sort ASC, i.id ASC LIMIT 1)`,
      })
      .from(cases)
      .where(eq(cases.project_id, projectId))
      .orderBy(desc(cases.id))
      .all();
    return rows.map((r) => hydrate(r as unknown as CaseRow & { id: number }));
  }

  get(id: number): HydratedCase {
    const row = this.db
      .select({
        id: cases.id,
        project_id: cases.project_id,
        title: cases.title,
        url: cases.url,
        source: cases.source,
        content: cases.content,
        note: cases.note,
        tags: cases.tags,
        external_meta: cases.external_meta,
        category_shape: cases.category_shape,
        category_function: cases.category_function,
        created_at: cases.created_at,
        image_count: sql<number>`(SELECT COUNT(*) FROM images i WHERE i.case_id = cases.id)`,
        cover_image_id: sql<number | null>`(SELECT i.id FROM images i WHERE i.case_id = cases.id ORDER BY i.sort ASC, i.id ASC LIMIT 1)`,
      })
      .from(cases)
      .where(eq(cases.id, id))
      .get();
    if (!row) throw notFound('案例不存在');
    return hydrate(row as unknown as CaseRow & { id: number });
  }

  async create(
    projectId: number,
    input: {
      title?: unknown;
      url?: unknown;
      source?: unknown;
      content?: unknown;
      note?: unknown;
      tags?: unknown;
      external_meta?: unknown;
      category_shape?: unknown;
      category_function?: unknown;
      coverUrl?: unknown;
      classify?: boolean;
    } = {},
  ): Promise<HydratedCase> {
    const {
      title,
      url = '',
      source,
      content = '',
      note = '',
      tags,
      external_meta,
      category_shape,
      category_function,
      coverUrl,
      classify = true,
    } = input;
    // 任意一个文本字段传对象都会变成 "[object Object]" 存进库，先在入口挡掉。
    if ([title, url, content, note].some((v) => asText(v) === null)) {
      throw badRequest('案例的标题、链接、正文、备注都必须是文本');
    }
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) throw badRequest('案例标题不能为空');
    const cleanTags = Array.isArray(tags)
      ? tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
      : [];
    const metaObj: Record<string, unknown> =
      external_meta && typeof external_meta === 'object' && !Array.isArray(external_meta)
        ? { ...(external_meta as Record<string, unknown>) }
        : {};
    const cleanCover = typeof coverUrl === 'string' ? coverUrl.trim() : '';
    if (cleanCover && !metaObj.coverUrl) metaObj.coverUrl = cleanCover;
    const cleanSource =
      typeof source === 'string' && source.trim()
        ? source.trim().slice(0, 80)
        : sourceOf(String(url || ''));
    const inserted = this.db
      .insert(cases)
      .values({
        project_id: projectId,
        title: cleanTitle.slice(0, 200),
        url: String(url || '').slice(0, 1000),
        source: cleanSource,
        content: String(content || '').slice(0, 20000),
        note: String(note || '').slice(0, 1000),
        tags: JSON.stringify(cleanTags),
        external_meta: JSON.stringify(metaObj),
        category_shape: typeof category_shape === 'string' ? category_shape.slice(0, 40) : '',
        category_function: typeof category_function === 'string' ? category_function.slice(0, 40) : '',
        created_at: nowIso(),
      })
      .returning({ id: cases.id })
      .get();
    if (cleanCover && /^https?:\/\//i.test(cleanCover)) {
      try {
        this.addImage({ projectId, caseId: inserted!.id, src: cleanCover, alt: cleanTitle });
      } catch {
        /* 封面入库失败不影响案例主记录 */
      }
    }
    this.touchProject(projectId);
    // 之前这里没 await：接口先返回，分类结果晚一步才落库，用户看到的是空分类，
    // 分类过程抛错时还会变成没人接的 unhandledRejection。
    if (classify && (!category_shape || !category_function)) {
      await this.applyClassification(inserted!.id).catch(() => undefined);
    }
    this.chain.append(projectId, {
      kind: 'case',
      title: '新增案例',
      body: `${cleanTitle}${url ? `（${String(url)}）` : ''}`,
      refType: 'case',
      refId: inserted!.id,
    });
    return this.get(inserted!.id);
  }

  /** 多源检索与 AI/规则初筛：仅返回临时候选池，不直接污染正式案例库。 */
  async discover(
    projectId: number,
    input: {
      keywordsZh?: string[];
      keywordsEn?: string[];
      stylePrompt?: string;
      sources?: DiscoverySourceId[];
      customUrls?: string[];
    } = {},
  ): Promise<DiscoverCasesResult> {
    const existing = this.list(projectId);
    return discoverCases({
      keywordsZh: Array.isArray(input.keywordsZh) ? input.keywordsZh.map(String) : [],
      keywordsEn: Array.isArray(input.keywordsEn) ? input.keywordsEn.map(String) : [],
      stylePrompt: typeof input.stylePrompt === 'string' ? input.stylePrompt : '',
      sources: Array.isArray(input.sources) ? input.sources : ['archdaily-cn', 'gooood', 'builtin'],
      customUrls: Array.isArray(input.customUrls) ? input.customUrls.map(String) : [],
      existingUrls: existing.map((c) => String(c.url ?? '')).filter(Boolean),
      existingTitles: existing.map((c) => String(c.title ?? '')).filter(Boolean),
      timeoutMs: 8_000,
      maxBytes: 2_000_000,
    });
  }

  /** 批量采纳候选池中的案例进入项目正式案例库（自动去重并尽量补抓正文与封面图）。 */
  async adopt(
    projectId: number,
    candidates: Partial<CaseDiscoveryCandidate>[],
  ): Promise<{ adopted: HydratedCase[]; skipped: number }> {
    if (!Array.isArray(candidates) || candidates.length === 0) {
      throw badRequest('请先勾选至少一个候选案例');
    }
    const existing = this.list(projectId);
    const existingUrlSet = new Set(
      existing.map((c) => String(c.url ?? '').trim().toLowerCase().replace(/\/+$/, '')).filter(Boolean),
    );
    const existingTitleSet = new Set(
      existing.map((c) => String(c.title ?? '').trim().toLowerCase()).filter(Boolean),
    );

    const adopted: HydratedCase[] = [];
    let skipped = 0;
    for (const cand of candidates.slice(0, 12)) {
      const title = String(cand.title ?? '').trim();
      const url = String(cand.url ?? '').trim();
      const normUrl = url.toLowerCase().replace(/\/+$/, '');
      const normTitle = title.toLowerCase();
      if (!title) {
        skipped += 1;
        continue;
      }
      if ((normUrl && existingUrlSet.has(normUrl)) || existingTitleSet.has(normTitle)) {
        skipped += 1;
        continue;
      }

      let content = String(cand.summary ?? '').trim();
      let coverUrl = String(cand.coverUrl ?? '').trim();
      const extraImages: { src: string; alt?: string }[] = [];

      // 外部文章 URL 在采纳时顺带尝试抓一次全文与主图，失败则保留候选摘要不阻塞入库
      if (url && /^https?:\/\//i.test(url) && this.crawler) {
        try {
          const page = await this.crawler.fetchCase(url);
          if (page.content && page.content.length > content.length) content = page.content;
          if (!coverUrl && page.images[0]?.src) coverUrl = page.images[0].src;
          for (const img of page.images.slice(0, 4)) extraImages.push(img);
        } catch {
          /* 抓全文失败时保留候选摘要 */
        }
      }

      const externalMeta: Record<string, unknown> = {
        ...(coverUrl ? { coverUrl } : {}),
        ...(cand.architect ? { architect: cand.architect } : {}),
        ...(cand.location ? { location: cand.location } : {}),
        ...(cand.area ? { area: cand.area } : {}),
        ...(cand.year ? { year: cand.year } : {}),
        ...(cand.massingStrategy ? { massingStrategy: cand.massingStrategy } : {}),
        ...(cand.circulationStrategy ? { circulationStrategy: cand.circulationStrategy } : {}),
        ...(cand.facadeStrategy ? { facadeStrategy: cand.facadeStrategy } : {}),
        ...(cand.takeaways ? { takeaways: cand.takeaways } : {}),
        ...(cand.matchReason ? { matchReason: cand.matchReason } : {}),
      };

      const created = await this.create(projectId, {
        title,
        url,
        source: cand.source || sourceOf(url) || '案例抓取',
        content,
        note: cand.takeaways || cand.matchReason || '',
        tags: Array.isArray(cand.tags) ? cand.tags : [],
        external_meta: externalMeta,
        category_shape: cand.categoryShape && cand.categoryShape !== '待定' ? cand.categoryShape : '',
        category_function:
          cand.categoryFunction && cand.categoryFunction !== '待定' ? cand.categoryFunction : '',
        coverUrl,
        classify: true,
      });
      for (const img of extraImages) {
        try {
          this.addImage({ projectId, caseId: created.id, src: img.src, alt: img.alt });
        } catch {
          /* 单图失败跳过 */
        }
      }
      adopted.push(this.get(created.id));
      if (normUrl) existingUrlSet.add(normUrl);
      existingTitleSet.add(normTitle);
    }
    return { adopted, skipped };
  }

  /** 分类：有关键词路径（core，可复现）与 AI 路径（需注入端口）。 */
  async applyClassification(caseId: number): Promise<HydratedCase & { classification: ClassifyResult }> {
    const item = this.get(caseId);
    const fallback = heuristicClassify(String(item.content ?? ''), String(item.title ?? ''));

    let result: ClassifyResult = fallback;
    // 没有 AI 端口、或端口说自己是离线模式，就走关键词 —— 不假装调过模型。
    if (this.ai && !this.ai.isOffline()) {
      const source = [item.title, item.content].filter(Boolean).join('\n').slice(0, 2500);
      const payload = await this.ai
        .classify({ source, shapeLabels: [], functionLabels: [] })
        .catch(() => null);
      result = classificationFromAi(payload, fallback);
    }

    this.db
      .update(cases)
      .set({ category_shape: result.shape || '', category_function: result.function || '' })
      .where(eq(cases.id, caseId))
      .run();
    return { ...this.get(caseId), classification: result };
  }

  async createFromUrl(
    projectId: number,
    url: string,
  ): Promise<{ case: HydratedCase & { classification: ClassifyResult }; images: number }> {
    if (!this.crawler) {
      throw new HttpError(503, '网页抓取未接入：crawler 端口尚未提供');
    }
    let page: Awaited<ReturnType<CaseCrawlerPort['fetchCase']>>;
    try {
      page = await this.crawler.fetchCase(url);
    } catch (err) {
      // 抓取失败属于用户输入问题，返回 400 并保留具体原因（超时/内网拦截/非网页…）
      throw new HttpError(400, (err as Error).message);
    }
    if (!page.title) throw badRequest('未能从该页面提取标题');
    const cas = await this.create(projectId, {
      title: page.title,
      url: page.url,
      content: page.content,
      note: page.description || '',
      coverUrl: page.images[0]?.src,
      classify: false,
    });
    let imageCount = 0;
    for (const item of page.images) {
      try {
        if (this.addImage({ projectId, caseId: cas.id, src: item.src, alt: item.alt })) imageCount += 1;
      } catch {
        // 单张图片失败不影响整篇案例
      }
    }
    const classified = await this.applyClassification(cas.id);
    this.chain.append(projectId, {
      kind: 'case',
      title: '抓取案例',
      body: `${page.title}\n来源：${page.url}\n提取图片 ${imageCount} 张，分类：${classified.category_shape || '待定'} / ${classified.category_function || '待定'}`,
      refType: 'case',
      refId: cas.id,
    });
    return { case: classified, images: imageCount };
  }

  /**
   * 加一张图。
   *
   * **不在这里插库**：图片的去重、排序、自动归类全归 ImageService。
   * 我第一版在这里自己写了 INSERT，去重条件漏了 case_id（变成全局去重），
   * 而 legacy 是「同一案例内」去重 —— 两份实现立刻就分叉了。
   */
  private addImage(input: { projectId: number; caseId: number; src: string; alt?: string }): boolean {
    if (!this.images) return false;
    const { duplicate } = this.images.add(input);
    return !duplicate;
  }

  update(id: number, patch: Record<string, unknown>): HydratedCase {
    const current = this.get(id);
    for (const field of ['title', 'url', 'content', 'note']) {
      if (patch[field] !== undefined && asText(patch[field]) === null) {
        throw badRequest('案例的标题、链接、正文、备注都必须是文本');
      }
    }
    const title = patch.title !== undefined ? String(patch.title).trim() : String(current.title ?? '');
    if (!title) throw badRequest('案例标题不能为空');
    const url = patch.url !== undefined ? String(patch.url).slice(0, 1000) : String(current.url ?? '');
    const mergedMeta =
      patch.external_meta && typeof patch.external_meta === 'object' && !Array.isArray(patch.external_meta)
        ? { ...current.external_meta, ...(patch.external_meta as Record<string, unknown>) }
        : current.external_meta;
    this.db
      .update(cases)
      .set({
        title: title.slice(0, 200),
        url,
        // 换了链接，来源域名要跟着变：旧代码只改 url，列表里一直挂着上一个站点的名字
        source: sourceOf(url) || String(current.source ?? ''),
        content:
          patch.content !== undefined ? String(patch.content).slice(0, 20000) : String(current.content ?? ''),
        note: patch.note !== undefined ? String(patch.note).slice(0, 1000) : String(current.note ?? ''),
        category_shape:
          patch.category_shape !== undefined
            ? String(patch.category_shape).slice(0, 40)
            : String(current.category_shape ?? ''),
        category_function:
          patch.category_function !== undefined
            ? String(patch.category_function).slice(0, 40)
            : String(current.category_function ?? ''),
        tags: JSON.stringify(Array.isArray(patch.tags) ? patch.tags.map(String) : current.tags),
        external_meta: JSON.stringify(mergedMeta),
      })
      .where(eq(cases.id, id))
      .run();
    if (current.project_id) this.touchProject(Number(current.project_id));
    return this.get(id);
  }

  remove(id: number): { ok: true } {
    const cas = this.get(id);
    this.db.delete(cases).where(eq(cases.id, id)).run();
    if (cas.project_id) this.touchProject(Number(cas.project_id));
    return { ok: true };
  }

  private touchProject(projectId: number): void {
    if (!projectId) return;
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }
}
