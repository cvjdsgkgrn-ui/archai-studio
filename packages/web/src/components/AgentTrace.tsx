import { useState } from 'react';
import type { AgentStep } from '../lib/types.js';

function summarizeAgentResult(result: unknown): string {
  if (result === null || result === undefined) return '空';
  if (Array.isArray(result)) return `${result.length} 条`;
  if (typeof result !== 'object') return String(result).slice(0, 80);
  const obj = result as Record<string, unknown>;
  if ('doneCount' in obj && 'totalStages' in obj) {
    return `已完成 ${obj.doneCount}/${obj.totalStages} 阶段`;
  }
  if ('leading' in obj && 'dims' in obj) {
    const leading = (obj.leading as string[] | undefined)?.join('、') || '暂无';
    return `主导风格：${leading}`;
  }
  if ('saved' in obj && obj.saved === false) {
    const n =
      (obj.zones as unknown[] | undefined)?.length ?? (obj.blocks as unknown[] | undefined)?.length ?? 0;
    return `算得 ${n} 个（未保存）`;
  }
  if ('zoningId' in obj) return `分区 ${obj.zoningId}，${(obj.zones as unknown[] | undefined)?.length ?? 0} 个`;
  if ('massingId' in obj) return `体块 ${obj.massingId}，${(obj.blocks as unknown[] | undefined)?.length ?? 0} 块`;
  if ('formats' in obj) return `${(obj.formats as unknown[]).length} 种格式`;
  if ('shadowLength' in obj) return `影长 ${obj.shadowLength} m`;
  if ('entryId' in obj) return `思维链第 ${obj.seq} 条`;
  if ('memoId' in obj) return `已记入备忘 #${obj.memoId}`;
  if ('caseId' in obj) return `已收录案例「${obj.title}」`;
  if ('area' in obj && 'vertices' in obj) return `净用地 ${obj.area} ㎡（${obj.vertices} 点）`;
  if ('id' in obj && 'name' in obj) return String(obj.name);
  return Object.keys(obj).slice(0, 4).join('、');
}

export function formatAgentTrace(reply: string, steps: AgentStep[]): string {
  const clip = (text: string) => (text.length > 300 ? `${text.slice(0, 300)}…` : text);
  const asJson = (value: unknown) => {
    try {
      return clip(JSON.stringify(value) ?? 'null');
    } catch {
      return String(value);
    }
  };
  const lines = [`回复：${reply}`, '', '工具调用轨迹：'];
  if (!steps.length) lines.push('（这次没有调用任何工具）');
  for (const step of steps) {
    lines.push(
      '',
      `[第 ${step.round} 轮] ${step.tool}（${step.ok ? '成功' : '失败'}）`,
      `args: ${asJson(step.args)}`,
      `result: ${summarizeAgentResult(step.result) || asJson(step.result)}`,
    );
  }
  return lines.join('\n');
}

/** 一步的折叠摘要行：只显成败与关键数值，完整 JSON 可展开。 */
export function AgentStepRow({ step }: { step: AgentStep }) {
  const [open, setOpen] = useState(false);
  const tone = step.blocked ? 'text-warning' : step.ok ? 'text-muted' : 'text-danger';
  const summary = step.blocked
    ? `已拦下：${String((step.result as { error?: string })?.error ?? '')}`
    : !step.ok
      ? String((step.result as { error?: string })?.error ?? '失败')
      : summarizeAgentResult(step.result);

  return (
    <li className="border-b border-line last:border-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-surface-2"
      >
        <span className="w-5 shrink-0 text-right text-[10px] tabular-nums text-faint">{step.round}</span>
        <span className="shrink-0 font-mono text-[11px] text-ink">{step.tool}</span>
        <span className={`min-w-0 flex-1 truncate ${tone}`}>{summary}</span>
        <span className="shrink-0 text-[10px] text-faint">{open ? '收起' : '详情'}</span>
      </button>
      {open ? (
        <pre className="mx-3 mb-2 max-h-60 overflow-auto rounded bg-surface-2 p-2 text-[10px] leading-relaxed text-ink">
          {JSON.stringify({ args: step.args, result: step.result }, null, 2)}
        </pre>
      ) : null}
    </li>
  );
}
