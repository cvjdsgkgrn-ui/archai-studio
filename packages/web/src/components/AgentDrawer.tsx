// 独立右侧浮动 Agent 弹窗（⌘J / Ctrl+J，Esc 收起）：
// 与工作台彻底解耦：默认只读隔离不写库、按实际写入工具精确刷新缓存、展开时隔离后台工作台快捷键。
import { STAGES } from '@archai/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getNextStepPrompts,
  setAgentDrawerOpenState,
  subscribeAgentClose,
  subscribeAgentOpen,
  subscribeAgentToggle,
} from '../lib/agent-stage-prompts.js';
import { streamAgent } from '../lib/api.js';
import { closeMemoDrawer } from '../lib/memo-drawer.js';
import {
  useAgentSession,
  useAgentSessions,
  useAgentTools,
  useAppendChain,
  useCreateAgentSession,
  useProjects,
} from '../lib/queries.js';
import { navigate } from '../lib/router.js';
import { getSpatialSync, subscribeSpatialSync, type SpatialCardinalDir, type SpatialSyncState } from '../lib/spatial-sync.js';
import type { AgentStep, Attachment } from '../lib/types.js';
import { isSpatialStage } from '../lib/workspace-drawer.js';
import { AgentArtifactCards } from '../views/agent/AgentArtifactCards.js';
import { AgentComposer } from '../views/agent/AgentComposer.js';
import { AgentStepRow, formatAgentTrace } from './AgentTrace.js';
import { Button } from './Button.js';
import { ErrorNote } from './ErrorNote.js';
import { IconClose, IconShieldCheck, IconShieldLock, IconSparkles } from './Icons.js';
import { useWorkspaceUi } from './Notifications.js';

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

/** 只有实际写库成功的工具才会触发对应工作台缓存刷新，彻底避免只读提问干扰工作台草稿。 */
const WRITE_TOOL_QUERY_KEYS: Record<string, string[]> = {
  save_brief: ['project', 'site'],
  save_case: ['cases'],
  save_debate: ['debates'],
  save_zoning: ['zonings'],
  save_massing: ['massings'],
  save_massing_form: ['massings'],
  save_style: ['styles'],
  append_note: ['chain'],
  save_asset: ['assets', 'attachments'],
  save_deepen_check: ['deepen', 'deepen-checklist', 'deepen-history'],
};

export function AgentDrawer({
  projectId,
  stage,
}: {
  projectId: number | null;
  stage?: string;
}) {
  const qc = useQueryClient();
  const { notify, openAuth } = useWorkspaceUi();
  const tools = useAgentTools();
  const projects = useProjects();
  const [pickedProject, setPickedProject] = useState<string>(projectId ? String(projectId) : '');
  const activeProjectId = projectId ?? (pickedProject ? Number(pickedProject) : null);

  const sessions = useAgentSessions(activeProjectId);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const sessionDetail = useAgentSession(activeSessionId);
  const createSession = useCreateAgentSession();
  const appendChain = useAppendChain(activeProjectId);

  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [spatialFocus, setSpatialFocus] = useState<SpatialSyncState | null>(() =>
    projectId ? getSpatialSync(projectId) : null,
  );
  // 默认只读隔离模式：不主动改动工作台数据，需设计师显式开启「允许写入」才允许落库。
  const [allowWrite, setAllowWrite] = useState(false);
  const [allowOfflineTools, setAllowOfflineTools] = useState(true);
  const [writeHintNotice, setWriteHintNotice] = useState<string | null>(null);
  const [lastSyncSummary, setLastSyncSummary] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<AgentStep[]>([]);
  const [streamError, setStreamError] = useState<unknown>(null);
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const stageMeta = useMemo(
    () => (stage ? STAGES.find((s) => s.key === stage) ?? null : null),
    [stage],
  );

  // 广播开关状态，展开时自动收起备忘录抽屉避免右侧浮层互相遮挡。
  useEffect(() => {
    setAgentDrawerOpenState(open);
    if (open) closeMemoDrawer();
    return () => setAgentDrawerOpenState(false);
  }, [open]);

  // 订阅当前项目的空间联动焦点（楼层 / 立面朝向 / 选中体块 / 实时剖切标高）
  useEffect(() => {
    if (!activeProjectId) {
      setSpatialFocus(null);
      return;
    }
    setSpatialFocus(getSpatialSync(activeProjectId));
    return subscribeSpatialSync(activeProjectId, setSpatialFocus);
  }, [activeProjectId]);

  // 切换项目时同步上下文并重置会话与流状态
  useEffect(() => {
    setPickedProject(projectId ? String(projectId) : '');
    setActiveSessionId(null);
    setLiveSteps([]);
    setStreamError(null);
    setPendingUserText(null);
    setWriteHintNotice(null);
    setLastSyncSummary(null);
  }, [projectId]);

  useEffect(() => {
    if (!activeSessionId && sessions.data?.length) {
      setActiveSessionId(sessions.data[0]!.id);
    }
  }, [sessions.data, activeSessionId]);

  const ai = tools.data?.ai;
  const aiBlocked = ai ? !ai.ready || ai.provider === 'mock' : false;

  const invalidateAffectedQueries = (pid: number | null, writtenTools: Set<string>) => {
    if (!pid || writtenTools.size === 0) return;
    const keys = new Set<string>(['overview']);
    const stageLabels = new Set<string>();
    for (const tool of writtenTools) {
      for (const key of WRITE_TOOL_QUERY_KEYS[tool] ?? []) {
        keys.add(key);
      }
      const stageKey = TOOL_TO_STAGE[tool];
      const label = stageKey ? STAGES.find((s) => s.key === stageKey)?.label : null;
      if (label) stageLabels.add(label);
    }
    for (const key of keys) {
      void qc.invalidateQueries({ queryKey: [key, pid] });
    }
    if (stageLabels.size > 0) {
      setLastSyncSummary(`已同步工作台：${Array.from(stageLabels).join('、')}`);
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
    setWriteHintNotice(null);

    const ac = new AbortController();
    abortRef.current = ac;
    const writtenTools = new Set<string>();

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
          stage: (stageOverride ?? stage) ?? undefined,
          history,
        },
        (evt) => {
          if (evt.type === 'step') {
            setLiveSteps((prev) => [...prev, evt.step]);
            if (evt.step.ok && WRITE_TOOL_QUERY_KEYS[evt.step.tool]) {
              writtenTools.add(evt.step.tool);
            }
          } else if (evt.type === 'error') {
            setStreamError(new Error(evt.error));
          }
        },
        ac.signal,
      );

      if (!promptOverride) setQuestion('');
      void qc.invalidateQueries({ queryKey: ['agentSessions'] });
      if (sid) void qc.invalidateQueries({ queryKey: ['agentSession', sid] });
      if (allowWrite && writtenTools.size > 0) {
        invalidateAffectedQueries(activeProjectId, writtenTools);
      }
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
  const allowWriteRef = useRef(allowWrite);
  allowWriteRef.current = allowWrite;

  // 订阅独立弹窗开关与互斥关闭（同步关闭备忘录抽屉，避免单帧重叠）
  useEffect(
    () =>
      subscribeAgentToggle(() =>
        setOpen((v) => {
          const next = !v;
          if (next) closeMemoDrawer();
          return next;
        }),
      ),
    [],
  );
  useEffect(() => subscribeAgentClose(() => setOpen(false)), []);

  // 订阅工作台上下文直连（如 3D 体块检查器一键带选中体块参数唤起 Agent）
  useEffect(() => {
    return subscribeAgentOpen(({ prompt, autoRun, requiresWrite }) => {
      closeMemoDrawer();
      setOpen(true);
      if (requiresWrite && !allowWriteRef.current) {
        setWriteHintNotice('当前处于只读隔离模式，若需 Agent 直接写回工作台请开启上方「允许写入」。');
      } else {
        setWriteHintNotice(null);
      }
      if (autoRun) {
        void submitPromptRef.current(prompt);
      } else {
        setQuestion(prompt);
      }
    });
  }, []);

  // ⌘J / Ctrl+J 切换弹窗，Esc 收起弹窗并阻止向工作台泄漏
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setOpen((v) => {
          const next = !v;
          if (next) closeMemoDrawer();
          return next;
        });
      } else if (e.key === 'Escape' && open && !e.defaultPrevented) {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const messages = sessionDetail.data?.messages ?? [];

  useEffect(() => {
    if (!open) return;
    scrollEndRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [open, messages.length, liveSteps.length, pendingUserText]);

  const dirLabelMap: Record<SpatialCardinalDir, string> = {
    south: '南立面',
    north: '北立面',
    east: '东立面',
    west: '西立面',
  };
  const showSpatialFocus = Boolean(
    activeProjectId &&
      stage &&
      isSpatialStage(stage) &&
      spatialFocus &&
      (spatialFocus.activeFloor > 1 ||
        spatialFocus.elevationDir !== 'south' ||
        spatialFocus.selectedBlockId ||
        spatialFocus.liveCutOffsetM !== null),
  );
  const spatialFocusParts = showSpatialFocus && spatialFocus
    ? [
        `${spatialFocus.activeFloor}F`,
        dirLabelMap[spatialFocus.elevationDir],
        ...(spatialFocus.liveCutOffsetM !== null ? [`剖切 +${spatialFocus.liveCutOffsetM.toFixed(1)}m`] : []),
        ...(spatialFocus.selectedBlockId ? [`体块 ${spatialFocus.selectedBlockId}`] : []),
      ]
    : [];

  if (!open) return null;

  return (
    <aside
      aria-label="Agent 侧边弹窗"
      className="fixed bottom-4 right-4 top-16 z-40 flex w-[min(460px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface text-ink shadow-float sm:right-5"
    >
      {/* 弹窗顶栏：阶段上下文 + 新对话 + 收起 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/60 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <IconSparkles size={13} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-semibold tracking-tight text-ink">Agent 助手</span>
              {stageMeta ? (
                <span className="rounded-md border border-accent/30 bg-accent-soft/70 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                  {stageMeta.index}. {stageMeta.label}
                </span>
              ) : null}
            </div>
            <div className="truncate text-[10.5px] text-muted">
              {aiBlocked
                ? allowOfflineTools
                  ? '离线确定性工具路由 · 独立隔离层'
                  : '离线模式'
                : `已接入 ${ai?.model ?? '模型'}`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void handleNewSession()}
            disabled={createSession.isPending || running}
            title="新建一段对话"
          >
            + 新对话
          </Button>
          <button
            type="button"
            aria-label="收起助手"
            title="收起（Esc 或 ⌘J）"
            onClick={() => setOpen(false)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface hover:text-ink"
          >
            <IconClose size={14} />
          </button>
        </div>
      </div>

      {/* 工作台隔离状态栏：默认只读不写库，显式切换才授权同步工作台 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 bg-surface px-3.5 py-1.5 text-[10.5px]">
        <div className="flex items-center gap-1.5 text-muted">
          {allowWrite ? (
            <IconShieldCheck size={13} className="text-warning" />
          ) : (
            <IconShieldLock size={13} className="text-success" />
          )}
          <span className={allowWrite ? 'font-medium text-warning' : 'font-medium text-success'}>
            {allowWrite ? '已授权写入工作台' : '只读隔离模式'}
          </span>
          <span className="hidden text-faint sm:inline">
            {allowWrite ? '· 写操作将精确同步对应阶段' : '· 不改动主画布与草稿'}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={allowWrite}
          aria-label="切换工作台写入权限"
          onClick={() => {
            setAllowWrite((v) => !v);
            setWriteHintNotice(null);
          }}
          className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
            allowWrite
              ? 'border-warning/40 bg-warning-soft text-warning hover:border-warning'
              : 'border-line bg-surface-2 text-muted hover:border-line-strong hover:text-ink'
          }`}
        >
          {allowWrite ? '切回只读隔离' : '允许写入'}
        </button>
      </div>

      {showSpatialFocus && spatialFocusParts.length > 0 ? (
        <div className="flex items-center justify-between gap-2 border-b border-line/70 bg-surface-2/50 px-3.5 py-1.5 text-[10.5px]">
          <span className="truncate text-muted">
            联动焦点：<span className="font-medium text-ink">{spatialFocusParts.join(' · ')}</span>
          </span>
          <button
            type="button"
            onClick={() =>
              setQuestion(
                `结合当前画布焦点（${spatialFocusParts.join('，')}），分析空间组织、采光视线与需要调整的细节。`,
              )
            }
            className="shrink-0 rounded-md border border-accent/35 bg-accent-soft/60 px-2 py-0.5 text-[10.5px] font-medium text-accent transition-colors hover:border-accent hover:bg-accent hover:text-surface"
          >
            带焦点提问
          </button>
        </div>
      ) : null}

      {writeHintNotice ? (
        <div className="border-b border-warning/30 bg-warning-soft/70 px-3.5 py-1.5 text-[10.5px] text-warning">
          {writeHintNotice}
        </div>
      ) : null}

      {lastSyncSummary ? (
        <div className="flex items-center justify-between border-b border-success/25 bg-success-soft/60 px-3.5 py-1 text-[10.5px] text-success">
          <span>{lastSyncSummary}</span>
          <button
            type="button"
            onClick={() => setLastSyncSummary(null)}
            className="text-[10px] opacity-75 hover:opacity-100"
          >
            知道了
          </button>
        </div>
      ) : null}

      {/* 会话选择条（仅在已有多个历史会话时显示） */}
      {(sessions.data?.length ?? 0) > 1 ? (
        <div className="flex items-center gap-2 border-b border-line/70 bg-surface px-3.5 py-1.5">
          <span className="shrink-0 text-[10.5px] text-faint">历史会话</span>
          <select
            aria-label="切换 Agent 会话"
            value={activeSessionId ? String(activeSessionId) : ''}
            onChange={(e) => setActiveSessionId(e.target.value ? Number(e.target.value) : null)}
            className="h-7 min-w-0 flex-1 truncate rounded-md border border-line bg-surface-2 px-2 text-[11px] text-ink outline-none focus:border-accent"
          >
            {sessions.data?.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.title || `会话 #${s.id}`}（{s.message_count ?? 0} 条）
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {/* 对话消息流 */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3.5">
        {messages.length === 0 && !pendingUserText ? (
          <div className="my-auto rounded-xl border border-dashed border-line bg-surface-2/60 px-4 py-7 text-center">
            <div className="text-[12.5px] font-semibold text-ink">
              随时在侧边唤起 Agent 协同
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
              弹窗浮于工作台右侧，不干扰主画布。输入{' '}
              <code className="rounded bg-surface px-1 py-0.5 font-mono text-[10.5px] text-ink">
                /
              </code>{' '}
              唤出建筑专业指令，或直接拖入图纸/PDF 解析。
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
              className={`min-w-0 rounded-xl border p-3 ${
                isUser
                  ? 'ml-auto w-full max-w-[88%] border-line-strong bg-surface-2'
                  : 'w-full border-line bg-surface shadow-[0_1px_2px_rgba(28,27,24,0.03)]'
              }`}
            >
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-faint">
                <span className="flex items-center gap-1.5 font-semibold text-ink">
                  <span
                    aria-hidden="true"
                    className={`inline-block h-1.5 w-1.5 rounded-full ${isUser ? 'bg-muted' : 'bg-accent'}`}
                  />
                  {isUser ? '设计师' : `Agent · ${m.model || 'assistant'}`}
                </span>
                {!isUser ? (
                  <div className="flex items-center gap-1.5">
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
                      className="rounded px-1 py-0.5 text-muted hover:bg-surface-2 hover:text-ink"
                    >
                      复制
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
                        className="rounded px-1 py-0.5 font-medium text-accent hover:bg-accent-soft/70"
                      >
                        存思维链
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-ink">
                {m.content}
              </div>

              {!isUser && m.steps.length ? (
                <AgentArtifactCards
                  steps={m.steps}
                  canOpenStage={Boolean(activeProjectId)}
                  onOpenStage={(targetStage) => {
                    if (activeProjectId) {
                      navigate({ name: 'project', projectId: activeProjectId, stage: targetStage });
                    }
                  }}
                />
              ) : null}

              {!isUser && activeProjectId && touchedStages.length ? (
                <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-line/70 pt-2">
                  <span className="text-[10px] text-muted">直达阶段：</span>
                  {touchedStages.map((sKey) => {
                    const st = STAGES.find((x) => x.key === sKey);
                    if (!st) return null;
                    return (
                      <button
                        key={sKey}
                        type="button"
                        onClick={() =>
                          navigate({ name: 'project', projectId: activeProjectId, stage: sKey })
                        }
                        className="rounded-md border border-line-strong bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-medium text-ink transition-colors hover:border-accent hover:bg-accent hover:text-surface"
                      >
                        {st.index}. {st.label} ↗
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {nextSteps.length > 0 && !running ? (
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <span className="text-[10px] text-faint">建议下一步：</span>
                  {nextSteps.map((act) => (
                    <button
                      key={act.label}
                      type="button"
                      onClick={() => void submitPrompt(act.prompt)}
                      className="rounded-full border border-accent/35 bg-accent-soft/50 px-2 py-0.5 text-[10.5px] font-medium text-accent transition-colors hover:border-accent hover:bg-accent hover:text-surface"
                    >
                      ✦ {act.label}
                    </button>
                  ))}
                </div>
              ) : null}

              {!isUser && m.steps.length ? (
                <ul className="mt-2 rounded-lg border border-line bg-surface-2/50">
                  {m.steps.map((s, idx) => (
                    <AgentStepRow key={`${m.id}-${s.round}-${idx}`} step={s} />
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}

        {pendingUserText ? (
          <div className="ml-auto w-full max-w-[88%] rounded-xl border border-line-strong bg-surface-2 p-3">
            <div className="mb-1 text-[10px] font-semibold text-ink">设计师</div>
            <div className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-ink">
              {pendingUserText}
            </div>
          </div>
        ) : null}

        {running ? (
          <div className="rounded-xl border border-line bg-surface p-3">
            <div className="mb-1.5 flex items-center gap-2 text-[11.5px] text-muted">
              <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
              <span>正在调度工具链…</span>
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

        {streamError ? <ErrorNote error={streamError} /> : null}
        <div ref={scrollEndRef} />
      </div>

      {/* 底部输入区 */}
      <div className="border-t border-line bg-surface px-3 pb-3 pt-1">
        <AgentComposer
          question={question}
          onQuestionChange={setQuestion}
          running={running}
          onSubmit={(atts) => void submitPrompt(undefined, atts)}
          onQuickSend={(prompt) => void submitPrompt(prompt)}
          onAbort={() => {
            abortRef.current?.abort();
            notify({ tone: 'warn', title: '已中止当前运行' });
          }}
          selectedProject={activeProjectId ? String(activeProjectId) : ''}
          onSelectProject={(val) => {
            setPickedProject(val);
            setActiveSessionId(null);
          }}
          projects={projects.data ?? []}
          activeProjectId={activeProjectId}
          attachedStage={stage ?? null}
          allowWrite={allowWrite}
          onToggleAllowWrite={setAllowWrite}
          aiBlocked={aiBlocked}
          allowOfflineTools={allowOfflineTools}
          onToggleAllowOfflineTools={setAllowOfflineTools}
          onOpenAuth={() => openAuth('login')}
          showQuickPrompts={messages.length === 0 && !pendingUserText}
          hideProjectSelect={projectId !== null}
        />
      </div>
    </aside>
  );
}
