import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

import { closeAgentDrawer } from '../lib/agent-stage-prompts.js';
import { api } from '../lib/api.js';
import { setMemoDrawerOpenState, subscribeMemoClose, subscribeMemoToggle } from '../lib/memo-drawer.js';
import { Button } from './Button.js';
import { ErrorNote } from './ErrorNote.js';

/**
 * 项目备忘录抽屉。
 *
 * 后端把备忘存成项目内的一条对话流：用户记一条（role=user），
 * 让 AI 回答时问题和回答都会落库（回答 role=ai），所以列表就是完整上下文。
 * 这里不做全局缓存：备忘是低频写、随时改的数据，每次打开重新拉一遍最省心。
 */
interface MemoRow {
  id: number;
  project_id: number | null;
  role: string | null;
  content: string | null;
  pinned: number | null;
  created_at: string | null;
}

interface AskResult {
  question: MemoRow;
  answer: MemoRow;
  offline: boolean;
}

function formatTime(iso: string | null): string {
  if (!iso) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return at.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MemoDrawer({ projectId }: { projectId?: number | null }) {
  const pid = projectId ?? null;

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<MemoRow[]>([]);
  const [listError, setListError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<unknown>(null);
  const [answer, setAnswer] = useState<AskResult | null>(null);

  const draftRef = useRef('');
  const savingRef = useRef(false);
  const askingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const listEndRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const reload = useCallback(
    async (signal?: AbortSignal) => {
      if (pid === null) return;
      // 打开抽屉和提问成功都会刷新列表；只让最后一次请求落盘，避免旧响应盖掉新数据。
      const seq = ++loadSeqRef.current;
      setLoading(true);
      setListError(null);
      try {
        const rows = await api.get<MemoRow[]>(`/projects/${pid}/memoranda`, signal);
        if (!signal?.aborted && seq === loadSeqRef.current) setItems(rows);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (seq === loadSeqRef.current) setListError(err);
      } finally {
        if (seq === loadSeqRef.current) setLoading(false);
      }
    },
    [pid],
  );

  // 切项目等于换了一份备忘：清空上一份的内容，避免旧数据闪在新项目下。
  useEffect(() => {
    setOpen(false);
    setItems([]);
    setListError(null);
    setLoading(false);
    loadSeqRef.current += 1;
    setDraft('');
    draftRef.current = '';
    setSaveError(null);
    setAskError(null);
    setAnswer(null);
    setDeletingId(null);
  }, [pid]);

  useEffect(() => {
    if (!open || pid === null) return;
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, [open, pid, reload]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (open) listEndRef.current?.scrollIntoView?.({ block: 'end' });
  }, [open, items.length]);

  useEffect(() => {
    setMemoDrawerOpenState(open);
    if (open) closeAgentDrawer();
    return () => setMemoDrawerOpenState(false);
  }, [open]);

  useEffect(
    () =>
      subscribeMemoToggle(() =>
        setOpen((v) => {
          const next = !v;
          if (next) closeAgentDrawer();
          return next;
        }),
      ),
    [],
  );
  useEffect(() => subscribeMemoClose(() => setOpen(false)), []);

  const addMemo = useCallback(async () => {
    if (pid === null || savingRef.current) return;
    const content = draftRef.current.trim();
    if (!content) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const row = await api.post<MemoRow>(`/projects/${pid}/memoranda`, { content });
      setItems((prev) => [...prev, row]);
      setDraft('');
      draftRef.current = '';
    } catch (err) {
      setSaveError(err);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [pid]);

  const ask = useCallback(async () => {
    if (pid === null || askingRef.current) return;
    const question = draftRef.current.trim();
    if (!question) {
      setAskError(new Error('先在输入框里写下问题，再让 AI 结合备忘回答。'));
      return;
    }
    askingRef.current = true;
    setAsking(true);
    setAskError(null);
    setAnswer(null);
    try {
      const result = await api.post<AskResult>(`/projects/${pid}/memoranda/ask`, {
        content: question,
      });
      setAnswer(result);
      setDraft('');
      draftRef.current = '';
      // 问题与回答都由后端落库，重新拉一次比手工拼两条更不容易错序。
      void reload();
    } catch (err) {
      // 模型失败时问题通常已落库（后端会先存问题再调模型），刷新让用户看到它。
      setAskError(err);
      void reload();
    } finally {
      askingRef.current = false;
      setAsking(false);
    }
  }, [pid, reload]);

  const removeMemo = useCallback(
    async (id: number) => {
      if (pid === null || deletingId !== null) return;
      setDeletingId(id);
      setListError(null);
      try {
        await api.del<{ ok: true }>(`/memoranda/${id}`);
        setItems((prev) => prev.filter((m) => m.id !== id));
        setAnswer((prev) =>
          prev && (prev.question.id === id || prev.answer.id === id) ? null : prev,
        );
      } catch (err) {
        setListError(err);
      } finally {
        setDeletingId(null);
      }
    },
    [pid, deletingId],
  );

  // 全局快捷键：⌘/Ctrl+↵ 开抽屉，⇧⌘/Ctrl+↵ 直接问 AI。
  // 输入框里的 ⌘/Ctrl+↵ 由 textarea 自己处理（记一条），这里跳过以免重复提交。
  useEffect(() => {
    if (pid === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!open || event.defaultPrevented) return;
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.defaultPrevented) return;
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.repeat) return;

      const inComposer =
        event.target instanceof HTMLElement &&
        event.target.closest('[data-memo-composer]') !== null;

      if (event.shiftKey) {
        event.preventDefault();
        closeAgentDrawer();
        setOpen(true);
        void ask();
        return;
      }
      if (inComposer) return;
      event.preventDefault();
      closeAgentDrawer();
      setOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pid, open, ask]);

  const onComposerKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      void addMemo();
    }
  };

  if (pid === null) return null;

  return (
    <>
      {open ? (
        <>
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-30 bg-ink/10"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="备忘录"
            className="fixed right-0 top-0 z-40 flex h-full w-80 max-w-[calc(100vw-2rem)] flex-col border-l border-line bg-surface text-ink shadow-float"
          >
            <header className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <h2 className="text-[13px] font-semibold tracking-tight">备忘录</h2>
                <p className="mt-0.5 text-[10.5px] text-muted">只属于当前项目 · 会作为 AI 的项目上下文</p>
              </div>
              <button
                type="button"
                aria-label="关闭备忘录"
                onClick={() => setOpen(false)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[15px] leading-none text-muted transition-colors hover:bg-surface-2 hover:text-ink"
              >
                ×
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-4 py-3">
              {listError ? (
                <div className="mb-2">
                  <ErrorNote error={listError} />
                </div>
              ) : null}
              {loading && items.length === 0 ? (
                <p className="text-[11px] text-muted">读取中…</p>
              ) : null}
              {!loading && !listError && items.length === 0 ? (
                <p className="rounded-[9px] border border-dashed border-line px-3 py-4 text-center text-[11px] leading-relaxed text-muted">
                  还没有备忘。
                  <br />
                  想到什么，先记一条。
                </p>
              ) : null}
              <ul className="space-y-2">
                {items.map((memo) => (
                  <li
                    key={memo.id}
                    className={`group rounded-[9px] border border-line p-2.5 ${
                      memo.role === 'ai' ? 'bg-surface-2' : 'bg-canvas/70'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-ink">
                        {memo.content || '（空）'}
                      </p>
                      <button
                        type="button"
                        aria-label="删除这条备忘"
                        title="删除这条备忘"
                        disabled={deletingId === memo.id}
                        onClick={() => void removeMemo(memo.id)}
                        className="-mr-1 -mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[13px] leading-none text-faint transition-colors hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        ×
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-[10px] text-faint">
                      {memo.role === 'ai' ? (
                        <span className="rounded-full border border-line bg-surface px-1.5 py-0.5 text-[9.5px] font-semibold text-muted">
                          AI
                        </span>
                      ) : null}
                      <time dateTime={memo.created_at ?? undefined}>{formatTime(memo.created_at)}</time>
                    </div>
                  </li>
                ))}
                <li ref={listEndRef} aria-hidden="true" />
              </ul>
            </div>

            <footer className="border-t border-line px-4 py-3">
              {answer ? (
                <div
                  aria-live="polite"
                  className="mb-2 max-h-40 overflow-y-auto rounded-[9px] border border-line bg-surface-2 p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold tracking-wide text-muted">AI 回答</span>
                    {answer.offline ? (
                      <span className="rounded-full border border-warning-soft bg-warning-soft px-1.5 py-0.5 text-[9.5px] text-warning">
                        离线模式
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-ink">
                    {answer.answer.content || '（AI 没有返回文本）'}
                  </p>
                </div>
              ) : null}

              {askError ? (
                <div className="mb-2">
                  <ErrorNote error={askError} />
                </div>
              ) : null}
              {saveError ? (
                <div className="mb-2">
                  <ErrorNote error={saveError} />
                </div>
              ) : null}

              <textarea
                ref={inputRef}
                data-memo-composer
                rows={3}
                maxLength={4000}
                aria-label="记一条备忘录"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onComposerKeyDown}
                placeholder="记下判断、疑问，或要问 AI 的问题…"
                className="w-full resize-none rounded-[9px] border border-line bg-canvas px-2.5 py-2 text-[12px] leading-relaxed text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
              />
              <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-faint">
                <span>⌘/Ctrl + ↵ 记一条 · ⇧⌘↵ 问 AI</span>
                <span className="num">{draft.length}/4000</span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => void addMemo()}
                  disabled={saving || !draft.trim()}
                >
                  {saving ? '保存中…' : '记一条'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void ask()}
                  disabled={asking || saving}
                >
                  {asking ? '思考中…' : '让 AI 结合备忘回答'}
                </Button>
              </div>
            </footer>
          </aside>
        </>
      ) : null}
    </>
  );
}
