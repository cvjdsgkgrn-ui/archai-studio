import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Textarea } from '../../components/Field.js';
import { IconUpload } from '../../components/Icons.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import {
  useCases,
  useClassifyCase,
  useCreateCase,
  useDeleteCase,
  useFetchCase,
  useMeta,
  useProject,
  useUpdateCase,
  useUpdateProject,
  useUploadAttachment,
} from '../../lib/queries.js';
import type { Case } from '../../lib/types.js';
import { CaseComparePanel } from './cases/CaseComparePanel.js';
import { CaseDiscoveryPanel } from './cases/CaseDiscoveryPanel.js';
import { CaseEditModal } from './cases/CaseEditModal.js';
import {
  buildCaseStrategySync,
  normalizeCaseMeta,
  resolveCaseCoverSrc,
} from './cases/case-workbench.js';

/** 案例：承接场地与任务书提取双语关键词、多源爬虫初筛入库、单页抓取/传图录入、封面预览与横向对比转译。 */
export function CasesStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const qc = useQueryClient();
  const project = useProject(projectId);
  const cases = useCases(projectId);
  const meta = useMeta();
  const create = useCreateCase(projectId);
  const fetchUrl = useFetchCase(projectId);
  const updateCase = useUpdateCase(projectId);
  const remove = useDeleteCase(projectId);
  const classify = useClassifyCase(projectId);
  const uploadAttachment = useUploadAttachment(projectId);
  const updateProject = useUpdateProject();
  const { askConfirm, dialog } = useConfirmDialog();

  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [content, setContent] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [showDims, setShowDims] = useState(false);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [editingCase, setEditingCase] = useState<Case | null>(null);
  const [brokenCardCovers, setBrokenCardCovers] = useState<Set<number>>(new Set());
  const coverFileRef = useRef<HTMLInputElement | null>(null);

  const list = cases.data ?? [];
  const classifiedCount = list.filter(
    (c) =>
      Boolean(c.category_shape && c.category_shape !== '待定') ||
      Boolean(c.category_function && c.category_function !== '待定'),
  ).length;

  const submit = () => {
    const clean = title.trim();
    if (!clean) return;
    create.mutate(
      {
        title: clean,
        url: url.trim(),
        content,
        note: '',
        ...(coverUrl.trim() ? { coverUrl: coverUrl.trim() } : {}),
      },
      {
        onSuccess: () => {
          setTitle('');
          setUrl('');
          setContent('');
          setCoverUrl('');
          notify({ tone: 'ok', title: `已添加案例「${clean}」` });
        },
      },
    );
  };

  const handleFetchByUrl = () => {
    const cleanUrl = url.trim();
    if (!cleanUrl) return;
    fetchUrl.mutate(cleanUrl, {
      onSuccess: (res) => {
        setTitle('');
        setUrl('');
        setContent('');
        setCoverUrl('');
        notify({
          tone: 'ok',
          title: `已抓取案例「${res.case.title}」`,
          detail: res.images > 0 ? `提取配图 ${res.images} 张` : undefined,
        });
      },
    });
  };

  const handleUploadNewCover = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const att = await uploadAttachment.mutateAsync(file);
      setCoverUrl(att.url);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[a-z0-9]+$/i, ''));
      }
      notify({ tone: 'ok', title: '已上传参考图作为封面' });
    } catch {
      notify({ tone: 'warn', title: '封面图上传失败，请重试' });
    }
  };

  const handleUploadEditCover = async (file: File): Promise<string | null> => {
    try {
      const att = await uploadAttachment.mutateAsync(file);
      notify({ tone: 'ok', title: '已上传新封面图' });
      return att.url;
    } catch {
      notify({ tone: 'warn', title: '封面图上传失败' });
      return null;
    }
  };

  const toggleCompare = (id: number) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) {
        notify({ tone: 'warn', title: '最多同时横向对比 4 个案例' });
        return prev;
      }
      return [...prev, id];
    });
  };

  const compareCases = list.filter((c) => compareIds.includes(c.id));

  const handleSyncStrategies = (selected: Case[]) => {
    const currentSiteData =
      project.data?.site_data && typeof project.data.site_data === 'object'
        ? project.data.site_data
        : {};
    const { strategies, nextBriefSpec, addedChecklistCount } = buildCaseStrategySync(
      selected,
      currentSiteData,
    );
    updateProject.mutate(
      {
        id: projectId,
        patch: {
          site_data: {
            ...currentSiteData,
            caseStrategies: strategies,
            briefSpec: nextBriefSpec,
          },
        },
      },
      {
        onSuccess: () => {
          notify({
            tone: 'ok',
            title: `已沉淀 ${strategies.length} 条案例策略`,
            detail:
              addedChecklistCount > 0
                ? `并同步追加 ${addedChecklistCount} 项到任务书待办表`
                : '下游风格/分区/体块已可引用',
          });
        },
      },
    );
  };

  const askAgentRecommend = () => {
    const existing =
      list.length > 0
        ? `已录案例：${list.map((c) => c.title).join('、')}。`
        : '当前尚未录入案例。';
    openAgentDrawerWithPrompt(
      `${existing}请结合当前项目场地与任务书定位，推荐 2–3 个最值得对标的建筑参考案例，并说明外形结构与功能组织上的借鉴要点`,
      { autoRun: true },
    );
  };

  const askAgentSynthesize = () => {
    const summary = list
      .map(
        (c) =>
          `「${c.title}」（外形：${c.category_shape || '待定'}，功能：${c.category_function || '待定'}）`,
      )
      .join('、');
    openAgentDrawerWithPrompt(
      `请汇总已录案例 ${summary} 的外形结构与功能组织共性，提炼 3 条可直接落到平面分区与三维体块的空间原型策略`,
      { autoRun: true },
    );
  };

  return (
    <SinglePaneLayout>
      {/* 01 · AI 爬虫与候选初筛池 */}
      <Pane
        role="primary"
        eyebrow="阶段 03 · 案例参考 · AI 检索初筛"
        title="多源案例抓取与候选初筛池"
        note="承接场地与任务书自动提取中英双语关键词；候选先初筛，勾选满意的再采纳入库"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="secondary" onClick={askAgentRecommend}>
              让 Agent 推荐对标
            </Button>
            {list.length > 0 ? (
              <Button size="sm" variant="ghost" onClick={askAgentSynthesize}>
                提炼空间原型
              </Button>
            ) : null}
          </div>
        }
        bodyClassName="p-4"
      >
        <CaseDiscoveryPanel
          projectId={projectId}
          project={project.data}
          onAdopted={(count, skipped) => {
            void qc.invalidateQueries({ queryKey: ['cases', projectId] });
            void qc.invalidateQueries({ queryKey: ['overview', projectId] });
            void qc.invalidateQueries({ queryKey: ['chain', projectId] });
            notify({
              tone: 'ok',
              title: `已采纳 ${count} 个案例进入项目库`,
              detail: skipped > 0 ? `自动跳过 ${skipped} 个重复项` : undefined,
            });
          }}
          onStylePromptToAgent={(prompt) =>
            openAgentDrawerWithPrompt(
              `用户期望的参考风格与空间意象为：「${prompt}」。请结合当前场地与任务书，推荐 3 个对标建筑案例并给出中英文检索词与可借鉴的空间策略。`,
              { autoRun: true },
            )
          }
        />
      </Pane>

      {/* 02 · 手动录入 / 单页 URL 抓取 / 上传参考图建案例 */}
      <Pane
        role="toolbar"
        eyebrow="补充录入"
        title="添加案例"
        note="支持直接抓取单篇链接、上传本地参考图做封面，或手动录入正文"
        bodyClassName="grid gap-3.5 p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>标题</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例：某美术馆"
              maxLength={200}
            />
          </div>
          <div>
            <Label hint="粘贴具体文章页链接可一键抓取正文与配图">链接</Label>
            <div className="flex gap-1.5">
              <Input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://…"
                className="flex-1"
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={!url.trim() || fetchUrl.isPending}
                onClick={handleFetchByUrl}
              >
                {fetchUrl.isPending ? '抓取中…' : '抓网页'}
              </Button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={coverFileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => void handleUploadNewCover(e)}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={uploadAttachment.isPending}
            onClick={() => coverFileRef.current?.click()}
          >
            <IconUpload size={13} />
            <span>{uploadAttachment.isPending ? '上传中…' : '上传参考图作为封面'}</span>
          </Button>
          {coverUrl ? (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] text-accent-strong">
              已绑定封面图
            </span>
          ) : null}
        </div>

        <div>
          <Label hint="可选，描述体量形态、立面与空间组织">正文</Label>
          <Textarea
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="例：单一体块的整体盒子，封闭立面，中庭串联公共空间。"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
            <span>
              已录 <strong className="num font-semibold text-ink">{list.length}</strong> 例
            </span>
            <span className="text-line-strong">·</span>
            <span>
              已归类 <strong className="num font-semibold text-ink">{classifiedCount}</strong> 例
            </span>
            <button
              type="button"
              onClick={() => setShowDims((v) => !v)}
              aria-expanded={showDims}
              className="rounded px-1.5 py-0.5 text-[11px] text-faint transition-colors hover:bg-surface-2 hover:text-ink"
            >
              {showDims ? '收起分类维度' : '分类维度说明'}
            </button>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={submit}
            disabled={!title.trim() || create.isPending}
          >
            {create.isPending ? '添加中…' : '添加'}
          </Button>
        </div>
        {showDims ? (
          <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/60 px-3 py-2.5 text-[11.5px] leading-relaxed text-muted">
            <div>
              <span className="font-medium text-ink">外形结构：</span>
              {(meta.data?.shapeDims ?? []).join(' / ') || '…'}
            </div>
            <div>
              <span className="font-medium text-ink">功能组织：</span>
              {(meta.data?.functionDims ?? []).join(' / ') || '…'}
            </div>
            <div className="text-[11px] text-faint">
              规则分类只按关键词打分，没有足够线索时保留「待定」，不硬套标签。
            </div>
          </div>
        ) : null}
        {create.error ? <ErrorNote error={create.error} /> : null}
        {fetchUrl.error ? <ErrorNote error={fetchUrl.error} /> : null}
      </Pane>

      {/* 03 · 横向对比矩阵（选中 2–4 例时展开） */}
      <CaseComparePanel
        cases={compareCases}
        syncing={updateProject.isPending}
        onSyncStrategies={handleSyncStrategies}
        onClearCompare={() => setCompareIds([])}
      />

      {/* 04 · 正式案例库（建筑档案卡 + 封面预览） */}
      {cases.isPending ? (
        <p className="py-8 text-center text-sm text-faint">读取中…</p>
      ) : cases.error ? (
        <ErrorNote error={cases.error} />
      ) : list.length === 0 ? (
        <Pane role="primary" bodyClassName="grid gap-3 p-6">
          <Empty>还没有案例。</Empty>
          <p className="mx-auto max-w-md text-center text-xs leading-relaxed text-muted">
            点击上方「AI 抓取并初筛候选」快速筛出对标原型，或粘贴链接、上传参考图手动录入。案例为第 3 阶段，可按需跳过。
          </p>
          <div className="flex justify-center pt-1">
            <Button size="sm" variant="secondary" onClick={askAgentRecommend}>
              让 Agent 推荐对标案例
            </Button>
          </div>
        </Pane>
      ) : (
        <Pane
          role="primary"
          eyebrow="建筑档案卡"
          title="已录入案例"
          note={`${list.length} 条参考 · 勾选 2–4 张卡可展开横向对比矩阵并转译到任务书待办`}
          bodyClassName="grid gap-3 p-4 sm:grid-cols-2"
        >
          {list.map((c, idx) => {
            const cMeta = normalizeCaseMeta(c.external_meta);
            const coverSrc = brokenCardCovers.has(c.id) ? '' : resolveCaseCoverSrc(c);
            const inCompare = compareIds.includes(c.id);
            const archiveLine = [cMeta.architect, cMeta.location, cMeta.area, cMeta.year]
              .filter(Boolean)
              .join(' · ');

            return (
              <article
                key={c.id}
                className={
                  inCompare
                    ? 'group flex flex-col justify-between rounded-xl border border-accent bg-surface p-3.5 shadow-card transition-[border-color,background-color,box-shadow] duration-150'
                    : 'group flex flex-col justify-between rounded-xl border border-line bg-surface-2/40 p-3.5 transition-[border-color,background-color,box-shadow] duration-150 hover:border-line-strong hover:bg-surface hover:shadow-card'
                }
              >
                <div className="grid gap-2.5">
                  {coverSrc ? (
                    <div className="aspect-[16/10] w-full overflow-hidden rounded-lg border border-line bg-surface-2">
                      <img
                        src={coverSrc}
                        alt={c.title}
                        loading="lazy"
                        className="h-full w-full object-cover"
                        onError={() =>
                          setBrokenCardCovers((prev) => new Set(prev).add(c.id))
                        }
                      />
                    </div>
                  ) : null}

                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="eyebrow num shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <h3 className="truncate text-sm font-semibold text-ink">{c.title}</h3>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 text-[10.5px] text-faint">
                      {c.image_count ? (
                        <span className="num rounded-md border border-line bg-surface px-1.5 py-0.5 text-muted">
                          图 {c.image_count}
                        </span>
                      ) : null}
                      {c.source ? <span className="max-w-24 truncate">{c.source}</span> : null}
                    </div>
                  </div>

                  {archiveLine ? (
                    <p className="text-[11px] text-faint">{archiveLine}</p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded-md border border-line bg-surface px-2 py-0.5 font-medium text-ink">
                      外形：{c.category_shape || '待定'}
                    </span>
                    <span className="rounded-md border border-line bg-surface px-2 py-0.5 font-medium text-ink">
                      功能：{c.category_function || '待定'}
                    </span>
                    {(c.tags ?? []).slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] text-muted"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>

                  {c.content ? (
                    <p className="line-clamp-3 text-xs leading-relaxed text-muted">{c.content}</p>
                  ) : (
                    <p className="text-[11px] italic text-faint">暂无正文描述</p>
                  )}

                  {cMeta.takeaways ? (
                    <p className="rounded-md bg-accent-soft/50 px-2.5 py-1.5 text-[11px] text-accent-strong">
                      借鉴要点：{cMeta.takeaways}
                    </p>
                  ) : null}
                </div>

                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-line/70 pt-2.5">
                  <div className="flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted hover:text-ink">
                      <input
                        type="checkbox"
                        checked={inCompare}
                        onChange={() => toggleCompare(c.id)}
                        className="accent-accent"
                      />
                      <span>对比</span>
                    </label>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        openAgentDrawerWithPrompt(
                          `请拆解参考案例「${c.title}」（外形：${c.category_shape || '待定'}，功能：${c.category_function || '待定'}）的空间组织、流线与体量特征，并说明如何转译到当前项目的分区与体块中`,
                          { autoRun: true },
                        )
                      }
                    >
                      Agent 拆解
                    </Button>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setEditingCase(c)}>
                      编辑拆解
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="复制案例"
                      onClick={async () => {
                        const lines = [c.title];
                        if (c.source) lines.push(`来源 ${c.source}`);
                        lines.push(
                          `外形：${c.category_shape || '待定'} | 功能：${c.category_function || '待定'}`,
                        );
                        if (c.image_count) lines.push(`配图 ${c.image_count} 张`);
                        if (c.content) lines.push('', c.content);
                        try {
                          await navigator.clipboard.writeText(lines.join('\n'));
                          notify({ tone: 'ok', title: '已复制案例摘要' });
                        } catch {
                          // 剪贴板不可用时静默失败，不打断录入流程
                        }
                      }}
                    >
                      复制
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        classify.mutate(c.id, {
                          onSuccess: () => notify({ tone: 'ok', title: '已重新分类' }),
                        })
                      }
                      disabled={classify.isPending}
                    >
                      重新分类
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={async () => {
                        const ok = await askConfirm({
                          title: '删除案例',
                          message: `删除案例「${c.title}」？`,
                          confirmLabel: '删除',
                        });
                        if (ok) {
                          setCompareIds((prev) => prev.filter((x) => x !== c.id));
                          remove.mutate(c.id);
                        }
                      }}
                      disabled={remove.isPending}
                    >
                      删除
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </Pane>
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {classify.error ? <ErrorNote error={classify.error} /> : null}
      {editingCase ? (
        <CaseEditModal
          item={editingCase}
          shapeDims={meta.data?.shapeDims ?? []}
          functionDims={meta.data?.functionDims ?? []}
          saving={updateCase.isPending}
          uploadingCover={uploadAttachment.isPending}
          onUploadCover={handleUploadEditCover}
          onSave={(patch) => {
            updateCase.mutate(
              { id: editingCase.id, patch },
              {
                onSuccess: () => {
                  setEditingCase(null);
                  notify({ tone: 'ok', title: '已更新案例档案与拆解' });
                },
              },
            );
          }}
          onClose={() => setEditingCase(null)}
        />
      ) : null}
      {dialog}
    </SinglePaneLayout>
  );
}
