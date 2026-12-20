import { STAGES } from '@archai/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { streamAgent } from '../lib/api.js';
import {
  useAgentSession,
  useAgentSessions,
  useAgentTools,
  useAppendChain,
  useCreateAgentSession,
  useDeleteAgentSession,
  useOverview,
  useProjects,
  useUpdateAgentSession,
} from '../lib/queries.js';
import { projectPath } from '../lib/router.js';
import type { AgentStep } from '../lib/types.js';
import { AgentStepRow, formatAgentTrace } from '../components/AgentTrace.js';
import { Button } from '../components/Button.js';
import { Callout } from '../components/Callout.js';
import { Card, CardHead } from '../components/Card.js';
import { useConfirmDialog } from '../components/ConfirmDialog.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { Input, Label, Select, Textarea } from '../components/Field.js';
import { useWorkspaceUi } from '../components/Notifications.js';
import { PageHead } from '../components/PageHead.js';
import { STAGE_VIEWS } from './stages/registry.js';

const TIER_LABEL: Record<string, string> = {
  read: '只读',
  compute: '只算不改',
  'write-data': '写库',
};

const TIER_TONE: Record<string, string> = {
  read: 'bg-surface-2 text-muted',
  compute: 'bg-accent-soft text-ink',
  'write-data': 'bg-warning-soft text-warning',
};

const TOOL_TO_STAGE: Record<string, string> = {
  get_site: 'site',
  save_brief: 'brief',
  list_cases: 'cases',
  save_case: 'cases',
  get_debate: 'debate',
  compute_zoning: 'zoning',
  save_zoning: 'zoning',
  compute_massing: 'massing',
  save_massing: 'massing',
  inspect_exports: 'massing',
  check_constraints: 'massing',
  compute_section: 'massing',
  compute_style: 'style',
  list_chain: 'chain',
  append_note: 'chain',
};

export function AgentView({ projectId }: { projectId: number | null }) {
  const qc = useQueryClient();
  const { notify, openAuth } = useWorkspaceUi();
  const { askConfirm, dialog } = useConfirmDialog();
  const projects = useProjects();
  const tools = useAgentTools();

  const [selectedProject, setSelectedProject] = useState<string>(projectId ? String(projectId) : '');
  const activeProjectId = selectedProject ? Number(selectedProject) : null;
  const overview = useOverview(activeProjectId);

  const sessions = useAgentSessions(activeProjectId);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const sessionDetail = useAgentSession(activeSessionId);
  const createSession = useCreateAgentSession();
  const updateSession = useUpdateAgentSession();
  const deleteSession = useDeleteAgentSession();
  const appendChain = useAppendChain(activeProjectId);

  const [question, setQuestion] = useState('');
  const [allowWrite, setAllowWrite] = useState(true);
  const [allowOfflineTools, setAllowOfflineTools] = useState(true);
  const [sessionFilter, setSessionFilter] = useState('');
  const [attachedStage, setAttachedStage] = useState<string | null>(null);
  const [showToolsModal, setShowToolsModal] = useState(false);

  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<AgentStep[]>([]);
  const [streamError, setStreamError] = useState<unknown>(null);
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setSelectedProject(projectId ? String(projectId) : '');
    setActiveSessionId(null);
    setAttachedStage(null);
  }, [projectId]);

  useEffect(() => {
    if (!activeSessionId && sessions.data?.length) {
      setActiveSessionId(sessions.data[0]!.id);
    }
  }, [sessions.data, activeSessionId]);

  const ai = tools.data?.ai;
  const aiBlocked = ai ? !ai.ready || ai.provider === 'mock' : false;

  const invalidateProjectArtifacts = (pid: number | null) => {
    if (!pid) return;
    for (const key of ['overview', 'site', 'zonings', 'massings', 'chain', 'cases', 'debates', 'styles']) {
      void qc.invalidateQueries({ queryKey: [key, pid] });
    }
  };

  const handleNewSession = async () => {
    const created = await createSession.mutateAsync({
      projectId: activeProjectId,
      title: '新对话',
      allowWrite,
    });
    setActiveSessionId(created.id);
    setStreamError(null);
    setLiveSteps([]);
  };

  const submitPrompt = async (promptOverride?: string) => {
    const clean = (promptOverride ?? question).trim();
    if (!clean || running) return;
    setRunning(true);
    setStreamError(null);
    setLiveSteps([]);
    setPendingUserText(clean);

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      let sid = activeSessionId;
      if (!sid) {
        const created = await createSession.mutateAsync({
          projectId: activeProjectId,
          title: '新对话',
          allowWrite,
        });
        sid = created.id;
        setActiveSessionId(sid);
      }

      const history = (sessionDetail.data?.messages ?? []).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      await streamAgent(
        {
          projectId: activeProjectId,
          sessionId: sid,
          question: clean,
          allowWrite,
          allowOfflineTools: aiBlocked ? allowOfflineTools : false,
          stage: attachedStage ?? undefined,
          history,
        },
        (evt) => {
          if (evt.type === 'step') {
            setLiveSteps((prev) => [...prev, evt.step]);
          } else if (evt.type === 'error') {
            setStreamError(new Error(evt.error));
          }
        },
        ac.signal,
      );

      if (!promptOverride) setQuestion('');
      void qc.invalidateQueries({ queryKey: ['agentSessions'] });
      if (sid) void qc.invalidateQueries({ queryKey: ['agentSession', sid] });
      if (allowWrite) invalidateProjectArtifacts(activeProjectId);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setStreamError(err);
      }
    } finally {
      abortRef.current = null;
      setPendingUserText(null);
      setLiveSteps([]);
      setRunning(false);
    }
  };

  const filteredSessions = (sessions.data ?? []).filter((s) =>
    sessionFilter.trim()
      ? s.title.toLowerCase().includes(sessionFilter.trim().toLowerCase()) ||
        (s.last_preview ?? '').toLowerCase().includes(sessionFilter.trim().toLowerCase())
      : true,
  );

  const messages = sessionDetail.data?.messages ?? [];
  const stageMap = overview.data?.stages;
  const doneCount = useMemo(
    () => STAGES.filter((s) => stageMap?.[s.key] === 'done').length,
    [stageMap],
  );
  const donePercent = Math.round((doneCount / STAGES.length) * 100);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const AttachedStageBody = attachedStage ? STAGE_VIEWS[attachedStage] : null;
  const attachedMeta = attachedStage ? STAGES.find((s) => s.key === attachedStage) : null;

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [messages.length, liveSteps.length, pendingUserText]);

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-3.5 px-4 py-5 sm:px-6 sm:py-6">
      <PageHead
        eyebrow="PRIMARY AGENT WORKSPACE"
        title="Agent 主工作台"
        description="由 Agent 统一调度设计任务；10 阶段流程作为附属产物栏附着在下方，随时点开微调或对照。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowToolsModal((v) => !v)}
            >
              {showToolsModal ? '隐藏能力契约' : `能力清单 (${tools.data?.tools.length ?? 0})`}
            </Button>
            {activeProjectId ? (
              <Button
                size="sm"
                variant={attachedStage ? 'primary' : 'secondary'}
                onClick={() => setAttachedStage((cur) => (cur ? null : 'site'))}
              >
                {attachedStage ? '收起附属阶段面板' : '展开 10 阶段附属面板'}
              </Button>
            ) : null}
          </div>
        }
      />

      {/* 附属 10 阶段工作流条：顶部进度概览 + 阶段快捷胶囊 + 一键调度 */}
      {activeProjectId ? (
        <section
          aria-label="附属 10 阶段流程条"
          className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="num text-[11px] font-semibold text-ink">
                附属 10 阶段 ({doneCount}/{STAGES.length})
              </span>
              <div className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-surface-2 sm:block">
                <span
                  className="block h-full rounded-full bg-accent transition-[width] duration-300"
                  style={{ width: `${donePercent}%` }}
                />
              </div>
              <span className="num hidden text-[10.5px] text-faint sm:inline">{donePercent}%</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                disabled={running}
                onClick={() =>
                  void submitPrompt('自动推进项目核心流程：核验场地、落库分区、生成体块并做风格评估')
                }
              >
                ⚡ 一键自动推进
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={running}
                onClick={() => void submitPrompt('这个项目现在缺什么？盘点全 10 阶段进度')}
              >
                诊断缺口
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {STAGES.map((stage) => {
              const st = stageMap?.[stage.key] ?? 'pending';
              const isDone = st === 'done';
              const isNeedsHuman = st === 'needs-human';
              const isOpen = attachedStage === stage.key;
              return (
                <button
                  key={stage.key}
                  type="button"
                  onClick={() => setAttachedStage((cur) => (cur === stage.key ? null : stage.key))}
                  aria-pressed={isOpen}
                  title={`${stage.index}. ${stage.label}（${isDone ? '已有产物' : isNeedsHuman ? '待人工确认' : '待生成'}）`}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all duration-150 ${
                    isOpen
                      ? 'border-accent bg-accent text-surface shadow-sm'
                      : isDone
                        ? 'border-line bg-surface-2/80 text-ink hover:border-line-strong'
                        : 'border-line/70 bg-surface text-muted hover:border-line-strong hover:text-ink'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isOpen
                        ? 'bg-surface'
                        : isDone
                          ? 'bg-success'
                          : isNeedsHuman
                            ? 'bg-warning'
                            : 'bg-faint/40'
                    }`}
                  />
                  <span className="num text-[10px] opacity-65">{stage.index}</span>
                  <span>{stage.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 可折叠的 Agent 工具与安全边界卡 */}
      {showToolsModal ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Card>
            <CardHead title="Agent 可调用工具" note={`${tools.data?.tools.length ?? 0} 个确定性工具`} />
            <ul className="grid max-h-56 gap-1 overflow-auto p-3 sm:grid-cols-2">
              {(tools.data?.tools ?? []).map((t) => (
                <li key={t.name} className="rounded-lg border border-line bg-surface-2 p-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] font-semibold text-ink">{t.name}</span>
                    <span className={`rounded px-1 text-[9.5px] leading-4 ${TIER_TONE[t.tier] ?? ''}`}>
                      {TIER_LABEL[t.tier] ?? t.tier}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[10.5px] text-muted">{t.description}</p>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHead title="明确排除的能力边界" note="保证 Agent 只操作业务产物，不改写算法常量与源码" />
            <ul className="divide-y divide-line">
              {(tools.data?.forbidden ?? []).map((f) => (
                <li key={f.what} className="px-3 py-2 text-[11px]">
                  <div className="font-medium text-ink">{f.what}</div>
                  <div className="text-muted">{f.reason}</div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}

      {/* 主工作区布局：左侧会话列表 + 中央 Agent 主控 + 可选右侧附属阶段面板 */}
      <div
        className={`grid min-h-0 flex-1 gap-4 ${
          attachedStage && activeProjectId
            ? 'lg:grid-cols-[14rem_minmax(0,1fr)_minmax(380px,46%)]'
            : 'lg:grid-cols-[15rem_minmax(0,1fr)]'
        }`}
      >
        {/* 左栏：持久化会话列表 */}
        <aside className="grid min-w-0 content-start gap-3">
          <Card>
            <CardHead
              title="会话历史"
              note={`${sessions.data?.length ?? 0} 个`}
              actions={
                <Button size="sm" variant="primary" onClick={() => void handleNewSession()} disabled={createSession.isPending}>
                  + 新建
                </Button>
              }
            />
            <div className="grid gap-2 p-3">
              <Input
                aria-label="搜索历史会话"
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value)}
                placeholder="筛选对话…"
                className="h-8 text-xs"
              />
              {filteredSessions.length ? (
                <ul className="grid max-h-[56vh] gap-1 overflow-auto">
                  {filteredSessions.map((s) => {
                    const active = s.id === activeSessionId;
                    return (
                      <li
                        key={s.id}
                        className={`group flex items-start gap-1.5 rounded-lg border px-2.5 py-2 transition-colors ${
                          active
                            ? 'border-accent bg-accent-soft/60 text-ink'
                            : 'border-transparent hover:bg-surface-2'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveSessionId(s.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-1 text-xs font-medium">
                            {s.pinned ? <span className="text-[10px]">📌</span> : null}
                            <span className="truncate">{s.title}</span>
                          </div>
                          <div className="mt-0.5 truncate text-[10.5px] text-faint">
                            {s.last_preview || `${s.message_count ?? 0} 条消息`}
                          </div>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            title={s.pinned ? '取消置顶' : '置顶会话'}
                            onClick={() =>
                              updateSession.mutate({ id: s.id, patch: { pinned: !s.pinned } })
                            }
                            className="rounded px-1 py-0.5 text-[10px] text-muted hover:bg-surface hover:text-ink"
                          >
                            {s.pinned ? '松开' : '顶'}
                          </button>
                          <button
                            type="button"
                            title="删除会话"
                            onClick={async () => {
                              const ok = await askConfirm({
                                title: '删除对话记录',
                                message: `删除会话「${s.title}」？所有历史消息与工具轨迹一并清空。`,
                                confirmLabel: '删除',
                                tone: 'danger',
                              });
                              if (!ok) return;
                              await deleteSession.mutateAsync(s.id);
                              if (activeSessionId === s.id) setActiveSessionId(null);
                            }}
                            className="rounded px-1 py-0.5 text-[11px] text-muted hover:bg-surface hover:text-danger"
                          >
                            ×
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="py-6 text-center text-[11.5px] text-faint">暂无历史对话，发一条指令即可建档</p>
              )}
            </div>
          </Card>
        </aside>

        {/* 中央：Agent 主对话与工具编排流 */}
        <section className="grid min-w-0 content-start gap-4">
          <Card>
            <CardHead
              title={sessionDetail.data?.title || '新对话'}
              note={aiBlocked ? (allowOfflineTools ? '离线确定性工具路由' : '离线模式') : `已接入 ${ai?.model ?? ''}`}
            />
            <div className="grid gap-3 p-4">
              <div className="flex max-h-[56vh] flex-col gap-3 overflow-auto pr-1">
                {messages.length === 0 && !pendingUserText ? (
                  <div className="rounded-xl border border-dashed border-line bg-surface-2/70 px-5 py-9 text-center">
                    <div className="text-[13px] font-semibold text-ink">一句话派活，轨迹全程可核对</div>
                    <p className="mx-auto mt-1.5 max-w-md text-[12px] leading-relaxed text-muted">
                      选好项目后直接发指令（如「一键自动推进」或「算一版分区和风格」）。生成完成后可在上方或卡片里点开任意附属阶段继续精调。
                    </p>
                  </div>
                ) : null}

                {messages.map((m) => {
                  const touchedStages = Array.from(
                    new Set(
                      m.steps
                        .filter((s) => s.ok)
                        .map((s) => TOOL_TO_STAGE[s.tool])
                        .filter((key): key is string => Boolean(key)),
                    ),
                  );
                  const isUser = m.role === 'user';
                  return (
                    <div
                      key={m.id}
                      className={`min-w-0 rounded-xl border p-3.5 ${
                        isUser
                          ? 'ml-auto w-full max-w-[85%] border-line-strong bg-surface-2'
                          : 'w-full border-line bg-surface shadow-[0_1px_2px_rgba(28,27,24,0.03)]'
                      }`}
                    >
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-faint">
                        <span className="flex items-center gap-1.5 font-semibold text-ink">
                          <span
                            aria-hidden="true"
                            className={`inline-block h-1.5 w-1.5 rounded-full ${isUser ? 'bg-muted' : 'bg-accent'}`}
                          />
                          {isUser ? '设计师' : `Agent · ${m.model || 'assistant'}`}
                        </span>
                        {!isUser ? (
                          <div className="flex items-center gap-2">
                            <span className="num">{m.rounds} 轮 · {m.steps.length} 工具</span>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(formatAgentTrace(m.content, m.steps));
                                  notify({ tone: 'ok', title: '已复制对话与工具轨迹' });
                                } catch {
                                  /* ignore */
                                }
                              }}
                              className="rounded px-1.5 py-0.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
                            >
                              复制轨迹
                            </button>
                            {activeProjectId ? (
                              <button
                                type="button"
                                onClick={() =>
                                  appendChain.mutate(
                                    {
                                      kind: 'note',
                                      title: 'Agent 推导结论摘录',
                                      body: m.content.slice(0, 1200),
                                    },
                                    {
                                      onSuccess: () => notify({ tone: 'ok', title: '已存入第 8 阶段思维链' }),
                                    },
                                  )
                                }
                                className="rounded px-1.5 py-0.5 font-medium text-accent transition-colors hover:bg-accent-soft/70"
                              >
                                存进思维链
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                      <div className="break-words whitespace-pre-wrap text-[13.5px] leading-relaxed text-ink">
                        {m.content}
                      </div>

                      {!isUser && activeProjectId && touchedStages.length ? (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-2.5">
                          <span className="text-[10.5px] text-muted">附属产出：</span>
                          {touchedStages.map((sKey) => {
                            const st = STAGES.find((x) => x.key === sKey);
                            if (!st) return null;
                            return (
                              <button
                                key={sKey}
                                type="button"
                                onClick={() => setAttachedStage(sKey)}
                                className="rounded-md border border-line-strong bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:border-accent hover:bg-accent hover:text-surface"
                              >
                                {st.index}. {st.label} ↗
                              </button>
                            );
                          })}
                        </div>
                      ) : null}

                      {!isUser && m.steps.length ? (
                        <ul className="mt-2.5 rounded-lg border border-line bg-surface-2/50">
                          {m.steps.map((s, idx) => (
                            <AgentStepRow key={`${m.id}-${s.round}-${idx}`} step={s} />
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  );
                })}

                {pendingUserText ? (
                  <div className="ml-auto w-full max-w-[85%] rounded-xl border border-line-strong bg-surface-2 p-3.5">
                    <div className="mb-1 text-[10.5px] font-semibold text-ink">设计师</div>
                    <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-ink">{pendingUserText}</div>
                  </div>
                ) : null}

                {running ? (
                  <div className="rounded-xl border border-line bg-surface p-3.5">
                    <div className="mb-2 flex items-center justify-between text-xs text-muted">
                      <span className="inline-flex items-center gap-2">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
                        正在调度工具链…
                      </span>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          abortRef.current?.abort();
                          notify({ tone: 'warn', title: '已中止当前运行' });
                        }}
                      >
                        停止运行
                      </Button>
                    </div>
                    {liveSteps.length ? (
                      <ul className="rounded-lg border border-line bg-surface-2/50">
                        {liveSteps.map((s, idx) => (
                          <AgentStepRow key={`live-${s.round}-${idx}`} step={s} />
                        ))}
                      </ul>
                    ) : (
                      <div className="text-[11px] text-faint">正在等待首步响应…</div>
                    )}
                  </div>
                ) : null}
                <div ref={scrollEndRef} />
              </div>

              {streamError ? <ErrorNote error={streamError} /> : null}

              <div className="border-t border-line pt-3.5">
                <div className="mb-3 flex flex-wrap items-end gap-3">
                  <div className="w-56">
                    <Label>工作项目</Label>
                    <Select
                      value={selectedProject}
                      onChange={(e) => {
                        setSelectedProject((e.target as HTMLSelectElement).value);
                        setAttachedStage(null);
                      }}
                      options={[
                        { value: '', label: '（不指定）' },
                        ...(projects.data ?? []).map((p) => ({ value: String(p.id), label: p.name })),
                      ]}
                    />
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 pb-1.5 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={allowWrite}
                      onChange={(e) => setAllowWrite(e.target.checked)}
                      className="h-3.5 w-3.5 accent-accent"
                    />
                    允许落库生成产物
                  </label>
                  {aiBlocked ? (
                    <label className="flex cursor-pointer items-center gap-1.5 pb-1.5 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={allowOfflineTools}
                        onChange={(e) => setAllowOfflineTools(e.target.checked)}
                        className="h-3.5 w-3.5 accent-accent"
                      />
                      离线确定性工具路由
                    </label>
                  ) : null}
                </div>

                <div>
                  <Label hint="Ctrl/⌘ + Enter 发送">下达设计指令</Label>
                  <Textarea
                    rows={3}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void submitPrompt();
                    }}
                    placeholder="例：先帮我自动推进分区和体块，然后检查 24m 高度日照与可导出格式"
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[
                    '自动推进核心流程：场地、分区、体块与风格',
                    '这个项目现在缺什么？',
                    '读一下场地和任务书，算一版分区',
                    '算一下 24m 建筑冬至日照影长',
                  ].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setQuestion(q)}
                      className="rounded-full border border-line bg-surface-2/80 px-2.5 py-1 text-[11px] text-muted transition-colors hover:border-line-strong hover:bg-surface hover:text-ink"
                    >
                      {q}
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2.5">
                  <Button variant="primary" onClick={() => void submitPrompt()} disabled={!question.trim() || running}>
                    {running ? '执行中…' : '运行'}
                  </Button>
                  {aiBlocked ? (
                    <button
                      type="button"
                      onClick={() => openAuth('login')}
                      className="text-xs text-accent hover:underline"
                    >
                      {allowOfflineTools ? '当前使用本机确定性工具；登录/配 Key 解锁大模型 →' : '未连接大模型：去登录或配 Key →'}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </Card>

          {aiBlocked && !allowOfflineTools && ai ? (
            <Callout tone="warn" title="离线模式（未启用工具路由）">
              {ai.hint}。你也可以勾选上方的「离线确定性工具路由」，免 Key 直接调度本地 23 个确定性内核工具。
            </Callout>
          ) : null}
        </section>

        {/* 右栏：附属 10 阶段工作面板（点击顶部任意阶段或消息内按钮即在此展开，边对话边手调） */}
        {attachedStage && activeProjectId ? (
          <aside
            aria-label="附属阶段微调面板"
            className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2 px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="eyebrow">
                  ATTACHED STAGE {attachedMeta ? String(attachedMeta.index).padStart(2, '0') : ''}
                </div>
                <div className="truncate text-xs font-semibold text-ink">
                  附属阶段 · {attachedMeta?.label ?? attachedStage}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="切换附属阶段"
                  value={attachedStage}
                  onChange={(e) => setAttachedStage(e.target.value)}
                  className="h-7 rounded-md border border-line-strong bg-surface px-2 text-xs text-ink outline-none focus:border-accent"
                >
                  {STAGES.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.index}. {s.label}
                    </option>
                  ))}
                </select>
                <a
                  href={projectPath(activeProjectId, attachedStage)}
                  className="text-[11px] font-medium text-accent hover:underline"
                >
                  全屏 ↗
                </a>
                <button
                  type="button"
                  aria-label="关闭右侧附属面板"
                  onClick={() => setAttachedStage(null)}
                  className="rounded px-1.5 py-0.5 text-sm text-muted hover:bg-surface hover:text-ink"
                >
                  ×
                </button>
              </div>
            </div>
            <div className="max-h-[76vh] flex-1 overflow-auto p-3.5">
              {AttachedStageBody ? <AttachedStageBody projectId={activeProjectId} /> : null}
            </div>
          </aside>
        ) : null}
      </div>
      {dialog}
    </main>
  );
}
