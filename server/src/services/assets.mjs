// 素材库：登记建模/出图要复用的文件、链接与参考。
import { all, one, run, touchProject } from '../db.mjs';
import { HttpError, notFound } from '../http.mjs';
import { nowIso, parseJson } from '../util.mjs';
import { appendEntry } from './chain.mjs';

export const ASSET_KINDS = [
  { key: 'image', label: '图片' },
  { key: 'model', label: '模型' },
  { key: 'drawing', label: '图纸' },
  { key: 'reference', label: '参考资料' },
  { key: 'link', label: '链接' },
];

function hydrate(row) {
  return { ...row, tags: parseJson(row.tags, []) };
}

export function listAssets(projectId) {
  return all('SELECT * FROM assets WHERE project_id = ? ORDER BY id DESC', projectId).map(hydrate);
}

export function createAsset(projectId, { name, kind = 'image', path = '', url = '', note = '', tags = [] }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new HttpError(400, '素材名称不能为空');
  const allowed = ASSET_KINDS.map((k) => k.key);
  const { lastId } = run(
    `INSERT INTO assets (project_id, name, kind, path, url, note, tags, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    projectId,
    cleanName.slice(0, 120),
    allowed.includes(kind) ? kind : 'reference',
    String(path || '').slice(0, 1000),
    String(url || '').slice(0, 1000),
    String(note || '').slice(0, 600),
    JSON.stringify(Array.isArray(tags) ? tags.map(String).slice(0, 12) : []),
    nowIso(),
  );
  touchProject(projectId);
  appendEntry(projectId, { kind: 'asset', title: '登记素材', body: cleanName, refType: 'asset', refId: lastId });
  return hydrate(one('SELECT * FROM assets WHERE id = ?', lastId));
}

export function updateAsset(id, patch) {
  const current = one('SELECT * FROM assets WHERE id = ?', id);
  if (!current) throw notFound('素材不存在');
  const name = patch.name !== undefined ? String(patch.name).trim() : current.name;
  if (!name) throw new HttpError(400, '素材名称不能为空');
  run(
    `UPDATE assets SET name = ?, kind = ?, path = ?, url = ?, note = ?, tags = ? WHERE id = ?`,
    name.slice(0, 120),
    patch.kind || current.kind,
    patch.path !== undefined ? String(patch.path).slice(0, 1000) : current.path,
    patch.url !== undefined ? String(patch.url).slice(0, 1000) : current.url,
    patch.note !== undefined ? String(patch.note).slice(0, 600) : current.note,
    JSON.stringify(Array.isArray(patch.tags) ? patch.tags.map(String) : parseJson(current.tags, [])),
    id,
  );
  return hydrate(one('SELECT * FROM assets WHERE id = ?', id));
}

export function removeAsset(id) {
  const row = one('SELECT * FROM assets WHERE id = ?', id);
  if (!row) throw notFound('素材不存在');
  run('DELETE FROM assets WHERE id = ?', id);
  return { ok: true };
}
