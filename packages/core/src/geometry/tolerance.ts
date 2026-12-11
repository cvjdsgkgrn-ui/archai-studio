// 容差判定与差值文案：纯函数、无依赖。
// 供验收脚本、深化报告与界面共用同一套口径，避免各处各写一遍 Math.abs 比较、
// 小数位和符号规则，最后三处数字对不上。
//
// 口径写死在这里，下游别再各定一套：
//   · pct 是百分数——传 5 表示 5%，不是 0.05。
//   · 边界取闭区间：恰好落在容差上算「通过」（比较用 <= 包裹，不用 <）。
//   · NaN / Infinity 不是「误差很大」，是「量不出来」：判定返回 false，
//     文案返回固定破折号，绝不给一个看起来像测量值的数字。
//   · 差值取 actual - expected；零差不带符号（「+0」会让人误以为有方向的偏差）。

/** 非有限数（NaN / Infinity）的固定文案：破折号表示「无值」，而不是「零」。 */
const DELTA_UNKNOWN = '—';

/**
 * 各单位的小数位：毫米取整；面积保留两位；米保留三位（对齐毫米级输入）。
 * 表里没有的单位退回两位——足够表示大多数工程比值，又不至于假精确。
 */
const DIGITS_BY_UNIT: Record<string, number> = {
  mm: 0,
  'mm²': 0,
  m: 3,
  'm²': 2,
  m2: 2,
};

const DEFAULT_DIGITS = 2;

/**
 * 相对误差判定：|actual - expected| / |expected| <= pct%。
 *
 * expected 为 0 时相对误差没有定义，按「actual 也必须为 0」处理——
 * 工程里期望值 0 多半表示「没有这个东西」，差一点就是错。
 */
export function withinPct(actual: number, expected: number, pct: number): boolean {
  if (!Number.isFinite(actual) || !Number.isFinite(expected) || !Number.isFinite(pct)) return false;
  // 负容差是调用方的编程错误，不猜它的意图。
  if (pct < 0) return false;
  if (expected === 0) return actual === 0;

  const diff = Math.abs(actual - expected);
  // 交叉相乘代替相除：0.1 这类比例做除法会多出一位尾差，边界容易误判。
  return diff * 100 <= Math.abs(expected) * pct;
}

/**
 * 绝对容差判定（毫米）：|actual - expected| <= absTolMm。
 *
 * 两端都按毫米计；单位换算在调用方做，这里不猜。
 */
export function withinAbs(actual: number, expected: number, absTolMm: number): boolean {
  if (!Number.isFinite(actual) || !Number.isFinite(expected) || !Number.isFinite(absTolMm)) {
    return false;
  }
  if (absTolMm < 0) return false;
  return Math.abs(actual - expected) <= absTolMm;
}

/**
 * 差值文案：actual - expected，带符号与单位。
 *
 *   formatDelta(130, 10, 'mm')   → '+120 mm'
 *   formatDelta(9.65, 10, 'm²')  → '-0.35 m²'
 *   formatDelta(10, 10, 'mm')    → '±0 mm'
 *   formatDelta(9.999, 10, 'mm') → '0 mm'
 *
 * 恰好相等写「±0」：标称无偏差，方向不存在，但单位照样带上。
 * 其余情况先按单位取整再判符号：差值小到取整后为 0 时按 0 处理，不出「-0.00」。
 */
export function formatDelta(actual: number, expected: number, unit: string): string {
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) return DELTA_UNKNOWN;

  const raw = String(unit ?? '').trim();
  const digits = DIGITS_BY_UNIT[raw.toLowerCase()] ?? DEFAULT_DIGITS;
  // 百分号按中文排版紧贴数字；其余单位空一格，和「+120 mm」保持一致。
  const sep = raw === '' || raw === '%' ? '' : ' ';

  // 恰好相等：给带单位的「±0」，与「取整后凑成 0」区分开。
  if (actual === expected) return `±0${sep}${raw}`;

  const rounded = Number((actual - expected).toFixed(digits));
  // 四舍五入可能落成 -0（如 -0.004 取两位得到「-0.00」）：它与 0 数值相等，
  // 但负号会让人读成负偏差，所以先归成 0——零值一律按 0 输出，不带负号。
  const zeroed = Object.is(rounded, -0) ? 0 : rounded;
  const body = Math.abs(zeroed).toFixed(digits);
  const sign = zeroed === 0 ? '' : zeroed < 0 ? '-' : '+';
  return `${sign}${body}${sep}${raw}`;
}
