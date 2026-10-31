// 案例分类器：按「外形结构」与「功能组织」两个维度打标
import { defaultAi } from '../ai/provider.mjs';

export const SHAPE_DIMS = ['大体块', '小体块组合', '线条/框架', '曲面/异形'];
export const FUNCTION_DIMS = ['单一功能', '线性组织', '单元重复', '公共空间串联'];

// 基于关键词的启发式分类（mock / 离线时可用，无需真实 AI）
export function heuristicClassify(content = '', title = '') {
  const text = `${title} ${content}`.toLowerCase();
  const shapeHits = SHAPE_DIMS.map((d) => ({ d, n: (text.match(new RegExp(d, 'g')) || []).length }));
  const fnHits = FUNCTION_DIMS.map((d) => ({ d, n: (text.match(new RegExp(d, 'g')) || []).length }));
  const shape = shapeHits.sort((a, b) => b.n - a.n)[0];
  const fn = fnHits.sort((a, b) => b.n - a.n)[0];
  return {
    shape: shape && shape.n > 0 ? shape.d : '待定',
    fn: fn && fn.n > 0 ? fn.d : '待定',
  };
}

// 让真实 AI 从固定维度各选其一（带置信）。shape/fn 必须是 SHAPE_DIMS/FUNCTION_DIMS 之一。
async function aiClassify(cas, ai) {
  const src = [cas.title, cas.content, cas.note, (cas.external_meta || '')].filter(Boolean).join('\n').slice(0, 800);
  const out = await ai.generate(
    `判断下面这个建筑案例的「外形结构」和「功能组织」各属于哪一类。\n` +
    `「外形结构」只能选一个：${SHAPE_DIMS.join(' / ')}；「功能组织」只能选一个：${FUNCTION_DIMS.join(' / ')}。\n` +
    `只返回 JSON：{"shape":"...","function":"...","confidence":0.0-1.0}，shape 与 function 必须出自上述选项，confidence 为其把握度。\n\n` +
    `案例：\n${src}`, { signal: 'classif' });
  let data;
  try { data = JSON.parse(out); } catch { data = null; }
  if (!data || !SHAPE_DIMS.includes(data.shape) || !FUNCTION_DIMS.includes(data.function)) return null;
  return { shape: data.shape, fn: data.function, conf: Number(data.confidence) || 0.8 };
}

export async function classifyCase(cas, { ai = defaultAi() } = {}) {
  const h = heuristicClassify(cas.content, cas.title);
  // 配置了真实 AI（非 mock）时用 AI 强化；mock/离线回退启发式
  if (ai && ai.provider && ai.provider !== 'mock') {
    const r = await aiClassify(cas, ai).catch(() => null);
    if (r) return { shape: r.shape, fn: r.fn, confidence: r.conf, via: 'ai' };
    return { shape: h.shape, fn: h.fn, confidence: null, via: 'heuristic(mock)★' };
  }
  return { shape: h.shape, fn: h.fn, confidence: null, via: 'heuristic(mock)' };
}
