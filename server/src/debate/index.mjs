// 人机辩论器：围绕拟收敛方向生成正反论点 → 汇总收敛方向
import { defaultAi } from '../ai/provider.mjs';

const ARCHETYPES = ['方案开放性', '可行性/建造成本', '公共性/使用体验', '与场地文脉关系'];

// 生成辩论草稿：为给定方向与案例生成正(pro)/反(con)论点
export async function draftDebate({ direction, cases = [], ai = defaultAi() } = {}) {
  const caseTitles = cases.slice(0, 5).map((c) => c.title || c.url).join('、');
  const unit = async (archetype) => ({
    role: 'ai_critic',
    point: archetype,
    pro: `${await ai.generate(archetype, { signal: 'pro' })} 参考案例：${caseTitles || '（暂无）'}`,
    con: `${await ai.generate(archetype, { signal: 'con' })} 需评估 ${direction || '此方向'} 的风险。`,
  });
  const draft = await Promise.all(ARCHETYPES.map(unit));
  return draft;
}

// 收敛：简单多数/关键词匹配，选出倾向最大的方向（mock）
export function resolveDebate({ direction, draft = [] } = {}) {
  const base = direction || '当前方向';
  return {
    resolution: `采纳「${base}」，其在场地公共性与可行性上更平衡。可进一步结合红线细化。`,
    confidence: 0.6,
  };
}