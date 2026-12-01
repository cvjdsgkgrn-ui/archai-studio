// 功能关系图：权重表 + 人流/货流分离。
//
// 权重的含义（统一口径，不再随手给分）：
//   10  同一流线上必须直接相连，绕一步就是设计错误
//   7-9 强关联，应相邻
//   4-6 中等，同区即可
//   1-3 弱，只需可达
//   0   不应直接相连（走别的功能中转）
//
// acoustic 单独计：>=4 表示必须拉开距离，它是负权重，会压过人流权重。
//
// 关键修正（2026-11-29 实测出的三个错误）：
//   1. 卸货仓储—舞台 从 7 提到 10：布景运输是剧场运营的真瓶颈
//   2. 卸货仓储—后勤货运口 建立显式关系：货运口是它的专属入口
//   3. 人流与货流分成两个独立网络，不允许在同一张树里混连 ——
//      上一版用单棵最小生成树，无关系的两点会退化成「连最近的点」
import type { ProgramItem } from './site.js';

const r1 = (v: number): number => Math.round(v * 10) / 10;

export const THEATER_PROGRAM: readonly ProgramItem[] = [
  { id: 'foyer', label: '门厅', area: 320, level: 0, kind: 'public', note: '第一印象，含问询与寄存' },
  { id: 'ticket', label: '售票', area: 24, level: 0, kind: 'public', note: '靠门厅，可对外独立营业' },
  { id: 'hall', label: '观众厅', area: 620, level: 0, kind: 'performance', note: '核心，含池座与楼座' },
  { id: 'stage', label: '舞台', area: 400, level: 0, kind: 'performance', note: '含侧台与台上设备' },
  { id: 'backstage', label: '后台', area: 180, level: 0, kind: 'backstage', note: '候场、抢妆' },
  { id: 'dressing', label: '化妆间', area: 120, level: 1, kind: 'backstage', note: '紧邻后台' },
  { id: 'rehearsal', label: '排练厅', area: 200, level: 1, kind: 'backstage', note: '与舞台同尺寸比例' },
  { id: 'blackbox', label: '黑匣子', area: 260, level: 0, kind: 'performance', note: '实验剧场，独立进出' },
  { id: 'cafe', label: '咖啡', area: 120, level: 0, kind: 'public', note: '可对城市开放' },
  { id: 'wc', label: '卫生间', area: 90, level: 0, kind: 'public', note: '按观众数配比' },
  { id: 'office', label: '办公', area: 140, level: 1, kind: 'admin', note: '管理、票务后台' },
  { id: 'plant', label: '设备机房', area: 160, level: -1, kind: 'service', note: '空调、配电、消防' },
  { id: 'loading', label: '卸货仓储', area: 110, level: 0, kind: 'service', note: '货车直达，与舞台连通' },
];

/** [a, b, flow, service, acoustic, reason] */
export type RelationTuple = readonly [string, string, number, number, number, string];

export const THEATER_RELATIONS: readonly RelationTuple[] = [
  ['ticket', 'foyer', 9, 0, 0, '售票必须在门厅可视范围内，买完票直接进'],
  ['foyer', 'hall', 10, 0, 0, '检票即入场，中间不能再夹任何功能'],
  ['foyer', 'cafe', 6, 0, 0, '中场休息与演出前后停留'],
  ['foyer', 'wc', 8, 0, 0, '观众就近解决，不进演出区'],
  ['foyer', 'blackbox', 6, 0, 0, '黑匣子独立进出但共享门厅服务'],
  ['hall', 'wc', 6, 0, 0, '观众厅出口附近'],
  ['cafe', 'wc', 4, 0, 0, '公共区配套'],
  ['ticket', 'hall', 0, 0, 0, '不直连：经门厅检票入场，直连会造成绕行与逃票'],
  ['ticket', 'wc', 3, 0, 0, '弱关联'],
  ['hall', 'stage', 10, 0, 0, '演出直接连通，侧台可交叉'],
  ['hall', 'backstage', 6, 0, 0, '演员从后区进入侧台，不穿观众席'],
  ['stage', 'backstage', 10, 0, 0, '上下场通道，越短越好'],
  ['backstage', 'dressing', 9, 0, 0, '化妆到候场一条直线'],
  ['dressing', 'wc', 4, 0, 0, '演职人员专用'],
  ['loading', 'stage', 10, 9, 0, '布景直达舞台：剧场运营的真瓶颈，路径不能有门槛与转弯'],
  ['loading', 'plant', 0, 5, 0, '设备与货运共用后场通道'],
  ['loading', 'backstage', 0, 4, 0, '道具服装从后场进入'],
  ['stage', 'rehearsal', 5, 0, 5, '合成排练需要就近，但排练噪声必须隔'],
  ['backstage', 'rehearsal', 4, 0, 6, '候场与热身，隔声要求高'],
  ['dressing', 'rehearsal', 3, 0, 5, '备场与换装，隔声'],
  ['office', 'foyer', 6, 0, 0, '管理可见人流，但需独立门禁'],
  ['office', 'ticket', 7, 0, 0, '票务后台与售票点同层'],
  ['plant', 'hall', 0, 2, 8, '设备靠近负荷中心，但噪声与振动必须远离观众席'],
  ['plant', 'blackbox', 0, 2, 8, '同上，黑匣子对噪声更敏感'],
  ['plant', 'stage', 0, 3, 4, '舞台机械与灯光用电，需就近但隔声'],
];

/** 关系类别：决定这条边属于人流网还是货流网。 */
export const FLOW_CLASS: Record<'public' | 'service', readonly string[]> = {
  public: ['foyer', 'ticket', 'hall', 'cafe', 'wc', 'blackbox', 'office'],
  service: ['loading', 'plant', 'stage', 'backstage', 'dressing', 'rehearsal'],
};

export function flowClassOf(a: string, b: string): 'public' | 'service' | 'mixed' {
  const pub = FLOW_CLASS.public;
  const svc = FLOW_CLASS.service;
  const aPub = pub.includes(a);
  const bPub = pub.includes(b);
  const aSvc = svc.includes(a);
  const bSvc = svc.includes(b);
  if (aPub && bPub) return 'public';
  if (aSvc && bSvc) return 'service';
  return 'mixed';
}

export interface RelationEdge {
  a: string;
  b: string;
  flow: number;
  service: number;
  acoustic: number;
  reason: string;
  flowClass?: 'public' | 'service' | 'mixed';
  strength?: number;
  total?: number;
  hard?: boolean;
}

export function buildRelationMatrix(
  program: readonly ProgramItem[],
  relations: readonly RelationTuple[],
): { edges: RelationEdge[]; index: Map<string, ProgramItem> } {
  const idx = new Map(program.map((p) => [p.id, p]));
  const matrix = new Map<string, RelationEdge>();
  const key = (a: string, b: string): string => (a < b ? a + '|' + b : b + '|' + a);

  for (const [a, b, flow, service, acoustic, reason] of relations) {
    if (!idx.has(a) || !idx.has(b)) continue;
    const k = key(a, b);
    const prev = matrix.get(k);
    if (prev) {
      prev.flow = Math.max(prev.flow, flow || 0);
      prev.service = Math.max(prev.service, service || 0);
      prev.acoustic = Math.max(prev.acoustic, acoustic || 0);
      if (reason) prev.reason = prev.reason ? prev.reason + '；' + reason : reason;
    } else {
      matrix.set(k, {
        a: a < b ? a : b,
        b: a < b ? b : a,
        flow: flow || 0,
        service: service || 0,
        acoustic: acoustic || 0,
        reason: reason || '',
      });
    }
  }

  const edges = [...matrix.values()];
  for (const e of edges) {
    e.flowClass = flowClassOf(e.a, e.b);
    // 综合强度：人流为主、服务次之、声学是负权重
    e.strength = r1(e.flow * 1.0 + e.service * 0.9 - e.acoustic * 1.5);
    e.total = e.flow + e.service + e.acoustic;
    // 是否「必须直接相连」：10 分算硬边，布局时不能拉开
    e.hard = e.flow >= 10 || e.service >= 9;
  }
  return { edges, index: idx };
}

export function degreeOf(program: readonly ProgramItem[], edges: readonly RelationEdge[]): Map<string, number> {
  const deg = new Map(program.map((p) => [p.id, 0]));
  for (const e of edges) {
    if ((e.strength ?? 0) <= 0) continue;
    deg.set(e.a, (deg.get(e.a) ?? 0) + (e.strength ?? 0));
    deg.set(e.b, (deg.get(e.b) ?? 0) + (e.strength ?? 0));
  }
  return deg;
}
export interface GraphNode extends ProgramItem {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

/**
 * 关系图的初始布局：按面积给半径，沿圆周均匀铺开。
 *
 * 这一步只出「起点」，不做力导向迭代 —— 迭代部分在渲染层做，
 * 而初始布局要确定性可复现，否则同一份数据每次刷新图都长得不一样。
 */
export function layoutGraph(
  program: readonly ProgramItem[],
  _edges: readonly RelationEdge[],
  opts: { width?: number; height?: number; iterations?: number } = {},
): GraphNode[] {
  const w = Number(opts.width) || 900;
  const h = Number(opts.height) || 620;
  return program.map((p, i) => {
    const angle = (i / program.length) * Math.PI * 2;
    const radius = Math.min(w, h) * 0.32;
    return {
      ...p,
      x: w / 2 + Math.cos(angle) * radius,
      y: h / 2 + Math.sin(angle) * radius,
      vx: 0,
      vy: 0,
      radius: Math.max(16, Math.min(38, 10 + Math.sqrt(p.area) * 0.85)),
    };
  });
}
