import { useQuery } from '@tanstack/react-query';
import { Card, CardHead } from '../../components/Card.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { api } from '../../lib/api.js';

/** 深化指令里的一个构件条目：type 为构件类型，qty 为该类型的数量。 */
interface DeepenComponent {
  id: string;
  type: string;
  qty: number;
}

interface DeepenFloor {
  level: string;
  heightMm: number;
  components: DeepenComponent[];
}

interface DeepenBlock {
  id: string;
  name: string;
  floors: DeepenFloor[];
}

/** archai-deepen/1 指令：页面只负责显示，不在这里改形状。 */
interface DeepenInstruction {
  version: string;
  projectId: number;
  units: string;
  datum: { level: string; elevation: number };
  tolerance: { areaPct: number; heightPct: number; coveragePct: number; elevationMm: number };
  blocks: DeepenBlock[];
}

/** GET /projects/:id/deepen 的响应：成功带指令，失败带 note。契约字段固定。 */
type DeepenRead =
  | { ok: false; projectId: number; note: string }
  | { ok: true; projectId: number; note?: string; instruction?: DeepenInstruction };

/** 体块 × 楼层展开成表格行；首行带 rowSpan 显示体块名。 */
function tableRows(blocks: DeepenBlock[]) {
  return blocks.flatMap((block) => {
    const floors: (DeepenFloor | null)[] = block.floors.length > 0 ? block.floors : [null];
    return floors.map((floor, index) => ({
      key: `${block.id}-${floor?.level ?? 'empty'}-${index}`,
      blockId: block.id,
      blockName: block.name,
      rowSpan: floors.length,
      isFirstOfBlock: index === 0,
      floor,
      qty: floor ? floor.components.reduce((sum, c) => sum + c.qty, 0) : 0,
    }));
  });
}

function InstructionView({ instruction }: { instruction?: DeepenInstruction }) {
  if (!instruction) {
    return <div className="text-[12px] text-faint">接口返回 ok，但没有带 instruction。</div>;
  }

  const rows = tableRows(instruction.blocks);
  const { datum, tolerance } = instruction;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] leading-relaxed text-muted">
        <span>
          版本 <span className="tabular-nums text-ink">{String(instruction.version)}</span>
        </span>
        <span>
          正负零 <span className="tabular-nums text-ink">{String(datum.level)}</span>（标高{' '}
          <span className="tabular-nums text-ink">{String(datum.elevation)}</span>）
        </span>
        <span>
          容差 面积 <span className="tabular-nums text-ink">{String(tolerance.areaPct)}%</span> ·
          高度 <span className="tabular-nums text-ink">{String(tolerance.heightPct)}%</span> ·
          覆盖率 <span className="tabular-nums text-ink">{String(tolerance.coveragePct)}%</span> ·
          标高 <span className="tabular-nums text-ink">{String(tolerance.elevationMm)}mm</span>
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-left text-neutral-500">
            <tr className="border-b border-neutral-200">
              <th className="py-1.5 pr-2 font-medium">体块</th>
              <th className="py-1.5 pr-2 font-medium">楼层</th>
              <th className="py-1.5 pr-2 font-medium">层高(mm)</th>
              <th className="py-1.5 pr-2 font-medium">构件数</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-2 text-[12px] text-faint">
                  指令里没有体块。
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.key} className="border-b border-neutral-100">
                  {row.isFirstOfBlock ? (
                    <td
                      rowSpan={row.rowSpan}
                      className="py-1 pr-2 align-top font-medium text-neutral-800"
                    >
                      {row.blockName}
                    </td>
                  ) : null}
                  <td className="py-1 pr-2 tabular-nums text-neutral-600">
                    {row.floor ? String(row.floor.level) : '—'}
                  </td>
                  <td className="py-1 pr-2 tabular-nums text-neutral-600">
                    {row.floor ? String(row.floor.heightMm) : '—'}
                  </td>
                  <td className="py-1 pr-2 tabular-nums text-neutral-600">
                    {row.floor ? String(row.qty) : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 深化：说明、接口状态与作业单下载。 */
export function DeepenStage({ projectId }: { projectId: number }) {
  const deepen = useQuery({
    queryKey: ['deepen', projectId],
    queryFn: () => api.get<DeepenRead>(`/projects/${projectId}/deepen`),
  });

  const read = deepen.data;
  const instruction = read && read.ok ? read.instruction : undefined;

  return (
    <div className="grid max-w-3xl gap-4">
      <Card>
        <CardHead title="深化" note="把分区与体块落成逐层可施工的构件尺寸" />
        <div className="grid gap-2 p-4 text-[12px] leading-relaxed text-muted">
          <p>
            深化这一步读上游的分区与体块，产出深化指令：标高、公差、每层楼板与构件尺寸。指令按
            archai-deepen/1 契约逐条写进作业单，方便带到 CAD / Rhino 里照着建。
          </p>
        </div>
      </Card>

      <Card>
        <CardHead title="状态" note="取自 GET /projects/:id/deepen" />
        <div className="grid gap-3 p-4">
          {deepen.isLoading ? <div className="text-[12px] text-faint">读取中…</div> : null}
          {read ? (
            read.ok ? (
              <InstructionView instruction={instruction} />
            ) : (
              <div className="grid gap-1">
                <div className="text-[11px] text-muted">note</div>
                <div className="text-xs leading-relaxed text-ink">{read.note}</div>
              </div>
            )
          ) : null}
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
