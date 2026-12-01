import { useState } from 'react';
import { Button } from '../components/Button.js';
import { Card, Empty } from '../components/Card.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { Input } from '../components/Field.js';
import { useCreateProject, useDeleteProject, useProjects } from '../lib/queries.js';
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
  const projects = useProjects(includeArchived);
  const create = useCreateProject();
  const remove = useDeleteProject();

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

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-8">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">项目</h1>
          <p className="mt-1 text-sm text-neutral-500">
            每个项目从这里走完八个阶段：任务书 → 案例 → 辩论 → 分区 → 体块 → 风格 → 思维链 → 素材。
          </p>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-neutral-500">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
            className="h-3.5 w-3.5"
          />
          含已归档
        </label>
      </div>

      <div className="mb-5 flex gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder="新项目名称（不超过 80 字）"
          maxLength={80}
        />
        <Button variant="primary" onClick={submit} disabled={!name.trim() || create.isPending}>
          {create.isPending ? '创建中…' : '新建'}
        </Button>
      </div>
      {create.error ? <div className="mb-4"><ErrorNote error={create.error} /></div> : null}

      {projects.isPending ? (
        <p className="py-10 text-center text-sm text-neutral-400">读取中…</p>
      ) : projects.error ? (
        <ErrorNote error={projects.error} />
      ) : projects.data.length === 0 ? (
        <Card>
          <Empty>还没有项目。在上面输入名称开始。</Empty>
        </Card>
      ) : (
        <div className="grid gap-2">
          {projects.data.map((p) => (
            <Card key={p.id} className="group">
              <div className="flex items-center gap-4 px-4 py-3">
                <button
                  type="button"
                  onClick={() => navigate({ name: 'project', projectId: p.id, stage: 'brief' })}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-baseline gap-2">
                    <span className="truncate text-sm font-medium">{p.name}</span>
                    {p.brief && p.brief.trim() ? null : (
                      <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">
                        缺任务书
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-neutral-500">
                    {p.brief?.trim() ? p.brief.trim().slice(0, 80) : '（还没有写任务书）'}
                  </div>
                </button>
                <div className="flex shrink-0 items-center gap-3 text-xs text-neutral-400">
                  <span>案例 {p.case_count ?? 0}</span>
                  <span>分区 {p.zoning_count ?? 0}</span>
                  <span>图 {p.image_count ?? 0}</span>
                  <span className="w-16 text-right">{timeAgo(p.updated_at ?? p.created_at)}</span>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      if (confirm(`删除项目「${p.name}」？它的所有产物会一起删掉。`)) remove.mutate(p.id);
                    }}
                    disabled={remove.isPending}
                  >
                    删除
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      {remove.error ? <div className="mt-4"><ErrorNote error={remove.error} /></div> : null}
    </main>
  );
}
