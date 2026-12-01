// 流线：按「人群」划分，不是按功能划分。
//
// 这是这次最关键的一步。之前我按功能造流线（观众→售票→门厅→观众厅），
// 结果同一段路径被多条功能线重复占用，图上挤成一团。
//
// 真实做法：先问「有哪几类人」，每类人一条线，线之间是独立的。
//   观众      城市 → 售票 → 门厅 → 观众厅 → 卫生间 → 离场
//   工作人员  员工入口 → 办公 → 售票后台 → 门厅（巡场）
//   表演人员  演员入口 → 化妆 → 后台 → 舞台
//   后勤人员  货运口 → 卸货 → 舞台（送景） → 设备机房
//
// 合并规则（同人群内部可以并为一条线）：
//   工作人员的「办公→售票后台」与「门厅巡场」可以是一条线的两段
//   表演人员的「化妆→后台」与「后台→舞台」本来就连着
//   不同人群之间**不合并**，因为它们对空间的要求不同（隔声、门禁、洁污）
//
// 交叉规则：
//   同人群内部允许交叉（一个人可能来回走）
//   不同人群之间应当避免交叉 —— 这不是美观问题，是洁污分流与人流组织的硬要求
import type { ProgramItem } from './site.js';
import type { Pt } from './flowpath.js';

export interface Population {
  id: string;
  label: string;
  color: string;
  width: number;
  entry: string;
  exit: string | null;
  stops: string[];
  mergeNote: string;
  separation: string;
}

export const POPULATIONS: Record<string, Population> = {
  audience: {
    id: 'audience',
    label: '观众',
    color: '#a8402f',
    width: 4.2,
    entry: 'ENTRY_MAIN',
    exit: 'EXIT_MAIN',
    // 观众流线：一条主环，买票→入场→使用→离场
    // 人可原路折返，所以只写「走到哪」，不写回程。
    // 观众不上台：终止于观众厅。
    stops: ['ENTRY_MAIN', 'ticket', 'foyer', 'hall'],
    mergeNote: '买票→入场→使用→离场是一条线；售票必须紧贴入口侧，否则视觉上看不出买票这一步',
    separation: '不得经过舞台、后台、卸货；检票后不得回到售票区',
  },
  staff: {
    id: 'staff',
    label: '工作人员',
    color: '#46606f',
    width: 2.0,
    entry: 'ENTRY_ADMIN',
    exit: null,
    // 办公 → 后台（管理巡查）→ 舞台。不绕门厅、不穿观众厅。
    stops: ['ENTRY_ADMIN', 'office', 'backstage', 'stage'],
    mergeNote: '办公→票务后台→巡场门厅，是同一人群的三个连续动作，一条线走完',
    separation: '可接近门厅但不能占用观众主通道；票务后台需门禁',
  },
  performer: {
    id: 'performer',
    label: '表演人员',
    color: '#5c6b3f',
    width: 2.4,
    entry: 'ENTRY_STAFF',
    exit: null,
    stops: ['ENTRY_STAFF', 'dressing', 'backstage', 'stage'],
    mergeNote: '化妆→后台→舞台是一条直线，不拆开',
    separation: '绝对不得穿观众厅；与观众流线零交叉是硬要求',
  },
  service: {
    id: 'service',
    label: '后勤人员',
    color: '#6b6558',
    width: 3.4,
    entry: 'ENTRY_SERVICE',
    exit: null,
    // 后勤带内自成回路：卸货 → 设备 → 舞台。不经过排练厅。
    stops: ['ENTRY_SERVICE', 'loading', 'plant', 'stage'],
    mergeNote: '卸货→送景上舞台→设备巡检，是同一班人的连续作业',
    separation: '不得经过门厅、售票、咖啡；路径要能推车，无门槛',
  },
};

export const POPULATION_LIST = ['audience', 'staff', 'performer', 'service'];

/**
 * 入口权重（写进 agent 提示词的语义约定）：
 *
 *   主入口   权重 10  面向城市主路，观众与访客的主通道，是唯一需要
 *                    立面表现与集散广场的入口
 *   次入口   权重 4   服务「停车来的人」：开车到场地、从车位步行进入。
 *                    位置取决于停车区，不追求形象；可以窄、可以偏，
 *                    但必须存在 —— 没有次入口，开车来的人只能绕回主入口，
 *                    门厅会被外来人流污染
 *   后勤口   权重 6   货运、垃圾、员工通道。必须独立，不得与客流通用走廊
 *   地库口   权重 3   车库坡道，需要 ≥12 m 直线段，远离主入口
 *
 * 次入口的权重虽然低，但如果缺失或与主入口合并，属于设计缺陷：
 * 停车人流会挤占观演人流，且场地内会出现人车混行。
 */
export const ENTRY_RULES: Record<string, {
  weight: number;
  label: string;
  serves: string;
  placement: string;
  requirement: string;
}> = {
  'entry-main': {
    weight: 10,
    label: '主入口',
    serves: '城市来访、观演人流',
    placement: '面向城市主路，退线内留集散空间',
    requirement: '必须存在；承担立面表现',
  },
  'entry-secondary': {
    weight: 4,
    label: '次入口',
    serves: '停车来的人',
    placement: '贴近停车区或场地侧边，可借助建筑侧立面',
    requirement: '必须存在；权重低但不省略 —— 缺了它，开车的人会绕回主入口，门厅被外来人流污染',
  },
  service: {
    weight: 6,
    label: '后勤货运口',
    serves: '布景、垃圾、员工、供货',
    placement: '背街面，独立于客流动线，货车可直达',
    requirement: '必须独立；与客流通用走廊属洁污混流',
  },
  'parking-ramp': {
    weight: 3,
    label: '地库出入口',
    serves: '自驾车流',
    placement: '距主入口最远，缓坡直线段 ≥ 12 m',
    requirement: '设地库时必须存在；不得打断人行集散',
  },
};

export const SEPARATION_MATRIX: Record<string, { level: string; reason: string }> = {
  'audience|performer': { level: 'hard', reason: '观众与演员绝对不能同路：候场、换装、情绪准备' },
  'audience|service': { level: 'hard', reason: '货运布景与观众混流会造成观演体验崩塌与安全隐患' },
  'audience|staff': { level: 'soft', reason: '工作人员可在门厅出现，但不得占用主通道' },
  'performer|service': { level: 'soft', reason: '演员与布景共用侧台，需分时' },
  'performer|staff': { level: 'none', reason: '互不干扰' },
  'service|staff': { level: 'soft', reason: '后勤与办公都走后场，可共用走廊' },
};

/** 检查两条流线之间的交叉次数。不同人群之间交叉 = 缺陷；同人群内部交叉 = 允许。 */
export function countCrossings(
  pathA: readonly Pt[],
  pathB: readonly Pt[],
): { count: number; points: { x: number; y: number }[] } {
  let n = 0;
  const hits: { x: number; y: number }[] = [];
  for (let i = 1; i < pathA.length; i += 1) {
    for (let j = 1; j < pathB.length; j += 1) {
      const p = segIntersect(pathA[i - 1]!, pathA[i]!, pathB[j - 1]!, pathB[j]!);
      if (p) {
        n += 1;
        hits.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
      }
    }
  }
  return { count: n, points: hits };
}

function segIntersect(
  p1: Pt,
  p2: Pt,
  p3: Pt,
  p4: Pt,
): { x: number; y: number } | null {
  const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
  const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
  if (t > 0.03 && t < 0.97 && u > 0.03 && u < 0.97) {
    return { x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t };
  }
  return null;
}

export interface Flow {
  id: string;
  label: string;
  color?: string;
  width?: number;
  points: Pt[];
  [key: string]: unknown;
}

export interface CrossingIssue {
  pair: string;
  crossings: number;
  points: { x: number; y: number }[];
  level: string;
  reason: string;
  severity: 'must-fix' | 'acceptable';
}

/** 全量交叉检查：返回不同人群之间的交叉清单。 */
export function checkAllCrossings(flows: readonly Flow[]): CrossingIssue[] {
  const issues: CrossingIssue[] = [];
  for (let i = 0; i < flows.length; i += 1) {
    for (let j = i + 1; j < flows.length; j += 1) {
      const A = flows[i]!;
      const B = flows[j]!;
      if (!A.points || !B.points) continue;
      const key = A.id < B.id ? A.id + '|' + B.id : B.id + '|' + A.id;
      const rule = SEPARATION_MATRIX[key];
      const { count, points } = countCrossings(A.points, B.points);
      if (count === 0) continue;
      const level = rule ? rule.level : 'soft';
      issues.push({
        pair: A.label + ' ↔ ' + B.label,
        crossings: count,
        points: points.slice(0, 6),
        level,
        reason: rule ? rule.reason : '',
        severity: level === 'hard' ? 'must-fix' : 'acceptable',
      });
    }
  }
  return issues;
}

/**
 * 从人群流线推导功能权重（谁和谁该相邻）。
 * 同一人群流线上相邻的功能 = 强关系；不同人群各自经过同一功能 = 该功能是枢纽。
 */
export function weightsFromPopulations(
  program: readonly ProgramItem[],
  populations: Record<string, Population>,
): { score: Map<string, number>; evidence: Map<string, string> } {
  const ids = new Set(program.map((p) => p.id));
  const score = new Map<string, number>();
  const evidence = new Map<string, string>();
  const bump = (a: string, b: string, v: number, why: string): void => {
    if (a === b || !ids.has(a) || !ids.has(b)) return;
    const k = a < b ? a + '|' + b : b + '|' + a;
    if ((score.get(k) || 0) < v) {
      score.set(k, v);
      evidence.set(k, why);
    }
  };

  for (const pop of Object.values(populations)) {
    const stops = pop.stops.filter((s) => ids.has(s));
    for (let i = 0; i < stops.length; i += 1) {
      for (let j = i + 1; j < stops.length; j += 1) {
        const gap = j - i;
        const v = gap === 1 ? 10 : gap === 2 ? 6 : 3;
        bump(stops[i]!, stops[j]!, v, pop.label + '流线：' + stops[i] + (gap === 1 ? '→' : '…') + stops[j]);
      }
    }
  }
  return { score, evidence };
}
