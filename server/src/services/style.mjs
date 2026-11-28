// 风格探索：维度定义只有这一份，前端通过 /api/v1/meta 读取，避免前后端名称不一致。
import { all, one, run, touchProject } from '../db.mjs';
import { notFound } from '../http.mjs';
import { nowIso, round, clamp, parseJson } from '../util.mjs';
import { generate, aiStatus } from '../ai.mjs';
import { appendEntry } from './chain.mjs';
import { listCases } from './cases.mjs';
import { getSettings } from './settings.mjs';

export const STYLE_DIMS = [
  { key: 'modern', label: '现代简约', kw: ['现代', '简约', '极简', '干净', '几何', '纯净', 'minimal'] },
  { key: 'local', label: '乡土在地', kw: ['乡土', '在地', '地域', '传统', '砖', '木构', '夯土', '青瓦', '文脉'] },
  { key: 'tech', label: '参数化表达', kw: ['参数化', '曲面', '异形', '网格', '幕墙', '表皮', '流体', 'parametric'] },
  { key: 'space', label: '空间营造', kw: ['空间', '中庭', '庭院', '街巷', '轴线', '院落', '公共空间'] },
  { key: 'warm', label: '温暖人文', kw: ['温暖', '人文', '人本', '社区', '邻里', '亲和', '尺度'] },
  { key: 'green', label: '绿色低碳', kw: ['绿', '低碳', '可持续', '生态', '节能', '被动', '遮阳', '雨水'] },
];

function enabledDims() {
  const list = getSettings().style?.enabledDims || [];
  return STYLE_DIMS.filter((d) => !list.length || list.includes(d.label));
}

// 证据统一结构：{ source, kind, keyword, text }。离线走关键词，AI 走模型给的片段但必须能在原文里找到。
function corpusSources({ brief = '', site = '', cases = [] } = {}) {
  return [
    { kind: 'brief', label: '任务书', text: String(brief || '') },
    { kind: 'site', label: '基地', text: String(site || '') },
    ...cases.map((item, index) => ({
      kind: 'case',
      label: String(item.title || `案例 ${index + 1}`).slice(0, 40),
      text: String(item.content || ''),
    })),
  ].filter((source) => source.text.trim());
}

function snippet(text, keyword, width = 32) {
  const lower = text.toLowerCase();
  const index = lower.indexOf(String(keyword).toLowerCase());
  if (index < 0) return '';
  const start = Math.max(0, index - width);
  const end = Math.min(text.length, index + String(keyword).length + width);
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

export function scoreStyle({ brief = '', site = '', cases = [] } = {}) {
  const sources = corpusSources({ brief, site, cases });
  const dims = enabledDims();
  const rows = dims.map((d) => {
    const evidence = [];
    const seen = new Set();
    for (const source of sources) {
      for (const keyword of d.kw) {
        const key = `${source.label}:${keyword}`;
        if (seen.has(key)) continue;
        if (!source.text.toLowerCase().includes(keyword.toLowerCase())) continue;
        seen.add(key);
        evidence.push({ source: source.label, kind: source.kind, keyword, text: snippet(source.text, keyword) });
        if (evidence.length >= 3) break;
      }
      if (evidence.length >= 3) break;
    }
    const hits = [...new Set(evidence.map((item) => item.keyword))];
    return {
      key: d.key,
      label: d.label,
      hits,
      score: Math.min(10, hits.length * 2.4),
      evidence,
      basis: evidence.length ? 'keyword' : 'none',
    };
  });
  const max = Math.max(0, ...rows.map((r) => r.score));
  if (max === 0) {
    return {
      dims: rows.map((r) => ({ ...r, score: 3 })),
      leading: [],
      note: '任务书与案例里没有出现明显的风格线索，先按中性处理；补充材料描述后重新评估会更准。',
    };
  }
  const sorted = [...rows].sort((a, b) => b.score - a.score);
  return {
    dims: sorted,
    leading: sorted.filter((r) => r.score === max && r.score >= 4.8).map((r) => r.label).slice(0, 2),
    note: `依据 ${sorted.reduce((s, r) => s + r.evidence.length, 0)} 处文本线索，按关键词命中计分；这是提示而非结论。`,
  };
}

async function scoreWithAI({ brief, site, cases }) {
  if (aiStatus().provider === 'mock') return null;
  const dims = enabledDims();
  const sources = corpusSources({ brief, site, cases });
  const corpus = cases.map((c) => `${c.title}：${String(c.content || '').slice(0, 200)}`).join('\n');
  const data = await generate({
    task: 'style',
    json: true,
    system: '你是建筑评论者，打分要有依据，只输出 JSON。',
    prompt: `评估项目在各风格维度上的倾向强度（0–10，可小数）。
维度：${dims.map((d) => d.label).join(' / ')}

任务书：${brief.slice(0, 1200)}
基地：${site.slice(0, 500)}
案例：${corpus.slice(0, 900)}

每个维度给 0–2 条原文依据；没有原文依据时 evidence 给空数组，不要编造。
只返回 JSON：{"dims":{"维度名":{"score":数字,"evidence":[{"source":"任务书|基地|案例标题","text":"原文片段，最多 60 字"}]}},"leading":["最高分维度"],"suggestion":"一句深化建议"}`,
  });
  if (!data?.dims) return null;
  const rows = dims.map((d) => {
    const raw = data.dims[d.label];
    const score = round(clamp(Number(typeof raw === 'number' ? raw : raw?.score) || 0, 0, 10), 1);
    const claimed = Array.isArray(raw?.evidence) ? raw.evidence : [];
    const evidence = [];
    for (const item of claimed) {
      const text = String(item?.text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!text) continue;
      // 只采信能在原文里找到的片段；模型编的句子一律丢掉。
      const hit = sources.find((source) => source.text.includes(text))
        || sources.find((source) => source.label === String(item?.source || '') && source.text.includes(text));
      if (!hit) continue;
      evidence.push({ source: hit.label, kind: hit.kind, keyword: '', text });
      if (evidence.length >= 2) break;
    }
    return {
      key: d.key,
      label: d.label,
      hits: [],
      score,
      evidence,
      basis: evidence.length ? 'ai-text' : 'semantic',
    };
  }).sort((a, b) => b.score - a.score);
  const semantic = rows.filter((row) => row.basis === 'semantic').length;
  return {
    dims: rows,
    leading: Array.isArray(data.leading) ? data.leading.filter((l) => dims.some((d) => d.label === l)).slice(0, 2) : [],
    suggestion: String(data.suggestion || '').slice(0, 300),
    note: semantic
      ? `由 AI 按语义评分；其中 ${semantic} 个维度没有可核对的原文依据，已标注「由模型按语义判断」。`
      : '由 AI 按语义评分，证据片段已与任务书/基地/案例原文核对。',
  };
}

function offlineSuggestion(leading) {
  if (!leading.length) return '先用一张材料板和一组体量草图确定主调，再讨论细节。';
  return `围绕「${leading.join('、')}」先做两组对照：一组用材料与构造表达，一组用体量与开口表达；对比后再决定哪条更值得深化。`;
}

export function listStyles(projectId) {
  return all('SELECT * FROM styles WHERE project_id = ? ORDER BY id DESC', projectId).map((row) => ({
    ...row,
    dims: parseJson(row.dims, []),
    leading: parseJson(row.leading, []),
  }));
}

export function getStyle(id) {
  const row = one('SELECT * FROM styles WHERE id = ?', id);
  if (!row) return null;
  return { ...row, dims: parseJson(row.dims, []), leading: parseJson(row.leading, []) };
}

export async function createStyle(projectId, { useAI = true } = {}) {
  // 直接查库，避免 projects ↔ style 的循环依赖
  const project = one('SELECT * FROM projects WHERE id = ?', projectId) || { brief: '', site: '' };
  const cases = listCases(projectId);
  let result = null;
  let mode = 'rule';
  if (useAI) {
    result = await scoreWithAI({ brief: project.brief, site: project.site, cases }).catch(() => null);
    if (result) mode = 'ai';
  }
  if (!result) result = scoreStyle({ brief: project.brief, site: project.site, cases });

  let suggestion = result.suggestion || '';
  // 只有明确要 AI 参与时才请求建议。早先这里不看 useAI，纯规则评估也会发一次请求；
  // 一旦模型返回的是工具调用 JSON，那段 JSON 就会被当成「深化建议」原样存库、显示在页面上。
  if (!suggestion) {
    if (!useAI || aiStatus().provider === 'mock') {
      suggestion = offlineSuggestion(result.leading);
    } else {
      const raw = await generate({
        task: 'style',
        prompt: `项目风格倾向为「${result.leading.join('、') || '尚未明确'}」，给一条具体可执行的深化建议，不超过 80 字。`,
      }).catch(() => '');
      // 模型偶尔回结构化内容而不是建议；不像建议就退回本文，别把 JSON 当结论。
      suggestion = raw && !/^\s*[\[{]/.test(raw) ? raw : offlineSuggestion(result.leading);
    }
  }

  const { lastId } = run(
    `INSERT INTO styles (project_id, dims, leading, suggestion, mode, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    projectId,
    JSON.stringify(result.dims),
    JSON.stringify(result.leading),
    suggestion,
    mode,
    nowIso(),
  );
  touchProject(projectId);
  appendEntry(projectId, {
    kind: 'style',
    title: '风格评估',
    body: `倾向：${result.leading.join('、') || '中性'}\n${result.note || ''}\n建议：${suggestion}`,
    refType: 'style',
    refId: lastId,
  });
  return getStyle(lastId);
}

export function removeStyle(id) {
  // 和别的删除接口保持一致：不存在就 404，而不是回一个「成功了」让人以为删掉了什么。
  if (!one('SELECT id FROM styles WHERE id = ?', id)) throw notFound('风格记录不存在');
  run('DELETE FROM styles WHERE id = ?', id);
  return { ok: true };
}