import { useEffect, useState } from 'react';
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
 * 右侧常驻「设计决策单」检查器：
 * 边看群聊/私聊边提炼「空间组织原则 / 必守红线约束 / 待验证风险项」，一键锁定并同步至阶段 5 分区。
 */
export function DecisionLockPanel({ debate, saving, onSave }: DecisionLockPanelProps) {
  const existing = debate.decision;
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

  // 切换不同辩论议题时同步表单内容
  useEffect(() => {
    const dec = debate.decision;
    setResolution(debate.resolution);
    setChosenOption(dec?.chosenOption ?? (debate.mode === 'ab' ? 'hybrid' : ''));
    setPrinciplesText(
      (dec?.spacePrinciples ?? (debate.resolution ? [debate.resolution] : [])).join('\n'),
    );
    setConstraintsText((dec?.hardConstraints ?? []).join('\n'));
    setRisksText((dec?.openRisks ?? []).join('\n'));
  }, [debate.id, debate.resolution, debate.mode, debate.decision]);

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
    <div className="grid gap-3 rounded-xl border border-line bg-surface p-3.5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div>
          <div className="eyebrow text-success">设计决策单</div>
          <div className="text-[11px] text-muted">定稿后直通阶段 5 平面分区</div>
        </div>
        {existing?.locked ? (
          <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success">
            ✓ 已锁定同步
          </span>
        ) : (
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-muted">
            待拍板
          </span>
        )}
      </div>

      {debate.mode === 'ab' ? (
        <div className="grid gap-1.5">
          <span className="text-[11px] font-medium text-muted">最终拍板方向</span>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'A', label: '方案 A' },
                { id: 'B', label: '方案 B' },
                { id: 'hybrid', label: '融合折中' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChosenOption(opt.id)}
                className={`rounded-lg border py-1 text-[11px] transition-colors ${
                  chosenOption === opt.id
                    ? 'border-accent bg-accent text-surface font-medium'
                    : 'border-line bg-surface-2/60 text-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <label className="grid gap-1 text-[11px] text-muted">
        <span className="font-medium">定稿收敛结论</span>
        <Textarea
          rows={2}
          value={resolution}
          onChange={(e) => setResolution(e.target.value)}
          placeholder="用一两句话明确最终拍板的空间方向…"
        />
      </label>

      <label className="grid gap-1 text-[11px] text-muted">
        <span className="font-medium">空间组织原则（每行一条）</span>
        <Textarea
          rows={2}
          value={principlesText}
          onChange={(e) => setPrinciplesText(e.target.value)}
          placeholder="首层沿主街全面架空开放&#10;中心偏心小中庭串联两层展厅"
        />
      </label>

      <label className="grid gap-1 text-[11px] text-muted">
        <span className="font-medium">必守红线约束（每行一条）</span>
        <Textarea
          rows={2}
          value={constraintsText}
          onChange={(e) => setConstraintsText(e.target.value)}
          placeholder="保留老厂房原结构柱网&#10;北侧退距满足日照要求"
        />
      </label>

      <label className="grid gap-1 text-[11px] text-muted">
        <span className="font-medium">待验证风险项（每行一条）</span>
        <Textarea
          rows={2}
          value={risksText}
          onChange={(e) => setRisksText(e.target.value)}
          placeholder="核验中庭防火分区与防排烟"
        />
      </label>

      <label className="flex items-start gap-1.5 text-[11px] leading-snug text-muted">
        <input
          type="checkbox"
          checked={syncToChecklist}
          onChange={(e) => setSyncToChecklist(e.target.checked)}
          className="mt-0.5 accent-accent"
        />
        <span>同步将待验证项加入第 2 阶段任务书待办</span>
      </label>

      <div className="grid grid-cols-2 gap-2 pt-1">
        <Button size="sm" variant="secondary" onClick={() => handleLock(false)} disabled={saving}>
          保存草稿
        </Button>
        <Button size="sm" variant="primary" onClick={() => handleLock(true)} disabled={saving}>
          {saving ? '同步中…' : '锁定并同步阶段 5'}
        </Button>
      </div>
    </div>
  );
}
