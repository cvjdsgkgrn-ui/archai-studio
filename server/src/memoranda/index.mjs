// 全局备忘录小册：任意阶段可随手记，AI 可就备忘内容互动/总结建议
import { db } from '../db.mjs';

export function addMemo({ project_id, role = 'user', content = '' }) {
  if (!content.trim()) return null;
  const info = db.prepare('INSERT INTO memoranda (project_id, role, content) VALUES (?,?,?)')
    .run(project_id, role, content.trim());
  return { ...db.prepare('SELECT * FROM memoranda WHERE id = ?').get(info.lastInsertRowid) };
}

export function listMemoranda(project_id) {
  return db.prepare('SELECT * FROM memoranda WHERE project_id = ? ORDER BY id').all(project_id);
}

export function removeMemo(id) {
  return db.prepare('DELETE FROM memoranda WHERE id = ?').run(id);
}

// 汇总当前备忘要点，供 AI 互动
export function summarizeMemoranda(project_id) {
  const items = listMemoranda(project_id);
  const userNotes = items.filter((m) => m.role === 'user').map((m, i) => `备忘${i + 1}：${m.content}`);
  return userNotes.length ? userNotes.join('\n') : '';
}