// 图片管线：提取 → 自动归类 → 按案例去重 → 故事板 → 本地缓存（离线可看）。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config, paths } from '../config.mjs';
import { all, one, run } from '../db.mjs';
import { notFound } from '../http.mjs';
import { hashHex, extOf } from '../util.mjs';
import { safeFetch } from '../security/net.mjs';

// 关键词按「强特征 / 弱特征」分开：强特征（平面图、总平面、轴测）出现一个就能定，
// 弱特征（大厅、空间）常见于泛描述，单独出现不足以定组。之前表里缺「平面图」
// 「透视图」这类完整词，导致「首层平面图」只匹配到「平面」两次去重后算 1 分，
// 和「大厅」打平进未归类。
export const GROUP_DEFS = [
  { key: 'site', label: '场地图', kw: ['基地', '场地', '区位', '总平面', '总平', '鸟瞰', '航拍', 'site', 'location', 'context', 'aerial'], strong: ['总平面', '鸟瞰', '航拍', 'aerial'] },
  { key: 'mass', label: '体块图', kw: ['体块', '体量', '造型', '概念', '外观', 'massing', 'concept', 'axonometric', '轴测'], strong: ['体块', 'massing', 'axonometric', '轴测'] },
  { key: 'plan', label: '平面图', kw: ['平面图', '平面', '首层', '二层', '三层', '布局', 'plan', 'floor', 'layout', 'diagram'], strong: ['平面图', '平面', 'plan', 'floor'] },
  { key: 'space', label: '空间图', kw: ['室内', '内部空间', '中庭', '大厅', '通高', 'interior', 'atrium', '室内空间'], strong: [] },
  { key: 'detail', label: '细部图', kw: ['细部', '节点', '材质', '材料', '构造', 'detail', 'material', 'facade', 'façade', 'construction'], strong: ['细部', '节点', '材质', '构造', 'detail', 'material'] },
];

export const GROUP_LABELS = [...GROUP_DEFS.map((g) => g.label), '未归类'];

// 从 HTML 提取候选图片（含懒加载属性），不做域名判断。
export function extractImageUrls(html = '', { pickTag } = {}) {
  const re = /<img\b[^>]*>/gi;
  const out = [];
  let match;
  while ((match = re.exec(html)) !== null) {
    const tag = match[0];
    let src = /(?:data-src|data-original|data-lazy-src|data-image)=["']([^"']+)["']/i.exec(tag)?.[1]
      || /src=["']([^"']+)["']/i.exec(tag)?.[1]
      || /srcset=["']([^"'\s,]+)/i.exec(tag)?.[1];
    if (!src) continue;
    src = src.trim().split(/\s/)[0];
    if (!src || /^data:/i.test(src)) continue;
    if (src.startsWith('//')) src = `https:${src}`;
    // 允许站内相对地址（/uploads/a.jpg），由抓取器按页面地址解析成绝对地址
    if (!/^https?:\/\//i.test(src) && !src.startsWith('/')) continue;
    if (/\.(svg|ico|gif)(\?|$)/i.test(src)) continue;
    if (pickTag && !pickTag(tag, src)) continue;
    const alt = /alt=["']([^"']*)["']/i.exec(tag)?.[1] || '';
    // 图片前后各 200 字纯文本：建筑站点 alt 常是版权描述，真正能用的线索在邻近段落。
    // 去标签由调用方决定（这里只切原文，避免 images 依赖 HTML 解析）。
    const before = String(html).slice(Math.max(0, match.index - 1200), match.index);
    const after = String(html).slice(match.index + tag.length, match.index + tag.length + 1200);
    out.push({ src, alt, context: { before, after } });
    if (out.length >= 40) break;
  }
  return out;
}

function normalizeUrl(src) {
  try {
    const url = new URL(src);
    url.hash = '';
    url.search = '';
    return `${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return String(src);
  }
}

export function fingerprint(src) {
  return hashHex(normalizeUrl(src));
}

// URL 里的英文关键词权重最高，其次是 alt，最后是上下文；命中词一起返回，便于复核。
function scoreGroups({ alt = '', context = '', src = '' }) {
  const hay = [
    { text: String(src).toLowerCase(), weight: 3, where: 'URL' },
    { text: String(alt).toLowerCase(), weight: 2, where: 'alt' },
    { text: String(context).toLowerCase(), weight: 1, where: '正文' },
  ];
  return GROUP_DEFS.map((group) => {
    const matched = [];
    let score = 0;
    for (const field of hay) {
      for (const keyword of group.kw) {
        if (!field.text.includes(keyword.toLowerCase())) continue;
        if (matched.some((item) => item.keyword === keyword)) continue;
        // 强特征再加一份权重：同一个词出现即能定组，弱特征只作旁证。
        const strong = Array.isArray(group.strong) && group.strong.includes(keyword);
        score += field.weight * (strong ? 2 : 1);
        matched.push({ keyword, where: field.where, strong });
      }
    }
    return { label: group.label, score, matched };
  }).sort((a, b) => b.score - a.score);
}

export function autoTag({ alt = '', context = '', src = '' }) {
  const ranked = scoreGroups({ alt, context, src });
  const best = ranked[0];
  const tags = ranked.filter((item) => item.score > 0).map((item) => item.label);
  // 阈值不能只看绝对分：命中多个组时每组分都低，会把「其实有线索」判成未归类。
  // 改看「最高分是否明显领先」——有 1 分且唯一，或者领先第二名 1 分以上，都算有依据。
  const second = ranked[1]?.score || 0;
  const confident = Boolean(best) && best.score > 0 && (best.score >= 2 || best.score > second);
  return {
    tags,
    group_type: confident ? best.label : '未归类',
    reason: confident
      ? best.matched.slice(0, 3).map((item) => `${item.keyword}（${item.where}）`).join('、')
      : '没有足够的关键词线索',
    confidence: Math.min(1, (best?.score || 0) / 6),
  };
}

export function addImage({ projectId, caseId, src, alt = '', context = '', sort = null }) {
  if (!src || !/^https?:\/\//i.test(src)) throw new Error('图片地址无效');
  const fp = fingerprint(src);
  // 去重只在同一案例内进行：不同项目引用同一张图是合理需求。
  const dup = one('SELECT * FROM images WHERE case_id = ? AND fingerprint = ?', caseId, fp);
  if (dup) return { image: hydrate(dup), duplicate: true };

  const { tags, group_type, reason } = autoTag({ alt, context, src });
  const nextSort = sort ?? ((one('SELECT COALESCE(MAX(sort), -1) AS s FROM images WHERE case_id = ?', caseId)?.s || -1) + 1);
  const { lastId } = run(
    `INSERT INTO images (case_id, project_id, url, alt, context, auto_tags, group_type, sort, status, group_source, group_reason, group_history)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'remote', 'auto', ?, '[]')`,
    caseId,
    projectId,
    src,
    String(alt || '').slice(0, 300),
    String(context || '').slice(0, 600),
    JSON.stringify(tags),
    group_type,
    nextSort,
    String(reason || '').slice(0, 200),
  );
  return { image: getImage(lastId), duplicate: false };
}

function hydrate(row) {
  if (!row) return row;
  let tags = [];
  try { tags = JSON.parse(row.auto_tags || '[]'); } catch { tags = []; }
  let history = [];
  try { history = JSON.parse(row.group_history || '[]'); } catch { history = []; }
  // 本地缓存路径属于服务端细节，不返回给前端
  const { cache_path, ...rest } = row;
  return {
    ...rest,
    auto_tags: tags,
    group_history: history,
    group_source: row.group_source || 'auto',
    cached: Boolean(cache_path),
  };
}

function getImageRow(id) {
  const row = one('SELECT * FROM images WHERE id = ?', id);
  if (!row) throw notFound('图片不存在');
  return row;
}

export function getImage(id) {
  return hydrate(getImageRow(id));
}

export function listCaseImages(caseId) {
  return all('SELECT * FROM images WHERE case_id = ? ORDER BY sort ASC, id ASC', caseId).map(hydrate);
}

export function storyboard(caseId) {
  const images = listCaseImages(caseId);
  const groups = GROUP_DEFS
    .map((g) => ({ ...g, images: images.filter((i) => i.group_type === g.label) }))
    .filter((g) => g.images.length);
  const ungrouped = images.filter((i) => !GROUP_DEFS.some((g) => g.label === i.group_type));
  if (ungrouped.length) groups.push({ key: 'other', label: '未归类', images: ungrouped });
  const ungroupedCount = ungrouped.length;
  return {
    case_id: caseId,
    total: images.length,
    groups,
    ungrouped: ungroupedCount,
    judging: regroupCandidates(caseId),
  };
}

// 人工改判时留一条历史：从哪个组改到哪个组、什么时候、依据是什么。
export function setImageGroup(id, groupType, { reason = '' } = {}) {
  if (!GROUP_LABELS.includes(groupType)) throw new Error('未知的图组');
  const row = getImageRow(id);
  const history = (() => {
    try { return JSON.parse(row.group_history || '[]'); } catch { return []; }
  })();
  history.push({
    from: row.group_type || '未归类',
    to: groupType,
    at: new Date().toISOString(),
    source: 'person',
    reason: String(reason || '').slice(0, 200),
  });
  run(
    'UPDATE images SET group_type = ?, group_source = ?, group_reason = ?, group_history = ? WHERE id = ?',
    groupType,
    'person',
    String(reason || '').slice(0, 200),
    JSON.stringify(history.slice(-20)),
    id,
  );
  return getImage(id);
}

// 复看：一张图最近一次人工改判之后，同案例里还有多少张没被改过。
export function regroupCandidates(caseId) {
  const images = listCaseImages(caseId);
  const corrected = images.filter((image) => image.group_source === 'person');
  const pending = images.filter((image) => image.group_source !== 'person');
  return {
    case_id: caseId,
    total: images.length,
    corrected: corrected.length,
    pending: pending.length,
    lastCorrections: corrected
      .flatMap((image) => image.group_history.map((item) => ({ ...item, image_id: image.id, url: image.url })))
      .slice(-10)
      .reverse(),
  };
}

export function updateImage(id, patch) {
  const current = getImage(id);
  const groupType = patch.group_type ?? current.group_type;
  if (!GROUP_LABELS.includes(groupType)) throw new Error('未知的图组');
  const alt = patch.alt !== undefined ? String(patch.alt).slice(0, 300) : current.alt;
  const sort = patch.sort !== undefined ? Number(patch.sort) || 0 : current.sort;
  if (patch.group_type !== undefined && groupType !== current.group_type) {
    return setImageGroup(id, groupType, { reason: '在故事板里手动改判' });
  }
  run('UPDATE images SET alt = ?, sort = ? WHERE id = ?', alt, sort, id);
  return getImage(id);
}

export function removeImage(id) {
  const row = one('SELECT * FROM images WHERE id = ?', id);
  if (!row) throw notFound('图片不存在');
  if (row.cache_path) {
    import('node:fs/promises').then(({ unlink }) => unlink(row.cache_path).catch(() => {}));
  }
  run('DELETE FROM images WHERE id = ?', id);
  return { ok: true };
}

const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

// 把远程图缓存到本地：热链失效或断网时故事板仍然可用。
export async function cacheImage(id) {
  const image = getImageRow(id);
  if (image.cache_path) return getImage(id);
  const res = await safeFetch(image.url, {
    timeoutMs: config.fetchTimeoutMs,
    maxBytes: config.imageMaxBytes,
    accept: 'image/*',
    headers: { Referer: new URL(image.url).origin },
  });
  if (!res.ok) throw new Error(`图片下载失败：HTTP ${res.status}`);
  const mime = String(res.headers.get('content-type') || '').split(';')[0].toLowerCase();
  if (!mime.startsWith('image/')) throw new Error('返回内容不是图片');
  if (res.buffer.length < 512) throw new Error('图片内容为空');
  const ext = EXT_BY_MIME[mime] || extOf(new URL(image.url).pathname) || '.img';
  mkdirSync(path.join(paths.cache, 'images'), { recursive: true });
  const file = path.join(paths.cache, 'images', `${createHash('sha1').update(image.url).digest('hex').slice(0, 16)}${ext}`);
  await writeFile(file, res.buffer);
  run(
    `UPDATE images SET cache_path = ?, mime = ?, bytes = ?, status = 'cached', fetched_at = datetime('now') WHERE id = ?`,
    file,
    mime,
    res.buffer.length,
    id,
  );
  return getImage(id);
}

export async function ensureImageFile(id) {
  const image = getImageRow(id);
  // cache_path 只是一个「曾经缓存过」的标记：缓存目录被手动清空、或换了机器恢复数据库之后，
  // 路径还在但文件已经不在了。这时按缓存命中直接 sendFile 只会 404，得清掉标记重新下载。
  if (image.cache_path && existsSync(image.cache_path)) return image;
  if (image.cache_path) {
    run("UPDATE images SET cache_path = '', status = 'remote' WHERE id = ?", id);
  }
  await cacheImage(id);
  return getImageRow(id);
}

export function countImages(projectId) {
  return one('SELECT COUNT(*) AS c FROM images WHERE project_id = ?', projectId)?.c || 0;
}

export function imagesOfProject(projectId) {
  return all('SELECT * FROM images WHERE project_id = ? ORDER BY id DESC', projectId).map(hydrate);
}
