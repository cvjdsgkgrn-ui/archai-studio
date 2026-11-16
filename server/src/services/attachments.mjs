// 附件：原始字节上传（不走 base64），校验大小与类型，落盘 + 入库。
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config, paths } from '../config.mjs';
import { all, one, run, touchProject } from '../db.mjs';
import { HttpError, notFound } from '../http.mjs';
import { nowIso, extOf, safeFileName } from '../util.mjs';
import { appendEntry } from './chain.mjs';
import { extractPdfText, extractDocxText } from './pdftext.mjs';

const TYPE_BY_EXT = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv',
  '.zip': 'application/zip',
};

export const TEXT_EXT = new Set(['.txt', '.md', '.csv', '.json']);

// 这些扩展名会被浏览器当作可执行内容处理，一律不收。
// 只看 Content-Type 不够：上传方声明 application/octet-stream 就能绕过，
// 而下载接口是按文件名后缀推 MIME 的。
const BLOCKED_EXT = new Set([
  '.html', '.htm', '.xhtml', '.svg', '.svgz', '.xml', '.xsl', '.xslt',
  '.js', '.mjs', '.css', '.htc', '.jar', '.hta',
]);

export function kindOf(mime, name) {
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.includes('word') || mime.includes('officedocument')) return 'docx';
  if (mime.includes('excel') || mime.includes('spreadsheet')) return 'sheet';
  if (mime.startsWith('text/')) return 'text';
  if (extOf(name) === '.pdf') return 'pdf';
  return 'file';
}

export function listAttachments(projectId) {
  return all('SELECT * FROM project_attachments WHERE project_id = ? ORDER BY id DESC', projectId)
    .map(publicAttachment);
}

// 不把服务器文件路径暴露给前端
export function publicAttachment(row) {
  if (!row) return row;
  const { file, ...rest } = row;
  return { ...rest, url: `/api/v1/attachments/${row.id}/file`, size: row.size || row.bytes || 0 };
}

export function getAttachment(id) {
  const row = one('SELECT * FROM project_attachments WHERE id = ?', id);
  if (!row) throw notFound('附件不存在');
  return row;
}

export async function saveAttachment(projectId, { name, mime, buffer, note = '' }) {
  if (!buffer?.length) throw new HttpError(400, '附件内容为空');
  if (buffer.length > config.uploadLimit) {
    throw new HttpError(413, `附件超过 ${(config.uploadLimit / 1024 / 1024).toFixed(0)} MB 上限`);
  }
  const original = safeFileName(name || `file-${Date.now()}`);
  const ext = extOf(original) || '.bin';
  const type = (mime || TYPE_BY_EXT[ext] || 'application/octet-stream').split(';')[0].toLowerCase();
  if (type === 'text/html' || type === 'image/svg+xml' || BLOCKED_EXT.has(ext)) {
    throw new HttpError(400, '出于安全考虑，不接受 HTML / SVG / 脚本类附件');
  }

  mkdirSync(paths.uploads, { recursive: true });
  const hash = createHash('sha256').update(buffer).digest('hex');
  const stamp = Date.now();
  const stored = `${stamp}-${hash.slice(0, 8)}-${original}`;
  const file = path.join(paths.uploads, stored);
  await writeFile(file, buffer, { mode: 0o600 });

  const kind = kindOf(type, original);
  const { lastId } = run(
    `INSERT INTO project_attachments (project_id, name, kind, url, file, size, note, mime, sha256, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    projectId,
    original,
    kind,
    '',
    file,
    buffer.length,
    String(note || '').slice(0, 500),
    type,
    hash,
    nowIso(),
  );
  run('UPDATE project_attachments SET url = ? WHERE id = ?', `/api/v1/attachments/${lastId}/file`, lastId);
  touchProject(projectId);
  appendEntry(projectId, {
    kind: 'brief',
    title: '导入附件',
    body: `${original}（${kind}，${buffer.length < 1024 ? `${buffer.length} B` : `${(buffer.length / 1024).toFixed(1)} KB`}）`,
    refType: 'attachment',
    refId: lastId,
  });
  const row = getAttachment(lastId);
  return publicAttachment(row);
}

export async function removeAttachment(id) {
  const row = getAttachment(id);
  if (row.file) await unlink(row.file).catch(() => {});
  run('DELETE FROM project_attachments WHERE id = ?', id);
  return { ok: true };
}

// 文本类附件直接读出内容，供任务书引用。
// 只放行文本类：早先对任何附件都按 utf8 读，点一个 PDF / 压缩包进来就是一屏乱码，
// 而且没有读之前先看大小，超大文件会整块读进内存再判断。
export async function readAttachmentText(id) {
  const row = getAttachment(id);
  const ext = extOf(row.name);
  // 文字型 PDF：用内置 zlib 解内容流，抽出 Tj/TJ 文本；扫描件明确报需要 OCR。
  if (row.kind === 'pdf' || ext === '.pdf') {
    const info = await stat(row.file).catch(() => null);
    if (!info) throw notFound('附件文件已丢失');
    if (info.size > 20 * 1024 * 1024) throw new HttpError(413, 'PDF 超过 20 MB，请先拆分或下载后查看');
    const { readFile } = await import('node:fs/promises');
    const buf = await readFile(row.file);
    const result = extractPdfText(buf);
    if (result.status === 'ok') return result.text;
    throw new HttpError(422, result.note || 'PDF 里没有可抽取的文字，可能需要 OCR');
  }
  // docx 是 zip + XML，零依赖就能抽 <w:t>，不需要第三方库。
  if (row.kind === 'docx' || ext === '.docx') {
    const info = await stat(row.file).catch(() => null);
    if (!info) throw notFound('附件文件已丢失');
    if (info.size > 20 * 1024 * 1024) throw new HttpError(413, 'docx 超过 20 MB，请先拆分');
    const { readFile } = await import('node:fs/promises');
    const buf = await readFile(row.file);
    const result = extractDocxText(buf);
    if (result.status === 'ok') return result.text;
    throw new HttpError(422, result.note || 'docx 里没有可抽取的文字');
  }
  // 老 doc（二进制）不是 zip，零依赖解不开，明确说清而不是吐乱码。
  if (ext === '.doc') {
    throw new HttpError(422, '老版 .doc 是二进制格式，零依赖解不开；请另存为 .docx 或 PDF 后重试。');
  }
  if (row.kind === 'image' || /^image\//.test(row.mime || '') || /\.(png|jpe?g|webp|gif)$/i.test(row.name)) {
    throw new HttpError(422, '图片里的文字需要 OCR；当前零依赖版本做不到，请改贴文字或接入外部 OCR。');
  }
  if (row.kind !== 'text' && !TEXT_EXT.has(ext)) {
    throw new HttpError(400, '只有文本类附件（txt / md / csv / json）或文字型 PDF 可以读取内容');
  }
  const info = await stat(row.file).catch(() => null);
  if (!info) throw notFound('附件文件已丢失');
  if (info.size > 2 * 1024 * 1024) throw new HttpError(413, '文本附件超过 2 MB，请下载后查看');
  const { readFile } = await import('node:fs/promises');
  const buf = await readFile(row.file);
  return buf.toString('utf8').slice(0, 50000);
}
