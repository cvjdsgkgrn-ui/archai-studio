import { STAGES } from '@archai/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  consumePendingAgentHandoff,
  getNextStepPrompts,
} from '../lib/agent-stage-prompts.js';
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
import type { AgentStep, Attachment } from '../lib/types.js';
import { useLayoutShortcut } from '../lib/usePaneLayout.js';
import { Pane, SupportingPaneLayout } from '../components/AdaptiveLayout.js';
import { AgentStepRow, formatAgentTrace } from '../components/AgentTrace.js';
import { Button } from '../components/Button.js';
import { Callout } from '../components/Callout.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { useWorkspaceUi } from '../components/Notifications.js';
import { PageHead } from '../components/PageHead.js';
import { AgentArtifactCards } from './agent/AgentArtifactCards.js';
import { AgentAttachedStagePanel } from './agent/AgentAttachedStagePanel.js';
import { AgentComposer } from './agent/AgentComposer.js';
import { AgentSessionSidebar } from './agent/AgentSessionSidebar.js';
import { AgentStageBar } from './agent/AgentStageBar.js';
import { AgentToolsPanel } from './agent/AgentToolsPanel.js';

const TOOL_TO_STAGE: Record<string, string> = {
  get_site: 'site',
  save_brief: 'brief',
  list_cases: 'cases',
  save_case: 'cases',
  get_debate: 'debate',
  save_debate: 'debate',
  compute_zoning: 'zoning',
  save_zoning: 'zoning',
  compute_massing: 'massing',
  save_massing: 'massing',
  save_massing_form: 'massing',
  inspect_exports: 'massing',
  check_constraints: 'massing',
  compute_section: 'massing',
  compute_style: 'style',
  save_style: 'style',
  list_chain: 'chain',
  append_note: 'chain',
  list_assets: 'assets',
  save_asset: 'assets',
  get_deepen: 'deepen',
  save_deepen_check: 'deepen',
};

export function AgentView({ projectId }: { projectId: number | null }) {
  const qc = useQueryClient();
  const { notify, openAuth } = useWorkspaceUi();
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
  const [attachedStage, setAttachedStage] = useState<string | null>(null);
  const lastAttachedStageRef = useRef<string>('site');
  const [showToolsModal, setShowToolsModal] = useState(false);

  const selectAttachedStage = useCallback((next: string | null) => {
    if (next) lastAttachedStageRef.current = next;
    setAttachedStage(next);
  }, []);

  const toggleAttachedStage = useCallback(() => {
    setAttachedStage((cur) => (cur ? null : lastAttachedStageRef.current));
  }, []);

  useLayoutShortcut('.', toggleAttachedStage, Boolean(activeProjectId));

  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<AgentStep[]>([]);
  const [streamError, setStreamError] = useState<unknown>(null);
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!activeSessionId && sessions.data?.length) {
      setActiveSessionId(sessions.data[0]!.id);
    }
  }, [sessions.data, activeSessionId]);

  const ai = tools.data?.ai;
  const aiBlocked = ai ? !ai.ready || ai.provider === 'mock' : false;

  const invalidateProjectArtifacts = (pid: number | null) => {
    if (!pid) return;
    for (const key of [
      'overview',
      'site',
      'zonings',
      'massings',
      'chain',
      'cases',
      'debates',
      'styles',
      'assets',
      'attachments',
      'project',
      'deepen',
      'deepen-checklist',
      'deepen-history',
    ]) {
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

  const submitPrompt = async (
    promptOverride?: string,
    attachments: Attachment[] = [],
    stageOverride?: string | null,
  ) => {
    const baseText = (promptOverride ?? question).trim();
    const attachNote = attachments.length
      ? `[已上传项目附件：${attachments.map((a) => a.name).join('、')}]`
      : '';
    const clean = [baseText, attachNote].filter(Boolean).join('\n');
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
          attachmentIds: attachments.length ? attachments.map((a) => a.id) : undefined,
          allowWrite,
          allowOfflineTools: aiBlocked ? allowOfflineTools : false,
          stage: (stageOverride ?? attachedStage) ?? undefined,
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

  const submitPromptRef = useRef(submitPrompt);
  submitPromptRef.current = submitPrompt;

  // 承接来自 10 阶段全屏视图的「让 Agent 协助」交接：自动展开对应附属阶段并填入或立即执行指令。
  useEffect(() => {
    setSelectedProject(projectId ? String(projectId) : '');
    setActiveSessionId(null);
    const handoff = consumePendingAgentHandoff(projectId);
    if (handoff) {
      lastAttachedStageRef.current = handoff.stage;
      setAttachedStage(handoff.stage);
      if (handoff.prompt) {
        if (handoff.autoRun) {
          void submitPromptRef.current(handoff.prompt, [], handoff.stage);
        } else {
          setQuestion(handoff.prompt);
        }
      }
    } else {
      setAttachedStage(null);
    }
  }, [projectId]);

  const handleAbort = () => {
    abortRef.current?.abort();
    notify({ tone: 'warn', title: '已中止当前运行' });
  };

  const messages = sessionDetail.data?.messages ?? [];
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [messages.length, liveSteps.length, pendingUserText]);

  const conversationPane = (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <Pane
        role="primary"
        eyebrow="CONVERSATION"
        title={sessionDetail.data?.title || '新对话'}
        note={aiBlocked ? (allowOfflineTools ? '离线确定性工具路由' : '离线模式') : `已接入 ${ai?.model ?? ''}`}
        className="flex min-h-0 flex-1 flex-col"
        bodyClassName="flex min-h-0 flex-1 flex-col gap-3 p-4"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto pr-1">
          {messages.length === 0 && !pendingUserText ? (
            <div className="my-auto rounded-xl border border-dashed border-line bg-surface-2/70 px-5 py-9 text-center">
              <div className="text-[13px] font-semibold text-ink">一句话派活，轨迹全程可核对</div>
              <p className="mx-auto mt-1.5 max-w-md text-[12px] leading-relaxed text-muted">
                选好项目后直接发指令、输入 <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">/</code> 唤出建筑专业命令，或拖入图纸/任务书。生成完成后可在上方或卡片里点开任意附属阶段继续精调。
              </p>
            </div>
          ) : null}

          {messages.map((m, msgIndex) => {
            const touchedStages = Array.from(
              new Set(
                m.steps
                  .filter((s) => s.ok)
                  .map((s) => TOOL_TO_STAGE[s.tool])
                  .filter((key): key is string => Boolean(key)),
              ),
            );
            const isUser = m.role === 'user';
            const isLatestAssistant = !isUser && msgIndex === messages.length - 1;
            const nextSteps = isLatestAssistant ? getNextStepPrompts(touchedStages) : [];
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
                      <span className="num">
                        {m.rounds} 轮 · {m.steps.length} 工具
                      </span>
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
                <div className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-ink">
                  {m.content}
                </div>

                {!isUser && m.steps.length ? (
                  <AgentArtifactCards
                    steps={m.steps}
                    canOpenStage={Boolean(activeProjectId)}
                    onOpenStage={selectAttachedStage}
                  />
                ) : null}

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
                          onClick={() => selectAttachedStage(sKey)}
                          className="rounded-md border border-line-strong bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:border-accent hover:bg-accent hover:text-surface"
                        >
                          {st.index}. {st.label} ↗
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {nextSteps.length > 0 && !running ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10.5px] text-faint">建议下一步：</span>
                    {nextSteps.map((act) => (
                      <button
                        key={act.label}
                        type="button"
                        onClick={() => void submitPrompt(act.prompt)}
                        className="rounded-full border border-accent/35 bg-accent-soft/50 px-2.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:border-accent hover:bg-accent hover:text-surface"
                      >
                        ✦ {act.label}
                      </button>
                    ))}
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
              <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-ink">
                {pendingUserText}
              </div>
            </div>
          ) : null}

          {running ? (
            <div className="rounded-xl border border-line bg-surface p-3.5">
              <div className="mb-2 flex items-center justify-between text-xs text-muted">
                <span className="inline-flex items-center gap-2">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
                  正在调度工具链…
                </span>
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

        <AgentComposer
          question={question}
          onQuestionChange={setQuestion}
          running={running}
          onSubmit={(atts) => void submitPrompt(undefined, atts)}
          onQuickSend={(prompt) => void submitPrompt(prompt)}
          onAbort={handleAbort}
          selectedProject={selectedProject}
          onSelectProject={(val) => {
            setSelectedProject(val);
            setAttachedStage(null);
          }}
          projects={projects.data ?? []}
          activeProjectId={activeProjectId}
          attachedStage={attachedStage}
          onClearAttachedStage={() => setAttachedStage(null)}
          allowWrite={allowWrite}
          onToggleAllowWrite={setAllowWrite}
          aiBlocked={aiBlocked}
          allowOfflineTools={allowOfflineTools}
          onToggleAllowOfflineTools={setAllowOfflineTools}
          onOpenAuth={() => openAuth('login')}
          showQuickPrompts={messages.length === 0 && !pendingUserText}
        />
      </Pane>

      {aiBlocked && !allowOfflineTools && ai ? (
        <Callout tone="warn" title="离线模式（未启用工具路由）">
          {ai.hint}。你也可以勾选上方的「离线工具路由」，免 Key 直接调度本地确定性内核工具。
        </Callout>
      ) : null}
    </section>
  );

  return (
    <main className="mx-auto flex w-full max-w-[1360px] flex-1 flex-col gap-3.5 px-4 py-5 sm:px-6 sm:py-6 lg:h-[calc(100dvh-3.5rem)] lg:overflow-hidden">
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
                title="切换附属阶段面板（⌘.）"
                onClick={toggleAttachedStage}
              >
                {attachedStage ? '收起附属阶段面板' : '展开 10 阶段附属面板'}
              </Button>
            ) : null}
          </div>
        }
      />

      {activeProjectId ? (
        <AgentStageBar
          stageMap={overview.data?.stages}
          staleMap={overview.data?.stale}
          attachedStage={attachedStage}
          running={running}
          onSelectStage={selectAttachedStage}
          onQuickPrompt={(prompt) => void submitPrompt(prompt)}
        />
      ) : null}

      {showToolsModal ? <AgentToolsPanel data={tools.data} /> : null}

      {/* 主工作区布局：左侧 240px 会话列表 + 右侧可拖拽分屏工作区（上下边对齐） */}
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[240px_minmax(0,1fr)] lg:items-stretch">
        <AgentSessionSidebar
          sessions={sessions.data ?? []}
          activeSessionId={activeSessionId}
          creating={createSession.isPending}
          onNewSession={() => void handleNewSession()}
          onSelectSession={setActiveSessionId}
          onTogglePin={(id, nextPinned) => updateSession.mutate({ id, patch: { pinned: nextPinned } })}
          onDeleteSession={async (id) => {
            await deleteSession.mutateAsync(id);
            if (activeSessionId === id) setActiveSessionId(null);
          }}
        />

        {attachedStage && activeProjectId ? (
          <SupportingPaneLayout
            primary={conversationPane}
            supporting={
              <AgentAttachedStagePanel
                projectId={activeProjectId}
                attachedStage={attachedStage}
                running={running}
                onSelectStage={selectAttachedStage}
                onAskAgent={(prompt) => void submitPrompt(prompt)}
              />
            }
            supportingTitle="附属阶段面板"
            storageKey="agent-attached-stage"
            defaultSupportingWidth={480}
            minSupportingWidth={360}
            maxSupportingWidth={760}
            hideToggle
            className="flex min-h-0 flex-col"
          />
        ) : (
          conversationPane
        )}
      </div>
    </main>
  );
}
