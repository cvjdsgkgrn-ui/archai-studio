import { useState } from 'react';
import { Button } from '../../components/Button.js';
import { Card, CardHead, Empty } from '../../components/Card.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Select, Textarea } from '../../components/Field.js';
import { download } from '../../lib/api.js';
import { useAppendChain, useChain, useDeleteChain, useMeta, useProject } from '../../lib/queries.js';

/** 思维链：追加式记录。哪一步有依据、哪一步是拍脑袋，全在这里。 */
export function ChainStage({ projectId }: { projectId: number }) {
  const chain = useChain(projectId);
  const meta = useMeta();
  const project = useProject(projectId);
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

  const submit = () => {
    const clean = title.trim();
    if (!clean) return;
    append.mutate(
      { kind, title: clean, body },
      {
        onSuccess: () => {
          setTitle('');
          setBody('');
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
    // 与成果包下载同款：同一个 download()，<a download> 点一下。
    download(url, `chain-${projectId}.md`);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid max-w-3xl gap-4">
      <Card>
        <CardHead title="补一条记录" note="记录判断与依据；工具自动写的记录不在这里" />
        <div className="grid gap-3 p-4">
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
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} aria-label="思维链标题" />
            </div>
          </div>
          <div>
            <Label hint="可选">正文</Label>
            <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} aria-label="思维链正文" />
          </div>
          <div>
            <Button variant="primary" onClick={submit} disabled={!title.trim() || append.isPending}>
              {append.isPending ? '追加中…' : '追加'}
            </Button>
          </div>
          {append.error ? <ErrorNote error={append.error} /> : null}
        </div>
      </Card>

      {chain.isPending ? (
        <p className="py-8 text-center text-sm text-neutral-400">读取中…</p>
      ) : chain.error ? (
        <ErrorNote error={chain.error} />
      ) : chain.data.length === 0 ? (
        <Card>
          <Empty>还没有记录。任何一个阶段生成产物都会自动留下一条。</Empty>
          <p className="-mt-6 pb-8 text-center text-[11px] text-muted">
            不知道从哪开始？先去第 2 阶段 任务书，写下设计任务。
          </p>
        </Card>
      ) : (
        <Card>
          <CardHead
            title="全部记录"
            note={
              kindFilter === 'all'
                ? `${chain.data.length} 条，按时间正序`
                : `${visible.length}/${chain.data.length} 条`
            }
            actions={
              <>
                <Select
                  className="w-28"
                  value={kindFilter}
                  onChange={(e) => setKindFilter((e.target as HTMLSelectElement).value)}
                  options={[
                    { value: 'all', label: '全部' },
                    ...(meta.data?.chainKinds ?? []).map((k) => ({ value: k.key, label: k.label })),
                  ]}
                />
                <Button size="sm" variant="ghost" onClick={exportMarkdown} title="导出为 Markdown 文件">
                  导出 Markdown
                </Button>
              </>
            }
          />
          <ol className="divide-y divide-neutral-100">
            {visible.map((e) => (
              <li key={e.id} className="flex items-start gap-3 px-4 py-2.5">
                <span className="w-6 shrink-0 text-right text-[10px] tabular-nums text-neutral-400">{e.seq}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-1.5">
                    <span className="rounded bg-neutral-100 px-1 text-[10px] leading-4 text-neutral-600">
                      {kindLabel.get(e.kind) ?? e.kind}
                    </span>
                    <span className="truncate text-sm font-medium text-neutral-800">{e.title}</span>
                  </div>
                  {e.body ? (
                    <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-neutral-500">{e.body}</p>
                  ) : null}
                </div>
                <span className="shrink-0 text-[10px] text-faint">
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
                    if (ok) remove.mutate(e.id);
                  }}
                  disabled={remove.isPending}
                  title="删除这条记录"
                >
                  ×
                </Button>
              </li>
            ))}
          </ol>
        </Card>
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {dialog}
    </div>
  );
}
