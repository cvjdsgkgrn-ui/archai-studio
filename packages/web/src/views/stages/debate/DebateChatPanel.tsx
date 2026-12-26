import { useState } from 'react';
import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import type { Debate, DebateChatMessage, DebateRoleSpec } from '../../../lib/types.js';

interface DebateChatPanelProps {
  debate: Debate;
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
 * 辩论对话区：支持「多角色群聊」与「通用顾问私聊」自由切换。
 * - 群聊：全部评委（或 @指定评委）按各自专业立场交锋回应；
 * - 私聊：严格锁定「通用型中立总控人设」，防止单一角色观点造成方案偏颇。
 */
export function DebateChatPanel({ debate, sending, onSend }: DebateChatPanelProps) {
  const [channel, setChannel] = useState<'group' | 'private'>('group');
  const [targetRoleId, setTargetRoleId] = useState<string>('');
  const [draft, setDraft] = useState('');

  const roles: DebateRoleSpec[] = debate.roles ?? [];
  const groupMessages: DebateChatMessage[] = debate.groupMessages ?? [];
  const privateMessages: DebateChatMessage[] = debate.privateMessages ?? [];
  const visibleMessages = channel === 'group' ? groupMessages : privateMessages;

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

  return (
    <div className="grid gap-3 rounded-xl border border-line bg-surface-2/35 p-3.5">
      {/* 模式切换栏：群聊 vs 私聊（通用中立人设） */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
          <button
            type="button"
            onClick={() => setChannel('group')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
              channel === 'group'
                ? 'bg-accent text-surface shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            多角色辩论群聊（{groupMessages.length}）
          </button>
          <button
            type="button"
            onClick={() => setChannel('private')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
              channel === 'private'
                ? 'bg-ink text-surface shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            通用顾问私聊（{privateMessages.length}）
          </button>
        </div>

        {channel === 'private' ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 text-[10.5px] font-medium text-accent-strong">
            通用总控人设 · 中立防偏颇
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10.5px] text-faint">提问对象：</span>
            <button
              type="button"
              onClick={() => setTargetRoleId('')}
              className={`rounded-full border px-2 py-0.5 text-[10.5px] transition-colors ${
                targetRoleId === ''
                  ? 'border-accent bg-accent-soft font-medium text-accent-strong'
                  : 'border-line bg-surface text-muted hover:text-ink'
              }`}
            >
              全体评委
            </button>
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setTargetRoleId(r.id)}
                className={`rounded-full border px-2 py-0.5 text-[10.5px] transition-colors ${
                  targetRoleId === r.id
                    ? 'border-accent bg-accent-soft font-medium text-accent-strong'
                    : 'border-line bg-surface text-muted hover:text-ink'
                }`}
              >
                @{r.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 私聊锁定中立通用人设提示 */}
      {channel === 'private' ? (
        <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[11.5px] leading-relaxed text-muted">
          私聊模式强制使用 <strong className="text-ink">中立通用型建筑总控顾问</strong>，不可指定单一偏颇角色，避免因局部视角（如唯造价或唯形式）带偏整体方案；适合梳理取舍逻辑与定稿前复核。
        </div>
      ) : null}

      {/* 消息流 */}
      <div className="grid max-h-80 gap-2 overflow-y-auto pr-1">
        {visibleMessages.length === 0 ? (
          <p className="py-6 text-center text-xs text-faint">
            {channel === 'private'
              ? '向通用总控顾问私聊提问，例如：“综合造价与公共性，A/B 两个方向怎么折中更稳妥？”'
              : '在群里插话反驳或补充前提条件，各位评委会按各自专业人设回应。'}
          </p>
        ) : (
          visibleMessages.map((m) => {
            const isUser = m.sender === 'user';
            return (
              <div
                key={m.id}
                className={`flex flex-col gap-1 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                  isUser
                    ? 'ml-8 border-accent/30 bg-accent-soft/45 text-ink'
                    : m.sender === 'generalist'
                      ? 'mr-6 border-line-strong bg-surface text-ink'
                      : 'mr-6 border-line bg-surface text-ink'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-ink">{m.roleName}</span>
                    {!isUser && m.sender === 'role' && m.stance ? (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9.5px] font-medium ${STANCE_CHIP[m.stance] ?? 'bg-surface-2 text-muted'}`}
                      >
                        {STANCE_TEXT[m.stance] ?? m.stance}
                      </span>
                    ) : null}
                    {m.sender === 'generalist' ? (
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[9.5px] text-muted">
                        中立总控
                      </span>
                    ) : null}
                    {m.offline ? (
                      <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[9.5px] text-warning">
                        离线示例
                      </span>
                    ) : null}
                  </div>
                  <span className="num text-[10px] text-faint">
                    {m.createdAt ? new Date(m.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''}
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-ink/90">{m.content}</p>
              </div>
            );
          })
        )}
      </div>

      {/* 输入区 */}
      <div className="flex gap-2">
        <Input
          aria-label={channel === 'private' ? '向通用顾问私聊提问' : '在辩论群聊中发言'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder={
            channel === 'private'
              ? '私聊通用总控顾问：帮我客观权衡当前方案的取舍与底线…'
              : targetRoleId
                ? `向 @${roles.find((r) => r.id === targetRoleId)?.name ?? '评委'} 追问或补充前提条件…`
                : '向全体评委反驳或补充条件，如：原厂房柱网保留，造价风险可控，请重估…'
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
