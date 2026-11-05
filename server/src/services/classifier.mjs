// 案例分类：两个维度（外形结构 / 功能组织）。AI 可用时优先 AI，否则关键词启发式。
import { generate, aiStatus } from '../ai.mjs';

export const SHAPE_DIMS = [
  { key: 'mass', label: '大体块', kw: ['大体量', '单一体块', '整体', '盒子', '封闭', 'monolithic', 'single volume'] },
  { key: 'cluster', label: '小体块组合', kw: ['体块组合', '分散', '聚落', '群体', '小屋', 'pavilion', 'cluster'] },
  { key: 'frame', label: '线条/框架', kw: ['框架', '格栅', '线条', '桁架', '柱廊', '幕墙', 'frame', 'lattice'] },
  { key: 'curve', label: '曲面/异形', kw: ['曲面', '曲线', '异形', '扭转', '流动', 'shell', 'curved'] },
];

export const FUNCTION_DIMS = [
  { key: 'single', label: '单一功能', kw: ['单一功能', '专用', '独立', 'single program'] },
  { key: 'linear', label: '线性组织', kw: ['线性', '走廊', '串联', '带状', '长条', 'linear'] },
  { key: 'repeat', label: '单元重复', kw: ['单元', '重复', '模块', '标准间', '客房', '教室', 'module', 'repeat'] },
  { key: 'shared', label: '公共空间串联', kw: ['中庭', '大厅', '庭院', '公共空间', '共享', 'atrium', 'shared'] },
];

function scoreDims(text, dims) {
  const corpus = text.toLowerCase();
  return dims
    .map((d) => ({ ...d, hits: d.kw.filter((k) => corpus.includes(k.toLowerCase())).length }))
    .sort((a, b) => b.hits - a.hits)[0];
}

export function heuristicClassify(content = '', title = '') {
  const text = `${title}\n${content}`;
  const shape = scoreDims(text, SHAPE_DIMS);
  const fn = scoreDims(text, FUNCTION_DIMS);
  return {
    shape: shape && shape.hits > 0 ? shape.label : '待定',
    function: fn && fn.hits > 0 ? fn.label : '待定',
    confidence: null,
    via: 'heuristic',
  };
}

export async function classifyCase(cas) {
  const fallback = heuristicClassify(cas.content || '', cas.title || '');
  if (aiStatus().provider === 'mock') return fallback;

  const source = [cas.title, cas.content].filter(Boolean).join('\n').slice(0, 2500);
  const data = await generate({
    task: 'classify',
    json: true,
    system: '你是建筑案例研究者，只输出 JSON。',
    prompt: `判断下面案例的「外形结构」和「功能组织」，各选一个。
外形结构只能选：${SHAPE_DIMS.map((d) => d.label).join(' / ')}
功能组织只能选：${FUNCTION_DIMS.map((d) => d.label).join(' / ')}
只返回 JSON：{"shape":"...","function":"...","confidence":0.0-1.0,"reason":"一句话依据"}

案例：
${source}`,
  }).catch(() => null);

  if (!data) return fallback;
  const shapeOk = SHAPE_DIMS.some((d) => d.label === data.shape);
  const fnOk = FUNCTION_DIMS.some((d) => d.label === data.function);
  if (!shapeOk || !fnOk) return fallback;
  return {
    shape: data.shape,
    function: data.function,
    confidence: Math.min(1, Math.max(0, Number(data.confidence) || 0.75)),
    via: 'ai',
    reason: String(data.reason || ''),
  };
}
