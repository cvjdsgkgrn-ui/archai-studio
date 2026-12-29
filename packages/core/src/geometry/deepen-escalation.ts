// 转人工双阈值判定与留痕（#41，纯函数，单调时钟耗时）。
//
// 双阈值（任一触发即转人工 needs-human）：
//   - 时间：单构件/单块 > 15 分钟 (900_000 ms) 或整轮 > 2 小时 (7_200_000 ms)
//   - 质量：回校总判定 fail 或 需重画比例 > redrawPct / 100
//
// 连续失败规则：同一项目连续 2 轮触发则熔断（autoDeepenPaused = true），后续只输出人工作业单。
// 恢复规则：仅当后续重新提交模型回校且 verdict !== 'fail'（且未超时）时恢复 'done'。
import type { StageStatus } from '../stage/status.js';
import type { ModelBackcheckReport } from './model-backcheck.js';

export const ESCALATION_COMPONENT_LIMIT_MS = 15 * 60 * 1000;
export const ESCALATION_ROUND_LIMIT_MS = 2 * 60 * 60 * 1000;
const CONSECUTIVE_PAUSE_LIMIT = 2;

export interface EscalationDecision {
  triggered: boolean;
  stageStatus: Extract<StageStatus, 'done' | 'needs-human'>;
  reasons: string[];
  consecutiveFailures: number;
  autoDeepenPaused: boolean;
  manualWorkOrderMd: string;
  chainEntry: {
    kind: 'note';
    title: string;
    body: string;
  } | null;
}

function formatDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return '未记录';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

export function evaluateEscalation(input: {
  projectId: number | string;
  report: ModelBackcheckReport;
  elapsedMs?: number;
  maxComponentElapsedMs?: number;
  priorConsecutiveFailures?: number;
  modelPath?: string;
}): EscalationDecision {
  const reasons: string[] = [];
  const redrawLimit = input.report.thresholds.redrawPct / 100;

  if (
    typeof input.maxComponentElapsedMs === 'number' &&
    Number.isFinite(input.maxComponentElapsedMs) &&
    input.maxComponentElapsedMs > ESCALATION_COMPONENT_LIMIT_MS
  ) {
    reasons.push(
      `单构件耗时 ${formatDuration(input.maxComponentElapsedMs)} 超过 15 分钟阈值`,
    );
  }
  if (
    typeof input.elapsedMs === 'number' &&
    Number.isFinite(input.elapsedMs) &&
    input.elapsedMs > ESCALATION_ROUND_LIMIT_MS
  ) {
    reasons.push(`整轮耗时 ${formatDuration(input.elapsedMs)} 超过 2 小时阈值`);
  }
  if (input.report.verdict === 'fail') {
    reasons.push(input.report.reason);
  } else if (input.report.redrawRatio > redrawLimit) {
    reasons.push(
      `需重画比例 ${(input.report.redrawRatio * 100).toFixed(1)}% 超过 ${input.report.thresholds.redrawPct}% 阈值`,
    );
  }

  const triggered = reasons.length > 0;
  const consecutiveFailures = triggered ? (input.priorConsecutiveFailures ?? 0) + 1 : 0;
  const autoDeepenPaused = consecutiveFailures >= CONSECUTIVE_PAUSE_LIMIT;

  if (!triggered) {
    return {
      triggered: false,
      stageStatus: 'done',
      reasons: [],
      consecutiveFailures: 0,
      autoDeepenPaused: false,
      manualWorkOrderMd: '',
      chainEntry: null,
    };
  }

  const diffRows = input.report.current.components.filter((c) => c.status !== 'ok');
  const orderLines = [
    `# 人工作业单（项目 ${input.projectId} · 转人工）`,
    '',
    `- 触发原因：${reasons.join('；')}`,
    `- 整轮耗时：${formatDuration(input.elapsedMs)} · 单构件最长：${formatDuration(input.maxComponentElapsedMs)}`,
    `- 连续触发轮次：${consecutiveFailures}${autoDeepenPaused ? '（已停用自动深化，请改为人工处理后重新回校）' : ''}`,
    ...(input.modelPath ? [`- 模型文件：\`${input.modelPath}\``] : []),
    '',
    '## 需人工核对/重画构件清单',
    '',
    '| 构件 ID | 类型 | 问题 | 偏差 / 说明 |',
    '| --- | --- | --- | --- |',
  ];
  if (diffRows.length === 0) {
    orderLines.push('| — | — | 时间超阈值 | 请复核当前建模状态与性能瓶颈 |');
  } else {
    for (const row of diffRows) {
      const deltaText = row.deltaMm
        ? `宽 ${row.deltaMm.width} / 深 ${row.deltaMm.depth} / 高 ${row.deltaMm.height} / 标高 ${row.deltaMm.elevation} mm`
        : row.note;
      orderLines.push(`| ${row.id} | ${row.type} | ${row.status} | ${deltaText} |`);
    }
  }
  orderLines.push('', '> 完成后请重新提交模型回校；仅回校通过才会恢复「已完成」状态。', '');
  const manualWorkOrderMd = orderLines.join('\n');

  const bodyLines = [
    `触发原因：${reasons.join('；')}`,
    `耗时：整轮 ${formatDuration(input.elapsedMs)} / 单构件最长 ${formatDuration(input.maxComponentElapsedMs)}`,
    `差异汇总：缺失 ${input.report.missingCount} / 多出 ${input.report.extraCount} / 超差 ${input.report.sizeFailCount}（需重画 ${(input.report.redrawRatio * 100).toFixed(1)}%）`,
    `连续失败：第 ${consecutiveFailures} 轮${autoDeepenPaused ? '（已熔断停用自动深化）' : ''}`,
    ...(input.modelPath ? [`模型路径：${input.modelPath}`] : []),
  ];

  return {
    triggered: true,
    stageStatus: 'needs-human',
    reasons,
    consecutiveFailures,
    autoDeepenPaused,
    manualWorkOrderMd,
    chainEntry: {
      kind: 'note',
      title: autoDeepenPaused ? '深化连续触发转人工（已暂停自动深化）' : '深化回校未通过，已转人工',
      body: bodyLines.join('\n'),
    },
  };
}
