import { useState } from 'react';
import { Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import { useCreateDebate, useDebates, useDeleteDebate } from '../../lib/queries.js';

const STANCE_LABEL: Record<string, string> = {
  support: '倾向支持',
  oppose: '倾向反对',
  neutral: '中立',
};

const STANCE_ACCENT: Record<string, string> = {
  support: 'border-l-success',
  oppose: 'border-l-danger',
  neutral: 'border-l-line-strong',
};

const STANCE_BADGE: Record<string, string> = {
  support: 'bg-success-soft text-success',
  oppose: 'bg-danger-soft text-danger',
  neutral: 'bg-surface-2 text-muted',
};

const QUICK_DIRECTIONS = [
  '以中心中庭组织公共流线',
  '沿主街首层架空形成城市灰空间',
  '退台削切体量兼顾南向日照与露台',
];

/** 辩论：四个维度同时给支持与反对，再收敛成一句结论；支持一键交给 Agent 落到分区与体块。 */
export function DebateStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const debates = useDebates(projectId);
  const create = useCreateDebate(projectId);
  const remove = useDeleteDebate(projectId);
  const [direction, setDirection] = useState('');
  const { askConfirm, dialog } = useConfirmDialog();

  const submit = () => {
    const clean = direction.trim();
    if (!clean) return;
    create.mutate(
      { direction: clean },
      {
        onSuccess: () => {
          setDirection('');
          notify({ tone: 'ok', title: '已生成多维辩论' });
        },
      },
    );
  };

  const askAgentTopics = () => {
    openAgentDrawerWithPrompt(
      '基于当前场地红线、任务书与已录案例，提炼 2 个最值得开展多维辩论的核心空间策略分歧，并分别给出推演假设',
      { autoRun: true },
    );
  };

  return (
    <SinglePaneLayout>
      <Pane
        role="toolbar"
        eyebrow="阶段 04 · 方向推演"
        title="发起辩论"
        note="写一个你想推进的设计方向，四个专业维度会同时给出正反论据并收敛结论"
        actions={
          <Button size="sm" variant="secondary" onClick={askAgentTopics}>
            让 Agent 提炼分歧
          </Button>
        }
        bodyClassName="grid gap-3 p-4"
      >
        <div className="flex gap-2">
          <Input
            aria-label="辩论方向"
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
            }}
            placeholder="例：把中庭作为组织的核心"
            maxLength={300}
          />
          <Button variant="primary" onClick={submit} disabled={!direction.trim() || create.isPending}>
            {create.isPending ? '生成中…' : '发起'}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] text-faint">快速议题：</span>
          {QUICK_DIRECTIONS.map((topic) => (
            <button
              key={topic}
              type="button"
              onClick={() => setDirection(topic)}
              className="rounded-full border border-line bg-surface-2/70 px-2.5 py-0.5 text-[11px] text-muted transition-colors hover:border-line-strong hover:bg-surface hover:text-ink"
            >
              {topic}
            </button>
          ))}
        </div>
        {create.error ? <ErrorNote error={create.error} /> : null}
      </Pane>

      {debates.isPending ? (
        <p className="py-8 text-center text-sm text-faint">读取中…</p>
      ) : debates.error ? (
        <ErrorNote error={debates.error} />
      ) : debates.data.length === 0 ? (
        <Pane role="primary" bodyClassName="grid gap-3 p-6">
          <Empty>还没有辩论。</Empty>
          <p className="mx-auto max-w-md text-center text-xs leading-relaxed text-muted">
            在上方输入你想检验的设计方向，或点击快速议题发起四维正反推演；辩论为第 4 阶段，可按需跳过。
          </p>
          <div className="flex justify-center pt-1">
            <Button size="sm" variant="secondary" onClick={askAgentTopics}>
              让 Agent 提炼核心设计矛盾
            </Button>
          </div>
        </Pane>
      ) : (
        debates.data.map((d) => {
          // 离线模板必须显眼标注：那些句子读起来像真判断
          const offline = d.model === 'offline' || d.rounds.some((r) => r.offline);
          const supportCount = d.rounds.filter((r) => r.stance === 'support').length;
          const opposeCount = d.rounds.filter((r) => r.stance === 'oppose').length;
          const neutralCount = d.rounds.length - supportCount - opposeCount;
          const confidencePct = Math.round(Math.max(0, Math.min(1, d.confidence)) * 100);
          return (
            <Pane
              key={d.id}
              role="primary"
              eyebrow="多维推演档案"
              title={d.direction || '（未命名方向）'}
              note={`${d.rounds.length} 个维度 · ${new Date(d.created_at).toLocaleString('zh-CN')}`}
              actions={
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      openAgentDrawerWithPrompt(
                        `请采纳辩论「${d.direction || '设计方向'}」的收敛结论（${d.resolution}），将其记入思维链，并据此调整或生成一版贴合红线的平面分区与三维体块`,
                        { autoRun: true },
                      )
                    }
                  >
                    让 Agent 落到方案 →
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="复制辩论"
                    onClick={async () => {
                      const lines: string[] = [d.direction];
                      for (const r of d.rounds) {
                        lines.push(
                          `【${r.dimension}｜${STANCE_LABEL[r.stance] ?? r.stance} · 权重 ${r.weight}】`,
                        );
                        lines.push(`支持：${r.pro}`);
                        lines.push(`反对：${r.con}`);
                      }
                      lines.push('');
                      lines.push(`结论：${d.resolution}`);
                      try {
                        await navigator.clipboard.writeText(lines.join('\n'));
                        notify({ tone: 'ok', title: '已复制辩论内容' });
                      } catch {
                        // 剪贴板不可用时静默失败，不打断阅读
                      }
                    }}
                  >
                    复制
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      const ok = await askConfirm({
                        title: '删除辩论',
                        message: '删除这条辩论？',
                        confirmLabel: '删除',
                      });
                      if (ok) {
                        remove.mutate(d.id, {
                          onSuccess: () => notify({ tone: 'ok', title: '已删除辩论' }),
                        });
                      }
                    }}
                  >
                    删除
                  </Button>
                </>
              }
              bodyClassName="grid gap-3.5 p-4"
            >
              {offline ? (
                <Callout tone="warn" title="离线示例">
                  这条是用模板生成的，不是真实模型输出。要真实评审请在「设置 → AI」配置 API Key。
                </Callout>
              ) : null}

              {/* 置信度与立场分布摘要条 */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/60 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="eyebrow">立场分布</span>
                  <span className="num rounded-md bg-success-soft px-2 py-0.5 font-medium text-success">
                    支持 {supportCount}
                  </span>
                  <span className="num rounded-md bg-surface px-2 py-0.5 font-medium text-muted">
                    中立 {neutralCount}
                  </span>
                  <span className="num rounded-md bg-danger-soft px-2 py-0.5 font-medium text-danger">
                    反对 {opposeCount}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 text-[11px]">
                  <span className="text-muted">综合置信度</span>
                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-300"
                      style={{ width: `${confidencePct}%` }}
                    />
                  </div>
                  <span className="num font-semibold text-ink">{confidencePct}%</span>
                </div>
              </div>

              {/* 2x2 建筑评审矩阵 */}
              <div className="grid items-stretch gap-3 sm:grid-cols-2">
                {d.rounds.map((r) => {
                  const weightPct = Math.round(Math.max(0, Math.min(1, r.weight)) * 100);
                  return (
                    <div
                      key={r.dimension}
                      className={`flex h-full flex-col rounded-xl border border-line border-l-2 bg-surface-2/35 ${STANCE_ACCENT[r.stance] ?? 'border-l-line-strong'}`}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-line/80 px-3.5 py-2">
                        <span className="text-xs font-semibold text-ink">{r.dimension}</span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${STANCE_BADGE[r.stance] ?? 'bg-surface-2 text-muted'}`}
                          >
                            {STANCE_LABEL[r.stance] ?? r.stance}
                          </span>
                          <span className="num text-[10.5px] text-faint">权重 {weightPct}%</span>
                        </div>
                      </div>
                      <div className="grid flex-1 content-start gap-2 px-3.5 py-3 text-xs leading-relaxed">
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 shrink-0 rounded bg-success-soft px-1.5 py-0.5 text-[10px] font-medium text-success">
                            支持
                          </span>
                          <span className="text-ink/90">{r.pro}</span>
                        </div>
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 shrink-0 rounded bg-danger-soft px-1.5 py-0.5 text-[10px] font-medium text-danger">
                            反对
                          </span>
                          <span className="text-muted">{r.con}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 收敛结论卡 */}
              <div className="rounded-xl border border-line-strong bg-surface-2/70 px-4 py-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="eyebrow text-success">收敛结论</span>
                  <span className="text-[10.5px] text-faint">可直接交由 Agent 转译为分区策略</span>
                </div>
                <p className="text-xs leading-relaxed text-ink">{d.resolution}</p>
              </div>
            </Pane>
          );
        })
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {dialog}
    </SinglePaneLayout>
  );
}
