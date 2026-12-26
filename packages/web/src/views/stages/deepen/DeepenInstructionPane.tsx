import { Button } from '../../../components/Button.js';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { ErrorNote } from '../../../components/ErrorNote.js';
import { tableRows, type DeepenInstruction, type DeepenRead } from './deepen-types.js';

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
          <thead className="text-left text-muted">
            <tr className="border-b border-line">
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
                <tr key={row.key} className="border-b border-line/60">
                  {row.isFirstOfBlock ? (
                    <td rowSpan={row.rowSpan} className="py-1.5 pr-2 align-top font-medium text-ink">
                      {row.blockName}
                    </td>
                  ) : null}
                  <td className="py-1.5 pr-2 tabular-nums text-muted">
                    {row.floor ? String(row.floor.level) : '—'}
                  </td>
                  <td className="py-1.5 pr-2 tabular-nums text-muted">
                    {row.floor ? String(row.floor.heightMm) : '—'}
                  </td>
                  <td className="py-1.5 pr-2 tabular-nums text-muted">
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

export function DeepenInstructionPane({
  isLoading,
  read,
  error,
  hasMassing = true,
  hasZoning = true,
  syncingUpstream = false,
  onQuickGenerateUpstream,
  onJumpToMassing,
}: {
  isLoading: boolean;
  read?: DeepenRead;
  error: unknown;
  hasMassing?: boolean;
  hasZoning?: boolean;
  syncingUpstream?: boolean;
  onQuickGenerateUpstream?: () => void;
  onJumpToMassing?: () => void;
}) {
  const instruction = read && read.ok ? read.instruction : undefined;

  return (
    <Pane
      role="primary"
      eyebrow="02 · 深化指令"
      title="状态"
      note="取自 GET /projects/:id/deepen"
      bodyClassName="grid gap-3 p-4"
    >
      {isLoading ? <div className="text-[12px] text-faint">读取中…</div> : null}
      {read ? (
        read.ok ? (
          <InstructionView instruction={instruction} />
        ) : (
          <div className="grid gap-2">
            <div className="text-[11px] text-muted">note</div>
            <div className="text-xs leading-relaxed text-ink">{read.note}</div>
            {!hasMassing && (onQuickGenerateUpstream || onJumpToMassing) ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {onQuickGenerateUpstream ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={onQuickGenerateUpstream}
                    disabled={syncingUpstream}
                  >
                    {syncingUpstream
                      ? '生成中…'
                      : hasZoning
                        ? '按最新分区生成体块并深化'
                        : '一键补齐分区与体块并深化'}
                  </Button>
                ) : null}
                {onJumpToMassing ? (
                  <Button size="sm" variant="secondary" onClick={onJumpToMassing}>
                    前往体块工作台 →
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        )
      ) : null}
      {error ? <ErrorNote error={error} /> : null}
    </Pane>
  );
}
