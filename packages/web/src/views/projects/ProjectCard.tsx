import { Button } from '../../components/Button.js';
import { Input } from '../../components/Field.js';
import { lastStage, navigate } from '../../lib/router.js';
import type { Project } from '../../lib/types.js';

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const diff = Date.now() - t;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.round(hours / 24)} 天前`;
}

interface ProjectCardProps {
  project: Project;
  isRenaming: boolean;
  renameText: string;
  updating: boolean;
  duplicating: boolean;
  deleting: boolean;
  onRenameTextChange: (value: string) => void;
  onStartRename: () => void;
  onSubmitRename: () => void;
  onCancelRename: () => void;
  onDuplicate: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
  onPrefetch?: () => void;
}

export function ProjectCard({
  project: p,
  isRenaming,
  renameText,
  updating,
  duplicating,
  deleting,
  onRenameTextChange,
  onStartRename,
  onSubmitRename,
  onCancelRename,
  onDuplicate,
  onToggleArchive,
  onDelete,
  onPrefetch,
}: ProjectCardProps) {
  return (
    <article
      className={`group flex h-full flex-col justify-between rounded-xl border border-line bg-surface shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-float ${
        p.archived ? 'opacity-60 hover:opacity-85' : ''
      }`}
    >
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center justify-between gap-2 text-[10.5px]">
          <span className="num font-mono font-semibold tracking-wider text-faint">
            P–{String(p.id).padStart(2, '0')}
          </span>
          <div className="flex items-center gap-1.5">
            {p.archived ? (
              <span className="rounded-[5px] bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-faint">
                已归档
              </span>
            ) : null}
            {p.brief && p.brief.trim() ? null : (
              <span className="rounded-[5px] bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                缺任务书
              </span>
            )}
            <span className="num text-faint">{timeAgo(p.updated_at ?? p.created_at)}</span>
          </div>
        </div>

        {isRenaming ? (
          <div className="mt-3 flex flex-1 flex-col gap-2">
            <Input
              autoFocus
              value={renameText}
              onChange={(e) => onRenameTextChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSubmitRename();
                if (e.key === 'Escape') onCancelRename();
              }}
              maxLength={80}
              aria-label={`重命名项目 ${p.name}`}
              className="h-8 text-[12px]"
            />
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="primary"
                onClick={onSubmitRename}
                disabled={!renameText.trim() || updating}
              >
                确认
              </Button>
              <Button size="sm" variant="ghost" onClick={onCancelRename} disabled={updating}>
                取消
              </Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => navigate({ name: 'project', projectId: p.id, stage: lastStage(p.id) })}
            onMouseEnter={onPrefetch}
            onFocus={onPrefetch}
            className="mt-2.5 flex flex-1 flex-col text-left focus-visible:outline-none"
          >
            <h2 className="m-0 line-clamp-1 text-[15px] font-semibold tracking-tight text-ink transition-colors group-hover:text-accent">
              {p.name}
            </h2>
            <p className="mt-1.5 line-clamp-2 flex-1 text-[12px] leading-relaxed text-muted">
              {p.brief?.trim() ? p.brief.trim() : '还没有写任务书，点击进入项目工作台开始设计。'}
            </p>
          </button>
        )}

        <div className="mt-3.5 flex items-center gap-2.5 text-[11px] text-faint">
          <span className="num">{p.case_count ?? 0} 案例</span>
          <span className="text-line-strong">·</span>
          <span className="num">{p.zoning_count ?? 0} 分区</span>
          <span className="text-line-strong">·</span>
          <span className="num">{p.image_count ?? 0} 图</span>
        </div>
      </div>

      {isRenaming ? null : (
        <div className="flex items-center justify-between border-t border-line bg-surface-2/50 px-3 py-1.5 text-[11px] text-muted">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={`重命名项目 ${p.name}`}
              onClick={onStartRename}
              disabled={updating}
              className="rounded-md px-2 py-1 transition-colors hover:bg-surface hover:text-ink disabled:opacity-50"
            >
              重命名
            </button>
            <button
              type="button"
              aria-label={`克隆项目 ${p.name}`}
              onClick={onDuplicate}
              disabled={duplicating}
              className="rounded-md px-2 py-1 transition-colors hover:bg-surface hover:text-ink disabled:opacity-50"
            >
              克隆
            </button>
            <button
              type="button"
              aria-label={`${p.archived ? '取消归档' : '归档'}项目 ${p.name}`}
              onClick={onToggleArchive}
              disabled={updating}
              className="rounded-md px-2 py-1 transition-colors hover:bg-surface hover:text-ink disabled:opacity-50"
            >
              {p.archived ? '取消归档' : '归档'}
            </button>
          </div>
          <button
            type="button"
            aria-label={`删除项目 ${p.name}`}
            onClick={onDelete}
            disabled={deleting}
            className="rounded-md px-2 py-1 text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-50"
          >
            删除
          </button>
        </div>
      )}
    </article>
  );
}
