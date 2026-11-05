// 思维链：追加式记录。每次生成/修改都留一条，可追溯、可导出。
import { all, one, run, touchProject } from '../db.mjs';
import { notFound } from '../http.mjs';
import { nowIso } from '../util.mjs';

export const CHAIN_KINDS = [
  { key: 'brief', label: '任务书' },
  { key: 'case', label: '案例' },
  { key: 'debate', label: '辩论' },
  { key: 'zoning', label: '分区' },
  { key: 'model', label: '体块' },
  { key: 'style', label: '风格' },
  { key: 'asset', label: '素材' },
  { key: 'note', label: '笔记' },
];

const KIND_LABEL = Object.fromEntries(CHAIN_KINDS.map((k) => [k.key, k.label]));

export function chainCount(projectId) {
  return one('SELECT COUNT(*) AS c FROM chain_entries WHERE project_id = ?', projectId)?.c || 0;
}

export function listChain(projectId) {
  return all(
    `SELECT * FROM chain_entries WHERE project_id = ? ORDER BY seq ASC, id ASC`,
    projectId,
  );
}

export function appendEntry(projectId, { kind = 'note', title = '', body = '', refType = '', refId = null }) {
  const seq = (one('SELECT COALESCE(MAX(seq), 0) AS s FROM chain_entries WHERE project_id = ?', projectId)?.s || 0) + 1;
  const ts = nowIso();
  const { lastId } = run(
    `INSERT INTO chain_entries (project_id, seq, kind, title, body, ref_type, ref_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    projectId,
    seq,
    CHAIN_KINDS.some((k) => k.key === kind) ? kind : 'note',
    String(title || '').slice(0, 200),
    String(body || '').slice(0, 12000),
    String(refType || ''),
    refId || null,
    ts,
  );
  touchProject(projectId);
  return one('SELECT * FROM chain_entries WHERE id = ?', lastId);
}

export function removeEntry(id) {
  const row = one('SELECT * FROM chain_entries WHERE id = ?', id);
  if (!row) throw notFound('记录不存在');
  run('DELETE FROM chain_entries WHERE id = ?', id);
  return { ok: true };
}

export function exportMarkdown(projectId, projectName = '项目') {
  const entries = listChain(projectId);
  const lines = [
    `# ${projectName} · 设计思维链`,
    '',
    `> 导出时间：${nowIso().slice(0, 16).replace('T', ' ')}　共 ${entries.length} 条记录`,
    '',
  ];
  if (!entries.length) {
    lines.push('_暂无记录。_');
  }
  for (const entry of entries) {
    lines.push(`## ${entry.seq}. ${entry.title || KIND_LABEL[entry.kind] || '记录'}`);
    lines.push('');
    lines.push(`\`${entry.created_at.slice(0, 16).replace('T', ' ')}\``);
    lines.push('');
    lines.push(entry.body || '');
    lines.push('');
  }
  return lines.join('\n');
}
