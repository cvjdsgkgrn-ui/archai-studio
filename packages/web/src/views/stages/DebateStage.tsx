import { useState } from 'react';
import { Button } from '../../components/Button.js';
import { Card, CardHead, Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input } from '../../components/Field.js';
import { useCreateDebate, useDebates, useDeleteDebate } from '../../lib/queries.js';

const STANCE_LABEL: Record<string, string> = { support: '倾向支持', oppose: '倾向反对', neutral: '中立' };

/** 辩论：四个维度同时给支持与反对，再收敛成一句结论。 */
export function DebateStage({ projectId }: { projectId: number }) {
  const debates = useDebates(projectId);
  const create = useCreateDebate(projectId);
  const remove = useDeleteDebate(projectId);
  const [direction, setDirection] = useState('');
  const { askConfirm, dialog } = useConfirmDialog();

  const submit = () => {
    const clean = direction.trim();
    if (!clean) return;
    create.mutate({ direction: clean }, { onSuccess: () => setDirection('') });
  };

  return (
    <div className="grid max-w-4xl gap-4">
      <Card>
        <CardHead title="发起辩论" note="写一个你想推进的方向，四个维度会同时给出支持与反对" />
        <div className="flex gap-2 p-4">
          <Input
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
            }}
            placeholder="例：把中庭作为组织的核心"
            maxLength={300}
          />
          <Button variant="primary" onClick={submit} disabled={!direction.trim() || create.isPending}>
            {create.isPending ? '生成中…' : '发起'}
          </Button>
        </div>
        {create.error ? <div className="px-4 pb-4"><ErrorNote error={create.error} /></div> : null}
      </Card>

      {debates.isPending ? (
        <p className="py-8 text-center text-sm text-neutral-400">读取中…</p>
      ) : debates.error ? (
        <ErrorNote error={debates.error} />
      ) : debates.data.length === 0 ? (
        <Card>
          <Empty>还没有辩论。</Empty>
          <div className="px-4 pb-6 text-center text-[11px] text-muted">
            在上面写一个想推进的方向，四个维度会同时给支持和反对；辩论是第 4 阶段，可跳过。
          </div>
        </Card>
      ) : (
        debates.data.map((d) => {
          // 离线模板必须显眼标注：那些句子读起来像真判断
          const offline = d.model === 'offline' || d.rounds.some((r) => r.offline);
          return (
            <Card key={d.id}>
              <CardHead
                title={d.direction || '（未命名方向）'}
                note={`${d.rounds.length} 个维度 · 置信度 ${d.confidence} · ${new Date(d.created_at).toLocaleString('zh-CN')}`}
                actions={
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="复制辩论"
                      onClick={async () => {
                        const lines: string[] = [d.direction];
                        for (const r of d.rounds) {
                          lines.push(
                            `【${r.dimension}｜${STANCE_LABEL[r.stance] ?? r.stance} · 权重 ${r.weight}】`,
                          );
                          lines.push(`支持：${r.pro}`);
                          lines.push(`反对：${r.con}`);
                        }
                        lines.push('');
                        lines.push(`结论：${d.resolution}`);
                        try {
                          await navigator.clipboard.writeText(lines.join('\n'));
                        } catch {
                          // 剪贴板不可用时静默失败，不打断阅读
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
                          title: '删除辩论',
                          message: '删除这条辩论？',
                          confirmLabel: '删除',
                        });
                        if (ok) remove.mutate(d.id);
                      }}
                    >
                      删除
                    </Button>
                  </>
                }
              />
              <div className="grid gap-3 p-4">
                {offline ? (
                  <Callout tone="warn" title="离线示例">
                    这条是用模板生成的，不是真实模型输出。要真实评审请在「设置 → AI」配置 API Key。
                  </Callout>
                ) : null}
                <div className="grid gap-2">
                  {d.rounds.map((r) => (
                    <div key={r.dimension} className="rounded-md border border-neutral-200">
                      <div className="flex items-center justify-between border-b border-neutral-100 px-3 py-1.5">
                        <span className="text-xs font-medium text-neutral-800">{r.dimension}</span>
                        <span className="text-[10px] text-neutral-400">
                          {STANCE_LABEL[r.stance] ?? r.stance} · 权重 {r.weight}
                        </span>
                      </div>
                      <div className="grid gap-1.5 px-3 py-2 text-xs leading-relaxed">
                        <div className="flex gap-1.5">
                          <span className="shrink-0 rounded bg-success-soft px-1 text-[10px] leading-5 text-success">
                            支持
                          </span>
                          <span className="text-neutral-700">{r.pro}</span>
                        </div>
                        <div className="flex gap-1.5">
                          <span className="shrink-0 rounded bg-danger-soft px-1 text-[10px] leading-5 text-danger">
                            反对
                          </span>
                          <span className="text-neutral-700">{r.con}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <Callout tone="ok" title="结论">
                  {d.resolution}
                </Callout>
              </div>
            </Card>
          );
        })
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {dialog}
    </div>
  );
}
