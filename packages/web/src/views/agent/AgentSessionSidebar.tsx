import { useState } from 'react';
import { Pane } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { Input } from '../../components/Field.js';
import type { AgentSessionSummary } from '../../lib/types.js';

export function AgentSessionSidebar({
  sessions,
  activeSessionId,
  creating,
  onNewSession,
  onSelectSession,
  onTogglePin,
  onDeleteSession,
}: {
  sessions: AgentSessionSummary[];
  activeSessionId: number | null;
  creating: boolean;
  onNewSession: () => void;
  onSelectSession: (id: number) => void;
  onTogglePin: (id: number, nextPinned: boolean) => void;
  onDeleteSession: (id: number) => Promise<void>;
}) {
  const [sessionFilter, setSessionFilter] = useState('');
  const { askConfirm, dialog } = useConfirmDialog();

  const filteredSessions = sessions.filter((s) =>
    sessionFilter.trim()
      ? s.title.toLowerCase().includes(sessionFilter.trim().toLowerCase()) ||
        (s.last_preview ?? '').toLowerCase().includes(sessionFilter.trim().toLowerCase())
      : true,
  );

  return (
    <aside className="flex min-h-0 min-w-0 flex-col">
      <Pane
        role="supporting"
        eyebrow="SESSIONS"
        title="会话历史"
        note={`${sessions.length} 个`}
        actions={
          <Button size="sm" variant="primary" onClick={onNewSession} disabled={creating}>
            + 新建
          </Button>
        }
        className="flex min-h-0 flex-1 flex-col"
        bodyClassName="flex min-h-0 flex-1 flex-col gap-2 p-3"
      >
        <Input
          aria-label="搜索历史会话"
          value={sessionFilter}
          onChange={(e) => setSessionFilter(e.target.value)}
          placeholder="筛选对话…"
          className="h-8 shrink-0 text-xs"
        />
        {filteredSessions.length ? (
          <ul className="grid min-h-0 flex-1 content-start gap-1 overflow-auto">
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
                    onClick={() => onSelectSession(s.id)}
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
                      onClick={() => onTogglePin(s.id, !s.pinned)}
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
                        await onDeleteSession(s.id);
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
          <div className="flex flex-1 items-center justify-center py-6 text-center text-[11.5px] text-faint">
            暂无历史对话，发一条指令即可建档
          </div>
        )}
      </Pane>
      {dialog}
    </aside>
  );
}
