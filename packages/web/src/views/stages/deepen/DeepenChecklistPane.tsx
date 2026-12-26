import { useState } from 'react';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { ErrorNote } from '../../../components/ErrorNote.js';
import { Textarea } from '../../../components/Field.js';
import {
  criterionKey,
  kindLabel,
  measuredInputClass,
  pastedMeasured,
  type CheckRead,
  type ChecklistRead,
  type DeepenCriterion,
} from './deepen-types.js';

function ChecklistView({
  criteria,
  measured,
  onMeasuredChange,
  failedLabels,
}: {
  criteria?: DeepenCriterion[];
  measured: Record<string, number | undefined>;
  onMeasuredChange: (key: string, value: number | undefined) => void;
  failedLabels?: ReadonlySet<string>;
}) {
  if (!criteria) {
    return <div className="text-[12px] text-faint">接口返回 ok，但没有带 criteria。</div>;
  }

  return (
    <div className="grid gap-2">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-left text-muted">
            <tr className="border-b border-line">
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
                const tone = isFail ? 'text-danger' : 'text-muted';
                return (
                  <tr key={key} className="border-b border-line/60">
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

export interface DeepenChecklistPaneProps {
  isLoading: boolean;
  checklistRead?: ChecklistRead;
  checklistError: unknown;
  criteria: DeepenCriterion[];
  measured: Record<string, number | undefined>;
  hasMeasured: boolean;
  checkPending: boolean;
  checkRead?: CheckRead;
  checkError: unknown;
  failedLabels: ReadonlySet<string>;
  onMeasuredChange: (key: string, value: number | undefined) => void;
  onApplyMeasuredPatch: (patch: Record<string, number>) => void;
  onSubmitCheck: () => void;
  onAskAgentFix?: () => void;
  onJumpToMassing?: () => void;
}

export function DeepenChecklistPane({
  isLoading,
  checklistRead,
  checklistError,
  criteria,
  measured,
  hasMeasured,
  checkPending,
  checkRead,
  checkError,
  failedLabels,
  onMeasuredChange,
  onApplyMeasuredPatch,
  onSubmitCheck,
  onAskAgentFix,
  onJumpToMassing,
}: DeepenChecklistPaneProps) {
  const [pastedJson, setPastedJson] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [copiedTemplate, setCopiedTemplate] = useState(false);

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
    onApplyMeasuredPatch(patch);
    setPasteError(null);
    setPastedJson('');
  }

  return (
    <Pane
      role="primary"
      eyebrow="03 · 模型回校"
      title="回校清单"
      note="照这张表量，量完填回 actual 就能判"
      className="flex-1"
      bodyClassName="grid gap-3 p-4"
    >
      {isLoading ? <div className="text-[12px] text-faint">读取中…</div> : null}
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
              {pasteError ? <div className="text-[11px] text-danger">{pasteError}</div> : null}
            </div>

            <ChecklistView
              criteria={checklistRead.criteria}
              measured={measured}
              failedLabels={failedLabels}
              onMeasuredChange={onMeasuredChange}
            />

            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                disabled={!hasMeasured || checkPending}
                onClick={onSubmitCheck}
              >
                {checkPending ? '判定中…' : '提交判定'}
              </Button>
            </div>

            {checkRead ? (
              checkRead.ok ? (
                <div className="grid gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[12px] text-muted">
                      共 <span className="tabular-nums text-ink">{checkRead.summary.total}</span> 条 ·
                      通过 <span className="tabular-nums text-success">{checkRead.summary.pass}</span>{' '}
                      · 未通过{' '}
                      <span className="tabular-nums text-danger">{checkRead.summary.fail}</span> ·
                      答不上来{' '}
                      <span className="tabular-nums text-ink">{checkRead.summary.unanswered}</span>
                    </div>
                    {checkRead.summary.fail > 0 && (onAskAgentFix || onJumpToMassing) ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {onAskAgentFix ? (
                          <Button size="sm" variant="primary" onClick={onAskAgentFix}>
                            一键唤起 Agent 诊断纠偏
                          </Button>
                        ) : null}
                        {onJumpToMassing ? (
                          <Button size="sm" variant="secondary" onClick={onJumpToMassing}>
                            回体块工作台调整 →
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  {checkRead.rows.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="text-left text-muted">
                          <tr className="border-b border-line">
                            <th className="py-1.5 pr-2 font-medium">复核项</th>
                            <th className="py-1.5 pr-2 font-medium">期望</th>
                            <th className="py-1.5 pr-2 font-medium">实测</th>
                            <th className="py-1.5 pr-2 font-medium">偏差</th>
                            <th className="py-1.5 pr-2 font-medium">判定</th>
                          </tr>
                        </thead>
                        <tbody>
                          {checkRead.rows.map((row, idx) => (
                            <tr key={`${row.label}-${idx}`} className="border-b border-line/60">
                              <td className="py-1.5 pr-2 text-ink">{row.label}</td>
                              <td className="py-1.5 pr-2 tabular-nums text-muted">
                                {String(row.expected)}
                              </td>
                              <td className="py-1.5 pr-2 tabular-nums text-muted">
                                {String(row.actual)}
                              </td>
                              <td
                                className={`py-1.5 pr-2 tabular-nums ${
                                  row.verdict === 'fail' ? 'text-danger' : 'text-muted'
                                }`}
                              >
                                {row.delta}
                              </td>
                              <td className="py-1.5 pr-2">
                                <span
                                  className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                                    row.verdict === 'fail'
                                      ? 'bg-danger-soft text-danger'
                                      : 'bg-success-soft text-success'
                                  }`}
                                >
                                  {row.verdict === 'fail' ? '超差' : '通过'}
                                </span>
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

            {checkError ? <ErrorNote error={checkError} /> : null}
          </>
        ) : (
          <div className="grid gap-1">
            <div className="text-[11px] text-muted">note</div>
            <div className="text-xs leading-relaxed text-ink">{checklistRead.note}</div>
          </div>
        )
      ) : null}
      {checklistError ? <ErrorNote error={checklistError} /> : null}
    </Pane>
  );
}
