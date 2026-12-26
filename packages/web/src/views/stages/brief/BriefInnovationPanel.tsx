import { useState } from 'react';
import { Button } from '../../../components/Button.js';
import { Input, Label, Textarea } from '../../../components/Field.js';
import { IconClose, IconPlus, IconSparkles } from '../../../components/Icons.js';
import { BRIEF_INNOVATION_OPTIONS } from './brief-spec.js';

export interface BriefInnovationPanelProps {
  detailNotes: string;
  supplements: string[];
  detectedGaps: string[];
  desiredEffects: string[];
  customInnovations: string[];
  onChangeDetailNotes: (next: string) => void;
  onChangeSupplements: (next: string[]) => void;
  onToggleEffect: (id: string) => void;
  onChangeCustomInnovations: (next: string[]) => void;
}

export function BriefInnovationPanel({
  detailNotes,
  supplements,
  detectedGaps,
  desiredEffects,
  customInnovations,
  onChangeDetailNotes,
  onChangeSupplements,
  onToggleEffect,
  onChangeCustomInnovations,
}: BriefInnovationPanelProps) {
  const [newSupplement, setNewSupplement] = useState('');
  const [newInnovation, setNewInnovation] = useState('');

  const addSupplement = (text?: string) => {
    const clean = (text ?? newSupplement).trim().slice(0, 120);
    if (!clean) return;
    if (!supplements.includes(clean)) {
      onChangeSupplements([...supplements, clean]);
    }
    if (!text) setNewSupplement('');
  };

  const removeSupplement = (idx: number) => {
    onChangeSupplements(supplements.filter((_, i) => i !== idx));
  };

  const addCustomInnovation = () => {
    const clean = newInnovation.trim().slice(0, 120);
    if (!clean) return;
    if (!customInnovations.includes(clean)) {
      onChangeCustomInnovations([...customInnovations, clean]);
    }
    setNewInnovation('');
  };

  const removeCustomInnovation = (idx: number) => {
    onChangeCustomInnovations(customInnovations.filter((_, i) => i !== idx));
  };

  const remainingGaps = detectedGaps.filter((g) => !supplements.includes(g));

  return (
    <div className="grid gap-4">
      {/* 1. 细节描述与需要补充的事项 */}
      <div className="grid gap-3 rounded-lg border border-line bg-surface-2/40 p-3">
        <div>
          <Label htmlFor="brief-detail-notes" hint="空间氛围、声学/采光、材料构造、流线无障碍、造价分期等">
            细节描述与品质要求
          </Label>
          <Textarea
            id="brief-detail-notes"
            rows={3}
            placeholder="例如：首层沿街尽量通透无柱；保留工业桁架做露明吊顶；客房区与咖啡/展演区做好声学隔断；一期先做老厂房改造，二期补建民宿…"
            value={detailNotes}
            maxLength={2000}
            onChange={(e) => onChangeDetailNotes(e.target.value)}
          />
        </div>

        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium text-ink">
              需要补充确认的事项（{supplements.length}）
            </span>
            <span className="text-[10.5px] text-muted">
              可先记下来，后面一键转进下方可打钩待办表逐条落实
            </span>
          </div>

          {remainingGaps.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-warning/30 bg-warning-soft/35 p-2 text-[11px]">
              <span className="font-medium text-warning">自动发现缺口：</span>
              {remainingGaps.map((gap) => (
                <button
                  key={gap}
                  type="button"
                  onClick={() => addSupplement(gap)}
                  className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-surface px-2 py-0.5 text-[10.5px] text-ink hover:border-accent"
                >
                  <IconPlus size={10} />
                  <span>{gap}</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto]">
            <Input
              aria-label="新增待补充事项"
              placeholder="输入还需和甲方/团队确认的补充项（例如：确认地下车位配比、排油烟井位置）…"
              value={newSupplement}
              maxLength={120}
              onChange={(e) => setNewSupplement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addSupplement();
                }
              }}
            />
            <Button size="sm" onClick={() => addSupplement()}>
              <IconPlus size={12} />
              <span>加入待补充</span>
            </Button>
          </div>

          {supplements.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {supplements.map((item, idx) => (
                <span
                  key={`${item}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1 text-[11px] text-ink"
                >
                  <span>{item}</span>
                  <button
                    type="button"
                    aria-label={`删除待补充-${item}`}
                    onClick={() => removeSupplement(idx)}
                    className="text-faint hover:text-danger"
                  >
                    <IconClose size={11} />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {/* 2. 自己想要的效果 / 创新可选项 */}
      <div className="grid gap-3 rounded-lg border border-line bg-surface-2/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
              <IconSparkles size={13} />
              <span>自己想要的效果 / 创新可选项</span>
            </div>
            <p className="text-[11px] text-muted">
              勾选想在方案中尝试的空间亮点与创新手法，也可以自由添加自己的创意想法
            </p>
          </div>
          <span className="num text-[11px] text-muted">
            已选 {desiredEffects.length + customInnovations.length} 项
          </span>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {BRIEF_INNOVATION_OPTIONS.map((opt) => {
            const active = desiredEffects.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onToggleEffect(opt.id)}
                className={`flex flex-col gap-0.5 rounded-lg border p-2.5 text-left transition-colors ${
                  active
                    ? 'border-accent bg-accent-soft/70 text-ink'
                    : 'border-line bg-surface text-ink hover:border-line-strong'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold">{opt.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-medium ${
                      active ? 'bg-accent text-surface' : 'bg-surface-2 text-muted'
                    }`}
                  >
                    {active ? '已选' : '可选'}
                  </span>
                </div>
                <span className="text-[10.5px] leading-relaxed text-muted">{opt.desc}</span>
              </button>
            );
          })}
        </div>

        <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Input
            aria-label="自定义创新想法"
            placeholder="想自己加点什么创新？例如：入口做一面可投影的红砖景墙、中庭加旋转艺术楼梯…"
            value={newInnovation}
            maxLength={120}
            onChange={(e) => setNewInnovation(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomInnovation();
              }
            }}
          />
          <Button size="sm" variant="secondary" onClick={addCustomInnovation}>
            <IconPlus size={12} />
            <span>添加自定义创新</span>
          </Button>
        </div>

        {customInnovations.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {customInnovations.map((item, idx) => (
              <span
                key={`${item}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent-strong"
              >
                <span>{item}</span>
                <button
                  type="button"
                  aria-label={`删除创新-${item}`}
                  onClick={() => removeCustomInnovation(idx)}
                  className="text-accent hover:text-danger"
                >
                  <IconClose size={11} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
