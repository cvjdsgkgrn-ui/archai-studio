// 附件：接收 controller 从 base64 解出的原始字节，校验大小与类型，落盘 + 入库。
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { stat, unlink, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { attachments, projects } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { HttpError, badRequest, notFound } from '../../common/http-error.js';
import type { AppConfig, AppPaths } from '../../config.js';
import { ChainService } from '../project/chain.service.js';

type Db = BetterSQLite3Database<typeof schema>;

const TYPE_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.dxf': 'application/dxf',
  '.zip': 'application/zip',
};

export const TEXT_EXT = new Set(['.txt', '.md', '.csv', '.json']);

/**
 * 这些扩展名会被浏览器当作可执行内容处理，一律不收。
 * 只看 Content-Type 不够：上传方声明 application/octet-stream 就能绕过，
 * 而下载接口是按文件名后缀推 MIME 的。
 */
const BLOCKED_EXT = new Set([
  '.html',
  '.htm',
  '.xhtml',
  '.svg',
  '.svgz',
  '.xml',
  '.xsl',
  '.xslt',
  '.js',
  '.mjs',
  '.css',
  '.htc',
  '.jar',
  '.hta',
]);

function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(name || ''));
  return m ? '.' + m[1]!.toLowerCase() : '';
}

/**
 * 只保留文件名本身，去掉路径段与危险字符。
 *
 * 控制字符（\u0000-\u001f）必须剥掉：它们会截断下游的 open() 参数，
 * 让「写 x.png」变成「写在别的地方」。这条正则是防御性的，不是笔误。
 */
// eslint-disable-next-line no-control-regex
const CONTROL_AND_RESERVED = /[\u0000-\u001f<>:"|?*]/g;

function safeFileName(name: string): string {
  const base = String(name || 'file').split(/[\\/]/).pop() ?? 'file';
  return base.replace(CONTROL_AND_RESERVED, '_').slice(0, 120) || 'file';
}

function kindOf(mime: string, name: string): string {
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.includes('word') || mime.includes('officedocument')) return 'docx';
  if (mime.includes('excel') || mime.includes('spreadsheet')) return 'sheet';
  if (mime.startsWith('text/')) return 'text';
  if (extOf(name) === '.pdf') return 'pdf';
  return 'file';
}

function nowIso(): string {
  return new Date().toISOString();
}

export interface AttachmentRow {
  id: number;
  project_id: number | null;
  name: string | null;
  kind: string | null;
  url: string | null;
  file: string | null;
  size: number | null;
  note: string | null;
  mime: string | null;
  sha256: string | null;
  created_at: string | null;
}

/** 不把服务器文件路径暴露给前端。 */
function publicAttachment(row: AttachmentRow | undefined): Record<string, unknown> | undefined {
  if (!row) return row as undefined;
  const { file: _file, ...rest } = row;
  return { ...rest, url: `/api/v1/attachments/${row.id}/file`, size: row.size || 0 };
}

export class AttachmentService {
  private readonly chain: ChainService;

  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
    private readonly paths: AppPaths,
    chain?: ChainService,
  ) {
    this.chain = chain ?? new ChainService(db);
  }

  list(projectId: number) {
    return this.db
      .select()
      .from(attachments)
      .where(eq(attachments.project_id, projectId))
      .orderBy(desc(attachments.id))
      .all()
      .map((r) => publicAttachment(r as AttachmentRow));
  }

  raw(id: number): AttachmentRow {
    const row = this.db.select().from(attachments).where(eq(attachments.id, id)).get();
    if (!row) throw notFound('附件不存在');
    return row as AttachmentRow;
  }

  /**
   * 解析附件在当前机器上的真实路径。
   * 兼容项目跨平台迁移（例如 Windows 绝对路径 `F:\...\uploads\xxx` 迁到 macOS）或
   * 旧目录迁移（`server/data/uploads/...` 迁到 `data/uploads/...`）：
   * 原路径不存在时，安全回退到当前 `this.paths.uploads/<basename>`。
   */
  async resolveFilePath(row: AttachmentRow): Promise<string | null> {
    const raw = String(row.file ?? '').trim();
    if (!raw) return null;
    const direct = await stat(raw).catch(() => null);
    if (direct?.isFile()) return raw;

    const base = raw.split(/[\\/]/).pop() ?? '';
    if (!base || base === '.' || base === '..') return null;
    const uploadsRoot = path.resolve(this.paths.uploads);
    const candidate = path.resolve(uploadsRoot, base);
    if (!candidate.startsWith(`${uploadsRoot}${path.sep}`)) return null;
    const fallback = await stat(candidate).catch(() => null);
    return fallback?.isFile() ? candidate : null;
  }

  /**
   * 读取服务端解析器要吃的原始字节；先校验附件属于当前项目，
   * 避免拿别的项目附件 id 来触发解析或探测文件是否存在。
   */
  async readBytes(projectId: number, id: number): Promise<{ row: AttachmentRow; buffer: Buffer }> {
    const row = this.raw(id);
    if (Number(row.project_id) !== projectId) throw notFound('附件不存在');
    const file = await this.resolveFilePath(row);
    if (!file) throw notFound('附件文件已丢失');
    const info = await stat(file).catch(() => null);
    if (!info) throw notFound('附件文件已丢失');
    if (info.size > this.config.uploadLimit) {
      throw new HttpError(413, `附件超过 ${(this.config.uploadLimit / 1024 / 1024).toFixed(0)} MB 上限`);
    }
    return { row, buffer: await readFile(file) };
  }

  async save(
    projectId: number,
    input: { name?: string; mime?: string; buffer?: Buffer; note?: string },
  ): Promise<Record<string, unknown> | undefined> {
    const { name, mime, buffer, note = '' } = input;
    if (!buffer?.length) throw badRequest('附件内容为空');
    if (buffer.length > this.config.uploadLimit) {
      throw new HttpError(413, `附件超过 ${(this.config.uploadLimit / 1024 / 1024).toFixed(0)} MB 上限`);
    }
    const original = safeFileName(name || `file-${Date.now()}`);
    const ext = extOf(original) || '.bin';
    const type = (mime || TYPE_BY_EXT[ext] || 'application/octet-stream').split(';')[0]!.toLowerCase();
    if (type === 'text/html' || type === 'image/svg+xml' || BLOCKED_EXT.has(ext)) {
      throw badRequest('出于安全考虑，不接受 HTML / SVG / 脚本类附件');
    }

    mkdirSync(this.paths.uploads, { recursive: true });
    const hash = createHash('sha256').update(buffer).digest('hex');
    const stamp = Date.now();
    const stored = `${stamp}-${hash.slice(0, 8)}-${original}`;
    const file = path.join(this.paths.uploads, stored);
    await writeFile(file, buffer, { mode: 0o600 });

    const kind = kindOf(type, original);
    const inserted = this.db
      .insert(attachments)
      .values({
        project_id: projectId,
        name: original,
        kind,
        url: '',
        file,
        size: buffer.length,
        note: String(note || '').slice(0, 500),
        mime: type,
        sha256: hash,
        created_at: nowIso(),
      })
      .returning({ id: attachments.id })
      .get();
    const id = inserted!.id;
    this.db
      .update(attachments)
      .set({ url: `/api/v1/attachments/${id}/file` })
      .where(eq(attachments.id, id))
      .run();
    this.touchProject(projectId);
    this.chain.append(projectId, {
      kind: 'brief',
      title: '导入附件',
      body: `${original}（${kind}，${buffer.length < 1024 ? `${buffer.length} B` : `${(buffer.length / 1024).toFixed(1)} KB`}）`,
      refType: 'attachment',
      refId: id,
    });
    return publicAttachment(this.raw(id));
  }

  async remove(id: number): Promise<{ ok: true }> {
    const row = this.raw(id);
    const file = await this.resolveFilePath(row);
    if (file) await unlink(file).catch(() => undefined);
    this.db.delete(attachments).where(eq(attachments.id, id)).run();
    return { ok: true };
  }

  /**
   * 文本类附件直接读出内容，供任务书引用。
   * 只放行文本类：早先对任何附件都按 utf8 读，点一个 PDF / 压缩包进来就是一屏乱码，
   * 而且没有读之前先看大小，超大文件会整块读进内存再判断。
   */
  async readText(id: number): Promise<string> {
    const row = this.raw(id);
    const ext = extOf(String(row.name ?? ''));
    const file = await this.resolveFilePath(row);
    if (row.kind === 'pdf' || ext === '.pdf') {
      if (!file) throw notFound('附件文件已丢失');
      const info = await stat(file).catch(() => null);
      if (!info) throw notFound('附件文件已丢失');
      if (info.size > 20 * 1024 * 1024) throw new HttpError(413, 'PDF 超过 20 MB，请先拆分或下载后查看');
      const buf = await readFile(file);
      const { extractPdfText } = await import('../attachment/pdftext.js');
      const result = extractPdfText(buf);
      if (result.status === 'ok') return result.text;
      throw new HttpError(422, result.note || 'PDF 里没有可抽取的文字，可能需要 OCR');
    }
    // docx 是 zip + XML，零依赖就能抽 <w:t>，不需要第三方库。
    if (row.kind === 'docx' || ext === '.docx') {
      if (!file) throw notFound('附件文件已丢失');
      const info = await stat(file).catch(() => null);
      if (!info) throw notFound('附件文件已丢失');
      if (info.size > 20 * 1024 * 1024) throw new HttpError(413, 'docx 超过 20 MB，请先拆分');
      const buf = await readFile(file);
      const { extractDocxText } = await import('../attachment/pdftext.js');
      const result = extractDocxText(buf);
      if (result.status === 'ok') return result.text;
      throw new HttpError(422, result.note || 'docx 里没有可抽取的文字');
    }
    // 老 doc（二进制）不是 zip，零依赖解不开，明确说清而不是吐乱码。
    if (ext === '.doc') {
      throw new HttpError(422, '老版 .doc 是二进制格式，零依赖解不开；请另存为 .docx 或 PDF 后重试。');
    }
    if (row.kind === 'image' || /^image\//.test(row.mime || '') || /\.(png|jpe?g|webp|gif)$/i.test(String(row.name ?? ''))) {
      throw new HttpError(422, '图片里的文字需要 OCR；当前零依赖版本做不到，请改贴文字或接入外部 OCR。');
    }
    if (row.kind !== 'text' && !TEXT_EXT.has(ext)) {
      throw badRequest('只有文本类附件（txt / md / csv / json）或文字型 PDF 可以读取内容');
    }
    if (!file) throw notFound('附件文件已丢失');
    const info = await stat(file).catch(() => null);
    if (!info) throw notFound('附件文件已丢失');
    if (info.size > 2 * 1024 * 1024) throw new HttpError(413, '文本附件超过 2 MB，请下载后查看');
    const buf = await readFile(file);
    return buf.toString('utf8').slice(0, 50000);
  }

  private touchProject(projectId: number): void {
    if (!projectId) return;
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }
}