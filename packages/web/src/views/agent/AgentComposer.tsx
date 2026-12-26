import { STAGES } from '@archai/core';
import { useMemo, useRef, useState } from 'react';
import { useWorkspaceUi } from '../../components/Notifications.js';
import {
  SLASH_COMMANDS,
  getStageActions,
  type SlashCommand,
} from '../../lib/agent-stage-prompts.js';
import { useUploadAttachment } from '../../lib/queries.js';
import type { Attachment, Project } from '../../lib/types.js';

const DEFAULT_QUICK_PROMPTS = [
  { label: '一键自动推进', prompt: '自动推进核心流程：场地、分区、体块与风格' },
  { label: '诊断项目缺口', prompt: '这个项目现在缺什么？' },
  { label: '算一版平面分区', prompt: '读一下场地和任务书，算一版分区' },
  { label: '核算冬至日照', prompt: '算一下 24m 建筑冬至日照影长' },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AgentComposer({
  question,
  onQuestionChange,
  running,
  onSubmit,
  onQuickSend,
  onAbort,
  selectedProject,
  onSelectProject,
  projects,
  activeProjectId,
  attachedStage,
  onClearAttachedStage,
  allowWrite,
  onToggleAllowWrite,
  aiBlocked,
  allowOfflineTools,
  onToggleAllowOfflineTools,
  onOpenAuth,
  showQuickPrompts,
  hideProjectSelect = false,
}: {
  question: string;
  onQuestionChange: (next: string) => void;
  running: boolean;
  onSubmit: (attachments: Attachment[]) => void;
  onQuickSend?: (prompt: string) => void;
  onAbort: () => void;
  selectedProject: string;
  onSelectProject: (next: string) => void;
  projects: Project[];
  activeProjectId: number | null;
  attachedStage?: string | null;
  onClearAttachedStage?: () => void;
  allowWrite: boolean;
  onToggleAllowWrite: (next: boolean) => void;
  aiBlocked: boolean;
  allowOfflineTools: boolean;
  onToggleAllowOfflineTools: (next: boolean) => void;
  onOpenAuth: () => void;
  showQuickPrompts: boolean;
  hideProjectSelect?: boolean;
}) {
  const { notify } = useWorkspaceUi();
  const uploadAttachment = useUploadAttachment(activeProjectId);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [attachedFiles, setAttachedFiles] = useState<Attachment[]>([]);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);

  const attachedMeta = useMemo(
    () => (attachedStage ? STAGES.find((s) => s.key === attachedStage) ?? null : null),
    [attachedStage],
  );

  const stageActions = useMemo(() => getStageActions(attachedStage), [attachedStage]);
  const promptChips = stageActions.length ? stageActions : DEFAULT_QUICK_PROMPTS;

  const slashQuery = question.startsWith('/') ? question.slice(1).trim().toLowerCase() : null;
  const slashMatches = useMemo(() => {
    if (slashQuery === null) return [];
    if (!slashQuery) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (c) =>
        c.command.toLowerCase().includes(slashQuery) ||
        c.label.toLowerCase().includes(slashQuery) ||
        c.description.toLowerCase().includes(slashQuery),
    );
  }, [slashQuery]);
  const showSlashMenu = slashQuery !== null && slashMatches.length > 0 && !running;
  const safeSlashIndex = slashMatches.length ? Math.min(slashIndex, slashMatches.length - 1) : 0;

  const uploadFiles = async (files: File[]) => {
    if (!files.length) return;
    if (!activeProjectId) {
      notify({ tone: 'warn', title: '请先选择工作项目，再上传附件' });
      return;
    }
    setUploadingCount((c) => c + files.length);
    try {
      const uploaded: Attachment[] = [];
      for (const file of files) {
        const res = await uploadAttachment.mutateAsync(file);
        uploaded.push(res);
      }
      setAttachedFiles((prev) => [...prev, ...uploaded]);
      notify({
        tone: 'ok',
        title:
          uploaded.length === 1
            ? `已上传附件「${uploaded[0]!.name}」`
            : `已上传 ${uploaded.length} 个附件`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: '上传附件失败',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setUploadingCount((c) => Math.max(0, c - files.length));
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePickFiles = () => {
    if (!activeProjectId) {
      notify({ tone: 'warn', title: '请先选择工作项目，再上传附件' });
      return;
    }
    fileInputRef.current?.click();
  };

  const handleApplySlash = (cmd: SlashCommand) => {
    setSlashIndex(0);
    onQuestionChange(cmd.prompt);
    textareaRef.current?.focus();
  };

  const canSend =
    (Boolean(question.trim()) || attachedFiles.length > 0) && !running && uploadingCount === 0;

  const triggerSend = () => {
    if (!canSend) return;
    const pending = attachedFiles;
    setAttachedFiles([]);
    onSubmit(pending);
  };

  return (
    <div className="relative shrink-0 pt-2">
      {showQuickPrompts ? (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {attachedMeta ? (
            <span className="text-[10.5px] font-medium text-faint">
              {attachedMeta.label}建议：
            </span>
          ) : null}
          {promptChips.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={running}
              onClick={() => {
                if (onQuickSend) onQuickSend(item.prompt);
                else onQuestionChange(item.prompt);
              }}
              title={item.prompt}
              className="rounded-full border border-line bg-surface-2/80 px-2.5 py-1 text-[11px] text-muted transition-colors hover:border-accent/60 hover:bg-surface hover:text-ink disabled:opacity-50"
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {showSlashMenu ? (
        <div
          role="listbox"
          aria-label="专业建筑快捷指令"
          className="absolute inset-x-0 bottom-full z-20 mb-2 max-h-60 overflow-auto rounded-xl border border-line-strong bg-surface p-1.5 shadow-float"
        >
          <div className="px-2 py-1 text-[10px] font-medium text-faint">
            建筑设计快捷指令 · ↑↓ 选择 · Enter 填入 · Esc 关闭
          </div>
          {slashMatches.map((cmd, idx) => {
            const active = idx === safeSlashIndex;
            return (
              <button
                key={cmd.command}
                type="button"
                role="option"
                aria-selected={active}
                onMouseEnter={() => setSlashIndex(idx)}
                onClick={() => handleApplySlash(cmd)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                  active ? 'bg-accent-soft text-ink' : 'text-ink hover:bg-surface-2'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11.5px] font-semibold text-accent">
                      {cmd.command}
                    </span>
                    <span className="text-[12px] font-medium text-ink">{cmd.label}</span>
                  </div>
                  <div className="truncate text-[11px] text-muted">{cmd.description}</div>
                </div>
                <span className="shrink-0 text-[10px] text-faint">↵</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* 主流 Agent 统一对话框：支持 Enter 发送、Shift+Enter 换行、/ 快捷指令、拖放与粘贴上传 */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const files = Array.from(e.dataTransfer?.files ?? []);
          if (files.length) void uploadFiles(files);
        }}
        className={`relative rounded-2xl border bg-surface shadow-[0_2px_10px_rgba(28,27,24,0.04)] transition-all focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15 ${
          dragging ? 'border-accent ring-2 ring-accent/25' : 'border-line-strong'
        }`}
      >
        {dragging ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-accent-soft/90 text-xs font-semibold text-accent">
            松手即可上传图纸 / PDF / 资料到当前项目
          </div>
        ) : null}

        {attachedFiles.length > 0 || uploadingCount > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line/70 px-3 pb-2 pt-2.5">
            {attachedFiles.map((att) => (
              <span
                key={att.id}
                className="inline-flex max-w-[220px] items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2 py-1 text-[11px] text-ink"
              >
                <span className="truncate font-medium">{att.name}</span>
                <span className="num shrink-0 text-[10px] text-faint">
                  {formatFileSize(att.size)}
                </span>
                <button
                  type="button"
                  aria-label={`移除附件 ${att.name}`}
                  onClick={() =>
                    setAttachedFiles((prev) => prev.filter((item) => item.id !== att.id))
                  }
                  className="shrink-0 rounded px-0.5 text-muted hover:text-danger"
                >
                  ×
                </button>
              </span>
            ))}
            {uploadingCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2 py-1 text-[11px] text-muted">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
                上传中（{uploadingCount}）…
              </span>
            ) : null}
          </div>
        ) : null}

        <textarea
          ref={textareaRef}
          aria-label="下达设计指令"
          rows={2}
          value={question}
          onChange={(e) => {
            onQuestionChange(e.target.value);
            setSlashIndex(0);
          }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData?.files ?? []);
            if (files.length) {
              e.preventDefault();
              void uploadFiles(files);
            }
          }}
          onKeyDown={(e) => {
            if (showSlashMenu) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSlashIndex((i) => (i + 1) % slashMatches.length);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                const hit = slashMatches[safeSlashIndex];
                if (hit) handleApplySlash(hit);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                onQuestionChange('');
                return;
              }
            }
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              triggerSend();
            }
          }}
          placeholder="给 Agent 发消息…（Enter 发送 · Shift+Enter 换行 · 输入 / 唤出建筑专业指令 · 拖入或粘贴图纸上传）"
          className="block max-h-40 min-h-[56px] w-full resize-none bg-transparent px-3.5 pb-1.5 pt-3 text-[13.5px] leading-relaxed text-ink outline-none placeholder:text-faint"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              aria-label="选择要上传的文件"
              onChange={(e) => void uploadFiles(Array.from(e.target.files ?? []))}
            />
            <button
              type="button"
              aria-label="上传附件"
              title={
                activeProjectId
                  ? '上传图纸、PDF 或参考资料到当前项目（也支持拖入或粘贴）'
                  : '请先选择工作项目后再上传'
              }
              onClick={handlePickFiles}
              disabled={uploadingCount > 0}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface-2 text-ink transition-colors hover:border-line-strong hover:bg-surface disabled:opacity-50"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 5v14M5 12h14"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>

            <button
              type="button"
              aria-label="打开快捷指令"
              title="输入 / 查看全部建筑专业指令"
              onClick={() => {
                onQuestionChange('/');
                textareaRef.current?.focus();
              }}
              className="inline-flex h-8 items-center justify-center rounded-full border border-line bg-surface-2 px-2.5 font-mono text-[11px] font-semibold text-muted transition-colors hover:border-line-strong hover:bg-surface hover:text-ink"
            >
              / 指令
            </button>

            {hideProjectSelect ? null : (
              <select
                aria-label="工作项目"
                value={selectedProject}
                onChange={(e) => onSelectProject(e.target.value)}
                className="h-8 max-w-[160px] truncate rounded-full border border-line bg-surface-2 px-2.5 text-[11.5px] font-medium text-ink outline-none transition-colors hover:border-line-strong focus:border-accent"
              >
                <option value="">不指定项目</option>
                {projects.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            {attachedMeta ? (
              <span className="inline-flex h-8 items-center gap-1 rounded-full border border-accent/40 bg-accent-soft/70 px-2.5 text-[11px] font-medium text-accent">
                <span>
                  上下文：{attachedMeta.index}. {attachedMeta.label}
                </span>
                {onClearAttachedStage ? (
                  <button
                    type="button"
                    aria-label="清除阶段上下文"
                    onClick={onClearAttachedStage}
                    className="rounded px-0.5 hover:bg-accent/15"
                  >
                    ×
                  </button>
                ) : null}
              </span>
            ) : null}

            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface-2/80 px-2.5 text-[11px] text-ink transition-colors hover:border-line-strong">
              <input
                type="checkbox"
                checked={allowWrite}
                onChange={(e) => onToggleAllowWrite(e.target.checked)}
                className="h-3.5 w-3.5 accent-accent"
              />
              <span>允许落库</span>
            </label>

            {aiBlocked ? (
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface-2/80 px-2.5 text-[11px] text-ink transition-colors hover:border-line-strong">
                <input
                  type="checkbox"
                  checked={allowOfflineTools}
                  onChange={(e) => onToggleAllowOfflineTools(e.target.checked)}
                  className="h-3.5 w-3.5 accent-accent"
                />
                <span>离线工具路由</span>
              </label>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {running ? (
              <button
                type="button"
                aria-label="停止运行"
                title="停止当前运行"
                onClick={onAbort}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-danger text-surface shadow-sm transition-opacity hover:opacity-90"
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 12 12"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <rect x="2" y="2" width="8" height="8" rx="1.5" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                aria-label="发送"
                title="发送（Enter）"
                disabled={!canSend}
                onClick={triggerSend}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-accent text-surface shadow-sm transition-all hover:bg-accent-strong disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-faint disabled:shadow-none"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M12 19V5M12 5l-6 6M12 5l6 6"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            )}
          </div>
        </div>
      </div>

      {aiBlocked ? (
        <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-faint">
          <span>{allowOfflineTools ? '当前使用本机确定性工具路由' : '当前处于离线模式'}</span>
          <button type="button" onClick={onOpenAuth} className="text-accent hover:underline">
            登录 / 配 Key 解锁大模型 →
          </button>
        </div>
      ) : null}
    </div>
  );
}
