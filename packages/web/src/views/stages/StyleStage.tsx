import { Button } from '../../components/Button.js';
import { Card, CardHead, Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { useCreateStyle, useDeleteStyle, useStyles } from '../../lib/queries.js';

/** 风格评估：分数只是提示，用来确认主调。 */
export function StyleStage({ projectId }: { projectId: number }) {
  const styles = useStyles(projectId);
  const create = useCreateStyle(projectId);
  const remove = useDeleteStyle(projectId);
  const { askConfirm, dialog } = useConfirmDialog();

  return (
    <div className="grid max-w-3xl gap-4">
      <Card>
        <CardHead title="评估风格倾向" note="按任务书与案例的关键词打分，不调模型" />
        <div className="flex items-center gap-2 p-4">
          <Button variant="primary" onClick={() => create.mutate({})} disabled={create.isPending}>
            {create.isPending ? '评估中…' : '评估一次'}
          </Button>
          <span className="text-xs text-neutral-400">同一份任务书每次结果相同——打分是确定性的。</span>
        </div>
        {create.error ? <div className="px-4 pb-4"><ErrorNote error={create.error} /></div> : null}
      </Card>

      {styles.isPending ? (
        <p className="py-8 text-center text-sm text-neutral-400">读取中…</p>
      ) : styles.error ? (
        <ErrorNote error={styles.error} />
      ) : styles.data.length === 0 ? (
        <Card>
          <Empty>还没有评估。</Empty>
          <p className="px-4 pb-4 text-[11px] text-muted">
            点上面的「评估风格」：六维语义打分 + 依据；分数只表示倾向，不是贴标签。
          </p>
        </Card>
      ) : (
        styles.data.map((s) => (
          <Card key={s.id}>
            <CardHead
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
                      if (ok) remove.mutate(s.id);
                    }}
                  >
                    删除
                  </Button>
                </>
              }
            />
            <div className="grid gap-3 p-4">
              <div className="grid gap-1.5">
                {s.dims.map((d) => {
                  const max = Math.max(...s.dims.map((x) => x.score), 1);
                  return (
                    <div key={d.label} className="flex items-center gap-2 text-xs">
                      <span className="w-20 shrink-0 text-neutral-600">{d.label}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-100">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${Math.round((d.score / max) * 100)}%` }}
                        />
                      </div>
                      <span className="w-8 shrink-0 text-right tabular-nums text-neutral-500">{d.score}</span>
                    </div>
                  );
                })}
              </div>
              <Callout tone="info" title="深化建议">
                {s.suggestion || '（没有建议）'}
              </Callout>
            </div>
          </Card>
        ))
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {dialog}
    </div>
  );
}
