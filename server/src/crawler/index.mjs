// 案例爬取器：抓取网页/文本 → 清洗 → 提取标题正文与正文图片（按建站预设）
import { db } from '../db.mjs';
import { extractImageUrls } from '../images/index.mjs';
import { presetFor, allowedImageHosts } from './presets.mjs';

function cleanHtml(text) {
  // 简易清洗：去标签、折行、压缩空白
  return String(text || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function guessTitle(body) {
  const m = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? cleanHtml(m[1]) : '';
}

export async function fetchCase(url, { fetchFn = globalThis.fetch } = {}) {
  if (!/^https?:\/\//.test(url)) {
    throw new Error('URL 必须以 http(s):// 开头');
  }
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`抓取失败 ${res.status}`);
  const body = await res.text();
  const host = hostOf(url);
  const title = guessTitle(body) || url;
  const content = cleanHtml(body);
  // 按建站预设提取正文图片（含 alt/上下文，供自动打底标）
  const images = extractContentImages(body, url, host);
  return { url, title, content, source: host, images };
}

// 提取正文图片：用站点预设的 pickTag 过滤缩略图，并按白名单域名过滤
function extractContentImages(html, baseUrl, host) {
  const preset = presetFor(host);
  const allowHosts = allowedImageHosts(host);
  return extractImageUrls(html, { pickTag: preset.pickTag })
    .filter((i) => {
      if (!allowHosts) return true;
      try {
        const h = new URL(i.src).hostname;
        return allowHosts.includes('*') || allowHosts.includes(h);
      } catch { return false; }
    })
    .map((i) => ({ src: new URL(i.src, baseUrl).href, alt: i.alt }));
}

export function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

export function addCase({ project_id, url = '', title = '', content = '', source = '' }) {
  const stmt = db.prepare(`
    INSERT INTO cases (project_id, url, title, content, source, tags, category_shape, category_function)
    VALUES (?, ?, ?, ?, ?, '[]', '', '')
  `);
  const info = stmt.run(project_id, url, title, content, source);
  return db.prepare('SELECT * FROM cases WHERE id = ?').get(info.lastInsertRowid);
}

export function listCases(project_id) {
  return db.prepare('SELECT * FROM cases WHERE project_id = ? ORDER BY id DESC').all(project_id);
}

export function getCase(id) {
  return db.prepare('SELECT * FROM cases WHERE id = ?').get(id);
}

export function updateCaseCategory(id, { shape, fn }) {
  db.prepare('UPDATE cases SET category_shape = ?, category_function = ? WHERE id = ?').run(shape ?? '', fn ?? '', id);
  return getCase(id);
}