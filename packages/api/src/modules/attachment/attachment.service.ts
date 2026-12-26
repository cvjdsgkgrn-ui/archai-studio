// 附件：接收 controller 从 base64 解出的原始字节，校验大小与类型，落盘 + 入库。
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { stat, unlink, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { attachments, projects } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { HttpError, badRequest, notFound } from '../../common/http-error.js';
import type { AppConfig, AppPaths } from '../../config.js';
import { ChainService } from '../project/chain.service.js';
import type { AiService } from '../ai/ai.service.js';

const execFileAsync = promisify(execFile);

export type ExtractEngine =
  | 'plain-text'
  | 'pdf-text'
  | 'pdf-scan'
  | 'docx-xml'
  | 'vision-ai'
  | 'macos-vision'
  | 'tesseract';

export interface ExtractedTextResult {
  text: string;
  engine: ExtractEngine;
  model?: string;
  needsPageOcr?: boolean;
  warning?: string;
}

export interface OcrStatusResult {
  ready: boolean;
  preferredEngine: 'vision-ai' | 'macos-vision' | 'tesseract' | 'none';
  engines: {
    visionAi: { available: boolean };
    macosVision: { available: boolean };
    tesseract: { available: boolean };
  };
  hint: string;
}

/**
 * macOS 原生 Vision 框架离线中英文 OCR（通过 osascript JXA 调用，零第三方依赖、不走 shell）。
 * 通过 argv[0] 传文件路径，先默认模式、失败时回退 CPU 模式以兼容无 GPU 场景。
 */
const MACOS_VISION_JXA = [
  'ObjC.import("Foundation");',
  'ObjC.import("Vision");',
  'function recognize(path, cpuOnly) {',
  '  var nsUrl = $.NSURL.fileURLWithPath(path);',
  '  var req = $.VNRecognizeTextRequest.alloc.init;',
  '  req.usesCPUOnly = cpuOnly;',
  '  req.recognitionLevel = $.VNRequestTextRecognitionLevelAccurate;',
  '  req.usesLanguageCorrection = true;',
  '  req.recognitionLanguages = $(["zh-Hans", "zh-Hant", "en-US"]);',
  '  var handler = $.VNImageRequestHandler.alloc.initWithURLOptions(nsUrl, $({}));',
  '  var ok = handler.performRequestsError($([req]), null);',
  '  if (!ok) return null;',
  '  var results = req.results;',
  '  var lines = [];',
  '  for (var i = 0; i < results.count; i++) {',
  '    var cands = results.objectAtIndex(i).topCandidates(1);',
  '    if (cands.count > 0) lines.push(ObjC.unwrap(cands.objectAtIndex(0).string));',
  '  }',
  '  return lines.join("\\n");',
  '}',
  'function run(argv) {',
  '  var p = argv[0];',
  '  var out = recognize(p, false);',
  '  if (out === null) out = recognize(p, true);',
  '  return out || "";',
  '}',
].join('\n');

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
  private readonly ai?: AiService;
  private macosVisionAvailable?: boolean;
  private tesseractAvailable?: boolean;

  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
    private readonly paths: AppPaths,
    chain?: ChainService,
    ai?: AiService,
  ) {
    this.chain = chain ?? new ChainService(db);
    this.ai = ai;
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

  /** 探测 macOS 原生 Vision OCR 是否可用（进程内缓存结果）。 */
  private async hasMacOsVision(): Promise<boolean> {
    if (this.macosVisionAvailable !== undefined) return this.macosVisionAvailable;
    if (process.platform !== 'darwin') {
      this.macosVisionAvailable = false;
      return false;
    }
    try {
      const { stdout } = await execFileAsync(
        '/usr/bin/osascript',
        ['-l', 'JavaScript', '-e', 'ObjC.import("Vision"); "ok"'],
        { timeout: 5_000 },
      );
      this.macosVisionAvailable = String(stdout ?? '').trim().includes('ok');
    } catch {
      this.macosVisionAvailable = false;
    }
    return this.macosVisionAvailable;
  }

  /** 探测本机 tesseract CLI 是否可用（进程内缓存结果）。 */
  private async hasLocalTesseract(): Promise<boolean> {
    if (this.tesseractAvailable !== undefined) return this.tesseractAvailable;
    try {
      await execFileAsync('tesseract', ['--version'], { timeout: 5_000 });
      this.tesseractAvailable = true;
    } catch {
      this.tesseractAvailable = false;
    }
    return this.tesseractAvailable;
  }

  /** 返回当前可用的图片/扫描件 OCR 引擎状态，供导入弹窗预检提示。 */
  async getOcrStatus(): Promise<OcrStatusResult> {
    const visionAi = Boolean(this.ai && !this.ai.isOffline());
    const [macosVision, tesseract] = await Promise.all([
      this.hasMacOsVision(),
      this.hasLocalTesseract(),
    ]);
    const preferredEngine: OcrStatusResult['preferredEngine'] = visionAi
      ? 'vision-ai'
      : macosVision
        ? 'macos-vision'
        : tesseract
          ? 'tesseract'
          : 'none';
    const ready = preferredEngine !== 'none';
    const hint =
      preferredEngine === 'vision-ai'
        ? '已就绪：优先使用多模态视觉 AI 识别，失败时自动回退本机离线 OCR。'
        : preferredEngine === 'macos-vision'
          ? '已就绪：当前为离线模式，图片与扫描件 PDF 将自动使用 macOS 原生 Vision 离线识别（无需安装依赖）。'
          : preferredEngine === 'tesseract'
            ? '已就绪：当前为离线模式，图片与扫描件 PDF 将自动使用本机 Tesseract 离线识别。'
            : '未检测到可用 OCR 引擎：纯文本 / 文字型 PDF / DOCX 可直接导入；图片与扫描件需在「设置 → AI」配置视觉模型或安装 tesseract。';
    return {
      ready,
      preferredEngine,
      engines: {
        visionAi: { available: visionAi },
        macosVision: { available: macosVision },
        tesseract: { available: tesseract },
      },
      hint,
    };
  }

  /** 调用 macOS 原生 Vision 框架做零依赖离线中英文 OCR（不走 shell）。 */
  private async tryMacOsVision(filePath: string): Promise<string | null> {
    if (!(await this.hasMacOsVision())) return null;
    try {
      const { stdout } = await execFileAsync(
        '/usr/bin/osascript',
        ['-l', 'JavaScript', '-e', MACOS_VISION_JXA, filePath],
        { timeout: 20_000, maxBuffer: 2 * 1024 * 1024 },
      );
      const text = String(stdout ?? '').trim();
      return text ? text.slice(0, 50000) : null;
    } catch {
      return null;
    }
  }

  /** 调用本机 tesseract CLI 做离线兜底 OCR（不走 shell，无命令注入风险）。 */
  private async tryLocalTesseract(filePath: string): Promise<string | null> {
    if (!(await this.hasLocalTesseract())) return null;
    for (const lang of ['chi_sim+eng', 'eng']) {
      try {
        const { stdout } = await execFileAsync('tesseract', [filePath, 'stdout', '-l', lang], {
          timeout: 15_000,
          maxBuffer: 2 * 1024 * 1024,
        });
        const text = String(stdout ?? '').trim();
        if (text) return text.slice(0, 50000);
      } catch {
        /* 尝试下一个语言包或判定本机未安装 */
      }
    }
    return null;
  }

  /** 对图片附件执行文字识别：优先多模态视觉模型，其次 macOS 原生 Vision，再回退本机 tesseract。 */
  async ocrImageAttachment(
    id: number,
    options: { hint?: string } = {},
  ): Promise<ExtractedTextResult> {
    const row = this.raw(id);
    const ext = extOf(String(row.name ?? ''));
    const isImage =
      row.kind === 'image' ||
      /^image\//.test(row.mime || '') ||
      /\.(png|jpe?g|webp|gif)$/i.test(ext);
    if (!isImage) {
      throw badRequest('仅图片附件（PNG / JPG / WEBP）支持直接 OCR 识别');
    }
    const file = await this.resolveFilePath(row);
    if (!file) throw notFound('附件文件已丢失');
    const info = await stat(file).catch(() => null);
    if (!info) throw notFound('附件文件已丢失');
    if (info.size > 15 * 1024 * 1024) {
      throw new HttpError(413, '图片超过 15 MB，请压缩后再执行文字识别');
    }

    const buf = await readFile(file);
    const mime =
      row.mime && /^image\//.test(row.mime)
        ? row.mime
        : TYPE_BY_EXT[ext] || 'image/png';

    let visionError: string | null = null;
    if (this.ai && !this.ai.isOffline()) {
      try {
        const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
        const vision = await this.ai.ocrImage(dataUrl, options.hint);
        if (vision?.text) {
          return {
            text: vision.text.slice(0, 50000),
            engine: 'vision-ai',
            model: vision.model,
          };
        }
      } catch (err) {
        visionError = err instanceof Error ? err.message : '视觉模型识别失败';
      }
    }

    const macText = await this.tryMacOsVision(file);
    if (macText) {
      return {
        text: macText,
        engine: 'macos-vision',
        ...(visionError
          ? { warning: `视觉模型不可用（${visionError}），已自动回退 macOS 原生离线 OCR` }
          : {}),
      };
    }

    const localText = await this.tryLocalTesseract(file);
    if (localText) {
      return {
        text: localText,
        engine: 'tesseract',
        ...(visionError
          ? { warning: `视觉模型不可用（${visionError}），已回退本机 Tesseract OCR` }
          : {}),
      };
    }

    if (visionError) {
      throw new HttpError(
        422,
        `图片 OCR 识别失败（${visionError}），且本机离线 OCR 引擎未提取到文字；可检查视觉模型配置、安装 tesseract 或改贴文字。`,
      );
    }
    throw new HttpError(
      422,
      '当前处于离线模式且本机未检测到可用 OCR 文字：请到「设置 → AI」配置支持视觉的模型（如 GPT-4o / Gemini / Qwen-VL），或确认图片文字清晰后重试。',
    );
  }

  /**
   * 统一抽取附件文字（返回识别引擎与扫描件标记，供任务书导入弹窗与 OCR 流程复用）。
   */
  async extractTextWithMeta(
    id: number,
    options: { hint?: string; allowScanFallback?: boolean } = {},
  ): Promise<ExtractedTextResult> {
    const row = this.raw(id);
    const ext = extOf(String(row.name ?? ''));
    const file = await this.resolveFilePath(row);

    if (row.kind === 'pdf' || ext === '.pdf') {
      if (!file) throw notFound('附件文件已丢失');
      const info = await stat(file).catch(() => null);
      if (!info) throw notFound('附件文件已丢失');
      if (info.size > 20 * 1024 * 1024) {
        throw new HttpError(413, 'PDF 超过 20 MB，请先拆分或下载后查看');
      }
      const buf = await readFile(file);
      const { extractPdfText } = await import('../attachment/pdftext.js');
      const result = extractPdfText(buf);
      if (result.status === 'ok') {
        return { text: result.text.slice(0, 50000), engine: 'pdf-text' };
      }
      if (options.allowScanFallback) {
        return {
          text: '',
          engine: 'pdf-scan',
          needsPageOcr: true,
          warning:
            result.note ||
            '该 PDF 未检测到内置文字层（可能为扫描件），将自动渲染页面并调用文字识别。',
        };
      }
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
      if (result.status === 'ok') {
        return { text: result.text.slice(0, 50000), engine: 'docx-xml' };
      }
      throw new HttpError(422, result.note || 'docx 里没有可抽取的文字');
    }

    // 老 doc（二进制）不是 zip，零依赖解不开，明确说清而不是吐乱码。
    if (ext === '.doc') {
      throw new HttpError(422, '老版 .doc 是二进制格式，零依赖解不开；请另存为 .docx 或 PDF 后重试。');
    }

    if (
      row.kind === 'image' ||
      /^image\//.test(row.mime || '') ||
      /\.(png|jpe?g|webp|gif)$/i.test(String(row.name ?? ''))
    ) {
      return this.ocrImageAttachment(id, { hint: options.hint });
    }

    if (row.kind !== 'text' && !TEXT_EXT.has(ext)) {
      throw badRequest('支持文本（TXT/MD/CSV/JSON）、PDF、Word（DOCX）及图片（PNG/JPG/WEBP）导入');
    }
    if (!file) throw notFound('附件文件已丢失');
    const info = await stat(file).catch(() => null);
    if (!info) throw notFound('附件文件已丢失');
    if (info.size > 2 * 1024 * 1024) throw new HttpError(413, '文本附件超过 2 MB，请下载后查看');
    const buf = await readFile(file);
    return { text: buf.toString('utf8').slice(0, 50000), engine: 'plain-text' };
  }

  /** 任务书一站式文件导入与文字提取/OCR：落盘归档为项目附件并返回提取文本与引擎信息。 */
  async extractBriefFile(
    projectId: number,
    input: { name?: string; mime?: string; buffer?: Buffer; hint?: string },
  ): Promise<{ attachment: Record<string, unknown> | undefined } & ExtractedTextResult> {
    const attachment = await this.save(projectId, {
      name: input.name,
      mime: input.mime,
      buffer: input.buffer,
      note: '任务书设计要求导入',
    });
    const attId = Number(attachment?.id);
    if (!attId) throw badRequest('附件保存失败');
    const extracted = await this.extractTextWithMeta(attId, {
      hint: input.hint ?? '建筑设计任务书、功能房间面积、规划指标',
      allowScanFallback: true,
    });
    return { attachment, ...extracted };
  }

  /**
   * 文本类附件直接读出内容，供任务书引用（兼容既有 /attachments/:id/text 契约）。
   */
  async readText(id: number): Promise<string> {
    const res = await this.extractTextWithMeta(id, { allowScanFallback: false });
    return res.text;
  }

  private touchProject(projectId: number): void {
    if (!projectId) return;
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }
}