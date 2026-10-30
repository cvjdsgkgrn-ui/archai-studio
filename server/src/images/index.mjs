// 图片管线：从案例抓取 HTML 中提取图片 → 自动打底标 → 去重 → 归类成图组 → 故事板。
// 全程离线（文件哈希去重），真实视觉识别未来可通过 provider 原位替换。

import { db } from '../db.mjs';

export const GROUP_DEFS = [
  { key: 'site',  label: '场地图',    kw: ['基地', '场地', 'location', 'site', '区位', '鸟瞰', '总平', '总平面', 'context'] },
  { key: 'mass',  label: '体块图',    kw: ['体块', '造型', 'concept', '体量', 'axo', 'relationship', '外观'] },
  { key: 'plan',  label: '平面图',    kw: ['平面', 'plan', 'floor', '布局', 'diagram'] },
  { key: 'space', label: '空间图',    kw: ['室内', '空间', 'interior', 'space', '中庭', '大厅', 'view'] },
  { key: 'detail',label: '细部图',    kw: ['细部', 'detail', '节点', '材质', '材料', 'construction', 'façade', 'facade'] },
];

// 从 HTML 提取图片 URL 列表（含懒加载 data-src/data-original，支持单/双引号值）
// opts.pickTag(tag) 可选：对每个 <img> 标签做布尔过滤（站点预设用它排除缩略图）
export function extractImageUrls(html = '', opts = {}) {
  const { pickTag } = opts;
  const re = /<img\b[^>]*>/gi;
  const urls = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    let src = /(?:data-src|data-original|data-lazy-src)=["']([^"']+)["']/i.exec(tag)?.[1]
      || /src=["']([^"']+)["']/i.exec(tag)?.[1]
      || /srcset=["']([^"']+)/i.exec(tag)?.[1];
    if (!src) continue;
    src = src.trim().split(/\s/)[0];
    // 跳过 data: 占位（懒加载 GIF）——真实地址在 data-src
    if (/^data:/i.test(src)) continue;
    if (!/^https?:\/\//.test(src) && src.startsWith('//')) src = 'https:' + src;
    if (!/^https?:\/\//.test(src)) continue;
    if (/\.(svg|ico|gif)(\?|$)/i.test(src)) continue;       // 排除图标
    if (pickTag && !pickTag(tag, src)) continue;            // 站点预设过滤
    const alt = /alt=["']([^"']*)["']/i.exec(tag)?.[1] || '';
    if (urls.length >= 40) break;
    urls.push({ src, alt });
  }
  return urls;
}

// 内容指纹（离线去重）：基于原始 URL 去掉全部 query 参数后的稳定形态（同一图多时间戳视为一张）
export function fingerprint({ src, alt = '' }) {
  const clean = src.split('?')[0];            // 丢弃 CDN 时间戳/尺寸参数
  let h = 0;
  for (let i = 0; i < clean.length; i++) { h = (h * 31 + clean.charCodeAt(i)) >>> 0; }
  return h.toString(16);
}

// 自动打底标：由 alt + 上下文文本 + 来源，匹配关键词；末匹配归为未归类
export function autoTag({ alt = '', context = '' }) {
  const text = `${alt} ${context}`.toLowerCase();
  const found = [];
  GROUP_DEFS.forEach((g) => {
    if (g.kw.some((k) => text.includes(k.toLowerCase()))) found.push(g.label);
  });
  return { tags: found, group_type: found[0] || '未归类' };
}

// 归类：图片按关键词归入图组
export function classifyImage({ alt, context }) {
  return autoTag({ alt, context });
}

export function addImage({ case_id, project_id, src, alt = '', context = '' }) {
  const fp = fingerprint({ src, alt });
  const dup = db.prepare('SELECT * FROM images WHERE fingerprint = ?').get(fp);
  if (dup) return { ...dup, dup: true }; // 已存在，去重
  const { tags, group_type } = autoTag({ alt, context });
  const sort = (db.prepare('SELECT COALESCE(MAX(sort), -1) s FROM images WHERE case_id = ?').get(case_id)?.s || -1) + 1;
  const stmt = db.prepare(`
    INSERT INTO images (case_id, project_id, url, fingerprint, alt, context, auto_tags, group_type, sort)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const info = stmt.run(case_id, project_id, src, fp, alt, context || '', JSON.stringify(tags), group_type, sort);
  return { ...db.prepare('SELECT * FROM images WHERE id = ?').get(info.lastInsertRowid), dup: false };
}

export function listCaseImages(case_id) {
  const rows = db.prepare('SELECT * FROM images WHERE case_id = ? ORDER BY sort').all(case_id);
  return rows.map((r) => ({ ...r, auto_tags: JSON.parse(r.auto_tags || '[]') }));
}

// 故事板：按图组聚合某案例的所有图片
export function storyboard(case_id) {
  const imgs = listCaseImages(case_id);
  const groups = GROUP_DEFS.map((g) => ({ ...g, images: imgs.filter((i) => i.group_type === g.label) }));
  const ungrouped = imgs.filter((i) => i.group_type === '未归类');
  // 去掉空组
  const groupsWith = groups.filter((g) => g.images.length);
  return { case_id, groups: [...groupsWith, ...(ungrouped.length ? [{ key: 'ungrouped', label: '未归类', images: ungrouped }] : [])], total: imgs.length };
}

export function setImageGroup(id, group_type) {
  db.prepare('UPDATE images SET group_type = ? WHERE id = ?').run(group_type, id);
  return db.prepare('SELECT * FROM images WHERE id = ?').get(id);
}