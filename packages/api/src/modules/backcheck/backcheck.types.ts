// 回校（read-back check）API 的请求 / 响应 DTO。
//
// 判定口径不在这里另立一套：criteria 与 rows 直接复用 @archai/core 的批量复核类型
// （见 packages/core/src/geometry/backcheck.ts），本文件只固定「一次回校请求」与
// 「一次回校结果」的形状。
//
// 口径：
//   · criteria 每条的 kind 决定用哪把尺子：pct ≡ withinPct(5%)，abs ≡ withinAbs(50 mm)。
//   · rows 的 verdict 目前只有 'ok' | 'fail'，core 还没有 warn 档；
//     所以 summary.warnCount 是先占位的计数位，现阶段恒为 0，等 warn 档落地再填。
//   · summary.pass 是总判定：failCount > 0 即判不通过；warn 不阻断。

import type { BackcheckCriterion, BackcheckRow } from '@archai/core';

/** 回校请求：一组判据，顺序即结果顺序。 */
export interface BackcheckRequest {
  criteria: BackcheckCriterion[];
}

/** 回校汇总：总判定 + 失败 / 警告计数。 */
export interface BackcheckSummary {
  /** 总判定：failCount > 0 时为 false。 */
  pass: boolean;
  /** verdict 为 'fail' 的行数。 */
  failCount: number;
  /** verdict 为 warn 的行数；core 暂无 warn 档，当前恒为 0。 */
  warnCount: number;
}

/** 回校响应：逐行结论 + 汇总。 */
export interface BackcheckResponse {
  rows: BackcheckRow[];
  summary: BackcheckSummary;
}
