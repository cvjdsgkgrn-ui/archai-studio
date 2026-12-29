import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SupportingPaneLayout } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { IconRedo, IconUndo } from '../../../components/Icons.js';
import {
  EXPORT_GROUP_SUMMARY,
  buildGroupedFloorPlanDxf,
  downloadTextFile,
  exportSvgElementToPng,
  serializeLayeredSvg,
} from '../../../lib/floor-plan-export.js';
import {
  BEAM_KIND_META,
  COLUMN_SHAPE_META,
  GB_DEFAULT_CUT_OFFSET_M,
  OPENING_KIND_META,
  ROOM_COLOR_PRESETS,
  WALL_KIND_META,
  buildInitialFloorPlanModel,
  clampOpeningToWall,
  computeAxisDimensions,
  computeCutElevation,
  computeFloorPlanStats,
  computePlanBounds,
  createCenteredOpeningOnWall,
  evaluateBeamVisible,
  evaluateOpeningCutStatus,
  evaluateRoomVisible,
  evaluateSlabVoidVisible,
  evaluateStairFloorMode,
  evaluateWallCutStatus,
  findBestPlanSnap,
  generateAxesAndColumns,
  generateBeamsFromColumns,
  generateExteriorWallsFromMassing,
  generateFullBuildingShell,
  getBlockFloorPolygonWorld,
  isBlockCutAtElevation,
  projectPointOntoWall,
  recomputeLevelElevations,
  resolveFloorLevels,
  roomAreaSqm,
  splitWallAtMidpoint,
  splitWallByCutOpenings,
  wallLengthM,
  type BeamKind,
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
  type WallKind,
} from '../../../lib/floor-plan-model.js';
import type { Massing, Project } from '../../../lib/types.js';
import type { FloorPlan3DHandle } from './FloorPlan3DPreview.js';
import {
  LAYERS_2D_LABELS,
  type Layer3DVisibility,
  type Layers2DVisibility,
} from './floor-plan-layers.js';
import {
  FloorPlanRightDock,
  type BackcheckSummary,
  type RightDockTab,
} from './FloorPlanRightDock.js';
import {
  IconBolt,
  IconChevronDown,
  IconExport,
  IconSave,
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
import {
  renderColumnSymbol,
  renderOpeningSymbol,
  renderStairWalkArrow2D,
  renderWallSegment2D,
} from './floor-plan-symbols.js';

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

type ToolMode = 'select' | 'wall' | 'opening' | 'column' | 'beam' | 'slab-void' | 'stair' | 'room' | 'measure';
type ViewMode = '2d' | 'split' | '3d';
type SnapStepOption = 0 | 0.1 | 0.25 | 0.5;
type OpenMenu = 'none' | 'quick-build' | 'export' | 'layers-2d' | 'snap';

const SNAP_META: Record<PlanSnapKind, { label: string; color: string }> = {
  endpoint: { label: '端点', color: '#2563eb' },
  column: { label: '柱心', color: '#7c3aed' },
  axis: { label: '轴交', color: '#06b6d4' },
  midpoint: { label: '中点', color: '#10b981' },
  'wall-line': { label: '墙线', color: '#d97706' },
};

function snapCoord(val: number, step: number): number {
  if (step <= 0) return Math.round(val * 100) / 100;
  return Math.round(val / step) * step;
}

/** 按 Shift 时将目标点约束到相对起点的 0° / 45° / 90° 方向 */
function constrainAngle45(x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.05) return { x: x2, y: y2 };
  const angle = Math.atan2(dy, dx);
  const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: Math.round((x1 + Math.cos(snappedAngle) * dist) * 100) / 100,
    y: Math.round((y1 + Math.sin(snappedAngle) * dist) * 100) / 100,
  };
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

  const [currentFloor, setCurrentFloor] = useState<number>(1);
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

  // 放门窗 / 放柱预设
  const [placeOpeningKind, setPlaceOpeningKind] = useState<OpeningKind>('door');
  const [placeColShape, setPlaceColShape] = useState<ColumnShape>('square');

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

  const svgRef = useRef<SVGSVGElement | null>(null);
  const panDragRef = useRef<{ startClientX: number; startClientY: number; origPanX: number; origPanY: number } | null>(
    null,
  );
  const dragRef = useRef<{
    type:
      | 'wall'
      | 'wall-p1'
      | 'wall-p2'
      | 'beam'
      | 'beam-p1'
      | 'beam-p2'
      | 'opening'
      | 'column'
      | 'stair'
      | 'slab-void'
      | 'room';
    id: string;
    startX: number;
    startY: number;
    orig: PlanWall | PlanBeam | PlanOpening | PlanColumn | PlanStair | PlanSlabVoid | PlanRoom;
    snapshotPushed: boolean;
  } | null>(null);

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

  const placeOpeningAt = (wx: number, wy: number) => {
    let bestWall: PlanWall | null = null;
    let bestProj: { dist: number; offsetM: number; wallLen: number } | null = null;
    for (const w of model.walls) {
      if (evaluateWallCutStatus(w, currentFloor, model.cutOffsetM, levels) === 'hidden') continue;
      const proj = projectPointOntoWall(wx, wy, w);
      if (proj.wallLen < 0.6) continue;
      if (!bestProj || proj.dist < bestProj.dist) {
        bestWall = w;
        bestProj = proj;
      }
    }
    if (!bestWall || !bestProj || bestProj.dist > 2.5) return;

    const meta = OPENING_KIND_META[placeOpeningKind];
    const opening = clampOpeningToWall(
      {
        id: `op_${Date.now().toString(36)}_${(model.openings ?? []).length + 1}`,
        wallId: bestWall.id,
        kind: placeOpeningKind,
        offsetM: bestProj.offsetM,
        widthM: meta.defaultWidthM,
        heightM: meta.defaultHeightM,
        sillHeightM: meta.defaultSillM,
        swingDir: 1,
      },
      bestWall,
    );
    updateModel((prev) => ({ ...prev, openings: [...(prev.openings ?? []), opening] }));
    setSelection({ type: 'opening', id: opening.id });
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
      placeOpeningAt(pt.x, pt.y);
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
      const stair: PlanStair = {
        id: `stair_${Date.now().toString(36)}_${model.stairs.length + 1}`,
        label: `${model.stairs.length + 1}# 楼梯间`,
        x: pt.x,
        y: pt.y,
        width: 3.6,
        depth: 6.6,
        rotDeg: 0,
        kind: 'double-flight',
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
                  o.wallId === updatedWall.id ? clampOpeningToWall(o, updatedWall) : o,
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
      const nextOp = clampOpeningToWall({ ...orig, offsetM: snappedOffset }, hostWall);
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
        (prev) => ({
          ...prev,
          columns: prev.columns.map((c) =>
            c.id === drag.id
              ? { ...c, x: snapCoord(orig.x + dx, snapStep), y: snapCoord(orig.y + dy, snapStep) }
              : c,
          ),
        }),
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
    const created = createCenteredOpeningOnWall(wall, model.openings ?? [], kind);
    if (!created) {
      setExportNotice('该墙段剩余净宽不足，无法自动插入门窗');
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
    );
    if (created.length === 0) {
      setExportNotice('当前楼层没有可用的上游体块轮廓');
      return;
    }
    updateModel((prev) => ({ ...prev, walls: [...prev.walls, ...created] }));
    setExportNotice(`已按 ${currentLevel.label} 体块轮廓生成 ${created.length} 段外围承重墙`);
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

  const handleDuplicateSelected = useCallback(() => {
    if (!selection) return;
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
      {/* 1. 单行 44px 经典 CAD 工作台顶栏（楼层 · 剖切 | 视图 · 快速建模 · 撤销/重做 · 导出 · 保存） */}
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-line bg-rail px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-0.5 rounded-lg border border-line bg-surface-2 p-0.5 text-[11px]">
            {levels.map((lv) => (
              <button
                key={lv.floor}
                type="button"
                onClick={() => setCurrentFloor(lv.floor)}
                className={`rounded-md px-2 py-1 font-medium transition-colors ${
                  currentFloor === lv.floor
                    ? 'bg-accent text-surface shadow-card'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {lv.label}
                <span className="num ml-0.5 hidden opacity-75 sm:inline">
                  ({lv.elev === 0 ? '±0.00' : `+${lv.elev.toFixed(1)}`})
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowLevelEditor((v) => !v)}
              className={`rounded-md px-1.5 py-1 text-[10.5px] font-medium transition-colors ${
                showLevelEditor || model.customLevels
                  ? 'bg-accent-soft text-ink'
                  : 'text-muted hover:text-ink'
              }`}
              title="自定义楼层标高与加减层数"
            >
              自定义标高{model.customLevels ? ' ✓' : ''}
            </button>
          </div>

          <span className="hidden h-4 w-px bg-line md:inline-block" />

          <div
            className="flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2 py-1 text-[11px]"
            title="GB/T 50104 建筑制图标准规定平面图为沿窗台之上水平剖切向下投影，默认取本层楼面 +1.20m"
          >
            <span className="text-muted">剖切</span>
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
              className={compactInputClass}
            />
            <span className="text-faint">m</span>
            <span className="mx-0.5 text-line">|</span>
            {[1.2, 1.5, 1.8].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => updateModel((prev) => ({ ...prev, cutOffsetM: preset }))}
                className={`rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${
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

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-lg border border-line bg-surface-2 p-0.5 text-[11px]">
            {(
              [
                ['2d', '2D 平面'],
                ['split', '2D + 3D 同步'],
                ['3d', '3D 预览'],
              ] as [ViewMode, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setViewMode(k)}
                className={`rounded-md px-2 py-1 font-medium transition-colors ${
                  viewMode === k ? 'bg-accent text-surface shadow-card' : 'text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="hidden h-4 w-px bg-line md:inline-block" />

          {/* 快速建模下拉菜单 */}
          <div data-studio-popover="true" className="relative">
            <Button
              size="sm"
              variant="secondary"
              aria-expanded={openMenu === 'quick-build'}
              onClick={() => setOpenMenu((m) => (m === 'quick-build' ? 'none' : 'quick-build'))}
              icon={<IconBolt size={13} />}
            >
              快速建模
              <IconChevronDown size={12} className="text-muted" />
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
                  <span className="text-[10px] text-muted">全楼</span>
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
                  <span className="text-[10px] text-faint">{currentLevel.label}</span>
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
              className="flex h-8 w-8 items-center justify-center border-r border-line text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconUndo size={13} />
            </button>
            <button
              type="button"
              aria-label="重做"
              disabled={!canRedo}
              onClick={handleRedo}
              title="重做 (⌘⇧Z / Ctrl+Y)"
              className="flex h-8 w-8 items-center justify-center text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconRedo size={13} />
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
              icon={<IconExport size={13} />}
            >
              {exporting ? '导出中…' : '导出'}
              <IconChevronDown size={12} className="text-muted" />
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

          {onSaveFloorPlan ? (
            <Button
              size="sm"
              variant="primary"
              disabled={saving || !dirty}
              onClick={() => void handleSave()}
              title="保存平面构件 (⌘S / Ctrl+S)"
              icon={<IconSave size={13} />}
            >
              {saving ? '保存中…' : dirty ? '保存平面构件' : '已保存'}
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
                <span className="text-muted">点击画布放置楼梯间（默认 1F → {maxFloor}F）</span>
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
              <div className="relative flex h-[464px] min-w-0 flex-col bg-white">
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
                  }}
                  className={`h-[430px] w-full flex-1 select-none touch-none ${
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

              {/* GB/T 50104 建筑轴线与轴号圆圈 */}
              <g id="02_Axes_轴网" style={{ display: layers2D.axes ? undefined : 'none' }}>
                {model.axes.map((axis) => {
                  const bubbleR = Math.max(0.85, Math.min(1.4, baseVbW * 0.02));
                  if (axis.orientation === 'vertical') {
                    const yTop = bounds.minY - margin * 0.42;
                    const yBot = bounds.maxY + margin * 0.42;
                    return (
                      <g key={axis.id}>
                        <line
                          x1={axis.coord}
                          y1={yTop + bubbleR}
                          x2={axis.coord}
                          y2={yBot - bubbleR}
                          stroke="#ef4444"
                          strokeOpacity="0.45"
                          strokeWidth="0.06"
                          strokeDasharray="1.2 0.35 0.18 0.35"
                        />
                        <circle
                          cx={axis.coord}
                          cy={yTop}
                          r={bubbleR}
                          fill="#ffffff"
                          stroke="#ef4444"
                          strokeWidth="0.08"
                        />
                        <text
                          x={axis.coord}
                          y={yTop + bubbleR * 0.34}
                          textAnchor="middle"
                          fontSize={bubbleR * 1.05}
                          fill="#dc2626"
                          fontWeight="600"
                        >
                          {axis.label}
                        </text>
                      </g>
                    );
                  }
                  const xLeft = bounds.minX - margin * 0.42;
                  const xRight = bounds.maxX + margin * 0.42;
                  return (
                    <g key={axis.id}>
                      <line
                        x1={xLeft + bubbleR}
                        y1={axis.coord}
                        x2={xRight - bubbleR}
                        y2={axis.coord}
                        stroke="#ef4444"
                        strokeOpacity="0.45"
                        strokeWidth="0.06"
                        strokeDasharray="1.2 0.35 0.18 0.35"
                      />
                      <circle
                        cx={xLeft}
                        cy={axis.coord}
                        r={bubbleR}
                        fill="#ffffff"
                        stroke="#ef4444"
                        strokeWidth="0.08"
                      />
                      <text
                        x={xLeft}
                        y={axis.coord + bubbleR * 0.34}
                        textAnchor="middle"
                        fontSize={bubbleR * 1.05}
                        fill="#dc2626"
                        fontWeight="600"
                      >
                        {axis.label}
                      </text>
                    </g>
                  );
                })}
              </g>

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
                  const treadCount = 8;
                  const halfW = stair.width / 2;
                  const halfD = stair.depth / 2;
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
                      {stair.kind === 'spiral' ? (
                        <>
                          <circle
                            cx={0}
                            cy={0}
                            r={Math.min(halfW, halfD)}
                            fill="#f1f5f9"
                            stroke={isSelected ? '#2563eb' : '#0f172a'}
                            strokeWidth={isSelected ? 0.2 : 0.14}
                          />
                          {Array.from({ length: 12 }).map((_, idx) => {
                            const ang = (idx / 12) * Math.PI * 2;
                            const r = Math.min(halfW, halfD);
                            return (
                              <line
                                key={idx}
                                x1={0}
                                y1={0}
                                x2={Math.cos(ang) * r}
                                y2={Math.sin(ang) * r}
                                stroke="#64748b"
                                strokeWidth={0.05}
                              />
                            );
                          })}
                          <circle cx={0} cy={0} r={0.22} fill="#334155" />
                        </>
                      ) : (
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
                            y1={-halfD + 1.1}
                            x2={0}
                            y2={halfD - 1.1}
                            stroke="#475569"
                            strokeWidth={0.1}
                          />
                          {Array.from({ length: treadCount }).map((_, idx) => {
                            const y = -halfD + 1.2 + ((stair.depth - 2.4) / treadCount) * idx;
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
            ) : null}

            {viewMode !== '2d' ? (
              <Suspense
                fallback={
                  <div className="flex h-[464px] items-center justify-center bg-surface-2 text-xs text-muted">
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
                  heightClassName="h-[464px]"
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
