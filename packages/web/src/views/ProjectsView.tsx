import { useState } from 'react';
import { Button } from '../components/Button.js';
import { Card, Empty } from '../components/Card.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { Input } from '../components/Field.js';
import { PageHead } from '../components/PageHead.js';
import { useCreateProject, useDeleteProject, useProjects, useUpdateProject } from '../lib/queries.js';
import { navigate } from '../lib/router.js';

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

export function ProjectsView() {
  const [includeArchived, setIncludeArchived] = useState(false);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameText, setRenameText] = useState('');
  const projects = useProjects(includeArchived);
  const create = useCreateProject();
  const remove = useDeleteProject();
  const update = useUpdateProject();

  const submitRename = (id: number) => {
    const clean = renameText.trim();
    if (!clean) return;
    update.mutate({ id, patch: { name: clean } }, { onSuccess: () => setRenaming(null) });
  };

  const submit = () => {
    const clean = name.trim();
    if (!clean) return;
    create.mutate(
      { name: clean },
      {
        onSuccess: (project) => {
          setName('');
          // 新建后直接进项目：这一步几乎必然是要写任务书
          navigate({ name: 'project', projectId: project.id, stage: 'brief' });
        },
      },
    );
  };

  const createSample = () => {
    create.mutate(
      {
        name: '街角小剧场（示例）',
        brief: '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。',
        site: '基地 60m×40m，南侧临街。',
        site_data: { width: 60, depth: 40, street: '南侧' },
      },
      {
        onSuccess: (project) => {
          setName('');
          navigate({ name: 'project', projectId: project.id, stage: 'brief' });
        },
      },
    );
  };

  return (
    <main className="mx-auto w-full max-w-[920px] px-4 py-6 sm:px-6 sm:py-8">
      <PageHead
        eyebrow="PROJECT INDEX"
        title="项目"
        description="每个项目是一条完整的推导链：任务书 → 案例 → 辩论 → 分区 → 体块 → 风格 → 思维链 → 素材。数据都存在本机。"
        actions={
          <label className="flex h-9 items-center gap-2 rounded-[9px] border border-line bg-surface px-3 text-[11px] text-muted">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            含已归档
          </label>
        }
      />

      <div className="mt-5 flex flex-col gap-2 rounded-xl border border-line bg-surface p-3 shadow-card sm:flex-row">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder="新项目名称（不超过 80 字）"
          maxLength={80}
          aria-label="新项目名称"
        />
        <Button variant="primary" onClick={submit} disabled={!name.trim() || create.isPending} className="shrink-0">
          {create.isPending ? '创建中…' : '新建项目'}
        </Button>
      </div>
      {create.error ? (
        <div className="mt-3">
          <ErrorNote error={create.error} />
        </div>
      ) : null}

      {projects.isPending ? (
        <p className="py-10 text-center text-[12px] text-faint">读取中…</p>
      ) : projects.error ? (
        <div className="mt-4">
          <ErrorNote error={projects.error} />
        </div>
      ) : projects.data.length === 0 ? (
        <Card className="mt-4">
          <Empty>还没有项目。在上面输入名称开始。</Empty>
          <ol className="mx-auto mt-2 max-w-md list-decimal space-y-1 pl-5 text-[12px] leading-relaxed text-muted">
            <li>输入项目名，点「新建项目」</li>
            <li>写任务书：设计任务 + 基地条件</li>
            <li>依次走：案例 → 辩论 → 分区 → 体块 → 风格 → 思维链 → 深化</li>
          </ol>
          <p className="mt-2 text-center text-[11px] text-faint">示例项目名：街角小剧场</p>
          <div className="mt-3 flex justify-center">
            <Button variant="secondary" onClick={createSample}>用示例项目开始</Button>
          </div>
        </Card>
      ) : (
        <div className="mt-4 grid gap-2">
          {projects.data.map((p) => (
            <div
              key={p.id}
              className={`group rounded-xl border border-line bg-surface shadow-card transition-colors hover:border-line-strong ${
                p.archived ? 'opacity-55 hover:opacity-80' : ''
              }`}
            >
              <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                {renaming === p.id ? (
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <Input
                      autoFocus
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') submitRename(p.id);
                        if (e.key === 'Escape') setRenaming(null);
                      }}
                      maxLength={80}
                      aria-label={`重命名项目 ${p.name}`}
                      className="h-8 text-[12px]"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => submitRename(p.id)}
                      disabled={!renameText.trim() || update.isPending}
                    >
                      确认
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRenaming(null)} disabled={update.isPending}>
                      取消
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate({ name: 'project', projectId: p.id, stage: 'brief' })}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-baseline gap-2">
                      <span className="truncate text-[13px] font-semibold tracking-tight">{p.name}</span>
                      {p.archived ? (
                        <span className="shrink-0 rounded-[5px] bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-faint">
                          已归档
                        </span>
                      ) : null}
                      {p.brief && p.brief.trim() ? null : (
                        <span className="shrink-0 rounded-[5px] bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold text-[#92400e]">
                          缺任务书
                        </span>
                      )}
                    </div>
                    <div className="mt-1 line-clamp-1 text-[11.5px] leading-relaxed text-muted">
                      {p.brief?.trim() ? p.brief.trim() : '（还没有写任务书）'}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-faint">
                      <span className="num">案例 {p.case_count ?? 0}</span>
                      <span className="num">分区 {p.zoning_count ?? 0}</span>
                      <span className="num">图 {p.image_count ?? 0}</span>
                      <span className="text-line-strong">·</span>
                      <span>P–{String(p.id).padStart(2, '0')}</span>
                    </div>
                  </button>
                )}

                <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                  <span className="num text-[10.5px] text-faint">{timeAgo(p.updated_at ?? p.created_at)}</span>
                  {renaming === p.id ? null : (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`重命名项目 ${p.name}`}
                        onClick={() => {
                          setRenaming(p.id);
                          setRenameText(p.name);
                        }}
                        disabled={update.isPending}
                      >
                        重命名
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${p.archived ? '取消归档' : '归档'}项目 ${p.name}`}
                        onClick={() => update.mutate({ id: p.id, patch: { archived: !p.archived } })}
                        disabled={update.isPending}
                      >
                        {p.archived ? '取消归档' : '归档'}
                      </Button>
                    </div>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    aria-label={`删除项目 ${p.name}`}
                    onClick={() => {
                      if (confirm(`删除项目「${p.name}」？它的所有产物会一起删掉。`)) remove.mutate(p.id);
                    }}
                    disabled={remove.isPending}
                  >
                    删除
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {remove.error ? (
        <div className="mt-4">
          <ErrorNote error={remove.error} />
        </div>
      ) : null}

      {update.error ? (
        <div className="mt-4">
          <ErrorNote error={update.error} />
        </div>
      ) : null}

      {projects.data?.length ? (
        <p className="mt-4 text-[10.5px] text-faint">
          共 {projects.data.length} 个项目 · 最近更新{' '}
          {projects.data
            .map((p) => p.updated_at ?? p.created_at ?? '')
            .sort()
            .reverse()[0]
            ? new Date(
                projects.data.map((p) => p.updated_at ?? p.created_at ?? '').sort().reverse()[0] as string,
              ).toLocaleString('zh-CN')
            : '—'}
        </p>
      ) : null}
    </main>
  );
}
