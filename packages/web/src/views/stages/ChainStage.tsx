import { useMemo, useState } from 'react';
import { Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Select, Textarea } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import { download } from '../../lib/api.js';
import {
  auditFullChainDeliverables,
  buildDesignDossierMarkdown,
} from '../../lib/deliverable-bundle.js';
import { downloadTextFile } from '../../lib/floor-plan-export.js';
import {
  useAppendChain,
  useAssets,
  useAttachments,
  useChain,
  useDeleteChain,
  useMassings,
  useMeta,
  useProject,
  useStyles,
  useZonings,
} from '../../lib/queries.js';

/** 思维链与第 10 阶段全链路复盘：追加式记录 + 10 阶段闭环验收与汇报收官。 */
export function ChainStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const chain = useChain(projectId);
  const meta = useMeta();
  const project = useProject(projectId);
  const zonings = useZonings(projectId);
  const massings = useMassings(projectId);
  const styles = useStyles(projectId);
  const assets = useAssets(projectId);
  const attachments = useAttachments(projectId);
  const append = useAppendChain(projectId);
  const remove = useDeleteChain(projectId);
  const { askConfirm, dialog } = useConfirmDialog();
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const [kind, setKind] = useState('note');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [kindFilter, setKindFilter] = useState('all');

  const kindLabel = new Map((meta.data?.chainKinds ?? []).map((k) => [k.key, k.label]));

  /** 本地筛选：只看某一类记录，不改变后端查询与导出范围。 */
  const entries = chain.data ?? [];
  const visible = kindFilter === 'all' ? entries : entries.filter((e) => e.kind === kindFilter);

  const fullChainCtx = useMemo(
    () => ({
      project: project.data,
      zonings: zonings.data ?? [],
      massings: massings.data ?? [],
      styles: styles.data ?? [],
      assets: assets.data ?? [],
      attachments: attachments.data ?? [],
    }),
    [project.data, zonings.data, massings.data, styles.data, assets.data, attachments.data],
  );

  const fullChainAudit = useMemo(
    () => auditFullChainDeliverables(fullChainCtx),
    [fullChainCtx],
  );

  const submit = () => {
    const clean = title.trim();
    if (!clean) return;
    append.mutate(
      { kind, title: clean, body },
      {
        onSuccess: () => {
          setTitle('');
          setBody('');
          notify({ tone: 'ok', title: '已追加到思维链' });
        },
      },
    );
  };

  /** 导出整条思维链为 Markdown：一条记录一个二级标题，标题下是正文与本地时间。 */
  const exportMarkdown = async () => {
    const lines: string[] = [`# ${project.data?.name ?? `项目 ${projectId}`} 思维链`];
    for (const e of chain.data ?? []) {
      lines.push('', `## ${kindLabel.get(e.kind) ?? e.kind} · #${e.seq} ${e.title}`);
      if (e.body) lines.push('', e.body);
      lines.push('', `· ${new Date(e.created_at).toLocaleString('zh-CN')}`);
    }
    const md = `${lines.join('\n')}\n`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    download(url, `chain-${projectId}.md`);
    URL.revokeObjectURL(url);
    notify({ tone: 'ok', title: '已导出思维链 Markdown' });
  };

  /** 导出第 10 阶段全链路闭环复盘与完整决策手册。 */
  const exportFullReviewMarkdown = () => {
    const dossier = buildDesignDossierMarkdown(fullChainCtx);
    const chainLines = [
      '',
      '## 完整思维链与决策审计记录',
      '',
      ...(entries.length > 0
        ? entries.map(
            (e) =>
              `- **#${e.seq} [${kindLabel.get(e.kind) ?? e.kind}] ${e.title}**（${new Date(e.created_at).toLocaleString('zh-CN')}）${e.body ? `\n  ${e.body}` : ''}`,
          )
        : ['（暂无手工或自动思维链记录）']),
    ];
    downloadTextFile(
      `${dossier}\n${chainLines.join('\n')}\n`,
      `full-chain-review-${projectId}.md`,
      'text/markdown;charset=utf-8',
    );
    notify({ tone: 'ok', title: '已导出全链路闭环复盘手册（.MD）' });
  };

  const askAgentPresentationOutline = () => {
    const readyList = fullChainAudit.checks
      .filter((c) => c.status === 'ready')
      .map((c) => `${c.label}（${c.summary}）`)
      .join('；');
    const pendingList = fullChainAudit.missingLabels.join('、');
    openAgentDrawerWithPrompt(
      `项目「${project.data?.name ?? `项目 ${projectId}`}」全链路完备度 ${fullChainAudit.scorePct}%（${fullChainAudit.readyCount}/${fullChainAudit.totalCount} 项完全就绪），累计沉淀 ${entries.length} 条设计决策。已就绪维度：${readyList || '暂无'}。${pendingList ? `待补齐维度：${pendingList}。` : ''}请为我生成一份面向甲方/评审专家的《全链路建筑方案汇报 PPT 大纲与答辩 Q&A 预案》，突出基地回应、平面与体块推演逻辑、场地环境与五立面材质策略以及落地指标。`,
      { autoRun: true },
    );
  };

  return (
    <SinglePaneLayout>
      <Pane
        role="primary"
        eyebrow="STAGE 08 · 全链路复盘与思维链"
        title="全链路设计复盘与汇报大纲"
        note={`10 阶段全链路完备度 ${fullChainAudit.scorePct}%（${fullChainAudit.readyCount}/${fullChainAudit.totalCount} 项就绪）· 思维链记录 ${entries.length} 条`}
        actions={
          <>
            <Button size="sm" variant="primary" onClick={askAgentPresentationOutline}>
              ✦ 生成方案汇报大纲（Agent）
            </Button>
            <Button size="sm" variant="secondary" onClick={exportFullReviewMarkdown}>
              导出全链路复盘手册 (.MD)
            </Button>
          </>
        }
        bodyClassName="grid gap-3 p-4"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {fullChainAudit.checks.map((c) => (
            <span
              key={c.key}
              title={c.summary}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                c.status === 'ready'
                  ? 'border-success/35 bg-success-soft text-success'
                  : c.status === 'partial'
                    ? 'border-warning/35 bg-warning-soft text-warning'
                    : 'border-line bg-surface-2/60 text-faint'
              }`}
            >
              <span>{c.status === 'ready' ? '✓' : c.status === 'partial' ? '◐' : '○'}</span>
              <span>{c.label}</span>
            </span>
          ))}
        </div>
      </Pane>

      <Pane
        role="toolbar"
        eyebrow="手动追加"
        title="补一条记录"
        note="记录判断与依据；工具自动写的记录不在这里（⌘/Ctrl+Enter 快速追加）"
        bodyClassName="grid gap-3 p-4"
      >
        <div className="flex gap-2">
          <div className="w-32">
            <Label>类型</Label>
            <Select
              value={kind}
              onChange={(e) => setKind((e.target as HTMLSelectElement).value)}
              options={(meta.data?.chainKinds ?? []).map((k) => ({ value: k.key, label: k.label }))}
            />
          </div>
          <div className="flex-1">
            <Label>标题</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  submit();
                }
              }}
              maxLength={200}
              aria-label="思维链标题"
            />
          </div>
        </div>
        <div>
          <Label hint="可选">正文</Label>
          <Textarea
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
            aria-label="思维链正文"
          />
        </div>
        <div>
          <Button variant="primary" onClick={submit} disabled={!title.trim() || append.isPending}>
            {append.isPending ? '追加中…' : '追加'}
          </Button>
        </div>
        {append.error ? <ErrorNote error={append.error} /> : null}
      </Pane>

      {chain.isPending ? (
        <p className="py-8 text-center text-sm text-faint">读取中…</p>
      ) : chain.error ? (
        <ErrorNote error={chain.error} />
      ) : chain.data.length === 0 ? (
        <Pane role="primary">
          <Empty>还没有记录。任何一个阶段生成产物都会自动留下一条。</Empty>
          <p className="-mt-4 pb-6 text-center text-[11px] text-muted">
            不知道从哪开始？先去第 2 阶段 任务书，写下设计任务。
          </p>
        </Pane>
      ) : (
        <Pane
          role="primary"
          eyebrow="决策记录"
          title="全部记录"
          note={
            kindFilter === 'all'
              ? `${chain.data.length} 条，按时间正序`
              : `${visible.length}/${chain.data.length} 条`
          }
          actions={
            <>
              <div className="w-28 shrink-0">
                <Select
                  className="h-7 text-xs"
                  value={kindFilter}
                  onChange={(e) => setKindFilter((e.target as HTMLSelectElement).value)}
                  options={[
                    { value: 'all', label: '全部' },
                    ...(meta.data?.chainKinds ?? []).map((k) => ({ value: k.key, label: k.label })),
                  ]}
                />
              </div>
              <Button size="sm" variant="ghost" onClick={exportMarkdown} title="导出为 Markdown 文件">
                导出 Markdown
              </Button>
            </>
          }
        >
          <ol className="divide-y divide-line">
            {visible.map((e) => (
              <li key={e.id} className="flex items-start gap-3 px-4 py-2.5">
                <span className="num w-6 shrink-0 text-right text-[10px] text-faint">{e.seq}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-1.5">
                    <span className="rounded bg-surface-2 px-1 text-[10px] leading-4 text-muted">
                      {kindLabel.get(e.kind) ?? e.kind}
                    </span>
                    <span className="truncate text-sm font-medium text-ink">{e.title}</span>
                  </div>
                  {e.body ? (
                    <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-muted">
                      {e.body}
                    </p>
                  ) : null}
                </div>
                <span className="num shrink-0 text-[10px] text-faint">
                  {new Date(e.created_at).toLocaleString('zh-CN')}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const text = [e.title, e.body].filter(Boolean).join('\n');
                    try {
                      await navigator.clipboard.writeText(text);
                      setCopiedId(e.id);
                      setTimeout(() => setCopiedId((cur) => (cur === e.id ? null : cur)), 1500);
                    } catch {
                      // 剪贴板不可用（无权限或非安全上下文）时静默失败
                    }
                  }}
                  title="复制记录"
                >
                  {copiedId === e.id ? '已复制' : '复制'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const ok = await askConfirm({
                      title: '删除思维链记录',
                      message: `删除「${e.title}」？删后不可恢复。`,
                      confirmLabel: '删除',
                      tone: 'danger',
                    });
                    if (ok) {
                      remove.mutate(e.id, {
                        onSuccess: () => notify({ tone: 'ok', title: '已删除思维链记录' }),
                      });
                    }
                  }}
                  disabled={remove.isPending}
                  title="删除这条记录"
                >
                  ×
                </Button>
              </li>
            ))}
          </ol>
        </Pane>
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {dialog}
    </SinglePaneLayout>
  );
}
