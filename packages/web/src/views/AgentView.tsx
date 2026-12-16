import { useState } from 'react';
import { Button } from '../components/Button.js';
import { Card, CardHead } from '../components/Card.js';
import { Callout } from '../components/Callout.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { Label, Select, Textarea } from '../components/Field.js';
import { PageHead } from '../components/PageHead.js';
import { useAgentTools, useProjects, useRunAgent } from '../lib/queries.js';
import type { AgentResult, AgentStep } from '../lib/types.js';

const TIER_LABEL: Record<string, string> = {
  read: '只读',
  compute: '只算不改',
  'write-data': '写库',
};

const TIER_TONE: Record<string, string> = {
  read: 'bg-neutral-100 text-neutral-700',
  compute: 'bg-accent-soft text-ink',
  'write-data': 'bg-amber-100 text-amber-800',
};

/** 一步的摘要：只显示「成没成 + 关键数字」，完整结果折叠。 */
function StepRow({ step }: { step: AgentStep }) {
  const [open, setOpen] = useState(false);
  const tone = step.blocked ? 'text-amber-700' : step.ok ? 'text-neutral-600' : 'text-red-700';
  const summary = step.blocked
    ? `已拦下：${String((step.result as { error?: string })?.error ?? '')}`
    : !step.ok
      ? String((step.result as { error?: string })?.error ?? '失败')
      : summarize(step.result);

  return (
    <li className="border-b border-neutral-100 last:border-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-neutral-50"
      >
        <span className="w-5 shrink-0 text-right text-[10px] tabular-nums text-neutral-400">{step.round}</span>
        <span className="shrink-0 font-mono text-[11px] text-neutral-800">{step.tool}</span>
        <span className={`min-w-0 flex-1 truncate ${tone}`}>{summary}</span>
        <span className="shrink-0 text-[10px] text-neutral-300">{open ? '收起' : '详情'}</span>
      </button>
      {open ? (
        <pre className="mx-3 mb-2 max-h-64 overflow-auto rounded bg-neutral-50 p-2 text-[10px] leading-relaxed text-neutral-700">
          {JSON.stringify({ args: step.args, result: step.result }, null, 2)}
        </pre>
      ) : null}
    </li>
  );
}

/** 与后端 summarizeStep 同口径的最简版：前端不重新解释结果，只挑能看懂的字段。 */
function summarize(result: unknown): string {
  if (result === null || result === undefined) return '空';
  if (Array.isArray(result)) return `${result.length} 条`;
  if (typeof result !== 'object') return String(result).slice(0, 80);
  const obj = result as Record<string, unknown>;
  if ('saved' in obj && obj.saved === false) {
    const n =
      (obj.zones as unknown[] | undefined)?.length ?? (obj.blocks as unknown[] | undefined)?.length ?? 0;
    return `算得 ${n} 个（未保存）`;
  }
  if ('zoningId' in obj) return `分区 ${obj.zoningId}，${(obj.zones as unknown[] | undefined)?.length ?? 0} 个`;
  if ('massingId' in obj) return `体块 ${obj.massingId}，${(obj.blocks as unknown[] | undefined)?.length ?? 0} 块`;
  if ('formats' in obj) return `${(obj.formats as unknown[]).length} 种格式`;
  if ('entryId' in obj) return `第 ${obj.seq} 条`;
  if ('id' in obj && 'name' in obj) return String(obj.name);
  return Object.keys(obj).slice(0, 4).join('、');
}

/** 复制轨迹用的纯文本：回复 + 每一步的工具调用；单条参数/结果太长按 300 字截断。 */
function traceText(result: AgentResult): string {
  const clip = (text: string) => (text.length > 300 ? `${text.slice(0, 300)}…` : text);
  const asJson = (value: unknown) => {
    try {
      return clip(JSON.stringify(value) ?? 'null');
    } catch {
      return String(value);
    }
  };
  const lines = [`回复：${result.reply}`, '', '工具调用轨迹：'];
  if (!result.steps.length) lines.push('（这次没有调用任何工具）');
  for (const step of result.steps) {
    lines.push(
      '',
      `[第 ${step.round} 轮] ${step.tool}（${step.ok ? '成功' : '失败'}）`,
      `args: ${asJson(step.args)}`,
      `result: ${summarize(step.result) || asJson(step.result)}`,
    );
  }
  return lines.join('\n');
}

export function AgentView({ projectId }: { projectId: number | null }) {
  const projects = useProjects();
  const tools = useAgentTools();
  const run = useRunAgent();

  const [question, setQuestion] = useState('');
  const [selectedProject, setSelectedProject] = useState<string>(projectId ? String(projectId) : '');
  const [allowWrite, setAllowWrite] = useState(true);
  const [history, setHistory] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [result, setResult] = useState<AgentResult | null>(null);

  const submit = () => {
    const clean = question.trim();
    if (!clean) return;
    const pid = selectedProject ? Number(selectedProject) : null;
    run.mutate(
      { projectId: pid, question: clean, allowWrite, history },
      {
        onSuccess: (data) => {
          setResult(data);
          setHistory((prev) => [
            ...prev,
            { role: 'user', content: clean },
            { role: 'assistant', content: data.reply },
          ]);
          setQuestion('');
        },
      },
    );
  };

  const ai = tools.data?.ai;
  const aiBlocked = ai ? !ai.ready || ai.provider === 'mock' : false;

  return (
    <main className="mx-auto grid w-full max-w-5xl gap-4 px-4 py-6 sm:px-6 sm:py-8 lg:grid-cols-[1fr_18rem]">
      <div className="lg:col-span-2">
        <PageHead
          eyebrow="TOOL-USE AGENT"
          title="Agent"
          description="说一句话派活。模型只决定调哪个工具；面积、层高、体块全部由确定性代码给出，每一步都能回看。"
        />
      </div>
      <div className="grid gap-4">
        <Card>
          <CardHead title="Agent" note="模型只决定调哪个工具；几何与数字全部由确定性算法给出" />
          <div className="grid gap-3 p-4">
            <div className="flex gap-2">
              <div className="w-56">
                <Label>项目</Label>
                <Select
                  value={selectedProject}
                  onChange={(e) => setSelectedProject((e.target as HTMLSelectElement).value)}
                  options={[
                    { value: '', label: '（不指定）' },
                    ...(projects.data ?? []).map((p) => ({ value: String(p.id), label: p.name })),
                  ]}
                />
              </div>
              <label className="flex items-end gap-1.5 pb-1.5 text-xs text-neutral-700">
                <input
                  type="checkbox"
                  checked={allowWrite}
                  onChange={(e) => setAllowWrite(e.target.checked)}
                  className="h-3.5 w-3.5"
                />
                允许写库
              </label>
            </div>
            <div>
              <Label hint="Ctrl/⌘ + Enter 发送">问题</Label>
              <Textarea
                rows={4}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit();
                }}
                placeholder="例：帮我读一下这个项目的任务书，然后算一版分区看看够不够"
              />
            </div>
            <p className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted">
              {[
                '读一下这个项目的任务书，算一版分区',
                '把这个项目的分区和体块排一下，报一下数字',
                '这台项目现在缺什么？',
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setQuestion(q)}
                  className="underline underline-offset-2 hover:text-neutral-800"
                >
                  {q}
                </button>
              ))}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="primary" onClick={submit} disabled={!question.trim() || run.isPending}>
                {run.isPending ? '运行中…' : '运行'}
              </Button>
              {history.length ? (
                <Button variant="ghost" onClick={() => { setHistory([]); setResult(null); }}>
                  清空对话
                </Button>
              ) : null}
              {aiBlocked && ai ? <span className="text-xs text-amber-700">{ai.hint}</span> : null}
            </div>
            {run.error ? <ErrorNote error={run.error} /> : null}
          </div>
        </Card>

        {result ? (
          <Card>
            <CardHead
              title="结果"
              note={`${result.rounds} 轮 · ${result.steps.length} 次工具调用 · 模型 ${result.model}`}
              actions={
                <Button
                  size="sm"
                  variant="ghost"
                  title="复制轨迹"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(traceText(result));
                    } catch {
                      /* clipboard 不可用时静默失败，与全站复制按钮一致 */
                    }
                  }}
                >
                  复制轨迹
                </Button>
              }
            />
            <div className="grid gap-3 p-4">
              {result.offline ? (
                <Callout tone="warn" title="离线模式">
                  这次没有连接真实模型：它不会操作工具，也不会给出真实结论。
                </Callout>
              ) : null}
              <div className="whitespace-pre-wrap rounded-md border border-neutral-200 bg-neutral-50 p-3 text-sm leading-relaxed">
                {result.reply}
              </div>
              {result.steps.length ? (
                <div>
                  <Label>执行轨迹</Label>
                  <ul className="rounded-md border border-neutral-200">
                    {result.steps.map((s, i) => (
                      <StepRow key={`${s.round}-${i}`} step={s} />
                    ))}
                  </ul>
                </div>
              ) : (
                <Callout tone="info">这次没有调用任何工具。</Callout>
              )}
            </div>
          </Card>
        ) : null}
      </div>

      <aside className="grid content-start gap-3">
        <Card>
          <CardHead title="可用工具" note={`${tools.data?.tools.length ?? 0} 个`} />
          <ul className="divide-y divide-neutral-100">
            {(tools.data?.tools ?? []).map((t) => (
              <li key={t.name} className="px-3 py-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] text-neutral-800">{t.name}</span>
                  <span className={`rounded px-1 text-[10px] leading-4 ${TIER_TONE[t.tier] ?? ''}`}>
                    {TIER_LABEL[t.tier] ?? t.tier}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-500">{t.description}</p>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHead title="不放进去的东西" note="不是拒绝，是根本没有入口" />
          <ul className="divide-y divide-neutral-100">
            {(tools.data?.forbidden ?? []).map((f) => (
              <li key={f.what} className="px-3 py-2">
                <div className="text-[11px] font-medium text-neutral-800">{f.what}</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-500">{f.reason}</p>
              </li>
            ))}
          </ul>
        </Card>
      </aside>
    </main>
  );
}
