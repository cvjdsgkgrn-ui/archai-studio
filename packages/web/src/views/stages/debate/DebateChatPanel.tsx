import { useState } from 'react';
import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import type { Debate, DebateChatMessage, DebateRoleSpec } from '../../../lib/types.js';
import { BotAvatar, resolveRoleAppearance } from './BotAvatar.js';

interface DebateChatPanelProps {
  debate: Debate;
  channel: 'group' | 'private';
  targetRoleId: string;
  onSelectTargetRole: (roleId: string) => void;
  sending: boolean;
  onSend: (input: {
    channel: 'group' | 'private';
    content: string;
    targetRoleId?: string;
  }) => void;
}

const STANCE_CHIP: Record<string, string> = {
  support: 'bg-success-soft text-success',
  oppose: 'bg-danger-soft text-danger',
  neutral: 'bg-surface-2 text-muted',
};

const STANCE_TEXT: Record<string, string> = {
  support: '支持',
  oppose: '反对',
  neutral: '中立',
};

/**
 * 评审室对话主区：
 * - channel === 'group'：多角色群聊，带通用机器人头像、专属色标、立场标签与 @指定角色 切换；
 * - channel === 'private'：强制锁定「通用型中立总控顾问」人设，独立静谧视觉区分，避免方案偏颇。
 */
export function DebateChatPanel({
  debate,
  channel,
  targetRoleId,
  onSelectTargetRole,
  sending,
  onSend,
}: DebateChatPanelProps) {
  const [draft, setDraft] = useState('');

  const roles: DebateRoleSpec[] = debate.roles ?? [];
  const roleById = new Map(roles.map((r, i) => [r.id, { role: r, idx: i }]));
  const visibleMessages: DebateChatMessage[] =
    channel === 'group' ? (debate.groupMessages ?? []) : (debate.privateMessages ?? []);

  const submit = () => {
    const clean = draft.trim();
    if (!clean || sending) return;
    onSend({
      channel,
      content: clean,
      targetRoleId: channel === 'group' && targetRoleId ? targetRoleId : undefined,
    });
    setDraft('');
  };

  const targetRoleName = roles.find((r) => r.id === targetRoleId)?.name;

  return (
    <div className="flex min-h-[420px] flex-col rounded-xl border border-line bg-surface">
      {/* 顶部语境栏 */}
      {channel === 'private' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/60 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <BotAvatar variant="generalist" size="md" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-ink">通用总控顾问</span>
                <span className="rounded-full border border-accent/40 bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent-strong">
                  通用总控人设 · 中立防偏颇
                </span>
              </div>
              <p className="text-[11px] text-muted">
                私聊锁定中立总控视角，不可切换为单一偏颇角色，适合冷静权衡取舍与定稿前复核。
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-surface-2/40 px-4 py-2">
          <span className="text-[11px] font-medium text-muted">发言对象：</span>
          <button
            type="button"
            onClick={() => onSelectTargetRole('')}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
              targetRoleId === ''
                ? 'border-accent bg-accent text-surface font-medium'
                : 'border-line bg-surface text-muted hover:text-ink'
            }`}
          >
            全体评委（{roles.length}）
          </button>
          {roles.map((r, idx) => {
            const appearance = resolveRoleAppearance(r, idx);
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectTargetRole(r.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
                  targetRoleId === r.id
                    ? 'border-accent bg-accent-soft font-medium text-accent-strong'
                    : 'border-line bg-surface text-muted hover:text-ink'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${appearance.color.dotClass}`} />
                @{r.name}
              </button>
            );
          })}
        </div>
      )}

      {/* 舒适高度的滚动消息流 */}
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4" style={{ maxHeight: 500 }}>
        {visibleMessages.length === 0 ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-center">
            <BotAvatar
              variant={channel === 'private' ? 'generalist' : 'role'}
              avatar="bot"
              color="slate"
              size="md"
            />
            <p className="max-w-sm text-xs leading-relaxed text-muted">
              {channel === 'private'
                ? '向中立通用总控顾问私聊提问，例如：“综合造价、红线与公共性，帮我梳理当前方案最稳妥的折中路径。”'
                : '直接在群里补充新条件或反驳某位评委，点击上方 @角色 可定向追问。'}
            </p>
          </div>
        ) : (
          visibleMessages.map((m) => {
            const isUser = m.sender === 'user';
            const matched = m.roleId ? roleById.get(m.roleId) : undefined;
            const appearance = matched ? resolveRoleAppearance(matched.role, matched.idx) : null;
            const displayName = matched ? matched.role.name : m.roleName;
            return (
              <div
                key={m.id}
                className={`flex items-start gap-2.5 ${isUser ? 'flex-row-reverse' : ''}`}
              >
                {isUser ? (
                  <BotAvatar variant="user" size="md" />
                ) : m.sender === 'generalist' ? (
                  <BotAvatar variant="generalist" size="md" />
                ) : (
                  <BotAvatar
                    avatar={matched?.role.avatar}
                    color={matched?.role.color}
                    fallbackIndex={matched?.idx ?? 0}
                    size="md"
                  />
                )}

                <div
                  className={`max-w-[82%] rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                    isUser
                      ? 'rounded-tr-sm border-accent/30 bg-accent-soft/50 text-ink'
                      : m.sender === 'generalist'
                        ? 'rounded-tl-sm border-line-strong bg-surface-2/60 text-ink'
                        : `rounded-tl-sm bg-surface-2/35 text-ink ${appearance ? appearance.color.ringClass : 'border-line'}`
                  }`}
                >
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    {appearance ? (
                      <span className={`h-2 w-2 rounded-full ${appearance.color.dotClass}`} />
                    ) : null}
                    <span className="font-semibold text-ink">{displayName}</span>
                    {!isUser && m.sender === 'role' && m.stance ? (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9.5px] font-medium ${STANCE_CHIP[m.stance] ?? 'bg-surface-2 text-muted'}`}
                      >
                        {STANCE_TEXT[m.stance] ?? m.stance}
                      </span>
                    ) : null}
                    {m.sender === 'generalist' ? (
                      <span className="rounded bg-surface px-1.5 py-0.5 text-[9.5px] text-muted">
                        中立总控
                      </span>
                    ) : null}
                    {m.offline ? (
                      <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[9.5px] text-warning">
                        离线示例
                      </span>
                    ) : null}
                    <span className="num ml-auto text-[10px] text-faint">
                      {m.createdAt
                        ? new Date(m.createdAt).toLocaleTimeString('zh-CN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : ''}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-ink/90">{m.content}</p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 底部输入栏 */}
      <div className="flex items-center gap-2 border-t border-line bg-surface-2/35 px-3.5 py-2.5">
        <Input
          aria-label={channel === 'private' ? '向通用顾问私聊提问' : '在辩论群聊中发言'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder={
            channel === 'private'
              ? '私聊通用总控顾问：客观权衡取舍、核对红线与造价底线…'
              : targetRoleName
                ? `向 @${targetRoleName} 追问或反驳…`
                : '在群里补充前提条件或反驳评委，如：原厂房柱网保留，造价风险可控…'
          }
          maxLength={600}
        />
        <Button variant="primary" size="sm" onClick={submit} disabled={!draft.trim() || sending}>
          {sending ? '回复中…' : channel === 'private' ? '私聊发送' : '群聊发言'}
        </Button>
      </div>
    </div>
  );
}
