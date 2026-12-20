import { useMemo, useState } from 'react';
import { Button } from '../components/Button.js';
import { Card, Empty } from '../components/Card.js';
import { useConfirmDialog } from '../components/ConfirmDialog.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { Input, Select } from '../components/Field.js';
import { useWorkspaceUi } from '../components/Notifications.js';
import { PageHead } from '../components/PageHead.js';
import {
  useCreateProject,
  useDeleteProject,
  useDuplicateProject,
  useProjects,
  useUpdateProject,
} from '../lib/queries.js';
import { lastStage, navigate } from '../lib/router.js';

interface ProjectTemplate {
  id: string;
  label: string;
  summary: string;
  name: string;
  brief: string;
  site: string;
  site_data: { width: number; depth: number; street: string };
}

const TEMPLATES: ProjectTemplate[] = [
  {
    id: 'theater',
    label: '街角小剧场',
    summary: '60×40 m · 演艺与公共前厅',
    name: '街角小剧场（模板）',
    brief: '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。',
    site: '基地 60m×40m，南侧临街。',
    site_data: { width: 60, depth: 40, street: 'south' },
  },
  {
    id: 'museum',
    label: '滨水美术馆',
    summary: '72×50 m · 展陈与滨水广场',
    name: '滨水美术馆（模板）',
    brief: '社区艺术馆。核心展厅 900㎡、临展厅 420㎡、公共门厅 360㎡、学术报告厅 260㎡、咖啡书店 160㎡。',
    site: '基地 72m×50m，南侧临街，西侧有河道。',
    site_data: { width: 72, depth: 50, street: 'south' },
  },
  {
    id: 'library',
    label: '社区图书馆',
    summary: '54×38 m · 阅览与共享中庭',
    name: '社区图书馆（模板）',
    brief: '社区图书馆。开放阅览区 750㎡、少儿馆 280㎡、门厅展廊 220㎡、研讨自习 180㎡。',
    site: '基地 54m×38m，东侧临街，北侧邻社区公园。',
    site_data: { width: 54, depth: 38, street: 'east' },
  },
];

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
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'name' | 'id'>('updated');
  const [showTemplates, setShowTemplates] = useState(false);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameText, setRenameText] = useState('');
  const projects = useProjects(includeArchived);
  const create = useCreateProject();
  const remove = useDeleteProject();
  const update = useUpdateProject();
  const duplicate = useDuplicateProject();
  const { askConfirm, dialog } = useConfirmDialog();
  const { notify } = useWorkspaceUi();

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
          // 新建后直接进入该项目的主 Agent 工作台（10 阶段作为附属流程同步可调）
          navigate({ name: 'agent', projectId: project.id });
        },
      },
    );
  };

  const createFromTemplate = (tpl: ProjectTemplate) => {
    create.mutate(
      {
        name: tpl.name,
        brief: tpl.brief,
        site: tpl.site,
        site_data: tpl.site_data,
      },
      {
        onSuccess: (project) => {
          setName('');
          notify({ tone: 'ok', title: `已从「${tpl.label}」创建项目` });
          navigate({ name: 'agent', projectId: project.id });
        },
      },
    );
  };

  const createSample = () => createFromTemplate(TEMPLATES[0]!);

  const visibleProjects = useMemo(() => {
    const list = [...(projects.data ?? [])];
    const q = search.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            String(p.brief ?? '').toLowerCase().includes(q) ||
            String(p.site ?? '').toLowerCase().includes(q),
        )
      : list;
    filtered.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'zh-CN');
      if (sortBy === 'id') return b.id - a.id;
      const ta = new Date(a.updated_at ?? a.created_at ?? 0).getTime();
      const tb = new Date(b.updated_at ?? b.created_at ?? 0).getTime();
      return tb - ta;
    });
    return filtered;
  }, [projects.data, search, sortBy]);

  return (
    <main className="mx-auto w-full max-w-[1080px] px-4 py-6 sm:px-6 sm:py-8">
      <PageHead
        eyebrow="AGENT WORKSPACE · PROJECTS"
        title="项目"
        description="以 Agent 工作台为主线调度设计任务；10 阶段流程（场地 → 任务书 → 案例 → 辩论 → 分区 → 体块 → 风格 → 思维链 → 素材 → 深化）作为可随时点开精调的附属面板。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={showTemplates ? 'primary' : 'secondary'}
              onClick={() => setShowTemplates((v) => !v)}
            >
              {showTemplates ? '收起模板' : '方案模板'}
            </Button>
            <label className="flex h-8 cursor-pointer items-center gap-2 rounded-[9px] border border-line bg-surface px-3 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
                className="h-3.5 w-3.5 accent-accent"
              />
              含已归档
            </label>
          </div>
        }
      />

      <div className="mt-5 flex flex-col gap-2 rounded-xl border border-line bg-surface p-3 shadow-card sm:flex-row">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder="新项目名称（不超过 80 字，回车直接新建并进入 Agent 工作台）"
          maxLength={80}
          aria-label="新项目名称"
        />
        <Button variant="primary" onClick={submit} disabled={!name.trim() || create.isPending} className="shrink-0">
          {create.isPending ? '创建中…' : '新建项目'}
        </Button>
      </div>

      {showTemplates ? (
        <div className="mt-3 grid gap-2.5 rounded-xl border border-line bg-surface p-3.5 shadow-card sm:grid-cols-3">
          {TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              disabled={create.isPending}
              onClick={() => createFromTemplate(tpl)}
              className="group flex flex-col justify-between rounded-xl border border-line bg-surface-2/80 p-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-accent hover:bg-surface hover:shadow-card"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-ink">{tpl.label}</span>
                  <span className="text-[11px] text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink">
                    →
                  </span>
                </div>
                <div className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{tpl.summary}</div>
              </div>
              <div className="mt-3 flex items-center gap-1.5 text-[10px] font-medium text-faint">
                <span className="rounded bg-surface px-1.5 py-0.5 text-muted">
                  {tpl.site_data.width}×{tpl.site_data.depth}m
                </span>
                <span>一键建档</span>
              </div>
            </button>
          ))}
        </div>
      ) : null}

      {(projects.data?.length ?? 0) > 0 ? (
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <Input
              aria-label="筛选项目"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="按项目名称、任务书或场地条件搜索…"
              className="h-8 text-xs"
            />
          </div>
          <div className="w-40 shrink-0">
            <Select
              aria-label="排序方式"
              value={sortBy}
              onChange={(e) => setSortBy((e.target as HTMLSelectElement).value as 'updated' | 'name' | 'id')}
              options={[
                { value: 'updated', label: '按最近更新' },
                { value: 'name', label: '按名称排序' },
                { value: 'id', label: '按创建顺序' },
              ]}
            />
          </div>
        </div>
      ) : null}
      {create.error ? (
        <div className="mt-3">
          <ErrorNote error={create.error} />
        </div>
      ) : null}

      {projects.isPending ? (
        <div className="mt-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl border border-line bg-surface/70 p-4" />
          ))}
        </div>
      ) : projects.error ? (
        <div className="mt-4">
          <ErrorNote error={projects.error} />
        </div>
      ) : projects.data.length === 0 ? (
        <Card className="mt-4 pb-6">
          <Empty>还没有项目。在上面输入名称开始。</Empty>
          <ol className="mx-auto mt-1 max-w-md list-decimal space-y-1.5 pl-5 text-[12px] leading-relaxed text-muted">
            <li>输入项目名，点「新建项目」</li>
            <li>先定场地：边界、出图范围与底图</li>
            <li>写任务书：设计任务 + 基地条件</li>
            <li>依次走：案例 → 辩论 → 分区 → 体块 → 风格 → 思维链 → 素材 → 深化</li>
          </ol>
          <p className="mt-3 text-center text-[11px] text-faint">示例项目名：街角小剧场</p>
          <div className="mt-3 flex justify-center">
            <Button variant="secondary" onClick={createSample}>用示例项目开始</Button>
          </div>
        </Card>
      ) : visibleProjects.length === 0 ? (
        <Card className="mt-4">
          <Empty>没有匹配「{search}」的项目。</Empty>
        </Card>
      ) : (
        <div className="mt-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {visibleProjects.map((p) => (
            <article
              key={p.id}
              className={`group flex flex-col justify-between rounded-xl border border-line bg-surface shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-float ${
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

                {renaming === p.id ? (
                  <div className="mt-3 flex flex-col gap-2">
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
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => submitRename(p.id)}
                        disabled={!renameText.trim() || update.isPending}
                      >
                        确认
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRenaming(null)} disabled={update.isPending}>
                        取消
                      </Button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate({ name: 'agent', projectId: p.id })}
                    className="mt-2.5 flex flex-1 flex-col text-left focus-visible:outline-none"
                  >
                    <h2 className="m-0 line-clamp-1 text-[15px] font-semibold tracking-tight text-ink transition-colors group-hover:text-accent">
                      {p.name}
                    </h2>
                    <p className="mt-1.5 line-clamp-2 flex-1 text-[12px] leading-relaxed text-muted">
                      {p.brief?.trim() ? p.brief.trim() : '还没有写任务书，点击进入 Agent 工作台直接起稿。'}
                    </p>
                  </button>
                )}

                <div className="mt-3.5 flex items-center justify-between gap-2 text-[11px] text-faint">
                  <div className="flex items-center gap-2.5">
                    <span className="num">{p.case_count ?? 0} 案例</span>
                    <span className="text-line-strong">·</span>
                    <span className="num">{p.zoning_count ?? 0} 分区</span>
                    <span className="text-line-strong">·</span>
                    <span className="num">{p.image_count ?? 0} 图</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`进入项目 ${p.name} 十阶段面板`}
                    onClick={() => navigate({ name: 'project', projectId: p.id, stage: lastStage(p.id) })}
                    className="rounded-md border border-line bg-surface-2 px-2 py-0.5 text-[10.5px] font-medium text-ink transition-colors hover:border-accent hover:bg-accent hover:text-surface"
                  >
                    10 阶段 ↗
                  </button>
                </div>
              </div>

              {renaming === p.id ? null : (
                <div className="flex items-center justify-between border-t border-line bg-surface-2/50 px-3 py-1.5 text-[11px] text-muted">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`重命名项目 ${p.name}`}
                      onClick={() => {
                        setRenaming(p.id);
                        setRenameText(p.name);
                      }}
                      disabled={update.isPending}
                      className="rounded-md px-2 py-1 transition-colors hover:bg-surface hover:text-ink disabled:opacity-50"
                    >
                      重命名
                    </button>
                    <button
                      type="button"
                      aria-label={`克隆项目 ${p.name}`}
                      onClick={() =>
                        duplicate.mutate(
                          { id: p.id },
                          {
                            onSuccess: (copy) =>
                              notify({ tone: 'ok', title: `已克隆「${copy.name}」` }),
                          },
                        )
                      }
                      disabled={duplicate.isPending}
                      className="rounded-md px-2 py-1 transition-colors hover:bg-surface hover:text-ink disabled:opacity-50"
                    >
                      克隆
                    </button>
                    <button
                      type="button"
                      aria-label={`${p.archived ? '取消归档' : '归档'}项目 ${p.name}`}
                      onClick={() => update.mutate({ id: p.id, patch: { archived: !p.archived } })}
                      disabled={update.isPending}
                      className="rounded-md px-2 py-1 transition-colors hover:bg-surface hover:text-ink disabled:opacity-50"
                    >
                      {p.archived ? '取消归档' : '归档'}
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label={`删除项目 ${p.name}`}
                    onClick={async () => {
                      const ok = await askConfirm({
                        title: '删除项目',
                        message: `删除项目「${p.name}」？它的所有产物会一起删掉。`,
                        confirmLabel: '删除',
                      });
                      if (ok) remove.mutate(p.id);
                    }}
                    disabled={remove.isPending}
                    className="rounded-md px-2 py-1 text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                  >
                    删除
                  </button>
                </div>
              )}
            </article>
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
        <p className="mt-5 text-[10.5px] text-faint">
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
      {dialog}
    </main>
  );
}
