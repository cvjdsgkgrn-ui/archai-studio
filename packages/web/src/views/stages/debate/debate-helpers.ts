import type { Case, DebateRoleSpec, Project, Site } from '../../../lib/types.js';

/** 默认四位主评委，与后端 DEBATE_DIMENSIONS 顺序一致。 */
export const DEFAULT_ROLES: DebateRoleSpec[] = [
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

/** 一键可扩展的常用专业评委。 */
export const EXTRA_ROLES: DebateRoleSpec[] = [
  {
    id: 'code',
    name: '消防与规范审图',
    dimension: '规范与安全',
    persona: '严查疏散距离、消防登高面、防火分区、无障碍与退线合规底线',
    weight: 4,
    color: 'plum',
    avatar: 'cube',
  },
  {
    id: 'client',
    name: '业主 / 甲方代表',
    dimension: '投资与周期',
    persona: '关注核心卖点、分期投入产出、可租/可售占比与交付节点',
    weight: 3,
    color: 'coral',
    avatar: 'dome',
  },
  {
    id: 'green',
    name: '低碳可持续顾问',
    dimension: '绿色与能耗',
    persona: '关注被动式采光通风、遮阳表皮、材料碳排与全生命周期能耗',
    weight: 3,
    color: 'teal',
    avatar: 'spark',
  },
];

export interface SuggestedDebateTopic {
  id: string;
  label: string;
  mode: 'single' | 'ab';
  direction: string;
  optionA?: string;
  optionB?: string;
  sourceTag: string;
}

/** 将后端 1~5 分制（或旧版 0~1 小数）统一换算为 1~5 星级与百分比，修复旧版 100% 截断 Bug。 */
export function normalizeRoleWeight(rawWeight: number): { score: number; pct: number } {
  const n = Number(rawWeight);
  if (!Number.isFinite(n) || n <= 0) return { score: 3, pct: 60 };
  if (n <= 1) {
    const score = Math.max(1, Math.min(5, Math.round(n * 5)));
    return { score, pct: Math.round(n * 100) };
  }
  const score = Math.max(1, Math.min(5, Math.round(n)));
  return { score, pct: Math.round((score / 5) * 100) };
}

/** 承接阶段 1（场地）+ 阶段 2（任务书）+ 阶段 3（案例）自动合成贴合当前项目的辩论议题。 */
export function buildProjectDebateTopics(
  project: Project | undefined,
  site: Site | undefined,
  cases: readonly Case[],
): SuggestedDebateTopic[] {
  const out: SuggestedDebateTopic[] = [];
  const siteData = (project?.site_data ?? {}) as Record<string, unknown>;
  const briefSpec = (siteData.brief_spec ?? {}) as Record<string, unknown>;
  const programs = Array.isArray(briefSpec.programs)
    ? (briefSpec.programs as { name?: string }[]).map((p) => String(p?.name ?? '').trim()).filter(Boolean)
    : [];
  const innovations = Array.isArray(briefSpec.innovations)
    ? briefSpec.innovations.map((v) => String(v ?? '').trim()).filter(Boolean)
    : [];
  const strategies = Array.isArray(siteData.caseStrategies)
    ? (siteData.caseStrategies as { title?: string; takeaways?: string }[])
    : [];

  // 1. 若有阶段 2 多业态功能清单 -> 生成动静分区 / 复合组织 A/B 对决
  if (programs.length >= 2) {
    const p1 = programs[0]!;
    const p2 = programs[1]!;
    out.push({
      id: 'topic-brief-ab',
      label: `A/B：${p1}与${p2}垂直叠加 vs 水平院落分区`,
      mode: 'ab',
      direction: `${p1}与${p2}多业态空间组织方式选择`,
      optionA: `首层全公共开放（${p1}），上层相对私密布局（${p2}），通过中庭大台阶串联`,
      optionB: `沿红线拆分为独立体块群落，${p1}靠主街界面，${p2}退入内院通过连廊衔接`,
      sourceTag: '来自任务书',
    });
  }

  // 2. 若有阶段 1 场地保留物/改造或大面积红线 -> 生成新旧关系议题
  const siteText = String(project?.site ?? '');
  if (siteText.includes('保留') || siteText.includes('厂房') || siteText.includes('旧') || (site && site.area > 0)) {
    out.push({
      id: 'topic-site-reuse',
      label: siteText.includes('保留') ? '保留构筑物低干预包裹 vs 强对比新建体量' : '沿主街首层架空灰空间 vs 围合式内庭院',
      mode: 'ab',
      direction: siteText.includes('保留') ? '既有保留物与新建体量的新旧关系策略' : '首层城市界面与内部庭院组织权衡',
      optionA: siteText.includes('保留')
        ? '保留原结构肌理作视觉核心，新建辅房低矮覆土退让'
        : '沿主街大面积首层架空形成全天候市民灰空间',
      optionB: siteText.includes('保留')
        ? '以鲜明当代悬挑体量跨越既有遗存，制造强识别地标'
        : '外界面克制围合，把核心活力集中在内部下沉庭院',
      sourceTag: '来自场地',
    });
  }

  // 3. 若有阶段 3 已采纳案例或转译策略 -> 生成案例落地校验议题
  if (strategies.length > 0 || cases.length > 0) {
    const refTitle = strategies[0]?.title || cases[0]?.title || '参考案例';
    const shortTitle = refTitle.slice(0, 18);
    out.push({
      id: 'topic-case-transfer',
      label: `检验「${shortTitle}」空间策略在本基地的适用性`,
      mode: 'single',
      direction: `参考「${shortTitle}」的空间组织与表皮策略在本基地直接落地的可行性与取舍`,
      sourceTag: '来自案例库',
    });
  }

  // 4. 若任务书有创新意图 -> 生成创新点落地风险校验
  if (innovations.length > 0) {
    const firstInno = innovations[0]!.slice(0, 26);
    out.push({
      id: 'topic-innovation',
      label: `创新点检验：${firstInno}`,
      mode: 'single',
      direction: `将任务书创新意图「${firstInno}」作为核心记忆点推进的造价与体验权衡`,
      sourceTag: '来自创新意图',
    });
  }

  // 通用经典快速议题保底（保证空项目也能直接点选，且保留既有测试按钮文案）
  const fallback: SuggestedDebateTopic[] = [
    {
      id: 'quick-atrium',
      label: '以中心中庭组织公共流线',
      mode: 'single',
      direction: '以中心中庭组织公共流线',
      sourceTag: '经典议题',
    },
    {
      id: 'quick-stilt',
      label: '沿主街首层架空形成城市灰空间',
      mode: 'single',
      direction: '沿主街首层架空形成城市灰空间',
      sourceTag: '经典议题',
    },
    {
      id: 'quick-terrace',
      label: '退台削切体量兼顾南向日照与露台',
      mode: 'single',
      direction: '退台削切体量兼顾南向日照与露台',
      sourceTag: '经典议题',
    },
  ];

  return [...out, ...fallback].slice(0, 6);
}
