// 深化工作台右侧 300px 竖向全参数属性检查器（墙/门窗/柱/梁/挑空/楼梯/房间 7 类构件精编）
import { Button } from '../../../components/Button.js';
import {
  BEAM_KIND_META,
  COLUMN_SHAPE_META,
  OPENING_KIND_META,
  ROOM_COLOR_PRESETS,
  STAIR_KIND_META,
  WALL_KIND_META,
  centerOpeningInClearSpan,
  clampOpeningToWall,
  roomAreaSqm,
  wallLengthM,
  type AxisLine,
  type BeamKind,
  type ColumnShape,
  type FloorLevelInfo,
  type FloorPlanModel,
  type OpeningKind,
  type PlanBeam,
  type PlanColumn,
  type PlanOpening,
  type PlanRoom,
  type PlanSlabVoid,
  type PlanStair,
  type PlanWall,
  type StairKind,
  type WallKind,
} from '../../../lib/floor-plan-model.js';

export interface FloorPlanInspectorProps {
  levels: FloorLevelInfo[];
  wallById: Map<string, PlanWall>;
  selectedWall: PlanWall | null;
  selectedOpening: PlanOpening | null;
  selectedColumn: PlanColumn | null;
  selectedBeam: PlanBeam | null;
  selectedSlabVoid: PlanSlabVoid | null;
  selectedStair: PlanStair | null;
  selectedRoom: PlanRoom | null;
  selectedAxis?: AxisLine | null;
  axes?: AxisLine[];
  axisLinkStructure?: boolean;
  onToggleAxisLinkStructure?: () => void;
  onMoveAxis?: (axisId: string, nextCoord: number) => void;
  onAddParallelAxis?: (sourceAxisId: string) => void;
  onRelabelAxes?: () => void;
  onUpdateModel: (updater: (prev: FloorPlanModel) => FloorPlanModel) => void;
  onRotateSelected: (deltaDeg: number) => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onQuickAddOpening?: (wallId: string, kind: OpeningKind) => void;
  onSplitWall?: (wallId: string) => void;
  onQuickBuild?: () => void;
  onPickTool?: (tool: 'wall' | 'opening' | 'column' | 'room') => void;
}

const INSPECTOR_SELECT =
  'h-8 w-full rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[12px] leading-normal text-ink outline-none transition-colors focus:border-accent';
const INSPECTOR_INPUT =
  'num h-8 w-full rounded-md border border-line bg-surface-2 px-2.5 text-[12px] text-ink outline-none transition-colors focus:border-accent';
const FIELD_LABEL = 'text-[10.5px] font-medium text-muted';

function InspectorHeader({ title, badge }: { title: string; badge: string }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="eyebrow">选中构件</div>
        <h3 className="mt-0.5 flex items-center gap-1.5 text-[13.5px] font-semibold tracking-tight text-ink">
          <span className="h-2 w-2 shrink-0 rounded-[2px] bg-blue-600" />
          <span className="truncate">{title}</span>
        </h3>
      </div>
      <span className="shrink-0 rounded-md border border-accent/25 bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-ink">
        {badge}
      </span>
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ['V', '选择/拖拽'],
  ['W', '画墙笔刷'],
  ['O', '放门窗'],
  ['C', '放柱'],
  ['B', '画梁'],
  ['M', '测距'],
  ['R', '旋转构件'],
  ['⌘D', '复制构件'],
  ['⌘Z', '撤销'],
  ['⌘S', '保存'],
  ['0', '适配视图'],
  ['Del', '删除选中'],
];

export function FloorPlanInspector({
  levels,
  wallById,
  selectedWall,
  selectedOpening,
  selectedColumn,
  selectedBeam,
  selectedSlabVoid,
  selectedStair,
  selectedRoom,
  selectedAxis = null,
  axes = [],
  axisLinkStructure = true,
  onToggleAxisLinkStructure,
  onMoveAxis,
  onAddParallelAxis,
  onRelabelAxes,
  onUpdateModel,
  onRotateSelected,
  onDuplicateSelected,
  onDeleteSelected,
  onQuickAddOpening,
  onSplitWall,
  onQuickBuild,
  onPickTool,
}: FloorPlanInspectorProps) {
  const updateColumnAndClampOpenings = (
    colId: string,
    patch: (c: PlanColumn) => PlanColumn,
  ) => {
    onUpdateModel((prev) => {
      const nextColumns = prev.columns.map((c) => (c.id === colId ? patch(c) : c));
      const wMap = new Map(prev.walls.map((w) => [w.id, w]));
      return {
        ...prev,
        columns: nextColumns,
        openings: (prev.openings ?? []).map((o) => {
          const hw = wMap.get(o.wallId);
          return hw ? clampOpeningToWall(o, hw, nextColumns) : o;
        }),
      };
    });
  };

  if (selectedWall) {
    const curLen = wallLengthM(selectedWall);
    return (
      <div className="flex flex-col gap-3.5 p-3.5 text-xs">
        <InspectorHeader
          title={`${WALL_KIND_META[selectedWall.kind].label} · ${selectedWall.floor}F`}
          badge="结构墙体"
        />
        <div className="grid grid-cols-2 gap-2.5">
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>墙体类型</span>
            <select
              aria-label="编辑墙体类型"
              value={selectedWall.kind}
              onChange={(e) => {
                const kind = e.target.value as WallKind;
                onUpdateModel((prev) => ({
                  ...prev,
                  walls: prev.walls.map((w) =>
                    w.id === selectedWall.id
                      ? { ...w, kind, thicknessMm: WALL_KIND_META[kind].defaultThicknessMm }
                      : w,
                  ),
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {(Object.keys(WALL_KIND_META) as WallKind[]).map((k) => (
                <option key={k} value={k}>
                  {WALL_KIND_META[k].label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>墙厚 (mm)</span>
            <input
              aria-label="编辑墙厚"
              type="number"
              min={60}
              max={600}
              step={20}
              value={selectedWall.thicknessMm}
              onChange={(e) => {
                const thicknessMm = Math.max(60, Number(e.target.value) || 200);
                onUpdateModel((prev) => ({
                  ...prev,
                  walls: prev.walls.map((w) =>
                    w.id === selectedWall.id ? { ...w, thicknessMm } : w,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>墙高 (m)</span>
            <input
              aria-label="编辑墙高"
              type="number"
              min={0.3}
              max={30}
              step={0.1}
              value={selectedWall.height}
              onChange={(e) => {
                const height = Math.round(Math.max(0.3, Number(e.target.value) || 0.3) * 100) / 100;
                onUpdateModel((prev) => {
                  const nextWalls = prev.walls.map((w) =>
                    w.id === selectedWall.id ? { ...w, height } : w,
                  );
                  const updatedWall = nextWalls.find((w) => w.id === selectedWall.id);
                  return {
                    ...prev,
                    walls: nextWalls,
                    openings: updatedWall
                      ? (prev.openings ?? []).map((o) =>
                          o.wallId === updatedWall.id ? clampOpeningToWall(o, updatedWall, prev.columns) : o,
                        )
                      : prev.openings,
                  };
                });
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>净长度 (m)</span>
            <input
              aria-label="编辑墙体长度"
              type="number"
              min={0.5}
              max={120}
              step={0.1}
              value={curLen}
              onChange={(e) => {
                const targetLen = Math.max(0.5, Number(e.target.value) || curLen);
                const rawLen = Math.hypot(selectedWall.x2 - selectedWall.x1, selectedWall.y2 - selectedWall.y1);
                if (rawLen < 0.05) return;
                const ux = (selectedWall.x2 - selectedWall.x1) / rawLen;
                const uy = (selectedWall.y2 - selectedWall.y1) / rawLen;
                const nx2 = Math.round((selectedWall.x1 + ux * targetLen) * 100) / 100;
                const ny2 = Math.round((selectedWall.y1 + uy * targetLen) * 100) / 100;
                onUpdateModel((prev) => {
                  const nextWalls = prev.walls.map((w) =>
                    w.id === selectedWall.id ? { ...w, x2: nx2, y2: ny2 } : w,
                  );
                  const updatedWall = nextWalls.find((w) => w.id === selectedWall.id);
                  return {
                    ...prev,
                    walls: nextWalls,
                    openings: updatedWall
                      ? (prev.openings ?? []).map((o) =>
                          o.wallId === updatedWall.id ? clampOpeningToWall(o, updatedWall, prev.columns) : o,
                        )
                      : prev.openings,
                  };
                });
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <div className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>所属楼层</span>
            <div className="num flex h-8 items-center rounded-md border border-line bg-canvas px-2.5 text-[12px] text-muted">
              {selectedWall.floor}F
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="eyebrow">构件操作</span>
          <div className="grid grid-cols-2 gap-1.5">
            {onQuickAddOpening ? (
              <>
                <Button size="sm" variant="secondary" onClick={() => onQuickAddOpening(selectedWall.id, 'window')}>
                  + 开窗
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onQuickAddOpening(selectedWall.id, 'door')}>
                  + 开门
                </Button>
              </>
            ) : null}
            {onSplitWall ? (
              <Button size="sm" variant="secondary" onClick={() => onSplitWall(selectedWall.id)}>
                中点拆分
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" onClick={onDuplicateSelected} title="复制 (⌘D / Ctrl+D)">
              复制
            </Button>
            <Button size="sm" variant="danger" className="col-span-2" onClick={onDeleteSelected}>
              删除墙体
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (selectedOpening) {
    return (
      <div className="flex flex-col gap-3.5 p-3.5 text-xs">
        <InspectorHeader title={OPENING_KIND_META[selectedOpening.kind].label} badge="门窗洞口" />
        <div className="grid grid-cols-2 gap-2.5">
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>门窗类型</span>
            <select
              aria-label="编辑门窗类型"
              value={selectedOpening.kind}
              onChange={(e) => {
                const kind = e.target.value as OpeningKind;
                const meta = OPENING_KIND_META[kind];
                const hostWall = wallById.get(selectedOpening.wallId);
                onUpdateModel((prev) => ({
                  ...prev,
                  openings: (prev.openings ?? []).map((o) => {
                    if (o.id !== selectedOpening.id) return o;
                    const next: PlanOpening = {
                      ...o,
                      kind,
                      widthM: meta.defaultWidthM,
                      heightM: meta.defaultHeightM,
                      sillHeightM: meta.defaultSillM,
                    };
                    return hostWall ? clampOpeningToWall(next, hostWall, prev.columns) : next;
                  }),
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {(Object.keys(OPENING_KIND_META) as OpeningKind[]).map((k) => (
                <option key={k} value={k}>
                  {OPENING_KIND_META[k].label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>沿墙偏移 (m)</span>
            <input
              aria-label="编辑门窗沿墙偏移"
              type="number"
              min={0.2}
              step={0.1}
              value={selectedOpening.offsetM}
              onChange={(e) => {
                const offsetM = Number(e.target.value) || 0.5;
                const hostWall = wallById.get(selectedOpening.wallId);
                onUpdateModel((prev) => ({
                  ...prev,
                  openings: (prev.openings ?? []).map((o) => {
                    if (o.id !== selectedOpening.id) return o;
                    const next: PlanOpening = { ...o, offsetM };
                    return hostWall ? clampOpeningToWall(next, hostWall, prev.columns) : next;
                  }),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>窗台高 (m)</span>
            <input
              aria-label="编辑窗台高度"
              type="number"
              min={0}
              max={4}
              step={0.1}
              value={selectedOpening.sillHeightM}
              onChange={(e) => {
                const sillHeightM = Math.max(0, Number(e.target.value) || 0);
                const hostWall = wallById.get(selectedOpening.wallId);
                onUpdateModel((prev) => ({
                  ...prev,
                  openings: (prev.openings ?? []).map((o) => {
                    if (o.id !== selectedOpening.id) return o;
                    const next: PlanOpening = { ...o, sillHeightM };
                    return hostWall ? clampOpeningToWall(next, hostWall, prev.columns) : next;
                  }),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>洞宽 (m)</span>
            <input
              aria-label="编辑洞口宽度"
              type="number"
              min={0.5}
              max={8}
              step={0.1}
              value={selectedOpening.widthM}
              onChange={(e) => {
                const widthM = Math.max(0.5, Number(e.target.value) || 0.9);
                const hostWall = wallById.get(selectedOpening.wallId);
                onUpdateModel((prev) => ({
                  ...prev,
                  openings: (prev.openings ?? []).map((o) => {
                    if (o.id !== selectedOpening.id) return o;
                    const next: PlanOpening = { ...o, widthM };
                    return hostWall ? clampOpeningToWall(next, hostWall, prev.columns) : next;
                  }),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>洞高 (m)</span>
            <input
              aria-label="编辑洞口高度"
              type="number"
              min={0.4}
              max={6}
              step={0.1}
              value={selectedOpening.heightM}
              onChange={(e) => {
                const heightM = Math.max(0.4, Number(e.target.value) || 2.1);
                const hostWall = wallById.get(selectedOpening.wallId);
                onUpdateModel((prev) => ({
                  ...prev,
                  openings: (prev.openings ?? []).map((o) => {
                    if (o.id !== selectedOpening.id) return o;
                    const next: PlanOpening = { ...o, heightM };
                    return hostWall ? clampOpeningToWall(next, hostWall, prev.columns) : next;
                  }),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
        </div>

        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="eyebrow">构件操作</span>
          <div className="grid gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                onUpdateModel((prev) => {
                  const hostWall = prev.walls.find((w) => w.id === selectedOpening.wallId);
                  if (!hostWall) return prev;
                  return {
                    ...prev,
                    openings: (prev.openings ?? []).map((o) =>
                      o.id === selectedOpening.id
                        ? centerOpeningInClearSpan(o, hostWall, prev.columns)
                        : o,
                    ),
                  };
                })
              }
            >
              跨中对齐（避柱）
            </Button>
            {OPENING_KIND_META[selectedOpening.kind].category === 'door' ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  onUpdateModel((prev) => ({
                    ...prev,
                    openings: (prev.openings ?? []).map((o) =>
                      o.id === selectedOpening.id
                        ? { ...o, swingDir: o.swingDir === 1 ? -1 : 1 }
                        : o,
                    ),
                  }))
                }
              >
                翻转开启方向
              </Button>
            ) : null}
            <Button size="sm" variant="danger" onClick={onDeleteSelected}>
              删除门窗
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (selectedColumn) {
    return (
      <div className="flex flex-col gap-3.5 p-3.5 text-xs">
        <InspectorHeader
          title={`${COLUMN_SHAPE_META[selectedColumn.shape].label}${selectedColumn.axisRef ? ` · 轴 ${selectedColumn.axisRef}` : ''}`}
          badge="结构柱"
        />
        <div className="grid grid-cols-2 gap-2.5">
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>柱型</span>
            <select
              aria-label="编辑柱型"
              value={selectedColumn.shape}
              onChange={(e) => {
                const shape = e.target.value as ColumnShape;
                updateColumnAndClampOpenings(selectedColumn.id, (c) => ({
                  ...c,
                  shape,
                  slantDx:
                    shape === 'slanted'
                      ? (c.slantDx ?? 0.9)
                      : shape === 'tie'
                        ? (c.slantDx ?? 1.2)
                        : c.slantDx,
                  slantDy: shape === 'slanted' ? (c.slantDy ?? 0.4) : c.slantDy,
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {(Object.keys(COLUMN_SHAPE_META) as ColumnShape[]).map((s) => (
                <option key={s} value={s}>
                  {COLUMN_SHAPE_META[s].label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>X 坐标 (m)</span>
            <input
              aria-label="柱 X 坐标"
              type="number"
              step={0.5}
              value={selectedColumn.x}
              onChange={(e) => {
                const x = Math.round((Number(e.target.value) || 0) * 100) / 100;
                updateColumnAndClampOpenings(selectedColumn.id, (c) => ({ ...c, x }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>Y 坐标 (m)</span>
            <input
              aria-label="柱 Y 坐标"
              type="number"
              step={0.5}
              value={selectedColumn.y}
              onChange={(e) => {
                const y = Math.round((Number(e.target.value) || 0) * 100) / 100;
                updateColumnAndClampOpenings(selectedColumn.id, (c) => ({ ...c, y }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>柱宽 (mm)</span>
            <input
              aria-label="柱宽 mm"
              type="number"
              min={200}
              max={2000}
              step={50}
              value={selectedColumn.widthMm}
              onChange={(e) => {
                const widthMm = Math.max(200, Number(e.target.value) || 600);
                updateColumnAndClampOpenings(selectedColumn.id, (c) => ({ ...c, widthMm }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>柱深 (mm)</span>
            <input
              aria-label="柱深 mm"
              type="number"
              min={200}
              max={2000}
              step={50}
              value={selectedColumn.depthMm}
              onChange={(e) => {
                const depthMm = Math.max(200, Number(e.target.value) || 600);
                updateColumnAndClampOpenings(selectedColumn.id, (c) => ({ ...c, depthMm }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>起始楼层</span>
            <select
              aria-label="柱起始楼层"
              value={selectedColumn.startFloor}
              onChange={(e) => {
                const startFloor = Number(e.target.value);
                updateColumnAndClampOpenings(selectedColumn.id, (c) => ({
                  ...c,
                  startFloor,
                  endFloor: Math.max(startFloor, c.endFloor),
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {levels.map((lv) => (
                <option key={lv.floor} value={lv.floor}>
                  {lv.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>终止楼层</span>
            <select
              aria-label="柱终止楼层"
              value={selectedColumn.endFloor}
              onChange={(e) => {
                const endFloor = Number(e.target.value);
                updateColumnAndClampOpenings(selectedColumn.id, (c) => ({
                  ...c,
                  endFloor,
                  startFloor: Math.min(c.startFloor, endFloor),
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {levels.map((lv) => (
                <option key={lv.floor} value={lv.floor}>
                  {lv.label}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>旋转角度 (°)</span>
            <input
              aria-label="柱旋转角度"
              type="number"
              min={0}
              max={360}
              step={15}
              value={selectedColumn.rotDeg}
              onChange={(e) => {
                const rotDeg = ((Number(e.target.value) || 0) % 360 + 360) % 360;
                updateColumnAndClampOpenings(selectedColumn.id, (c) => ({ ...c, rotDeg }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          {selectedColumn.shape === 'slanted' || selectedColumn.shape === 'tie' ? (
            <>
              <label className="flex flex-col gap-1">
                <span className={FIELD_LABEL}>倾斜 ΔX (m)</span>
                <input
                  aria-label="斜柱偏移 X"
                  type="number"
                  step={0.1}
                  value={selectedColumn.slantDx ?? 0.9}
                  onChange={(e) => {
                    const slantDx = Number(e.target.value) || 0;
                    updateColumnAndClampOpenings(selectedColumn.id, (c) => ({ ...c, slantDx }));
                  }}
                  className={INSPECTOR_INPUT}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={FIELD_LABEL}>倾斜 ΔY (m)</span>
                <input
                  aria-label="斜柱偏移 Y"
                  type="number"
                  step={0.1}
                  value={selectedColumn.slantDy ?? 0.4}
                  onChange={(e) => {
                    const slantDy = Number(e.target.value) || 0;
                    updateColumnAndClampOpenings(selectedColumn.id, (c) => ({ ...c, slantDy }));
                  }}
                  className={INSPECTOR_INPUT}
                />
              </label>
            </>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="eyebrow">构件操作</span>
          <div className="grid grid-cols-2 gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => onRotateSelected(15)}>
              旋转 +15°
            </Button>
            <Button size="sm" variant="secondary" onClick={onDuplicateSelected} title="复制 (⌘D / Ctrl+D)">
              复制
            </Button>
            <Button size="sm" variant="danger" className="col-span-2" onClick={onDeleteSelected}>
              删除柱子
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (selectedBeam) {
    const curLen = wallLengthM(selectedBeam);
    return (
      <div className="flex flex-col gap-3.5 p-3.5 text-xs">
        <InspectorHeader
          title={`${BEAM_KIND_META[selectedBeam.kind].label} · ${selectedBeam.floor}F`}
          badge="结构梁"
        />
        <div className="grid grid-cols-2 gap-2.5">
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>梁类型</span>
            <select
              aria-label="编辑梁类型"
              value={selectedBeam.kind}
              onChange={(e) => {
                const kind = e.target.value as BeamKind;
                onUpdateModel((prev) => ({
                  ...prev,
                  beams: (prev.beams ?? []).map((b) =>
                    b.id === selectedBeam.id
                      ? {
                          ...b,
                          kind,
                          widthMm: BEAM_KIND_META[kind].defaultWidthMm,
                          depthMm: BEAM_KIND_META[kind].defaultDepthMm,
                        }
                      : b,
                  ),
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {(Object.keys(BEAM_KIND_META) as BeamKind[]).map((k) => (
                <option key={k} value={k}>
                  {BEAM_KIND_META[k].label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>梁宽 (mm)</span>
            <input
              aria-label="编辑梁宽"
              type="number"
              min={150}
              max={1000}
              step={50}
              value={selectedBeam.widthMm}
              onChange={(e) => {
                const widthMm = Math.max(150, Number(e.target.value) || 300);
                onUpdateModel((prev) => ({
                  ...prev,
                  beams: (prev.beams ?? []).map((b) =>
                    b.id === selectedBeam.id ? { ...b, widthMm } : b,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>梁高 (mm)</span>
            <input
              aria-label="编辑梁高"
              type="number"
              min={200}
              max={1800}
              step={50}
              value={selectedBeam.depthMm}
              onChange={(e) => {
                const depthMm = Math.max(200, Number(e.target.value) || 600);
                onUpdateModel((prev) => ({
                  ...prev,
                  beams: (prev.beams ?? []).map((b) =>
                    b.id === selectedBeam.id ? { ...b, depthMm } : b,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>长度 (m)</span>
            <input
              aria-label="编辑梁体长度"
              type="number"
              min={0.5}
              max={120}
              step={0.1}
              value={curLen}
              onChange={(e) => {
                const targetLen = Math.max(0.5, Number(e.target.value) || curLen);
                const rawLen = Math.hypot(selectedBeam.x2 - selectedBeam.x1, selectedBeam.y2 - selectedBeam.y1);
                if (rawLen < 0.05) return;
                const ux = (selectedBeam.x2 - selectedBeam.x1) / rawLen;
                const uy = (selectedBeam.y2 - selectedBeam.y1) / rawLen;
                const nx2 = Math.round((selectedBeam.x1 + ux * targetLen) * 100) / 100;
                const ny2 = Math.round((selectedBeam.y1 + uy * targetLen) * 100) / 100;
                onUpdateModel((prev) => ({
                  ...prev,
                  beams: (prev.beams ?? []).map((b) =>
                    b.id === selectedBeam.id ? { ...b, x2: nx2, y2: ny2 } : b,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>下挂偏移 (m)</span>
            <input
              aria-label="编辑梁下挂偏移"
              type="number"
              min={-1}
              max={4}
              step={0.1}
              value={selectedBeam.topOffsetM ?? 0}
              onChange={(e) => {
                const topOffsetM = Number(e.target.value) || 0;
                onUpdateModel((prev) => ({
                  ...prev,
                  beams: (prev.beams ?? []).map((b) =>
                    b.id === selectedBeam.id ? { ...b, topOffsetM } : b,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
        </div>
        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="eyebrow">构件操作</span>
          <div className="grid grid-cols-2 gap-1.5">
            <Button size="sm" variant="secondary" onClick={onDuplicateSelected} title="复制 (⌘D / Ctrl+D)">
              复制
            </Button>
            <Button size="sm" variant="danger" onClick={onDeleteSelected}>
              删除梁体
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (selectedSlabVoid) {
    return (
      <div className="flex flex-col gap-3.5 p-3.5 text-xs">
        <InspectorHeader title={selectedSlabVoid.label || '楼板挑空'} badge="楼板挑空" />
        <div className="grid grid-cols-2 gap-2.5">
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>挑空名称</span>
            <input
              aria-label="编辑挑空名称"
              type="text"
              value={selectedSlabVoid.label}
              onChange={(e) => {
                const label = e.target.value;
                onUpdateModel((prev) => ({
                  ...prev,
                  slabVoids: (prev.slabVoids ?? []).map((sv) =>
                    sv.id === selectedSlabVoid.id ? { ...sv, label } : sv,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>X 坐标 (m)</span>
            <input
              aria-label="挑空 X 坐标"
              type="number"
              step={0.5}
              value={selectedSlabVoid.x}
              onChange={(e) => {
                const x = Math.round((Number(e.target.value) || 0) * 100) / 100;
                onUpdateModel((prev) => ({
                  ...prev,
                  slabVoids: (prev.slabVoids ?? []).map((sv) =>
                    sv.id === selectedSlabVoid.id ? { ...sv, x } : sv,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>Y 坐标 (m)</span>
            <input
              aria-label="挑空 Y 坐标"
              type="number"
              step={0.5}
              value={selectedSlabVoid.y}
              onChange={(e) => {
                const y = Math.round((Number(e.target.value) || 0) * 100) / 100;
                onUpdateModel((prev) => ({
                  ...prev,
                  slabVoids: (prev.slabVoids ?? []).map((sv) =>
                    sv.id === selectedSlabVoid.id ? { ...sv, y } : sv,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>宽度 (m)</span>
            <input
              aria-label="挑空宽度"
              type="number"
              min={1}
              max={40}
              step={0.5}
              value={selectedSlabVoid.width}
              onChange={(e) => {
                const width = Math.max(1, Number(e.target.value) || 4);
                onUpdateModel((prev) => ({
                  ...prev,
                  slabVoids: (prev.slabVoids ?? []).map((sv) =>
                    sv.id === selectedSlabVoid.id ? { ...sv, width } : sv,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>深度 (m)</span>
            <input
              aria-label="挑空深度"
              type="number"
              min={1}
              max={40}
              step={0.5}
              value={selectedSlabVoid.depth}
              onChange={(e) => {
                const depth = Math.max(1, Number(e.target.value) || 4);
                onUpdateModel((prev) => ({
                  ...prev,
                  slabVoids: (prev.slabVoids ?? []).map((sv) =>
                    sv.id === selectedSlabVoid.id ? { ...sv, depth } : sv,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>开洞起始层</span>
            <select
              aria-label="挑空起始楼层"
              value={selectedSlabVoid.startFloor}
              onChange={(e) => {
                const startFloor = Number(e.target.value);
                onUpdateModel((prev) => ({
                  ...prev,
                  slabVoids: (prev.slabVoids ?? []).map((sv) =>
                    sv.id === selectedSlabVoid.id
                      ? { ...sv, startFloor, endFloor: Math.max(startFloor, sv.endFloor) }
                      : sv,
                  ),
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {levels.map((lv) => (
                <option key={lv.floor} value={lv.floor}>
                  {lv.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>开洞终止层</span>
            <select
              aria-label="挑空终止楼层"
              value={selectedSlabVoid.endFloor}
              onChange={(e) => {
                const endFloor = Number(e.target.value);
                onUpdateModel((prev) => ({
                  ...prev,
                  slabVoids: (prev.slabVoids ?? []).map((sv) =>
                    sv.id === selectedSlabVoid.id
                      ? { ...sv, endFloor, startFloor: Math.min(sv.startFloor, endFloor) }
                      : sv,
                  ),
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {levels.map((lv) => (
                <option key={lv.floor} value={lv.floor}>
                  {lv.label}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>旋转角 (°)</span>
            <input
              aria-label="挑空旋转角"
              type="number"
              min={0}
              max={360}
              step={15}
              value={selectedSlabVoid.rotDeg}
              onChange={(e) => {
                const rotDeg = ((Number(e.target.value) || 0) % 360 + 360) % 360;
                onUpdateModel((prev) => ({
                  ...prev,
                  slabVoids: (prev.slabVoids ?? []).map((sv) =>
                    sv.id === selectedSlabVoid.id ? { ...sv, rotDeg } : sv,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
        </div>
        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="eyebrow">构件操作</span>
          <div className="grid grid-cols-2 gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                onUpdateModel((prev) => ({
                  ...prev,
                  slabVoids: (prev.slabVoids ?? []).map((sv) =>
                    sv.id === selectedSlabVoid.id
                      ? { ...sv, hasRailing: sv.hasRailing === false ? true : false }
                      : sv,
                  ),
                }))
              }
            >
              {selectedSlabVoid.hasRailing === false ? '关闭护栏' : '带玻璃护栏'}
            </Button>
            <Button size="sm" variant="secondary" onClick={onDuplicateSelected} title="复制 (⌘D / Ctrl+D)">
              复制
            </Button>
            <Button size="sm" variant="danger" className="col-span-2" onClick={onDeleteSelected}>
              删除挑空
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (selectedAxis) {
    const isVert = selectedAxis.orientation === 'vertical';
    const sameAxes = axes
      .filter((a) => a.orientation === selectedAxis.orientation)
      .sort((a, b) => a.coord - b.coord);
    const idx = sameAxes.findIndex((a) => a.id === selectedAxis.id);
    const prevAxis = idx > 0 ? sameAxes[idx - 1]! : null;
    const spanFromPrev = prevAxis ? Math.round((selectedAxis.coord - prevAxis.coord) * 100) / 100 : null;
    return (
      <div className="flex flex-col gap-3.5 p-3.5 text-xs">
        <InspectorHeader
          title={`轴 ${selectedAxis.label} · ${isVert ? '纵轴 (X)' : '横轴 (Y)'}`}
          badge="结构轴线"
        />
        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>轴号</span>
            <input
              aria-label="编辑轴号"
              type="text"
              value={selectedAxis.label}
              onChange={(e) => {
                const label = e.target.value;
                onUpdateModel((prev) => ({
                  ...prev,
                  axes: prev.axes.map((a) => (a.id === selectedAxis.id ? { ...a, label } : a)),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>{isVert ? 'X 坐标 (m)' : 'Y 坐标 (m)'}</span>
            <input
              aria-label="编辑轴线坐标"
              type="number"
              step={0.1}
              value={selectedAxis.coord}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (!Number.isFinite(next)) return;
                if (onMoveAxis) onMoveAxis(selectedAxis.id, next);
                else {
                  onUpdateModel((prev) => ({
                    ...prev,
                    axes: prev.axes.map((a) =>
                      a.id === selectedAxis.id ? { ...a, coord: Math.round(next * 100) / 100 } : a,
                    ),
                  }));
                }
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          {prevAxis && spanFromPrev !== null ? (
            <label className="col-span-2 flex flex-col gap-1">
              <span className={FIELD_LABEL}>距前轴（{prevAxis.label}）跨距 (m)</span>
              <input
                aria-label="编辑距前轴跨距"
                type="number"
                min={0.5}
                max={60}
                step={0.1}
                value={spanFromPrev}
                onChange={(e) => {
                  const span = Math.max(0.5, Number(e.target.value) || spanFromPrev);
                  const nextCoord = Math.round((prevAxis.coord + span) * 100) / 100;
                  if (onMoveAxis) onMoveAxis(selectedAxis.id, nextCoord);
                }}
                className={INSPECTOR_INPUT}
              />
            </label>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="eyebrow">微调位置</span>
          <div className="grid grid-cols-4 gap-1">
            {[-0.5, -0.1, 0.1, 0.5].map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => {
                  const nextCoord = Math.round((selectedAxis.coord + step) * 100) / 100;
                  if (onMoveAxis) onMoveAxis(selectedAxis.id, nextCoord);
                }}
                className="num rounded-md border border-line bg-surface-2 py-1 text-[10.5px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-accent-soft"
              >
                {step > 0 ? `+${step}` : step}m
              </button>
            ))}
          </div>
          {onToggleAxisLinkStructure ? (
            <button
              type="button"
              aria-pressed={axisLinkStructure}
              onClick={onToggleAxisLinkStructure}
              className={`mt-1 flex items-center justify-between rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                axisLinkStructure
                  ? 'border-accent/35 bg-accent-soft text-ink'
                  : 'border-line bg-surface-2 text-muted'
              }`}
            >
              <span>联动柱网与墙梁</span>
              <span className="text-[10px]">{axisLinkStructure ? '已开启' : '仅移轴线'}</span>
            </button>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="eyebrow">轴网操作</span>
          <div className="grid grid-cols-2 gap-1.5">
            {onAddParallelAxis ? (
              <Button size="sm" variant="secondary" onClick={() => onAddParallelAxis(selectedAxis.id)}>
                + 新增平行轴线
              </Button>
            ) : null}
            {onRelabelAxes ? (
              <Button size="sm" variant="secondary" onClick={onRelabelAxes}>
                重排轴号
              </Button>
            ) : null}
            <Button size="sm" variant="danger" className="col-span-2" onClick={onDeleteSelected}>
              删除此轴线
            </Button>
          </div>
          <p className="text-[10.5px] leading-relaxed text-faint">
            提示：在 2D 平面直接拖拽轴号圆圈或轴线即可调整位置；移动后可按 ⌘Z 一步撤销。
          </p>
        </div>
      </div>
    );
  }

  if (selectedStair) {
    return (
      <div className="flex flex-col gap-3.5 p-3.5 text-xs">
        <InspectorHeader title={selectedStair.label || '楼梯间'} badge="楼梯间" />
        <div className="grid grid-cols-2 gap-2.5">
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>楼梯间名称</span>
            <input
              aria-label="编辑楼梯间名称"
              type="text"
              value={selectedStair.label}
              onChange={(e) => {
                const label = e.target.value;
                onUpdateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) => (s.id === selectedStair.id ? { ...s, label } : s)),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>楼梯形式</span>
            <select
              aria-label="楼梯形式"
              value={selectedStair.kind}
              onChange={(e) => {
                const kind = e.target.value as StairKind;
                onUpdateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) => (s.id === selectedStair.id ? { ...s, kind } : s)),
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {(Object.keys(STAIR_KIND_META) as StairKind[]).map((k) => (
                <option key={k} value={k}>
                  {STAIR_KIND_META[k].label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>X 坐标 (m)</span>
            <input
              aria-label="楼梯 X 坐标"
              type="number"
              step={0.5}
              value={selectedStair.x}
              onChange={(e) => {
                const x = Math.round((Number(e.target.value) || 0) * 100) / 100;
                onUpdateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) => (s.id === selectedStair.id ? { ...s, x } : s)),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>Y 坐标 (m)</span>
            <input
              aria-label="楼梯 Y 坐标"
              type="number"
              step={0.5}
              value={selectedStair.y}
              onChange={(e) => {
                const y = Math.round((Number(e.target.value) || 0) * 100) / 100;
                onUpdateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) => (s.id === selectedStair.id ? { ...s, y } : s)),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>
              {selectedStair.kind === 'spiral' || selectedStair.kind === 'curved' ? '直径 (m)' : '宽度 (m)'}
            </span>
            <input
              aria-label="楼梯间宽度"
              type="number"
              min={1.2}
              max={16}
              step={0.1}
              value={selectedStair.width}
              onChange={(e) => {
                const width = Math.max(1.2, Math.min(16, Math.round((Number(e.target.value) || 3.6) * 100) / 100));
                onUpdateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) =>
                    s.id === selectedStair.id
                      ? s.kind === 'spiral' || s.kind === 'curved'
                        ? { ...s, width, depth: width }
                        : { ...s, width }
                      : s,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>
              {selectedStair.kind === 'spiral' || selectedStair.kind === 'curved' ? '深度 (同步)' : '深度 (m)'}
            </span>
            <input
              aria-label="楼梯间深度"
              type="number"
              min={1.5}
              max={24}
              step={0.1}
              value={selectedStair.depth}
              onChange={(e) => {
                const depth = Math.max(1.5, Math.min(24, Math.round((Number(e.target.value) || 6.6) * 100) / 100));
                onUpdateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) =>
                    s.id === selectedStair.id
                      ? s.kind === 'spiral' || s.kind === 'curved'
                        ? { ...s, width: depth, depth }
                        : { ...s, depth }
                      : s,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <div className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>常用尺寸预设</span>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  ['紧凑 2.6×5.0', 2.6, 5.0, 'double-flight'],
                  ['标准 3.6×6.6', 3.6, 6.6, 'double-flight'],
                  ['宽厅 4.4×7.8', 4.4, 7.8, 'double-flight'],
                  ['旋梯 Ø3.2', 3.2, 3.2, 'spiral'],
                  ['弧形大梯 Ø4.8', 4.8, 4.8, 'curved'],
                  ['剪刀梯 4.0×7.2', 4.0, 7.2, 'scissor'],
                ] as [string, number, number, StairKind][]
              ).map(([label, w, d, k]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() =>
                    onUpdateModel((prev) => ({
                      ...prev,
                      stairs: prev.stairs.map((s) =>
                        s.id === selectedStair.id ? { ...s, width: w, depth: d, kind: k } : s,
                      ),
                    }))
                  }
                  className="num rounded-md border border-line bg-surface-2 px-1.5 py-1 text-[10.5px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-accent-soft"
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[10px] text-faint">可在 2D 画布直接拖曳边缘或角点调整楼梯尺寸</span>
          </div>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>起始楼层</span>
            <select
              aria-label="楼梯起始楼层"
              value={selectedStair.startFloor}
              onChange={(e) => {
                const startFloor = Number(e.target.value);
                onUpdateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) =>
                    s.id === selectedStair.id
                      ? { ...s, startFloor, endFloor: Math.max(startFloor, s.endFloor) }
                      : s,
                  ),
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {levels.map((lv) => (
                <option key={lv.floor} value={lv.floor}>
                  {lv.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>终止楼层</span>
            <select
              aria-label="楼梯终止楼层"
              value={selectedStair.endFloor}
              onChange={(e) => {
                const endFloor = Number(e.target.value);
                onUpdateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) =>
                    s.id === selectedStair.id
                      ? { ...s, endFloor, startFloor: Math.min(s.startFloor, endFloor) }
                      : s,
                  ),
                }));
              }}
              className={INSPECTOR_SELECT}
            >
              {levels.map((lv) => (
                <option key={lv.floor} value={lv.floor}>
                  {lv.label}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>旋转角 (°)</span>
            <input
              aria-label="楼梯旋转角"
              type="number"
              min={0}
              max={360}
              step={15}
              value={selectedStair.rotDeg}
              onChange={(e) => {
                const rotDeg = ((Number(e.target.value) || 0) % 360 + 360) % 360;
                onUpdateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) => (s.id === selectedStair.id ? { ...s, rotDeg } : s)),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
        </div>
        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="eyebrow">构件操作</span>
          <div className="grid grid-cols-2 gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => onRotateSelected(90)}>
              旋转 90°
            </Button>
            <Button size="sm" variant="secondary" onClick={onDuplicateSelected} title="复制 (⌘D / Ctrl+D)">
              复制
            </Button>
            <Button size="sm" variant="danger" className="col-span-2" onClick={onDeleteSelected}>
              删除楼梯间
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (selectedRoom) {
    return (
      <div className="flex flex-col gap-3.5 p-3.5 text-xs">
        <InspectorHeader
          title={`${selectedRoom.name || '未命名房间'} · ${roomAreaSqm(selectedRoom)}㎡`}
          badge="功能房间"
        />
        <div className="grid grid-cols-2 gap-2.5">
          <label className="col-span-2 flex flex-col gap-1">
            <span className={FIELD_LABEL}>房间名称</span>
            <input
              aria-label="编辑房间名称"
              type="text"
              value={selectedRoom.name}
              onChange={(e) => {
                const name = e.target.value;
                onUpdateModel((prev) => ({
                  ...prev,
                  rooms: (prev.rooms ?? []).map((r) => (r.id === selectedRoom.id ? { ...r, name } : r)),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>X 坐标 (m)</span>
            <input
              aria-label="房间 X 坐标"
              type="number"
              step={0.5}
              value={selectedRoom.x}
              onChange={(e) => {
                const x = Math.round((Number(e.target.value) || 0) * 100) / 100;
                onUpdateModel((prev) => ({
                  ...prev,
                  rooms: (prev.rooms ?? []).map((r) => (r.id === selectedRoom.id ? { ...r, x } : r)),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>Y 坐标 (m)</span>
            <input
              aria-label="房间 Y 坐标"
              type="number"
              step={0.5}
              value={selectedRoom.y}
              onChange={(e) => {
                const y = Math.round((Number(e.target.value) || 0) * 100) / 100;
                onUpdateModel((prev) => ({
                  ...prev,
                  rooms: (prev.rooms ?? []).map((r) => (r.id === selectedRoom.id ? { ...r, y } : r)),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>宽度 (m)</span>
            <input
              aria-label="房间宽度"
              type="number"
              min={1}
              max={60}
              step={0.5}
              value={selectedRoom.width}
              onChange={(e) => {
                const width = Math.max(1, Number(e.target.value) || 4);
                onUpdateModel((prev) => ({
                  ...prev,
                  rooms: (prev.rooms ?? []).map((r) =>
                    r.id === selectedRoom.id ? { ...r, width, areaSqm: undefined } : r,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>深度 (m)</span>
            <input
              aria-label="房间深度"
              type="number"
              min={1}
              max={60}
              step={0.5}
              value={selectedRoom.depth}
              onChange={(e) => {
                const depth = Math.max(1, Number(e.target.value) || 4);
                onUpdateModel((prev) => ({
                  ...prev,
                  rooms: (prev.rooms ?? []).map((r) =>
                    r.id === selectedRoom.id ? { ...r, depth, areaSqm: undefined } : r,
                  ),
                }));
              }}
              className={INSPECTOR_INPUT}
            />
          </label>
          <div className="col-span-2 flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>填充底色</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {ROOM_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  title={preset.label}
                  aria-label={`房间底色：${preset.label}`}
                  onClick={() =>
                    onUpdateModel((prev) => ({
                      ...prev,
                      rooms: (prev.rooms ?? []).map((r) =>
                        r.id === selectedRoom.id ? { ...r, color: preset.value } : r,
                      ),
                    }))
                  }
                  style={{ backgroundColor: preset.value }}
                  className={`h-6 w-6 rounded-md border transition-transform ${
                    (selectedRoom.color ?? ROOM_COLOR_PRESETS[0]!.value) === preset.value
                      ? 'scale-105 border-accent ring-1 ring-accent'
                      : 'border-line hover:scale-105'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="eyebrow">构件操作</span>
          <div className="grid grid-cols-2 gap-1.5">
            <Button size="sm" variant="secondary" onClick={onDuplicateSelected} title="复制 (⌘D / Ctrl+D)">
              复制
            </Button>
            <Button size="sm" variant="danger" onClick={onDeleteSelected}>
              删除房间
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3.5 p-3.5 text-xs">
      <div>
        <div className="eyebrow">属性检查器</div>
        <h3 className="mt-0.5 text-[13.5px] font-semibold tracking-tight text-ink">未选中构件</h3>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
          点选 2D/3D 画布中的墙体、门窗、柱、梁、挑空、楼梯或房间，即可在此精编参数。
        </p>
      </div>

      {onQuickBuild || onPickTool ? (
        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="eyebrow">常用起步</span>
          <div className="grid grid-cols-2 gap-1.5">
            {onQuickBuild ? (
              <Button size="sm" variant="primary" onClick={onQuickBuild}>
                一键全楼建模
              </Button>
            ) : null}
            {onPickTool ? (
              <>
                <Button size="sm" variant="secondary" onClick={() => onPickTool('wall')}>
                  柱间放墙
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onPickTool('opening')}>
                  跨中放窗
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onPickTool('room')}>
                  房间标注
                </Button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5 border-t border-line pt-3">
        <span className="eyebrow">快捷键速查</span>
        <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 rounded-lg border border-line bg-surface-2/60 p-2.5 text-[11px]">
          {SHORTCUTS.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between gap-1">
              <span className="text-muted">{label}</span>
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[9.5px] text-ink">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
