// 思维链引擎：记录每轮从「任务书→案例→分类→辩论→分区→发展草图」的推导步骤，
// 可逐步追加、可整体导出为可更新的思维链笔记（Markdown）。
import { db } from '../db.mjs';

export const CHAIN_TYPES = ['task', 'case', 'classify', 'debate', 'zoning', 'sketch', 'note'];

export function getOrCreateChain(project_id, title = '项目思维链') {
  let chain = db.prepare('SELECT * FROM thought_chains WHERE project_id = ?').get(project_id);
  if (!chain) {
    const info = db.prepare('INSERT INTO thought_chains (project_id, title, entry) VALUES (?, ?, ?)').run(project_id, title, '[]');
    chain = db.prepare('SELECT * FROM thought_chains WHERE id = ?').get(info.lastInsertRowid);
  }
  return chain;
}

export function appendEntry(chain_id, { type = 'note', content = '' }) {
  const chain = db.prepare('SELECT * FROM thought_chains WHERE id = ?').get(chain_id);
  let entries = JSON.parse(chain.entry || '[]');
  entries.push({ step: entries.length + 1, type, content, ts: new Date().toISOString() });
  db.prepare('UPDATE thought_chains SET entry = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(entries), new Date().toISOString(), chain_id);
  return getChain(chain_id);
}

export function getChain(chain_id) {
  const c = db.prepare('SELECT * FROM thought_chains WHERE id = ?').get(chain_id);
  if (c) c.entry = JSON.parse(c.entry || '[]');
  return c;
}

export function listChains(project_id) {
  return db.prepare('SELECT * FROM thought_chains WHERE project_id = ?').all(project_id);
}

export function exportMarkdown(chain_id) {
  const c = getChain(chain_id);
  if (!c) return '# 空思维链\n';
  const body = c.entry.map((e) => `### ${e.step}. ${typeName(e.type)}\n${e.content}\n\n`).join('');
  return `# ${c.title}\n\n## 更新于 ${new Date().toISOString().slice(0, 16)}\n\n${body}`;
}

function typeName(t) {
  const map = { task: '任务书', case: '案例', classify: '案例分类', debate: '辩论', zoning: '分区', sketch: '发展草图', note: '笔记' };
  return map[t] || t;
}