// 案例分类器：按「外形结构」与「功能组织」两个维度打标
import { defaultAi } from '../ai/provider.mjs';

export const SHAPE_DIMS = ['大体块', '小体块组合', '线条/框架', '曲面/异形'];
export const FUNCTION_DIMS = ['单一功能', '线性组织', '单元重复', '公共空间串联'];

// 基于关键词的启发式分类（mock 阶段可离线工作，无需真实 AI）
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

export function classifyCase(cas, { ai = defaultAi() } = {}) {
  const h = heuristicClassify(cas.content, cas.title);
  // 若配置真实 AI，可在此调用 ai.classify 强化；mock 阶段启发式足够
  return {
    shape: h.shape,
    fn: h.fn,
    via: 'heuristic(mock)',
  };
}