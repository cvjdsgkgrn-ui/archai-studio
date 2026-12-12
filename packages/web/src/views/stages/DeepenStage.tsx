import { useQuery } from '@tanstack/react-query';
import { Card, CardHead } from '../../components/Card.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { api } from '../../lib/api.js';

/** GET /projects/:id/deepen 的响应。契约字段固定，页面只负责显示，不在这里改形状。 */
interface DeepenRead {
  ok: boolean;
  projectId: number;
  note: string;
}

/** 深化：说明、接口状态与作业单下载。指令生成尚未接线，页面先把入口摆好。 */
export function DeepenStage({ projectId }: { projectId: number }) {
  const deepen = useQuery({
    queryKey: ['deepen', projectId],
    queryFn: () => api.get<DeepenRead>(`/projects/${projectId}/deepen`),
  });

  return (
    <div className="grid max-w-3xl gap-4">
      <Card>
        <CardHead title="深化" note="把分区与体块落成逐层可施工的构件尺寸" />
        <div className="grid gap-2 p-4 text-[12px] leading-relaxed text-muted">
          <p>
            深化这一步读上游的分区与体块，产出深化指令：标高、公差、每层楼板与构件尺寸。指令按
            archai-deepen/1 契约逐条写进作业单，方便带到 CAD / Rhino 里照着建。
          </p>
          <p className="text-faint">
            后端目前只回占位响应，指令生成还没接线；作业单下载到的也是占位文本。
          </p>
        </div>
      </Card>

      <Card>
        <CardHead title="状态" note="取自 GET /projects/:id/deepen" />
        <div className="grid gap-3 p-4">
          {deepen.isLoading ? <div className="text-[12px] text-faint">读取中…</div> : null}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[11px] text-muted">ok</div>
              <div className="tabular-nums">{deepen.data ? String(deepen.data.ok) : '—'}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted">note</div>
              <div>{deepen.data?.note ?? '—'}</div>
            </div>
          </div>
        </div>
      </Card>

      {deepen.error ? <ErrorNote error={deepen.error} /> : null}

      <div className="flex items-center gap-2">
        <a
          href={`/api/v1/projects/${projectId}/deepen/markdown`}
          download
          className="inline-flex h-9 shrink-0 items-center justify-center rounded-[9px] border border-accent bg-accent px-3.5 text-[12px] font-semibold text-white shadow-[0_4px_10px_rgba(37,99,235,0.16)] transition-colors duration-150 hover:border-accent-strong hover:bg-accent-strong"
        >
          下载作业单
        </a>
        <span className="text-xs text-faint">Markdown（.md）</span>
      </div>
    </div>
  );
}
