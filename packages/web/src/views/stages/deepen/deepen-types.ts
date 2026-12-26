/** 深化指令里的一个构件条目：type 为构件类型，qty 为该类型的数量。 */
interface DeepenComponent {
  id: string;
  type: string;
  qty: number;
}

interface DeepenFloor {
  level: string;
  heightMm: number;
  components: DeepenComponent[];
}

export interface DeepenBlock {
  id: string;
  name: string;
  floors: DeepenFloor[];
}

/** archai-deepen/1 指令：页面只负责显示，不在这里改形状。 */
export interface DeepenInstruction {
  version: string;
  projectId: number;
  units: string;
  datum: { level: string; elevation: number };
  tolerance: { areaPct: number; heightPct: number; coveragePct: number; elevationMm: number };
  blocks: DeepenBlock[];
}

/** GET /projects/:id/deepen 的响应：成功带指令，失败带 note。契约字段固定。 */
export type DeepenRead =
  | { ok: false; projectId: number; note: string }
  | { ok: true; projectId: number; note?: string; instruction?: DeepenInstruction };

/** 回校清单的一条判据：kind 决定这份数怎么读，actual 留给读回模型后填。 */
export interface DeepenCriterion {
  /** 机器可读的稳定标识（如 z2_qty），planBackcheck 必带且全表唯一；批量回填按它配。 */
  code: string;
  label: string;
  expected: number;
  actual?: number | null;
  kind: 'pct' | 'abs';
  unit: string;
}

/** GET /projects/:id/deepen/checklist 的响应：成功带判据，失败带 note。契约字段固定。 */
export type ChecklistRead =
  | { ok: false; projectId: number; note: string }
  | { ok: true; projectId: number; criteria: DeepenCriterion[] };

/** 复核结论的一行：delta 是后端算好的带单位文案，verdict 只有 ok / fail。 */
interface CheckRow {
  label: string;
  expected: number;
  actual: number;
  delta: string;
  verdict: 'ok' | 'fail';
}

/** 复核汇总：total 是参与比较的条数（已填项），unanswered 单列。 */
interface CheckSummary {
  total: number;
  pass: number;
  fail: number;
  unanswered: number;
}

/** POST /projects/:id/deepen/check 的响应：成功带逐行结论，取不到体块时带 note。 */
export type CheckRead =
  | { ok: false; projectId: number; note: string }
  | {
      ok: true;
      projectId: number;
      rows: CheckRow[];
      summary: CheckSummary;
      unanswered: string[];
    };

/** 一条判定历史：summary 与提交判定的汇总同形，createdAt 由后端原样给。 */
interface HistoryRun {
  id: string | number;
  createdAt: string;
  summary: CheckSummary;
}

/** GET /projects/:id/deepen/check-history 的响应：本机留档，最多 20 次。 */
export type HistoryRead = { ok: true; projectId: number; runs: HistoryRun[] };

/**
 * 与 components/Field.tsx 中 Input 的 INPUT_BASE 同一套类，只去掉 w-full 并压矮高度：
 * 表格行内放不下 h-9 的整行输入框。Field.tsx 里的 INPUT_BASE 未导出，故在此镜像一份。
 */
export const MEASURED_INPUT =
  'rounded-[8px] border border-line-strong bg-surface px-2.5 text-[13px] text-ink outline-none transition-colors placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/10 disabled:bg-surface-2 disabled:text-muted';

/** pct 是相对百分比，abs 是绝对值，未知值原样显示。 */
export function kindLabel(kind: string) {
  if (kind === 'pct') return '相对 %';
  if (kind === 'abs') return '绝对';
  return String(kind);
}

/** 体块 × 楼层展开成表格行；首行带 rowSpan 显示体块名。 */
export function tableRows(blocks: DeepenBlock[]) {
  return blocks.flatMap((block) => {
    const floors: (DeepenFloor | null)[] = block.floors.length > 0 ? block.floors : [null];
    return floors.map((floor, index) => ({
      key: `${block.id}-${floor?.level ?? 'empty'}-${index}`,
      blockId: block.id,
      blockName: block.name,
      rowSpan: floors.length,
      isFirstOfBlock: index === 0,
      floor,
      qty: floor ? floor.components.reduce((sum, c) => sum + c.qty, 0) : 0,
    }));
  });
}

/** 每条判据在表格里的稳定 key：label 可能重名，拼上序号区分。 */
export function criterionKey(criterion: DeepenCriterion, index: number) {
  return `${criterion.label}-${index}`;
}

/**
 * 柱网跨度（米）：两个输入框都存字符串，空串也能留在框里。
 * 只有两端都是有限正数才算数；空、负数、NaN 一律返回 null，
 * 请求里就不拼 columnGrid，交给后端回落默认 8×8。
 */
export function parseColumnGrid(x: string, y: string): { x: number; y: number } | null {
  const gx = Number(x);
  const gy = Number(y);
  if (!Number.isFinite(gx) || !Number.isFinite(gy) || gx <= 0 || gy <= 0) return null;
  return { x: gx, y: gy };
}

/**
 * 把粘贴对象摊成「判据 key → 实测值」的补丁：按 code 配，不认中文 label。
 * 清单里没有的 key 一律忽略；值不是有限数字（含数字字符串之外的脏值）就跳过，
 * 不往 measured 里塞 NaN——那会让输入框显示空、提交时又被当成已填。
 */
export function pastedMeasured(
  criteria: DeepenCriterion[],
  source: Record<string, unknown>,
): Record<string, number> {
  const patch: Record<string, number> = {};
  criteria.forEach((criterion, index) => {
    const raw = source[criterion.code];
    const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
    if (typeof value === 'number' && Number.isFinite(value)) {
      patch[criterionKey(criterion, index)] = value;
    }
  });
  return patch;
}

/**
 * 判负行的输入框也跟整行走危险色。
 * 直接再追加一个 text-danger 会和 MEASURED_INPUT 里的 text-ink 抢同一属性（生成顺序决定谁赢），
 * 所以把那段里唯一的 text-ink 换掉，保证只剩一个颜色类。
 */
export function measuredInputClass(fail: boolean) {
  const tone = fail ? 'text-danger' : 'text-ink';
  return `${MEASURED_INPUT.replace('text-ink', tone)} h-8 w-24 tabular-nums`;
}

/**
 * 提交用的实测值：后端 fillActuals 只认 label，表格却按「label-序号」存值，这里翻回去。
 * 只带填了的项——没填的留给后端计入「答不上来」，不能凑 0 参与比较。
 * label 重名时后一项覆盖前一项，与后端按 label 取值的口径一致。
 */
export function measuredPayload(
  criteria: DeepenCriterion[],
  measured: Record<string, number | undefined>,
): Record<string, number> {
  const payload: Record<string, number> = {};
  criteria.forEach((criterion, index) => {
    const value = measured[criterionKey(criterion, index)];
    if (value !== undefined) payload[criterion.label] = value;
  });
  return payload;
}

/** 根据回校超差项拼装可直接执行的 Agent 诊断纠偏指令；全部通过或无数据时返回 null。 */
export function buildBackcheckFixPrompt(
  checkRead: CheckRead | undefined,
  gridKey: string,
  latestMassingId?: number | null,
): string | null {
  if (!checkRead || !checkRead.ok || checkRead.summary.fail <= 0) return null;
  const failed = checkRead.rows.filter((row) => row.verdict === 'fail');
  if (failed.length === 0) return null;
  const detail = failed
    .slice(0, 6)
    .map((row) => `${row.label}（期望 ${row.expected}，实测 ${row.actual}，偏差 ${row.delta}）`)
    .join('；');
  const suffix = failed.length > 6 ? ` 等 ${failed.length} 项` : '';
  const gridLabel = gridKey === 'default' ? '8,8' : gridKey;
  const massingPart = latestMassingId ? `，massingId=${latestMassingId}` : '';
  return `深化回校发现 ${failed.length} 项超差（柱网 ${gridLabel}${massingPart}）：${detail}${suffix}。请结合当前深化指令定位对应体块与楼层原因，给出可执行的体块形态或柱网纠偏方案，并核验是否影响红线退线。`;
}
