// 案例分类：两个维度（外形结构 / 功能组织）。
//
// 维度定义只有这一份：前端通过 /meta 读、后端校验、Agent 工具都从这里取。
// 关键词打分是纯函数（可复现）；AI 打分在 api 层，因为要调模型。
export const CASE_SHAPE_DIMS = [
  { key: 'mass', label: '大体块', kw: ['大体量', '单一体块', '整体', '盒子', '封闭', 'monolithic', 'single volume'] },
  { key: 'cluster', label: '小体块组合', kw: ['体块组合', '分散', '聚落', '群体', '小屋', 'pavilion', 'cluster'] },
  { key: 'frame', label: '线条/框架', kw: ['框架', '格栅', '线条', '桁架', '柱廊', '幕墙', 'frame', 'lattice'] },
  { key: 'curve', label: '曲面/异形', kw: ['曲面', '曲线', '异形', '扭转', '流动', 'shell', 'curved'] },
] as const;

export const CASE_FUNCTION_DIMS = [
  { key: 'single', label: '单一功能', kw: ['单一功能', '专用', '独立', 'single program'] },
  { key: 'linear', label: '线性组织', kw: ['线性', '走廊', '串联', '带状', '长条', 'linear'] },
  { key: 'repeat', label: '单元重复', kw: ['单元', '重复', '模块', '标准间', '客房', '教室', 'module', 'repeat'] },
  { key: 'shared', label: '公共空间串联', kw: ['中庭', '大厅', '庭院', '公共空间', '共享', 'atrium', 'shared'] },
] as const;

export interface DimDef {
  key: string;
  label: string;
  kw: readonly string[];
}

export interface DimScore extends DimDef {
  hits: number;
}

function scoreDims(text: string, dims: readonly DimDef[]): DimScore | undefined {
  const corpus = text.toLowerCase();
  // 稳定排序：hit 数相同时保留定义顺序，否则同一份输入两次打分可能给出不同结果。
  return dims
    .map((d) => ({ ...d, hits: d.kw.filter((k) => corpus.includes(k.toLowerCase())).length }))
    .sort((a, b) => b.hits - a.hits)[0];
}

export type ClassificationVia = 'heuristic' | 'ai';

export interface ClassifyResult {
  shape: string;
  function: string;
  confidence: number | null;
  via: ClassificationVia;
  reason?: string;
}

/** 关键词启发式：无命中时两项都给「待定」，不硬套一个维度。 */
export function heuristicClassify(content = '', title = ''): ClassifyResult {
  const text = `${title}\n${content}`;
  const shape = scoreDims(text, CASE_SHAPE_DIMS);
  const fn = scoreDims(text, CASE_FUNCTION_DIMS);
  return {
    shape: shape && shape.hits > 0 ? shape.label : '待定',
    function: fn && fn.hits > 0 ? fn.label : '待定',
    confidence: null,
    via: 'heuristic',
  };
}

/**
 * 把模型的 JSON 结果翻译成分类，**只接受定义里存在的标签**。
 * 模型给了别的词就退回启发式 —— 宁可给一个可复现的近似，也不写进一个前端不认识的值。
 */
export function classificationFromAi(
  payload: { shape?: unknown; function?: unknown; confidence?: unknown; reason?: unknown } | null,
  fallback: ClassifyResult,
): ClassifyResult {
  if (!payload) return fallback;
  const shapeOk = CASE_SHAPE_DIMS.some((d) => d.label === payload.shape);
  const fnOk = CASE_FUNCTION_DIMS.some((d) => d.label === payload.function);
  if (!shapeOk || !fnOk) return fallback;
  return {
    shape: String(payload.shape),
    function: String(payload.function),
    confidence: Math.min(1, Math.max(0, Number(payload.confidence) || 0.75)),
    via: 'ai',
    reason: String(payload.reason || ''),
  };
}