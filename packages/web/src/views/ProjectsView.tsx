import { useMemo, useState } from 'react';
import { Pane } from '../components/AdaptiveLayout.js';
import { Button } from '../components/Button.js';
import { Empty } from '../components/Card.js';
import { useConfirmDialog } from '../components/ConfirmDialog.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { Input, Select } from '../components/Field.js';
import { useWorkspaceUi } from '../components/Notifications.js';
import { PageHead } from '../components/PageHead.js';
import {
  prefetchProjectEntry,
  useCreateProject,
  useDeleteProject,
  useDuplicateProject,
  useOptionalQueryClient,
  useProjects,
  useUpdateProject,
} from '../lib/queries.js';
import { lastStage, navigate } from '../lib/router.js';
import { preloadStage } from './stages/registry.js';
import { ProjectCard } from './projects/ProjectCard.js';
import {
  PROJECT_TEMPLATES,
  ProjectTemplateGrid,
  type ProjectTemplate,
} from './projects/ProjectTemplateGrid.js';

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
  const qc = useOptionalQueryClient();

  const submitRename = (id: number) => {
    const clean = renameText.trim();
    if (!clean) return;
    update.mutate(
      { id, patch: { name: clean } },
      {
        onSuccess: () => {
          setRenaming(null);
          notify({ tone: 'ok', title: '项目已重命名' });
        },
      },
    );
  };

  const submit = () => {
    const clean = name.trim();
    if (!clean) return;
    create.mutate(
      { name: clean },
      {
        onSuccess: (project) => {
          setName('');
          // 新建后直接进入 10 阶段项目工作台，Agent 以右侧浮动弹窗随时协同
          navigate({ name: 'project', projectId: project.id, stage: lastStage(project.id) });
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
          navigate({ name: 'project', projectId: project.id, stage: lastStage(project.id) });
        },
      },
    );
  };

  const createSample = () => createFromTemplate(PROJECT_TEMPLATES[0]!);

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
    <main className="mx-auto w-full max-w-[1360px] px-4 py-6 sm:px-6 sm:py-8">
      <PageHead
        eyebrow="PROJECT WORKSPACE · PROJECTS"
        title="项目"
        description="点开项目进入 10 阶段建筑工作台（场地 → 任务书 → 案例 → 辩论 → 分区 → 体块 → 风格 → 思维链 → 素材 → 深化），随时按 ⌘J 或点击顶栏「✦ Agent」唤出右侧浮动协同弹窗。"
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

      <Pane role="toolbar" className="mt-5" bodyClassName="flex flex-col gap-2 p-3 sm:flex-row">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder="新项目名称（不超过 80 字，回车直接新建并进入项目工作台）"
          maxLength={80}
          aria-label="新项目名称"
        />
        <Button
          variant="primary"
          onClick={submit}
          disabled={!name.trim() || create.isPending}
          className="shrink-0"
        >
          {create.isPending ? '创建中…' : '新建项目'}
        </Button>
      </Pane>

      {showTemplates ? (
        <ProjectTemplateGrid disabled={create.isPending} onSelect={createFromTemplate} />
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
              onChange={(e) =>
                setSortBy((e.target as HTMLSelectElement).value as 'updated' | 'name' | 'id')
              }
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
            <div
              key={i}
              className="h-44 animate-pulse rounded-xl border border-line bg-surface/70 p-4"
            />
          ))}
        </div>
      ) : projects.error ? (
        <div className="mt-4">
          <ErrorNote error={projects.error} />
        </div>
      ) : projects.data.length === 0 ? (
        <Pane role="primary" className="mt-4" bodyClassName="pb-6">
          <Empty>还没有项目。在上面输入名称开始。</Empty>
          <ol className="mx-auto mt-1 max-w-md list-decimal space-y-1.5 pl-5 text-[12px] leading-relaxed text-muted">
            <li>输入项目名，点「新建项目」</li>
            <li>先定场地：边界、出图范围与底图</li>
            <li>写任务书：设计任务 + 基地条件</li>
            <li>依次走：案例 → 辩论 → 分区 → 体块 → 风格 → 思维链 → 素材 → 深化</li>
          </ol>
          <p className="mt-3 text-center text-[11px] text-faint">示例项目名：街角小剧场</p>
          <div className="mt-3 flex justify-center">
            <Button variant="secondary" onClick={createSample}>
              用示例项目开始
            </Button>
          </div>
        </Pane>
      ) : visibleProjects.length === 0 ? (
        <Pane role="primary" className="mt-4">
          <Empty>没有匹配「{search}」的项目。</Empty>
        </Pane>
      ) : (
        <div className="mt-4 grid items-stretch gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {visibleProjects.map((p) => (
            <ProjectCard
              key={p.id}
              project={p}
              isRenaming={renaming === p.id}
              renameText={renameText}
              updating={update.isPending}
              duplicating={duplicate.isPending}
              deleting={remove.isPending}
              onRenameTextChange={setRenameText}
              onStartRename={() => {
                setRenaming(p.id);
                setRenameText(p.name);
              }}
              onSubmitRename={() => submitRename(p.id)}
              onCancelRename={() => setRenaming(null)}
              onDuplicate={() =>
                duplicate.mutate(
                  { id: p.id },
                  {
                    onSuccess: (copy) =>
                      notify({ tone: 'ok', title: `已克隆「${copy.name}」` }),
                  },
                )
              }
              onToggleArchive={() =>
                update.mutate(
                  { id: p.id, patch: { archived: !p.archived } },
                  {
                    onSuccess: () =>
                      notify({
                        tone: 'ok',
                        title: p.archived ? `已取消归档「${p.name}」` : `已归档「${p.name}」`,
                      }),
                  },
                )
              }
              onPrefetch={() => {
                prefetchProjectEntry(qc, p.id);
                preloadStage(lastStage(p.id));
              }}
              onDelete={async () => {
                const ok = await askConfirm({
                  title: '删除项目',
                  message: `删除项目「${p.name}」？它的所有产物会一起删掉。`,
                  confirmLabel: '删除',
                });
                if (ok) {
                  remove.mutate(p.id, {
                    onSuccess: () => notify({ tone: 'ok', title: `已删除「${p.name}」` }),
                  });
                }
              }}
            />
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

      {duplicate.error ? (
        <div className="mt-4">
          <ErrorNote error={duplicate.error} />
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
                projects.data
                  .map((p) => p.updated_at ?? p.created_at ?? '')
                  .sort()
                  .reverse()[0] as string,
              ).toLocaleString('zh-CN')
            : '—'}
        </p>
      ) : null}
      {dialog}
    </main>
  );
}
