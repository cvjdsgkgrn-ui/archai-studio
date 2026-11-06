// 案例：网页抓取或手动录入，自动分类，正文图片进故事板。
import { all, one, normalizeRow, run, touchProject } from '../db.mjs';
import { HttpError, notFound } from '../http.mjs';
import { nowIso, asText } from '../util.mjs';
import { classifyCase } from './classifier.mjs';
import { fetchCase } from './crawler.mjs';
import { addImage, listCaseImages, storyboard } from './images.mjs';
import { appendEntry } from './chain.mjs';

function hydrate(row) {
  const c = normalizeRow(row, ['tags', 'external_meta']);
  return {
    ...c,
    tags: Array.isArray(c.tags) ? c.tags : [],
    external_meta: c.external_meta && typeof c.external_meta === 'object' ? c.external_meta : {},
  };
}

export function listCases(projectId) {
  return all(
    `SELECT c.*, (SELECT COUNT(*) FROM images i WHERE i.case_id = c.id) AS image_count
     FROM cases c WHERE c.project_id = ? ORDER BY c.id DESC`,
    projectId,
  ).map(hydrate);
}

export function getCase(id) {
  const row = one(
    `SELECT c.*, (SELECT COUNT(*) FROM images i WHERE i.case_id = c.id) AS image_count
     FROM cases c WHERE c.id = ?`,
    id,
  );
  if (!row) throw notFound('案例不存在');
  return hydrate(row);
}

export function getCaseDetail(id) {
  const item = getCase(id);
  return { ...item, images: listCaseImages(id), storyboard: storyboard(id) };
}

export async function createCase(projectId, { title, url = '', content = '', note = '', classify = true }) {
  // 任意一个文本字段传对象都会变成 "[object Object]" 存进库，先在入口挡掉。
  if ([title, url, content, note].some((v) => asText(v) === null)) {
    throw new HttpError(400, '案例的标题、链接、正文、备注都必须是文本');
  }
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) throw new HttpError(400, '案例标题不能为空');
  const { lastId } = run(
    `INSERT INTO cases (project_id, title, url, source, content, note, tags, category_shape, category_function, created_at)
     VALUES (?, ?, ?, ?, ?, ?, '[]', '', '', ?)`,
    projectId,
    cleanTitle.slice(0, 200),
    String(url || '').slice(0, 1000),
    sourceOf(url),
    String(content || '').slice(0, 20000),
    String(note || '').slice(0, 1000),
    nowIso(),
  );
  touchProject(projectId);
  // 之前这里没 await：接口先返回，分类结果晚一步才落库，用户看到的是空分类，
  // 分类过程抛错时还会变成没人接的 unhandledRejection。
  if (classify) await applyClassification(lastId).catch(() => {});
  appendEntry(projectId, {
    kind: 'case',
    title: '新增案例',
    body: `${cleanTitle}${url ? `（${url}）` : ''}`,
    refType: 'case',
    refId: lastId,
  });
  return getCase(lastId);
}

function sourceOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

export function applyClassification(caseId) {
  const cas = getCase(caseId);
  return classifyCase(cas).then((result) => {
    run(
      'UPDATE cases SET category_shape = ?, category_function = ? WHERE id = ?',
      result.shape || '',
      result.function || '',
      caseId,
    );
    return { ...getCase(caseId), classification: result };
  });
}

export async function createFromUrl(projectId, url) {
  let page;
  try {
    page = await fetchCase(url);
  } catch (err) {
    // 抓取失败属于用户输入问题，返回 400 并保留具体原因（超时/内网拦截/非网页…）
    throw new HttpError(400, err.message);
  }
  if (!page.title) throw new HttpError(400, '未能从该页面提取标题');
  const cas = await createCase(projectId, {
    title: page.title,
    url: page.url,
    content: page.content,
    note: page.description || '',
    classify: false,
  });
  const images = [];
  for (const item of page.images) {
    try {
      const added = addImage({ projectId, caseId: cas.id, src: item.src, alt: item.alt });
      if (!added.duplicate) images.push(added.image);
    } catch {
      // 单张图片失败不影响整篇案例
    }
  }
  const classified = await applyClassification(cas.id);
  appendEntry(projectId, {
    kind: 'case',
    title: '抓取案例',
    body: `${page.title}\n来源：${page.url}\n提取图片 ${images.length} 张，分类：${classified.category_shape || '待定'} / ${classified.category_function || '待定'}`,
    refType: 'case',
    refId: cas.id,
  });
  return { case: classified, images: images.length, storyboard: storyboard(cas.id) };
}

export function updateCase(id, patch) {
  const current = getCase(id);
  for (const field of ['title', 'url', 'content', 'note']) {
    if (patch[field] !== undefined && asText(patch[field]) === null) {
      throw new HttpError(400, '案例的标题、链接、正文、备注都必须是文本');
    }
  }
  const title = patch.title !== undefined ? String(patch.title).trim() : current.title;
  if (!title) throw new HttpError(400, '案例标题不能为空');
  const url = patch.url !== undefined ? String(patch.url).slice(0, 1000) : current.url;
  run(
    `UPDATE cases SET title = ?, url = ?, source = ?, content = ?, note = ?, category_shape = ?, category_function = ?, tags = ? WHERE id = ?`,
    title.slice(0, 200),
    url,
    // 换了链接，来源域名要跟着变：旧代码只改 url，列表里一直挂着上一个站点的名字
    sourceOf(url) || current.source,
    patch.content !== undefined ? String(patch.content).slice(0, 20000) : current.content,
    patch.note !== undefined ? String(patch.note).slice(0, 1000) : current.note,
    patch.category_shape !== undefined ? String(patch.category_shape).slice(0, 40) : current.category_shape,
    patch.category_function !== undefined ? String(patch.category_function).slice(0, 40) : current.category_function,
    JSON.stringify(Array.isArray(patch.tags) ? patch.tags.map(String) : current.tags),
    id,
  );
  if (current.project_id) touchProject(current.project_id);
  return getCase(id);
}

export function removeCase(id) {
  const cas = getCase(id);
  run('DELETE FROM cases WHERE id = ?', id);
  if (cas.project_id) touchProject(cas.project_id);
  return { ok: true };
}

export function casesForContext(projectId, ids = []) {
  if (Array.isArray(ids) && ids.length) {
    const unique = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 8);
    return unique
      .map((id) => one('SELECT * FROM cases WHERE id = ? AND project_id = ?', id, projectId))
      .filter(Boolean)
      .map(hydrate);
  }
  return all('SELECT * FROM cases WHERE project_id = ? ORDER BY id DESC LIMIT 8', projectId).map(hydrate);
}
