// 深化 CAD 工作台单行 38px 顶栏 + 展开的自定义标高编辑条
import type { Dispatch, SetStateAction } from 'react';
import { Button } from '../../../components/Button.js';
import { IconRedo, IconUndo } from '../../../components/Icons.js';
import { EXPORT_GROUP_SUMMARY } from '../../../lib/floor-plan-export.js';
import {
  GB_DEFAULT_CUT_OFFSET_M,
  type FloorLevelInfo,
  type FloorPlanModel,
} from '../../../lib/floor-plan-model.js';
import type { OpenMenu, ViewMode } from './floor-plan-studio-helpers.js';
import { IconBolt, IconChevronDown, IconExport, IconSave } from './floor-plan-tool-icons.js';

export interface FloorPlanTopBarProps {
  levels: FloorLevelInfo[];
  model: FloorPlanModel;
  currentFloor: number;
  currentLevel: FloorLevelInfo;
  maxFloor: number;
  gridX: number;
  gridY: number;
  showLevelEditor: boolean;
  setShowLevelEditor: Dispatch<SetStateAction<boolean>>;
  openMenu: OpenMenu;
  setOpenMenu: Dispatch<SetStateAction<OpenMenu>>;
  viewMode: ViewMode;
  setViewMode: Dispatch<SetStateAction<ViewMode>>;
  canUndo: boolean;
  canRedo: boolean;
  exporting: boolean;
  saving: boolean;
  dirty: boolean;
  hasSaveHandler: boolean;
  compactInputClass: string;
  setCurrentFloor: Dispatch<SetStateAction<number>>;
  updateModel: (
    updater: (prev: FloorPlanModel) => FloorPlanModel,
    opts?: { recordHistory?: boolean },
  ) => void;
  updateCustomLevels: (updater: (cur: FloorLevelInfo[]) => FloorLevelInfo[]) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleSave: () => void | Promise<void>;
  handleGenerateFullShell: () => void;
  handleGenerateExteriorWalls: () => void;
  handleGenerateColumnBeams: () => void;
  handleCopyFloorToUpper: () => void;
  handleSyncAxesFromGrid: () => void;
  handleClearCurrentFloor: () => void;
  handleExportDxf: () => void;
  handleExportAllFloorsDxf: () => void;
  handleExportSvg: () => void;
  handleExport2DPng: () => void | Promise<void>;
  handleExportGlb: () => void | Promise<void>;
  handleExportObj: () => void;
  handleExport3DPng: () => void | Promise<void>;
}

export function FloorPlanTopBar({
  levels,
  model,
  currentFloor,
  currentLevel,
  maxFloor,
  gridX,
  gridY,
  showLevelEditor,
  setShowLevelEditor,
  openMenu,
  setOpenMenu,
  viewMode,
  setViewMode,
  canUndo,
  canRedo,
  exporting,
  saving,
  dirty,
  hasSaveHandler,
  compactInputClass,
  setCurrentFloor,
  updateModel,
  updateCustomLevels,
  handleUndo,
  handleRedo,
  handleSave,
  handleGenerateFullShell,
  handleGenerateExteriorWalls,
  handleGenerateColumnBeams,
  handleCopyFloorToUpper,
  handleSyncAxesFromGrid,
  handleClearCurrentFloor,
  handleExportDxf,
  handleExportAllFloorsDxf,
  handleExportSvg,
  handleExport2DPng,
  handleExportGlb,
  handleExportObj,
  handleExport3DPng,
}: FloorPlanTopBarProps) {
  return (
    <>
      {/* 1. 单行 38px 经典 CAD 工作台顶栏（楼层 · 剖切 | 视图 · 快速建模 · 撤销/重做 · 导出 · 保存） */}
      <header className="flex flex-wrap items-center justify-between gap-1 rounded-t-xl border-b border-line bg-rail px-2 py-1 text-[11px] xl:flex-nowrap">
        <div className="flex shrink-0 items-center gap-1">
          <div className="flex items-center gap-0.5 rounded-lg border border-line bg-surface-2 p-0.5 text-[10.5px]">
            {levels.map((lv) => (
              <button
                key={lv.floor}
                type="button"
                title={`${lv.label}（标高 ${lv.elev === 0 ? '±0.00' : `+${lv.elev.toFixed(2)}`} m，层高 ${lv.floorHeight.toFixed(2)} m）`}
                onClick={() => setCurrentFloor(lv.floor)}
                className={`rounded-md px-1.5 py-0.5 font-medium transition-colors whitespace-nowrap ${
                  currentFloor === lv.floor
                    ? 'bg-accent text-surface shadow-card'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {lv.label}
              </button>
            ))}
            <button
              type="button"
              aria-label="自定义标高"
              onClick={() => setShowLevelEditor((v) => !v)}
              className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                showLevelEditor || model.customLevels
                  ? 'bg-accent-soft text-ink'
                  : 'text-muted hover:text-ink'
              }`}
              title="自定义楼层标高与加减层数"
            >
              标高{model.customLevels ? ' ✓' : ''}
            </button>
          </div>

          <div
            className="flex items-center gap-0.5 rounded-lg border border-line bg-surface-2 px-1.5 py-0.5 text-[10.5px]"
            title="GB/T 50104 建筑制图标准规定平面图为沿窗台之上水平剖切向下投影，默认取本层楼面 +1.20m"
          >
            <span className="whitespace-nowrap text-muted">剖切</span>
            <input
              aria-label="水平剖切偏移高度"
              type="number"
              min={0.3}
              max={6.0}
              step={0.1}
              value={model.cutOffsetM}
              onChange={(e) => {
                const v = Math.max(0.3, Math.min(6.0, Number(e.target.value) || GB_DEFAULT_CUT_OFFSET_M));
                updateModel((prev) => ({ ...prev, cutOffsetM: Math.round(v * 100) / 100 }));
              }}
              className="num h-5 w-10 rounded border border-line-strong bg-surface px-1 text-[10.5px] text-ink outline-none focus:border-accent"
            />
            {[1.2, 1.5, 1.8].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => updateModel((prev) => ({ ...prev, cutOffsetM: preset }))}
                className={`whitespace-nowrap rounded px-1 py-0.5 text-[10px] transition-colors ${
                  Math.abs(model.cutOffsetM - preset) < 0.01
                    ? 'bg-accent-soft font-semibold text-ink'
                    : 'text-muted hover:text-ink'
                }`}
              >
                +{preset}m
              </button>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <div className="flex items-center rounded-lg border border-line bg-surface-2 p-0.5 text-[10.5px]">
            {(
              [
                ['2d', '2D', '2D 平面'],
                ['split', '2D+3D', '2D + 3D 同步'],
                ['3d', '3D', '3D 预览'],
              ] as [ViewMode, string, string][]
            ).map(([k, shortLabel, fullLabel]) => (
              <button
                key={k}
                type="button"
                aria-label={fullLabel}
                title={fullLabel}
                onClick={() => setViewMode(k)}
                className={`whitespace-nowrap rounded-md px-1.5 py-0.5 font-medium transition-colors ${
                  viewMode === k ? 'bg-accent text-surface shadow-card' : 'text-muted hover:text-ink'
                }`}
              >
                {shortLabel}
              </button>
            ))}
          </div>

          {/* 快速建模下拉菜单 */}
          <div data-studio-popover="true" className="relative">
            <Button
              size="sm"
              variant="secondary"
              aria-label="快速建模"
              aria-expanded={openMenu === 'quick-build'}
              onClick={() => setOpenMenu((m) => (m === 'quick-build' ? 'none' : 'quick-build'))}
              title="快速建模与楼层操作"
              className="!h-7 !px-2 !text-[10.5px]"
              icon={<IconBolt size={12} />}
            >
              建模
              <IconChevronDown size={11} className="text-muted" />
            </Button>
            {openMenu === 'quick-build' ? (
              <div
                role="menu"
                className="absolute right-0 top-[calc(100%+6px)] z-30 w-56 rounded-xl border border-line bg-surface p-1.5 shadow-float"
              >
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-faint">
                  体块自动生成与楼层操作
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleGenerateFullShell();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg bg-accent-soft/60 px-2.5 py-2 text-left text-[12px] font-semibold text-ink hover:bg-accent-soft"
                >
                  <span>一键全楼建模</span>
                  <span className="text-[10px] text-muted">柱间墙+跨中窗</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleGenerateExteriorWalls();
                    setOpenMenu('none');
                  }}
                  className="mt-0.5 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                >
                  <span>生成体块外墙</span>
                  <span className="text-[10px] text-faint">柱间分跨 · {currentLevel.label}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleGenerateColumnBeams();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                >
                  <span>生成柱网主梁</span>
                  <span className="text-[10px] text-faint">{currentLevel.label}</span>
                </button>
                {currentFloor < maxFloor ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleCopyFloorToUpper();
                      setOpenMenu('none');
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                  >
                    <span>复制本层→{currentFloor + 1}F</span>
                    <span className="text-[10px] text-faint">拷贝</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleSyncAxesFromGrid();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                >
                  <span>按轴网重置柱网（{gridX}×{gridY}m）</span>
                </button>
                <div className="my-1 h-px bg-line" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleClearCurrentFloor();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-danger hover:bg-danger-soft"
                >
                  <span>清空本层</span>
                  <span className="text-[10px] opacity-75">⌘Z 可撤销</span>
                </button>
              </div>
            ) : null}
          </div>

          {/* 撤销 / 重做 */}
          <div className="flex items-center overflow-hidden rounded-lg border border-line bg-surface">
            <button
              type="button"
              aria-label="撤销"
              disabled={!canUndo}
              onClick={handleUndo}
              title="撤销 (⌘Z / Ctrl+Z)"
              className="flex h-7 w-7 items-center justify-center border-r border-line text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconUndo size={12} />
            </button>
            <button
              type="button"
              aria-label="重做"
              disabled={!canRedo}
              onClick={handleRedo}
              title="重做 (⌘⇧Z / Ctrl+Y)"
              className="flex h-7 w-7 items-center justify-center text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconRedo size={12} />
            </button>
          </div>

          {/* 统一导出菜单 */}
          <div data-studio-popover="true" className="relative">
            <Button
              size="sm"
              variant="secondary"
              disabled={exporting}
              aria-expanded={openMenu === 'export'}
              onClick={() => setOpenMenu((m) => (m === 'export' ? 'none' : 'export'))}
              className="!h-7 !px-2 !text-[10.5px]"
              icon={<IconExport size={12} />}
            >
              {exporting ? '导出中…' : '导出'}
              <IconChevronDown size={11} className="text-muted" />
            </Button>
            {openMenu === 'export' ? (
              <div
                role="menu"
                className="absolute right-0 top-[calc(100%+6px)] z-30 w-64 rounded-xl border border-line bg-surface p-1.5 shadow-float"
              >
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-faint">
                  2D 图纸导出
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleExportDxf();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                >
                  <span>导出分图层 .DXF（CAD）</span>
                  <span className="text-[10px] text-faint">分层</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleExportAllFloorsDxf();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                >
                  <span>导出整栋全楼层合图 .DXF（{levels.length}层）</span>
                  <span className="text-[10px] text-faint">合图</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleExportSvg();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                >
                  <span>导出分层 .SVG</span>
                  <span className="text-[10px] text-faint">矢量</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleExport2DPng();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                >
                  <span>导出 2D 高清图（PNG）</span>
                  <span className="text-[10px] text-faint">2400px</span>
                </button>

                <div className="my-1 h-px bg-line" />
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-faint">
                  3D 模型与渲染
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleExportGlb();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                >
                  <span>导出分组 .GLB</span>
                  <span className="text-[10px] text-faint">通用</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleExportObj();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                >
                  <span>导出分组 .OBJ</span>
                  <span className="text-[10px] text-faint">+MTL</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleExport3DPng();
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-surface-2"
                >
                  <span>导出 3D 渲染图（PNG）</span>
                  <span className="text-[10px] text-faint">1920px</span>
                </button>
                <div className="mt-1 border-t border-line px-2 py-1.5 text-[10px] leading-relaxed text-faint">
                  3D 分组：{EXPORT_GROUP_SUMMARY.slice(0, 4).join(' · ')}
                </div>
              </div>
            ) : null}
          </div>

          {hasSaveHandler ? (
            <Button
              size="sm"
              variant="primary"
              aria-label={saving ? '保存中…' : dirty ? '保存平面构件' : '已保存'}
              disabled={saving || !dirty}
              onClick={() => void handleSave()}
              title="保存平面构件 (⌘S / Ctrl+S)"
              className="!h-7 !px-2 !text-[10.5px]"
              icon={<IconSave size={12} />}
            >
              {saving ? '保存中…' : dirty ? '保存' : '已保存'}
            </Button>
          ) : null}
        </div>
      </header>

      {/* 展开的自定义标高与楼层编辑条 */}
      {showLevelEditor ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2/65 px-3 py-2 text-[11px]">
          <span className="font-semibold text-ink">
            编辑 {currentLevel.label}（底标高{' '}
            {currentLevel.elev === 0 ? '±0.00' : `+${currentLevel.elev.toFixed(2)}`}m）：
          </span>
          <label className="flex items-center gap-1 text-muted">
            本层层高
            <input
              aria-label="自定义当前层高"
              type="number"
              min={2.2}
              max={15}
              step={0.1}
              value={currentLevel.floorHeight}
              onChange={(e) => {
                const nextH = Math.max(2.2, Math.min(15, Number(e.target.value) || 3.9));
                updateCustomLevels((cur) =>
                  cur.map((lv) => (lv.floor === currentFloor ? { ...lv, floorHeight: nextH } : lv)),
                );
              }}
              className={compactInputClass}
            />
            m
          </label>
          {currentFloor === 1 ? (
            <label className="flex items-center gap-1 text-muted">
              首层基准标高
              <input
                aria-label="首层基准标高"
                type="number"
                min={-12}
                max={12}
                step={0.15}
                value={currentLevel.elev}
                onChange={(e) => {
                  const nextElev = Number(e.target.value) || 0;
                  updateCustomLevels((cur) =>
                    cur.map((lv, idx) => (idx === 0 ? { ...lv, elev: nextElev } : lv)),
                  );
                }}
                className={compactInputClass}
              />
              m
            </label>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              updateCustomLevels((cur) => {
                const last = cur[cur.length - 1]!;
                return [
                  ...cur,
                  {
                    floor: cur.length + 1,
                    label: `${cur.length + 1}F`,
                    elev: last.elev + last.floorHeight,
                    floorHeight: last.floorHeight,
                  },
                ];
              });
            }}
          >
            + 加一层
          </Button>
          {levels.length > 1 ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => updateCustomLevels((cur) => cur.slice(0, -1))}
            >
              - 删顶层
            </Button>
          ) : null}
          {model.customLevels ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => updateModel((prev) => ({ ...prev, customLevels: undefined }))}
            >
              恢复体块标高
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
