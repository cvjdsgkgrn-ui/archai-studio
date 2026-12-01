// 极小的功能（售票 24㎡、卫生间 90㎡）在 Power 分区里拿不到正确面积。
//
// 实测：售票需求 24㎡，实得 264㎡（11 倍）。因为 24㎡ 只占场地 0.6%，
// Power Diagram 的中垂线切分精度不足 —— 两个种子靠近时，
// 中间那条中垂线会把大片区域分给它。
//
// 这不是调参问题，是方法边界。正确处理分两类：
//
//   附着型  售票、卫生间、储藏  —— 它们不该占独立单元，
//           而是「附着」在某个主体空间上（售票挂在门厅、卫生间挂在观众厅出口）
//   独立型  观众的厅、舞台、后台等 —— 有独立面积需求，走 Power 分区
//
// 这一步把附着型功能从分区里拿出来，作为「附属面积」记在主空间上。
import type { ProgramItem } from './site.js';

const r2 = (v: number): number => Math.round(v * 100) / 100;

/** 面积占比低于此阈值 → 视为附着型（0.6% 以下 Power 切不准）。 */
export const ATTACH_RATIO = 0.012;

export interface SplitResult {
  main: ProgramItem[];
  attached: ProgramItem[];
  threshold: number;
}

/** 拆出附着型功能。 */
export function splitAttached(program: readonly ProgramItem[], totalArea: number): SplitResult {
  const main: ProgramItem[] = [];
  const attached: ProgramItem[] = [];
  const threshold = totalArea * ATTACH_RATIO;

  for (const p of program) {
    if (p.area < threshold) attached.push(p);
    else main.push(p);
  }
  return { main, attached, threshold: r2(threshold) };
}

export interface AttachedItem {
  id: string;
  label: string;
  area: number;
  host: string | null;
  hostLabel: string | null;
  score: number;
}

/** 给附着型功能找主子空间：按关系权重找最强邻居。 */
export function attachToHosts(
  attached: readonly ProgramItem[],
  main: readonly ProgramItem[],
  relationScore: Map<string, number>,
): AttachedItem[] {
  const out: AttachedItem[] = [];
  for (const a of attached) {
    let best: ProgramItem | null = null;
    let bestScore = -Infinity;
    for (const m of main) {
      const key = a.id < m.id ? a.id + '|' + m.id : m.id + '|' + a.id;
      const sc = relationScore.get(key) || 0;
      if (sc > bestScore) {
        bestScore = sc;
        best = m;
      }
    }
    out.push({
      id: a.id,
      label: a.label,
      area: a.area,
      host: best ? best.id : null,
      hostLabel: best ? best.label : null,
      score: bestScore,
    });
  }
  return out;
}

export interface MainWithAttached extends ProgramItem {
  baseArea: number;
  attachedArea: number;
  attached: { id: string; label: string; area: number }[];
}

/** 把附着面积加到主子空间上（主子空间要为此多分面积）。 */
export function applyAttached(
  main: readonly ProgramItem[],
  attached: readonly AttachedItem[],
): MainWithAttached[] {
  const extra = new Map<string, number>();
  for (const a of attached) {
    if (!a.host) continue;
    extra.set(a.host, (extra.get(a.host) || 0) + a.area);
  }
  return main.map((m) => ({
    ...m,
    area: m.area + (extra.get(m.id) || 0),
    baseArea: m.area,
    attachedArea: extra.get(m.id) || 0,
    attached: attached
      .filter((a) => a.host === m.id)
      .map((a) => ({ id: a.id, label: a.label, area: a.area })),
  }));
}
