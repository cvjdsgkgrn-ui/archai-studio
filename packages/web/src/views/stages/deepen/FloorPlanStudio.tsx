import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SupportingPaneLayout } from '../../../components/AdaptiveLayout.js';
import {
  buildGroupedFloorPlanDxf,
  buildMultiFloorSheetDxf,
  downloadTextFile,
  exportSvgElementToPng,
  serializeLayeredSvg,
} from '../../../lib/floor-plan-export.js';
import {
  BEAM_KIND_META,
  COLUMN_SHAPE_META,
  OPENING_KIND_META,
  ROOM_COLOR_PRESETS,
  STAIR_KIND_META,
  WALL_KIND_META,
  addParallelAxisToModel,
  buildInitialFloorPlanModel,
  clampOpeningToWall,
  computeAxisDimensions,
  computeColumnBays,
  computeCutElevation,
  computeFloorPlanStats,
  computePlanBounds,
  computeWallClearSpans,
  createCenteredOpeningOnWall,
  evaluateBeamVisible,
  evaluateOpeningBayTarget,
  evaluateRoomVisible,
  evaluateSlabVoidVisible,
  evaluateWallCutStatus,
  findBestPlanSnap,
  findNearestColumnBay,
  generateAxesAndColumns,
  generateBeamsFromColumns,
  generateExteriorWallsFromMassing,
  generateFullBuildingShell,
  moveAxisInModel,
  projectPointOntoWall,
  recomputeLevelElevations,
  relabelAxesByCoord,
  resizeStairFromHandle,
  resolveFloorLevels,
  roomAreaSqm,
  splitWallAtMidpoint,
  wallLengthM,
  type AxisLine,
  type BeamKind,
  type ColumnBay,
  type ColumnShape,
  type FloorLevelInfo,
  type FloorPlanModel,
  type FloorPlanSelection,
  type OpeningKind,
  type PlanBeam,
  type PlanColumn,
  type PlanOpening,
  type PlanRoom,
  type PlanSlabVoid,
  type PlanSnapKind,
  type PlanStair,
  type PlanWall,
  type StairKind,
  type WallBayOpeningPreview,
  type WallKind,
} from '../../../lib/floor-plan-model.js';
import type { Massing, Project } from '../../../lib/types.js';
import { getSpatialSync, patchSpatialSync, subscribeSpatialSync } from '../../../lib/spatial-sync.js';
import type { FloorPlan3DHandle } from './FloorPlan3DPreview.js';
import { type Layer3DVisibility, type Layers2DVisibility } from './floor-plan-layers.js';
import { FloorPlan2DViewport } from './FloorPlan2DViewport.js';
import { FloorPlanTopBar } from './FloorPlanTopBar.js';
import {
  constrainAngle45,
  snapCoord,
  type OpenMenu,
  type PlanDragState,
  type SnapStepOption,
  type ToolMode,
  type ViewMode,
} from './floor-plan-studio-helpers.js';
import {
  FloorPlanRightDock,
  type BackcheckSummary,
  type RightDockTab,
} from './FloorPlanRightDock.js';
import {
  IconSnap,
  ToolIconBeam,
  ToolIconColumn,
  ToolIconMeasure,
  ToolIconOpening,
  ToolIconRoom,
  ToolIconSelect,
  ToolIconStair,
  ToolIconVoid,
  ToolIconWall,
} from './floor-plan-tool-icons.js';

const LazyFloorPlan3DPreview = lazy(() =>
  import('./FloorPlan3DPreview.js').then((m) => ({ default: m.FloorPlan3DPreview })),
);

export interface FloorPlanStudioProps {
  project: Project | undefined;
  latestMassing: Massing | null;
  gridX: number;
  gridY: number;
  saving?: boolean;
  backcheckSummary?: BackcheckSummary;
  onSaveFloorPlan?: (model: FloorPlanModel) => void | Promise<void>;
}

export function FloorPlanStudio({
  project,
  latestMassing,
  gridX,
  gridY,
  saving = false,
  backcheckSummary,
  onSaveFloorPlan,
}: FloorPlanStudioProps) {
  const [model, setModel] = useState<FloorPlanModel>(() =>
    buildInitialFloorPlanModel(project, latestMassing, gridX, gridY),
  );
  const levels = useMemo(
    () => resolveFloorLevels(latestMassing, model.customLevels),
    [latestMassing, model.customLevels],
  );
  const maxFloor = levels.length;
  const syncProjectId = project?.id ?? 0;

  const [currentFloor, setCurrentFloor] = useState<number>(() =>
    Math.min(maxFloor, Math.max(1, getSpatialSync(syncProjectId).activeFloor)),
  );
  const [tool, setTool] = useState<ToolMode>('select');
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [selection, setSelection] = useState<FloorPlanSelection>(null);
  const [dirty, setDirty] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // 高自由度控制态：吸附精度、自定义标高面板、检视坞标签、弹出菜单、测距与 2D/3D 图层显隐
  const [snapStep, setSnapStep] = useState<SnapStepOption>(0.5);
  const [showLevelEditor, setShowLevelEditor] = useState(false);
  const [rightTab, setRightTab] = useState<RightDockTab>('attr');
  const [openMenu, setOpenMenu] = useState<OpenMenu>('none');
  const [measureDraft, setMeasureDraft] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    done: boolean;
  } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [snapHint, setSnapHint] = useState<{ x: number; y: number; kind: PlanSnapKind } | null>(null);
  const [layers2D, setLayers2D] = useState<Layers2DVisibility>({
    grid: true,
    massing: true,
    axes: true,
    dims: true,
    rooms: true,
    beams: true,
    slabVoids: true,
    annotations: true,
  });
  const [layers3D, setLayers3D] = useState<Layer3DVisibility>({
    slabs: true,
    roof: true,
    walls: true,
    openings: true,
    columns: true,
    stairs: true,
    beams: true,
    axes: true,
  });

  const studioRef = useRef<HTMLDivElement | null>(null);
  const openMenuRef = useRef<OpenMenu>('none');
  openMenuRef.current = openMenu;

  useEffect(() => {
    if (openMenu === 'none') return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-studio-popover="true"]')) return;
      setOpenMenu('none');
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [openMenu]);

  const handle3DSelect = useCallback((sel: FloorPlanSelection) => {
    setSelection(sel);
    if (sel) setRightTab('attr');
  }, []);

  const viewer3DRef = useRef<FloorPlan3DHandle | null>(null);
  const historyRef = useRef<FloorPlanModel[]>([]);
  const redoRef = useRef<FloorPlanModel[]>([]);
  const pendingExportRef = useRef<'glb' | 'obj' | '3d-png' | 'svg' | '2d-png' | null>(null);

  // 解决异步水合风险：当 project.site_data.floorPlan 或 latestMassing 异步到达且用户未修改时自动水合
  const hydratedKeyRef = useRef(
    `${project?.id ?? 0}:${latestMassing?.id ?? 0}:${Boolean(project?.site_data?.floorPlan)}`,
  );
  useEffect(() => {
    const nextKey = `${project?.id ?? 0}:${latestMassing?.id ?? 0}:${Boolean(project?.site_data?.floorPlan)}`;
    if (nextKey === hydratedKeyRef.current) return;
    if (dirty) return;
    setModel(buildInitialFloorPlanModel(project, latestMassing, gridX, gridY));
    historyRef.current = [];
    redoRef.current = [];
    setCanUndo(false);
    setCanRedo(false);
    hydratedKeyRef.current = nextKey;
  }, [project, latestMassing, gridX, gridY, dirty]);

  const currentLevel = levels.find((l) => l.floor === currentFloor) ?? levels[0]!;

  // 墙体笔刷参数
  const [brushWallKind, setBrushWallKind] = useState<WallKind>('bearing');
  const [brushWallThickness, setBrushWallThickness] = useState<number>(240);
  const [brushWallHeight, setBrushWallHeight] = useState<string>(String(currentLevel.floorHeight));

  // 梁体笔刷参数
  const [brushBeamKind, setBrushBeamKind] = useState<BeamKind>('primary');
  const [brushBeamWidth, setBrushBeamWidth] = useState<number>(300);
  const [brushBeamDepth, setBrushBeamDepth] = useState<number>(650);

  // 放门窗 / 放柱 / 放楼梯 / 轴网联动预设
  const [placeOpeningKind, setPlaceOpeningKind] = useState<OpeningKind>('window');
  const [placeColShape, setPlaceColShape] = useState<ColumnShape>('square');
  const [placeStairKind, setPlaceStairKind] = useState<StairKind>('double-flight');
  const [placeStairWidth, setPlaceStairWidth] = useState<number>(3.6);
  const [placeStairDepth, setPlaceStairDepth] = useState<number>(6.6);
  const [axisLinkStructure, setAxisLinkStructure] = useState<boolean>(true);
  const [hoveredAxisId, setHoveredAxisId] = useState<string | null>(null);
  const [wallDrawMode, setWallDrawMode] = useState<'bay' | 'free'>('bay');
  const [hoveredBayId, setHoveredBayId] = useState<string | null>(null);
  const [openingPreview, setOpeningPreview] = useState<WallBayOpeningPreview | null>(null);

  // 画墙 / 画梁交互草稿
  const [lineDraft, setLineDraft] = useState<{
    mode: 'wall' | 'beam';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  useEffect(() => {
    setBrushWallHeight(String(currentLevel.floorHeight));
  }, [currentLevel.floorHeight]);

  useEffect(() => {
    if (currentFloor > maxFloor) setCurrentFloor(maxFloor);
  }, [currentFloor, maxFloor]);

  useEffect(() => {
    if (!syncProjectId) return;
    patchSpatialSync(syncProjectId, { activeFloor: currentFloor });
  }, [syncProjectId, currentFloor]);

  useEffect(() => {
    if (!syncProjectId) return;
    patchSpatialSync(syncProjectId, { liveCutOffsetM: model.cutOffsetM });
  }, [syncProjectId, model.cutOffsetM]);

  useEffect(() => {
    if (!syncProjectId) return;
    return subscribeSpatialSync(syncProjectId, (state) => {
      if (state.activeFloor >= 1 && state.activeFloor <= maxFloor) {
        setCurrentFloor((cur) => (cur === state.activeFloor ? cur : state.activeFloor));
      }
      if (state.liveCutOffsetM !== null) {
        const nextCut = state.liveCutOffsetM;
        setModel((prev) =>
          Math.abs(prev.cutOffsetM - nextCut) > 0.005 ? { ...prev, cutOffsetM: nextCut } : prev,
        );
      }
    });
  }, [syncProjectId, maxFloor]);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const panDragRef = useRef<{ startClientX: number; startClientY: number; origPanX: number; origPanY: number } | null>(
    null,
  );
  const dragRef = useRef<PlanDragState | null>(null);

  const bounds = useMemo(() => computePlanBounds(latestMassing, model), [latestMassing, model]);
  const margin = Math.max(7.2, Math.min(11, Math.max(bounds.width, bounds.height) * 0.2));
  const baseVbX = bounds.minX - margin;
  const baseVbY = bounds.minY - margin;
  const baseVbW = bounds.width + margin * 2;
  const baseVbH = bounds.height + margin * 2;

  const vbW = baseVbW / zoom;
  const vbH = baseVbH / zoom;
  const vbX = baseVbX + (baseVbW - vbW) / 2 + pan.x;
  const vbY = baseVbY + (baseVbH - vbH) / 2 + pan.y;

  const cutZ = computeCutElevation(currentLevel, model.cutOffsetM);
  const cutRatio = Math.min(1, Math.max(0.1, model.cutOffsetM / Math.max(0.5, currentLevel.floorHeight)));
  const axisDims = useMemo(() => computeAxisDimensions(model.axes), [model.axes]);

  const pushUndoSnapshot = (snapshot: FloorPlanModel) => {
    const stack = historyRef.current;
    if (stack[stack.length - 1] === snapshot) return;
    historyRef.current = [...stack.slice(-24), snapshot];
    redoRef.current = [];
    setCanUndo(true);
    setCanRedo(false);
  };

  const updateModel = (
    updater: (prev: FloorPlanModel) => FloorPlanModel,
    opts?: { recordHistory?: boolean },
  ) => {
    setModel((prev) => {
      if (opts?.recordHistory !== false) pushUndoSnapshot(prev);
      return updater(prev);
    });
    setDirty(true);
  };

  const handleUndo = () => {
    const stack = historyRef.current;
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1]!;
    historyRef.current = stack.slice(0, -1);
    redoRef.current = [...redoRef.current.slice(-24), model];
    setCanUndo(historyRef.current.length > 0);
    setCanRedo(true);
    setModel(prev);
    setSelection(null);
    setDirty(true);
  };

  const handleRedo = () => {
    const stack = redoRef.current;
    if (stack.length === 0) return;
    const next = stack[stack.length - 1]!;
    redoRef.current = stack.slice(0, -1);
    historyRef.current = [...historyRef.current.slice(-24), model];
    setCanUndo(true);
    setCanRedo(redoRef.current.length > 0);
    setModel(next);
    setSelection(null);
    setDirty(true);
  };

  const clientToWorldRaw = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const scale = Math.min(rect.width / vbW, rect.height / vbH);
    const renderedW = vbW * scale;
    const renderedH = vbH * scale;
    const offsetX = (rect.width - renderedW) / 2;
    const offsetY = (rect.height - renderedH) / 2;
    const wx = vbX + (clientX - rect.left - offsetX) / Math.max(0.001, scale);
    const wy = vbY + (clientY - rect.top - offsetY) / Math.max(0.001, scale);
    return { x: wx, y: wy };
  };

  const clientToWorld = (clientX: number, clientY: number, allowMagnet = true, excludeId?: string) => {
    const raw = clientToWorldRaw(clientX, clientY);
    if (allowMagnet) {
      const tol = Math.max(0.32, 0.65 / zoom);
      const hit = findBestPlanSnap(raw.x, raw.y, {
        walls: model.walls,
        beams: model.beams ?? [],
        columns: model.columns,
        axes: model.axes,
        currentFloor,
        tolerance: tol,
        excludeId,
      });
      if (hit) {
        setSnapHint(hit);
        return { x: hit.x, y: hit.y };
      }
    }
    setSnapHint(null);
    return { x: snapCoord(raw.x, snapStep), y: snapCoord(raw.y, snapStep) };
  };

  const commitWall = (x1: number, y1: number, x2: number, y2: number) => {
    if (Math.hypot(x2 - x1, y2 - y1) < 0.35) return;
    const h = Math.max(0.3, Number(brushWallHeight) || currentLevel.floorHeight);
    const wall: PlanWall = {
      id: `wall_${Date.now().toString(36)}_${model.walls.length + 1}`,
      floor: currentFloor,
      x1,
      y1,
      x2,
      y2,
      thicknessMm: brushWallThickness,
      height: Math.round(h * 100) / 100,
      kind: brushWallKind,
    };
    updateModel((prev) => ({ ...prev, walls: [...prev.walls, wall] }));
    setSelection({ type: 'wall', id: wall.id });
  };

  const commitBeam = (x1: number, y1: number, x2: number, y2: number) => {
    if (Math.hypot(x2 - x1, y2 - y1) < 0.4) return;
    const beam: PlanBeam = {
      id: `beam_${Date.now().toString(36)}_${(model.beams ?? []).length + 1}`,
      floor: currentFloor,
      x1,
      y1,
      x2,
      y2,
      widthMm: brushBeamWidth,
      depthMm: brushBeamDepth,
      kind: brushBeamKind,
      topOffsetM: 0,
    };
    updateModel((prev) => ({ ...prev, beams: [...(prev.beams ?? []), beam] }));
    setSelection({ type: 'beam', id: beam.id });
  };

  const columnBays = useMemo(
    () =>
      computeColumnBays(
        model.columns,
        model.walls,
        currentFloor,
        latestMassing,
        brushWallThickness,
      ),
    [model.columns, model.walls, currentFloor, latestMassing, brushWallThickness],
  );

  const clearSpansByWallId = useMemo(() => {
    const map = new Map<string, [number, number][]>();
    if (tool !== 'opening') return map;
    for (const w of model.walls) {
      if (evaluateWallCutStatus(w, currentFloor, model.cutOffsetM, levels) === 'hidden') continue;
      map.set(w.id, computeWallClearSpans(w, model.columns, 0.15));
    }
    return map;
  }, [tool, model.walls, model.columns, model.cutOffsetM, currentFloor, levels]);

  const handleToggleBayWall = useCallback(
    (bay: ColumnBay) => {
      if (bay.existingWallId) {
        const removeId = bay.existingWallId;
        updateModel((prev) => ({
          ...prev,
          walls: prev.walls.filter((w) => w.id !== removeId),
          openings: (prev.openings ?? []).filter((o) => o.wallId !== removeId),
        }));
        setSelection(null);
        setExportNotice('已移除此柱间墙体（⌘Z 可撤销）');
        return;
      }
      const h = Math.max(0.3, Number(brushWallHeight) || currentLevel.floorHeight);
      const wall: PlanWall = {
        id: `wall_bay_${Date.now().toString(36)}_${model.walls.length + 1}`,
        floor: currentFloor,
        x1: bay.x1,
        y1: bay.y1,
        x2: bay.x2,
        y2: bay.y2,
        thicknessMm: brushWallThickness,
        height: Math.round(h * 100) / 100,
        kind: brushWallKind,
      };
      updateModel((prev) => ({ ...prev, walls: [...prev.walls, wall] }));
      setSelection({ type: 'wall', id: wall.id });
    },
    [brushWallHeight, brushWallKind, brushWallThickness, currentFloor, currentLevel.floorHeight, model.walls.length],
  );

  const findNearestWallForOpening = useCallback(
    (wx: number, wy: number): { wall: PlanWall; offsetM: number; dist: number } | null => {
      let best: { wall: PlanWall; offsetM: number; dist: number; inside: boolean } | null = null;
      for (const w of model.walls) {
        if (evaluateWallCutStatus(w, currentFloor, model.cutOffsetM, levels) === 'hidden') continue;
        const proj = projectPointOntoWall(wx, wy, w);
        if (proj.wallLen < 0.6 || proj.dist > 2.5) continue;
        const inside = proj.offsetM >= 0.05 && proj.offsetM <= proj.wallLen - 0.05;
        if (
          !best ||
          (inside && !best.inside && proj.dist <= best.dist + 0.6) ||
          (inside === best.inside && proj.dist < best.dist)
        ) {
          best = { wall: w, offsetM: proj.offsetM, dist: proj.dist, inside };
        }
      }
      return best ? { wall: best.wall, offsetM: best.offsetM, dist: best.dist } : null;
    },
    [currentFloor, levels, model.cutOffsetM, model.walls],
  );

  const placeOpeningAt = (wx: number, wy: number) => {
    const hit = findNearestWallForOpening(wx, wy);
    if (!hit) return;
    const target = evaluateOpeningBayTarget(
      hit.wall,
      model.columns,
      model.openings ?? [],
      hit.offsetM,
      placeOpeningKind,
      `op_${Date.now().toString(36)}_${(model.openings ?? []).length + 1}`,
    );
    if (!target) return;

    if (target.status === 'too-narrow') {
      setExportNotice(target.reason ?? '该柱间净跨过窄，无法在不碰柱的情况下开洞');
      return;
    }

    if (target.status === 'remove' && target.existingOpening) {
      const rmId = target.existingOpening.id;
      updateModel((prev) => ({
        ...prev,
        openings: (prev.openings ?? []).filter((o) => o.id !== rmId),
      }));
      setSelection(null);
      setExportNotice(`已移除此跨${OPENING_KIND_META[placeOpeningKind].label}（⌘Z 可撤销）`);
      return;
    }

    if (target.status === 'replace' && target.existingOpening && target.candidateOpening) {
      const repId = target.existingOpening.id;
      const nextOp = target.candidateOpening;
      updateModel((prev) => ({
        ...prev,
        openings: (prev.openings ?? []).map((o) => (o.id === repId ? nextOp : o)),
      }));
      setSelection({ type: 'opening', id: nextOp.id });
      setExportNotice(`已替换为${OPENING_KIND_META[placeOpeningKind].label}（跨中对齐，避柱）`);
      return;
    }

    if (target.candidateOpening) {
      const nextOp = target.candidateOpening;
      updateModel((prev) => ({ ...prev, openings: [...(prev.openings ?? []), nextOp] }));
      setSelection({ type: 'opening', id: nextOp.id });
    }
  };

  const handleWheelZoom = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setZoom((prev) => Math.max(0.5, Math.min(6, Math.round(prev * factor * 100) / 100)));
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // 中键或 Alt+左键平移画布
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      panDragRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      return;
    }
    if (e.button !== 0) return;

    const pt = clientToWorld(e.clientX, e.clientY, tool !== 'opening');

    if (tool === 'wall' || tool === 'beam') {
      if (tool === 'wall' && wallDrawMode === 'bay') {
        const rawPt = clientToWorldRaw(e.clientX, e.clientY);
        const bayHitRadius = Math.max(2.2, (baseVbW * 0.045) / zoom);
        const hitBay = findNearestColumnBay(columnBays, rawPt.x, rawPt.y, bayHitRadius);
        if (hitBay) {
          handleToggleBayWall(hitBay);
        } else if (columnBays.length === 0) {
          setExportNotice('当前层柱网不足，请先点「补全柱网」或切到「自由画墙」');
        } else {
          setExportNotice('未点中柱间跨：请点击两柱之间的蓝色虚线跨，或切到「自由画墙」');
        }
        return;
      }
      if (!lineDraft || lineDraft.mode !== tool) {
        setLineDraft({ mode: tool, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
      } else {
        const endPt = e.shiftKey ? constrainAngle45(lineDraft.x1, lineDraft.y1, pt.x, pt.y) : pt;
        if (tool === 'wall') commitWall(lineDraft.x1, lineDraft.y1, endPt.x, endPt.y);
        else commitBeam(lineDraft.x1, lineDraft.y1, endPt.x, endPt.y);
        // 连续折线绘制：从刚结束的点继续下一段（按 Esc 结束）
        setLineDraft({ mode: tool, x1: endPt.x, y1: endPt.y, x2: endPt.x, y2: endPt.y });
      }
      return;
    }

    if (tool === 'opening') {
      const rawPt = clientToWorldRaw(e.clientX, e.clientY);
      placeOpeningAt(rawPt.x, rawPt.y);
      return;
    }

    if (tool === 'column') {
      const col: PlanColumn = {
        id: `col_${Date.now().toString(36)}_${model.columns.length + 1}`,
        x: pt.x,
        y: pt.y,
        shape: placeColShape,
        widthMm: 600,
        depthMm: 600,
        rotDeg: 0,
        startFloor: 1,
        endFloor: maxFloor,
        ...(placeColShape === 'slanted' ? { slantDx: 0.9, slantDy: 0.4 } : {}),
        ...(placeColShape === 'tie' ? { slantDx: 1.2, slantDy: 0 } : {}),
      };
      updateModel((prev) => ({ ...prev, columns: [...prev.columns, col] }));
      setSelection({ type: 'column', id: col.id });
      return;
    }

    if (tool === 'slab-void') {
      const defaultStart = currentFloor === 1 && maxFloor >= 2 ? 2 : currentFloor;
      const sv: PlanSlabVoid = {
        id: `void_${Date.now().toString(36)}_${(model.slabVoids ?? []).length + 1}`,
        label: `${(model.slabVoids ?? []).length + 1}# 挑空洞口`,
        x: pt.x,
        y: pt.y,
        width: 6.0,
        depth: 6.0,
        rotDeg: 0,
        startFloor: defaultStart,
        endFloor: defaultStart,
        hasRailing: true,
      };
      updateModel((prev) => ({ ...prev, slabVoids: [...(prev.slabVoids ?? []), sv] }));
      setSelection({ type: 'slab-void', id: sv.id });
      return;
    }

    if (tool === 'stair') {
      const w = Math.max(1.2, Math.min(16, Number(placeStairWidth) || 3.6));
      const isCircular = placeStairKind === 'spiral' || placeStairKind === 'curved';
      const d = isCircular ? w : Math.max(1.5, Math.min(24, Number(placeStairDepth) || 6.6));
      const stair: PlanStair = {
        id: `stair_${Date.now().toString(36)}_${model.stairs.length + 1}`,
        label: `${model.stairs.length + 1}# 楼梯间`,
        x: pt.x,
        y: pt.y,
        width: Math.round(w * 100) / 100,
        depth: Math.round(d * 100) / 100,
        rotDeg: 0,
        kind: placeStairKind,
        startFloor: 1,
        endFloor: maxFloor,
      };
      updateModel((prev) => ({ ...prev, stairs: [...prev.stairs, stair] }));
      setSelection({ type: 'stair', id: stair.id });
      return;
    }

    if (tool === 'room') {
      const existingRooms = model.rooms ?? [];
      const room: PlanRoom = {
        id: `room_${Date.now().toString(36)}_${existingRooms.length + 1}`,
        floor: currentFloor,
        name: `房间 ${existingRooms.length + 1}`,
        x: pt.x,
        y: pt.y,
        width: 6,
        depth: 5,
        color: ROOM_COLOR_PRESETS[existingRooms.length % ROOM_COLOR_PRESETS.length]!.value,
      };
      updateModel((prev) => ({ ...prev, rooms: [...(prev.rooms ?? []), room] }));
      setSelection({ type: 'room', id: room.id });
      return;
    }

    if (tool === 'measure') {
      if (!measureDraft || measureDraft.done) {
        setMeasureDraft({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, done: false });
      } else {
        const endPt = e.shiftKey ? constrainAngle45(measureDraft.x1, measureDraft.y1, pt.x, pt.y) : pt;
        setMeasureDraft({ ...measureDraft, x2: endPt.x, y2: endPt.y, done: true });
      }
      return;
    }

    setSelection(null);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const panDrag = panDragRef.current;
    if (panDrag && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const scale = Math.min(rect.width / vbW, rect.height / vbH);
      const dxW = (e.clientX - panDrag.startClientX) / Math.max(0.001, scale);
      const dyW = (e.clientY - panDrag.startClientY) / Math.max(0.001, scale);
      setPan({ x: panDrag.origPanX - dxW, y: panDrag.origPanY - dyW });
      return;
    }

    const drag = dragRef.current;
    if (drag?.type === 'axis') {
      const shouldRecord = !drag.snapshotPushed;
      if (shouldRecord) drag.snapshotPushed = true;
      const origAxis = drag.orig as AxisLine;
      const rawPt = clientToWorldRaw(e.clientX, e.clientY);
      const delta = origAxis.orientation === 'vertical' ? rawPt.x - drag.startX : rawPt.y - drag.startY;
      const nextCoord = snapCoord(origAxis.coord + delta, snapStep > 0 ? snapStep : 0.05);
      const base = drag.origModel ?? model;
      updateModel(
        () => moveAxisInModel(base, drag.id, nextCoord, axisLinkStructure),
        { recordHistory: shouldRecord },
      );
      return;
    }
    if (drag?.type === 'stair-resize') {
      const shouldRecord = !drag.snapshotPushed;
      if (shouldRecord) drag.snapshotPushed = true;
      const origStair = drag.orig as PlanStair;
      const rawPt = clientToWorldRaw(e.clientX, e.clientY);
      const resized = resizeStairFromHandle(
        origStair,
        drag.resizeHandle ?? 'se',
        rawPt.x,
        rawPt.y,
        snapStep,
      );
      updateModel(
        (prev) => ({
          ...prev,
          stairs: prev.stairs.map((s) => (s.id === drag.id ? resized : s)),
        }),
        { recordHistory: shouldRecord },
      );
      return;
    }
    if (tool === 'wall' && wallDrawMode === 'bay' && !drag) {
      const rawPt = clientToWorldRaw(e.clientX, e.clientY);
      const bayHitRadius = Math.max(2.2, (baseVbW * 0.045) / zoom);
      const hitBay = findNearestColumnBay(columnBays, rawPt.x, rawPt.y, bayHitRadius);
      setHoveredBayId(hitBay?.id ?? null);
      return;
    }
    if (tool === 'opening' && !drag) {
      const rawPt = clientToWorldRaw(e.clientX, e.clientY);
      const hit = findNearestWallForOpening(rawPt.x, rawPt.y);
      if (!hit) {
        setOpeningPreview(null);
      } else {
        setOpeningPreview(
          evaluateOpeningBayTarget(
            hit.wall,
            model.columns,
            model.openings ?? [],
            hit.offsetM,
            placeOpeningKind,
          ),
        );
      }
      return;
    }
    const pt = clientToWorld(e.clientX, e.clientY, tool !== 'opening', drag?.id);
    if ((tool === 'wall' || tool === 'beam') && lineDraft) {
      const endPt = e.shiftKey ? constrainAngle45(lineDraft.x1, lineDraft.y1, pt.x, pt.y) : pt;
      setLineDraft((prev) => (prev ? { ...prev, x2: endPt.x, y2: endPt.y } : null));
      return;
    }
    if (tool === 'measure' && measureDraft && !measureDraft.done) {
      const endPt = e.shiftKey ? constrainAngle45(measureDraft.x1, measureDraft.y1, pt.x, pt.y) : pt;
      setMeasureDraft((prev) => (prev ? { ...prev, x2: endPt.x, y2: endPt.y } : null));
      return;
    }
    if (!drag) return;

    const shouldRecord = !drag.snapshotPushed;
    if (shouldRecord) drag.snapshotPushed = true;

    if (drag.type === 'wall-p1' || drag.type === 'wall-p2') {
      const orig = drag.orig as PlanWall;
      const anchorX = drag.type === 'wall-p1' ? orig.x2 : orig.x1;
      const anchorY = drag.type === 'wall-p1' ? orig.y2 : orig.y1;
      const nextPt = e.shiftKey ? constrainAngle45(anchorX, anchorY, pt.x, pt.y) : pt;
      updateModel(
        (prev) => {
          const nextWalls = prev.walls.map((w) =>
            w.id === drag.id
              ? drag.type === 'wall-p1'
                ? { ...w, x1: nextPt.x, y1: nextPt.y }
                : { ...w, x2: nextPt.x, y2: nextPt.y }
              : w,
          );
          const updatedWall = nextWalls.find((w) => w.id === drag.id);
          return {
            ...prev,
            walls: nextWalls,
            openings: updatedWall
              ? (prev.openings ?? []).map((o) =>
                  o.wallId === updatedWall.id ? clampOpeningToWall(o, updatedWall, prev.columns) : o,
                )
              : prev.openings,
          };
        },
        { recordHistory: shouldRecord },
      );
      return;
    }

    if (drag.type === 'beam-p1' || drag.type === 'beam-p2') {
      const orig = drag.orig as PlanBeam;
      const anchorX = drag.type === 'beam-p1' ? orig.x2 : orig.x1;
      const anchorY = drag.type === 'beam-p1' ? orig.y2 : orig.y1;
      const nextPt = e.shiftKey ? constrainAngle45(anchorX, anchorY, pt.x, pt.y) : pt;
      updateModel(
        (prev) => ({
          ...prev,
          beams: (prev.beams ?? []).map((bm) =>
            bm.id === drag.id
              ? drag.type === 'beam-p1'
                ? { ...bm, x1: nextPt.x, y1: nextPt.y }
                : { ...bm, x2: nextPt.x, y2: nextPt.y }
              : bm,
          ),
        }),
        { recordHistory: shouldRecord },
      );
      return;
    }

    if (drag.type === 'opening') {
      const orig = drag.orig as PlanOpening;
      const hostWall = model.walls.find((w) => w.id === orig.wallId);
      if (!hostWall) return;
      const rawPt = clientToWorldRaw(e.clientX, e.clientY);
      const proj = projectPointOntoWall(rawPt.x, rawPt.y, hostWall);
      const snappedOffset = snapCoord(proj.offsetM, snapStep > 0 ? Math.min(snapStep, 0.25) : 0);
      const nextOp = clampOpeningToWall({ ...orig, offsetM: snappedOffset }, hostWall, model.columns);
      updateModel(
        (prev) => ({
          ...prev,
          openings: (prev.openings ?? []).map((o) => (o.id === drag.id ? nextOp : o)),
        }),
        { recordHistory: shouldRecord },
      );
      return;
    }

    const dx = pt.x - drag.startX;
    const dy = pt.y - drag.startY;
    if (dx === 0 && dy === 0) return;

    if (drag.type === 'wall') {
      const orig = drag.orig as PlanWall;
      updateModel(
        (prev) => ({
          ...prev,
          walls: prev.walls.map((w) =>
            w.id === drag.id
              ? {
                  ...w,
                  x1: snapCoord(orig.x1 + dx, snapStep),
                  y1: snapCoord(orig.y1 + dy, snapStep),
                  x2: snapCoord(orig.x2 + dx, snapStep),
                  y2: snapCoord(orig.y2 + dy, snapStep),
                }
              : w,
          ),
        }),
        { recordHistory: shouldRecord },
      );
    } else if (drag.type === 'beam') {
      const orig = drag.orig as PlanBeam;
      updateModel(
        (prev) => ({
          ...prev,
          beams: (prev.beams ?? []).map((bm) =>
            bm.id === drag.id
              ? {
                  ...bm,
                  x1: snapCoord(orig.x1 + dx, snapStep),
                  y1: snapCoord(orig.y1 + dy, snapStep),
                  x2: snapCoord(orig.x2 + dx, snapStep),
                  y2: snapCoord(orig.y2 + dy, snapStep),
                }
              : bm,
          ),
        }),
        { recordHistory: shouldRecord },
      );
    } else if (drag.type === 'column') {
      const orig = drag.orig as PlanColumn;
      updateModel(
        (prev) => {
          const nextColumns = prev.columns.map((c) =>
            c.id === drag.id
              ? { ...c, x: snapCoord(orig.x + dx, snapStep), y: snapCoord(orig.y + dy, snapStep) }
              : c,
          );
          const wMap = new Map(prev.walls.map((w) => [w.id, w]));
          return {
            ...prev,
            columns: nextColumns,
            openings: (prev.openings ?? []).map((o) => {
              const hw = wMap.get(o.wallId);
              return hw ? clampOpeningToWall(o, hw, nextColumns) : o;
            }),
          };
        },
        { recordHistory: shouldRecord },
      );
    } else if (drag.type === 'stair') {
      const orig = drag.orig as PlanStair;
      updateModel(
        (prev) => ({
          ...prev,
          stairs: prev.stairs.map((s) =>
            s.id === drag.id
              ? { ...s, x: snapCoord(orig.x + dx, snapStep), y: snapCoord(orig.y + dy, snapStep) }
              : s,
          ),
        }),
        { recordHistory: shouldRecord },
      );
    } else if (drag.type === 'slab-void') {
      const orig = drag.orig as PlanSlabVoid;
      updateModel(
        (prev) => ({
          ...prev,
          slabVoids: (prev.slabVoids ?? []).map((sv) =>
            sv.id === drag.id
              ? { ...sv, x: snapCoord(orig.x + dx, snapStep), y: snapCoord(orig.y + dy, snapStep) }
              : sv,
          ),
        }),
        { recordHistory: shouldRecord },
      );
    } else if (drag.type === 'room') {
      const orig = drag.orig as PlanRoom;
      updateModel(
        (prev) => ({
          ...prev,
          rooms: (prev.rooms ?? []).map((r) =>
            r.id === drag.id
              ? { ...r, x: snapCoord(orig.x + dx, snapStep), y: snapCoord(orig.y + dy, snapStep) }
              : r,
          ),
        }),
        { recordHistory: shouldRecord },
      );
    }
  };

  const resetPointerInteraction = () => {
    dragRef.current = null;
    panDragRef.current = null;
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (panDragRef.current) {
      panDragRef.current = null;
      return;
    }
    if ((tool === 'wall' || tool === 'beam') && lineDraft) {
      const pt = clientToWorld(e.clientX, e.clientY, true);
      const endPt = e.shiftKey ? constrainAngle45(lineDraft.x1, lineDraft.y1, pt.x, pt.y) : pt;
      if (Math.hypot(endPt.x - lineDraft.x1, endPt.y - lineDraft.y1) >= 0.45) {
        if (tool === 'wall') commitWall(lineDraft.x1, lineDraft.y1, endPt.x, endPt.y);
        else commitBeam(lineDraft.x1, lineDraft.y1, endPt.x, endPt.y);
        setLineDraft(null);
      }
    }
    resetPointerInteraction();
  };

  const handleSyncAxesFromGrid = () => {
    const { axes, columns } = generateAxesAndColumns(latestMassing, gridX, gridY, maxFloor);
    updateModel((prev) => ({
      ...prev,
      gridX: Number(gridX) || 8,
      gridY: Number(gridY) || 8,
      axes,
      columns,
    }));
    setSelection(null);
  };

  const handleGenerateFullShell = () => {
    const shell = generateFullBuildingShell(latestMassing, levels, model.columns);
    if (shell.walls.length === 0) {
      setExportNotice('当前项目没有可用的上游体块轮廓');
      return;
    }
    updateModel((prev) => ({
      ...prev,
      walls: shell.walls,
      openings: shell.openings,
      beams: shell.beams,
    }));
    setSelection(null);
    setExportNotice(
      `已一键生成全楼模型：${shell.walls.length} 段墙 · ${shell.openings.length} 处门窗 · ${shell.beams.length} 根主梁（⌘Z 可撤销）`,
    );
  };

  const handleClearCurrentFloor = () => {
    const removedWallIds = new Set(
      model.walls.filter((w) => w.floor === currentFloor).map((w) => w.id),
    );
    updateModel((prev) => ({
      ...prev,
      walls: prev.walls.filter((w) => w.floor !== currentFloor),
      openings: (prev.openings ?? []).filter((o) => !removedWallIds.has(o.wallId)),
      beams: (prev.beams ?? []).filter((b) => b.floor !== currentFloor),
      rooms: (prev.rooms ?? []).filter((r) => r.floor !== currentFloor),
    }));
    setSelection(null);
    setExportNotice(`已清空 ${currentLevel.label} 的墙、门窗、梁与房间标注（⌘Z 可撤销）`);
  };

  const handleQuickAddOpening = (wallId: string, kind: OpeningKind) => {
    const wall = model.walls.find((w) => w.id === wallId);
    if (!wall) return;
    const created = createCenteredOpeningOnWall(wall, model.openings ?? [], kind, model.columns);
    if (!created) {
      setExportNotice('该墙段剩余净宽不足，无法在不碰柱的前提下自动插入门窗');
      return;
    }
    updateModel((prev) => ({ ...prev, openings: [...(prev.openings ?? []), created] }));
    setSelection({ type: 'opening', id: created.id });
  };

  const handleSplitWall = (wallId: string) => {
    const wall = model.walls.find((w) => w.id === wallId);
    if (!wall) return;
    if (wallLengthM(wall) < 1.2) {
      setExportNotice('墙体过短（< 1.2m），无需继续拆分');
      return;
    }
    const { wallA, wallB, openings: nextOpenings } = splitWallAtMidpoint(wall, model.openings ?? []);
    updateModel((prev) => ({
      ...prev,
      walls: prev.walls.flatMap((w) => (w.id === wallId ? [wallA, wallB] : [w])),
      openings: nextOpenings,
    }));
    setSelection({ type: 'wall', id: wallA.id });
    setExportNotice('已从墙体中点拆分为两段，原有门窗已自动归属');
  };

  const handleGenerateExteriorWalls = () => {
    const created = generateExteriorWallsFromMassing(
      latestMassing,
      currentFloor,
      currentLevel.floorHeight,
      model.walls.length,
      model.columns,
    );
    if (created.length === 0) {
      setExportNotice('当前楼层没有可用的上游体块轮廓');
      return;
    }
    updateModel((prev) => ({ ...prev, walls: [...prev.walls, ...created] }));
    setExportNotice(`已按 ${currentLevel.label} 体块轮廓生成 ${created.length} 段柱间外围承重墙`);
  };

  const handleGenerateColumnBeams = () => {
    const created = generateBeamsFromColumns(model.columns, currentFloor, (model.beams ?? []).length);
    if (created.length === 0) {
      setExportNotice('当前楼层柱网不足，未能生成结构主梁');
      return;
    }
    updateModel((prev) => ({ ...prev, beams: [...(prev.beams ?? []), ...created] }));
    setExportNotice(`已按 ${currentLevel.label} 柱网自动生成 ${created.length} 根结构主梁`);
  };

  const handleCopyFloorToUpper = () => {
    if (currentFloor >= maxFloor) return;
    const targetFloor = currentFloor + 1;
    const targetLv = levels.find((l) => l.floor === targetFloor);
    const ts = Date.now().toString(36);
    const floorWalls = model.walls.filter((w) => w.floor === currentFloor);
    const floorBeams = (model.beams ?? []).filter((b) => b.floor === currentFloor);
    const floorRooms = (model.rooms ?? []).filter((r) => r.floor === currentFloor);
    const idMap = new Map<string, string>();
    const newWalls: PlanWall[] = floorWalls.map((w, idx) => {
      const nid = `wall_cp_${ts}_${idx + 1}`;
      idMap.set(w.id, nid);
      return {
        ...w,
        id: nid,
        floor: targetFloor,
        height: targetLv ? Math.min(w.height, targetLv.floorHeight) : w.height,
      };
    });
    const newOpenings: PlanOpening[] = (model.openings ?? [])
      .filter((o) => idMap.has(o.wallId))
      .map((o, idx) => ({
        ...o,
        id: `op_cp_${ts}_${idx + 1}`,
        wallId: idMap.get(o.wallId)!,
      }));
    const newBeams: PlanBeam[] = floorBeams.map((b, idx) => ({
      ...b,
      id: `beam_cp_${ts}_${idx + 1}`,
      floor: targetFloor,
    }));
    const newRooms: PlanRoom[] = floorRooms.map((r, idx) => ({
      ...r,
      id: `room_cp_${ts}_${idx + 1}`,
      floor: targetFloor,
    }));
    updateModel((prev) => ({
      ...prev,
      walls: [...prev.walls, ...newWalls],
      openings: [...(prev.openings ?? []), ...newOpenings],
      beams: [...(prev.beams ?? []), ...newBeams],
      rooms: [...(prev.rooms ?? []), ...newRooms],
    }));
    setCurrentFloor(targetFloor);
    setExportNotice(
      `已复制 ${newWalls.length} 段墙、${newOpenings.length} 处门窗、${newBeams.length} 根梁、${newRooms.length} 个房间至 ${targetFloor}F`,
    );
  };

  // ── 自定义标高编辑 ──
  const updateCustomLevels = (updater: (cur: FloorLevelInfo[]) => FloorLevelInfo[]) => {
    updateModel((prev) => {
      const base = resolveFloorLevels(latestMassing, prev.customLevels);
      const next = recomputeLevelElevations(updater(base));
      const newMax = Math.max(1, next.length);
      const clampRange = <T extends { startFloor: number; endFloor: number }>(item: T): T => {
        const endFloor = Math.min(item.endFloor, newMax);
        const startFloor = Math.min(item.startFloor, endFloor);
        return startFloor === item.startFloor && endFloor === item.endFloor
          ? item
          : { ...item, startFloor, endFloor };
      };
      return {
        ...prev,
        customLevels: next,
        columns: prev.columns.map(clampRange),
        stairs: prev.stairs.map(clampRange),
        slabVoids: (prev.slabVoids ?? []).map(clampRange),
      };
    });
  };

  const handleMoveAxis = useCallback(
    (axisId: string, nextCoord: number) => {
      updateModel((prev) => moveAxisInModel(prev, axisId, nextCoord, axisLinkStructure));
    },
    [axisLinkStructure],
  );

  const handleAddParallelAxis = useCallback(
    (sourceAxisId: string) => {
      let createdId: string | null = null;
      updateModel((prev) => {
        const res = addParallelAxisToModel(prev, sourceAxisId, 4, axisLinkStructure);
        createdId = res.axis.id;
        return res.model;
      });
      if (createdId) setSelection({ type: 'axis', id: createdId });
      setExportNotice('已新增平行轴线（⌘Z 可撤销）');
    },
    [axisLinkStructure],
  );

  const handleRelabelAxes = useCallback(() => {
    updateModel((prev) => relabelAxesByCoord(prev));
    setExportNotice('已按坐标顺序重排轴号（GB/T 50104）');
  }, []);

  const handleDuplicateSelected = useCallback(() => {
    if (!selection) return;
    if (selection.type === 'axis') {
      handleAddParallelAxis(selection.id);
      return;
    }
    const ts = Date.now().toString(36);
    if (selection.type === 'wall') {
      const src = model.walls.find((w) => w.id === selection.id);
      if (!src) return;
      const nid = `wall_dup_${ts}`;
      updateModel((prev) => ({
        ...prev,
        walls: [
          ...prev.walls,
          { ...src, id: nid, x1: src.x1 + 1, y1: src.y1 + 1, x2: src.x2 + 1, y2: src.y2 + 1 },
        ],
      }));
      setSelection({ type: 'wall', id: nid });
    } else if (selection.type === 'beam') {
      const src = (model.beams ?? []).find((b) => b.id === selection.id);
      if (!src) return;
      const nid = `beam_dup_${ts}`;
      updateModel((prev) => ({
        ...prev,
        beams: [
          ...(prev.beams ?? []),
          { ...src, id: nid, x1: src.x1 + 1, y1: src.y1 + 1, x2: src.x2 + 1, y2: src.y2 + 1 },
        ],
      }));
      setSelection({ type: 'beam', id: nid });
    } else if (selection.type === 'column') {
      const src = model.columns.find((c) => c.id === selection.id);
      if (!src) return;
      const nid = `col_dup_${ts}`;
      updateModel((prev) => ({
        ...prev,
        columns: [...prev.columns, { ...src, id: nid, axisRef: undefined, x: src.x + 2, y: src.y + 2 }],
      }));
      setSelection({ type: 'column', id: nid });
    } else if (selection.type === 'stair') {
      const src = model.stairs.find((s) => s.id === selection.id);
      if (!src) return;
      const nid = `stair_dup_${ts}`;
      updateModel((prev) => ({
        ...prev,
        stairs: [...prev.stairs, { ...src, id: nid, label: `${src.label} 副本`, x: src.x + 2, y: src.y + 2 }],
      }));
      setSelection({ type: 'stair', id: nid });
    } else if (selection.type === 'slab-void') {
      const src = (model.slabVoids ?? []).find((sv) => sv.id === selection.id);
      if (!src) return;
      const nid = `void_dup_${ts}`;
      updateModel((prev) => ({
        ...prev,
        slabVoids: [
          ...(prev.slabVoids ?? []),
          { ...src, id: nid, label: `${src.label} 副本`, x: src.x + 2, y: src.y + 2 },
        ],
      }));
      setSelection({ type: 'slab-void', id: nid });
    } else if (selection.type === 'room') {
      const src = (model.rooms ?? []).find((r) => r.id === selection.id);
      if (!src) return;
      const nid = `room_dup_${ts}`;
      updateModel((prev) => ({
        ...prev,
        rooms: [
          ...(prev.rooms ?? []),
          { ...src, id: nid, name: `${src.name} 副本`, x: src.x + 2, y: src.y + 2 },
        ],
      }));
      setSelection({ type: 'room', id: nid });
    }
  }, [model.beams, model.columns, model.rooms, model.slabVoids, model.stairs, model.walls, selection]);

  const handleDeleteSelected = useCallback(() => {
    if (!selection) return;
    if (selection.type === 'wall') {
      updateModel((prev) => ({
        ...prev,
        walls: prev.walls.filter((w) => w.id !== selection.id),
        openings: (prev.openings ?? []).filter((o) => o.wallId !== selection.id),
      }));
    } else if (selection.type === 'opening') {
      updateModel((prev) => ({
        ...prev,
        openings: (prev.openings ?? []).filter((o) => o.id !== selection.id),
      }));
    } else if (selection.type === 'column') {
      updateModel((prev) => ({
        ...prev,
        columns: prev.columns.filter((c) => c.id !== selection.id),
      }));
    } else if (selection.type === 'stair') {
      updateModel((prev) => ({
        ...prev,
        stairs: prev.stairs.filter((s) => s.id !== selection.id),
      }));
    } else if (selection.type === 'beam') {
      updateModel((prev) => ({
        ...prev,
        beams: (prev.beams ?? []).filter((b) => b.id !== selection.id),
      }));
    } else if (selection.type === 'slab-void') {
      updateModel((prev) => ({
        ...prev,
        slabVoids: (prev.slabVoids ?? []).filter((sv) => sv.id !== selection.id),
      }));
    } else if (selection.type === 'room') {
      updateModel((prev) => ({
        ...prev,
        rooms: (prev.rooms ?? []).filter((r) => r.id !== selection.id),
      }));
    } else if (selection.type === 'axis') {
      updateModel((prev) => ({
        ...prev,
        axes: prev.axes.filter((a) => a.id !== selection.id),
      }));
    }
    setSelection(null);
  }, [selection]);

  const handleRotateSelected = useCallback(
    (deltaDeg: number) => {
      if (!selection) return;
      if (selection.type === 'column') {
        updateModel((prev) => ({
          ...prev,
          columns: prev.columns.map((c) =>
            c.id === selection.id ? { ...c, rotDeg: (c.rotDeg + deltaDeg + 360) % 360 } : c,
          ),
        }));
      } else if (selection.type === 'stair') {
        updateModel((prev) => ({
          ...prev,
          stairs: prev.stairs.map((s) =>
            s.id === selection.id ? { ...s, rotDeg: (s.rotDeg + deltaDeg + 360) % 360 } : s,
          ),
        }));
      } else if (selection.type === 'slab-void') {
        updateModel((prev) => ({
          ...prev,
          slabVoids: (prev.slabVoids ?? []).map((sv) =>
            sv.id === selection.id ? { ...sv, rotDeg: (sv.rotDeg + deltaDeg + 360) % 360 } : sv,
          ),
        }));
      }
    },
    [selection],
  );

  const exportStem = `project-${project?.id ?? 'plan'}-${currentLevel.label}-cut-${cutZ.toFixed(2)}m`;

  const fullViewBoxStr = `${baseVbX} ${baseVbY} ${baseVbW} ${baseVbH}`;

  const runExportSvg = useCallback(
    (el: SVGSVGElement) => {
      const serialized = serializeLayeredSvg(el, undefined, fullViewBoxStr);
      downloadTextFile(serialized, `${exportStem}-layered.svg`, 'image/svg+xml;charset=utf-8');
      setExportNotice('已导出纯净满幅分层 .SVG（已移除编辑手柄，可直接导入 Illustrator / Figma）');
    },
    [exportStem, fullViewBoxStr],
  );

  const runExport2DPng = useCallback(
    async (el: SVGSVGElement) => {
      setExporting(true);
      try {
        await exportSvgElementToPng(
          el,
          `${exportStem}-2d-hd.png`,
          `${currentLevel.label} 建筑平面图 · GB/T 50104 剖切 +${cutZ.toFixed(2)}m · 墙 ${model.walls.length} / 门窗 ${(model.openings ?? []).length} / 柱 ${model.columns.length} / 梁 ${(model.beams ?? []).length}`,
          fullViewBoxStr,
        );
        setExportNotice('已导出 2400×1600 纯净白底 2D 平面高清图（PNG）');
      } catch (e) {
        setExportNotice(e instanceof Error ? e.message : '2D 高清图导出失败');
      } finally {
        setExporting(false);
      }
    },
    [currentLevel.label, cutZ, exportStem, fullViewBoxStr, model.beams, model.columns.length, model.openings, model.walls.length],
  );

  const runExportGlb = useCallback(
    async (handle: FloorPlan3DHandle) => {
      setExporting(true);
      try {
        await handle.exportGlb(`${exportStem}-grouped.glb`);
        setExportNotice('已导出分组 3D .GLB（含 00_Slabs ~ 06_SlabVoids 独立分层）');
      } catch (e) {
        setExportNotice(e instanceof Error ? e.message : '3D .GLB 导出失败');
      } finally {
        setExporting(false);
      }
    },
    [exportStem],
  );

  const runExportObj = useCallback(
    (handle: FloorPlan3DHandle) => {
      try {
        handle.exportObj(`${exportStem}-grouped.obj`);
        setExportNotice('已导出分组 3D .OBJ + .MTL 材质库（Rhino / Blender / SketchUp 打开即带分组与材质）');
      } catch (e) {
        setExportNotice(e instanceof Error ? e.message : '3D .OBJ 导出失败');
      }
    },
    [exportStem],
  );

  const runExport3DPng = useCallback(
    async (handle: FloorPlan3DHandle) => {
      setExporting(true);
      try {
        await handle.capturePng(`${exportStem}-3d-render.png`);
        setExportNotice('已导出当前视角 3D 渲染图（PNG）');
      } catch (e) {
        setExportNotice(e instanceof Error ? e.message : '3D 渲染图导出失败');
      } finally {
        setExporting(false);
      }
    },
    [exportStem],
  );

  const handleExportSvg = () => {
    const el = svgRef.current;
    if (!el) {
      pendingExportRef.current = 'svg';
      setViewMode('split');
      setExportNotice('正在展开 2D 平面视口并自动导出分层 .SVG…');
      return;
    }
    runExportSvg(el);
  };

  const handleExportDxf = () => {
    const dxf = buildGroupedFloorPlanDxf(latestMassing, model, levels, currentFloor);
    downloadTextFile(dxf, `${exportStem}-cad-layers.dxf`, 'application/dxf;charset=utf-8');
    setExportNotice('已导出分图层 AutoCAD .DXF（含 A-GRID / A-WALL-CUT / A-DOOR / A-WIND / A-COLS / A-BEAM / A-VOID / A-STAIR）');
  };

  const handleExportAllFloorsDxf = () => {
    const dxf = buildMultiFloorSheetDxf(latestMassing, model, levels, project?.name);
    downloadTextFile(
      dxf,
      `project-${project?.id ?? 'plan'}-all-floors-cad.dxf`,
      'application/dxf;charset=utf-8',
    );
    setExportNotice(`已导出整栋 ${levels.length} 层合图 AutoCAD .DXF（含标准图框、指北针与楼层标题栏）`);
  };

  const handleExport2DPng = async () => {
    const el = svgRef.current;
    if (!el) {
      pendingExportRef.current = '2d-png';
      setViewMode('split');
      setExportNotice('正在展开 2D 平面视口并自动导出 2D 高清图…');
      return;
    }
    await runExport2DPng(el);
  };

  const handleExportGlb = async () => {
    const handle = viewer3DRef.current;
    if (!handle) {
      pendingExportRef.current = 'glb';
      setViewMode('split');
      setExportNotice('正在展开 3D 视口并自动导出分组 .GLB…');
      return;
    }
    await runExportGlb(handle);
  };

  const handleExportObj = () => {
    const handle = viewer3DRef.current;
    if (!handle) {
      pendingExportRef.current = 'obj';
      setViewMode('split');
      setExportNotice('正在展开 3D 视口并自动导出分组 .OBJ + .MTL…');
      return;
    }
    runExportObj(handle);
  };

  const handleExport3DPng = async () => {
    const handle = viewer3DRef.current;
    if (!handle) {
      pendingExportRef.current = '3d-png';
      setViewMode('split');
      setExportNotice('正在展开 3D 视口并自动导出 3D 渲染图…');
      return;
    }
    await runExport3DPng(handle);
  };

  const handle3DReady = useCallback(() => {
    const handle = viewer3DRef.current;
    const pending = pendingExportRef.current;
    if (!handle || !pending) return;
    if (pending === 'glb') {
      pendingExportRef.current = null;
      void runExportGlb(handle);
    } else if (pending === 'obj') {
      pendingExportRef.current = null;
      runExportObj(handle);
    } else if (pending === '3d-png') {
      pendingExportRef.current = null;
      void runExport3DPng(handle);
    }
  }, [runExport3DPng, runExportGlb, runExportObj]);

  useEffect(() => {
    if (viewMode === '3d') return;
    const el = svgRef.current;
    const pending = pendingExportRef.current;
    if (!el || !pending) return;
    if (pending === 'svg') {
      pendingExportRef.current = null;
      runExportSvg(el);
    } else if (pending === '2d-png') {
      pendingExportRef.current = null;
      void runExport2DPng(el);
    }
  }, [viewMode, runExportSvg, runExport2DPng]);

  const handleSave = async () => {
    if (!onSaveFloorPlan) return;
    try {
      await onSaveFloorPlan(model);
      setDirty(false);
    } catch (e) {
      setExportNotice(e instanceof Error ? `保存失败：${e.message}` : '保存失败，请重试');
    }
  };

  const shortcutRef = useRef({
    handleUndo,
    handleRedo,
    handleSave,
    handleDeleteSelected,
    handleDuplicateSelected,
    handleRotateSelected,
    dirty,
    saving,
    hasSave: Boolean(onSaveFloorPlan),
  });
  shortcutRef.current = {
    handleUndo,
    handleRedo,
    handleSave,
    handleDeleteSelected,
    handleDuplicateSelected,
    handleRotateSelected,
    dirty,
    saving,
    hasSave: Boolean(onSaveFloorPlan),
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        Boolean(target) &&
        (target!.tagName === 'INPUT' ||
          target!.tagName === 'TEXTAREA' ||
          target!.tagName === 'SELECT' ||
          target!.isContentEditable);

      const isMod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (isMod) {
        if (key === 's') {
          const { hasSave, dirty: isDirty, saving: isSaving, handleSave: saveFn } = shortcutRef.current;
          if (hasSave && isDirty && !isSaving) {
            e.preventDefault();
            void saveFn();
          }
          return;
        }
        if (isEditable) return;
        if (key === 'd') {
          e.preventDefault();
          shortcutRef.current.handleDuplicateSelected();
        } else if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          shortcutRef.current.handleUndo();
        } else if ((key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.metaKey)) {
          e.preventDefault();
          shortcutRef.current.handleRedo();
        }
        return;
      }

      if (isEditable) return;
      if (e.key === 'Escape') {
        if (openMenuRef.current !== 'none') {
          setOpenMenu('none');
          return;
        }
        setLineDraft(null);
        setMeasureDraft(null);
        setSelection(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        shortcutRef.current.handleDeleteSelected();
      } else if (key === 'r') {
        shortcutRef.current.handleRotateSelected(e.shiftKey ? 90 : 15);
      } else if (key === 'v') {
        setTool('select');
        setLineDraft(null);
      } else if (key === 'w') {
        setTool('wall');
        setLineDraft(null);
      } else if (key === 'o') {
        setTool('opening');
        setLineDraft(null);
      } else if (key === 'c') {
        setTool('column');
        setLineDraft(null);
      } else if (key === 'b') {
        setTool('beam');
        setLineDraft(null);
      } else if (key === 'm') {
        setTool('measure');
        setLineDraft(null);
      } else if (key === '0') {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openings = model.openings ?? [];
  const beams = model.beams ?? [];
  const slabVoids = model.slabVoids ?? [];
  const rooms = model.rooms ?? [];

  const selectedWall =
    selection?.type === 'wall' ? model.walls.find((w) => w.id === selection.id) ?? null : null;
  const selectedOpening =
    selection?.type === 'opening' ? openings.find((o) => o.id === selection.id) ?? null : null;
  const selectedColumn =
    selection?.type === 'column' ? model.columns.find((c) => c.id === selection.id) ?? null : null;
  const selectedStair =
    selection?.type === 'stair' ? model.stairs.find((s) => s.id === selection.id) ?? null : null;
  const selectedBeam =
    selection?.type === 'beam' ? beams.find((b) => b.id === selection.id) ?? null : null;
  const selectedSlabVoid =
    selection?.type === 'slab-void' ? slabVoids.find((sv) => sv.id === selection.id) ?? null : null;
  const selectedRoom =
    selection?.type === 'room' ? rooms.find((r) => r.id === selection.id) ?? null : null;
  const selectedAxis =
    selection?.type === 'axis' ? model.axes.find((a) => a.id === selection.id) ?? null : null;

  const visibleColumns = model.columns.filter(
    (c) => currentFloor >= c.startFloor && currentFloor <= c.endFloor,
  );
  const visibleBeams = beams.filter((b) => evaluateBeamVisible(b, currentFloor));
  const visibleSlabVoids = slabVoids.filter((sv) => evaluateSlabVoidVisible(sv, currentFloor));
  const visibleRooms = rooms.filter((r) => evaluateRoomVisible(r, currentFloor));

  const floorStats = useMemo(
    () => computeFloorPlanStats(model, currentFloor, levels),
    [model, currentFloor, levels],
  );

  const wallById = useMemo(() => new Map(model.walls.map((w) => [w.id, w])), [model.walls]);

  const toggleTool = (next: ToolMode) => {
    setTool(next);
    setLineDraft(null);
    setHoveredBayId(null);
    setOpeningPreview(null);
    setOpenMenu('none');
  };

  const toggleLayer2D = (key: keyof Layers2DVisibility) =>
    setLayers2D((prev) => ({ ...prev, [key]: !prev[key] }));
  const toggleLayer3D = (key: keyof Layer3DVisibility) =>
    setLayers3D((prev) => ({ ...prev, [key]: !prev[key] }));

  const compactInputClass =
    'num h-6 w-12 rounded border border-line-strong bg-surface px-1.5 text-[11px] text-ink outline-none focus:border-accent';
  const compactSelectClass =
    'h-6 rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] leading-normal text-ink outline-none focus:border-accent';

  const toolRailGroups: { key: ToolMode; label: string; shortcut: string; icon: ReactNode }[][] = [
    [
      { key: 'select', label: '选择 / 拖拽', shortcut: 'V', icon: <ToolIconSelect size={16} /> },
      { key: 'measure', label: '测距', shortcut: 'M', icon: <ToolIconMeasure size={16} /> },
    ],
    [
      { key: 'wall', label: '画墙笔刷', shortcut: 'W', icon: <ToolIconWall size={16} /> },
      { key: 'opening', label: '放门窗', shortcut: 'O', icon: <ToolIconOpening size={16} /> },
      { key: 'column', label: '放柱', shortcut: 'C', icon: <ToolIconColumn size={16} /> },
      { key: 'beam', label: '画梁', shortcut: 'B', icon: <ToolIconBeam size={16} /> },
    ],
    [
      { key: 'slab-void', label: '楼板开洞 / 挑空', shortcut: '', icon: <ToolIconVoid size={16} /> },
      { key: 'stair', label: '放楼梯间', shortcut: '', icon: <ToolIconStair size={16} /> },
      { key: 'room', label: '房间标注', shortcut: '', icon: <ToolIconRoom size={16} /> },
    ],
  ];

  const studioPrimary = (
    <section
      ref={studioRef}
      data-pane-role="primary"
      className="flex min-w-0 flex-col rounded-xl border border-line bg-surface shadow-card"
    >
      <FloorPlanTopBar
        levels={levels}
        model={model}
        currentFloor={currentFloor}
        currentLevel={currentLevel}
        maxFloor={maxFloor}
        gridX={gridX}
        gridY={gridY}
        showLevelEditor={showLevelEditor}
        setShowLevelEditor={setShowLevelEditor}
        openMenu={openMenu}
        setOpenMenu={setOpenMenu}
        viewMode={viewMode}
        setViewMode={setViewMode}
        canUndo={canUndo}
        canRedo={canRedo}
        exporting={exporting}
        saving={saving}
        dirty={dirty}
        hasSaveHandler={Boolean(onSaveFloorPlan)}
        compactInputClass={compactInputClass}
        setCurrentFloor={setCurrentFloor}
        updateModel={updateModel}
        updateCustomLevels={updateCustomLevels}
        handleUndo={handleUndo}
        handleRedo={handleRedo}
        handleSave={handleSave}
        handleGenerateFullShell={handleGenerateFullShell}
        handleGenerateExteriorWalls={handleGenerateExteriorWalls}
        handleGenerateColumnBeams={handleGenerateColumnBeams}
        handleCopyFloorToUpper={handleCopyFloorToUpper}
        handleSyncAxesFromGrid={handleSyncAxesFromGrid}
        handleClearCurrentFloor={handleClearCurrentFloor}
        handleExportDxf={handleExportDxf}
        handleExportAllFloorsDxf={handleExportAllFloorsDxf}
        handleExportSvg={handleExportSvg}
        handleExport2DPng={handleExport2DPng}
        handleExportGlb={handleExportGlb}
        handleExportObj={handleExportObj}
        handleExport3DPng={handleExport3DPng}
      />

      {/* 2. 主体工作区：左 48px 竖向绘图工具轨 + 中央 2D/3D 双视口 */}
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-b-xl">
        {/* 左 48px 竖向绘图工具轨 */}
        <nav
          aria-label="绘图工具"
          className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-line bg-surface py-2"
        >
          {toolRailGroups.map((group, gi) => (
            <div key={gi} className="flex flex-col items-center gap-1">
              {gi > 0 ? <div className="my-1 h-px w-6 bg-line" /> : null}
              {group.map((item) => {
                const active = tool === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-label={item.label}
                    aria-pressed={active}
                    title={item.shortcut ? `${item.label} (${item.shortcut})` : item.label}
                    onClick={() => toggleTool(item.key)}
                    className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                      active
                        ? 'bg-accent text-surface shadow-card'
                        : 'text-muted hover:bg-surface-2 hover:text-ink'
                    }`}
                  >
                    {item.icon}
                  </button>
                );
              })}
            </div>
          ))}

          {/* 底部吸附精度切换 */}
          <div data-studio-popover="true" className="relative mt-auto w-full border-t border-line pt-2 flex justify-center">
            <button
              type="button"
              aria-label={`吸附精度 ${snapStep === 0 ? '自由' : `${snapStep}m`}`}
              aria-expanded={openMenu === 'snap'}
              onClick={() => setOpenMenu((m) => (m === 'snap' ? 'none' : 'snap'))}
              title="切换网格吸附精度"
              className="flex h-9 w-9 flex-col items-center justify-center rounded-lg border border-line bg-surface-2 text-[9px] font-medium leading-tight text-ink hover:border-line-strong"
            >
              <IconSnap size={11} className="text-muted" />
              <span className="num">{snapStep === 0 ? '自由' : `${snapStep}`}</span>
            </button>
            {openMenu === 'snap' ? (
              <div className="absolute bottom-0 left-[calc(100%+8px)] z-30 w-28 rounded-xl border border-line bg-surface p-1.5 shadow-float">
                <div className="px-2 py-0.5 text-[10px] font-semibold text-faint">吸附精度</div>
                {([0.1, 0.25, 0.5, 0] as SnapStepOption[]).map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => {
                      setSnapStep(step);
                      setOpenMenu('none');
                    }}
                    className={`num flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[11px] ${
                      snapStep === step
                        ? 'bg-accent font-semibold text-surface'
                        : 'text-ink hover:bg-surface-2'
                    }`}
                  >
                    <span>{step === 0 ? '自由' : `${step}m`}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </nav>

        {/* 中央上下文参数条 + 2D/3D 双视口 */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* 34px 上下文工具子参数条 */}
          <div className="flex min-h-[34px] flex-wrap items-center justify-between gap-2 border-b border-line bg-surface/95 px-3 py-1 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              {tool === 'wall' ? (
                <>
                  <div className="flex items-center overflow-hidden rounded-md border border-line bg-surface-2 p-0.5">
                    {(
                      [
                        ['bay', '柱间点放'],
                        ['free', '自由画墙'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={wallDrawMode === m}
                        onClick={() => {
                          setWallDrawMode(m);
                          setLineDraft(null);
                          setHoveredBayId(null);
                        }}
                        className={`rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                          wallDrawMode === m
                            ? 'bg-accent text-surface'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <select
                    aria-label="笔刷墙体类型"
                    value={brushWallKind}
                    onChange={(e) => {
                      const k = e.target.value as WallKind;
                      setBrushWallKind(k);
                      setBrushWallThickness(WALL_KIND_META[k].defaultThicknessMm);
                      if (k === 'dwarf') setBrushWallHeight('1.1');
                    }}
                    className={compactSelectClass}
                  >
                    {(Object.keys(WALL_KIND_META) as WallKind[]).map((k) => (
                      <option key={k} value={k}>
                        {WALL_KIND_META[k].label}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1 text-muted">
                    厚
                    <select
                      aria-label="笔刷墙厚"
                      value={brushWallThickness}
                      onChange={(e) => setBrushWallThickness(Number(e.target.value))}
                      className={`num ${compactSelectClass}`}
                    >
                      {[120, 150, 180, 200, 240, 300, 350].map((t) => (
                        <option key={t} value={t}>
                          {t}mm
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1 text-muted">
                    墙高
                    <input
                      aria-label="笔刷墙高"
                      type="number"
                      min={0.3}
                      max={30}
                      step={0.1}
                      value={brushWallHeight}
                      onChange={(e) => setBrushWallHeight(e.target.value)}
                      className={compactInputClass}
                    />
                    m
                  </label>
                  {wallDrawMode === 'bay' ? (
                    <button
                      type="button"
                      onClick={handleSyncAxesFromGrid}
                      title="按上游体块轮廓自动补全角柱与边柱"
                      className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-accent-soft"
                    >
                      补全柱网
                    </button>
                  ) : null}
                  {wallDrawMode === 'bay' ? (
                    <span className="hidden text-faint 2xl:inline">
                      {columnBays.length === 0
                        ? '当前层柱网不足，请先点「补全柱网」'
                        : '点两柱间虚线跨放墙/移除'}
                    </span>
                  ) : null}
                </>
              ) : null}

              {tool === 'beam' ? (
                <>
                  <select
                    aria-label="笔刷梁类型"
                    value={brushBeamKind}
                    onChange={(e) => {
                      const k = e.target.value as BeamKind;
                      setBrushBeamKind(k);
                      setBrushBeamWidth(BEAM_KIND_META[k].defaultWidthMm);
                      setBrushBeamDepth(BEAM_KIND_META[k].defaultDepthMm);
                    }}
                    className={compactSelectClass}
                  >
                    {(Object.keys(BEAM_KIND_META) as BeamKind[]).map((k) => (
                      <option key={k} value={k}>
                        {BEAM_KIND_META[k].label}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1 text-muted">
                    宽
                    <input
                      aria-label="笔刷梁宽"
                      type="number"
                      min={150}
                      max={1000}
                      step={50}
                      value={brushBeamWidth}
                      onChange={(e) => setBrushBeamWidth(Math.max(150, Number(e.target.value) || 300))}
                      className={compactInputClass}
                    />
                    mm
                  </label>
                  <label className="flex items-center gap-1 text-muted">
                    高
                    <input
                      aria-label="笔刷梁高"
                      type="number"
                      min={200}
                      max={1800}
                      step={50}
                      value={brushBeamDepth}
                      onChange={(e) => setBrushBeamDepth(Math.max(200, Number(e.target.value) || 600))}
                      className={compactInputClass}
                    />
                    mm
                  </label>
                </>
              ) : null}

              {tool === 'opening' ? (
                <>
                  <span className="text-muted">门窗：</span>
                  {(Object.keys(OPENING_KIND_META) as OpeningKind[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setPlaceOpeningKind(k)}
                      className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                        placeOpeningKind === k
                          ? 'bg-accent font-medium text-surface'
                          : 'bg-surface-2 text-muted hover:text-ink'
                      }`}
                    >
                      {OPENING_KIND_META[k].label}
                    </button>
                  ))}
                  <span className="hidden text-faint xl:inline">点墙跨即在跨中生成/移除（自动避柱）</span>
                </>
              ) : null}

              {tool === 'column' ? (
                <>
                  <span className="text-muted">柱型：</span>
                  {(Object.keys(COLUMN_SHAPE_META) as ColumnShape[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setPlaceColShape(s)}
                      className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                        placeColShape === s
                          ? 'bg-accent font-medium text-surface'
                          : 'bg-surface-2 text-muted hover:text-ink'
                      }`}
                    >
                      {COLUMN_SHAPE_META[s].label}
                    </button>
                  ))}
                </>
              ) : null}

              {tool === 'slab-void' ? (
                <span className="text-muted">点击画布放置楼板洞口 / 中庭挑空</span>
              ) : null}
              {tool === 'stair' ? (
                <>
                  <select
                    aria-label="笔刷楼梯形式"
                    value={placeStairKind}
                    onChange={(e) => {
                      const nextKind = e.target.value as StairKind;
                      setPlaceStairKind(nextKind);
                      if (nextKind === 'spiral') {
                        setPlaceStairWidth(3.2);
                        setPlaceStairDepth(3.2);
                      } else if (nextKind === 'curved') {
                        setPlaceStairWidth(4.8);
                        setPlaceStairDepth(4.8);
                      }
                    }}
                    className={compactSelectClass}
                  >
                    {(Object.keys(STAIR_KIND_META) as StairKind[]).map((k) => (
                      <option key={k} value={k}>
                        {STAIR_KIND_META[k].label}
                      </option>
                    ))}
                  </select>
                  {(
                    [
                      ['double-flight', '双跑'],
                      ['scissor', '剪刀'],
                      ['spiral', '旋转'],
                      ['curved', '弧形'],
                    ] as [StairKind, string][]
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setPlaceStairKind(k);
                        if (k === 'spiral') {
                          setPlaceStairWidth(3.2);
                          setPlaceStairDepth(3.2);
                        } else if (k === 'curved') {
                          setPlaceStairWidth(4.8);
                          setPlaceStairDepth(4.8);
                        }
                      }}
                      className={`rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${
                        placeStairKind === k
                          ? 'bg-accent font-medium text-surface'
                          : 'bg-surface-2 text-muted hover:text-ink'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                  <label className="flex items-center gap-1 text-muted">
                    {placeStairKind === 'spiral' || placeStairKind === 'curved' ? '直径' : '宽'}
                    <input
                      aria-label="笔刷楼梯宽"
                      type="number"
                      min={1.2}
                      max={16}
                      step={0.1}
                      value={placeStairWidth}
                      onChange={(e) => {
                        const v = Math.max(1.2, Math.min(16, Number(e.target.value) || 3.6));
                        setPlaceStairWidth(v);
                        if (placeStairKind === 'spiral' || placeStairKind === 'curved') setPlaceStairDepth(v);
                      }}
                      className={compactInputClass}
                    />
                    m
                  </label>
                  {placeStairKind !== 'spiral' && placeStairKind !== 'curved' ? (
                    <label className="flex items-center gap-1 text-muted">
                      深
                      <input
                        aria-label="笔刷楼梯深"
                        type="number"
                        min={1.5}
                        max={24}
                        step={0.1}
                        value={placeStairDepth}
                        onChange={(e) => setPlaceStairDepth(Math.max(1.5, Math.min(24, Number(e.target.value) || 6.6)))}
                        className={compactInputClass}
                      />
                      m
                    </label>
                  ) : null}
                </>
              ) : null}
              {tool === 'room' ? (
                <span className="text-muted">点击画布放置房间标注（自动计算㎡并导出 A-ROOM）</span>
              ) : null}
              {tool === 'measure' ? (
                <span className="text-muted">点击两点精确量测距离与 ΔX/ΔY，Esc 清除</span>
              ) : null}
              {tool === 'select' ? (
                <span className="flex items-center gap-2 text-muted">
                  <span className="font-medium text-ink">当前：选择</span>
                  {selectedWall ? (
                    <span className="num inline-flex items-center gap-1 font-medium text-ink">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                      已选墙体 · {WALL_KIND_META[selectedWall.kind].label} ({selectedWall.thicknessMm}mm · {wallLengthM(selectedWall)}m)
                    </span>
                  ) : selectedOpening ? (
                    <span className="num inline-flex items-center gap-1 font-medium text-ink">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                      已选门窗 · {OPENING_KIND_META[selectedOpening.kind].label} ({selectedOpening.widthM}×{selectedOpening.heightM}m)
                    </span>
                  ) : selectedColumn ? (
                    <span className="num inline-flex items-center gap-1 font-medium text-ink">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                      已选柱 · {COLUMN_SHAPE_META[selectedColumn.shape].label}
                    </span>
                  ) : selectedBeam ? (
                    <span className="num inline-flex items-center gap-1 font-medium text-ink">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                      已选梁 · {BEAM_KIND_META[selectedBeam.kind].label} ({wallLengthM(selectedBeam)}m)
                    </span>
                  ) : selectedRoom ? (
                    <span className="num inline-flex items-center gap-1 font-medium text-ink">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                      已选房间 · {selectedRoom.name} ({roomAreaSqm(selectedRoom)}㎡)
                    </span>
                  ) : selectedStair ? (
                    <span className="num inline-flex items-center gap-1 font-medium text-ink">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                      已选楼梯 · {selectedStair.label} ({selectedStair.width}×{selectedStair.depth}m)
                    </span>
                  ) : selectedAxis ? (
                    <span className="num inline-flex items-center gap-1.5 font-medium text-ink">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                      已选轴线 · 轴 {selectedAxis.label} ({selectedAxis.orientation === 'vertical' ? 'X' : 'Y'}={selectedAxis.coord}m)
                      <button
                        type="button"
                        aria-pressed={axisLinkStructure}
                        onClick={() => setAxisLinkStructure((v) => !v)}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                          axisLinkStructure
                            ? 'border-accent/40 bg-accent-soft text-ink'
                            : 'border-line bg-surface-2 text-muted'
                        }`}
                      >
                        {axisLinkStructure ? '联动柱墙梁 ✓' : '仅移轴线'}
                      </button>
                    </span>
                  ) : (
                    <span className="text-faint">点击 2D/3D 任意构件联动精编</span>
                  )}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <span className="num hidden text-[10.5px] text-faint sm:inline">
                {currentLevel.label} 建筑平面图（剖切标高 +{cutZ.toFixed(2)} m）
              </span>
              {exportNotice ? (
                <span
                  role="status"
                  className={`inline-flex max-w-[260px] items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
                    exportNotice.startsWith('保存失败') || exportNotice.startsWith('导出失败')
                      ? 'bg-danger-soft text-danger'
                      : 'bg-accent-soft text-ink'
                  }`}
                  title={exportNotice}
                >
                  <span className="truncate">{exportNotice}</span>
                  <button
                    type="button"
                    aria-label="关闭提示"
                    onClick={() => setExportNotice(null)}
                    className="shrink-0 opacity-70 hover:opacity-100"
                  >
                    ×
                  </button>
                </span>
              ) : null}
            </div>
          </div>

          {/* 双视口主体（2D 34px 顶条 + 430px 画布 = 464px，与 3D 视口像素级对齐，1440×960 首屏完整呈现） */}
          <div
            className={`grid min-w-0 flex-1 ${
              viewMode === 'split' ? 'lg:grid-cols-2 lg:divide-x lg:divide-line' : 'grid-cols-1'
            }`}
          >
            {viewMode !== '3d' ? (
              <FloorPlan2DViewport
                latestMassing={latestMassing}
                model={model}
                levels={levels}
                currentFloor={currentFloor}
                currentLevel={currentLevel}
                cutZ={cutZ}
                openMenu={openMenu}
                setOpenMenu={setOpenMenu}
                layers2D={layers2D}
                toggleLayer2D={toggleLayer2D}
                zoom={zoom}
                setZoom={setZoom}
                setPan={setPan}
                vbX={vbX}
                vbY={vbY}
                vbW={vbW}
                vbH={vbH}
                baseVbW={baseVbW}
                margin={margin}
                svgRef={svgRef}
                dragRef={dragRef}
                tool={tool}
                selection={selection}
                selectedWall={selectedWall}
                selectedBeam={selectedBeam}
                selectedStair={selectedStair}
                selectedAxis={selectedAxis}
                hoveredAxisId={hoveredAxisId}
                setHoveredAxisId={setHoveredAxisId}
                axisLinkStructure={axisLinkStructure}
                setSelection={setSelection}
                openings={openings}
                visibleColumns={visibleColumns}
                visibleBeams={visibleBeams}
                visibleSlabVoids={visibleSlabVoids}
                visibleRooms={visibleRooms}
                axisDims={axisDims}
                bounds={bounds}
                wallById={wallById}
                lineDraft={lineDraft}
                measureDraft={measureDraft}
                snapHint={snapHint}
                setSnapHint={setSnapHint}
                wallDrawMode={wallDrawMode}
                columnBays={columnBays}
                hoveredBayId={hoveredBayId}
                setHoveredBayId={setHoveredBayId}
                onToggleBayWall={handleToggleBayWall}
                openingPreview={openingPreview}
                setOpeningPreview={setOpeningPreview}
                clearSpansByWallId={clearSpansByWallId}
                brushWallKind={brushWallKind}
                brushWallThickness={brushWallThickness}
                brushWallHeight={brushWallHeight}
                brushBeamWidth={brushBeamWidth}
                brushBeamDepth={brushBeamDepth}
                cutRatio={cutRatio}
                clientToWorld={clientToWorld}
                clientToWorldRaw={clientToWorldRaw}
                handleWheelZoom={handleWheelZoom}
                handleCanvasPointerDown={handleCanvasPointerDown}
                handleCanvasPointerMove={handleCanvasPointerMove}
                handleCanvasPointerUp={handleCanvasPointerUp}
                resetPointerInteraction={resetPointerInteraction}
              />
            ) : null}

            {viewMode !== '2d' ? (
              <Suspense
                fallback={
                  <div className="flex h-[540px] items-center justify-center bg-surface-2 text-xs text-muted lg:h-[calc(100vh-415px)] lg:min-h-[380px]">
                    正在加载 3D 实时同步视口…
                  </div>
                }
              >
                <LazyFloorPlan3DPreview
                  latestMassing={latestMassing}
                  model={model}
                  levels={levels}
                  currentFloor={currentFloor}
                  selection={selection}
                  onSelect={handle3DSelect}
                  viewerRef={viewer3DRef}
                  onReady={handle3DReady}
                  layers={layers3D}
                  onToggleLayer={toggleLayer3D}
                  heightClassName="h-[540px] lg:h-[calc(100vh-415px)] lg:min-h-[380px]"
                />
              </Suspense>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );

  return (
    <SupportingPaneLayout
      storageKey="deepen-cad-dock"
      supportingTitle="属性与检视坞"
      defaultSupportingWidth={300}
      minSupportingWidth={260}
      maxSupportingWidth={440}
      enableShortcut
      primary={studioPrimary}
      supporting={
        <FloorPlanRightDock
          activeTab={rightTab}
          onTabChange={setRightTab}
          currentFloor={currentFloor}
          stats={floorStats}
          inspectorProps={{
            levels,
            wallById,
            selectedWall,
            selectedOpening,
            selectedColumn,
            selectedBeam,
            selectedSlabVoid,
            selectedStair,
            selectedRoom,
            selectedAxis,
            axes: model.axes,
            axisLinkStructure,
            onToggleAxisLinkStructure: () => setAxisLinkStructure((v) => !v),
            onMoveAxis: handleMoveAxis,
            onAddParallelAxis: handleAddParallelAxis,
            onRelabelAxes: handleRelabelAxes,
            onUpdateModel: (updater) => updateModel(updater),
            onRotateSelected: handleRotateSelected,
            onDuplicateSelected: handleDuplicateSelected,
            onDeleteSelected: handleDeleteSelected,
            onQuickAddOpening: handleQuickAddOpening,
            onSplitWall: handleSplitWall,
            onQuickBuild: handleGenerateFullShell,
            onPickTool: (t) => toggleTool(t),
          }}
          outlineProps={{
            model,
            levels,
            currentFloor,
            stats: floorStats,
            selection,
            onSelect: (sel) => setSelection(sel),
            compact: true,
          }}
          layers2D={layers2D}
          onToggleLayer2D={toggleLayer2D}
          layers3D={layers3D}
          onToggleLayer3D={toggleLayer3D}
          backcheckSummary={backcheckSummary}
        />
      }
    />
  );
}
