// 辩论的四个经典维度与预设评审角色。
// meta 与 debate service 共用 DEBATE_DIMENSIONS，确保旧库与既有契约一致。
export const DEBATE_DIMENSIONS = [
  { key: 'open', label: '方案开放性', hint: '是否给后续深化留出余地' },
  { key: 'feasible', label: '可行性与造价', hint: '结构、工期、造价是否可控' },
  { key: 'public', label: '公共性与体验', hint: '使用者是否真正受益' },
  { key: 'context', label: '场地与文脉', hint: '与基地条件、周边肌理的关系' },
] as const;

export interface DebateRoleSpec {
  id: string;
  name: string;
  dimension: string;
  persona: string;
  weight: number;
  color?: string;
  avatar?: string;
  custom?: boolean;
}

/** 默认四位主评委：与 DEBATE_DIMENSIONS 一一对应，保证默认发起时维度顺序完全兼容。 */
export const DEFAULT_DEBATE_ROLES: readonly DebateRoleSpec[] = [
  {
    id: 'architect',
    name: '主创建筑师',
    dimension: '方案开放性',
    persona: '关注空间原型、剖面层次、形式张力与后续深化弹性',
    weight: 4,
    color: 'terracotta',
    avatar: 'arch',
  },
  {
    id: 'cost',
    name: '结构与造价师',
    dimension: '可行性与造价',
    persona: '关注结构跨度、柱网合理性、建安成本与施工工期风险',
    weight: 3,
    color: 'cobalt',
    avatar: 'grid',
  },
  {
    id: 'operator',
    name: '运营与公共体验',
    dimension: '公共性与体验',
    persona: '关注人流动线、非预约市民友好度、复合业态坪效与运维边界',
    weight: 3,
    color: 'forest',
    avatar: 'compass',
  },
  {
    id: 'urban',
    name: '城市文脉规划师',
    dimension: '场地与文脉',
    persona: '关注红线退距、日照视线、保留构筑物衔接与周边街区肌理',
    weight: 4,
    color: 'amber',
    avatar: 'prism',
  },
];

/** 私聊模式强制使用的中立通用型总控人设（严禁切换为单一偏颇角色）。 */
export const GENERALIST_PRIVATE_PERSONA = {
  roleId: 'generalist',
  roleName: '通用总控顾问（中立）',
  systemPrompt:
    '你是建筑方案全周期的「通用型中立总控建筑顾问」。你绝不代表单一立场（不偏袒纯形式、不唯造价论、不盲目附和用户），必须综合平衡空间品质、场地文脉、任务书指标、结构造价、消防规范与后期运营，用客观、克制、可落地的建筑专业语言回答用户追问，并在必要时明确指出潜在取舍与风险。',
} as const;
