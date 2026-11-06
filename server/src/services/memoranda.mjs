// 备忘录：随手的判断、疑问与 AI 回应，按时间累积，可作为项目上下文。
import { all, one, run, touchProject } from '../db.mjs';
import { HttpError, notFound } from '../http.mjs';
import { nowIso, truncate, asText } from '../util.mjs';
import { generate, aiStatus } from '../ai.mjs';

export function listMemoranda(projectId) {
  return all('SELECT * FROM memoranda WHERE project_id = ? ORDER BY id ASC', projectId);
}

export function addMemo(projectId, { content, role = 'user', pinned = 0 }) {
  if (asText(content) === null) throw new HttpError(400, '备忘内容必须是文本');
  const text = String(content || '').trim();
  if (!text) throw new HttpError(400, '备忘内容不能为空');
  if (text.length > 4000) throw new HttpError(400, '单条备忘不超过 4000 字');
  const { lastId } = run(
    'INSERT INTO memoranda (project_id, role, content, pinned, created_at) VALUES (?, ?, ?, ?, ?)',
    projectId,
    role === 'ai' ? 'ai' : 'user',
    text,
    pinned ? 1 : 0,
    nowIso(),
  );
  touchProject(projectId);
  return one('SELECT * FROM memoranda WHERE id = ?', lastId);
}

export function updateMemo(id, patch) {
  const row = one('SELECT * FROM memoranda WHERE id = ?', id);
  if (!row) throw notFound('备忘不存在');
  const content = patch.content !== undefined ? String(patch.content).trim() : row.content;
  if (!content) throw new HttpError(400, '备忘内容不能为空');
  run(
    'UPDATE memoranda SET content = ?, pinned = ? WHERE id = ?',
    content.slice(0, 4000),
    patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : row.pinned,
    id,
  );
  return one('SELECT * FROM memoranda WHERE id = ?', id);
}

export function removeMemo(id) {
  const row = one('SELECT * FROM memoranda WHERE id = ?', id);
  if (!row) throw notFound('备忘不存在');
  run('DELETE FROM memoranda WHERE id = ?', id);
  return { ok: true };
}

export async function askMemo(projectId, { content }) {
  const question = String(content || '').trim();
  if (!question) throw new HttpError(400, '问题不能为空');
  const history = all(
    'SELECT role, content FROM memoranda WHERE project_id = ? ORDER BY id DESC LIMIT 20',
    projectId,
  ).reverse();
  const context = history.map((m) => `${m.role === 'ai' ? 'AI' : '我'}：${truncate(m.content, 400)}`).join('\n');
  const project = one('SELECT name, brief, site FROM projects WHERE id = ?', projectId) || {};

  const userRow = addMemo(projectId, { content: question, role: 'user' });
  let answer;
  try {
    answer = await generate({
      task: 'memo',
      system: '你是建筑师的工作伙伴。回答要短（不超过 120 字）、具体，能落到下一步动作；不要重复问题，不要客套。',
      prompt: `项目：${project.name || '未命名'}
任务书摘要：${truncate(project.brief || '', 500)}
基地：${truncate(project.site || '', 300)}

最近备忘：
${context || '（暂无）'}

问题：${question}`,
    });
  } catch (err) {
    // 问题已经落库，不丢用户输入；错误交给上层提示。
    err.message = `备忘已保存，但 AI 回复失败：${err.message}`;
    throw err;
  }
  const aiRow = addMemo(projectId, { content: answer, role: 'ai' });
  return {
    question: userRow,
    answer: aiRow,
    offline: aiStatus().provider === 'mock',
  };
}
