// 项目内 Agent 快捷抽屉（⌘J / Ctrl+J）：在 1-10 阶段工作台内直接调用 Agent，不必切出当前页。
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { streamAgent } from '../lib/api.js';
import { useAgentTools } from '../lib/queries.js';
import { navigate } from '../lib/router.js';
import type { AgentResult, AgentStep } from '../lib/types.js';
import { AgentStepRow } from './AgentTrace.js';
import { Button } from './Button.js';
import { ErrorNote } from './ErrorNote.js';
import { useWorkspaceUi } from './Notifications.js';

const STAGE_PROMPTS: Record<string, string[]> = {
  site: ['读取第 1 阶段场地净面积与外框', '这个项目现在缺什么？'],
  brief: ['核对任务书面积预算够不够', '算一版功能分区并估算体块'],
  cases: ['列出已收录案例并评估风格方向', '这个项目现在缺什么？'],
  debate: ['读取最新辩论结论，给出下一步分区建议', '评估项目当前风格主导词'],
  zoning: ['按当前场地与任务书算一版功能分区', '核对任务书面积预算'],
  massing: ['按最新分区推导体块尺寸并检查导出格式', '算一下 24m 高度冬至日照影长'],
  style: ['根据任务书与案例评估风格得分', '查看近期思维链记录'],
  chain: ['盘点全 10 阶段还缺什么', '查看近期思维链与备忘录'],
  assets: ['盘点全 10 阶段产出进度', '列出已收录案例'],
  deepen: ['检查可导出格式并盘点各阶段完成度', '算一下 24m 高度冬至日照影长'],
};

export function AgentDrawer({
  projectId,
  stage,
}: {
  projectId: number | null;
  stage?: string;
}) {
  const qc = useQueryClient();
  const { notify } = useWorkspaceUi();
  const tools = useAgentTools();

  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [allowWrite, setAllowWrite] = useState(true);
  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<AgentStep[]>([]);
  const [result, setResult] = useState<AgentResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setResult(null);
    setLiveSteps([]);
    setError(null);
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [projectId]);

  if (!projectId) return null;

  const isOffline = Boolean(!tools.data?.ai.ready || tools.data?.ai.provider === 'mock');
  const prompts = STAGE_PROMPTS[stage ?? ''] ?? [
    '这个项目现在缺什么？',
    '按当前场地算一版功能分区',
  ];

  const runPrompt = async (textOverride?: string) => {
    const clean = (textOverride ?? question).trim();
    if (!clean || running) return;
    setRunning(true);
    setError(null);
    setLiveSteps([]);
    const ac = new AbortController();
    abortRef.current = ac;

    try {
      let finalResult: AgentResult | null = null;
      await streamAgent(
        {
          projectId,
          question: clean,
          allowWrite,
          allowOfflineTools: isOffline,
          stage,
        },
        (evt) => {
          if (evt.type === 'step') {
            setLiveSteps((prev) => [...prev, evt.step]);
          } else if (evt.type === 'done') {
            finalResult = evt.result;
            setResult(evt.result);
          } else if (evt.type === 'error') {
            setError(new Error(evt.error));
          }
        },
        ac.signal,
      );
      if (finalResult && allowWrite) {
        void qc.invalidateQueries({ queryKey: ['overview', projectId] });
        void qc.invalidateQueries({ queryKey: ['zonings', projectId] });
        void qc.invalidateQueries({ queryKey: ['massings', projectId] });
        void qc.invalidateQueries({ queryKey: ['chain', projectId] });
        void qc.invalidateQueries({ queryKey: ['cases', projectId] });
      }
      if (!textOverride) setQuestion('');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setError(err);
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  if (!open) {
    return (
      <div className="fixed bottom-4 right-32 z-30 sm:bottom-5 sm:right-36">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="打开项目 Agent 助手"
          className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-surface px-3.5 text-xs font-medium text-ink shadow-card transition-colors hover:border-accent"
        >
          <span>✦ Agent 助手</span>
          <kbd className="hidden rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-faint sm:inline">
            ⌘J
          </kbd>
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="项目 Agent 助手"
      className="fixed bottom-4 right-4 z-40 flex max-h-[75vh] w-[min(92vw,400px)] flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-float sm:bottom-5 sm:right-6"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="min-w-0">
          <div className="text-[12.5px] font-semibold">✦ 阶段助手（{stage ?? '项目'}）</div>
          <div className="text-[10.5px] text-muted">
            {isOffline ? '离线确定性路由 · 可读/算本机内核' : `已连模型 ${tools.data?.ai.model}`}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setOpen(false);
              navigate({ name: 'agent', projectId });
            }}
          >
            全屏 →
          </Button>
          <button
            type="button"
            aria-label="收起助手"
            onClick={() => setOpen(false)}
            className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-ink"
          >
            ×
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-auto p-3.5">
        <div className="flex flex-wrap gap-1.5">
          {prompts.map((p) => (
            <button
              key={p}
              type="button"
              disabled={running}
              onClick={() => void runPrompt(p)}
              className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[11px] text-muted hover:border-line-strong hover:text-ink disabled:opacity-50"
            >
              {p}
            </button>
          ))}
        </div>

        {error ? <ErrorNote error={error} /> : null}

        {liveSteps.length > 0 && running ? (
          <ul className="rounded-xl border border-line bg-surface-2">
            {liveSteps.map((s, i) => (
              <AgentStepRow key={`${s.round}-${i}`} step={s} />
            ))}
          </ul>
        ) : null}

        {result ? (
          <div className="grid gap-2">
            <div className="whitespace-pre-wrap rounded-xl border border-line bg-surface-2 p-3 text-xs leading-relaxed">
              {result.reply}
            </div>
            {result.steps.length ? (
              <ul className="rounded-xl border border-line">
                {result.steps.map((s, i) => (
                  <AgentStepRow key={`${s.round}-${i}`} step={s} />
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="border-t border-line bg-surface-2 p-3">
        <textarea
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void runPrompt();
            }
          }}
          placeholder="针对当前阶段提问或派活（⌘/Ctrl+Enter）…"
          className="w-full resize-none rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs outline-none focus:border-accent"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-muted">
            <input
              type="checkbox"
              checked={allowWrite}
              onChange={(e) => setAllowWrite(e.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            允许写库
          </label>
          <div className="flex items-center gap-1.5">
            {running ? (
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  abortRef.current?.abort();
                  notify({ tone: 'warn', title: '已中止 Agent 执行' });
                }}
              >
                停止
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={!question.trim()}
                onClick={() => void runPrompt()}
              >
                执行
              </Button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
