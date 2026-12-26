import { useState } from 'react';
import { Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Textarea } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import {
  useCases,
  useClassifyCase,
  useCreateCase,
  useDeleteCase,
  useMeta,
} from '../../lib/queries.js';

/** 案例：手动录入或抓取；分类有两个维度，支持一键交给 Agent 提炼空间策略。 */
export function CasesStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const cases = useCases(projectId);
  const meta = useMeta();
  const create = useCreateCase(projectId);
  const remove = useDeleteCase(projectId);
  const classify = useClassifyCase(projectId);
  const { askConfirm, dialog } = useConfirmDialog();

  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [content, setContent] = useState('');

  const submit = () => {
    const clean = title.trim();
    if (!clean) return;
    create.mutate(
      { title: clean, url: url.trim(), content, note: '' },
      {
        onSuccess: () => {
          setTitle('');
          setUrl('');
          setContent('');
          notify({ tone: 'ok', title: `已添加案例「${clean}」` });
        },
      },
    );
  };

  return (
    <SinglePaneLayout>
      <Pane
        role="toolbar"
        eyebrow="录入"
        title="添加案例"
        note="填标题即可；正文与分类会影响后面的风格评估"
        bodyClassName="grid gap-3 p-4"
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
            <Label hint="可选">链接</Label>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
          </div>
        </div>
        <div>
          <Label hint="可选，描述外形与空间组织">正文</Label>
          <Textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="例：单一体块的整体盒子，封闭立面，中庭串联公共空间。"
          />
        </div>
        <div>
          <Button variant="primary" onClick={submit} disabled={!title.trim() || create.isPending}>
            {create.isPending ? '添加中…' : '添加'}
          </Button>
        </div>
        {create.error ? <ErrorNote error={create.error} /> : null}
      </Pane>

      <Callout tone="info" title="关于分类">
        分类只按关键词打分，不调模型。外形结构：{(meta.data?.shapeDims ?? []).join(' / ') || '…'}
        ；功能组织：
        {(meta.data?.functionDims ?? []).join(' / ') || '…'}。没有线索时两项都是「待定」——这是刻意的，不硬套。
      </Callout>

      {cases.isPending ? (
        <p className="py-8 text-center text-sm text-faint">读取中…</p>
      ) : cases.error ? (
        <ErrorNote error={cases.error} />
      ) : cases.data.length === 0 ? (
        <Pane role="primary">
          <Empty>还没有案例。</Empty>
          <p className="px-4 pb-5 text-center text-[11px] text-muted">
            贴一个链接（ArchDaily 等）或手动录入；抓取后会自动提取正文与图。案例是第 3 阶段，可跳过。
          </p>
        </Pane>
      ) : (
        <Pane role="primary" eyebrow="案例库" title="已录入案例" note={`${cases.data.length} 条`}>
          <ul className="divide-y divide-line">
            {cases.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-ink">{c.title}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded bg-surface-2 px-1.5 py-0.5 text-ink">
                      外形：{c.category_shape || '待定'}
                    </span>
                    <span className="rounded bg-surface-2 px-1.5 py-0.5 text-ink">
                      功能：{c.category_function || '待定'}
                    </span>
                    {c.image_count ? (
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 text-ink">
                        图 {c.image_count}
                      </span>
                    ) : null}
                    {c.source ? <span className="text-faint">{c.source}</span> : null}
                  </div>
                  {c.content ? (
                    <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">
                      {c.content}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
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
                      if (ok) remove.mutate(c.id);
                    }}
                    disabled={remove.isPending}
                  >
                    删除
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Pane>
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {classify.error ? <ErrorNote error={classify.error} /> : null}
      {dialog}
    </SinglePaneLayout>
  );
}
