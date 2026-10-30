// 任务书/基地附件：base64 写盘 + 元信息入库（零依赖，无 multipart 解析）
import { writeFile, mkdir, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOAD_DIR = path.join(__dirname, '..', '..', 'data', 'uploads');

// 从 base64 判断 mime 与扩展（简单判断，够用）
function mimeOf(kind, b64) {
  if (kind === 'pdf') return ['application/pdf', '.pdf'];
  if (kind === 'docx') return ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'];
  if (kind === 'text' || kind === 'txt') return ['text/plain', '.txt'];
  if (/^data:image\/(png|jpe?g|gif|webp)/i.test(b64)) {
    const mt = b64.match(/^data:image\/([a-z]+)/i)?.[1] || 'png';
    return [`image/${mt === 'jpeg' ? 'jpeg' : mt}`, `.${mt === 'jpeg' ? 'jpg' : mt}`];
  }
  return ['application/octet-stream', '.bin'];
}

export async function addAttachment({ project_id, name, kind = 'file', b64 = '', note = '' }) {
  await mkdir(UPLOAD_DIR, { recursive: true });
  const [mime, ext] = mimeOf(kind, b64);
  const rawName = String(name || `file-${Date.now()}`);
  const safe = rawName.replace(/[^\w.\-\u4e00-\u9fa5]+/g, '_');
  // 文件名已含扩展则直接用，否则追加 mime 扩展
  const hasExt = /\.[a-z0-9]{1,5}$/i.test(safe);
  const filename = `${Date.now()}-${safe}${hasExt ? '' : ext}`;
  const filepath = path.join(UPLOAD_DIR, filename);
  // 只对非空 base64 写盘（纯文本元信息可不落盘）
  if (b64) {
    const data = b64.includes('base64,') ? Buffer.from(b64.split(',')[1] || '', 'base64') : Buffer.from(b64, 'base64');
    await writeFile(filepath, data);
  }
  const url = `/uploads/${filename}`;
  const size = b64 ? Buffer.byteLength(b64) : 0;
  const info = db.prepare(
    'INSERT INTO project_attachments (project_id, name, kind, url, file, size, note) VALUES (?,?,?,?,?,?,?)'
  ).run(project_id, safe, kind, url, filepath, size, note || '');
  return { ...db.prepare('SELECT * FROM project_attachments WHERE id = ?').get(info.lastInsertRowid) };
}

export function listAttachments(project_id) {
  return db.prepare('SELECT * FROM project_attachments WHERE project_id = ? ORDER BY id DESC').all(project_id);
}

export function removeAttachment(id) {
  const row = db.prepare('SELECT * FROM project_attachments WHERE id = ?').get(id);
  if (row && row.file && existsSync(row.file)) {
    unlink(row.file).catch(() => {});
  }
  db.prepare('DELETE FROM project_attachments WHERE id = ?').run(id);
  return row;
}

export function attachmentById(id) {
  return db.prepare('SELECT * FROM project_attachments WHERE id = ?').get(id);
}