import { useState } from 'react';
import { Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Textarea } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import {
  useCases,
  useClassifyCase,
  useCreateCase,
  useDeleteCase,
  useMeta,
} from '../../lib/queries.js';

/** 案例：手动录入或抓取；分类有两个维度，支持一键交给 Agent 提炼空间策略与推荐对标。 */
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
  const [showDims, setShowDims] = useState(false);

  const list = cases.data ?? [];
  const classifiedCount = list.filter(
    (c) => Boolean(c.category_shape && c.category_shape !== '待定') || Boolean(c.category_function && c.category_function !== '待定'),
  ).length;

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

  const askAgentRecommend = () => {
    const existing = list.length > 0 ? `已录案例：${list.map((c) => c.title).join('、')}。` : '当前尚未录入案例。';
    openAgentDrawerWithPrompt(
      `${existing}请结合当前项目场地与任务书定位，推荐 2–3 个最值得对标的建筑参考案例，并说明外形结构与功能组织上的借鉴要点`,
      { autoRun: true },
    );
  };

  const askAgentSynthesize = () => {
    const summary = list
      .map((c) => `「${c.title}」（外形：${c.category_shape || '待定'}，功能：${c.category_function || '待定'}）`)
      .join('、');
    openAgentDrawerWithPrompt(
      `请汇总已录案例 ${summary} 的外形结构与功能组织共性，提炼 3 条可直接落到平面分区与三维体块的空间原型策略`,
      { autoRun: true },
    );
  };

  return (
    <SinglePaneLayout>
      <Pane
        role="toolbar"
        eyebrow="阶段 03 · 案例参考"
        title="添加案例"
        note="填标题即可录入；正文与外形/功能分类会直接参与下游风格评估"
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
            <Label hint="可选，自动抓取正文与配图">链接</Label>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
          </div>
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
          <Button variant="primary" size="sm" onClick={submit} disabled={!title.trim() || create.isPending}>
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
      </Pane>

      {cases.isPending ? (
        <p className="py-8 text-center text-sm text-faint">读取中…</p>
      ) : cases.error ? (
        <ErrorNote error={cases.error} />
      ) : list.length === 0 ? (
        <Pane role="primary" bodyClassName="grid gap-3 p-6">
          <Empty>还没有案例。</Empty>
          <p className="mx-auto max-w-md text-center text-xs leading-relaxed text-muted">
            粘贴参考链接或手动录入建筑案例，也可以先让 Agent 根据场地与任务书推荐对标原型。案例为第 3 阶段，可按需跳过。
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
          note={`${list.length} 条参考 · 点击单卡可交由 Agent 拆解空间原型`}
          bodyClassName="grid gap-3 p-4 sm:grid-cols-2"
        >
          {list.map((c, idx) => (
            <article
              key={c.id}
              className="group flex flex-col justify-between rounded-xl border border-line bg-surface-2/40 p-3.5 transition-[border-color,background-color,box-shadow] duration-150 hover:border-line-strong hover:bg-surface hover:shadow-card"
            >
              <div className="grid gap-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="eyebrow num shrink-0">{String(idx + 1).padStart(2, '0')}</span>
                    <h3 className="truncate text-sm font-semibold text-ink">{c.title}</h3>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 text-[10.5px] text-faint">
                    {c.image_count ? (
                      <span className="num rounded-md border border-line bg-surface px-1.5 py-0.5 text-muted">
                        图 {c.image_count}
                      </span>
                    ) : null}
                    {c.source ? <span className="max-w-20 truncate">{c.source}</span> : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded-md border border-line bg-surface px-2 py-0.5 font-medium text-ink">
                    外形：{c.category_shape || '待定'}
                  </span>
                  <span className="rounded-md border border-line bg-surface px-2 py-0.5 font-medium text-ink">
                    功能：{c.category_function || '待定'}
                  </span>
                </div>

                {c.content ? (
                  <p className="line-clamp-3 text-xs leading-relaxed text-muted">{c.content}</p>
                ) : (
                  <p className="text-[11px] italic text-faint">暂无正文描述</p>
                )}
              </div>

              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-line/70 pt-2.5">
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
                <div className="flex items-center gap-1">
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
                      if (ok) remove.mutate(c.id);
                    }}
                    disabled={remove.isPending}
                  >
                    删除
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </Pane>
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {classify.error ? <ErrorNote error={classify.error} /> : null}
      {dialog}
    </SinglePaneLayout>
  );
}
