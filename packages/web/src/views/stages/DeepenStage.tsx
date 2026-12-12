import { useState } from 'react';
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

/** 回校清单的一条判据：kind 决定这份数怎么读，actual 留给读回模型后填。 */
interface DeepenCriterion {
  label: string;
  expected: number;
  actual?: number | null;
  kind: 'pct' | 'abs';
  unit: string;
}

/** GET /projects/:id/deepen/checklist 的响应：成功带判据，失败带 note。契约字段固定。 */
type ChecklistRead =
  | { ok: false; projectId: number; note: string }
  | { ok: true; projectId: number; criteria: DeepenCriterion[] };

/** pct 是相对百分比，abs 是绝对值，未知值原样显示。 */
function kindLabel(kind: string) {
  if (kind === 'pct') return '相对 %';
  if (kind === 'abs') return '绝对';
  return String(kind);
}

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

/**
 * 与 components/Field.tsx 中 Input 的 INPUT_BASE 同一套类，只去掉 w-full 并压矮高度：
 * 表格行内放不下 h-9 的整行输入框。Field.tsx 里的 INPUT_BASE 未导出，故在此镜像一份。
 */
const MEASURED_INPUT =
  'rounded-[8px] border border-line-strong bg-surface px-2.5 text-[13px] text-ink outline-none transition-colors placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/10 disabled:bg-surface-2 disabled:text-muted';

/** 每条判据在表格里的稳定 key：label 可能重名，拼上序号区分。 */
function criterionKey(criterion: DeepenCriterion, index: number) {
  return `${criterion.label}-${index}`;
}

function ChecklistView({
  criteria,
  measured,
  onMeasuredChange,
}: {
  criteria?: DeepenCriterion[];
  measured: Record<string, number | undefined>;
  onMeasuredChange: (key: string, value: number | undefined) => void;
}) {
  if (!criteria) {
    return <div className="text-[12px] text-faint">接口返回 ok，但没有带 criteria。</div>;
  }

  return (
    <div className="grid gap-2">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-left text-neutral-500">
            <tr className="border-b border-neutral-200">
              <th className="py-1.5 pr-2 font-medium">项目</th>
              <th className="py-1.5 pr-2 font-medium">判据类型</th>
              <th className="py-1.5 pr-2 font-medium">单位</th>
              <th className="py-1.5 pr-2 font-medium">期望值</th>
              <th className="py-1.5 pr-2 font-medium">实测</th>
            </tr>
          </thead>
          <tbody>
            {criteria.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-2 text-[12px] text-faint">
                  清单里没有判据。
                </td>
              </tr>
            ) : (
              criteria.map((criterion, index) => {
                const key = criterionKey(criterion, index);
                return (
                  <tr key={key} className="border-b border-neutral-100">
                    <td className="py-1 pr-2 text-neutral-600">{criterion.label}</td>
                    <td className="py-1 pr-2 text-neutral-600">{kindLabel(criterion.kind)}</td>
                    <td className="py-1 pr-2 text-neutral-600">{String(criterion.unit)}</td>
                    <td className="py-1 pr-2 tabular-nums text-neutral-600">
                      {String(criterion.expected)}
                    </td>
                    <td className="py-1 pr-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        aria-label={`${criterion.label} 实测`}
                        value={measured[key] ?? ''}
                        onChange={(event) => {
                          const next = parseFloat(event.target.value);
                          onMeasuredChange(key, Number.isFinite(next) ? next : undefined);
                        }}
                        className={`${MEASURED_INPUT} h-8 w-24 tabular-nums`}
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="text-[11px] text-faint">
        共 {criteria.length} 条。actual 一列留给读回模型后填。
      </div>
      <div className="text-[11px] text-faint">
        填多少算多少；没填的项提交后会计入「答不上来」。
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

  const checklistQuery = useQuery({
    queryKey: ['deepen-checklist', projectId],
    queryFn: () => api.get<ChecklistRead>(`/projects/${projectId}/deepen/checklist`),
  });

  const checklistRead = checklistQuery.data;

  /** 实测值按判据 key 存，值为 undefined 表示没量/没填。提交留给下一张卡片。 */
  const [measured, setMeasured] = useState<Record<string, number | undefined>>({});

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

      <Card>
        <CardHead title="回校清单" note="照这张表量，量完填回 actual 就能判" />
        <div className="grid gap-3 p-4">
          {checklistQuery.isLoading ? <div className="text-[12px] text-faint">读取中…</div> : null}
          {checklistRead ? (
            checklistRead.ok ? (
              <ChecklistView
                criteria={checklistRead.criteria}
                measured={measured}
                onMeasuredChange={(key, value) =>
                  setMeasured((prev) => ({ ...prev, [key]: value }))
                }
              />
            ) : (
              <div className="grid gap-1">
                <div className="text-[11px] text-muted">note</div>
                <div className="text-xs leading-relaxed text-ink">{checklistRead.note}</div>
              </div>
            )
          ) : null}
          {checklistQuery.error ? <ErrorNote error={checklistQuery.error} /> : null}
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
