import { useMemo, useState } from 'react';
import { Pane, SupportingPaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import {
  useCases,
  useCreateDebate,
  useDebates,
  useDeleteDebate,
  usePostDebateMessage,
  useProject,
  useSite,
  useUpdateDebate,
} from '../../lib/queries.js';
import type { Debate, DebateRoleSpec } from '../../lib/types.js';
import {
  BOT_AVATARS,
  BOT_COLORS,
  BotAvatar,
  pickRandomBotName,
  resolveRoleAppearance,
} from './debate/BotAvatar.js';
import {
  buildProjectDebateTopics,
  DEFAULT_ROLES,
  normalizeRoleWeight,
} from './debate/debate-helpers.js';
import { RoleRosterPanel } from './debate/RoleRosterPanel.js';
import { DebateChatPanel } from './debate/DebateChatPanel.js';
import { DecisionLockPanel } from './debate/DecisionLockPanel.js';

const STANCE_LABEL: Record<string, string> = {
  support: '支持',
  oppose: '反对',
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

type RoomTab = 'group' | 'private' | 'matrix';

/**
 * 阶段 04 · 建筑方案评审室（三区工作台布局）：
 * - 左侧议题栏：快速切换历史辩论与「+ 新建辩论」
 * - 中央主舞台：在「多角色群聊 / 通用顾问私聊（中立）/ 评审矩阵」或「新建辩论画布」间无缝切换
 * - 右侧检查器：常驻参会评委席（点选即 @ 提问）+ 设计决策单（边聊边拍板，一键同步阶段 5 分区）
 */
export function DebateStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const project = useProject(projectId);
  const site = useSite(projectId);
  const casesQuery = useCases(projectId);
  const debates = useDebates(projectId);
  const create = useCreateDebate(projectId);
  const postMessage = usePostDebateMessage(projectId);
  const updateDebate = useUpdateDebate(projectId);
  const remove = useDeleteDebate(projectId);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [composing, setComposing] = useState(false);
  const [roomTab, setRoomTab] = useState<RoomTab>('matrix');
  const [targetRoleId, setTargetRoleId] = useState('');
  const [editingActiveRoleId, setEditingActiveRoleId] = useState<string | null>(null);
  const [roleDraftName, setRoleDraftName] = useState('');
  const [roleDraftColor, setRoleDraftColor] = useState('');
  const [roleDraftAvatar, setRoleDraftAvatar] = useState('');

  // 新建辩论表单状态
  const [mode, setMode] = useState<'single' | 'ab'>('single');
  const [direction, setDirection] = useState('');
  const [optionA, setOptionA] = useState('');
  const [optionB, setOptionB] = useState('');
  const [roles, setRoles] = useState<DebateRoleSpec[]>(() => DEFAULT_ROLES.map((r) => ({ ...r })));
  const [selectedCaseIds, setSelectedCaseIds] = useState<number[]>([]);
  const { askConfirm, dialog } = useConfirmDialog();

  const casesList = casesQuery.data ?? [];
  const debateList = debates.data ?? [];
  const suggestedTopics = useMemo(
    () => buildProjectDebateTopics(project.data, site.data, casesList),
    [project.data, site.data, casesList],
  );

  // 当前激活的辩论：未在新建模式时自动选中用户点击项或最新一条
  const activeDebate: Debate | null = useMemo(() => {
    if (composing || debateList.length === 0) return null;
    if (selectedId !== null) {
      const found = debateList.find((d) => d.id === selectedId);
      if (found) return found;
    }
    return debateList[0] ?? null;
  }, [composing, debateList, selectedId]);

  const siteData = (project.data?.site_data ?? {}) as Record<string, unknown>;
  const lockedDecisionCount = Array.isArray(siteData.debateDecisions)
    ? siteData.debateDecisions.length
    : 0;

  const isDefaultRoles =
    roles.length === DEFAULT_ROLES.length &&
    roles.every(
      (r, idx) =>
        r.id === DEFAULT_ROLES[idx]?.id &&
        r.name === DEFAULT_ROLES[idx]?.name &&
        r.weight === DEFAULT_ROLES[idx]?.weight &&
        r.color === DEFAULT_ROLES[idx]?.color &&
        r.avatar === DEFAULT_ROLES[idx]?.avatar &&
        !r.custom,
    );

  const canSubmit =
    mode === 'ab'
      ? Boolean(optionA.trim() && optionB.trim())
      : Boolean(direction.trim());

  const toggleCaseId = (id: number) => {
    setSelectedCaseIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, 8),
    );
  };

  const submit = () => {
    if (!canSubmit) return;
    const cleanDir =
      direction.trim() ||
      (mode === 'ab' ? `${optionA.trim()} vs ${optionB.trim()}` : '');
    const payload: Parameters<typeof create.mutate>[0] = { direction: cleanDir };
    if (mode === 'ab') {
      payload.mode = 'ab';
      payload.optionA = optionA.trim();
      payload.optionB = optionB.trim();
    }
    if (selectedCaseIds.length > 0) payload.case_ids = selectedCaseIds;
    if (!isDefaultRoles) payload.roles = roles;

    create.mutate(payload, {
      onSuccess: (created) => {
        setDirection('');
        setOptionA('');
        setOptionB('');
        setComposing(false);
        if (created?.id) setSelectedId(created.id);
        setRoomTab('group');
        notify({ tone: 'ok', title: mode === 'ab' ? '已发起 A/B 多角色辩论' : '已发起多角色辩论' });
      },
    });
  };

  const askAgentTopics = () => {
    openAgentDrawerWithPrompt(
      '基于当前场地红线、任务书与已录案例，提炼 2 个最值得开展多维辩论的核心空间策略分歧，并分别给出推演假设',
      { autoRun: true },
    );
  };

  const handleCopy = async (d: Debate) => {
    const lines: string[] = [d.direction];
    if (d.mode === 'ab') {
      lines.push(`方案 A：${d.optionA ?? ''}`);
      lines.push(`方案 B：${d.optionB ?? ''}`);
    }
    for (const r of d.rounds) {
      const w = normalizeRoleWeight(r.weight);
      lines.push(
        `【${r.roleName ? `${r.roleName} · ` : ''}${r.dimension}｜${STANCE_LABEL[r.stance] ?? r.stance} · 权重 ${w.score}/5】`,
      );
      lines.push(`支持：${r.pro}`);
      lines.push(`反对：${r.con}`);
    }
    lines.push('', `结论：${d.resolution}`);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      notify({ tone: 'ok', title: '已复制辩论内容' });
    } catch {
      // 剪贴板不可用时静默失败
    }
  };

  const handleDelete = async (d: Debate) => {
    const ok = await askConfirm({
      title: '删除辩论',
      message: `删除辩论「${d.direction || '未命名方向'}」？`,
      confirmLabel: '删除',
    });
    if (ok) {
      remove.mutate(d.id, {
        onSuccess: () => {
          if (selectedId === d.id) setSelectedId(null);
          notify({ tone: 'ok', title: '已删除辩论' });
        },
      });
    }
  };

  // ── 左侧议题栏 + 中央主舞台 ──
  const primaryStudio = (
    <div className="grid min-w-0 gap-3 lg:grid-cols-[224px_minmax(0,1fr)] lg:items-start">
      {/* 左侧议题会话栏 */}
      <aside className="grid gap-2 rounded-xl border border-line bg-surface p-2.5 shadow-card">
        <div className="flex items-center justify-between px-1">
          <span className="eyebrow">辩论议题（{debateList.length}）</span>
          <Button
            size="sm"
            variant={composing || !activeDebate ? 'primary' : 'secondary'}
            onClick={() => setComposing(true)}
          >
            + 新建
          </Button>
        </div>

        {debates.isPending ? (
          <p className="py-6 text-center text-xs text-faint">读取中…</p>
        ) : debateList.length === 0 ? (
          <p className="rounded-lg bg-surface-2/60 px-2.5 py-4 text-center text-[11px] leading-relaxed text-muted">
            暂无议题，在右侧画布发起第一场多角色评审。
          </p>
        ) : (
          <div className="grid max-h-[540px] gap-1.5 overflow-y-auto pr-0.5">
            {debateList.map((d) => {
              const selected = !composing && activeDebate?.id === d.id;
              const chatCount = (d.groupMessages?.length ?? 0) + (d.privateMessages?.length ?? 0);
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setComposing(false);
                    setSelectedId(d.id);
                    setTargetRoleId('');
                  }}
                  className={`grid gap-1 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    selected
                      ? 'border-accent/50 bg-accent-soft/50 text-ink'
                      : 'border-transparent bg-surface-2/40 text-muted hover:border-line hover:bg-surface-2 hover:text-ink'
                  }`}
                >
                  <div className="line-clamp-2 text-xs font-medium leading-snug text-ink">
                    {d.direction || '（未命名方向）'}
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[10px]">
                    <span className="rounded bg-surface px-1.5 py-0.5 text-muted">
                      {d.mode === 'ab' ? 'A·B 对决' : '单向'}
                    </span>
                    {d.decision?.locked ? (
                      <span className="rounded bg-success-soft px-1.5 py-0.5 font-medium text-success">
                        ✓ 已锁
                      </span>
                    ) : null}
                    <span className="num ml-auto text-faint">
                      {d.rounds.length}角 · {chatCount}言
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* 中央主舞台：新建画布 或 活跃评审室 */}
      {!activeDebate ? (
        <Pane
          role="primary"
          eyebrow="发起新辩论"
          title="配置议题、论据与参会评委席"
          note="承接前序场地、任务书与案例；发起后可自由切换多角色群聊与中立通用顾问私聊"
          actions={
            debateList.length > 0 ? (
              <Button size="sm" variant="ghost" onClick={() => setComposing(false)}>
                返回当前辩论
              </Button>
            ) : null
          }
          bodyClassName="grid gap-4 p-4"
        >
          {/* 模式切换 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-line bg-surface-2/60 p-0.5">
              <button
                type="button"
                onClick={() => setMode('single')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  mode === 'single' ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'
                }`}
              >
                单方向深挖
              </button>
              <button
                type="button"
                onClick={() => setMode('ab')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  mode === 'ab' ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'
                }`}
              >
                A / B 双方案对决
              </button>
            </div>
            <span className="text-[11px] text-faint">
              按 Enter 可直接发起评审
            </span>
          </div>

          {/* 议题输入 */}
          {mode === 'single' ? (
            <div className="flex gap-2">
              <Input
                aria-label="辩论方向"
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submit();
                }}
                placeholder="输入你想检验的核心空间策略，例：以中心中庭组织公共流线"
                maxLength={300}
              />
              <Button variant="primary" onClick={submit} disabled={!canSubmit || create.isPending}>
                {create.isPending ? '发起中…' : '发起辩论'}
              </Button>
            </div>
          ) : (
            <div className="grid gap-2.5">
              <Input
                aria-label="辩论方向"
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                placeholder="对决总议题（可留空，自动按 A vs B 命名）"
                maxLength={300}
              />
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="grid gap-1 rounded-xl border border-line bg-surface-2/40 p-2.5">
                  <span className="eyebrow text-accent">方案 A</span>
                  <Input
                    aria-label="方案 A"
                    value={optionA}
                    onChange={(e) => setOptionA(e.target.value)}
                    placeholder="如：保留主体做集中大中庭 + 首层全开放"
                    maxLength={240}
                  />
                </div>
                <div className="grid gap-1 rounded-xl border border-line bg-surface-2/40 p-2.5">
                  <span className="eyebrow text-accent">方案 B</span>
                  <Input
                    aria-label="方案 B"
                    value={optionB}
                    onChange={(e) => setOptionB(e.target.value)}
                    placeholder="如：拆分为散点院落组团 + 二层连廊串联"
                    maxLength={240}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button variant="primary" onClick={submit} disabled={!canSubmit || create.isPending}>
                  {create.isPending ? '发起中…' : '发起 A/B 对决'}
                </Button>
              </div>
            </div>
          )}

          {/* 项目承接建议议题卡片 */}
          <div className="grid gap-1.5">
            <span className="eyebrow">一键套用议题（承接场地 / 任务书 / 案例）</span>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {suggestedTopics.map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => {
                    setMode(topic.mode);
                    setDirection(topic.direction);
                    setOptionA(topic.optionA ?? '');
                    setOptionB(topic.optionB ?? '');
                  }}
                  className="flex items-start justify-between gap-2 rounded-lg border border-line bg-surface-2/40 px-3 py-2 text-left transition-colors hover:border-accent/50 hover:bg-surface"
                >
                  <span className="text-xs leading-snug text-ink">{topic.label}</span>
                  <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10px] text-faint">
                    {topic.sourceTag}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 阶段 3 案例论据多选 */}
          {casesList.length > 0 ? (
            <div className="grid gap-1.5">
              <span className="eyebrow">
                挂载案例论据（{selectedCaseIds.length > 0 ? `已选 ${selectedCaseIds.length} 个` : '不选则默认带入近期案例'}）
              </span>
              <div className="flex flex-wrap gap-1.5">
                {casesList.slice(0, 8).map((c) => {
                  const picked = selectedCaseIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleCaseId(c.id)}
                      className={`max-w-[220px] truncate rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                        picked
                          ? 'border-accent bg-accent-soft font-medium text-accent-strong'
                          : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink'
                      }`}
                      title={c.title}
                    >
                      {picked ? '✓ ' : '+ '}
                      {c.title}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* 参会评委与自定义角色配置 */}
          <RoleRosterPanel roles={roles} onChange={setRoles} />
          {create.error ? <ErrorNote error={create.error} /> : null}
        </Pane>
      ) : (
        <div className="grid min-w-0 gap-3">
          {/* 活跃评审室顶栏 */}
          <div className="grid gap-3 rounded-xl border border-line bg-surface p-4 shadow-card">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="eyebrow">
                    {activeDebate.mode === 'ab' ? 'A/B 方案对决室' : '多角色评审室'}
                  </span>
                  <span className="text-[10.5px] text-faint">
                    · {new Date(activeDebate.created_at).toLocaleString('zh-CN')}
                  </span>
                </div>
                <h2 className="mt-0.5 text-sm font-semibold text-ink">
                  {activeDebate.direction || '（未命名方向）'}
                </h2>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    openAgentDrawerWithPrompt(
                      `请采纳辩论「${activeDebate.direction || '设计方向'}」的收敛结论（${activeDebate.resolution}），将其记入思维链，并据此调整或生成一版贴合红线的平面分区与三维体块`,
                      { autoRun: true },
                    )
                  }
                >
                  让 Agent 落到方案 →
                </Button>
                <Button size="sm" variant="ghost" onClick={() => handleCopy(activeDebate)}>
                  复制
                </Button>
                <Button size="sm" variant="danger" onClick={() => handleDelete(activeDebate)}>
                  删除
                </Button>
              </div>
            </div>

            {activeDebate.mode === 'ab' && (activeDebate.optionA || activeDebate.optionB) ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-xs">
                  <span className="eyebrow text-accent">方案 A</span>
                  <p className="mt-0.5 text-ink">{activeDebate.optionA}</p>
                </div>
                <div className="rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-xs">
                  <span className="eyebrow text-accent">方案 B</span>
                  <p className="mt-0.5 text-ink">{activeDebate.optionB}</p>
                </div>
              </div>
            ) : null}

            {/* 顶层三标签切换：多角色群聊 | 通用顾问私聊 | 评审矩阵 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              <div className="inline-flex rounded-lg border border-line bg-surface-2/60 p-0.5">
                <button
                  type="button"
                  onClick={() => setRoomTab('group')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    roomTab === 'group' ? 'bg-accent text-surface shadow-xs' : 'text-muted hover:text-ink'
                  }`}
                >
                  多角色群聊（{activeDebate.groupMessages?.length ?? 0}）
                </button>
                <button
                  type="button"
                  onClick={() => setRoomTab('private')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    roomTab === 'private' ? 'bg-ink text-surface shadow-xs' : 'text-muted hover:text-ink'
                  }`}
                >
                  通用顾问私聊（{activeDebate.privateMessages?.length ?? 0}）
                </button>
                <button
                  type="button"
                  onClick={() => setRoomTab('matrix')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    roomTab === 'matrix' ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'
                  }`}
                >
                  评审矩阵（{activeDebate.rounds.length}）
                </button>
              </div>

              <div className="flex items-center gap-2 text-[11px]">
                <span className="text-muted">综合置信度</span>
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-300"
                    style={{
                      width: `${Math.round(Math.max(0, Math.min(1, activeDebate.confidence)) * 100)}%`,
                    }}
                  />
                </div>
                <span className="num font-semibold text-ink">
                  {Math.round(Math.max(0, Math.min(1, activeDebate.confidence)) * 100)}%
                </span>
              </div>
            </div>
          </div>

          {activeDebate.model === 'offline' || activeDebate.rounds.some((r) => r.offline) ? (
            <Callout tone="warn" title="离线示例">
              当前为离线模板推演，不是真实大模型判断。如需真实多角色交锋请在「设置 → AI」配置 API Key。
            </Callout>
          ) : null}

          {/* 主内容：群聊 / 中立私聊 / 评审矩阵 */}
          {roomTab === 'matrix' ? (
            <div className="grid gap-3">
              <div className="grid items-stretch gap-3 sm:grid-cols-2">
                {activeDebate.rounds.map((r, idx) => {
                  const w = normalizeRoleWeight(r.weight);
                  const matchedRole = (activeDebate.roles ?? []).find((x) => x.id === r.roleId);
                  const dimLabel = r.dimension || matchedRole?.dimension || `维度 ${idx + 1}`;
                  const displayName = matchedRole?.name || r.roleName || dimLabel;
                  return (
                    <div
                      key={`${r.roleId ?? dimLabel}-${idx}`}
                      className={`flex h-full flex-col rounded-xl border border-line border-l-2 bg-surface shadow-card ${STANCE_ACCENT[r.stance] ?? 'border-l-line-strong'}`}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-line/80 px-3.5 py-2.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <BotAvatar
                            avatar={matchedRole?.avatar}
                            color={matchedRole?.color}
                            fallbackIndex={idx}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-ink">
                              {displayName}
                            </div>
                            {displayName !== dimLabel ? (
                              <div className="truncate text-[10px] text-faint">{dimLabel}</div>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${STANCE_BADGE[r.stance] ?? 'bg-surface-2 text-muted'}`}
                          >
                            {STANCE_LABEL[r.stance] ?? STANCE_LABEL.neutral}
                          </span>
                          <span className="num text-[10.5px] text-faint">权重 {w.score}/5</span>
                        </div>
                      </div>
                      <div className="grid flex-1 content-start gap-2.5 px-3.5 py-3 text-xs leading-relaxed">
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

              <div className="rounded-xl border border-line-strong bg-surface-2/60 px-4 py-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="eyebrow text-success">当前收敛结论</span>
                  <button
                    type="button"
                    onClick={() => setRoomTab('group')}
                    className="text-[11px] font-medium text-accent hover:underline"
                  >
                    进入群聊继续追问 →
                  </button>
                </div>
                <p className="text-xs leading-relaxed text-ink">{activeDebate.resolution}</p>
              </div>
            </div>
          ) : (
            <DebateChatPanel
              debate={activeDebate}
              channel={roomTab}
              targetRoleId={targetRoleId}
              onSelectTargetRole={setTargetRoleId}
              sending={postMessage.isPending}
              onSend={({ channel, content, targetRoleId: tid }) => {
                postMessage.mutate(
                  { id: activeDebate.id, channel, content, targetRoleId: tid },
                  {
                    onSuccess: () =>
                      notify({
                        tone: 'ok',
                        title: channel === 'private' ? '通用总控顾问已回复' : '群聊评委已回应',
                      }),
                  },
                );
              }}
            />
          )}
        </div>
      )}
    </div>
  );

  const openActiveRoleEditor = (role: DebateRoleSpec, idx: number) => {
    const app = resolveRoleAppearance(role, idx);
    setEditingActiveRoleId(role.id);
    setRoleDraftName(role.name);
    setRoleDraftColor(app.color.key);
    setRoleDraftAvatar(app.avatar);
  };

  const saveActiveRoleEdit = (roleId: string) => {
    if (!activeDebate) return;
    const cleanName = roleDraftName.trim().slice(0, 24);
    if (!cleanName) return;
    const baseRoles = activeDebate.roles ?? DEFAULT_ROLES;
    const nextRoles = baseRoles.map((role) =>
      role.id === roleId
        ? { ...role, name: cleanName, color: roleDraftColor, avatar: roleDraftAvatar }
        : role,
    );
    updateDebate.mutate(
      { id: activeDebate.id, patch: { roles: nextRoles } },
      {
        onSuccess: () => {
          setEditingActiveRoleId(null);
          notify({ tone: 'ok', title: `已更新评委「${cleanName}」` });
        },
      },
    );
  };

  // ── 右侧常驻检查器：参会评委席（支持实时改名/随机名/换色/换头像）+ 设计决策单 ──
  const supportingInspector = activeDebate ? (
    <div className="grid gap-3">
      {/* 参会评委席速览 */}
      <div className="grid gap-2 rounded-xl border border-line bg-surface p-3.5 shadow-card">
        <div className="flex items-center justify-between">
          <span className="eyebrow">参会评委席（{activeDebate.rounds.length}）</span>
          <span className="text-[10.5px] text-faint">点名字 @ 追问 · 可改名换色</span>
        </div>
        <div className="grid gap-1.5">
          {activeDebate.rounds.map((r, idx) => {
            const w = normalizeRoleWeight(r.weight);
            const rid = r.roleId ?? '';
            const matchedRole = (activeDebate.roles ?? []).find((x) => x.id === rid);
            const dimLabel = r.dimension || matchedRole?.dimension || `维度 ${idx + 1}`;
            const displayName = matchedRole?.name || r.roleName || dimLabel;
            const isEditing = Boolean(matchedRole && editingActiveRoleId === matchedRole.id);
            return (
              <div
                key={`${rid || dimLabel}-${idx}`}
                className="grid gap-1.5 rounded-lg border border-line bg-surface-2/40 px-2.5 py-1.5 transition-colors hover:border-accent/40 hover:bg-surface"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRoomTab('group');
                      setTargetRoleId(rid);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <BotAvatar
                      avatar={matchedRole?.avatar}
                      color={matchedRole?.color}
                      fallbackIndex={idx}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-ink">{displayName}</div>
                      <div className="truncate text-[10px] text-faint">{dimLabel}</div>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${STANCE_BADGE[r.stance] ?? 'bg-surface-2 text-muted'}`}
                    >
                      {STANCE_LABEL[r.stance] ?? STANCE_LABEL.neutral}
                    </span>
                    <span className="num text-[10px] text-muted">{w.score}/5</span>
                    {matchedRole ? (
                      <button
                        type="button"
                        onClick={() =>
                          isEditing
                            ? setEditingActiveRoleId(null)
                            : openActiveRoleEditor(matchedRole, idx)
                        }
                        className="text-[10px] text-muted hover:text-accent"
                      >
                        {isEditing ? '收起' : '改名'}
                      </button>
                    ) : null}
                  </div>
                </div>

                {isEditing && matchedRole ? (
                  <div className="grid gap-2 border-t border-line/80 pt-2">
                    <div className="flex items-center gap-1.5">
                      <Input
                        aria-label={`重命名${displayName}`}
                        value={roleDraftName}
                        onChange={(e) => setRoleDraftName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveActiveRoleEdit(matchedRole.id);
                        }}
                        maxLength={24}
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          setRoleDraftName(
                            pickRandomBotName((activeDebate.roles ?? []).map((x) => x.name)),
                          )
                        }
                      >
                        随机
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {BOT_COLORS.map((c) => (
                        <button
                          key={c.key}
                          type="button"
                          title={c.label}
                          aria-label={`选择颜色 ${c.label}`}
                          onClick={() => setRoleDraftColor(c.key)}
                          className={`h-3.5 w-3.5 rounded-full ${c.dotClass} ${
                            roleDraftColor === c.key
                              ? 'scale-110 ring-2 ring-ink/60 ring-offset-1 ring-offset-surface'
                              : 'opacity-70 hover:opacity-100'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="flex flex-wrap items-center gap-1">
                        {BOT_AVATARS.map((av) => (
                          <button
                            key={av.key}
                            type="button"
                            title={av.label}
                            aria-label={`选择头像 ${av.label}`}
                            onClick={() => setRoleDraftAvatar(av.key)}
                            className={`rounded-full p-0.5 ${
                              roleDraftAvatar === av.key
                                ? 'ring-2 ring-accent ring-offset-1 ring-offset-surface'
                                : 'opacity-65 hover:opacity-100'
                            }`}
                          >
                            <BotAvatar avatar={av.key} color={roleDraftColor} size="xs" />
                          </button>
                        ))}
                      </div>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => saveActiveRoleEdit(matchedRole.id)}
                        disabled={!roleDraftName.trim() || updateDebate.isPending}
                      >
                        保存
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* 常驻设计决策单 */}
      <DecisionLockPanel
        debate={activeDebate}
        saving={updateDebate.isPending}
        onSave={({ resolution: nextRes, decision, syncToProject, syncToChecklist }) => {
          updateDebate.mutate(
            {
              id: activeDebate.id,
              patch: { resolution: nextRes, decision, syncToProject, syncToChecklist },
            },
            {
              onSuccess: () =>
                notify({
                  tone: 'ok',
                  title: syncToProject
                    ? '已锁定设计决策单并同步至阶段 5 分区'
                    : '已保存决策单草稿',
                }),
            },
          );
        }}
      />
    </div>
  ) : (
    <div className="grid gap-3 rounded-xl border border-line bg-surface-2/60 p-4 text-xs leading-relaxed text-muted">
      <div className="eyebrow text-ink">评审室使用说明</div>
      <p>
        1. <strong className="text-ink">自定义角色</strong>：除默认 4 位主评委外，可一键加入消防审图、甲方、低碳顾问，或自由新增任意专业角色。
      </p>
      <p>
        2. <strong className="text-ink">多角色群聊</strong>：发起后可在群里随时插话反驳或 <code className="rounded bg-surface px-1">@指定评委</code> 定向追问。
      </p>
      <p>
        3. <strong className="text-ink">通用顾问私聊</strong>：私聊强制锁定<strong className="text-ink">中立通用总控人设</strong>，绝不偏向单一角色，帮你客观收口。
      </p>
      <p>
        4. <strong className="text-ink">决策单直通阶段 5</strong>：拍板后右侧一键锁定「空间原则 / 红线约束 / 风险项」，自动带入平面分区。
      </p>
    </div>
  );

  return (
    <div className="grid w-full min-w-0 gap-3.5">
      {/* 顶部精简工作台条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 shadow-card">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
          <span className="eyebrow text-ink">阶段 04 · 方案评审室</span>
          <span>
            场地 <strong className="num font-medium text-ink">{site.data?.area ? `${Math.round(site.data.area)}㎡` : '未绘红线'}</strong>
          </span>
          <span>
            案例 <strong className="num font-medium text-ink">{casesList.length}</strong> 个
          </span>
          <span>
            已锁决策 <strong className="num font-medium text-ink">{lockedDecisionCount}</strong> 份
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={askAgentTopics}>
            让 Agent 提炼分歧
          </Button>
          <Button size="sm" variant="primary" onClick={() => setComposing(true)}>
            + 发起新辩论
          </Button>
        </div>
      </div>

      {debates.error ? <ErrorNote error={debates.error} /> : null}
      {postMessage.error ? <ErrorNote error={postMessage.error} /> : null}
      {updateDebate.error ? <ErrorNote error={updateDebate.error} /> : null}
      {remove.error ? <ErrorNote error={remove.error} /> : null}

      <SupportingPaneLayout
        primary={primaryStudio}
        supporting={supportingInspector}
        supportingTitle="评委席与决策单"
        storageKey="debate-studio-inspector"
        defaultSupportingWidth={336}
        minSupportingWidth={280}
        maxSupportingWidth={440}
        stickySupporting
        enableShortcut
      />
      {dialog}
    </div>
  );
}
