import { useEffect, useMemo, useRef, useState } from 'react';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import {
  COLUMN_SHAPE_META,
  GB_DEFAULT_CUT_OFFSET_M,
  STAIR_KIND_META,
  WALL_KIND_META,
  buildInitialFloorPlanModel,
  computeCutElevation,
  computePlanBounds,
  deriveFloorLevels,
  evaluateStairFloorMode,
  evaluateWallCutStatus,
  generateAxesAndColumns,
  isBlockCutAtElevation,
  wallLengthM,
  type ColumnShape,
  type FloorPlanModel,
  type PlanColumn,
  type PlanStair,
  type PlanWall,
  type StairKind,
  type WallKind,
} from '../../../lib/floor-plan-model.js';
import type { Massing, Project } from '../../../lib/types.js';

export interface FloorPlanStudioProps {
  project: Project | undefined;
  latestMassing: Massing | null;
  gridX: number;
  gridY: number;
  saving?: boolean;
  onSaveFloorPlan?: (model: FloorPlanModel) => void;
}

type ToolMode = 'select' | 'wall' | 'column' | 'stair';
type Selection =
  | { type: 'wall'; id: string }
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
        {/* 柱脚投影（虚线） */}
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
        {/* 倾斜轴线与指向 */}
        <line x1={0} y1={0} x2={dx} y2={dy} stroke="#d97706" strokeWidth={0.1} />
        <circle cx={dx} cy={dy} r={0.14} fill="#d97706" />
        {/* 剖切面处实际截面 */}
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
        {/* 侧拉杆 / 斜拉索表达 */}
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

  // square
  return (
    <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={fill} stroke={stroke} strokeWidth={0.08} />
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
  const [selection, setSelection] = useState<Selection>(null);
  const [dirty, setDirty] = useState(false);

  // 墙体笔刷参数
  const currentLevel = levels.find((l) => l.floor === currentFloor) ?? levels[0]!;
  const [brushWallKind, setBrushWallKind] = useState<WallKind>('bearing');
  const [brushWallThickness, setBrushWallThickness] = useState<number>(240);
  const [brushWallHeight, setBrushWallHeight] = useState<string>(String(currentLevel.floorHeight));

  // 放柱预设形态
  const [placeColShape, setPlaceColShape] = useState<ColumnShape>('square');

  // 画墙交互草稿（点击起点 → 移动预览 → 点击终点，或按住拖拽松手）
  const [wallDraft, setWallDraft] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(
    null,
  );

  // 切换楼层时，若笔刷墙高仍等于旧层高，自动对齐新层高
  useEffect(() => {
    setBrushWallHeight(String(currentLevel.floorHeight));
  }, [currentLevel.floorHeight]);

  // 确保 currentFloor 不越界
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
  } | null>(null);

  const bounds = useMemo(() => computePlanBounds(latestMassing, model), [latestMassing, model]);
  const margin = Math.max(4.5, Math.min(8, Math.max(bounds.width, bounds.height) * 0.14));
  const vbX = bounds.minX - margin;
  const vbY = bounds.minY - margin;
  const vbW = bounds.width + margin * 2;
  const vbH = bounds.height + margin * 2;

  const cutZ = computeCutElevation(currentLevel, model.cutOffsetM);
  const cutRatio = Math.min(1, Math.max(0.1, model.cutOffsetM / Math.max(0.5, currentLevel.floorHeight)));

  const updateModel = (updater: (prev: FloorPlanModel) => FloorPlanModel) => {
    setModel((prev) => updater(prev));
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

    // select 模式点击空白处取消选中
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

    if (drag.type === 'wall') {
      const orig = drag.orig as PlanWall;
      updateModel((prev) => ({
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
      }));
    } else if (drag.type === 'column') {
      const orig = drag.orig as PlanColumn;
      updateModel((prev) => ({
        ...prev,
        columns: prev.columns.map((c) =>
          c.id === drag.id
            ? { ...c, x: snapCoord(orig.x + dx, 0.5), y: snapCoord(orig.y + dy, 0.5) }
            : c,
        ),
      }));
    } else if (drag.type === 'stair') {
      const orig = drag.orig as PlanStair;
      updateModel((prev) => ({
        ...prev,
        stairs: prev.stairs.map((s) =>
          s.id === drag.id
            ? { ...s, x: snapCoord(orig.x + dx, 0.5), y: snapCoord(orig.y + dy, 0.5) }
            : s,
        ),
      }));
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'wall' && wallDraft) {
      const pt = clientToWorld(e.clientX, e.clientY);
      // 若拖拽距离超过 0.5m，松手即完成画墙；否则保留起点等待第二次点击
      if (Math.hypot(pt.x - wallDraft.x1, pt.y - wallDraft.y1) >= 0.5) {
        commitWall(wallDraft.x1, wallDraft.y1, pt.x, pt.y);
        setWallDraft(null);
      }
    }
    dragRef.current = null;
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

  const handleExportSvg = () => {
    const el = svgRef.current;
    if (!el) return;
    const serialized = new XMLSerializer().serializeToString(el);
    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `floor-plan-${currentLevel.label}-cut-${cutZ.toFixed(2)}m.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedWall =
    selection?.type === 'wall' ? model.walls.find((w) => w.id === selection.id) ?? null : null;
  const selectedColumn =
    selection?.type === 'column'
      ? model.columns.find((c) => c.id === selection.id) ?? null
      : null;
  const selectedStair =
    selection?.type === 'stair' ? model.stairs.find((s) => s.id === selection.id) ?? null : null;

  const visibleColumns = model.columns.filter(
    (c) => currentFloor >= c.startFloor && currentFloor <= c.endFloor,
  );

  return (
    <Pane
      role="primary"
      eyebrow="FLOOR PLAN & COMPONENTS · 建筑平面剖切与参数化构件工作台"
      title={`${currentLevel.label} 建筑平面图（剖切标高 +${cutZ.toFixed(2)} m）`}
      note={`GB/T 50104 水平剖切：本层楼面 +${currentLevel.elev.toFixed(2)}m 向上 +${model.cutOffsetM.toFixed(2)}m · 墙 ${model.walls.length} 段 · 柱 ${visibleColumns.length} 根 · 楼梯间 ${model.stairs.length} 座`}
      actions={
        <>
          <Button size="sm" variant="secondary" onClick={handleSyncAxesFromGrid}>
            按轴网重置柱网（{gridX}×{gridY}m）
          </Button>
          <Button size="sm" variant="secondary" onClick={handleExportSvg}>
            导出平面 SVG
          </Button>
          {onSaveFloorPlan ? (
            <Button
              size="sm"
              variant="primary"
              disabled={saving || !dirty}
              onClick={() => {
                onSaveFloorPlan(model);
                setDirty(false);
              }}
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
          <span className="font-medium text-muted" title="GB/T 50104 建筑制图标准规定平面图为沿窗台之上水平剖切向下投影，默认取本层楼面 +1.20m">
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

      {/* 2. 工具栏：选择/拖拽 | 画墙笔刷 | 放柱 | 放楼梯间 */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs">
        <div className="flex items-center rounded-md border border-line bg-surface-2 p-0.5">
          {(
            [
              { key: 'select', label: '选择 / 拖拽' },
              { key: 'wall', label: '画墙笔刷' },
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

        {/* 墙体笔刷参数 */}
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
            <span className="text-faint">在画布上拖拽或两点点击画墙（0.5m 吸附）</span>
          </div>
        ) : null}

        {/* 放柱预设 */}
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
            点击任意墙体、柱子或楼梯间可修改高度/柱型/起止楼层，或直接拖拽调整位置
          </span>
        ) : null}
      </div>

      {/* 3. 建筑平面图交互 SVG 画布 */}
      <div className="relative overflow-hidden rounded-xl border border-line bg-white">
        <svg
          ref={svgRef}
          viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          className={`h-[440px] w-full select-none touch-none ${
            tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
          }`}
          role="img"
          aria-label={`${currentLevel.label} 建筑平面剖切图`}
        >
          {/* 1m 底图网格 */}
          <defs>
            <pattern id="plan-grid-1m" width="1" height="1" patternUnits="userSpaceOnUse">
              <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#e2e8f0" strokeWidth="0.03" />
            </pattern>
            <pattern id="plan-grid-4m" width="4" height="4" patternUnits="userSpaceOnUse">
              <rect width="4" height="4" fill="url(#plan-grid-1m)" />
              <path d="M 4 0 L 0 0 0 4" fill="none" stroke="#cbd5e1" strokeWidth="0.06" />
            </pattern>
          </defs>
          <rect x={vbX} y={vbY} width={vbW} height={vbH} fill="url(#plan-grid-4m)" />

          {/* 上游体块水平剖切轮廓 */}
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

          {/* GB/T 50104 建筑轴线与轴号圆圈 */}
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

          {/* 楼梯间组件（按 GB/T 50104 起止楼层表达） */}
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
                {/* 中间梯井分隔线 */}
                <line x1={0} y1={-halfD + 1.1} x2={0} y2={halfD - 1.1} stroke="#475569" strokeWidth={0.1} />
                {/* 踏步线 */}
                {Array.from({ length: treadCount }).map((_, idx) => {
                  const y = -halfD + 1.2 + ((stair.depth - 2.4) / treadCount) * idx;
                  return (
                    <g key={idx}>
                      <line x1={-halfW} y1={y} x2={0} y2={y} stroke="#64748b" strokeWidth={0.05} />
                      <line x1={0} y1={y} x2={halfW} y2={y} stroke="#64748b" strokeWidth={0.05} />
                    </g>
                  );
                })}
                {/* GB/T 50104 45° 折断线（首层与中间层） */}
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
                {/* 上下行指示 */}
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
                <text
                  x={0}
                  y={halfD - 0.35}
                  textAnchor="middle"
                  fontSize="0.58"
                  fill="#475569"
                >
                  {stair.startFloor}F–{stair.endFloor}F
                </text>
              </g>
            );
          })}

          {/* 参数化墙体组件（按墙高与剖切标高实时区分粗线剖切 vs 细线投影） */}
          {model.walls.map((wall) => {
            const status = evaluateWallCutStatus(wall, currentFloor, model.cutOffsetM, levels);
            if (status === 'hidden') return null;
            const meta = WALL_KIND_META[wall.kind];
            const isSelected = selection?.type === 'wall' && selection.id === wall.id;
            const strokeW = Math.max(0.22, wall.thicknessMm / 1000);
            const mx = (wall.x1 + wall.x2) / 2;
            const my = (wall.y1 + wall.y2) / 2;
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
                  };
                  setSelection({ type: 'wall', id: wall.id });
                }}
                className={tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''}
              >
                <line
                  x1={wall.x1}
                  y1={wall.y1}
                  x2={wall.x2}
                  y2={wall.y2}
                  stroke={isSelected ? '#2563eb' : status === 'cut' ? meta.stroke : '#94a3b8'}
                  strokeWidth={status === 'cut' ? strokeW : 0.12}
                  strokeDasharray={status === 'below-cut' ? '0.35 0.2' : undefined}
                  strokeLinecap="square"
                />
                {status === 'cut' && wall.kind === 'glass' ? (
                  <line
                    x1={wall.x1}
                    y1={wall.y1}
                    x2={wall.x2}
                    y2={wall.y2}
                    stroke="#e0f2fe"
                    strokeWidth={strokeW * 0.45}
                  />
                ) : null}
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

          {/* 可独立选中与换型的结构柱组件 */}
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
        </svg>
      </div>

      {/* 4. 选中构件参数检查器 */}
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
                const height = Math.max(0.3, Number(e.target.value) || 0.3);
                updateModel((prev) => ({
                  ...prev,
                  walls: prev.walls.map((w) =>
                    w.id === selectedWall.id ? { ...w, height: Math.round(height * 100) / 100 } : w,
                  ),
                }));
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
              }));
              setSelection(null);
            }}
          >
            删除墙体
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
