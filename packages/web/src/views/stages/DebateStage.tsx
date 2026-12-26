import { useMemo, useState } from 'react';
import { Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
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
import type { DebateRoleSpec } from '../../lib/types.js';
import {
  buildProjectDebateTopics,
  DEFAULT_ROLES,
  normalizeRoleWeight,
} from './debate/debate-helpers.js';
import { RoleRosterPanel } from './debate/RoleRosterPanel.js';
import { DebateChatPanel } from './debate/DebateChatPanel.js';
import { DecisionLockPanel } from './debate/DecisionLockPanel.js';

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

/**
 * 阶段 04 · 多角色辩论与决策工作台：
 * - 承接阶段 1-3（场地/任务书/案例库）自动合成议题并可勾选参考案例
 * - 支持单方向深挖 / A·B 双方案对决
 * - 支持自定义评审角色、多角色辩论群聊与强制「通用中立人设」的顾问私聊
 * - 支持人工裁决并锁定「设计决策单」，一键同步至阶段 5 平面分区与阶段 2 待办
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

  const [mode, setMode] = useState<'single' | 'ab'>('single');
  const [direction, setDirection] = useState('');
  const [optionA, setOptionA] = useState('');
  const [optionB, setOptionB] = useState('');
  const [roles, setRoles] = useState<DebateRoleSpec[]>(() => DEFAULT_ROLES.map((r) => ({ ...r })));
  const [showRoles, setShowRoles] = useState(false);
  const [selectedCaseIds, setSelectedCaseIds] = useState<number[]>([]);
  const [activeTabs, setActiveTabs] = useState<Record<number, 'matrix' | 'chat'>>({});
  const { askConfirm, dialog } = useConfirmDialog();

  const casesList = casesQuery.data ?? [];
  const suggestedTopics = useMemo(
    () => buildProjectDebateTopics(project.data, site.data, casesList),
    [project.data, site.data, casesList],
  );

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
      onSuccess: () => {
        setDirection('');
        setOptionA('');
        setOptionB('');
        notify({ tone: 'ok', title: mode === 'ab' ? '已生成 A/B 方案多角色辩论' : '已生成多维辩论' });
      },
    });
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
        eyebrow="阶段 04 · 多角色辩论与决策"
        title="发起辩论"
        note="承接前序场地、任务书与案例，支持单方向深挖或 A/B 方案对决，可在多角色群聊与中立通用私聊间自由切换"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant={showRoles ? 'primary' : 'secondary'}
              onClick={() => setShowRoles((v) => !v)}
            >
              评委与自定义角色（{roles.length}）
            </Button>
            <Button size="sm" variant="secondary" onClick={askAgentTopics}>
              让 Agent 提炼分歧
            </Button>
          </div>
        }
        bodyClassName="grid gap-3 p-4"
      >
        {/* 前序承接摘要条 */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface-2/50 px-3 py-1.5 text-[11px] text-muted">
          <span className="eyebrow">前序承接</span>
          <span>
            场地 <strong className="num font-medium text-ink">{site.data?.area ? `${Math.round(site.data.area)}㎡` : '未绘红线'}</strong>
          </span>
          <span>
            参考案例 <strong className="num font-medium text-ink">{casesList.length}</strong> 个
          </span>
          <span>
            已锁决策单 <strong className="num font-medium text-ink">{lockedDecisionCount}</strong> 份
          </span>
          <span className="ml-auto text-[10.5px] text-faint">
            群聊支持自定义角色交锋 · 私聊强制通用中立人设
          </span>
        </div>

        {/* 推演模式切换：单方向 vs A/B 对决 */}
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
        </div>

        {/* 输入区 */}
        {mode === 'single' ? (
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
            <Button variant="primary" onClick={submit} disabled={!canSubmit || create.isPending}>
              {create.isPending ? '生成中…' : '发起'}
            </Button>
          </div>
        ) : (
          <div className="grid gap-2">
            <Input
              aria-label="辩论方向"
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
              placeholder="对决总议题（可留空，自动按 A vs B 生成），如：老厂房更新空间组织策略"
              maxLength={300}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                aria-label="方案 A"
                value={optionA}
                onChange={(e) => setOptionA(e.target.value)}
                placeholder="方案 A：例如 保留主体做集中大中庭 + 首层全开放"
                maxLength={240}
              />
              <Input
                aria-label="方案 B"
                value={optionB}
                onChange={(e) => setOptionB(e.target.value)}
                placeholder="方案 B：例如 拆分为散点院落组团 + 二层连廊串联"
                maxLength={240}
              />
            </div>
            <div className="flex justify-end">
              <Button variant="primary" onClick={submit} disabled={!canSubmit || create.isPending}>
                {create.isPending ? '生成中…' : '发起 A/B 对决'}
              </Button>
            </div>
          </div>
        )}

        {/* 承接前序合成的快速议题 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] text-faint">快速议题：</span>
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
              className="rounded-full border border-line bg-surface-2/70 px-2.5 py-0.5 text-[11px] text-muted transition-colors hover:border-line-strong hover:bg-surface hover:text-ink"
              title={topic.sourceTag}
            >
              {topic.label}
            </button>
          ))}
        </div>

        {/* 挂载阶段 3 案例作为辩论论据 */}
        {casesList.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] text-faint">
              挂载案例论据（{selectedCaseIds.length > 0 ? `已选 ${selectedCaseIds.length}` : '默认自动带入近期案例'}）：
            </span>
            {casesList.slice(0, 8).map((c) => {
              const picked = selectedCaseIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleCaseId(c.id)}
                  className={`max-w-[200px] truncate rounded-full border px-2.5 py-0.5 text-[10.5px] transition-colors ${
                    picked
                      ? 'border-accent bg-accent-soft font-medium text-accent-strong'
                      : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink'
                  }`}
                  title={c.title}
                >
                  {picked ? '✓ ' : ''}
                  {c.title}
                </button>
              );
            })}
          </div>
        ) : null}

        {/* 可展开：参会评委与自定义角色面板 */}
        {showRoles ? <RoleRosterPanel roles={roles} onChange={setRoles} /> : null}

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
            在上方输入你想检验的设计方向或 A/B 双方案，点「评委与自定义角色」可随时加入自定义专家；发起后可在多角色群聊与中立通用私聊间自由切换。
          </p>
          <div className="flex justify-center pt-1">
            <Button size="sm" variant="secondary" onClick={askAgentTopics}>
              让 Agent 提炼核心设计矛盾
            </Button>
          </div>
        </Pane>
      ) : (
        debates.data.map((d) => {
          const offline = d.model === 'offline' || d.rounds.some((r) => r.offline);
          const supportCount = d.rounds.filter((r) => r.stance === 'support').length;
          const opposeCount = d.rounds.filter((r) => r.stance === 'oppose').length;
          const neutralCount = d.rounds.length - supportCount - opposeCount;
          const confidencePct = Math.round(Math.max(0, Math.min(1, d.confidence)) * 100);
          const tab = activeTabs[d.id] ?? 'matrix';
          const totalChatCount = (d.groupMessages?.length ?? 0) + (d.privateMessages?.length ?? 0);

          return (
            <Pane
              key={d.id}
              role="primary"
              eyebrow={d.mode === 'ab' ? 'A/B 方案对决档案' : '多维推演档案'}
              title={d.direction || '（未命名方向）'}
              note={`${d.rounds.length} 位评委 · ${new Date(d.created_at).toLocaleString('zh-CN')}`}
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
                      lines.push('');
                      lines.push(`结论：${d.resolution}`);
                      try {
                        await navigator.clipboard.writeText(lines.join('\n'));
                        notify({ tone: 'ok', title: '已复制辩论内容' });
                      } catch {
                        // 剪贴板不可用时静默失败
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

              {d.mode === 'ab' && (d.optionA || d.optionB) ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-xs">
                    <span className="eyebrow text-accent">方案 A</span>
                    <p className="mt-0.5 text-ink">{d.optionA}</p>
                  </div>
                  <div className="rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-xs">
                    <span className="eyebrow text-accent">方案 B</span>
                    <p className="mt-0.5 text-ink">{d.optionB}</p>
                  </div>
                </div>
              ) : null}

              {/* 视图切换 + 立场/置信度摘要条 */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/60 px-3.5 py-2">
                <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
                  <button
                    type="button"
                    onClick={() => setActiveTabs((prev) => ({ ...prev, [d.id]: 'matrix' }))}
                    className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                      tab === 'matrix' ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
                    }`}
                  >
                    评审矩阵（{d.rounds.length}）
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTabs((prev) => ({ ...prev, [d.id]: 'chat' }))}
                    className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                      tab === 'chat' ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
                    }`}
                  >
                    群聊 / 私聊（{totalChatCount}）
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="num rounded-md bg-success-soft px-2 py-0.5 font-medium text-success">
                    支持 {supportCount}
                  </span>
                  <span className="num rounded-md bg-surface px-2 py-0.5 font-medium text-muted">
                    中立 {neutralCount}
                  </span>
                  <span className="num rounded-md bg-danger-soft px-2 py-0.5 font-medium text-danger">
                    反对 {opposeCount}
                  </span>
                  <span className="text-muted">置信度</span>
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-300"
                      style={{ width: `${confidencePct}%` }}
                    />
                  </div>
                  <span className="num font-semibold text-ink">{confidencePct}%</span>
                </div>
              </div>

              {tab === 'matrix' ? (
                <div className="grid items-stretch gap-3 sm:grid-cols-2">
                  {d.rounds.map((r, idx) => {
                    const w = normalizeRoleWeight(r.weight);
                    return (
                      <div
                        key={`${r.roleId ?? r.dimension}-${idx}`}
                        className={`flex h-full flex-col rounded-xl border border-line border-l-2 bg-surface-2/35 ${STANCE_ACCENT[r.stance] ?? 'border-l-line-strong'}`}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-line/80 px-3.5 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold text-ink">
                              {r.roleName || r.dimension}
                            </span>
                            {r.roleName && r.roleName !== r.dimension ? (
                              <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                                {r.dimension}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${STANCE_BADGE[r.stance] ?? 'bg-surface-2 text-muted'}`}
                            >
                              {STANCE_LABEL[r.stance] ?? r.stance}
                            </span>
                            <span className="num text-[10.5px] text-faint">
                              权重 {w.score}/5
                            </span>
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
              ) : (
                <DebateChatPanel
                  debate={d}
                  sending={postMessage.isPending}
                  onSend={({ channel, content, targetRoleId }) => {
                    postMessage.mutate(
                      { id: d.id, channel, content, targetRoleId },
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

              {/* 收敛结论与设计决策单锁定 */}
              <DecisionLockPanel
                debate={d}
                saving={updateDebate.isPending}
                onSave={({ resolution, decision, syncToProject, syncToChecklist }) => {
                  updateDebate.mutate(
                    {
                      id: d.id,
                      patch: { resolution, decision, syncToProject, syncToChecklist },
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
            </Pane>
          );
        })
      )}
      {postMessage.error ? <ErrorNote error={postMessage.error} /> : null}
      {updateDebate.error ? <ErrorNote error={updateDebate.error} /> : null}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {dialog}
    </SinglePaneLayout>
  );
}
