import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import {
  EXPORT_GROUP_SUMMARY,
  buildGroupedFloorPlanDxf,
  downloadTextFile,
  exportSvgElementToPng,
  serializeLayeredSvg,
} from '../../../lib/floor-plan-export.js';
import {
  COLUMN_SHAPE_META,
  GB_DEFAULT_CUT_OFFSET_M,
  OPENING_KIND_META,
  STAIR_KIND_META,
  WALL_KIND_META,
  buildInitialFloorPlanModel,
  clampOpeningToWall,
  computeCutElevation,
  computePlanBounds,
  deriveFloorLevels,
  evaluateOpeningCutStatus,
  evaluateStairFloorMode,
  evaluateWallCutStatus,
  generateAxesAndColumns,
  isBlockCutAtElevation,
  projectPointOntoWall,
  splitWallByCutOpenings,
  wallLengthM,
  type ColumnShape,
  type FloorPlanModel,
  type OpeningKind,
  type PlanColumn,
  type PlanOpening,
  type PlanStair,
  type PlanWall,
  type StairKind,
  type WallKind,
} from '../../../lib/floor-plan-model.js';
import type { Massing, Project } from '../../../lib/types.js';
import type { FloorPlan3DHandle } from './FloorPlan3DPreview.js';

const LazyFloorPlan3DPreview = lazy(() =>
  import('./FloorPlan3DPreview.js').then((m) => ({ default: m.FloorPlan3DPreview })),
);

export interface FloorPlanStudioProps {
  project: Project | undefined;
  latestMassing: Massing | null;
  gridX: number;
  gridY: number;
  saving?: boolean;
  onSaveFloorPlan?: (model: FloorPlanModel) => void | Promise<void>;
}

type ToolMode = 'select' | 'wall' | 'opening' | 'column' | 'stair';
type ViewMode = '2d' | 'split' | '3d';
type Selection =
  | { type: 'wall'; id: string }
  | { type: 'opening'; id: string }
  | { type: 'column'; id: string }
  | { type: 'stair'; id: string }
  | null;

function snapCoord(val: number, step = 0.5): number {
  return Math.round(val / step) * step;
}

function renderColumnSymbol(col: PlanColumn, isSelected: boolean, cutRatio: number) {
  const w = Math.max(0.45, col.widthMm / 1000);
  const d = Math.max(0.45, col.depthMm / 1000);
  const fill = isSelected ? '#2563eb' : '#0f172a';
  const stroke = isSelected ? '#1d4ed8' : '#0f172a';

  if (col.shape === 'round') {
    const r = Math.max(w, d) / 2;
    return <circle cx={0} cy={0} r={r} fill={fill} stroke={stroke} strokeWidth={0.08} />;
  }

  if (col.shape === 'l-shape') {
    const arm = Math.max(0.22, w * 0.42);
    const pts = [
      `${-w / 2},${-d / 2}`,
      `${w / 2},${-d / 2}`,
      `${w / 2},${-d / 2 + arm}`,
      `${-w / 2 + arm},${-d / 2 + arm}`,
      `${-w / 2 + arm},${d / 2}`,
      `${-w / 2},${d / 2}`,
    ].join(' ');
    return <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={0.08} />;
  }

  if (col.shape === 't-shape') {
    const arm = Math.max(0.22, w * 0.36);
    const pts = [
      `${-w / 2},${-d / 2}`,
      `${w / 2},${-d / 2}`,
      `${w / 2},${-d / 2 + arm}`,
      `${arm / 2},${-d / 2 + arm}`,
      `${arm / 2},${d / 2}`,
      `${-arm / 2},${d / 2}`,
      `${-arm / 2},${-d / 2 + arm}`,
      `${-w / 2},${-d / 2 + arm}`,
    ].join(' ');
    return <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={0.08} />;
  }

  if (col.shape === 'slanted') {
    const dx = Number(col.slantDx ?? 0.9);
    const dy = Number(col.slantDy ?? 0.4);
    const cx = dx * cutRatio;
    const cy = dy * cutRatio;
    return (
      <g>
        <rect
          x={-w / 2}
          y={-d / 2}
          width={w}
          height={d}
          fill="none"
          stroke={stroke}
          strokeWidth={0.08}
          strokeDasharray="0.18 0.12"
        />
        <line x1={0} y1={0} x2={dx} y2={dy} stroke="#d97706" strokeWidth={0.1} />
        <circle cx={dx} cy={dy} r={0.14} fill="#d97706" />
        <rect
          x={cx - w / 2}
          y={cy - d / 2}
          width={w}
          height={d}
          fill={isSelected ? '#2563eb' : '#b45309'}
          stroke={stroke}
          strokeWidth={0.08}
        />
      </g>
    );
  }

  if (col.shape === 'tie') {
    const dx = Number(col.slantDx ?? 1.2);
    const dy = Number(col.slantDy ?? 0);
    return (
      <g>
        <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={fill} stroke={stroke} strokeWidth={0.08} />
        <line
          x1={0}
          y1={0}
          x2={dx}
          y2={dy}
          stroke="#0284c7"
          strokeWidth={0.12}
          strokeDasharray="0.28 0.14"
        />
        <circle cx={dx} cy={dy} r={0.22} fill="#e0f2fe" stroke="#0284c7" strokeWidth={0.1} />
      </g>
    );
  }

  return (
    <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={fill} stroke={stroke} strokeWidth={0.08} />
  );
}

/** 按 GB/T 50104 绘制门窗图例（门开启扇弧线 / 推拉门 / 三线窗 / 高窗虚线） */
function renderOpeningSymbol(
  op: PlanOpening,
  wall: PlanWall,
  status: 'cut' | 'above-cut',
  isSelected: boolean,
) {
  const half = op.widthM / 2;
  const thick = Math.max(0.22, wall.thicknessMm / 1000);
  const stroke = isSelected ? '#2563eb' : status === 'above-cut' ? '#64748b' : '#0f172a';
  const dir = op.swingDir;

  if (status === 'above-cut') {
    return (
      <g>
        <rect
          x={-half}
          y={-thick / 2}
          width={op.widthM}
          height={thick}
          fill="none"
          stroke={stroke}
          strokeWidth={0.08}
          strokeDasharray="0.22 0.14"
        />
        <text x={0} y={-thick / 2 - 0.2} textAnchor="middle" fontSize="0.52" fill="#64748b">
          高窗
        </text>
      </g>
    );
  }

  const meta = OPENING_KIND_META[op.kind];
  if (meta.category === 'window') {
    return (
      <g>
        <rect
          x={-half}
          y={-thick / 2}
          width={op.widthM}
          height={thick}
          fill="#e0f2fe"
          stroke={stroke}
          strokeWidth={0.08}
        />
        <line x1={-half} y1={0} x2={half} y2={0} stroke="#0284c7" strokeWidth={0.09} />
        <line
          x1={-half}
          y1={-thick * 0.24}
          x2={half}
          y2={-thick * 0.24}
          stroke="#0284c7"
          strokeWidth={0.04}
        />
        <line
          x1={-half}
          y1={thick * 0.24}
          x2={half}
          y2={thick * 0.24}
          stroke="#0284c7"
          strokeWidth={0.04}
        />
      </g>
    );
  }

  if (op.kind === 'sliding-door') {
    return (
      <g>
        <rect x={-half} y={-thick / 2} width={op.widthM} height={thick} fill="#ffffff" stroke="none" />
        <line x1={-half} y1={-0.06} x2={0.1} y2={-0.06} stroke={stroke} strokeWidth={0.1} />
        <line x1={-0.1} y1={0.06} x2={half} y2={0.06} stroke={stroke} strokeWidth={0.1} />
      </g>
    );
  }

  if (op.kind === 'double-door') {
    const r = half;
    return (
      <g>
        <rect x={-half} y={-thick / 2} width={op.widthM} height={thick} fill="#ffffff" stroke="none" />
        <line x1={-half} y1={0} x2={-half} y2={dir * r} stroke={stroke} strokeWidth={0.11} />
        <path
          d={`M ${-half} ${dir * r} A ${r} ${r} 0 0 ${dir > 0 ? 0 : 1} 0 0`}
          fill="none"
          stroke={stroke}
          strokeWidth={0.06}
          strokeDasharray="0.18 0.12"
        />
        <line x1={half} y1={0} x2={half} y2={dir * r} stroke={stroke} strokeWidth={0.11} />
        <path
          d={`M ${half} ${dir * r} A ${r} ${r} 0 0 ${dir > 0 ? 1 : 0} 0 0`}
          fill="none"
          stroke={stroke}
          strokeWidth={0.06}
          strokeDasharray="0.18 0.12"
        />
      </g>
    );
  }

  const r = op.widthM;
  return (
    <g>
      <rect x={-half} y={-thick / 2} width={op.widthM} height={thick} fill="#ffffff" stroke="none" />
      <line x1={-half} y1={0} x2={-half} y2={dir * r} stroke={stroke} strokeWidth={0.11} />
      <path
        d={`M ${-half} ${dir * r} A ${r} ${r} 0 0 ${dir > 0 ? 0 : 1} ${half} 0`}
        fill="none"
        stroke={stroke}
        strokeWidth={0.06}
        strokeDasharray="0.18 0.12"
      />
    </g>
  );
}

export function FloorPlanStudio({
  project,
  latestMassing,
  gridX,
  gridY,
  saving = false,
  onSaveFloorPlan,
}: FloorPlanStudioProps) {
  const levels = useMemo(() => deriveFloorLevels(latestMassing), [latestMassing]);
  const maxFloor = levels.length;

  const [model, setModel] = useState<FloorPlanModel>(() =>
    buildInitialFloorPlanModel(project, latestMassing, gridX, gridY),
  );
  const [currentFloor, setCurrentFloor] = useState<number>(1);
  const [tool, setTool] = useState<ToolMode>('select');
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [selection, setSelection] = useState<Selection>(null);
  const [dirty, setDirty] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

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

  // 墙体笔刷参数
  const currentLevel = levels.find((l) => l.floor === currentFloor) ?? levels[0]!;
  const [brushWallKind, setBrushWallKind] = useState<WallKind>('bearing');
  const [brushWallThickness, setBrushWallThickness] = useState<number>(240);
  const [brushWallHeight, setBrushWallHeight] = useState<string>(String(currentLevel.floorHeight));

  // 放门窗 / 放柱预设
  const [placeOpeningKind, setPlaceOpeningKind] = useState<OpeningKind>('door');
  const [placeColShape, setPlaceColShape] = useState<ColumnShape>('square');

  // 画墙交互草稿
  const [wallDraft, setWallDraft] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(
    null,
  );

  useEffect(() => {
    setBrushWallHeight(String(currentLevel.floorHeight));
  }, [currentLevel.floorHeight]);

  useEffect(() => {
    if (currentFloor > maxFloor) setCurrentFloor(maxFloor);
  }, [currentFloor, maxFloor]);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    type: 'wall' | 'column' | 'stair';
    id: string;
    startX: number;
    startY: number;
    orig: PlanWall | PlanColumn | PlanStair;
    snapshotPushed: boolean;
  } | null>(null);

  const bounds = useMemo(() => computePlanBounds(latestMassing, model), [latestMassing, model]);
  const margin = Math.max(4.5, Math.min(8, Math.max(bounds.width, bounds.height) * 0.14));
  const vbX = bounds.minX - margin;
  const vbY = bounds.minY - margin;
  const vbW = bounds.width + margin * 2;
  const vbH = bounds.height + margin * 2;

  const cutZ = computeCutElevation(currentLevel, model.cutOffsetM);
  const cutRatio = Math.min(1, Math.max(0.1, model.cutOffsetM / Math.max(0.5, currentLevel.floorHeight)));

  const pushUndoSnapshot = (snapshot: FloorPlanModel) => {
    const stack = historyRef.current;
    if (stack[stack.length - 1] === snapshot) return;
    historyRef.current = [...stack.slice(-19), snapshot];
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
    redoRef.current = [...redoRef.current.slice(-19), model];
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
    historyRef.current = [...historyRef.current.slice(-19), model];
    setCanUndo(true);
    setCanRedo(redoRef.current.length > 0);
    setModel(next);
    setSelection(null);
    setDirty(true);
  };

  const clientToWorld = (clientX: number, clientY: number) => {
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
    return { x: snapCoord(wx, 0.5), y: snapCoord(wy, 0.5) };
  };

  const commitWall = (x1: number, y1: number, x2: number, y2: number) => {
    if (Math.hypot(x2 - x1, y2 - y1) < 0.4) return;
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

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToWorld(e.clientX, e.clientY);

    if (tool === 'wall') {
      if (!wallDraft) {
        setWallDraft({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
      } else {
        commitWall(wallDraft.x1, wallDraft.y1, pt.x, pt.y);
        setWallDraft(null);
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

    setSelection(null);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToWorld(e.clientX, e.clientY);
    if (tool === 'wall' && wallDraft) {
      setWallDraft((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    const dx = pt.x - drag.startX;
    const dy = pt.y - drag.startY;
    if (dx === 0 && dy === 0) return;

    const shouldRecord = !drag.snapshotPushed;
    if (shouldRecord) drag.snapshotPushed = true;

    if (drag.type === 'wall') {
      const orig = drag.orig as PlanWall;
      updateModel(
        (prev) => ({
          ...prev,
          walls: prev.walls.map((w) =>
            w.id === drag.id
              ? {
                  ...w,
                  x1: snapCoord(orig.x1 + dx, 0.5),
                  y1: snapCoord(orig.y1 + dy, 0.5),
                  x2: snapCoord(orig.x2 + dx, 0.5),
                  y2: snapCoord(orig.y2 + dy, 0.5),
                }
              : w,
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
              ? { ...c, x: snapCoord(orig.x + dx, 0.5), y: snapCoord(orig.y + dy, 0.5) }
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
              ? { ...s, x: snapCoord(orig.x + dx, 0.5), y: snapCoord(orig.y + dy, 0.5) }
              : s,
          ),
        }),
        { recordHistory: shouldRecord },
      );
    }
  };

  const resetPointerInteraction = () => {
    dragRef.current = null;
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'wall' && wallDraft) {
      const pt = clientToWorld(e.clientX, e.clientY);
      if (Math.hypot(pt.x - wallDraft.x1, pt.y - wallDraft.y1) >= 0.5) {
        commitWall(wallDraft.x1, wallDraft.y1, pt.x, pt.y);
        setWallDraft(null);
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

  const exportStem = `project-${project?.id ?? 'plan'}-${currentLevel.label}-cut-${cutZ.toFixed(2)}m`;

  const runExportSvg = useCallback((el: SVGSVGElement) => {
    const serialized = serializeLayeredSvg(el);
    downloadTextFile(serialized, `${exportStem}-layered.svg`, 'image/svg+xml;charset=utf-8');
    setExportNotice('已导出分层 .SVG（可直接导入 Illustrator / Figma 按图层编辑）');
  }, [exportStem]);

  const runExport2DPng = useCallback(async (el: SVGSVGElement) => {
    setExporting(true);
    try {
      await exportSvgElementToPng(
        el,
        `${exportStem}-2d-hd.png`,
        `${currentLevel.label} 建筑平面图 · GB/T 50104 剖切 +${cutZ.toFixed(2)}m · 墙 ${model.walls.length} / 门窗 ${(model.openings ?? []).length} / 柱 ${model.columns.length}`,
      );
      setExportNotice('已导出 2400×1600 白底 2D 平面高清图（PNG）');
    } catch (e) {
      setExportNotice(e instanceof Error ? e.message : '2D 高清图导出失败');
    } finally {
      setExporting(false);
    }
  }, [currentLevel.label, cutZ, exportStem, model.columns.length, model.openings, model.walls.length]);

  const runExportGlb = useCallback(async (handle: FloorPlan3DHandle) => {
    setExporting(true);
    try {
      await handle.exportGlb(`${exportStem}-grouped.glb`);
      setExportNotice('已导出分组 3D .GLB（含 00_Slabs ~ 04_Stairs 独立分层）');
    } catch (e) {
      setExportNotice(e instanceof Error ? e.message : '3D .GLB 导出失败');
    } finally {
      setExporting(false);
    }
  }, [exportStem]);

  const runExportObj = useCallback((handle: FloorPlan3DHandle) => {
    try {
      handle.exportObj(`${exportStem}-grouped.obj`);
      setExportNotice('已导出分组 3D .OBJ + .MTL 材质库（Rhino / Blender / SketchUp 打开即带分组与材质）');
    } catch (e) {
      setExportNotice(e instanceof Error ? e.message : '3D .OBJ 导出失败');
    }
  }, [exportStem]);

  const runExport3DPng = useCallback(async (handle: FloorPlan3DHandle) => {
    setExporting(true);
    try {
      await handle.capturePng(`${exportStem}-3d-render.png`);
      setExportNotice('已导出当前视角 3D 渲染图（PNG）');
    } catch (e) {
      setExportNotice(e instanceof Error ? e.message : '3D 渲染图导出失败');
    } finally {
      setExporting(false);
    }
  }, [exportStem]);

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
    setExportNotice('已导出分图层 AutoCAD .DXF（含 A-GRID / A-WALL-CUT / A-DOOR 门弧 / A-WIND / A-COLS / A-STAIR）');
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

  const shortcutRef = useRef({ handleUndo, handleRedo, handleSave, dirty, saving, hasSave: Boolean(onSaveFloorPlan) });
  shortcutRef.current = { handleUndo, handleRedo, handleSave, dirty, saving, hasSave: Boolean(onSaveFloorPlan) };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      if (!isMod) return;
      const key = e.key.toLowerCase();
      const target = e.target as HTMLElement | null;
      const isEditable =
        Boolean(target) &&
        (target!.tagName === 'INPUT' ||
          target!.tagName === 'TEXTAREA' ||
          target!.tagName === 'SELECT' ||
          target!.isContentEditable);

      if (key === 's') {
        const { hasSave, dirty: isDirty, saving: isSaving, handleSave: saveFn } = shortcutRef.current;
        if (hasSave && isDirty && !isSaving) {
          e.preventDefault();
          void saveFn();
        }
        return;
      }
      if (isEditable) return;
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        shortcutRef.current.handleUndo();
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        shortcutRef.current.handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openings = model.openings ?? [];
  const selectedWall =
    selection?.type === 'wall' ? model.walls.find((w) => w.id === selection.id) ?? null : null;
  const selectedOpening =
    selection?.type === 'opening' ? openings.find((o) => o.id === selection.id) ?? null : null;
  const selectedColumn =
    selection?.type === 'column'
      ? model.columns.find((c) => c.id === selection.id) ?? null
      : null;
  const selectedStair =
    selection?.type === 'stair' ? model.stairs.find((s) => s.id === selection.id) ?? null : null;

  const visibleColumns = model.columns.filter(
    (c) => currentFloor >= c.startFloor && currentFloor <= c.endFloor,
  );

  const wallById = useMemo(() => new Map(model.walls.map((w) => [w.id, w])), [model.walls]);

  return (
    <Pane
      role="primary"
      eyebrow="FLOOR PLAN & 3D SYNC · 建筑平面剖切、参数化构件与三维联动工作台"
      title={`${currentLevel.label} 建筑平面图（剖切标高 +${cutZ.toFixed(2)} m）`}
      note={`GB/T 50104 水平剖切：本层楼面 +${currentLevel.elev.toFixed(2)}m 向上 +${model.cutOffsetM.toFixed(2)}m · 墙 ${model.walls.length} 段 · 门窗 ${openings.length} 处 · 柱 ${visibleColumns.length} 根 · 楼梯间 ${model.stairs.length} 座`}
      actions={
        <>
          <div className="flex items-center rounded-md border border-line bg-surface-2 p-0.5 text-[11px]">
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
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  viewMode === k ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={!canUndo}
            onClick={handleUndo}
            title="撤销 (⌘Z / Ctrl+Z)"
          >
            撤销
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!canRedo}
            onClick={handleRedo}
            title="重做 (⌘⇧Z / Ctrl+Y)"
          >
            重做
          </Button>
          <Button size="sm" variant="secondary" onClick={handleSyncAxesFromGrid}>
            按轴网重置柱网（{gridX}×{gridY}m）
          </Button>
          {onSaveFloorPlan ? (
            <Button
              size="sm"
              variant="primary"
              disabled={saving || !dirty}
              onClick={() => void handleSave()}
              title="保存平面构件 (⌘S / Ctrl+S)"
            >
              {saving ? '保存中…' : dirty ? '保存平面构件' : '已保存'}
            </Button>
          ) : null}
        </>
      }
      bodyClassName="grid gap-3 p-4"
    >
      {/* 1. 楼层切换 + GB/T 50104 水平剖切标高控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/55 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-muted">楼层：</span>
          {levels.map((lv) => (
            <button
              key={lv.floor}
              type="button"
              onClick={() => setCurrentFloor(lv.floor)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                currentFloor === lv.floor
                  ? 'bg-accent text-surface shadow-card'
                  : 'bg-surface text-muted hover:text-ink'
              }`}
            >
              {lv.label}
              <span className="num ml-1 opacity-75">
                ({lv.elev === 0 ? '±0.00' : `+${lv.elev.toFixed(1)}`})
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span
            className="font-medium text-muted"
            title="GB/T 50104 建筑制图标准规定平面图为沿窗台之上水平剖切向下投影，默认取本层楼面 +1.20m"
          >
            GB/T 50104 剖切高度：本层 +
          </span>
          <Input
            aria-label="水平剖切偏移高度"
            type="number"
            min={0.3}
            max={4.0}
            step={0.1}
            value={model.cutOffsetM}
            onChange={(e) => {
              const v = Math.max(0.3, Math.min(4.0, Number(e.target.value) || GB_DEFAULT_CUT_OFFSET_M));
              updateModel((prev) => ({ ...prev, cutOffsetM: Math.round(v * 100) / 100 }));
            }}
            className="num h-7 w-16"
          />
          <span className="text-muted">m</span>
          {[1.2, 1.5, 1.8].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => updateModel((prev) => ({ ...prev, cutOffsetM: preset }))}
              className={`rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${
                Math.abs(model.cutOffsetM - preset) < 0.01
                  ? 'bg-accent-soft font-semibold text-ink'
                  : 'bg-surface text-muted hover:text-ink'
              }`}
            >
              +{preset}m{preset === 1.2 ? '规范' : ''}
            </button>
          ))}
        </div>
      </div>

      {/* 2. 工具栏：选择/拖拽 | 画墙笔刷 | 放门窗 | 放柱 | 放楼梯间 */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center rounded-md border border-line bg-surface-2 p-0.5">
          {(
            [
              { key: 'select', label: '选择 / 拖拽' },
              { key: 'wall', label: '画墙笔刷' },
              { key: 'opening', label: '放门窗' },
              { key: 'column', label: '放柱' },
              { key: 'stair', label: '放楼梯间' },
            ] as { key: ToolMode; label: string }[]
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setTool(item.key);
                setWallDraft(null);
              }}
              className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                tool === item.key
                  ? 'bg-surface text-ink shadow-card'
                  : 'text-muted hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tool === 'wall' ? (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <select
              aria-label="笔刷墙体类型"
              value={brushWallKind}
              onChange={(e) => {
                const k = e.target.value as WallKind;
                setBrushWallKind(k);
                setBrushWallThickness(WALL_KIND_META[k].defaultThicknessMm);
                if (k === 'dwarf') setBrushWallHeight('1.1');
              }}
              className="h-7 rounded border border-line bg-surface-2 px-2 text-[11px] text-ink"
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
                className="num h-7 rounded border border-line bg-surface-2 px-1.5 text-[11px] text-ink"
              >
                {[120, 150, 180, 200, 240, 300].map((t) => (
                  <option key={t} value={t}>
                    {t}mm
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1 text-muted">
              墙高
              <Input
                aria-label="笔刷墙高"
                type="number"
                min={0.3}
                max={30}
                step={0.1}
                value={brushWallHeight}
                onChange={(e) => setBrushWallHeight(e.target.value)}
                className="num h-7 w-16"
              />
              m
            </label>
            <span className="text-faint">拖拽或两点点击画墙，右侧 3D 同步长出墙体</span>
          </div>
        ) : null}

        {tool === 'opening' ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-muted">门窗类型：</span>
            {(Object.keys(OPENING_KIND_META) as OpeningKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setPlaceOpeningKind(k)}
                className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                  placeOpeningKind === k
                    ? 'bg-accent text-surface font-medium'
                    : 'bg-surface-2 text-muted hover:text-ink'
                }`}
              >
                {OPENING_KIND_META[k].label}
              </button>
            ))}
            <span className="text-faint">点击已有墙体自动吸附开洞并打断墙线</span>
          </div>
        ) : null}

        {tool === 'column' ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-muted">柱型：</span>
            {(Object.keys(COLUMN_SHAPE_META) as ColumnShape[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setPlaceColShape(s)}
                className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                  placeColShape === s
                    ? 'bg-accent text-surface font-medium'
                    : 'bg-surface-2 text-muted hover:text-ink'
                }`}
              >
                {COLUMN_SHAPE_META[s].label}
              </button>
            ))}
          </div>
        ) : null}

        {tool === 'stair' ? (
          <span className="text-[11px] text-muted">
            点击画布放置楼梯间（默认 1F → {maxFloor}F，选中后可缩选起止楼层）
          </span>
        ) : null}

        {tool === 'select' ? (
          <span className="text-[11px] text-muted">
            点击任意墙体、门窗、柱子或楼梯间调整参数，或直接拖拽移动
          </span>
        ) : null}
      </div>

      {/* 3. 2D 平面 + 3D 实时同步双视口 */}
      <div
        className={`grid gap-3 ${
          viewMode === 'split' ? 'lg:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {viewMode !== '3d' ? (
          <div className="relative overflow-hidden rounded-xl border border-line bg-white">
            <svg
              ref={svgRef}
              viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
              preserveAspectRatio="xMidYMid meet"
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={resetPointerInteraction}
              onPointerLeave={resetPointerInteraction}
              className={`h-[440px] w-full select-none touch-none ${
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

              <g id="00_Grid_网格">
                <rect x={vbX} y={vbY} width={vbW} height={vbH} fill="url(#plan-grid-4m)" />
              </g>

              {/* 上游体块水平剖切轮廓 */}
              <g id="01_Massing_体块轮廓">
                {(latestMassing?.blocks ?? []).map((b) => {
                  const cut = isBlockCutAtElevation(b, cutZ);
                  return (
                    <g key={b.id}>
                      <rect
                        x={b.ox}
                        y={b.oy}
                        width={b.mW}
                        height={b.mD}
                        fill={cut ? '#f8fafc' : 'none'}
                        fillOpacity={cut ? 0.85 : 0}
                        stroke={cut ? '#475569' : '#cbd5e1'}
                        strokeWidth={cut ? 0.16 : 0.08}
                        strokeDasharray={cut ? undefined : '0.4 0.3'}
                      />
                      {cut ? (
                        <text
                          x={b.ox + 0.6}
                          y={b.oy + 1.4}
                          fontSize="0.95"
                          fill="#64748b"
                          fontWeight="600"
                        >
                          {b.label}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </g>

              {/* GB/T 50104 建筑轴线与轴号圆圈 */}
              <g id="02_Axes_轴网">
                {model.axes.map((axis) => {
                  const bubbleR = Math.max(0.85, Math.min(1.4, vbW * 0.02));
                  if (axis.orientation === 'vertical') {
                    const yTop = bounds.minY - margin * 0.55;
                    const yBot = bounds.maxY + margin * 0.55;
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
                  const xLeft = bounds.minX - margin * 0.55;
                  const xRight = bounds.maxX + margin * 0.55;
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
                      <text
                        x={0}
                        y={-halfD + 0.8}
                        textAnchor="middle"
                        fontSize="0.68"
                        fontWeight="700"
                        fill={isSelected ? '#2563eb' : '#0f172a'}
                      >
                        {mode === 'start'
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

              {/* 参数化墙体组件（按门窗洞口自动打断墙线） */}
              <g id="03_Walls_墙体">
                {model.walls.map((wall) => {
                  const status = evaluateWallCutStatus(wall, currentFloor, model.cutOffsetM, levels);
                  if (status === 'hidden') return null;
                  const meta = WALL_KIND_META[wall.kind];
                  const isSelected = selection?.type === 'wall' && selection.id === wall.id;
                  const strokeW = Math.max(0.22, wall.thicknessMm / 1000);
                  const mx = (wall.x1 + wall.x2) / 2;
                  const my = (wall.y1 + wall.y2) / 2;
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
                      {segs.map((seg, i) => (
                        <g key={i}>
                          <line
                            x1={seg.x1}
                            y1={seg.y1}
                            x2={seg.x2}
                            y2={seg.y2}
                            stroke={isSelected ? '#2563eb' : status === 'cut' ? meta.stroke : '#94a3b8'}
                            strokeWidth={status === 'cut' ? strokeW : 0.12}
                            strokeDasharray={status === 'below-cut' ? '0.35 0.2' : undefined}
                            strokeLinecap="square"
                          />
                          {status === 'cut' && wall.kind === 'glass' ? (
                            <line
                              x1={seg.x1}
                              y1={seg.y1}
                              x2={seg.x2}
                              y2={seg.y2}
                              stroke="#e0f2fe"
                              strokeWidth={strokeW * 0.45}
                            />
                          ) : null}
                        </g>
                      ))}
                      <text
                        x={mx}
                        y={my - 0.35}
                        textAnchor="middle"
                        fontSize="0.68"
                        fontWeight="600"
                        fill={isSelected ? '#2563eb' : status === 'below-cut' ? '#64748b' : '#0f172a'}
                      >
                        H={wall.height}m{status === 'below-cut' ? ' (矮墙投影)' : ''}
                      </text>
                    </g>
                  );
                })}
              </g>

              {/* 吸附在墙体上的门窗开洞组件（GB/T 50104 规范图例） */}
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
                        setSelection({ type: 'opening', id: op.id });
                      }}
                      className={tool === 'select' ? 'cursor-pointer' : ''}
                    >
                      {renderOpeningSymbol(op, wall, status, isSelected)}
                    </g>
                  );
                })}
              </g>

              {/* 正在绘制中的墙体笔刷预览 */}
              {wallDraft ? (
                <g>
                  <line
                    x1={wallDraft.x1}
                    y1={wallDraft.y1}
                    x2={wallDraft.x2}
                    y2={wallDraft.y2}
                    stroke="#2563eb"
                    strokeWidth={Math.max(0.22, brushWallThickness / 1000)}
                    strokeDasharray="0.4 0.2"
                  />
                  <text
                    x={(wallDraft.x1 + wallDraft.x2) / 2}
                    y={(wallDraft.y1 + wallDraft.y2) / 2 - 0.45}
                    textAnchor="middle"
                    fontSize="0.78"
                    fontWeight="700"
                    fill="#2563eb"
                  >
                    L={wallLengthM(wallDraft)}m · H={brushWallHeight}m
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
            </svg>
          </div>
        ) : null}

        {viewMode !== '2d' ? (
          <Suspense
            fallback={
              <div className="flex h-[440px] items-center justify-center rounded-xl border border-line bg-surface-2 text-xs text-muted">
                正在加载 3D 实时同步视口…
              </div>
            }
          >
            <LazyFloorPlan3DPreview
              latestMassing={latestMassing}
              model={model}
              levels={levels}
              currentFloor={currentFloor}
              viewerRef={viewer3DRef}
              onReady={handle3DReady}
            />
          </Suspense>
        ) : null}
      </div>

      {/* 4. 分组模型与高清图纸一键导出栏 */}
      <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface-2/45 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-ink">修改后直接导出：</span>
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExportGlb}>
            导出分组 .GLB
          </Button>
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExportObj}>
            导出分组 .OBJ
          </Button>
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExportDxf}>
            导出分图层 .DXF（CAD）
          </Button>
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExportSvg}>
            导出分层 .SVG
          </Button>
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExport2DPng}>
            导出 2D 高清图（PNG）
          </Button>
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExport3DPng}>
            导出 3D 渲染图（PNG）
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted">
          <span>3D 分组规范：{EXPORT_GROUP_SUMMARY.join(' · ')}</span>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-faint">快捷键：⌘Z 撤销 · ⌘⇧Z 重做 · ⌘S 保存</span>
            {exportNotice ? <span className="font-medium text-accent">{exportNotice}</span> : null}
          </div>
        </div>
      </div>

      {/* 5. 选中构件参数检查器 */}
      {selectedWall ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/40 bg-accent-soft/25 px-3 py-2 text-xs">
          <span className="font-semibold text-ink">
            选中墙体（L={wallLengthM(selectedWall)}m · {selectedWall.floor}F）：
          </span>
          <select
            aria-label="编辑墙体类型"
            value={selectedWall.kind}
            onChange={(e) => {
              const kind = e.target.value as WallKind;
              updateModel((prev) => ({
                ...prev,
                walls: prev.walls.map((w) =>
                  w.id === selectedWall.id
                    ? { ...w, kind, thicknessMm: WALL_KIND_META[kind].defaultThicknessMm }
                    : w,
                ),
              }));
            }}
            className="h-7 rounded border border-line bg-surface px-2 text-xs text-ink"
          >
            {(Object.keys(WALL_KIND_META) as WallKind[]).map((k) => (
              <option key={k} value={k}>
                {WALL_KIND_META[k].label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-[11px] text-muted">
            墙高
            <Input
              aria-label="编辑墙高"
              type="number"
              min={0.3}
              max={30}
              step={0.1}
              value={selectedWall.height}
              onChange={(e) => {
                const height = Math.round(Math.max(0.3, Number(e.target.value) || 0.3) * 100) / 100;
                updateModel((prev) => {
                  const nextWalls = prev.walls.map((w) =>
                    w.id === selectedWall.id ? { ...w, height } : w,
                  );
                  const updatedWall = nextWalls.find((w) => w.id === selectedWall.id);
                  return {
                    ...prev,
                    walls: nextWalls,
                    openings: updatedWall
                      ? (prev.openings ?? []).map((o) =>
                          o.wallId === updatedWall.id ? clampOpeningToWall(o, updatedWall) : o,
                        )
                      : prev.openings,
                  };
                });
              }}
              className="num h-7 w-16"
            />
            m
          </label>
          <label className="flex items-center gap-1 text-[11px] text-muted">
            厚
            <Input
              aria-label="编辑墙厚"
              type="number"
              min={60}
              max={600}
              step={20}
              value={selectedWall.thicknessMm}
              onChange={(e) => {
                const thicknessMm = Math.max(60, Number(e.target.value) || 200);
                updateModel((prev) => ({
                  ...prev,
                  walls: prev.walls.map((w) =>
                    w.id === selectedWall.id ? { ...w, thicknessMm } : w,
                  ),
                }));
              }}
              className="num h-7 w-16"
            />
            mm
          </label>
          <Button
            size="sm"
            variant="danger"
            className="ml-auto"
            onClick={() => {
              updateModel((prev) => ({
                ...prev,
                walls: prev.walls.filter((w) => w.id !== selectedWall.id),
                openings: (prev.openings ?? []).filter((o) => o.wallId !== selectedWall.id),
              }));
              setSelection(null);
            }}
          >
            删除墙体
          </Button>
        </div>
      ) : null}

      {selectedOpening ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/40 bg-accent-soft/25 px-3 py-2 text-xs">
          <span className="font-semibold text-ink">
            选中门窗（{OPENING_KIND_META[selectedOpening.kind].label}）：
          </span>
          <select
            aria-label="编辑门窗类型"
            value={selectedOpening.kind}
            onChange={(e) => {
              const kind = e.target.value as OpeningKind;
              const meta = OPENING_KIND_META[kind];
              const hostWall = wallById.get(selectedOpening.wallId);
              updateModel((prev) => ({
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
                  return hostWall ? clampOpeningToWall(next, hostWall) : next;
                }),
              }));
            }}
            className="h-7 rounded border border-line bg-surface px-2 text-xs text-ink"
          >
            {(Object.keys(OPENING_KIND_META) as OpeningKind[]).map((k) => (
              <option key={k} value={k}>
                {OPENING_KIND_META[k].label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-[11px] text-muted">
            洞宽
            <Input
              aria-label="编辑洞口宽度"
              type="number"
              min={0.5}
              max={8}
              step={0.1}
              value={selectedOpening.widthM}
              onChange={(e) => {
                const widthM = Math.max(0.5, Number(e.target.value) || 0.9);
                const hostWall = wallById.get(selectedOpening.wallId);
                updateModel((prev) => ({
                  ...prev,
                  openings: (prev.openings ?? []).map((o) => {
                    if (o.id !== selectedOpening.id) return o;
                    const next: PlanOpening = { ...o, widthM };
                    return hostWall ? clampOpeningToWall(next, hostWall) : next;
                  }),
                }));
              }}
              className="num h-7 w-16"
            />
            m
          </label>
          <label className="flex items-center gap-1 text-[11px] text-muted">
            洞高
            <Input
              aria-label="编辑洞口高度"
              type="number"
              min={0.4}
              max={6}
              step={0.1}
              value={selectedOpening.heightM}
              onChange={(e) => {
                const heightM = Math.max(0.4, Number(e.target.value) || 2.1);
                const hostWall = wallById.get(selectedOpening.wallId);
                updateModel((prev) => ({
                  ...prev,
                  openings: (prev.openings ?? []).map((o) => {
                    if (o.id !== selectedOpening.id) return o;
                    const next: PlanOpening = { ...o, heightM };
                    return hostWall ? clampOpeningToWall(next, hostWall) : next;
                  }),
                }));
              }}
              className="num h-7 w-16"
            />
            m
          </label>
          <label className="flex items-center gap-1 text-[11px] text-muted">
            窗台高
            <Input
              aria-label="编辑窗台高度"
              type="number"
              min={0}
              max={4}
              step={0.1}
              value={selectedOpening.sillHeightM}
              onChange={(e) => {
                const sillHeightM = Math.max(0, Number(e.target.value) || 0);
                const hostWall = wallById.get(selectedOpening.wallId);
                updateModel((prev) => ({
                  ...prev,
                  openings: (prev.openings ?? []).map((o) => {
                    if (o.id !== selectedOpening.id) return o;
                    const next: PlanOpening = { ...o, sillHeightM };
                    return hostWall ? clampOpeningToWall(next, hostWall) : next;
                  }),
                }));
              }}
              className="num h-7 w-16"
            />
            m
          </label>
          {OPENING_KIND_META[selectedOpening.kind].category === 'door' ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                updateModel((prev) => ({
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
          <Button
            size="sm"
            variant="danger"
            className="ml-auto"
            onClick={() => {
              updateModel((prev) => ({
                ...prev,
                openings: (prev.openings ?? []).filter((o) => o.id !== selectedOpening.id),
              }));
              setSelection(null);
            }}
          >
            删除门窗
          </Button>
        </div>
      ) : null}

      {selectedColumn ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/40 bg-accent-soft/25 px-3 py-2 text-xs">
          <span className="font-semibold text-ink">
            选中柱子{selectedColumn.axisRef ? `（轴 ${selectedColumn.axisRef}）` : ''}：
          </span>
          <select
            aria-label="编辑柱型"
            value={selectedColumn.shape}
            onChange={(e) => {
              const shape = e.target.value as ColumnShape;
              updateModel((prev) => ({
                ...prev,
                columns: prev.columns.map((c) =>
                  c.id === selectedColumn.id
                    ? {
                        ...c,
                        shape,
                        slantDx:
                          shape === 'slanted'
                            ? (c.slantDx ?? 0.9)
                            : shape === 'tie'
                              ? (c.slantDx ?? 1.2)
                              : c.slantDx,
                        slantDy: shape === 'slanted' ? (c.slantDy ?? 0.4) : c.slantDy,
                      }
                    : c,
                ),
              }));
            }}
            className="h-7 rounded border border-line bg-surface px-2 text-xs text-ink"
          >
            {(Object.keys(COLUMN_SHAPE_META) as ColumnShape[]).map((s) => (
              <option key={s} value={s}>
                {COLUMN_SHAPE_META[s].label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-[11px] text-muted">
            截面
            <Input
              aria-label="柱宽 mm"
              type="number"
              min={200}
              max={2000}
              step={50}
              value={selectedColumn.widthMm}
              onChange={(e) => {
                const widthMm = Math.max(200, Number(e.target.value) || 600);
                updateModel((prev) => ({
                  ...prev,
                  columns: prev.columns.map((c) =>
                    c.id === selectedColumn.id ? { ...c, widthMm } : c,
                  ),
                }));
              }}
              className="num h-7 w-16"
            />
            ×
            <Input
              aria-label="柱深 mm"
              type="number"
              min={200}
              max={2000}
              step={50}
              value={selectedColumn.depthMm}
              onChange={(e) => {
                const depthMm = Math.max(200, Number(e.target.value) || 600);
                updateModel((prev) => ({
                  ...prev,
                  columns: prev.columns.map((c) =>
                    c.id === selectedColumn.id ? { ...c, depthMm } : c,
                  ),
                }));
              }}
              className="num h-7 w-16"
            />
            mm
          </label>
          {selectedColumn.shape === 'slanted' || selectedColumn.shape === 'tie' ? (
            <label className="flex items-center gap-1 text-[11px] text-muted">
              倾斜/拉杆偏移 ΔX
              <Input
                aria-label="斜柱偏移 X"
                type="number"
                step={0.1}
                value={selectedColumn.slantDx ?? 0.9}
                onChange={(e) => {
                  const slantDx = Number(e.target.value) || 0;
                  updateModel((prev) => ({
                    ...prev,
                    columns: prev.columns.map((c) =>
                      c.id === selectedColumn.id ? { ...c, slantDx } : c,
                    ),
                  }));
                }}
                className="num h-7 w-14"
              />
              m
            </label>
          ) : null}
          <Button
            size="sm"
            variant="danger"
            className="ml-auto"
            onClick={() => {
              updateModel((prev) => ({
                ...prev,
                columns: prev.columns.filter((c) => c.id !== selectedColumn.id),
              }));
              setSelection(null);
            }}
          >
            删除柱子
          </Button>
        </div>
      ) : null}

      {selectedStair ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/40 bg-accent-soft/25 px-3 py-2 text-xs">
          <span className="font-semibold text-ink">选中楼梯间（{selectedStair.label}）：</span>
          <select
            aria-label="楼梯形式"
            value={selectedStair.kind}
            onChange={(e) => {
              const kind = e.target.value as StairKind;
              updateModel((prev) => ({
                ...prev,
                stairs: prev.stairs.map((s) => (s.id === selectedStair.id ? { ...s, kind } : s)),
              }));
            }}
            className="h-7 rounded border border-line bg-surface px-2 text-xs text-ink"
          >
            {(Object.keys(STAIR_KIND_META) as StairKind[]).map((k) => (
              <option key={k} value={k}>
                {STAIR_KIND_META[k].label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-[11px] text-muted">
            起始层
            <select
              aria-label="楼梯起始楼层"
              value={selectedStair.startFloor}
              onChange={(e) => {
                const startFloor = Number(e.target.value);
                updateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) =>
                    s.id === selectedStair.id
                      ? { ...s, startFloor, endFloor: Math.max(startFloor, s.endFloor) }
                      : s,
                  ),
                }));
              }}
              className="num h-7 rounded border border-line bg-surface px-1.5 text-xs text-ink"
            >
              {levels.map((lv) => (
                <option key={lv.floor} value={lv.floor}>
                  {lv.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1 text-[11px] text-muted">
            终止层
            <select
              aria-label="楼梯终止楼层"
              value={selectedStair.endFloor}
              onChange={(e) => {
                const endFloor = Number(e.target.value);
                updateModel((prev) => ({
                  ...prev,
                  stairs: prev.stairs.map((s) =>
                    s.id === selectedStair.id
                      ? { ...s, endFloor, startFloor: Math.min(s.startFloor, endFloor) }
                      : s,
                  ),
                }));
              }}
              className="num h-7 rounded border border-line bg-surface px-1.5 text-xs text-ink"
            >
              {levels.map((lv) => (
                <option key={lv.floor} value={lv.floor}>
                  {lv.label}
                </option>
              ))}
            </select>
          </label>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              updateModel((prev) => ({
                ...prev,
                stairs: prev.stairs.map((s) =>
                  s.id === selectedStair.id ? { ...s, rotDeg: (s.rotDeg + 90) % 360 } : s,
                ),
              }))
            }
          >
            旋转 90°
          </Button>
          <Button
            size="sm"
            variant="danger"
            className="ml-auto"
            onClick={() => {
              updateModel((prev) => ({
                ...prev,
                stairs: prev.stairs.filter((s) => s.id !== selectedStair.id),
              }));
              setSelection(null);
            }}
          >
            删除楼梯间
          </Button>
        </div>
      ) : null}
    </Pane>
  );
}
