import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/Button.js';
import { Card, CardHead } from '../../components/Card.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Textarea } from '../../components/Field.js';
import { api, download } from '../../lib/api.js';
import { useSite } from '../../lib/queries.js';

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
  /** 机器可读的稳定标识（如 z2_qty），planBackcheck 必带且全表唯一；批量回填按它配。 */
  code: string;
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

/** 复核结论的一行：delta 是后端算好的带单位文案，verdict 只有 ok / fail。 */
interface CheckRow {
  label: string;
  expected: number;
  actual: number;
  delta: string;
  verdict: 'ok' | 'fail';
}

/** 复核汇总：total 是参与比较的条数（已填项），unanswered 单列。 */
interface CheckSummary {
  total: number;
  pass: number;
  fail: number;
  unanswered: number;
}

/** POST /projects/:id/deepen/check 的响应：成功带逐行结论，取不到体块时带 note。 */
type CheckRead =
  | { ok: false; projectId: number; note: string }
  | {
      ok: true;
      projectId: number;
      rows: CheckRow[];
      summary: CheckSummary;
      unanswered: string[];
    };

/** 一条判定历史：summary 与提交判定的汇总同形，createdAt 由后端原样给。 */
interface HistoryRun {
  id: string | number;
  createdAt: string;
  summary: CheckSummary;
}

/** GET /projects/:id/deepen/check-history 的响应：本机留档，最多 20 次。 */
type HistoryRead = { ok: true; projectId: number; runs: HistoryRun[] };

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

/**
 * 柱网跨度（米）：两个输入框都存字符串，空串也能留在框里。
 * 只有两端都是有限正数才算数；空、负数、NaN 一律返回 null，
 * 请求里就不拼 columnGrid，交给后端回落默认 8×8。
 */
function parseColumnGrid(x: string, y: string): { x: number; y: number } | null {
  const gx = Number(x);
  const gy = Number(y);
  if (!Number.isFinite(gx) || !Number.isFinite(gy) || gx <= 0 || gy <= 0) return null;
  return { x: gx, y: gy };
}

/**
 * 把粘贴对象摊成「判据 key → 实测值」的补丁：按 code 配，不认中文 label。
 * 清单里没有的 key 一律忽略；值不是有限数字（含数字字符串之外的脏值）就跳过，
 * 不往 measured 里塞 NaN——那会让输入框显示空、提交时又被当成已填。
 */
function pastedMeasured(
  criteria: DeepenCriterion[],
  source: Record<string, unknown>,
): Record<string, number> {
  const patch: Record<string, number> = {};
  criteria.forEach((criterion, index) => {
    const raw = source[criterion.code];
    const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
    if (typeof value === 'number' && Number.isFinite(value)) {
      patch[criterionKey(criterion, index)] = value;
    }
  });
  return patch;
}

/**
 * 判负行的输入框也跟整行走危险色。
 * 直接再追加一个 text-danger 会和 MEASURED_INPUT 里的 text-ink 抢同一属性（生成顺序决定谁赢），
 * 所以把那段里唯一的 text-ink 换掉，保证只剩一个颜色类。
 */
function measuredInputClass(fail: boolean) {
  const tone = fail ? 'text-danger' : 'text-ink';
  return `${MEASURED_INPUT.replace('text-ink', tone)} h-8 w-24 tabular-nums`;
}

/**
 * 提交用的实测值：后端 fillActuals 只认 label，表格却按「label-序号」存值，这里翻回去。
 * 只带填了的项——没填的留给后端计入「答不上来」，不能凑 0 参与比较。
 * label 重名时后一项覆盖前一项，与后端按 label 取值的口径一致。
 */
function measuredPayload(
  criteria: DeepenCriterion[],
  measured: Record<string, number | undefined>,
): Record<string, number> {
  const payload: Record<string, number> = {};
  criteria.forEach((criterion, index) => {
    const value = measured[criterionKey(criterion, index)];
    if (value !== undefined) payload[criterion.label] = value;
  });
  return payload;
}

function ChecklistView({
  criteria,
  measured,
  onMeasuredChange,
  failedLabels,
}: {
  criteria?: DeepenCriterion[];
  measured: Record<string, number | undefined>;
  onMeasuredChange: (key: string, value: number | undefined) => void;
  /** 上次判定 verdict 为 fail 的 label；命中就整行文字转危险色。 */
  failedLabels?: ReadonlySet<string>;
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
                const isFail = failedLabels?.has(criterion.label) ?? false;
                const tone = isFail ? 'text-danger' : 'text-neutral-600';
                return (
                  <tr key={key} className="border-b border-neutral-100">
                    <td className={`py-1 pr-2 ${tone}`}>
                      <div>{criterion.label}</div>
                      {criterion.code ? (
                        <div className="font-mono text-[10px] text-faint">{criterion.code}</div>
                      ) : null}
                    </td>
                    <td className={`py-1 pr-2 ${tone}`}>{kindLabel(criterion.kind)}</td>
                    <td className={`py-1 pr-2 ${tone}`}>{String(criterion.unit)}</td>
                    <td className={`py-1 pr-2 tabular-nums ${tone}`}>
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
                        className={measuredInputClass(isFail)}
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
  /** 上游场地：只在有数据时显示一行上下文，读不到就整行不渲染。 */
  const site = useSite(projectId);

  /** 柱网跨度（米），默认 8×8，与后端 core 的默认值一致。 */
  const [gridX, setGridX] = useState('8');
  const [gridY, setGridY] = useState('8');
  const grid = parseColumnGrid(gridX, gridY);
  // 合法才拼查询串；缓存键也带上柱网，改了柱网必须重新取，不能吃旧缓存。
  const gridKey = grid ? `${grid.x},${grid.y}` : 'default';
  const gridQuery = grid ? `?columnGrid=${gridKey}` : '';

  const deepen = useQuery({
    queryKey: ['deepen', projectId, gridKey],
    queryFn: () => api.get<DeepenRead>(`/projects/${projectId}/deepen${gridQuery}`),
  });

  const read = deepen.data;
  const instruction = read && read.ok ? read.instruction : undefined;

  const checklistQuery = useQuery({
    queryKey: ['deepen-checklist', projectId, gridKey],
    queryFn: () => api.get<ChecklistRead>(`/projects/${projectId}/deepen/checklist${gridQuery}`),
  });

  const checklistRead = checklistQuery.data;

  /** 实测值按判据 key 存，值为 undefined 表示没量/没填。 */
  const [measured, setMeasured] = useState<Record<string, number | undefined>>({});

  /** 批量回填：粘贴的 JSON 原文；解析错误只留在本卡片里，不打断页面。 */
  const [pastedJson, setPastedJson] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [copiedTemplate, setCopiedTemplate] = useState(false);

  /** 成果包缺件：解自响应头 X-Package-Missing，空数组表示这次导出齐了。 */
  const [missing, setMissing] = useState<string[]>([]);

  const criteria = checklistRead && checklistRead.ok ? checklistRead.criteria : [];
  const hasMeasured = criteria.some(
    (criterion, index) => measured[criterionKey(criterion, index)] !== undefined,
  );

  /**
   * 解析粘贴的 JSON 并按 code 填进实测列；解析失败只置错误提示，不抛。
   * 成功后清空 textarea，已填的实测值留着让用户核对，再走原有的「提交判定」。
   */
  function applyPastedJson() {
    let parsed: unknown;
    try {
      parsed = JSON.parse(pastedJson);
    } catch {
      setPasteError('JSON 格式有错');
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setPasteError('JSON 格式有错');
      return;
    }
    const patch = pastedMeasured(criteria, parsed as Record<string, unknown>);
    setMeasured((prev) => ({ ...prev, ...patch }));
    setPasteError(null);
    setPastedJson('');
  }

  const queryClient = useQueryClient();

  /** 提交实测值换回校结论；判定只发生在后端，前端不算。 */
  const check = useMutation({
    mutationFn: () =>
      api.post<CheckRead>(`/projects/${projectId}/deepen/check`, {
        measured: measuredPayload(criteria, measured),
        // 判定必须和清单用同一套柱网，否则期望值对不上，整表会假性不通过。
        columnGrid: grid ? gridKey : undefined,
      }),
    onSuccess: () => {
      // 判定落档后历史必然变，取一次新的，别让卡片停在旧列表上。
      queryClient.invalidateQueries({ queryKey: ['deepen-history', projectId] });
    },
  });

  const checkRead = check.data;
  const failedLabels = new Set(
    checkRead && checkRead.ok
      ? checkRead.rows.filter((row) => row.verdict === 'fail').map((row) => row.label)
      : [],
  );

  const historyQuery = useQuery({
    queryKey: ['deepen-history', projectId],
    queryFn: () => api.get<HistoryRead>(`/projects/${projectId}/deepen/check-history`),
  });

  const historyRead = historyQuery.data;

  return (
    <div className="grid min-w-0 max-w-3xl grid-cols-1 gap-4">
      {site.data ? <div className="text-[11px] text-muted">第 1 阶段 场地：{site.data.area} ㎡ · {site.data.boundary.length} 个顶点</div> : null}
      <Card>
        <CardHead title="深化" note="把分区与体块落成逐层可施工的构件尺寸" />
        <div className="grid gap-2 p-4 text-[12px] leading-relaxed text-muted">
          <p>
            深化这一步读上游的分区与体块，产出深化指令：标高、公差、每层楼板与构件尺寸。指令按
            archai-deepen/1 契约逐条写进作业单，方便带到 CAD / Rhino 里照着建。
          </p>
          <p>柱网只影响导出与回校清单的构件数，不改上一步的体块几何。</p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-neutral-200 pt-2">
            <label className="flex items-center gap-1 text-[11px] text-muted">
              X
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                aria-label="柱网 X 跨度"
                value={gridX}
                onChange={(event) => setGridX(event.target.value)}
                className={`${MEASURED_INPUT} h-8 w-20 tabular-nums`}
              />
              米
            </label>
            <span className="text-[11px] text-faint">×</span>
            <label className="flex items-center gap-1 text-[11px] text-muted">
              Y
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                aria-label="柱网 Y 跨度"
                value={gridY}
                onChange={(event) => setGridY(event.target.value)}
                className={`${MEASURED_INPUT} h-8 w-20 tabular-nums`}
              />
              米
            </label>
            <span className="text-[11px] text-faint">柱网跨度（米），默认 8×8</span>
          </div>
          {grid ? null : (
            <div className="text-[11px] text-faint">
              X、Y 都要填正数；不合法时这次请求按默认 8×8 走。
            </div>
          )}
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
              <>
                <div className="grid gap-2">
                  <Textarea
                    rows={3}
                    aria-label="实测 JSON"
                    placeholder={'粘贴实测 JSON，形如 {"z2_qty": 2, "z3_L1_h": 3600}'}
                    value={pastedJson}
                    onChange={(event) => {
                      setPastedJson(event.target.value);
                      setPasteError(null);
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button onClick={applyPastedJson}>应用到实测列</Button>
                    <Button
                      variant="secondary"
                      disabled={criteria.every((c) => !c.code)}
                      onClick={async () => {
                        const tpl = Object.fromEntries(
                          criteria.filter((c) => Boolean(c.code)).map((c) => [c.code, c.expected]),
                        );
                        try {
                          await navigator.clipboard.writeText(JSON.stringify(tpl, null, 2));
                          setCopiedTemplate(true);
                          window.setTimeout(() => setCopiedTemplate(false), 1800);
                        } catch {
                          /* 剪贴板不可用时静默 */
                        }
                      }}
                    >
                      {copiedTemplate ? '已复制模板' : '复制回校模板 JSON'}
                    </Button>
                  </div>
                  <div className="text-[11px] text-faint">
                    key 用回校清单里的 code（如 z2_qty），不是中文 label。
                  </div>
                  {pasteError ? (
                    <div className="text-[11px] text-danger">{pasteError}</div>
                  ) : null}
                </div>

                <ChecklistView
                  criteria={checklistRead.criteria}
                  measured={measured}
                  failedLabels={failedLabels}
                  onMeasuredChange={(key, value) =>
                    setMeasured((prev) => ({ ...prev, [key]: value }))
                  }
                />

                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    disabled={!hasMeasured || check.isPending}
                    onClick={() => check.mutate()}
                  >
                    {check.isPending ? '判定中…' : '提交判定'}
                  </Button>
                </div>

                {checkRead ? (
                  checkRead.ok ? (
                    <div className="grid gap-2">
                      <div className="text-[12px] text-muted">
                        共 <span className="tabular-nums text-ink">{checkRead.summary.total}</span>{' '}
                        条 · 通过{' '}
                        <span className="tabular-nums text-success">{checkRead.summary.pass}</span>{' '}
                        · 未通过{' '}
                        <span className="tabular-nums text-danger">{checkRead.summary.fail}</span> ·
                        答不上来{' '}
                        <span className="tabular-nums text-ink">
                          {checkRead.summary.unanswered}
                        </span>
                      </div>
                      {checkRead.rows.length > 0 ? (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead className="text-left text-neutral-500">
                              <tr className="border-b border-neutral-200">
                                <th className="py-1 pr-2 font-medium">复核项</th>
                                <th className="py-1 pr-2 font-medium">期望</th>
                                <th className="py-1 pr-2 font-medium">实测</th>
                                <th className="py-1 pr-2 font-medium">偏差</th>
                                <th className="py-1 pr-2 font-medium">判定</th>
                              </tr>
                            </thead>
                            <tbody>
                              {checkRead.rows.map((row, idx) => (
                                <tr
                                  key={`${row.label}-${idx}`}
                                  className="border-b border-neutral-100"
                                >
                                  <td className="py-1 pr-2 text-ink">{row.label}</td>
                                  <td className="py-1 pr-2 tabular-nums text-neutral-600">
                                    {String(row.expected)}
                                  </td>
                                  <td className="py-1 pr-2 tabular-nums text-neutral-600">
                                    {String(row.actual)}
                                  </td>
                                  <td
                                    className={`py-1 pr-2 tabular-nums ${
                                      row.verdict === 'fail' ? 'text-danger' : 'text-neutral-600'
                                    }`}
                                  >
                                    {row.delta}
                                  </td>
                                  <td
                                    className={`py-1 pr-2 font-medium ${
                                      row.verdict === 'fail' ? 'text-danger' : 'text-success'
                                    }`}
                                  >
                                    {row.verdict === 'fail' ? '超差' : '通过'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                      {checkRead.unanswered.length > 0 ? (
                        <div className="text-[11px] leading-relaxed text-faint">
                          答不上来：{checkRead.unanswered.join('、')}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="grid gap-1">
                      <div className="text-[11px] text-muted">note</div>
                      <div className="text-xs leading-relaxed text-ink">{checkRead.note}</div>
                    </div>
                  )
                ) : null}

                {check.error ? <ErrorNote error={check.error} /> : null}
              </>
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

      <div className="grid min-w-0 gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/v1/projects/${projectId}/deepen/markdown${gridQuery}`}
            download
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-[9px] border border-accent bg-accent px-3.5 text-[12px] font-semibold text-surface shadow-card transition-colors duration-150 hover:border-accent-strong hover:bg-accent-strong"
          >
            下载作业单
          </a>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                const res = await fetch(`/api/v1/projects/${projectId}/deepen/markdown${gridQuery}`);
                if (!res.ok) return;
                const md = await res.text();
                await navigator.clipboard.writeText(md);
              } catch {
                /* 剪贴板/网络不可用时静默 */
              }
            }}
          >
            复制作业单
          </Button>
          <span className="text-xs text-faint">Markdown（.md）</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                // 默认 GET，后端直接回 zip；透传柱网参数，保证包内深化指令与清单与界面一致。
                const res = await fetch(`/api/v1/projects/${projectId}/package${gridQuery}`);
                if (!res.ok) return;
                const header = res.headers.get('X-Package-Missing') ?? '';
                let decoded = header;
                try {
                  decoded = decodeURIComponent(header);
                } catch {
                  /* 头里 % 不成对时按原文走，宁可显示怪名字也别丢掉提示 */
                }
                const missingFiles = decoded
                  .split(' / ')
                  .map((name) => name.trim())
                  .filter((name) => name !== '');
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                // 与 fileUrl 一脉的下载方式：同一个 download()，<a download> 点一下。
                download(url, `project-${projectId}-package.zip`);
                URL.revokeObjectURL(url);
                setMissing(missingFiles);
              } catch {
                /* 网络不可用时静默，与「复制作业单」一致 */
              }
            }}
          >
            导出成果包（zip）
          </Button>
        </div>
        {missing.length > 0 ? (
          <span className="text-xs text-warning">成果包缺件：{missing.join('、')}</span>
        ) : null}
      </div>

      <Card>
        <CardHead title="判定历史" note="本机留档，最多看 20 次" />
        <div className="grid gap-3 p-4">
          {historyQuery.isLoading ? <div className="text-[12px] text-faint">读取中…</div> : null}
          {historyRead ? (
            historyRead.runs.length === 0 ? (
              <>
                <div className="text-[12px] text-faint">还没有判定记录。</div>
                <div className="text-[11px] text-muted">填一次回校实际值并点判定，这里会留一条历史。</div>
              </>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-left text-neutral-500">
                    <tr className="border-b border-neutral-200">
                      <th className="py-1.5 pr-2 font-medium">时间</th>
                      <th className="py-1.5 pr-2 font-medium">共</th>
                      <th className="py-1.5 pr-2 font-medium">通过</th>
                      <th className="py-1.5 pr-2 font-medium">未通过</th>
                      <th className="py-1.5 pr-2 font-medium">答不上来</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyRead.runs.map((run) => (
                      <tr key={String(run.id)} className="border-b border-neutral-100">
                        {/* createdAt 原样显示：不在前端格式化，免得和留档时区对不上。 */}
                        <td className="py-1 pr-2 tabular-nums text-neutral-600">
                          {run.createdAt}
                        </td>
                        <td className="py-1 pr-2 tabular-nums text-neutral-600">
                          {String(run.summary.total)}
                        </td>
                        <td className="py-1 pr-2 tabular-nums text-success">
                          {String(run.summary.pass)}
                        </td>
                        <td className="py-1 pr-2 tabular-nums text-danger">
                          {String(run.summary.fail)}
                        </td>
                        <td className="py-1 pr-2 tabular-nums text-neutral-600">
                          {String(run.summary.unanswered)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : null}
          {historyQuery.error ? <ErrorNote error={historyQuery.error} /> : null}
        </div>
      </Card>
    </div>
  );
}
