import { Pane } from '../../../components/AdaptiveLayout.js';
import { ErrorNote } from '../../../components/ErrorNote.js';
import type { HistoryRead } from './deepen-types.js';

export function DeepenHistoryPane({
  isLoading,
  historyRead,
  error,
}: {
  isLoading: boolean;
  historyRead?: HistoryRead;
  error: unknown;
}) {
  return (
    <Pane
      role="supporting"
      eyebrow="HISTORY"
      title="判定历史"
      note="本机留档，最多看 20 次"
      className="flex h-full min-h-0 flex-col"
      bodyClassName="grid content-start gap-3 p-3.5"
    >
      {isLoading ? <div className="text-[12px] text-faint">读取中…</div> : null}
      {historyRead ? (
        historyRead.runs.length === 0 ? (
          <>
            <div className="text-[12px] text-faint">还没有判定记录。</div>
            <div className="text-[11px] text-muted">
              填一次回校实际值并点判定，这里会留一条历史。
            </div>
          </>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-[11px] text-muted">
                <tr className="border-b border-line">
                  <th className="whitespace-nowrap py-1.5 pr-2 font-medium">时间</th>
                  <th className="whitespace-nowrap py-1.5 pr-1.5 text-right font-medium" title="总判据数">
                    共
                  </th>
                  <th className="whitespace-nowrap py-1.5 pr-1.5 text-right font-medium" title="通过">
                    通过
                  </th>
                  <th className="whitespace-nowrap py-1.5 pr-1.5 text-right font-medium" title="未通过">
                    未过
                  </th>
                  <th className="whitespace-nowrap py-1.5 text-right font-medium" title="答不上来（未填实测值）">
                    待测
                  </th>
                </tr>
              </thead>
              <tbody>
                {historyRead.runs.map((run) => (
                  <tr key={String(run.id)} className="border-b border-line/60">
                    {/* createdAt 原样显示：不在前端格式化，免得和留档时区对不上。 */}
                    <td className="py-1.5 pr-2 text-[11px] tabular-nums text-muted">{run.createdAt}</td>
                    <td className="py-1.5 pr-1.5 text-right tabular-nums text-muted">
                      {String(run.summary.total)}
                    </td>
                    <td className="py-1.5 pr-1.5 text-right tabular-nums text-success">
                      {String(run.summary.pass)}
                    </td>
                    <td className="py-1.5 pr-1.5 text-right tabular-nums text-danger">
                      {String(run.summary.fail)}
                    </td>
                    <td className="py-1.5 text-right tabular-nums text-muted">
                      {String(run.summary.unanswered)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}
      {error ? <ErrorNote error={error} /> : null}
    </Pane>
  );
}
