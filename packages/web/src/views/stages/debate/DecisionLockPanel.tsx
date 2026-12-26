import { useState } from 'react';
import { Button } from '../../../components/Button.js';
import { Textarea } from '../../../components/Field.js';
import type { Debate, DebateDecision } from '../../../lib/types.js';

interface DecisionLockPanelProps {
  debate: Debate;
  saving: boolean;
  onSave: (input: {
    resolution: string;
    decision: DebateDecision;
    syncToProject: boolean;
    syncToChecklist: boolean;
  }) => void;
}

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 10);
}

/**
 * 人工裁决与设计决策单：
 * - 允许编辑最终收敛结论、选择 A/B 胜出方向、拆解「空间组织原则 / 必守红线约束 / 待验证项」
 * - 一键锁定并写回项目 site_data，供阶段 5（平面分区）自动承接，同时可选把待验证项写入阶段 2 待办清单。
 */
export function DecisionLockPanel({ debate, saving, onSave }: DecisionLockPanelProps) {
  const existing = debate.decision;
  const [expanded, setExpanded] = useState(Boolean(existing?.locked));
  const [resolution, setResolution] = useState(debate.resolution);
  const [chosenOption, setChosenOption] = useState<'A' | 'B' | 'hybrid' | ''>(
    existing?.chosenOption ?? (debate.mode === 'ab' ? 'hybrid' : ''),
  );
  const [principlesText, setPrinciplesText] = useState(
    (existing?.spacePrinciples ?? (debate.resolution ? [debate.resolution] : [])).join('\n'),
  );
  const [constraintsText, setConstraintsText] = useState(
    (existing?.hardConstraints ?? []).join('\n'),
  );
  const [risksText, setRisksText] = useState((existing?.openRisks ?? []).join('\n'));
  const [syncToChecklist, setSyncToChecklist] = useState(true);

  const handleLock = (syncToProject: boolean) => {
    onSave({
      resolution: resolution.trim() || debate.resolution,
      decision: {
        locked: syncToProject || Boolean(existing?.locked),
        chosenOption,
        spacePrinciples: splitLines(principlesText),
        hardConstraints: splitLines(constraintsText),
        openRisks: splitLines(risksText),
      },
      syncToProject,
      syncToChecklist,
    });
  };

  return (
    <div className="grid gap-3 rounded-xl border border-line-strong bg-surface-2/65 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow text-success">收敛结论与设计决策单</span>
          {existing?.locked ? (
            <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10.5px] font-medium text-success">
              ✓ 已锁定并同步至阶段 5
            </span>
          ) : (
            <span className="text-[10.5px] text-faint">拍板后可直通阶段 5 平面分区</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="rounded-md px-2 py-0.5 text-[11px] font-medium text-accent hover:bg-accent-soft/60"
        >
          {expanded ? '收起决策单' : '编辑并锁定决策单 →'}
        </button>
      </div>

      {!expanded ? (
        <p className="text-xs leading-relaxed text-ink">{debate.resolution}</p>
      ) : (
        <div className="grid gap-3 pt-1">
          {debate.mode === 'ab' ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted">最终拍板方向：</span>
              {(
                [
                  { id: 'A', label: '采纳方案 A' },
                  { id: 'B', label: '采纳方案 B' },
                  { id: 'hybrid', label: '融合折中' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChosenOption(opt.id)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
                    chosenOption === opt.id
                      ? 'border-accent bg-accent text-surface font-medium'
                      : 'border-line bg-surface text-muted hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}

          <label className="grid gap-1 text-[11px] text-muted">
            <span>定稿收敛结论（可人工修订）</span>
            <Textarea
              rows={2}
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              placeholder="用一两句话明确最终拍板的空间方向…"
            />
          </label>

          <div className="grid gap-2.5 sm:grid-cols-3">
            <label className="grid gap-1 text-[11px] text-muted">
              <span>空间组织原则（每行一条）</span>
              <Textarea
                rows={3}
                value={principlesText}
                onChange={(e) => setPrinciplesText(e.target.value)}
                placeholder="例：首层沿主街全面架空开放&#10;中心偏心小中庭串联两层展厅"
              />
            </label>
            <label className="grid gap-1 text-[11px] text-muted">
              <span>必守红线约束（每行一条）</span>
              <Textarea
                rows={3}
                value={constraintsText}
                onChange={(e) => setConstraintsText(e.target.value)}
                placeholder="例：保留老厂房原结构柱网&#10;北侧退距满足周边住宅日照"
              />
            </label>
            <label className="grid gap-1 text-[11px] text-muted">
              <span>待验证风险项（每行一条）</span>
              <Textarea
                rows={3}
                value={risksText}
                onChange={(e) => setRisksText(e.target.value)}
                placeholder="例：核验中庭防火分区与防排烟&#10;校核悬挑屋顶单方造价"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
            <label className="flex items-center gap-1.5 text-[11.5px] text-muted">
              <input
                type="checkbox"
                checked={syncToChecklist}
                onChange={(e) => setSyncToChecklist(e.target.checked)}
                className="accent-accent"
              />
              <span>同步将「待验证风险项」加入第 2 阶段任务书待办清单</span>
            </label>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => handleLock(false)} disabled={saving}>
                仅保存草稿
              </Button>
              <Button size="sm" variant="primary" onClick={() => handleLock(true)} disabled={saving}>
                {saving ? '同步中…' : '锁定决策单并同步至阶段 5'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
