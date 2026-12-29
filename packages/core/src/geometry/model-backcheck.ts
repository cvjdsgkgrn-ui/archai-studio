// 六项判据模型回校引擎（#47 口径，纯函数、无时间戳、同输入逐字节一致）。
//
// 口径摘要：
//   1. 只按 componentId 精确匹配，不做最近邻兜底。
//   2. 六项判据：分区面积 / 层高 / 楼面标高(±mm 绝对) / 构件数与类型分布 / 覆盖率(仅地上 mass) / 需重画比例。
//      注：第 6 项不在原「五项硬指标」里，是从逐构件比对聚合出的第六个判据。
//   3. 缺失、多出、尺寸超差全部计入「需重画」，比例 > redrawPct/100 判 fail。
//   4. 命名不一致、属性缺失、分组不同、材质未填只入警告档（不判 fail），显示总数 + 前 10 条 + 「还有 N 条」。
//   5. 两列并排：对「冻结指令快照」和「当前设计」各算一遍，任一不过总判定 fail。
//   6. 报告对象本体绝不放时间戳；生成时间只出现在外层响应包装里。
import { withinAbs, withinPct } from './tolerance.js';
import type {
  DeepenGeometry,
  DeepenGeometryComponent,
  ReadbackComponent,
} from '../schemas/deepen-geometry.js';

export interface BackcheckThresholds {
  areaPct: number;
  heightPct: number;
  coveragePct: number;
  elevationMm: number;
  redrawPct: number;
}

export const DEFAULT_BACKCHECK_THRESHOLDS: BackcheckThresholds = {
  areaPct: 5,
  heightPct: 5,
  coveragePct: 5,
  elevationMm: 50,
  redrawPct: 30,
};

function clampRange(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** 夹紧回校阈值；非法值回落默认。 */
export function clampBackcheckThresholds(input?: Partial<Record<keyof BackcheckThresholds, unknown>> | null): BackcheckThresholds {
  if (!input || typeof input !== 'object') return { ...DEFAULT_BACKCHECK_THRESHOLDS };
  return {
    areaPct: clampRange(input.areaPct, DEFAULT_BACKCHECK_THRESHOLDS.areaPct, 1, 50),
    heightPct: clampRange(input.heightPct, DEFAULT_BACKCHECK_THRESHOLDS.heightPct, 1, 50),
    coveragePct: clampRange(input.coveragePct, DEFAULT_BACKCHECK_THRESHOLDS.coveragePct, 1, 50),
    elevationMm: clampRange(input.elevationMm, DEFAULT_BACKCHECK_THRESHOLDS.elevationMm, 5, 500),
    redrawPct: clampRange(input.redrawPct, DEFAULT_BACKCHECK_THRESHOLDS.redrawPct, 1, 100),
  };
}

export type BackcheckVerdict = 'pass' | 'warn' | 'fail';

export interface CriterionEvaluation {
  index: 1 | 2 | 3 | 4 | 5 | 6;
  key: 'zoneArea' | 'floorHeight' | 'floorElevation' | 'componentCount' | 'coverage' | 'redrawRatio';
  label: string;
  pass: boolean;
  expected: string;
  actual: string;
  delta: string;
  note: string;
}

export interface ComponentDiffRow {
  id: string;
  status: 'ok' | 'missing' | 'extra' | 'size-fail';
  type: string;
  deltaMm?: { width: number; depth: number; height: number; elevation: number };
  note: string;
}

export interface ColumnEvaluation {
  verdict: BackcheckVerdict;
  criteria: CriterionEvaluation[];
  components: ComponentDiffRow[];
  missingIds: string[];
  extraIds: string[];
  sizeFailIds: string[];
  redrawCount: number;
  redrawRatio: number;
  warningCount: number;
  warnings: string[];
  warningsOverflow: number;
}

export interface ModelBackcheckReport {
  ok: true;
  verdict: BackcheckVerdict;
  thresholds: BackcheckThresholds;
  reason: string;
  planChanged: boolean;
  frozen: ColumnEvaluation;
  current: ColumnEvaluation;
  warningCount: number;
  warningsPreview: string[];
  warningsOverflow: number;
  redrawRatio: number;
  missingCount: number;
  extraCount: number;
  sizeFailCount: number;
}

export type ModelBackcheckResult = ModelBackcheckReport | { ok: false; note: string };

const MM_SQ_PER_M2 = 1_000_000;
const WARNING_PREVIEW_LIMIT = 10;

function componentAreaM2(c: { area?: number; width: number; depth: number }): number {
  if (typeof c.area === 'number' && Number.isFinite(c.area) && c.area >= 0) return c.area;
  return (c.width * c.depth) / MM_SQ_PER_M2;
}

function componentHeightMm(c: { type: string; heightZ?: number; thickness?: number }): number {
  if (c.type === 'slab') return c.thickness ?? c.heightZ ?? 0;
  return c.heightZ ?? c.thickness ?? 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function rectsOverlap(a: ReadbackComponent, b: ReadbackComponent): boolean {
  if (!a.origin || !b.origin) return false;
  const ax1 = a.origin[0];
  const ax2 = ax1 + a.width;
  const ay1 = a.origin[1];
  const ay2 = ay1 + a.depth;
  const bx1 = b.origin[0];
  const bx2 = bx1 + b.width;
  const by1 = b.origin[1];
  const by2 = by1 + b.depth;
  return ax1 < bx2 - 1 && ax2 > bx1 + 1 && ay1 < by2 - 1 && ay2 > by1 + 1;
}

function typeDistribution(list: ReadonlyArray<{ type: string }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of list) {
    counts[item.type] = (counts[item.type] ?? 0) + 1;
  }
  const sorted: Record<string, number> = {};
  for (const k of Object.keys(counts).sort()) sorted[k] = counts[k]!;
  return sorted;
}

function formatDist(dist: Record<string, number>): string {
  const entries = Object.entries(dist);
  if (entries.length === 0) return '0';
  return entries.map(([k, v]) => `${k}:${v}`).join(' ');
}

function evaluateAgainstTarget(
  target: DeepenGeometry,
  readback: readonly ReadbackComponent[],
  thresholds: BackcheckThresholds,
): ColumnEvaluation {
  const expectedById = new Map<string, DeepenGeometryComponent>();
  for (const c of target.components) expectedById.set(c.id, c);

  const measuredById = new Map<string, ReadbackComponent>();
  const warnings: string[] = [];

  for (const item of readback) {
    if (measuredById.has(item.id)) {
      warnings.push(`重复构件 id：${item.id}（已保留后者）`);
    }
    measuredById.set(item.id, item);
  }

  const componentRows: ComponentDiffRow[] = [];
  const missingIds: string[] = [];
  const extraIds: string[] = [];
  const sizeFailIds: string[] = [];

  // 逐构件精确匹配（按 id 排序以保证逐字节确定性）
  const expectedIds = [...expectedById.keys()].sort();
  for (const id of expectedIds) {
    const exp = expectedById.get(id)!;
    const got = measuredById.get(id);
    if (!got) {
      missingIds.push(id);
      componentRows.push({
        id,
        status: 'missing',
        type: exp.type,
        note: '缺失（指令里有，模型里没有）',
      });
      continue;
    }

    const expH = componentHeightMm(exp);
    const gotH = componentHeightMm(got);
    const dw = Math.round(got.width - exp.width);
    const dd = Math.round(got.depth - exp.depth);
    const dh = Math.round(gotH - expH);
    const de = Math.round(got.elevation - exp.elevation);

    const wOk = withinPct(got.width, exp.width, thresholds.areaPct);
    const dOk = withinPct(got.depth, exp.depth, thresholds.areaPct);
    const hOk = withinPct(gotH, expH, thresholds.heightPct);
    const eOk = withinAbs(got.elevation, exp.elevation, thresholds.elevationMm);

    // 警告档（不判失败）：命名不一致、属性缺失、分组不同、材质未填
    if (got.name !== undefined && got.name !== exp.name) {
      warnings.push(`命名不一致：${id}（期望 "${exp.name}"，实测 "${got.name}"）`);
    }
    if (got.groupName !== undefined && got.groupName !== id && got.groupName !== exp.name) {
      warnings.push(`分组名称不同：${id}（实测分组 "${got.groupName}"）`);
    }
    if (got.material !== undefined && got.material.trim() === '') {
      warnings.push(`材质未填：${id}`);
    }
    if (got.attributes !== undefined && Object.keys(got.attributes).length === 0) {
      warnings.push(`属性集为空：${id}`);
    }

    if (!wOk || !dOk || !hOk || !eOk) {
      sizeFailIds.push(id);
      componentRows.push({
        id,
        status: 'size-fail',
        type: exp.type,
        deltaMm: { width: dw, depth: dd, height: dh, elevation: de },
        note: '尺寸或标高超出容差',
      });
    } else {
      componentRows.push({
        id,
        status: 'ok',
        type: exp.type,
        deltaMm: { width: dw, depth: dd, height: dh, elevation: de },
        note: '一致',
      });
    }
  }

  const measuredIds = [...measuredById.keys()].sort();
  for (const id of measuredIds) {
    if (!expectedById.has(id)) {
      const extra = measuredById.get(id)!;
      extraIds.push(id);
      componentRows.push({
        id,
        status: 'extra',
        type: extra.type,
        note: '多出（模型里有，指令里没有）',
      });
    }
  }

  // 判据 1：分区面积（逐分区/逐 blockId 汇总 mass 底面，无 mass 则回退首层板）
  const zoneExp = new Map<string, number>();
  const zoneGot = new Map<string, number>();
  for (const exp of target.components) {
    if (exp.type !== 'mass') continue;
    const zKey = exp.source.zoneId || exp.source.blockId;
    zoneExp.set(zKey, (zoneExp.get(zKey) ?? 0) + componentAreaM2(exp));
    const got = measuredById.get(exp.id);
    if (got) zoneGot.set(zKey, (zoneGot.get(zKey) ?? 0) + componentAreaM2(got));
  }
  let zoneAreaPass = true;
  let worstZoneDelta = 0;
  let worstZoneKey = '';
  let totalZoneExp = 0;
  let totalZoneGot = 0;
  for (const zKey of [...zoneExp.keys()].sort()) {
    const eVal = zoneExp.get(zKey) ?? 0;
    const gVal = zoneGot.get(zKey) ?? 0;
    totalZoneExp += eVal;
    totalZoneGot += gVal;
    const ok = withinPct(gVal, eVal, thresholds.areaPct);
    if (!ok) zoneAreaPass = false;
    const diff = gVal - eVal;
    if (Math.abs(diff) >= Math.abs(worstZoneDelta)) {
      worstZoneDelta = diff;
      worstZoneKey = zKey;
    }
  }

  // 判据 2：层高（逐 mass 高度 / 逐 slab 厚度对比，取最大偏差百分比）
  let heightPass = true;
  let maxHeightDeltaMm = 0;
  let expHeightSummary = 0;
  let gotHeightSummary = 0;
  for (const id of expectedIds) {
    const exp = expectedById.get(id)!;
    const got = measuredById.get(id);
    if (!got) {
      heightPass = false;
      continue;
    }
    const eh = componentHeightMm(exp);
    const gh = componentHeightMm(got);
    if (exp.type === 'mass') {
      expHeightSummary = Math.max(expHeightSummary, eh);
      gotHeightSummary = Math.max(gotHeightSummary, gh);
    }
    const ok = withinPct(gh, eh, thresholds.heightPct);
    if (!ok) heightPass = false;
    const diff = gh - eh;
    if (Math.abs(diff) >= Math.abs(maxHeightDeltaMm)) maxHeightDeltaMm = diff;
  }

  // 判据 3：楼面标高（±elevationMm 绝对容差，避开 ±0.000 除零）
  let elevPass = true;
  let maxElevDeltaMm = 0;
  for (const id of expectedIds) {
    const exp = expectedById.get(id)!;
    const got = measuredById.get(id);
    if (!got) {
      elevPass = false;
      continue;
    }
    const diff = got.elevation - exp.elevation;
    if (!withinAbs(got.elevation, exp.elevation, thresholds.elevationMm)) elevPass = false;
    if (Math.abs(diff) >= Math.abs(maxElevDeltaMm)) maxElevDeltaMm = diff;
  }

  // 判据 4：构件数与类型分布精确相等
  const expDist = typeDistribution(target.components);
  const gotDist = typeDistribution(readback);
  const countPass =
    target.components.length === readback.length && formatDist(expDist) === formatDist(gotDist);

  // 判据 5：覆盖率（地上 mass 底面求和 ÷ 基地面积；检测 mass 重叠发警告）
  const siteArea = Math.max(0, target.site.area);
  const aboveGroundExpMasses = target.components.filter((c) => c.type === 'mass' && c.elevation >= 0);
  const aboveGroundGotMasses = readback.filter((c) => c.type === 'mass' && c.elevation >= 0);
  for (let i = 0; i < aboveGroundGotMasses.length; i += 1) {
    for (let j = i + 1; j < aboveGroundGotMasses.length; j += 1) {
      if (rectsOverlap(aboveGroundGotMasses[i]!, aboveGroundGotMasses[j]!)) {
        warnings.push(
          `存在重叠构件，覆盖率可能偏高：${aboveGroundGotMasses[i]!.id} 与 ${aboveGroundGotMasses[j]!.id}`,
        );
      }
    }
  }
  const expCov =
    siteArea > 0
      ? round2((aboveGroundExpMasses.reduce((s, c) => s + componentAreaM2(c), 0) / siteArea) * 100)
      : 0;
  const gotCov =
    siteArea > 0
      ? round2((aboveGroundGotMasses.reduce((s, c) => s + componentAreaM2(c), 0) / siteArea) * 100)
      : 0;
  const covPass = siteArea > 0 ? withinPct(gotCov, expCov, thresholds.coveragePct) : gotCov === expCov;

  // 判据 6：需重画比例（缺失 + 多出 + 尺寸超差）÷ 指令构件总数
  const redrawCount = missingIds.length + extraIds.length + sizeFailIds.length;
  const expectedCount = Math.max(1, target.components.length);
  const redrawRatio = round3(redrawCount / expectedCount);
  const redrawPass = redrawRatio <= thresholds.redrawPct / 100;

  const criteria: CriterionEvaluation[] = [
    {
      index: 1,
      key: 'zoneArea',
      label: '分区面积',
      pass: zoneAreaPass,
      expected: `${round2(totalZoneExp)} m²`,
      actual: `${round2(totalZoneGot)} m²`,
      delta: `${worstZoneDelta >= 0 ? '+' : ''}${round2(worstZoneDelta)} m²${worstZoneKey ? `（最大 ${worstZoneKey}）` : ''}`,
      note: zoneAreaPass ? `逐分区在 ±${thresholds.areaPct}% 内` : `存在分区超出 ±${thresholds.areaPct}%`,
    },
    {
      index: 2,
      key: 'floorHeight',
      label: '层高/体高',
      pass: heightPass,
      expected: `${Math.round(expHeightSummary)} mm`,
      actual: `${Math.round(gotHeightSummary)} mm`,
      delta: `${maxHeightDeltaMm >= 0 ? '+' : ''}${Math.round(maxHeightDeltaMm)} mm`,
      note: heightPass ? `逐构件在 ±${thresholds.heightPct}% 内` : `存在构件高度超出 ±${thresholds.heightPct}% 或缺失`,
    },
    {
      index: 3,
      key: 'floorElevation',
      label: '楼面标高',
      pass: elevPass,
      expected: `±${thresholds.elevationMm} mm 绝对`,
      actual: `${maxElevDeltaMm >= 0 ? '+' : ''}${Math.round(maxElevDeltaMm)} mm`,
      delta: `${maxElevDeltaMm >= 0 ? '+' : ''}${Math.round(maxElevDeltaMm)} mm`,
      note: elevPass ? `全部在 ±${thresholds.elevationMm} mm 绝对容差内` : `存在标高超差或缺失（绝对容差 ±${thresholds.elevationMm} mm）`,
    },
    {
      index: 4,
      key: 'componentCount',
      label: '构件数与类型分布',
      pass: countPass,
      expected: `${target.components.length}（${formatDist(expDist)}）`,
      actual: `${readback.length}（${formatDist(gotDist)}）`,
      delta: `${readback.length - target.components.length >= 0 ? '+' : ''}${readback.length - target.components.length}`,
      note: countPass ? '数量与类型完全一致' : `缺失 ${missingIds.length} / 多出 ${extraIds.length}`,
    },
    {
      index: 5,
      key: 'coverage',
      label: '覆盖率（地上 mass）',
      pass: covPass,
      expected: `${expCov}%`,
      actual: `${gotCov}%`,
      delta: `${gotCov - expCov >= 0 ? '+' : ''}${round2(gotCov - expCov)}%`,
      note: covPass ? `地上体量覆盖率在 ±${thresholds.coveragePct}% 内` : `超出 ±${thresholds.coveragePct}%`,
    },
    {
      index: 6,
      key: 'redrawRatio',
      label: '需重画比例（逐构件聚合）',
      pass: redrawPass,
      expected: `≤ ${thresholds.redrawPct}%`,
      actual: `${round2(redrawRatio * 100)}%（${redrawCount}/${target.components.length}）`,
      delta: `缺失 ${missingIds.length} / 多出 ${extraIds.length} / 超差 ${sizeFailIds.length}`,
      note: '注：第六项由逐构件比对聚合得出，不属原五项硬指标',
    },
  ];

  const anyFail = criteria.some((c) => !c.pass);
  const verdict: BackcheckVerdict = anyFail ? 'fail' : warnings.length > 0 ? 'warn' : 'pass';
  const warningsOverflow = Math.max(0, warnings.length - WARNING_PREVIEW_LIMIT);

  return {
    verdict,
    criteria,
    components: componentRows,
    missingIds,
    extraIds,
    sizeFailIds,
    redrawCount,
    redrawRatio,
    warningCount: warnings.length,
    warnings,
    warningsOverflow,
  };
}

/** 六项判据模型回校入口（纯函数，无时间戳）。 */
export function evaluateModelBackcheck(input: {
  frozen: DeepenGeometry;
  readback: readonly ReadbackComponent[];
  current?: DeepenGeometry;
  thresholds?: Partial<BackcheckThresholds> | null;
}): ModelBackcheckResult {
  if (!input.frozen.components || input.frozen.components.length === 0) {
    return { ok: false, note: '没有可回校的指令' };
  }

  const thresholds = clampBackcheckThresholds(input.thresholds);
  const currentTarget = input.current ?? input.frozen;

  const frozenCol = evaluateAgainstTarget(input.frozen, input.readback, thresholds);
  const currentCol = evaluateAgainstTarget(currentTarget, input.readback, thresholds);

  const planChanged = frozenCol.verdict !== 'fail' && currentCol.verdict === 'fail';
  const mergedWarnings = [...new Set([...frozenCol.warnings, ...currentCol.warnings])];
  const warningsOverflow = Math.max(0, mergedWarnings.length - WARNING_PREVIEW_LIMIT);

  let verdict: BackcheckVerdict;
  if (frozenCol.verdict === 'fail' || currentCol.verdict === 'fail') {
    verdict = 'fail';
  } else if (mergedWarnings.length > 0) {
    verdict = 'warn';
  } else {
    verdict = 'pass';
  }

  let reason: string;
  if (planChanged) {
    reason = '模型对得上当时的计划，但分区或体块已改';
  } else if (verdict === 'fail') {
    reason = `未通过：冻结列 ${frozenCol.verdict}，当前列 ${currentCol.verdict}，需重画 ${Math.round(currentCol.redrawRatio * 100)}%`;
  } else if (verdict === 'warn') {
    reason = `几何通过，但有 ${mergedWarnings.length} 条警告（命名/属性/分组/材质/重叠）`;
  } else {
    reason = '六项判据全部通过，无警告';
  }

  return {
    ok: true,
    verdict,
    thresholds,
    reason,
    planChanged,
    frozen: frozenCol,
    current: currentCol,
    warningCount: mergedWarnings.length,
    warningsPreview: mergedWarnings.slice(0, WARNING_PREVIEW_LIMIT),
    warningsOverflow,
    redrawRatio: currentCol.redrawRatio,
    missingCount: currentCol.missingIds.length,
    extraCount: currentCol.extraIds.length,
    sizeFailCount: currentCol.sizeFailIds.length,
  };
}

/** 只从报告对象渲染 Markdown，不引入任何报告外数据。 */
export function renderModelBackcheckMarkdown(report: ModelBackcheckReport): string {
  const t = report.thresholds;
  const lines = [
    `# 模型回校报告 → ${report.verdict.toUpperCase()}`,
    '',
    `- 结论：${report.reason}`,
    `- 容差快照：面积 ±${t.areaPct}% / 层高 ±${t.heightPct}% / 覆盖率 ±${t.coveragePct}% / 标高 ±${t.elevationMm} mm / 需重画上限 ${t.redrawPct}%`,
    `- 需重画比例：${round2(report.redrawRatio * 100)}%（缺失 ${report.missingCount} / 多出 ${report.extraCount} / 超差 ${report.sizeFailCount}）`,
    '- 说明：前五项为硬指标，第六项「需重画比例」由逐构件比对聚合得出。',
    '',
    '## 六项判据（两列对照：冻结指令 vs 当前设计）',
    '',
    '| # | 判据 | 冻结列 | 当前列 | 实测 / 期望 | 差值 / 说明 |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (let i = 0; i < report.frozen.criteria.length; i += 1) {
    const fc = report.frozen.criteria[i]!;
    const cc = report.current.criteria[i]!;
    lines.push(
      `| ${fc.index} | ${fc.label} | ${fc.pass ? 'PASS' : 'FAIL'} | ${cc.pass ? 'PASS' : 'FAIL'} | ${cc.actual} / ${cc.expected} | ${cc.delta} · ${cc.note} |`,
    );
  }
  if (report.warningCount > 0) {
    lines.push('', `## 警告（共 ${report.warningCount} 条，不判失败）`, '');
    for (const w of report.warningsPreview) {
      lines.push(`- ${w}`);
    }
    if (report.warningsOverflow > 0) {
      lines.push(`- 还有 ${report.warningsOverflow} 条`);
    }
  }
  return `${lines.join('\n')}\n`;
}
