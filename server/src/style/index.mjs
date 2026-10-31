// 风格探索：离线启发式按 任务书+案例 文本关键词给各风格维度倾向评分，可接 AI 建议。
// 风格维度是给设计师的参考倾向，不是硬性分类——输出各维度得分与简短依据。

export const STYLE_DIMS = [
  { key: 'modern',   label: '现代简约',      kw: ['现代', '简约', 'minimal', '极简', '干净', '几何', '纯净'] },
  { key: 'local',    label: '乡土在地',      kw: ['乡土', '在地', '地域', '传统', '砖', '木构', '夯土', '地方', '文脉', '青瓦'] },
  { key: 'tech',     label: '参数化/表达',    kw: ['参数化', 'parametric', '曲面', '异形', '网格', '幕墙', '表皮', '流体'] },
  { key: 'space',    label: '空间营造',      kw: ['空间', '中庭', '庭院', '街巷', '开放', '公共空间', '轴线', '院落'] },
  { key: 'warm',     label: '温暖人文',      kw: ['温暖', '人文', '人本', '社区', '邻里', '亲和', '尺度'] },
  { key: 'green',    label: '绿色低碳',      kw: ['绿', '低碳', '可持续', '生态', '节能', '被动', '遮阳', '雨水'] },
];

// 多关键词累计计数并归一化到 0..10
export function scoreStyle({ brief = '', site = '', cases = [], enabledDims = [] }) {
  const corpus = [brief, site, ...cases.map((c) => `${c.title || ''} ${c.content || ''}`)].join(' ').toLowerCase();
  const dims = STYLE_DIMS.filter((d) => !enabledDims.length || enabledDims.includes(d.label));
  const rows = dims.map((d) => {
    const hits = d.kw.filter((k) => corpus.includes(k.toLowerCase()));
    return {
      key: d.key,
      label: d.label,
      hits,
      score: Math.min(10, hits.length * 2.5),
    };
  }).sort((a, b) => b.score - a.score);
  // 全部无命中则给中性基线
  if (rows.every((r) => r.hits.length === 0)) {
    return { dims: dims.map((d) => ({ key: d.key, label: d.label, hits: [], score: 3 })), leading: [] };
  }
  const top = rows[0].score;
  const leading = rows.filter((r) => r.score === top && r.score >= 5).map((r) => r.label);
  return { dims: rows, leading: leading.length ? leading : [rows[0].label] };
}

// 真实 AI 风格判别：让模型对每个维度以语义理解打分（0-10），避免启发式对语义性任务书失效
export async function scoreStyleAI({ brief = '', site = '', cases = [], enabledDims = [], ai }) {
  const dims = STYLE_DIMS.filter((d) => !enabledDims.length || enabledDims.includes(d.label));
  const corpus = [brief, site, ...cases.map((c) => `${c.title || ''} ${c.content || ''}`)].join('\n').slice(0, 1200);
  const listStr = dims.map((d) => d.label).join(' / ');
  const out = await ai.generate(
    '你是建筑学专家。结合下方任务书/基地/案例，评估该项目在各风格维度的倾向强度，每项打 0-10 分（数值可有小数，允许并列但用透明显出主次）。\n' +
    `维度：${listStr}\n` +
    '只返回 JSON：{"dims":{"维度名":分数,...},"leading":["主领维度名",...]}，leading 取得分最高者（代表本项目最应深化的风格）。\n\n' +
    `任务书：${brief}\n\n基地：${site}\n\n案例：\n${corpus}`, { signal: 'style' });
  let data;
  try { data = JSON.parse(out); } catch { data = null; }
  if (!data || !data.dims || typeof data.dims !== 'object') return null;
  const parsed = dims.map((d) => ({ key: d.key, label: d.label, score: Math.max(0, Math.min(10, Number(data.dims[d.label]) || 0)) }));
  const sorted = [...parsed].sort((a, b) => b.score - a.score);
  const leadingArr = (data.leading && Array.isArray(data.leading) ? data.leading : [sorted[0]?.label]).filter(Boolean);
  return { dims: sorted, leading: leadingArr.length ? leadingArr : [sorted[0].label] };
}