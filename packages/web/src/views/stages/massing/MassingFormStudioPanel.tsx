import { useState } from 'react';
import type { FacadeStyle } from '@archai/core';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { IconAlertTriangle, IconSparkles } from '../../../components/Icons.js';
import {
  MORPHOLOGY_PRESETS,
  type DesignTargetsReport,
  type MorphologyPresetId,
} from '../../../lib/massing-morphology.js';
import type { MassingBlock, MassingFormMeta } from '../../../lib/types.js';

const FACADE_LABELS: Record<FacadeStyle, string> = {
  fin: '竖向翼片',
  eave: '水平挑檐',
  louver: '格栅百叶',
};

export interface MassingFormStudioPanelProps {
  selectedBlock: MassingBlock | null;
  blockCount: number;
  activePreset?: string;
  designNotes: string;
  facadeEnabled: boolean;
  facadeStyle: FacadeStyle;
  facadeSpacing: number;
  facadeDepth: number;
  savedFormMeta?: MassingFormMeta;
  savingMeta: boolean;
  targets: DesignTargetsReport;
  onSculptBlock: (
    action:
      | 'chamfer'
      | 'lshape'
      | 'roundCorners'
      | 'organicPod'
      | 'courtyardU'
      | 'doubleHeight'
      | 'piloti'
      | 'splitLevel'
      | 'cantilever'
      | 'terrace',
  ) => void;
  onAddSkybridge: () => void;
  onApplyPreset: (preset: MorphologyPresetId) => void;
  onDesignNotesChange: (notes: string) => void;
  onSaveFormMeta: () => void;
  onAskAgentOptimizeTargets?: () => void;
}

export function MassingFormStudioPanel({
  selectedBlock,
  blockCount,
  activePreset,
  designNotes,
  facadeEnabled,
  facadeStyle,
  facadeSpacing,
  facadeDepth,
  savedFormMeta,
  savingMeta,
  targets,
  onSculptBlock,
  onAddSkybridge,
  onApplyPreset,
  onDesignNotesChange,
  onSaveFormMeta,
  onAskAgentOptimizeTargets,
}: MassingFormStudioPanelProps) {
  const [showDecisions, setShowDecisions] = useState(true);

  const isChamfered = Boolean(selectedBlock?.polygon && selectedBlock.polygon.length === 8 && !selectedBlock.note?.includes('[U形院]'));
  const isLShape = Boolean(selectedBlock?.polygon && selectedBlock.polygon.length === 6);
  const isRounded = Boolean(selectedBlock?.polygon && selectedBlock.polygon.length === 16 && selectedBlock.note?.includes('[圆角流线]'));
  const isOrganicPod = Boolean(selectedBlock?.polygon && selectedBlock.polygon.length === 16 && selectedBlock.note?.includes('[椭圆异形]'));
  const isCourtyardU = Boolean(selectedBlock?.polygon && selectedBlock.polygon.length === 8 && selectedBlock.note?.includes('[U形院]'));
  const isLifted = (Number(selectedBlock?.baseElev) || 0) >= 3.2;
  const isSplitLevel = Math.abs((Number(selectedBlock?.baseElev) || 0) - 1.8) < 0.2;
  const hasCantilever = Boolean(
    selectedBlock?.insets?.length &&
      selectedBlock.insets.some((row) => row.s < -0.5 || row.e < -0.5),
  );
  const hasTerrace = Boolean(
    selectedBlock?.insets?.length && selectedBlock.insets.some((row) => row.s >= 0.8),
  );
  const isDoubleGround = Boolean(
    selectedBlock?.heights &&
      selectedBlock.heights.length >= 1 &&
      selectedBlock.heights[0]! >= (selectedBlock.heights[1] ?? selectedBlock.floorH) + 1.1,
  );

  const hasDebateGuidance =
    targets.debatePrinciples.length > 0 ||
    targets.debateConstraints.length > 0 ||
    targets.debateRisks.length > 0;

  return (
    <Pane
      role="supporting"
      eyebrow="FORM STUDY"
      title="形体草模推敲"
      note={selectedBlock ? `当前雕塑目标：${selectedBlock.label}` : '在 3D 视口中选中体块开始塑形'}
      className="flex min-h-0 flex-1 flex-col"
      bodyClassName="grid gap-3 p-3.5"
    >
      {/* 1. 单块形体雕塑工具 */}
      <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/50 p-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-ink">单块雕塑操作</span>
          <span className="text-[10px] text-faint">支持 ⌘Z 撤销</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ['chamfer', isChamfered ? '还原切角' : '平面切角', isChamfered],
              ['lshape', isLShape ? '还原 L 形' : 'L 形凹口', isLShape],
              ['roundCorners', isRounded ? '还原圆角' : '圆角流线体', isRounded],
              ['organicPod', isOrganicPod ? '还原异形' : '椭圆异形体', isOrganicPod],
              ['courtyardU', isCourtyardU ? '还原 U 形院' : 'U 形呼吸院', isCourtyardU],
              ['splitLevel', isSplitLevel ? '还原平层' : '错层 +1.8m', isSplitLevel],
              ['doubleHeight', isDoubleGround ? '还原首层高' : '首层挑高 5.4m', isDoubleGround],
              ['piloti', isLifted ? '还原落地' : '底层架空 4.5m', isLifted],
              ['cantilever', hasCantilever ? '取消悬挑' : '顶层悬挑', hasCantilever],
              ['terrace', hasTerrace ? '取消退台' : '南向阶梯退台', hasTerrace],
            ] as const
          ).map(([action, label, active]) => (
            <button
              key={action}
              type="button"
              disabled={!selectedBlock}
              onClick={() => onSculptBlock(action)}
              className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                active
                  ? 'border-accent/50 bg-accent-soft text-accent'
                  : 'border-line bg-surface text-ink hover:border-accent/40 hover:bg-accent-soft/40'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={blockCount < 2}
          onClick={onAddSkybridge}
          className="mt-0.5 rounded-md border border-dashed border-accent/45 bg-surface px-2.5 py-1.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent-soft/50 disabled:opacity-40"
        >
          + 在体块间架设空中连廊
        </button>
      </div>

      {/* 2. 整案形体原型推敲 */}
      <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/50 p-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-ink">整案形态原型</span>
          <span className="text-[10px] text-faint">一键试探建筑原型</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {MORPHOLOGY_PRESETS.map((preset) => {
            const isCurrent = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset.id)}
                title={preset.desc}
                className={`flex flex-col items-start gap-0.5 rounded-md border px-2 py-1.5 text-left transition-colors ${
                  isCurrent
                    ? 'border-accent bg-accent-soft/60 text-ink'
                    : 'border-line bg-surface text-ink hover:border-accent/40 hover:bg-accent-soft/30'
                }`}
              >
                <span className="text-[11px] font-medium">{preset.label}</span>
                <span className="line-clamp-1 text-[9.5px] text-muted">{preset.desc}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. 前序硬指标与第 4 阶段决策单核查 */}
      <div className="grid gap-2 rounded-lg border border-line bg-surface-2/50 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-ink">前序指标与决策核查</span>
          {targets.failCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded bg-danger-soft px-1.5 py-0.5 text-[10px] font-medium text-danger">
              <IconAlertTriangle size={10} />
              <span>{targets.failCount} 项超标</span>
            </span>
          ) : targets.items.length > 0 ? (
            <span className="rounded bg-success-soft px-1.5 py-0.5 text-[10px] font-medium text-success">
              指标达标
            </span>
          ) : null}
        </div>

        {targets.items.length > 0 ? (
          <div className="grid gap-1">
            {targets.items.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-2 rounded border border-line/70 bg-surface px-2 py-1 text-[11px]"
              >
                <div className="min-w-0">
                  <span className="font-medium text-ink">{item.label}</span>
                  <span className="num ml-1.5 text-[10.5px] text-muted">
                    {item.actual} / {item.target}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    item.status === 'fail'
                      ? 'bg-danger-soft text-danger'
                      : item.status === 'warn'
                        ? 'bg-warning-soft text-warning'
                        : 'bg-success-soft text-success'
                  }`}
                >
                  {item.detail}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[10.5px] text-faint">
            在第 1/2 阶段补全限高、容积率或任务书建面后，这里会实时核查当前草模。
          </p>
        )}

        {targets.failCount > 0 && onAskAgentOptimizeTargets ? (
          <Button size="sm" variant="secondary" onClick={onAskAgentOptimizeTargets}>
            <IconSparkles size={11} className="text-accent" />
            <span>让 Agent 按超标项优化形体</span>
          </Button>
        ) : null}

        {hasDebateGuidance ? (
          <div className="border-t border-line/70 pt-1.5">
            <button
              type="button"
              onClick={() => setShowDecisions((v) => !v)}
              className="flex w-full items-center justify-between text-[10.5px] font-medium text-muted hover:text-ink"
            >
              <span>第 4 阶段已锁定决策对照</span>
              <span>{showDecisions ? '收起' : '展开'}</span>
            </button>
            {showDecisions ? (
              <div className="mt-1.5 grid gap-1 text-[10.5px] leading-relaxed">
                {targets.debatePrinciples.slice(0, 3).map((p, i) => (
                  <div key={`p-${i}`} className="rounded bg-surface px-2 py-1 text-ink">
                    <span className="mr-1 text-accent">•</span>
                    {p}
                  </div>
                ))}
                {targets.debateConstraints.slice(0, 3).map((c, i) => (
                  <div key={`c-${i}`} className="rounded bg-warning-soft/50 px-2 py-1 text-ink">
                    <span className="mr-1 font-medium text-warning">约束</span>
                    {c}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 4. 草模深化交接意图（表皮 + 形体备忘） */}
      <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/50 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-ink">深化交接意图</span>
          <span className="text-[10px] text-muted">
            {facadeEnabled
              ? `${FACADE_LABELS[facadeStyle]} · 距${facadeSpacing.toFixed(1)}m · 挑${facadeDepth.toFixed(1)}m`
              : '未启用表皮'}
          </span>
        </div>
        <textarea
          aria-label="形体深化备忘"
          rows={2}
          value={designNotes}
          onChange={(e) => onDesignNotesChange(e.target.value)}
          placeholder="记录给第 10 阶段深化的关键形体意图（如主入口雨棚、屋顶露台、幕墙模数）…"
          className="w-full resize-none rounded-md border border-line bg-surface px-2 py-1.5 text-[11px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-faint">
            {savedFormMeta?.facade?.enabled
              ? `已存表皮：${FACADE_LABELS[savedFormMeta.facade.style]}`
              : '保存后将带入导出与深化'}
          </span>
          <Button size="sm" variant="secondary" onClick={onSaveFormMeta} disabled={savingMeta}>
            {savingMeta ? '保存中…' : '保存草模意图'}
          </Button>
        </div>
      </div>
    </Pane>
  );
}
