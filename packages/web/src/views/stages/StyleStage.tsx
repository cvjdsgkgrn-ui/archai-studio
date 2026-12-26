import { Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { useCreateStyle, useDeleteStyle, useStyles } from '../../lib/queries.js';

/** 风格评估：分数只是提示，用来确认主调；支持一键交给 Agent 转译立面与材质控制项。 */
export function StyleStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const styles = useStyles(projectId);
  const create = useCreateStyle(projectId);
  const remove = useDeleteStyle(projectId);
  const { askConfirm, dialog } = useConfirmDialog();

  return (
    <SinglePaneLayout>
      <Pane
        role="toolbar"
        eyebrow="规则打分"
        title="评估风格倾向"
        note="按任务书与案例的关键词打分，不调模型"
        bodyClassName="grid gap-3 p-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            onClick={() =>
              create.mutate(
                {},
                {
                  onSuccess: () => notify({ tone: 'ok', title: '已完成六维风格评估' }),
                },
              )
            }
            disabled={create.isPending}
          >
            {create.isPending ? '评估中…' : '评估一次'}
          </Button>
          <span className="text-xs text-faint">同一份任务书每次结果相同——打分是确定性的。</span>
        </div>
        {create.error ? <ErrorNote error={create.error} /> : null}
      </Pane>

      {styles.isPending ? (
        <p className="py-8 text-center text-sm text-faint">读取中…</p>
      ) : styles.error ? (
        <ErrorNote error={styles.error} />
      ) : styles.data.length === 0 ? (
        <Pane role="primary">
          <Empty>还没有评估。</Empty>
          <p className="px-4 pb-5 text-center text-[11px] text-muted">
            点上面的「评估一次」：六维语义打分 + 依据；分数只表示倾向，不是贴标签。
          </p>
        </Pane>
      ) : (
        styles.data.map((s) => (
          <Pane
            key={s.id}
            role="primary"
            eyebrow="风格谱系"
            title={`倾向：${s.leading.join('、') || '中性'}`}
            note={`${s.mode === 'ai' ? 'AI 评分' : '规则评分'} · ${new Date(s.created_at).toLocaleString('zh-CN')}`}
            actions={
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  title="复制评估"
                  onClick={async () => {
                    const lines = [
                      `风格倾向：${s.leading.join('，') || '中性'}（${s.mode} 评分）`,
                      ...s.dims.map(
                        (d) =>
                          `${d.label} ${d.score} 分${d.hits && d.hits.length > 0 ? `：${d.hits.slice(0, 3).join('，')}` : ''}`,
                      ),
                      '',
                      `深化建议：${s.suggestion || '（没有建议）'}`,
                    ];
                    try {
                      await navigator.clipboard.writeText(lines.join('\n'));
                      notify({ tone: 'ok', title: '已复制风格评估' });
                    } catch {
                      // 剪贴板不可用（无权限或非安全上下文）时静默失败
                    }
                  }}
                >
                  复制
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    const ok = await askConfirm({
                      title: '删除风格评估',
                      message: '删除这条评估？',
                      confirmLabel: '删除',
                    });
                    if (ok) {
                      remove.mutate(s.id, {
                        onSuccess: () => notify({ tone: 'ok', title: '已删除风格评估' }),
                      });
                    }
                  }}
                >
                  删除
                </Button>
              </>
            }
            bodyClassName="grid gap-3 p-4"
          >
            <div className="grid gap-1.5">
              {s.dims.map((d) => {
                const max = Math.max(...s.dims.map((x) => x.score), 1);
                return (
                  <div key={d.label} className="flex items-center gap-2 text-xs">
                    <span className="w-20 shrink-0 text-ink">{d.label}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${Math.round((d.score / max) * 100)}%` }}
                      />
                    </div>
                    <span className="num w-8 shrink-0 text-right text-muted">{d.score}</span>
                  </div>
                );
              })}
            </div>
            <Callout tone="info" title="深化建议">
              {s.suggestion || '（没有建议）'}
            </Callout>
          </Pane>
        ))
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {dialog}
    </SinglePaneLayout>
  );
}
