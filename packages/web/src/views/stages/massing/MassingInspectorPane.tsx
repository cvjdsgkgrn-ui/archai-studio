import type { FacadeStyle } from '@archai/core';
import { MetricStrip, Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { Input, Label, Select } from '../../../components/Field.js';
import {
  IconAlertTriangle,
  IconAlignCenterX,
  IconAlignCenterY,
  IconAlignEast,
  IconAlignNorth,
  IconAlignSouth,
  IconAlignWest,
  IconDistributeX,
  IconDistributeY,
  IconSparkles,
} from '../../../components/Icons.js';
import type { MassingEditMode } from '../../../components/MassingViewer.js';
import { formatComplianceBadge, type BlockCompliance } from '../../../lib/massing-compliance.js';
import {
  blockTotalHeight,
  type BlockAlignAxis,
  type BlockDistributeAxis,
  type computeLiveMetrics,
} from '../../../lib/massing-edit.js';
import { normalizeRoof, normalizeRotDeg, ROOF_TYPES } from '../../../lib/massing-form.js';
import type { DesignTargetsReport, MorphologyPresetId } from '../../../lib/massing-morphology.js';
import type { Massing, MassingBlock, RoofType } from '../../../lib/types.js';
import { MassingExports } from '../MassingExports.js';
import { MassingFormStudioPanel } from './MassingFormStudioPanel.js';

export type MassingInspectorTab = 'inspector' | 'form' | 'export';

export interface MassingInspectorPaneProps {
  massing: Massing;
  projectId: number;
  siteW: number;
  siteD: number;
  draftBlocks: MassingBlock[];
  selectedId: string | null;
  selectedBlock: MassingBlock | null;
  editMode: MassingEditMode;
  inspectorTab: MassingInspectorTab;
  liveMetrics: ReturnType<typeof computeLiveMetrics>;
  complianceById?: Record<string, BlockCompliance>;
  dirty?: boolean;
  onTabChange: (tab: MassingInspectorTab) => void;
  onSelectBlock: (id: string | null) => void;
  onPatchSelected: (patch: Partial<MassingBlock>) => void;
  onDeleteVertex: (index: number) => void;
  onCloneSelected: () => void;
  onRemoveSelected: () => void;
  multiSelectedIds?: string[];
  onToggleMultiSelect?: (id: string) => void;
  onSelectAllBlocks?: () => void;
  onClearMultiSelect?: () => void;
  onAlignBlocks?: (axis: BlockAlignAxis) => void;
  onDistributeBlocks?: (axis: BlockDistributeAxis) => void;
  onAskAgentSolar?: () => void;
  onAskAgentForm?: () => void;
  onAskAgentCheck?: () => void;
  onAskAgentFixCompliance?: () => void;
  onExportModel: (format: 'glb' | 'gltf') => Promise<{ bytes: number; filename: string }>;
  activePreset?: string;
  designNotes: string;
  facadeEnabled: boolean;
  facadeStyle: FacadeStyle;
  facadeSpacing: number;
  facadeDepth: number;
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
  onJumpToDeepen?: () => void;
}

export function MassingInspectorPane({
  massing,
  projectId,
  siteW,
  siteD,
  draftBlocks,
  selectedId,
  selectedBlock,
  editMode,
  inspectorTab,
  liveMetrics,
  complianceById,
  dirty,
  onTabChange,
  onSelectBlock,
  onPatchSelected,
  onDeleteVertex,
  onCloneSelected,
  onRemoveSelected,
  multiSelectedIds,
  onToggleMultiSelect,
  onSelectAllBlocks,
  onClearMultiSelect,
  onAlignBlocks,
  onDistributeBlocks,
  onAskAgentSolar,
  onAskAgentForm,
  onAskAgentCheck,
  onAskAgentFixCompliance,
  onExportModel,
  activePreset,
  designNotes,
  facadeEnabled,
  facadeStyle,
  facadeSpacing,
  facadeDepth,
  savingMeta,
  targets,
  onSculptBlock,
  onAddSkybridge,
  onApplyPreset,
  onDesignNotesChange,
  onSaveFormMeta,
  onAskAgentOptimizeTargets,
  onJumpToDeepen,
}: MassingInspectorPaneProps) {
  const selectedCompliance = selectedBlock ? complianceById?.[selectedBlock.id] : undefined;
  const selectedAlert = formatComplianceBadge(selectedCompliance);
  const activeMultiIds = multiSelectedIds ?? [];
  const multiSet = new Set(activeMultiIds);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <MetricStrip
        columns={4}
        className="shrink-0 sm:grid-cols-2"
        items={[
          { label: '实时 GFA', value: `${liveMetrics.gfa} ㎡` },
          { label: '最高', value: `${liveMetrics.maxHeight} m` },
          { label: '容积率', value: liveMetrics.far },
          { label: '占地面积', value: `${liveMetrics.footprint} ㎡` },
        ]}
      />

      <div
        role="tablist"
        aria-label="右侧工作面板切换"
        className="grid shrink-0 grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1fr)] gap-1 rounded-lg border border-line bg-surface-2 p-1"
      >
        {(
          [
            ['inspector', `属性检查器（${draftBlocks.length}）`],
            ['form', targets.failCount > 0 ? `形体草模 ⚠${targets.failCount}` : '形体草模'],
            ['export', '模型与导出'],
          ] as const
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={inspectorTab === tab}
            onClick={() => onTabChange(tab)}
            className={`truncate rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-colors ${
              inspectorTab === tab ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {inspectorTab === 'inspector' ? (
        <Pane
          role="supporting"
          eyebrow="INSPECTOR"
          title="选中体块属性"
          note={
            selectedBlock
              ? `总高 ${blockTotalHeight(selectedBlock)} m · 密度 ${Math.round(liveMetrics.density * 100)}%`
              : '在左侧 3D 视口中点击任意体块'
          }
          className="flex min-h-0 flex-1 flex-col"
          bodyClassName="grid gap-2.5 p-3.5"
        >
          <div>
            <Label htmlFor={`massing-block-select-${massing.id}`}>当前体块</Label>
            <Select
              id={`massing-block-select-${massing.id}`}
              value={selectedId ?? ''}
              onChange={(e) => onSelectBlock((e.target as HTMLSelectElement).value || null)}
              options={draftBlocks.map((b) => {
                const st = complianceById?.[b.id]?.status;
                const prefix = st && st !== 'ok' ? '⚠ ' : '';
                return {
                  value: b.id,
                  label: `${prefix}${b.label}（${b.mW}×${b.mD}m · ${b.layers}F）`,
                };
              })}
            />
          </div>

          {draftBlocks.length >= 2 && onToggleMultiSelect ? (
            <div className="grid gap-2 rounded-lg border border-line bg-surface-2/60 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-ink">多选对齐</span>
                  <span className="num rounded bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                    {activeMultiIds.length}/{draftBlocks.length}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {onSelectAllBlocks ? (
                    <button
                      type="button"
                      onClick={onSelectAllBlocks}
                      disabled={activeMultiIds.length === draftBlocks.length}
                      className="rounded px-1.5 py-0.5 text-[10.5px] font-medium text-muted transition-colors hover:bg-surface hover:text-ink disabled:opacity-40"
                    >
                      全选
                    </button>
                  ) : null}
                  {onClearMultiSelect && activeMultiIds.length > 0 ? (
                    <button
                      type="button"
                      onClick={onClearMultiSelect}
                      className="rounded px-1.5 py-0.5 text-[10.5px] font-medium text-muted transition-colors hover:bg-surface hover:text-ink"
                    >
                      清空
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap gap-1">
                {draftBlocks.map((b) => {
                  const checked = multiSet.has(b.id);
                  const st = complianceById?.[b.id]?.status;
                  const dotClass =
                    st === 'redline'
                      ? 'bg-danger'
                      : st === 'setback'
                        ? 'bg-warning'
                        : checked
                          ? 'bg-accent'
                          : 'bg-faint/50';
                  return (
                    <button
                      key={b.id}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => onToggleMultiSelect(b.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                        checked
                          ? 'border-accent/50 bg-accent-soft text-ink'
                          : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                      <span className="max-w-[96px] truncate">{b.label}</span>
                    </button>
                  );
                })}
              </div>

              {activeMultiIds.length >= 2 && onAlignBlocks ? (
                <div className="grid gap-1.5 border-t border-line/70 pt-2">
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['west', '西对齐', IconAlignWest],
                        ['centerX', '东西居中', IconAlignCenterX],
                        ['east', '东对齐', IconAlignEast],
                        ['north', '北对齐', IconAlignNorth],
                        ['centerY', '南北居中', IconAlignCenterY],
                        ['south', '南对齐', IconAlignSouth],
                      ] as const
                    ).map(([axis, label, Icon]) => (
                      <button
                        key={axis}
                        type="button"
                        onClick={() => onAlignBlocks(axis)}
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-line bg-surface px-1.5 py-1 text-[10.5px] font-medium text-ink transition-colors hover:border-accent/45 hover:bg-accent-soft/50"
                      >
                        <Icon size={11} className="text-muted" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                  {activeMultiIds.length >= 3 && onDistributeBlocks ? (
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => onDistributeBlocks('x')}
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[10.5px] font-medium text-ink transition-colors hover:border-accent/45 hover:bg-accent-soft/50"
                      >
                        <IconDistributeX size={11} className="text-muted" />
                        <span>X 等距分布</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDistributeBlocks('y')}
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[10.5px] font-medium text-ink transition-colors hover:border-accent/45 hover:bg-accent-soft/50"
                      >
                        <IconDistributeY size={11} className="text-muted" />
                        <span>Y 等距分布</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="text-[10px] text-faint">
                  勾选 ≥2 块或在 3D 视口按住 Shift 点击可多选对齐（支持 ⌘Z 撤销）
                </p>
              )}
            </div>
          ) : null}

          {selectedAlert ? (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                selectedCompliance?.status === 'redline'
                  ? 'border-danger/35 bg-danger-soft text-danger'
                  : 'border-warning/35 bg-warning-soft text-warning'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <IconAlertTriangle size={12} />
                <span>{selectedAlert}</span>
              </span>
              {onAskAgentFixCompliance ? (
                <Button size="sm" variant="secondary" onClick={onAskAgentFixCompliance}>
                  {selectedCompliance?.groundFloorViolation ? '一键平移纠偏' : '一键退台纠偏'}
                </Button>
              ) : null}
            </div>
          ) : null}

          {selectedBlock ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor={`block-label-${massing.id}`}>名称</Label>
                  <Input
                    id={`block-label-${massing.id}`}
                    value={selectedBlock.label}
                    maxLength={30}
                    onChange={(e) => onPatchSelected({ label: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor={`block-kind-${massing.id}`}>类型</Label>
                  <Select
                    id={`block-kind-${massing.id}`}
                    value={selectedBlock.kind ?? 'volume'}
                    onChange={(e) =>
                      onPatchSelected({
                        kind: (e.target as HTMLSelectElement).value as 'volume' | 'support',
                      })
                    }
                    options={[
                      { value: 'volume', label: '主体体量' },
                      { value: 'support', label: '辅助配套' },
                    ]}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor={`block-mw-${massing.id}`}>宽 mW (m)</Label>
                  <Input
                    id={`block-mw-${massing.id}`}
                    type="number"
                    step={0.5}
                    min={2}
                    max={siteW}
                    value={selectedBlock.mW}
                    onChange={(e) => onPatchSelected({ mW: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <Label htmlFor={`block-md-${massing.id}`}>深 mD (m)</Label>
                  <Input
                    id={`block-md-${massing.id}`}
                    type="number"
                    step={0.5}
                    min={2}
                    max={siteD}
                    value={selectedBlock.mD}
                    onChange={(e) => onPatchSelected({ mD: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor={`block-ox-${massing.id}`}>基点 X (m)</Label>
                  <Input
                    id={`block-ox-${massing.id}`}
                    type="number"
                    step={0.5}
                    min={0}
                    max={Math.max(0, siteW - selectedBlock.mW)}
                    value={selectedBlock.ox}
                    onChange={(e) => onPatchSelected({ ox: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <Label htmlFor={`block-oy-${massing.id}`}>基点 Y (m)</Label>
                  <Input
                    id={`block-oy-${massing.id}`}
                    type="number"
                    step={0.5}
                    min={0}
                    max={Math.max(0, siteD - selectedBlock.mD)}
                    value={selectedBlock.oy}
                    onChange={(e) => onPatchSelected({ oy: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label htmlFor={`block-layers-${massing.id}`}>层数</Label>
                  <Input
                    id={`block-layers-${massing.id}`}
                    type="number"
                    min={1}
                    max={40}
                    value={selectedBlock.layers}
                    onChange={(e) => onPatchSelected({ layers: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <Label htmlFor={`block-floorh-${massing.id}`}>层高 (m)</Label>
                  <Input
                    id={`block-floorh-${massing.id}`}
                    type="number"
                    step={0.1}
                    min={2.2}
                    max={8}
                    value={selectedBlock.floorH}
                    onChange={(e) => onPatchSelected({ floorH: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <Label htmlFor={`block-base-${massing.id}`}>底标高</Label>
                  <Input
                    id={`block-base-${massing.id}`}
                    type="number"
                    step={0.5}
                    min={-60}
                    max={60}
                    value={selectedBlock.baseElev}
                    onChange={(e) => onPatchSelected({ baseElev: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/60 p-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-ink">旋转角 (°)</span>
                  <span className="num text-[11px] text-muted">
                    {normalizeRotDeg(selectedBlock.rotDeg)}°
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    aria-label="旋转角滑块"
                    min={-180}
                    max={180}
                    step={1}
                    value={normalizeRotDeg(selectedBlock.rotDeg)}
                    onChange={(e) =>
                      onPatchSelected({ rotDeg: normalizeRotDeg(Number(e.target.value)) })
                    }
                    className="flex-1 accent-[var(--color-accent)]"
                  />
                  <Input
                    type="number"
                    aria-label="旋转角数值"
                    min={-180}
                    max={180}
                    step={1}
                    value={normalizeRotDeg(selectedBlock.rotDeg)}
                    onChange={(e) =>
                      onPatchSelected({ rotDeg: normalizeRotDeg(Number(e.target.value)) })
                    }
                    className="num w-16 px-1.5 py-0.5 text-[11px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor={`block-roof-${massing.id}`}>屋顶形态</Label>
                  <Select
                    id={`block-roof-${massing.id}`}
                    value={selectedBlock.roof?.type ?? 'flat'}
                    onChange={(e) => {
                      const type = (e.target as HTMLSelectElement).value as RoofType;
                      const cur = normalizeRoof(selectedBlock.roof);
                      onPatchSelected({ roof: { type, height: cur.height } });
                    }}
                    options={(['flat', 'shed', 'gable', 'hip'] as RoofType[]).map((t) => ({
                      value: t,
                      label: ROOF_TYPES[t],
                    }))}
                  />
                </div>
                {selectedBlock.roof && selectedBlock.roof.type !== 'flat' ? (
                  <div>
                    <Label htmlFor={`block-roofh-${massing.id}`}>坡高 (m)</Label>
                    <Input
                      id={`block-roofh-${massing.id}`}
                      type="number"
                      step={0.1}
                      min={0.5}
                      max={15}
                      value={normalizeRoof(selectedBlock.roof).height}
                      onChange={(e) => {
                        const cur = normalizeRoof(selectedBlock.roof);
                        onPatchSelected({
                          roof: normalizeRoof({ type: cur.type, height: Number(e.target.value) }),
                        });
                      }}
                    />
                  </div>
                ) : null}
              </div>

              {selectedBlock.polygon && selectedBlock.polygon.length >= 3 ? (
                <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/60 p-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-ink">
                      轮廓顶点（{selectedBlock.polygon.length}/16）
                    </span>
                    <span className="text-[10px] text-faint">
                      {editMode === 'vertex' ? '3D 点浅蓝盘加点' : '切「顶点塑形」改轮廓'}
                    </span>
                  </div>
                  <div className="grid max-h-28 grid-cols-2 gap-1 overflow-y-auto">
                    {selectedBlock.polygon.map((p, idx) => (
                      <div
                        key={`${idx}-${p.x}-${p.y}`}
                        className="flex items-center justify-between rounded border border-line/70 bg-surface px-1.5 py-0.5 text-[10.5px]"
                      >
                        <span className="num text-muted">
                          #{idx + 1} ({p.x}, {p.y})
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteVertex(idx)}
                          disabled={selectedBlock.polygon!.length <= 3}
                          title={
                            selectedBlock.polygon!.length <= 3
                              ? '至少保留 3 个顶点'
                              : `删除顶点 #${idx + 1}`
                          }
                          className="ml-1 rounded px-1 text-faint transition-colors hover:bg-surface-2 hover:text-danger disabled:opacity-30"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {onAskAgentSolar || onAskAgentForm || onAskAgentCheck ? (
                <div className="grid gap-1.5 rounded-lg border border-accent/25 bg-accent-soft/35 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink">
                      <IconSparkles size={12} className="text-accent" />
                      <span>Agent 协同</span>
                    </span>
                    {dirty ? (
                      <span className="text-[10px] text-warning">草稿未保存，写库前请先 ⌘S</span>
                    ) : (
                      <span className="text-[10px] text-muted">原地联动 3D 视口</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {onAskAgentSolar ? (
                      <Button size="sm" variant="secondary" onClick={onAskAgentSolar}>
                        核算此体块日照
                      </Button>
                    ) : null}
                    {onAskAgentForm ? (
                      <Button size="sm" variant="secondary" onClick={onAskAgentForm}>
                        让 Agent 调形态
                      </Button>
                    ) : null}
                    {onAskAgentCheck ? (
                      <Button size="sm" variant="secondary" onClick={onAskAgentCheck}>
                        核验红线合规
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button size="sm" variant="secondary" onClick={onCloneSelected}>
                  复制体块
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={onRemoveSelected}
                  disabled={draftBlocks.length <= 1}
                >
                  删除体块
                </Button>
              </div>
            </>
          ) : null}
        </Pane>
      ) : inspectorTab === 'form' ? (
        <MassingFormStudioPanel
          selectedBlock={selectedBlock}
          blockCount={draftBlocks.length}
          activePreset={activePreset}
          designNotes={designNotes}
          facadeEnabled={facadeEnabled}
          facadeStyle={facadeStyle}
          facadeSpacing={facadeSpacing}
          facadeDepth={facadeDepth}
          savedFormMeta={massing.rules.formMeta}
          savingMeta={savingMeta}
          targets={targets}
          onSculptBlock={onSculptBlock}
          onAddSkybridge={onAddSkybridge}
          onApplyPreset={onApplyPreset}
          onDesignNotesChange={onDesignNotesChange}
          onSaveFormMeta={onSaveFormMeta}
          onAskAgentOptimizeTargets={onAskAgentOptimizeTargets}
        />
      ) : (
        <Pane
          role="supporting"
          eyebrow="EXPORT"
          title="模型与图纸导出"
          className="flex min-h-0 flex-1 flex-col"
          bodyClassName="grid gap-3.5 p-3.5"
        >
          <MassingExports
            massing={massing}
            projectId={projectId}
            onExportModel={onExportModel}
          />
          {onJumpToDeepen ? (
            <div className="grid gap-2 rounded-lg border border-accent/30 bg-accent-soft/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-ink">交接至第 10 阶段 · 深化</span>
                {massing.rules.formMeta?.preferred ? (
                  <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-surface">
                    主推草模
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] leading-relaxed text-muted">
                当前草模（{draftBlocks.length} 块 · GFA {liveMetrics.gfa} ㎡）可直接生成结构柱网深化指令与回校清单。
              </p>
              <Button size="sm" variant="primary" onClick={onJumpToDeepen}>
                进入第 10 阶段 · 深化 →
              </Button>
            </div>
          ) : null}
        </Pane>
      )}
    </div>
  );
}
