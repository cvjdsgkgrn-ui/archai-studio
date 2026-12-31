// 深化 CAD 工作台 2D GB/T 50104 建筑平面 SVG 视口
import type { Dispatch, MutableRefObject, PointerEvent, RefObject, SetStateAction, WheelEvent } from 'react';
import {
  BEAM_KIND_META,
  COLUMN_SHAPE_META,
  OPENING_KIND_META,
  ROOM_COLOR_PRESETS,
  WALL_KIND_META,
  computeAxisDimensions,
  computePlanBounds,
  evaluateOpeningCutStatus,
  evaluateStairFloorMode,
  evaluateWallCutStatus,
  getBlockFloorPolygonWorld,
  isBlockCutAtElevation,
  roomAreaSqm,
  splitWallByCutOpenings,
  wallLengthM,
  type AxisLine,
  type ColumnBay,
  type FloorLevelInfo,
  type FloorPlanModel,
  type FloorPlanSelection,
  type PlanBeam,
  type PlanColumn,
  type PlanOpening,
  type PlanRoom,
  type PlanSlabVoid,
  type PlanSnapKind,
  type PlanStair,
  type PlanWall,
  type StairResizeHandle,
  type WallBayOpeningPreview,
  type WallKind,
} from '../../../lib/floor-plan-model.js';
import type { Massing } from '../../../lib/types.js';
import { LAYERS_2D_LABELS, type Layers2DVisibility } from './floor-plan-layers.js';
import {
  SNAP_META,
  type OpenMenu,
  type PlanDragState,
  type ToolMode,
} from './floor-plan-studio-helpers.js';
import {
  renderColumnSymbol,
  renderOpeningSymbol,
  renderStairWalkArrow2D,
  renderWallSegment2D,
} from './floor-plan-symbols.js';

export interface FloorPlan2DViewportProps {
  latestMassing: Massing | null;
  model: FloorPlanModel;
  levels: FloorLevelInfo[];
  currentFloor: number;
  currentLevel: FloorLevelInfo;
  cutZ: number;
  openMenu: OpenMenu;
  setOpenMenu: Dispatch<SetStateAction<OpenMenu>>;
  layers2D: Layers2DVisibility;
  toggleLayer2D: (key: keyof Layers2DVisibility) => void;
  zoom: number;
  setZoom: Dispatch<SetStateAction<number>>;
  setPan: Dispatch<SetStateAction<{ x: number; y: number }>>;
  vbX: number;
  vbY: number;
  vbW: number;
  vbH: number;
  baseVbW: number;
  margin: number;
  svgRef: RefObject<SVGSVGElement | null>;
  dragRef: MutableRefObject<PlanDragState | null>;
  tool: ToolMode;
  selection: FloorPlanSelection;
  selectedWall: PlanWall | null;
  selectedBeam: PlanBeam | null;
  selectedStair: PlanStair | null;
  selectedAxis: AxisLine | null;
  hoveredAxisId: string | null;
  setHoveredAxisId: Dispatch<SetStateAction<string | null>>;
  axisLinkStructure: boolean;
  setSelection: Dispatch<SetStateAction<FloorPlanSelection>>;
  openings: PlanOpening[];
  visibleColumns: PlanColumn[];
  visibleBeams: PlanBeam[];
  visibleSlabVoids: PlanSlabVoid[];
  visibleRooms: PlanRoom[];
  axisDims: ReturnType<typeof computeAxisDimensions>;
  bounds: ReturnType<typeof computePlanBounds>;
  wallById: Map<string, PlanWall>;
  lineDraft: { mode: 'wall' | 'beam'; x1: number; y1: number; x2: number; y2: number } | null;
  measureDraft: { x1: number; y1: number; x2: number; y2: number; done: boolean } | null;
  snapHint: { x: number; y: number; kind: PlanSnapKind } | null;
  setSnapHint: Dispatch<SetStateAction<{ x: number; y: number; kind: PlanSnapKind } | null>>;
  wallDrawMode: 'bay' | 'free';
  columnBays: ColumnBay[];
  hoveredBayId: string | null;
  setHoveredBayId: Dispatch<SetStateAction<string | null>>;
  onToggleBayWall: (bay: ColumnBay) => void;
  openingPreview: WallBayOpeningPreview | null;
  setOpeningPreview: Dispatch<SetStateAction<WallBayOpeningPreview | null>>;
  clearSpansByWallId: Map<string, [number, number][]>;
  brushWallKind: WallKind;
  brushWallThickness: number;
  brushWallHeight: string;
  brushBeamWidth: number;
  brushBeamDepth: number;
  cutRatio: number;
  clientToWorld: (clientX: number, clientY: number, allowMagnet?: boolean, excludeId?: string) => { x: number; y: number };
  clientToWorldRaw: (clientX: number, clientY: number) => { x: number; y: number };
  handleWheelZoom: (e: WheelEvent<SVGSVGElement>) => void;
  handleCanvasPointerDown: (e: PointerEvent<SVGSVGElement>) => void;
  handleCanvasPointerMove: (e: PointerEvent<SVGSVGElement>) => void;
  handleCanvasPointerUp: (e: PointerEvent<SVGSVGElement>) => void;
  resetPointerInteraction: () => void;
}

export function FloorPlan2DViewport({
  latestMassing,
  model,
  levels,
  currentFloor,
  currentLevel,
  cutZ,
  openMenu,
  setOpenMenu,
  layers2D,
  toggleLayer2D,
  zoom,
  setZoom,
  setPan,
  vbX,
  vbY,
  vbW,
  vbH,
  baseVbW,
  margin,
  svgRef,
  dragRef,
  tool,
  selection,
  selectedWall,
  selectedBeam,
  selectedStair,
  selectedAxis,
  hoveredAxisId,
  setHoveredAxisId,
  axisLinkStructure,
  setSelection,
  openings,
  visibleColumns,
  visibleBeams,
  visibleSlabVoids,
  visibleRooms,
  axisDims,
  bounds,
  wallById,
  lineDraft,
  measureDraft,
  snapHint,
  setSnapHint,
  wallDrawMode,
  columnBays,
  hoveredBayId,
  setHoveredBayId,
  onToggleBayWall,
  openingPreview,
  setOpeningPreview,
  clearSpansByWallId,
  brushWallKind,
  brushWallThickness,
  brushWallHeight,
  brushBeamWidth,
  brushBeamDepth,
  cutRatio,
  clientToWorld,
  clientToWorldRaw,
  handleWheelZoom,
  handleCanvasPointerDown,
  handleCanvasPointerMove,
  handleCanvasPointerUp,
  resetPointerInteraction,
}: FloorPlan2DViewportProps) {
  return (
              <div className="relative flex h-[540px] min-w-0 flex-col bg-white lg:h-[calc(100vh-415px)] lg:min-h-[380px]">
                {/* 2D 顶部 34px 固定头栏（标题 + 图层弹出 + 缩放控制，不遮挡图纸） */}
                <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-line bg-surface/95 px-3 text-[11px]">
                  <span className="truncate font-semibold text-ink">
                    2D 平面视口
                    <span className="num ml-1.5 font-normal text-muted">
                      {currentLevel.label} · GB/T 50104
                    </span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <div data-studio-popover="true" className="relative">
                      <button
                        type="button"
                        aria-expanded={openMenu === 'layers-2d'}
                        onClick={() => setOpenMenu((m) => (m === 'layers-2d' ? 'none' : 'layers-2d'))}
                        className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-medium text-muted hover:border-line-strong hover:text-ink"
                      >
                        图层 ▾
                      </button>
                      {openMenu === 'layers-2d' ? (
                        <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-44 rounded-xl border border-line bg-surface p-2 shadow-float">
                          <div className="mb-1.5 text-[10px] font-semibold text-faint">2D 平面图层</div>
                          <div className="grid grid-cols-2 gap-1">
                            {LAYERS_2D_LABELS.map(([key, label]) => (
                              <button
                                key={key}
                                type="button"
                                aria-pressed={layers2D[key]}
                                onClick={() => toggleLayer2D(key)}
                                className={`rounded px-2 py-1 text-left text-[11px] font-medium transition-colors ${
                                  layers2D[key]
                                    ? 'bg-accent-soft text-ink'
                                    : 'bg-surface-2 text-faint line-through hover:text-muted'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center overflow-hidden rounded-md border border-line bg-surface-2 text-[10.5px]">
                      <button
                        type="button"
                        onClick={() => setZoom((z) => Math.max(0.5, Math.round((z / 1.2) * 100) / 100))}
                        className="px-1.5 py-0.5 text-muted hover:bg-surface hover:text-ink"
                        title="缩小 2D 视口"
                      >
                        −
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setZoom(1);
                          setPan({ x: 0, y: 0 });
                        }}
                        className="num px-1.5 py-0.5 font-medium text-ink hover:bg-surface"
                        title="重置 2D 缩放与平移"
                      >
                        {Math.round(zoom * 100)}%
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoom((z) => Math.min(6, Math.round(z * 1.2 * 100) / 100))}
                        className="px-1.5 py-0.5 text-muted hover:bg-surface hover:text-ink"
                        title="放大 2D 视口"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
                <svg
                  ref={svgRef}
                  viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
                  preserveAspectRatio="xMidYMid meet"
                  onWheel={handleWheelZoom}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={resetPointerInteraction}
                  onPointerLeave={() => {
                    resetPointerInteraction();
                    setSnapHint(null);
                    setHoveredBayId(null);
                    setHoveredAxisId(null);
                    setOpeningPreview(null);
                  }}
                  className={`min-h-[346px] w-full flex-1 select-none touch-none ${
                    tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
                  }`}
                  role="img"
                  aria-label={`${currentLevel.label} 建筑平面剖切图`}
                >
                  <defs>
                    <pattern id="plan-grid-1m" width="1" height="1" patternUnits="userSpaceOnUse">
                      <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#e2e8f0" strokeWidth="0.03" />
                    </pattern>
                <pattern id="plan-grid-4m" width="4" height="4" patternUnits="userSpaceOnUse">
                  <rect width="4" height="4" fill="url(#plan-grid-1m)" />
                  <path d="M 4 0 L 0 0 0 4" fill="none" stroke="#cbd5e1" strokeWidth="0.06" />
                </pattern>
              </defs>

              <g id="00_Grid_网格" style={{ display: layers2D.grid ? undefined : 'none' }}>
                <rect x={vbX - 50} y={vbY - 50} width={vbW + 100} height={vbH + 100} fill="url(#plan-grid-4m)" />
              </g>

              {/* 上游体块水平剖切轮廓（使用真实多边形与旋转角） */}
              <g id="01_Massing_体块轮廓" style={{ display: layers2D.massing ? undefined : 'none' }}>
                {(latestMassing?.blocks ?? []).map((b) => {
                  const cut = isBlockCutAtElevation(b, cutZ);
                  const poly = getBlockFloorPolygonWorld(b, Math.max(0, currentFloor - 1));
                  const ptsStr = poly.map((p) => `${p.x},${p.y}`).join(' ');
                  return (
                    <g key={b.id}>
                      <polygon
                        points={ptsStr}
                        fill={cut ? '#f8fafc' : 'none'}
                        fillOpacity={cut ? 0.85 : 0}
                        stroke={cut ? '#475569' : '#cbd5e1'}
                        strokeWidth={cut ? 0.16 : 0.08}
                        strokeDasharray={cut ? undefined : '0.4 0.3'}
                      />
                      {cut && poly.length >= 3 ? (
                        <text
                          x={poly.reduce((s, p) => s + p.x, 0) / poly.length}
                          y={poly.reduce((s, p) => s + p.y, 0) / poly.length}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize="1.15"
                          fill="#64748b"
                          fillOpacity={0.48}
                          fontWeight="700"
                          pointerEvents="none"
                        >
                          {b.label}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </g>

              {/* 房间功能分区与面积标注 */}
              <g id="09_Rooms_房间标注" style={{ display: layers2D.rooms ? undefined : 'none' }}>
                {visibleRooms.map((rm) => {
                  const isSelected = selection?.type === 'room' && selection.id === rm.id;
                  const hw = rm.width / 2;
                  const hd = rm.depth / 2;
                  return (
                    <g
                      key={rm.id}
                      transform={`translate(${rm.x}, ${rm.y})`}
                      onPointerDown={(e) => {
                        if (tool !== 'select') return;
                        e.stopPropagation();
                        const pt = clientToWorld(e.clientX, e.clientY);
                        dragRef.current = {
                          type: 'room',
                          id: rm.id,
                          startX: pt.x,
                          startY: pt.y,
                          orig: rm,
                          snapshotPushed: false,
                        };
                        setSelection({ type: 'room', id: rm.id });
                      }}
                      className={tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''}
                    >
                      <rect
                        x={-hw}
                        y={-hd}
                        width={rm.width}
                        height={rm.depth}
                        rx={0.2}
                        fill={rm.color || ROOM_COLOR_PRESETS[0]!.value}
                        fillOpacity={isSelected ? 0.65 : 0.42}
                        stroke={isSelected ? '#2563eb' : '#64748b'}
                        strokeWidth={isSelected ? 0.16 : 0.08}
                        strokeDasharray="0.3 0.18"
                      />
                      <text
                        x={0}
                        y={-0.18}
                        textAnchor="middle"
                        fontSize="0.82"
                        fontWeight="700"
                        fill={isSelected ? '#1d4ed8' : '#1e293b'}
                      >
                        {rm.name || '房间'}
                      </text>
                      <text
                        x={0}
                        y={0.68}
                        textAnchor="middle"
                        fontSize="0.62"
                        fontWeight="500"
                        fill={isSelected ? '#2563eb' : '#475569'}
                      >
                        {roomAreaSqm(rm)} ㎡
                      </text>
                    </g>
                  );
                })}
              </g>

              {/* 楼板洞口 / 挑空（GB/T 50104 矩形 + 对角叉线） */}
              <g id="08_SlabVoids_挑空洞口" style={{ display: layers2D.slabVoids ? undefined : 'none' }}>
                {visibleSlabVoids.map((sv) => {
                  const isSelected = selection?.type === 'slab-void' && selection.id === sv.id;
                  const hw = sv.width / 2;
                  const hd = sv.depth / 2;
                  return (
                    <g
                      key={sv.id}
                      transform={`translate(${sv.x}, ${sv.y}) rotate(${sv.rotDeg})`}
                      onPointerDown={(e) => {
                        if (tool !== 'select') return;
                        e.stopPropagation();
                        const pt = clientToWorld(e.clientX, e.clientY);
                        dragRef.current = {
                          type: 'slab-void',
                          id: sv.id,
                          startX: pt.x,
                          startY: pt.y,
                          orig: sv,
                          snapshotPushed: false,
                        };
                        setSelection({ type: 'slab-void', id: sv.id });
                      }}
                      className={tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''}
                    >
                      <rect
                        x={-hw}
                        y={-hd}
                        width={sv.width}
                        height={sv.depth}
                        fill="#fefce8"
                        fillOpacity={0.72}
                        stroke={isSelected ? '#2563eb' : '#d97706'}
                        strokeWidth={isSelected ? 0.2 : 0.12}
                        strokeDasharray="0.35 0.18"
                      />
                      <line x1={-hw} y1={-hd} x2={hw} y2={hd} stroke={isSelected ? '#2563eb' : '#f59e0b'} strokeWidth={0.07} />
                      <line x1={hw} y1={-hd} x2={-hw} y2={hd} stroke={isSelected ? '#2563eb' : '#f59e0b'} strokeWidth={0.07} />
                      <text
                        x={0}
                        y={0.25}
                        textAnchor="middle"
                        fontSize="0.72"
                        fontWeight="700"
                        fill={isSelected ? '#1d4ed8' : '#b45309'}
                      >
                        挑空 {sv.width}×{sv.depth}m ({sv.startFloor}F–{sv.endFloor}F)
                      </text>
                    </g>
                  );
                })}
              </g>

              {/* GB/T 50104 建筑轴线与轴号圆圈（点击/拖拽轴号或轴线可直接移动位置） */}
              <g id="02_Axes_轴网" style={{ display: layers2D.axes ? undefined : 'none' }}>
                {model.axes.map((axis) => {
                  const bubbleR = Math.max(0.85, Math.min(1.4, baseVbW * 0.02));
                  const isAxisSelected = selection?.type === 'axis' && selection.id === axis.id;
                  const isAxisHovered = hoveredAxisId === axis.id;
                  const active = isAxisSelected || isAxisHovered;
                  const strokeColor = isAxisSelected ? '#2563eb' : isAxisHovered ? '#3b82f6' : '#ef4444';
                  const startAxisDrag = (e: PointerEvent<SVGElement>) => {
                    if (e.button !== 0 || e.altKey) return;
                    e.stopPropagation();
                    const rawPt = clientToWorldRaw(e.clientX, e.clientY);
                    dragRef.current = {
                      type: 'axis',
                      id: axis.id,
                      startX: rawPt.x,
                      startY: rawPt.y,
                      orig: axis,
                      origModel: model,
                      snapshotPushed: false,
                    };
                    setSelection({ type: 'axis', id: axis.id });
                  };
                  const hitW = Math.max(0.85, 1.0 / zoom);
                  if (axis.orientation === 'vertical') {
                    const yTop = bounds.minY - margin * 0.42;
                    const yBot = bounds.maxY + margin * 0.42;
                    return (
                      <g
                        key={axis.id}
                        data-axis-id={axis.id}
                        onPointerEnter={() => setHoveredAxisId(axis.id)}
                        onPointerLeave={() =>
                          setHoveredAxisId((cur) => (cur === axis.id ? null : cur))
                        }
                      >
                        <line
                          x1={axis.coord}
                          y1={yTop + bubbleR}
                          x2={axis.coord}
                          y2={yBot - bubbleR}
                          stroke={strokeColor}
                          strokeOpacity={active ? 0.92 : 0.45}
                          strokeWidth={isAxisSelected ? 0.13 : isAxisHovered ? 0.1 : 0.06}
                          strokeDasharray="1.2 0.35 0.18 0.35"
                          pointerEvents="none"
                        />
                        {tool === 'select' ? (
                          <line
                            x1={axis.coord}
                            y1={yTop + bubbleR}
                            x2={axis.coord}
                            y2={yBot - bubbleR}
                            stroke="transparent"
                            strokeWidth={hitW}
                            className="cursor-ew-resize"
                            onPointerDown={startAxisDrag}
                          />
                        ) : null}
                        <g className="cursor-ew-resize" onPointerDown={startAxisDrag}>
                          {active ? (
                            <circle
                              cx={axis.coord}
                              cy={yTop}
                              r={bubbleR * 1.24}
                              fill="#2563eb"
                              fillOpacity={0.16}
                              pointerEvents="none"
                            />
                          ) : null}
                          <circle
                            cx={axis.coord}
                            cy={yTop}
                            r={bubbleR}
                            fill={isAxisSelected ? '#2563eb' : '#ffffff'}
                            stroke={strokeColor}
                            strokeWidth={active ? 0.12 : 0.08}
                          />
                          <text
                            x={axis.coord}
                            y={yTop + bubbleR * 0.34}
                            textAnchor="middle"
                            fontSize={bubbleR * 1.05}
                            fill={isAxisSelected ? '#ffffff' : isAxisHovered ? '#1d4ed8' : '#dc2626'}
                            fontWeight="600"
                            pointerEvents="none"
                          >
                            {axis.label}
                          </text>
                        </g>
                        {active ? (
                          <circle
                            cx={axis.coord}
                            cy={yBot}
                            r={Math.max(0.32, 0.42 / zoom)}
                            fill="#ffffff"
                            stroke="#2563eb"
                            strokeWidth={Math.max(0.1, 0.12 / zoom)}
                            className="cursor-ew-resize"
                            onPointerDown={startAxisDrag}
                          />
                        ) : null}
                      </g>
                    );
                  }
                  const xLeft = bounds.minX - margin * 0.42;
                  const xRight = bounds.maxX + margin * 0.42;
                  return (
                    <g
                      key={axis.id}
                      data-axis-id={axis.id}
                      onPointerEnter={() => setHoveredAxisId(axis.id)}
                      onPointerLeave={() =>
                        setHoveredAxisId((cur) => (cur === axis.id ? null : cur))
                      }
                    >
                      <line
                        x1={xLeft + bubbleR}
                        y1={axis.coord}
                        x2={xRight - bubbleR}
                        y2={axis.coord}
                        stroke={strokeColor}
                        strokeOpacity={active ? 0.92 : 0.45}
                        strokeWidth={isAxisSelected ? 0.13 : isAxisHovered ? 0.1 : 0.06}
                        strokeDasharray="1.2 0.35 0.18 0.35"
                        pointerEvents="none"
                      />
                      {tool === 'select' ? (
                        <line
                          x1={xLeft + bubbleR}
                          y1={axis.coord}
                          x2={xRight - bubbleR}
                          y2={axis.coord}
                          stroke="transparent"
                          strokeWidth={hitW}
                          className="cursor-ns-resize"
                          onPointerDown={startAxisDrag}
                        />
                      ) : null}
                      <g className="cursor-ns-resize" onPointerDown={startAxisDrag}>
                        {active ? (
                          <circle
                            cx={xLeft}
                            cy={axis.coord}
                            r={bubbleR * 1.24}
                            fill="#2563eb"
                            fillOpacity={0.16}
                            pointerEvents="none"
                          />
                        ) : null}
                        <circle
                          cx={xLeft}
                          cy={axis.coord}
                          r={bubbleR}
                          fill={isAxisSelected ? '#2563eb' : '#ffffff'}
                          stroke={strokeColor}
                          strokeWidth={active ? 0.12 : 0.08}
                        />
                        <text
                          x={xLeft}
                          y={axis.coord + bubbleR * 0.34}
                          textAnchor="middle"
                          fontSize={bubbleR * 1.05}
                          fill={isAxisSelected ? '#ffffff' : isAxisHovered ? '#1d4ed8' : '#dc2626'}
                          fontWeight="600"
                          pointerEvents="none"
                        >
                          {axis.label}
                        </text>
                      </g>
                      {active ? (
                        <circle
                          cx={xRight}
                          cy={axis.coord}
                          r={Math.max(0.32, 0.42 / zoom)}
                          fill="#ffffff"
                          stroke="#2563eb"
                          strokeWidth={Math.max(0.1, 0.12 / zoom)}
                          className="cursor-ns-resize"
                          onPointerDown={startAxisDrag}
                        />
                      ) : null}
                    </g>
                  );
                })}
              </g>

              {/* 选中轴线实时坐标浮标（导出图纸时自动剥离） */}
              {selectedAxis && layers2D.axes ? (
                <g data-editor-overlay="true" pointerEvents="none">
                  {(() => {
                    const isVert = selectedAxis.orientation === 'vertical';
                    const bx = isVert ? selectedAxis.coord : bounds.maxX + margin * 0.25;
                    const by = isVert ? bounds.maxY + margin * 0.72 : selectedAxis.coord - 0.85;
                    return (
                      <text
                        x={bx}
                        y={by}
                        textAnchor={isVert ? 'middle' : 'end'}
                        fontSize={Math.max(0.56, 0.7 / zoom)}
                        fontWeight="700"
                        fill="#1d4ed8"
                        paintOrder="stroke"
                        stroke="#ffffff"
                        strokeWidth="0.18"
                        strokeLinejoin="round"
                      >
                        轴 {selectedAxis.label} · {isVert ? 'X' : 'Y'}={selectedAxis.coord.toFixed(2)}m
                        {axisLinkStructure ? '（联动）' : ''}
                      </text>
                    );
                  })()}
                </g>
              ) : null}

              {/* GB/T 50104 轴线尺寸标注链（分跨 mm + 总长 mm） */}
              <g id="02b_AxisDims_轴线尺寸" style={{ display: layers2D.dims ? undefined : 'none' }}>
                {(() => {
                  const yDim1 = bounds.minY - margin * 0.65;
                  const yDim2 = bounds.minY - margin * 0.84;
                  const xDim1 = bounds.minX - margin * 0.65;
                  const xDim2 = bounds.minX - margin * 0.86;
                  const tick = 0.28;
                  const fontSz = Math.max(0.58, Math.min(0.86, baseVbW * 0.015));
                  return (
                    <>
                      {axisDims.vertical.spans.map((seg, i) => (
                        <g key={`vx_${i}`}>
                          <line x1={seg.start} y1={yDim1} x2={seg.end} y2={yDim1} stroke="#475569" strokeWidth={0.07} />
                          <line x1={seg.start - tick} y1={yDim1 + tick} x2={seg.start + tick} y2={yDim1 - tick} stroke="#0f172a" strokeWidth={0.09} />
                          <line x1={seg.end - tick} y1={yDim1 + tick} x2={seg.end + tick} y2={yDim1 - tick} stroke="#0f172a" strokeWidth={0.09} />
                          <text x={seg.mid} y={yDim1 - 0.22} textAnchor="middle" fontSize={fontSz} fill="#334155" fontWeight="600">
                            {seg.lengthMm}
                          </text>
                        </g>
                      ))}
                      {axisDims.vertical.total && axisDims.vertical.spans.length >= 2 ? (
                        <g>
                          <line
                            x1={axisDims.vertical.total.start}
                            y1={yDim2}
                            x2={axisDims.vertical.total.end}
                            y2={yDim2}
                            stroke="#0f172a"
                            strokeWidth={0.08}
                          />
                          <line
                            x1={axisDims.vertical.total.start - tick}
                            y1={yDim2 + tick}
                            x2={axisDims.vertical.total.start + tick}
                            y2={yDim2 - tick}
                            stroke="#0f172a"
                            strokeWidth={0.1}
                          />
                          <line
                            x1={axisDims.vertical.total.end - tick}
                            y1={yDim2 + tick}
                            x2={axisDims.vertical.total.end + tick}
                            y2={yDim2 - tick}
                            stroke="#0f172a"
                            strokeWidth={0.1}
                          />
                          <text
                            x={axisDims.vertical.total.mid}
                            y={yDim2 - 0.22}
                            textAnchor="middle"
                            fontSize={fontSz * 1.05}
                            fill="#0f172a"
                            fontWeight="700"
                          >
                            {axisDims.vertical.total.lengthMm}
                          </text>
                        </g>
                      ) : null}
                      {axisDims.horizontal.spans.map((seg, i) => (
                        <g key={`hy_${i}`}>
                          <line x1={xDim1} y1={seg.start} x2={xDim1} y2={seg.end} stroke="#475569" strokeWidth={0.07} />
                          <line x1={xDim1 - tick} y1={seg.start + tick} x2={xDim1 + tick} y2={seg.start - tick} stroke="#0f172a" strokeWidth={0.09} />
                          <line x1={xDim1 - tick} y1={seg.end + tick} x2={xDim1 + tick} y2={seg.end - tick} stroke="#0f172a" strokeWidth={0.09} />
                          <text
                            x={xDim1 - 0.28}
                            y={seg.mid}
                            textAnchor="middle"
                            fontSize={fontSz}
                            fill="#334155"
                            fontWeight="600"
                            transform={`rotate(-90 ${xDim1 - 0.28} ${seg.mid})`}
                          >
                            {seg.lengthMm}
                          </text>
                        </g>
                      ))}
                      {axisDims.horizontal.total && axisDims.horizontal.spans.length >= 2 ? (
                        <g>
                          <line
                            x1={xDim2}
                            y1={axisDims.horizontal.total.start}
                            x2={xDim2}
                            y2={axisDims.horizontal.total.end}
                            stroke="#0f172a"
                            strokeWidth={0.08}
                          />
                          <line
                            x1={xDim2 - tick}
                            y1={axisDims.horizontal.total.start + tick}
                            x2={xDim2 + tick}
                            y2={axisDims.horizontal.total.start - tick}
                            stroke="#0f172a"
                            strokeWidth={0.1}
                          />
                          <line
                            x1={xDim2 - tick}
                            y1={axisDims.horizontal.total.end + tick}
                            x2={xDim2 + tick}
                            y2={axisDims.horizontal.total.end - tick}
                            stroke="#0f172a"
                            strokeWidth={0.1}
                          />
                          <text
                            x={xDim2 - 0.28}
                            y={axisDims.horizontal.total.mid}
                            textAnchor="middle"
                            fontSize={fontSz * 1.05}
                            fill="#0f172a"
                            fontWeight="700"
                            transform={`rotate(-90 ${xDim2 - 0.28} ${axisDims.horizontal.total.mid})`}
                          >
                            {axisDims.horizontal.total.lengthMm}
                          </text>
                        </g>
                      ) : null}
                    </>
                  );
                })()}
              </g>

              {/* 结构梁投影（虚双线） */}
              <g id="07_Beams_结构梁" style={{ display: layers2D.beams ? undefined : 'none' }}>
                {visibleBeams.map((bm) => {
                  const isSelected = selection?.type === 'beam' && selection.id === bm.id;
                  const strokeW = Math.max(0.18, bm.widthMm / 1000);
                  const mx = (bm.x1 + bm.x2) / 2;
                  const my = (bm.y1 + bm.y2) / 2;
                  return (
                    <g
                      key={bm.id}
                      onPointerDown={(e) => {
                        if (tool !== 'select') return;
                        e.stopPropagation();
                        const pt = clientToWorld(e.clientX, e.clientY);
                        dragRef.current = {
                          type: 'beam',
                          id: bm.id,
                          startX: pt.x,
                          startY: pt.y,
                          orig: bm,
                          snapshotPushed: false,
                        };
                        setSelection({ type: 'beam', id: bm.id });
                      }}
                      className={tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''}
                    >
                      <line
                        x1={bm.x1}
                        y1={bm.y1}
                        x2={bm.x2}
                        y2={bm.y2}
                        stroke={isSelected ? '#2563eb' : BEAM_KIND_META[bm.kind].stroke}
                        strokeWidth={strokeW}
                        strokeOpacity={isSelected ? 0.45 : 0.24}
                      />
                      <line
                        x1={bm.x1}
                        y1={bm.y1}
                        x2={bm.x2}
                        y2={bm.y2}
                        stroke={isSelected ? '#1d4ed8' : BEAM_KIND_META[bm.kind].stroke}
                        strokeWidth={0.07}
                        strokeDasharray="0.45 0.22"
                      />
                      {layers2D.annotations && (isSelected || zoom >= 1.5) ? (
                        <text
                          x={mx}
                          y={my + 0.52}
                          textAnchor="middle"
                          fontSize="0.48"
                          fontWeight="600"
                          fill={isSelected ? '#1d4ed8' : '#475569'}
                          paintOrder="stroke"
                          stroke="#ffffff"
                          strokeWidth="0.14"
                          strokeLinejoin="round"
                        >
                          梁 {bm.widthMm}×{bm.depthMm}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </g>

              {/* 楼梯间组件 */}
              <g id="06_Stairs_楼梯间">
                {model.stairs.map((stair) => {
                  const mode = evaluateStairFloorMode(stair, currentFloor);
                  if (mode === 'hidden') return null;
                  const isSelected = selection?.type === 'stair' && selection.id === stair.id;
                  const halfW = stair.width / 2;
                  const halfD = stair.depth / 2;
                  const landD = Math.min(1.1, Math.max(0.35, stair.depth * 0.22));
                  const runSpan = Math.max(0.5, stair.depth - landD * 2);
                  const treadCount = Math.max(4, Math.min(14, Math.round(runSpan / 0.3)));
                  return (
                    <g
                      key={stair.id}
                      transform={`translate(${stair.x}, ${stair.y}) rotate(${stair.rotDeg})`}
                      onPointerDown={(e) => {
                        if (tool !== 'select') return;
                        e.stopPropagation();
                        const pt = clientToWorld(e.clientX, e.clientY);
                        dragRef.current = {
                          type: 'stair',
                          id: stair.id,
                          startX: pt.x,
                          startY: pt.y,
                          orig: stair,
                          snapshotPushed: false,
                        };
                        setSelection({ type: 'stair', id: stair.id });
                      }}
                      className={tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''}
                    >
                      {stair.kind === 'spiral' || stair.kind === 'curved' ? (() => {
                        const r = Math.min(halfW, halfD);
                        const isCurved = stair.kind === 'curved';
                        const rIn = isCurved ? Math.max(0.35, r * 0.44) : Math.max(0.18, r * 0.16);
                        const steps = isCurved ? 12 : 16;
                        const sweep = isCurved ? Math.PI : Math.PI * 2;
                        const walkR = (r + rIn) / 2;
                        const walkEndA = isCurved ? Math.PI * 0.92 : Math.PI * 1.65;
                        const walkPts: string[] = [];
                        for (let i = 0; i <= 16; i += 1) {
                          const a = (i / 16) * walkEndA;
                          walkPts.push(`${(Math.cos(a) * walkR).toFixed(2)},${(Math.sin(a) * walkR).toFixed(2)}`);
                        }
                        return (
                          <>
                            <circle
                              cx={0}
                              cy={0}
                              r={r}
                              fill={isCurved ? 'none' : '#f1f5f9'}
                              stroke={isSelected ? '#2563eb' : '#0f172a'}
                              strokeWidth={isSelected ? 0.2 : 0.14}
                            />
                            <circle
                              cx={0}
                              cy={0}
                              r={r - 0.14}
                              fill="none"
                              stroke={isSelected ? '#60a5fa' : '#64748b'}
                              strokeWidth={0.04}
                            />
                            {isCurved ? (
                              <circle
                                cx={0}
                                cy={0}
                                r={rIn}
                                fill="#ffffff"
                                stroke={isSelected ? '#2563eb' : '#0f172a'}
                                strokeWidth={0.11}
                              />
                            ) : null}
                            {Array.from({ length: steps }).map((_, idx) => {
                              const ang = (idx / steps) * sweep;
                              return (
                                <line
                                  key={idx}
                                  x1={Math.cos(ang) * rIn}
                                  y1={Math.sin(ang) * rIn}
                                  x2={Math.cos(ang) * r}
                                  y2={Math.sin(ang) * r}
                                  stroke="#64748b"
                                  strokeWidth={0.055}
                                />
                              );
                            })}
                            <polyline
                              points={walkPts.join(' ')}
                              fill="none"
                              stroke={isSelected ? '#1d4ed8' : '#0f172a'}
                              strokeWidth={0.065}
                              pointerEvents="none"
                            />
                            <circle cx={walkR} cy={0} r={0.12} fill="#0f172a" />
                            {!isCurved ? <circle cx={0} cy={0} r={rIn} fill="#334155" /> : null}
                          </>
                        );
                      })() : (
                        <>
                          <rect
                            x={-halfW}
                            y={-halfD}
                            width={stair.width}
                            height={stair.depth}
                            fill="#f1f5f9"
                            stroke={isSelected ? '#2563eb' : '#0f172a'}
                            strokeWidth={isSelected ? 0.22 : 0.14}
                          />
                          <line
                            x1={0}
                            y1={-halfD + landD}
                            x2={0}
                            y2={halfD - landD}
                            stroke="#475569"
                            strokeWidth={0.1}
                          />
                          {Array.from({ length: treadCount }).map((_, idx) => {
                            const y = -halfD + landD + (runSpan / treadCount) * idx;
                            return (
                              <g key={idx}>
                                <line x1={-halfW} y1={y} x2={0} y2={y} stroke="#64748b" strokeWidth={0.05} />
                                <line x1={0} y1={y} x2={halfW} y2={y} stroke="#64748b" strokeWidth={0.05} />
                              </g>
                            );
                          })}
                          {mode === 'start' || mode === 'middle' ? (
                            <line
                              x1={-halfW - 0.15}
                              y1={0.8}
                              x2={halfW + 0.15}
                              y2={-0.8}
                              stroke="#0f172a"
                              strokeWidth={0.12}
                            />
                          ) : null}
                          {renderStairWalkArrow2D(stair, mode)}
                        </>
                      )}
                      <text
                        x={0}
                        y={-halfD + 0.8}
                        textAnchor="middle"
                        fontSize="0.68"
                        fontWeight="700"
                        fill={isSelected ? '#2563eb' : '#0f172a'}
                      >
                        {stair.kind === 'spiral'
                          ? '旋梯'
                          : stair.kind === 'curved'
                            ? '弧梯'
                            : stair.kind === 'scissor'
                              ? '剪刀梯'
                              : mode === 'start'
                                ? '上 ↑'
                                : mode === 'top'
                                  ? '下 ↓'
                                  : mode === 'middle'
                                    ? '上↑ / 下↓'
                                    : '楼梯'}
                      </text>
                      <text x={0} y={halfD - 0.35} textAnchor="middle" fontSize="0.58" fill="#475569">
                        {stair.startFloor}F–{stair.endFloor}F
                      </text>
                    </g>
                  );
                })}
              </g>

              {/* 参数化墙体组件（GB/T 50104 双线轮廓与剖切填充，按门窗洞口自动打断墙线） */}
              <g id="03_Walls_墙体">
                {model.walls.map((wall) => {
                  const status = evaluateWallCutStatus(wall, currentFloor, model.cutOffsetM, levels);
                  if (status === 'hidden') return null;
                  const isSelected = selection?.type === 'wall' && selection.id === wall.id;
                  const len = wallLengthM(wall);
                  const mx = (wall.x1 + wall.x2) / 2;
                  const my = (wall.y1 + wall.y2) / 2;
                  const rawDeg = (Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1) * 180) / Math.PI;
                  const textDeg = rawDeg > 90 ? rawDeg - 180 : rawDeg <= -90 ? rawDeg + 180 : rawDeg;
                  const halfT = Math.max(0.11, wall.thicknessMm / 2000);
                  const ux = len > 0.05 ? (wall.x2 - wall.x1) / len : 1;
                  const uy = len > 0.05 ? (wall.y2 - wall.y1) / len : 0;
                  const labelOffset = halfT + 0.52;
                  const tx = mx + uy * labelOffset;
                  const ty = my - ux * labelOffset;
                  const segs =
                    status === 'cut'
                      ? splitWallByCutOpenings(wall, openings, currentFloor, model.cutOffsetM, levels)
                      : [{ x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 }];

                  return (
                    <g
                      key={wall.id}
                      onPointerDown={(e) => {
                        if (tool !== 'select') return;
                        e.stopPropagation();
                        const pt = clientToWorld(e.clientX, e.clientY);
                        dragRef.current = {
                          type: 'wall',
                          id: wall.id,
                          startX: pt.x,
                          startY: pt.y,
                          orig: wall,
                          snapshotPushed: false,
                        };
                        setSelection({ type: 'wall', id: wall.id });
                      }}
                      className={tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''}
                    >
                      {segs.map((seg, i) => renderWallSegment2D(seg, wall, status, isSelected, i))}
                      {layers2D.annotations && (isSelected || len >= 2.2) ? (
                        <text
                          x={tx}
                          y={ty}
                          transform={`rotate(${textDeg} ${tx} ${ty})`}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize="0.54"
                          fontWeight="600"
                          fill={isSelected ? '#2563eb' : status === 'below-cut' ? '#64748b' : '#334155'}
                          paintOrder="stroke"
                          stroke="#ffffff"
                          strokeWidth="0.16"
                          strokeLinejoin="round"
                        >
                          {isSelected || status === 'below-cut'
                            ? `${len}m · H=${wall.height}m${status === 'below-cut' ? ' (矮墙)' : ''}`
                            : `${len}m`}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </g>

              {/* 吸附在墙体上的门窗开洞组件（选中后支持沿宿主墙直接拖拽滑动） */}
              <g id="04_Openings_门窗">
                {openings.map((op) => {
                  const wall = wallById.get(op.wallId);
                  if (!wall) return null;
                  const status = evaluateOpeningCutStatus(
                    op,
                    wall,
                    currentFloor,
                    model.cutOffsetM,
                    levels,
                  );
                  if (status === 'hidden') return null;
                  const len = wallLengthM(wall);
                  if (len < 0.1) return null;
                  const ux = (wall.x2 - wall.x1) / len;
                  const uy = (wall.y2 - wall.y1) / len;
                  const ox = wall.x1 + ux * op.offsetM;
                  const oy = wall.y1 + uy * op.offsetM;
                  const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
                  const isSelected = selection?.type === 'opening' && selection.id === op.id;

                  return (
                    <g
                      key={op.id}
                      transform={`translate(${ox}, ${oy}) rotate(${angleDeg})`}
                      onPointerDown={(e) => {
                        if (tool !== 'select') return;
                        e.stopPropagation();
                        const pt = clientToWorldRaw(e.clientX, e.clientY);
                        dragRef.current = {
                          type: 'opening',
                          id: op.id,
                          startX: pt.x,
                          startY: pt.y,
                          orig: op,
                          snapshotPushed: false,
                        };
                        setSelection({ type: 'opening', id: op.id });
                      }}
                      className={tool === 'select' ? 'cursor-ew-resize' : ''}
                    >
                      {renderOpeningSymbol(op, wall, status, isSelected)}
                    </g>
                  );
                })}
              </g>

              {/* 放门窗模式：展示每个墙跨的单体跨中引导点与实时避柱预览（导出时自动剥离） */}
              {tool === 'opening' ? (
                <g data-editor-overlay="true" id="overlay-opening-preview" pointerEvents="none">
                  {Array.from(clearSpansByWallId.entries()).map(([wallId, spans]) => {
                    const wall = wallById.get(wallId);
                    if (!wall) return null;
                    const len = wallLengthM(wall);
                    if (len < 0.6) return null;
                    const ux = (wall.x2 - wall.x1) / len;
                    const uy = (wall.y2 - wall.y1) / len;
                    return spans.map(([s0, s1], idx) => {
                      if (s1 - s0 < 0.55) return null;
                      const mid = (s0 + s1) / 2;
                      const occupied = openings.some(
                        (o) => o.wallId === wall.id && o.offsetM >= s0 - 0.15 && o.offsetM <= s1 + 0.15,
                      );
                      if (occupied) return null;
                      const cx = wall.x1 + ux * mid;
                      const cy = wall.y1 + uy * mid;
                      return (
                        <g key={`${wall.id}_mid_${idx}`}>
                          <polygon
                            points={`${cx},${cy - 0.24} ${cx + 0.24},${cy} ${cx},${cy + 0.24} ${cx - 0.24},${cy}`}
                            fill="#e0f2fe"
                            stroke="#0284c7"
                            strokeWidth={0.07}
                            opacity={0.9}
                          />
                        </g>
                      );
                    });
                  })}

                  {openingPreview ? (() => {
                    const w = openingPreview.wall;
                    const len = Math.max(0.1, wallLengthM(w));
                    const ux = (w.x2 - w.x1) / len;
                    const uy = (w.y2 - w.y1) / len;
                    const sx1 = w.x1 + ux * openingPreview.clearStart;
                    const sy1 = w.y1 + uy * openingPreview.clearStart;
                    const sx2 = w.x1 + ux * openingPreview.clearEnd;
                    const sy2 = w.y1 + uy * openingPreview.clearEnd;
                    const color =
                      openingPreview.status === 'remove'
                        ? '#dc2626'
                        : openingPreview.status === 'too-narrow'
                          ? '#d97706'
                          : '#0284c7';
                    const opLabel = openingPreview.candidateOpening
                      ? OPENING_KIND_META[openingPreview.candidateOpening.kind].label
                      : openingPreview.existingOpening
                        ? OPENING_KIND_META[openingPreview.existingOpening.kind].label
                        : '门窗';
                    const caption =
                      openingPreview.status === 'remove'
                        ? `点击移除此跨${opLabel}`
                        : openingPreview.status === 'too-narrow'
                          ? `净跨不足(${openingPreview.clearSpanM}m)，避柱禁放`
                          : openingPreview.status === 'replace'
                            ? `替换为${opLabel}（跨中）`
                            : `跨中放${opLabel} · 宽 ${openingPreview.candidateOpening?.widthM ?? 0}m`;
                    return (
                      <g>
                        <line
                          x1={sx1}
                          y1={sy1}
                          x2={sx2}
                          y2={sy2}
                          stroke={color}
                          strokeWidth={Math.max(0.32, w.thicknessMm / 1000 + 0.14)}
                          strokeOpacity={0.28}
                        />
                        {openingPreview.candidateOpening ? (
                          <g
                            transform={`translate(${openingPreview.worldX}, ${openingPreview.worldY}) rotate(${openingPreview.angleDeg})`}
                            opacity={0.85}
                          >
                            {renderOpeningSymbol(openingPreview.candidateOpening, w, 'cut', true)}
                          </g>
                        ) : null}
                        <line
                          x1={openingPreview.worldX - 0.3}
                          y1={openingPreview.worldY}
                          x2={openingPreview.worldX + 0.3}
                          y2={openingPreview.worldY}
                          stroke={color}
                          strokeWidth={0.07}
                        />
                        <line
                          x1={openingPreview.worldX}
                          y1={openingPreview.worldY - 0.3}
                          x2={openingPreview.worldX}
                          y2={openingPreview.worldY + 0.3}
                          stroke={color}
                          strokeWidth={0.07}
                        />
                        <text
                          x={openingPreview.worldX}
                          y={openingPreview.worldY - 0.85}
                          textAnchor="middle"
                          fontSize={Math.max(0.54, 0.68 / zoom)}
                          fontWeight="700"
                          fill={color}
                          paintOrder="stroke"
                          stroke="#ffffff"
                          strokeWidth="0.18"
                          strokeLinejoin="round"
                        >
                          {caption}
                        </text>
                      </g>
                    );
                  })() : null}
                </g>
              ) : null}

              {/* 正在绘制中的墙体 / 梁体预览 */}
              {lineDraft ? (
                <g data-editor-overlay="true">
                  <line
                    x1={lineDraft.x1}
                    y1={lineDraft.y1}
                    x2={lineDraft.x2}
                    y2={lineDraft.y2}
                    stroke={lineDraft.mode === 'beam' ? '#7c3aed' : '#2563eb'}
                    strokeWidth={
                      lineDraft.mode === 'beam'
                        ? Math.max(0.2, brushBeamWidth / 1000)
                        : Math.max(0.22, brushWallThickness / 1000)
                    }
                    strokeDasharray="0.4 0.2"
                  />
                  <text
                    x={(lineDraft.x1 + lineDraft.x2) / 2}
                    y={(lineDraft.y1 + lineDraft.y2) / 2 - 0.45}
                    textAnchor="middle"
                    fontSize="0.78"
                    fontWeight="700"
                    fill={lineDraft.mode === 'beam' ? '#7c3aed' : '#2563eb'}
                  >
                    L={wallLengthM(lineDraft)}m
                    {lineDraft.mode === 'wall' ? ` · H=${brushWallHeight}m` : ` · ${brushBeamWidth}×${brushBeamDepth}mm`}
                  </text>
                </g>
              ) : null}

              {/* 结构柱组件 */}
              <g id="05_Columns_结构柱">
                {visibleColumns.map((col) => {
                  const isSelected = selection?.type === 'column' && selection.id === col.id;
                  return (
                    <g
                      key={col.id}
                      transform={`translate(${col.x}, ${col.y}) rotate(${col.rotDeg})`}
                      onPointerDown={(e) => {
                        if (tool !== 'select') return;
                        e.stopPropagation();
                        const pt = clientToWorld(e.clientX, e.clientY);
                        dragRef.current = {
                          type: 'column',
                          id: col.id,
                          startX: pt.x,
                          startY: pt.y,
                          orig: col,
                          snapshotPushed: false,
                        };
                        setSelection({ type: 'column', id: col.id });
                      }}
                      className={tool === 'select' ? 'cursor-pointer' : ''}
                    >
                      {renderColumnSymbol(col, isSelected, cutRatio)}
                      {col.shape !== 'square' ? (
                        <text
                          x={0}
                          y={-0.55}
                          textAnchor="middle"
                          fontSize="0.58"
                          fontWeight="700"
                          fill={isSelected ? '#2563eb' : '#b45309'}
                        >
                          {COLUMN_SHAPE_META[col.shape].short}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </g>

              {/* 柱间净跨交互放墙层（置于柱网之上、宽点击热区，确保每一跨都轻松点中；导出自动剥离） */}
              {tool === 'wall' && wallDrawMode === 'bay' ? (
                <g data-editor-overlay="true" id="overlay-column-bays">
                  {columnBays.map((bay) => {
                    const isHovered = hoveredBayId === bay.id;
                    const occupied = Boolean(bay.existingWallId);
                    const mx = (bay.x1 + bay.x2) / 2;
                    const my = (bay.y1 + bay.y2) / 2;
                    const bandW = Math.max(0.26, brushWallThickness / 1000);
                    const badgeR = Math.max(0.46, Math.min(1.0, (baseVbW * 0.015) / zoom));
                    const hitW = Math.max(2.0, (baseVbW * 0.045) / zoom);
                    const kindLabel = WALL_KIND_META[brushWallKind].label;
                    return (
                      <g
                        key={bay.id}
                        data-bay-id={bay.id}
                        data-bay-occupied={occupied ? 'true' : 'false'}
                        className="cursor-pointer"
                        onPointerEnter={() => setHoveredBayId(bay.id)}
                        onPointerLeave={() =>
                          setHoveredBayId((cur) => (cur === bay.id ? null : cur))
                        }
                        onPointerDown={(e) => {
                          if (e.button === 0 && !e.altKey) {
                            e.stopPropagation();
                            onToggleBayWall(bay);
                          }
                        }}
                      >
                        <line
                          x1={bay.x1}
                          y1={bay.y1}
                          x2={bay.x2}
                          y2={bay.y2}
                          stroke="transparent"
                          strokeWidth={hitW}
                          pointerEvents="stroke"
                        />
                        {!occupied ? (
                          <>
                            {isHovered ? (
                              <line
                                x1={bay.x1}
                                y1={bay.y1}
                                x2={bay.x2}
                                y2={bay.y2}
                                stroke="#2563eb"
                                strokeWidth={Math.max(bandW + 0.12, 0.42)}
                                strokeOpacity={0.38}
                                pointerEvents="none"
                              />
                            ) : null}
                            <line
                              x1={bay.x1}
                              y1={bay.y1}
                              x2={bay.x2}
                              y2={bay.y2}
                              stroke={isHovered ? '#1d4ed8' : '#2563eb'}
                              strokeWidth={isHovered ? 0.16 : 0.1}
                              strokeOpacity={isHovered ? 0.98 : 0.65}
                              strokeDasharray={isHovered ? undefined : '0.45 0.25'}
                              pointerEvents="none"
                            />
                            <circle
                              cx={mx}
                              cy={my}
                              r={isHovered ? badgeR * 1.24 : badgeR}
                              fill={isHovered ? '#2563eb' : '#ffffff'}
                              stroke="#2563eb"
                              strokeWidth={Math.max(0.07, 0.1 / zoom)}
                              pointerEvents="all"
                            />
                            <text
                              x={mx}
                              y={my + 0.03}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fontSize={isHovered ? badgeR * 1.4 : badgeR * 1.2}
                              fontWeight="700"
                              fill={isHovered ? '#ffffff' : '#2563eb'}
                              pointerEvents="none"
                            >
                              +
                            </text>
                            {isHovered ? (
                              <text
                                x={mx}
                                y={my - badgeR - Math.max(0.55, 0.72 / zoom)}
                                textAnchor="middle"
                                fontSize={Math.max(0.58, 0.76 / zoom)}
                                fontWeight="700"
                                fill="#1d4ed8"
                                paintOrder="stroke"
                                stroke="#ffffff"
                                strokeWidth="0.2"
                                strokeLinejoin="round"
                                pointerEvents="none"
                              >
                                点一下生成{kindLabel} · 净跨 {bay.clearSpanM}m
                              </text>
                            ) : null}
                          </>
                        ) : isHovered ? (
                          <>
                            <line
                              x1={bay.x1}
                              y1={bay.y1}
                              x2={bay.x2}
                              y2={bay.y2}
                              stroke="#dc2626"
                              strokeWidth={Math.max(0.32, bandW + 0.14)}
                              strokeOpacity={0.32}
                              strokeDasharray="0.35 0.18"
                              pointerEvents="none"
                            />
                            <text
                              x={mx}
                              y={my - Math.max(0.75, 0.9 / zoom)}
                              textAnchor="middle"
                              fontSize={Math.max(0.58, 0.76 / zoom)}
                              fontWeight="700"
                              fill="#dc2626"
                              paintOrder="stroke"
                              stroke="#ffffff"
                              strokeWidth="0.2"
                              strokeLinejoin="round"
                              pointerEvents="none"
                            >
                              已有墙体 · 点击移除
                            </text>
                          </>
                        ) : null}
                      </g>
                    );
                  })}
                </g>
              ) : null}

              {/* 选中楼梯间的边/角缩放手柄（导出图纸时自动剥离） */}
              {tool === 'select' && selectedStair && evaluateStairFloorMode(selectedStair, currentFloor) !== 'hidden' ? (
                <g
                  data-editor-overlay="true"
                  id="overlay-stair-handles"
                  transform={`translate(${selectedStair.x}, ${selectedStair.y}) rotate(${selectedStair.rotDeg})`}
                >
                  {(() => {
                    const hw = selectedStair.width / 2;
                    const hd = selectedStair.depth / 2;
                    const r = Math.max(0.28, 0.38 / zoom);
                    const sw = Math.max(0.08, 0.12 / zoom);
                    const handles: { id: StairResizeHandle; x: number; y: number; cursor: string }[] =
                      selectedStair.kind === 'spiral' || selectedStair.kind === 'curved'
                        ? [
                            { id: 'n', x: 0, y: -Math.min(hw, hd), cursor: 'ns-resize' },
                            { id: 's', x: 0, y: Math.min(hw, hd), cursor: 'ns-resize' },
                            { id: 'e', x: Math.min(hw, hd), y: 0, cursor: 'ew-resize' },
                            { id: 'w', x: -Math.min(hw, hd), y: 0, cursor: 'ew-resize' },
                          ]
                        : [
                            { id: 'n', x: 0, y: -hd, cursor: 'ns-resize' },
                            { id: 's', x: 0, y: hd, cursor: 'ns-resize' },
                            { id: 'e', x: hw, y: 0, cursor: 'ew-resize' },
                            { id: 'w', x: -hw, y: 0, cursor: 'ew-resize' },
                            { id: 'nw', x: -hw, y: -hd, cursor: 'nwse-resize' },
                            { id: 'ne', x: hw, y: -hd, cursor: 'nesw-resize' },
                            { id: 'sw', x: -hw, y: hd, cursor: 'nesw-resize' },
                            { id: 'se', x: hw, y: hd, cursor: 'nwse-resize' },
                          ];
                    return (
                      <>
                        {selectedStair.kind === 'spiral' || selectedStair.kind === 'curved' ? (
                          <circle
                            cx={0}
                            cy={0}
                            r={Math.min(hw, hd) + 0.12}
                            fill="none"
                            stroke="#2563eb"
                            strokeWidth={sw}
                            strokeDasharray="0.28 0.16"
                            pointerEvents="none"
                          />
                        ) : (
                          <rect
                            x={-hw - 0.12}
                            y={-hd - 0.12}
                            width={selectedStair.width + 0.24}
                            height={selectedStair.depth + 0.24}
                            fill="none"
                            stroke="#2563eb"
                            strokeWidth={sw}
                            strokeDasharray="0.28 0.16"
                            pointerEvents="none"
                          />
                        )}
                        <text
                          x={0}
                          y={-hd - Math.max(0.65, 0.8 / zoom)}
                          textAnchor="middle"
                          fontSize={Math.max(0.54, 0.68 / zoom)}
                          fontWeight="700"
                          fill="#1d4ed8"
                          paintOrder="stroke"
                          stroke="#ffffff"
                          strokeWidth="0.18"
                          strokeLinejoin="round"
                          pointerEvents="none"
                        >
                          {selectedStair.kind === 'spiral' || selectedStair.kind === 'curved'
                            ? `Ø ${selectedStair.width} m`
                            : `${selectedStair.width} × ${selectedStair.depth} m`}
                        </text>
                        {handles.map((h) => (
                          <circle
                            key={h.id}
                            data-stair-handle={h.id}
                            cx={h.x}
                            cy={h.y}
                            r={r}
                            fill="#ffffff"
                            stroke="#2563eb"
                            strokeWidth={sw}
                            style={{ cursor: h.cursor }}
                            onPointerDown={(e) => {
                              if (e.button !== 0 || e.altKey) return;
                              e.stopPropagation();
                              const rawPt = clientToWorldRaw(e.clientX, e.clientY);
                              dragRef.current = {
                                type: 'stair-resize',
                                id: selectedStair.id,
                                startX: rawPt.x,
                                startY: rawPt.y,
                                orig: selectedStair,
                                resizeHandle: h.id,
                                snapshotPushed: false,
                              };
                            }}
                          />
                        ))}
                      </>
                    );
                  })()}
                </g>
              ) : null}

              {/* 选中墙体 / 梁体的可拖拽端点手柄 */}
              {tool === 'select' && selectedWall ? (
                <g data-editor-overlay="true">
                  {(
                    [
                      ['wall-p1', selectedWall.x1, selectedWall.y1],
                      ['wall-p2', selectedWall.x2, selectedWall.y2],
                    ] as ['wall-p1' | 'wall-p2', number, number][]
                  ).map(([kind, px, py]) => (
                    <circle
                      key={kind}
                      cx={px}
                      cy={py}
                      r={Math.max(0.32, 0.42 / zoom)}
                      fill="#ffffff"
                      stroke="#2563eb"
                      strokeWidth={Math.max(0.1, 0.14 / zoom)}
                      className="cursor-move"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        dragRef.current = {
                          type: kind,
                          id: selectedWall.id,
                          startX: px,
                          startY: py,
                          orig: selectedWall,
                          snapshotPushed: false,
                        };
                      }}
                    />
                  ))}
                </g>
              ) : null}

              {tool === 'select' && selectedBeam ? (
                <g data-editor-overlay="true">
                  {(
                    [
                      ['beam-p1', selectedBeam.x1, selectedBeam.y1],
                      ['beam-p2', selectedBeam.x2, selectedBeam.y2],
                    ] as ['beam-p1' | 'beam-p2', number, number][]
                  ).map(([kind, px, py]) => (
                    <circle
                      key={kind}
                      cx={px}
                      cy={py}
                      r={Math.max(0.32, 0.42 / zoom)}
                      fill="#ffffff"
                      stroke="#7c3aed"
                      strokeWidth={Math.max(0.1, 0.14 / zoom)}
                      className="cursor-move"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        dragRef.current = {
                          type: kind,
                          id: selectedBeam.id,
                          startX: px,
                          startY: py,
                          orig: selectedBeam,
                          snapshotPushed: false,
                        };
                      }}
                    />
                  ))}
                </g>
              ) : null}

              {/* 指北针与 0–5m 建筑比例尺 */}
              <g id="10_TitleBlock_指北比例" pointerEvents="none">
                {(() => {
                  const nx = bounds.maxX + margin * 0.52;
                  const ny = bounds.minY - margin * 0.48;
                  const barX = bounds.maxX - 5;
                  const barY = bounds.maxY + margin * 0.56;
                  return (
                    <>
                      <g transform={`translate(${nx}, ${ny})`}>
                        <circle cx={0} cy={0} r={1.05} fill="#ffffff" stroke="#334155" strokeWidth={0.08} />
                        <polygon points="0,-0.88 0.32,0.45 0,0.18 -0.32,0.45" fill="#0f172a" />
                        <text x={0} y={-1.3} textAnchor="middle" fontSize="0.7" fontWeight="700" fill="#0f172a">
                          N
                        </text>
                      </g>
                      <g transform={`translate(${barX}, ${barY})`}>
                        <rect x={0} y={0} width={2.5} height={0.32} fill="#0f172a" />
                        <rect x={2.5} y={0} width={2.5} height={0.32} fill="#ffffff" stroke="#0f172a" strokeWidth={0.06} />
                        <text x={0} y={0.95} fontSize="0.56" fill="#475569">0</text>
                        <text x={2.5} y={0.95} textAnchor="middle" fontSize="0.56" fill="#475569">2.5</text>
                        <text x={5} y={0.95} textAnchor="end" fontSize="0.56" fill="#475569">5m</text>
                      </g>
                    </>
                  );
                })()}
              </g>

              {/* 测距标尺叠加层（导出图纸时自动剥离） */}
              {measureDraft ? (
                <g data-editor-overlay="true" pointerEvents="none">
                  <line
                    x1={measureDraft.x1}
                    y1={measureDraft.y1}
                    x2={measureDraft.x2}
                    y2={measureDraft.y2}
                    stroke="#0284c7"
                    strokeWidth={Math.max(0.08, 0.12 / zoom)}
                    strokeDasharray="0.35 0.18"
                  />
                  <circle cx={measureDraft.x1} cy={measureDraft.y1} r={Math.max(0.22, 0.3 / zoom)} fill="#0284c7" />
                  <circle cx={measureDraft.x2} cy={measureDraft.y2} r={Math.max(0.22, 0.3 / zoom)} fill="#0284c7" />
                  <text
                    x={(measureDraft.x1 + measureDraft.x2) / 2}
                    y={(measureDraft.y1 + measureDraft.y2) / 2 - Math.max(0.45, 0.65 / zoom)}
                    textAnchor="middle"
                    fontSize={Math.max(0.56, 0.72 / zoom)}
                    fontWeight="700"
                    fill="#0369a1"
                    paintOrder="stroke"
                    stroke="#ffffff"
                    strokeWidth="0.18"
                    strokeLinejoin="round"
                  >
                    L={Math.hypot(measureDraft.x2 - measureDraft.x1, measureDraft.y2 - measureDraft.y1).toFixed(2)}m (ΔX{' '}
                    {Math.abs(measureDraft.x2 - measureDraft.x1).toFixed(2)} · ΔY{' '}
                    {Math.abs(measureDraft.y2 - measureDraft.y1).toFixed(2)})
                  </text>
                </g>
              ) : null}

              {/* 磁吸命中点准星与类型标签 */}
              {snapHint ? (
                <g data-editor-overlay="true" pointerEvents="none">
                  <circle
                    cx={snapHint.x}
                    cy={snapHint.y}
                    r={Math.max(0.32, 0.48 / zoom)}
                    fill="none"
                    stroke={SNAP_META[snapHint.kind].color}
                    strokeWidth={Math.max(0.08, 0.11 / zoom)}
                  />
                  <text
                    x={snapHint.x + Math.max(0.45, 0.65 / zoom)}
                    y={snapHint.y - Math.max(0.3, 0.45 / zoom)}
                    fontSize={Math.max(0.5, 0.66 / zoom)}
                    fontWeight="700"
                    fill={SNAP_META[snapHint.kind].color}
                  >
                    {SNAP_META[snapHint.kind].label}
                  </text>
                </g>
              ) : null}
                </svg>
              </div>
  );
}
