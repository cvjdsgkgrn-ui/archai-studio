// 项目仓储：项目是全部产物的根，删除时由外键级联清理。
import { all, one, normalizeRow, run, touchProject } from '../db.mjs';
import { HttpError, notFound } from '../http.mjs';
import { nowIso, parseJson, asText, isPlainObject } from '../util.mjs';
import { listZonings } from './zoning.mjs';
import { listMassings } from './massing.mjs';
import { listDebates } from './debate.mjs';
import { listStyles } from './style.mjs';
import { chainCount } from './chain.mjs';

function decorate(row) {
  const p = normalizeRow(row, ['site_data']);
  return {
    ...p,
    site_data: p.site_data && typeof p.site_data === 'object' ? p.site_data : parseJson(p.site_data, {}),
  };
}

export function listProjects({ includeArchived = false } = {}) {
  const where = includeArchived ? '' : 'WHERE COALESCE(archived, 0) = 0';
  const rows = all(`
    SELECT p.*,
      (SELECT COUNT(*) FROM cases c WHERE c.project_id = p.id) AS case_count,
      (SELECT COUNT(*) FROM zonings z WHERE z.project_id = p.id) AS zoning_count,
      (SELECT COUNT(*) FROM images i WHERE i.project_id = p.id) AS image_count
    FROM projects p
    ${where}
    ORDER BY COALESCE(p.updated_at, p.created_at) DESC, p.id DESC
  `);
  return rows.map(decorate);
}

export function getProject(id) {
  const row = one('SELECT * FROM projects WHERE id = ?', id);
  if (!row) throw notFound('项目不存在');
  return decorate(row);
}

export function createProject({ name, brief = '', site = '', siteData = {} }) {
  if (asText(name) === null || asText(brief) === null || asText(site) === null) {
    throw new HttpError(400, '项目名称、任务书、基地信息都必须是文本');
  }
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new HttpError(400, '项目名称不能为空');
  if (cleanName.length > 80) throw new HttpError(400, '项目名称不超过 80 字');
  const ts = nowIso();
  const { lastId } = run(
    `INSERT INTO projects (name, brief, site, site_data, status, archived, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', 0, ?, ?)`,
    cleanName,
    String(brief || '').slice(0, 20000),
    String(site || '').slice(0, 20000),
    JSON.stringify(siteData || {}),
    ts,
    ts,
  );
  return getProject(lastId);
}

export function updateProject(id, patch) {
  const current = getProject(id);
  for (const field of ['name', 'brief', 'site']) {
    if (patch[field] !== undefined && asText(patch[field]) === null) {
      throw new HttpError(400, '项目名称、任务书、基地信息都必须是文本');
    }
  }
  const name = patch.name !== undefined ? String(patch.name).trim() : current.name;
  if (!name) throw new HttpError(400, '项目名称不能为空');
  if (name.length > 80) throw new HttpError(400, '项目名称不超过 80 字');
  const brief = patch.brief !== undefined ? String(patch.brief).slice(0, 20000) : current.brief;
  const site = patch.site !== undefined ? String(patch.site).slice(0, 20000) : current.site;
  let siteData = current.site_data;
  if (patch.site_data !== undefined) {
    // 这里不能默默换成 {}：site_data 存着宽/进深/临街面，静默清空会让分区页
    // 一打开就是默认 80×60，用户看不出是自己哪一步把数据弄丢的。
    if (patch.site_data !== null && !isPlainObject(patch.site_data)) {
      throw new HttpError(400, '基地数据必须是对象');
    }
    siteData = patch.site_data || {};
  }
  const archived = patch.archived !== undefined ? (patch.archived ? 1 : 0) : current.archived ? 1 : 0;
  const ts = nowIso();
  run(
    `UPDATE projects SET name = ?, brief = ?, site = ?, site_data = ?, archived = ?, updated_at = ? WHERE id = ?`,
    name,
    brief,
    site,
    JSON.stringify(siteData),
    archived,
    ts,
    id,
  );

  // 任务书发生实质变化时，在思维链留下一条痕迹（相同内容不重复记）。
  if (patch.brief !== undefined && brief !== current.brief) {
    run(
      `INSERT INTO chain_entries (project_id, seq, kind, title, body, created_at)
       VALUES (?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM chain_entries WHERE project_id = ?), 'brief', '任务书更新', ?, ?)`,
      id,
      id,
      `任务书更新为：${brief.slice(0, 500) || '（空）'}`,
      ts,
    );
  }
  return getProject(id);
}

export function deleteProject(id) {
  const project = getProject(id);
  run('DELETE FROM projects WHERE id = ?', id);
  return { ok: true, deleted: project.id };
}

// 每阶段的「完成」口径：改这里等于改全站显示，前端只读 stages 的布尔值。
// 与 stages.mjs 里的 done 描述一一对应，改动时两边一起改。
export function stageDone(project, counts) {
  return {
    brief: Boolean(String(project.brief || '').trim()),
    cases: Number(counts.cases) > 0,
    debate: Number(counts.debates_resolved) > 0,
    zoning: Number(counts.zonings_filled) > 0,
    massing: Number(counts.massings_filled) > 0,
    style: Number(counts.styles_filled) > 0,
    chain: Number(counts.chain) > 0,
    assets: Number(counts.assets) > 0,
  };
}

export function projectOverview(id) {
  const project = getProject(id);
  const counts = one(
    `SELECT
      (SELECT COUNT(*) FROM cases WHERE project_id = ?) AS cases,
      (SELECT COUNT(*) FROM images WHERE project_id = ?) AS images,
      (SELECT COUNT(*) FROM debates WHERE project_id = ?) AS debates,
      (SELECT COUNT(*) FROM zonings WHERE project_id = ?) AS zonings,
      (SELECT COUNT(*) FROM massings WHERE project_id = ?) AS massings,
      (SELECT COUNT(*) FROM styles WHERE project_id = ?) AS styles,
      (SELECT COUNT(*) FROM assets WHERE project_id = ?) AS assets,
      (SELECT COUNT(*) FROM project_attachments WHERE project_id = ?) AS attachments,
      (SELECT COUNT(*) FROM memoranda WHERE project_id = ?) AS memos,
      (SELECT COUNT(*) FROM debates WHERE project_id = ? AND TRIM(resolution) != '') AS debates_resolved,
      (SELECT COUNT(*) FROM zonings WHERE project_id = ? AND TRIM(zones) NOT IN ('', '[]')) AS zonings_filled,
      (SELECT COUNT(*) FROM massings WHERE project_id = ? AND TRIM(blocks) NOT IN ('', '[]')) AS massings_filled,
      (SELECT COUNT(*) FROM styles WHERE project_id = ? AND TRIM(dims) NOT IN ('', '[]')) AS styles_filled`,
    id, id, id, id, id, id, id, id, id, id, id, id, id,
  );
  const zonings = listZonings(id);
  const massings = listMassings(id);
  const debates = listDebates(id);
  const styles = listStyles(id);
  return {
    project,
    counts: { ...counts, chain: chainCount(id) },
    latest: {
      zoning: zonings[0] || null,
      massing: massings[0] || null,
      debate: debates[0] || null,
      style: styles[0] || null,
    },
    stages: stageDone(project, { ...counts, chain: chainCount(id) }),
  };
}

export function touch(id) {
  touchProject(id);
}
