// 辩论的四个维度。meta 与 debate service 都从这一份读，
// 分成两处就会出现「下拉框有第五项、服务只认四项」这种错位。
export const DEBATE_DIMENSIONS = [
  { key: 'open', label: '方案开放性', hint: '是否给后续深化留出余地' },
  { key: 'feasible', label: '可行性与造价', hint: '结构、工期、造价是否可控' },
  { key: 'public', label: '公共性与体验', hint: '使用者是否真正受益' },
  { key: 'context', label: '场地与文脉', hint: '与基地条件、周边肌理的关系' },
] as const;
