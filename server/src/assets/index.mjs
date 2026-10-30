// 素材/出图积累库：登记图片、模型、参考素材，供后续出图与深化复用。
import { db } from '../db.mjs';

export function addAsset({ project_id, name, kind = 'image', path = '', note = '' }) {
  const stmt = db.prepare('INSERT INTO assets (project_id, name, kind, path, note) VALUES (?, ?, ?, ?, ?)');
  const info = stmt.run(project_id, name, kind, path, note);
  return db.prepare('SELECT * FROM assets WHERE id = ?').get(info.lastInsertRowid);
}

export function listAssets(project_id) {
  return db.prepare('SELECT * FROM assets WHERE project_id = ? ORDER BY id DESC').all(project_id);
}

export function removeAsset(id) {
  db.prepare('DELETE FROM assets WHERE id = ?').run(id);
}