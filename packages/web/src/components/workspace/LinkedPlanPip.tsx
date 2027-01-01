import { useMemo, useState } from 'react';
import {
  getBlockFloorPolygonWorld,
  resolveFloorLevels,
  type FloorPlanModel,
} from '../../lib/floor-plan-model.js';
import { navigate, projectPath } from '../../lib/router.js';
import { patchSpatialSync, useSpatialSync } from '../../lib/spatial-sync.js';
import type { Massing, Site, Zoning } from '../../lib/types.js';

export interface LinkedPlanPipProps {
  projectId: number;
  stage: string;
  site: Site | undefined;
  latestZoning: Zoning | null;
  latestMassing: Massing | null;
  floorPlan: FloorPlanModel | null;
  /** 布局模式：'rail' 嵌入左侧共享轨道（正常文档流）；'floating' 独立悬浮于左下角。默认 'floating'。 */
  layout?: 'rail' | 'floating';
  /** 仅当 localStorage 未写入偏好时生效，默认 false。 */
  defaultMinimized?: boolean;
}

const STORAGE_KEY = 'archai:pip:plan';

function readMinimizedPreference(): boolean | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === '1') return true;
    if (raw === '0') return false;
    return null;
  } catch {
    return null;
  }
}

function writeMinimized(minimized: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, minimized ? '1' : '0');
  } catch {
    /* 隐私模式下忽略存储失败 */
  }
}

interface Pt2D {
  x: number;
  y: number;
}

const BLOCK_FILL_TOKENS = [
  { fill: 'var(--color-terracotta-soft, var(--color-danger-soft))', stroke: 'var(--color-terracotta, var(--color-danger))' },
  { fill: 'var(--color-success-soft)', stroke: 'var(--color-success)' },
  { fill: 'var(--color-surface-2)', stroke: 'var(--color-ink)' },
  { fill: 'var(--color-accent-soft)', stroke: 'var(--color-line-strong)' },
] as const;

function zonePalette(kind: string): { fill: string; stroke: string } {
  if (kind === 'landscape' || kind === 'green' || kind === 'plaza') {
    return { fill: 'var(--color-success-soft)', stroke: 'var(--color-success)' };
  }
  if (kind === 'volume' || kind === 'main' || kind === 'building') {
    return {
      fill: 'var(--color-terracotta-soft, var(--color-danger-soft))',
      stroke: 'var(--color-terracotta, var(--color-danger))',
    };
  }
  return { fill: 'var(--color-surface-2)', stroke: 'var(--color-line-strong)' };
}

/**
 * 左下角浮动联动小窗：「2D 平面轴网联动 · 1:500」。
 *
 * 实时读取场地红线、三维体块/功能分区及平面深化墙体，渲染确定性 2D 轴网缩略图，
 * 支持快速楼层切换、最小化胶囊折叠，以及一键放大进入平面深化阶段。
 */
export function LinkedPlanPip({
  projectId,
  stage,
  site,
  latestZoning,
  latestMassing,
  floorPlan,
  layout = 'floating',
  defaultMinimized = false,
}: LinkedPlanPipProps) {
  const [storedMinimized, setStoredMinimized] = useState<boolean | null>(() =>
    readMinimizedPreference(),
  );
  const sync = useSpatialSync(projectId);
  const minimized = storedMinimized ?? defaultMinimized;
  const isRail = layout === 'rail';

  const quickFloors = useMemo<number[]>(() => {
    if (latestMassing && latestMassing.blocks.length > 0) {
      const levels = resolveFloorLevels(latestMassing, floorPlan?.customLevels);
      return levels.slice(0, 4).map((l) => l.floor);
    }
    if (latestZoning && latestZoning.zones.length > 0) {
      const maxF = Math.max(
        1,
        ...latestZoning.zones.map((z) => Math.max(1, Math.round(Number(z.floors) || 1))),
      );
      return Array.from({ length: Math.min(4, maxF) }, (_, i) => i + 1);
    }
    if (floorPlan?.customLevels && floorPlan.customLevels.length > 0) {
      return floorPlan.customLevels.slice(0, 4).map((l) => l.floor);
    }
    return [1];
  }, [latestMassing, latestZoning, floorPlan]);

  const activeFloor = quickFloors.includes(sync.activeFloor)
    ? sync.activeFloor
    : (quickFloors[0] ?? 1);

  const geometry = useMemo(() => {
    const boundaryPts: Pt2D[] =
      site?.boundary && site.boundary.length >= 3
        ? site.boundary.map((p) => ({ x: p.x, y: p.y }))
        : [];

    const blocks = latestMassing?.blocks ?? [];
    const zones = latestZoning?.zones ?? [];
    const allWalls = floorPlan?.walls ?? [];
    const activeWalls = allWalls.filter((w) => w.floor === activeFloor);

    const activeBlocks: { id: string; label: string; pts: Pt2D[]; colorIdx: number }[] = [];
    const belowBlocks: { id: string; pts: Pt2D[] }[] = [];
    const allPoints: Pt2D[] = [...boundaryPts];

    blocks.forEach((b, idx) => {
      const basePts = getBlockFloorPolygonWorld(b, 0);
      allPoints.push(...basePts);
      const layers = Math.max(1, Math.round(Number(b.layers) || 1));
      if (layers >= activeFloor) {
        const floorPts = getBlockFloorPolygonWorld(b, activeFloor - 1);
        allPoints.push(...floorPts);
        activeBlocks.push({ id: b.id, label: b.label, pts: floorPts, colorIdx: idx });
      } else {
        belowBlocks.push({ id: b.id, pts: basePts });
      }
    });

    const activeZones: { id: string; kind: string; pts: Pt2D[] }[] = [];
    if (blocks.length === 0 && zones.length > 0) {
      for (const z of zones) {
        const zPts: Pt2D[] =
          z.polygon && z.polygon.length >= 3
            ? z.polygon.map((p) => ({ x: p.x, y: p.y }))
            : [
                { x: z.x, y: z.y },
                { x: z.x + z.w, y: z.y },
                { x: z.x + z.w, y: z.y + z.h },
                { x: z.x, y: z.y + z.h },
              ];
        allPoints.push(...zPts);
        if (Math.max(1, Math.round(Number(z.floors) || 1)) >= activeFloor) {
          activeZones.push({ id: z.id, kind: z.kind, pts: zPts });
        }
      }
    }

    for (const w of allWalls) {
      allPoints.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
    }

    const hasContentGeometry = blocks.length > 0 || zones.length > 0 || allWalls.length > 0;
    const hasAnyGeometry = allPoints.length > 0;

    if (!hasAnyGeometry) {
      return {
        hasAnyGeometry: false,
        hasContentGeometry: false,
        boundaryStr: '',
        activeBlocks: [] as { id: string; label: string; pointsStr: string; colorIdx: number }[],
        belowBlocks: [] as { id: string; pointsStr: string }[],
        activeZones: [] as { id: string; kind: string; pointsStr: string }[],
        walls: [] as { id: string; x1: number; y1: number; x2: number; y2: number; thick: boolean }[],
        vGridLines: [] as number[],
        hGridLines: [] as number[],
      };
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of allPoints) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const padX = 14;
    const padY = 12;
    const svgW = 220;
    const svgH = 118;
    const innerW = svgW - padX * 2;
    const innerH = svgH - padY * 2;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const scale = Math.min(innerW / spanX, innerH / spanY);
    const offsetX = padX + (innerW - spanX * scale) / 2;
    const offsetY = padY + (innerH - spanY * scale) / 2;

    const sx = (x: number) => Math.round((offsetX + (x - minX) * scale) * 10) / 10;
    const sy = (y: number) => Math.round((offsetY + (y - minY) * scale) * 10) / 10;
    const toPointsStr = (pts: Pt2D[]) => pts.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ');

    // 结构轴网线：优先采用 floorPlan 真实轴网，否则按包围盒均分生成参考网格
    const rawVAxes = (floorPlan?.axes ?? [])
      .filter((a) => a.orientation === 'vertical')
      .map((a) => sx(a.coord))
      .filter((v) => v >= 6 && v <= svgW - 6);
    const rawHAxes = (floorPlan?.axes ?? [])
      .filter((a) => a.orientation === 'horizontal')
      .map((a) => sy(a.coord))
      .filter((v) => v >= 6 && v <= svgH - 6);

    const vGridLines =
      rawVAxes.length >= 2
        ? rawVAxes
        : [0.2, 0.4, 0.6, 0.8].map((t) => Math.round((padX + innerW * t) * 10) / 10);
    const hGridLines =
      rawHAxes.length >= 2
        ? rawHAxes
        : [0.25, 0.5, 0.75].map((t) => Math.round((padY + innerH * t) * 10) / 10);

    return {
      hasAnyGeometry: true,
      hasContentGeometry,
      boundaryStr: boundaryPts.length >= 3 ? toPointsStr(boundaryPts) : '',
      activeBlocks: activeBlocks.map((b) => ({
        id: b.id,
        label: b.label,
        pointsStr: toPointsStr(b.pts),
        colorIdx: b.colorIdx,
      })),
      belowBlocks: belowBlocks.map((b) => ({
        id: b.id,
        pointsStr: toPointsStr(b.pts),
      })),
      activeZones: activeZones.map((z) => ({
        id: z.id,
        kind: z.kind,
        pointsStr: toPointsStr(z.pts),
      })),
      walls: activeWalls.map((w) => ({
        id: w.id,
        x1: sx(w.x1),
        y1: sy(w.y1),
        x2: sx(w.x2),
        y2: sy(w.y2),
        thick: w.kind === 'bearing' || w.kind === 'shear',
      })),
      vGridLines,
      hGridLines,
    };
  }, [site, latestMassing, latestZoning, floorPlan, activeFloor]);

  // 平面深化与场地阶段自动隐藏，避免与主画布重复
  if (stage === 'deepen' || stage === 'site') {
    return null;
  }

  const toggleMinimized = (next: boolean) => {
    setStoredMinimized(next);
    writeMinimized(next);
  };

  if (minimized) {
    if (isRail) {
      return (
        <div className="w-full shrink-0">
          <button
            type="button"
            onClick={() => toggleMinimized(false)}
            aria-label="展开 2D 平面联动"
            className="flex w-full items-center justify-between gap-1.5 rounded-xl border border-line bg-surface/95 px-2.5 py-1.5 text-[11px] font-medium text-ink shadow-card backdrop-blur transition-colors hover:bg-surface-2"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: 'var(--color-terracotta, var(--color-danger))' }}
                aria-hidden="true"
              />
              <span className="truncate">2D 平面联动</span>
            </span>
            <span className="shrink-0 text-muted" aria-hidden="true">
              ↗
            </span>
          </button>
        </div>
      );
    }

    return (
      <div className="fixed bottom-3.5 left-4 z-20 hidden xl:block">
        <button
          type="button"
          onClick={() => toggleMinimized(false)}
          aria-label="展开 2D 平面联动"
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/95 px-3 py-1.5 text-[11px] font-medium text-ink shadow-card backdrop-blur transition-colors hover:bg-surface-2"
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: 'var(--color-terracotta, var(--color-danger))' }}
            aria-hidden="true"
          />
          <span>2D 平面联动 ↗</span>
        </button>
      </div>
    );
  }

  const svgHeightCls = isRail ? 'h-[88px]' : 'h-[118px]';
  const btnSizeCls = isRail ? 'h-4 w-4' : 'h-5 w-5';

  return (
    <aside
      aria-label="2D 平面轴网联动"
      className={
        isRail
          ? 'w-full shrink-0 rounded-2xl border border-line bg-surface/95 p-2 shadow-card backdrop-blur'
          : 'fixed bottom-3.5 left-4 z-20 hidden w-[252px] rounded-2xl border border-line bg-surface/95 p-2.5 shadow-card backdrop-blur xl:block'
      }
    >
      {/* 标题栏 */}
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: 'var(--color-terracotta, var(--color-danger))' }}
            aria-hidden="true"
          />
          <span className="truncate text-[11px] font-semibold text-ink">2D 平面轴网联动</span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <span className="num text-[10px] text-muted">1:500 · {activeFloor}F</span>
          <button
            type="button"
            onClick={() => toggleMinimized(true)}
            aria-label="收起 2D 平面联动"
            title="收起"
            className={`flex ${btnSizeCls} items-center justify-center rounded-md text-xs text-muted transition-colors hover:bg-surface-2 hover:text-ink`}
          >
            −
          </button>
          <button
            type="button"
            onClick={() => navigate({ name: 'project', projectId, stage: 'deepen' })}
            aria-label="放大到平面深化"
            title="进入平面深化"
            className={`flex ${btnSizeCls} items-center justify-center rounded-md text-xs text-muted transition-colors hover:bg-surface-2 hover:text-ink`}
          >
            ↗
          </button>
        </div>
      </div>

      {/* 实时 2D 轴网缩略图 */}
      <div className="relative overflow-hidden rounded-xl border border-line bg-surface-2">
        {geometry.hasAnyGeometry ? (
          <svg
            viewBox="0 0 220 118"
            className={`block ${svgHeightCls} w-full`}
            role="img"
            aria-label={`2D 平面缩略图 ${activeFloor}F`}
          >
            {/* 结构网格 / 轴网底线 */}
            <g stroke="var(--color-line)" strokeWidth={0.6} strokeDasharray="2 2" opacity={0.75}>
              {geometry.vGridLines.map((x, idx) => (
                <line key={`vg-${idx}`} x1={x} y1={6} x2={x} y2={112} />
              ))}
              {geometry.hGridLines.map((y, idx) => (
                <line key={`hg-${idx}`} x1={6} y1={y} x2={214} y2={y} />
              ))}
            </g>

            {/* 场地红线 */}
            {geometry.boundaryStr && (
              <polygon
                points={geometry.boundaryStr}
                fill="none"
                stroke="var(--color-terracotta, var(--color-line-strong))"
                strokeWidth={1.15}
                strokeDasharray="3.5 2.5"
                data-role="site-boundary"
              />
            )}

            {/* 低层已退台投影轮廓（仅作虚线参考） */}
            {geometry.belowBlocks.map((b) => (
              <polygon
                key={`below-${b.id}`}
                points={b.pointsStr}
                fill="var(--color-surface)"
                fillOpacity={0.45}
                stroke="var(--color-line-strong)"
                strokeWidth={0.75}
                strokeDasharray="2 2"
              />
            ))}

            {/* 当前楼层激活体块 */}
            {geometry.activeBlocks.map((b) => {
              const palette = BLOCK_FILL_TOKENS[b.colorIdx % BLOCK_FILL_TOKENS.length]!;
              const isSelected = b.id === sync.selectedBlockId;
              return (
                <polygon
                  key={b.id}
                  points={b.pointsStr}
                  fill={palette.fill}
                  stroke={isSelected ? 'var(--color-accent)' : palette.stroke}
                  strokeWidth={isSelected ? 2 : 1.1}
                  className="cursor-pointer transition-opacity hover:opacity-90"
                  role="button"
                  aria-label={`定位体块 ${b.label}`}
                  data-block-id={b.id}
                  data-floor={activeFloor}
                  data-selected={isSelected ? 'true' : undefined}
                  onClick={() => patchSpatialSync(projectId, { selectedBlockId: b.id })}
                >
                  <title>{b.label}</title>
                </polygon>
              );
            })}

            {/* 无体块时回落渲染功能分区 */}
            {geometry.activeZones.map((z) => {
              const palette = zonePalette(z.kind);
              return (
                <polygon
                  key={z.id}
                  points={z.pointsStr}
                  fill={palette.fill}
                  stroke={palette.stroke}
                  strokeWidth={1}
                  data-zone-id={z.id}
                />
              );
            })}

            {/* 参数化平面真实墙体叠加 */}
            {geometry.walls.length > 0 && (
              <g stroke="var(--color-ink)" strokeLinecap="round" data-role="plan-walls">
                {geometry.walls.map((w) => (
                  <line
                    key={w.id}
                    x1={w.x1}
                    y1={w.y1}
                    x2={w.x2}
                    y2={w.y2}
                    strokeWidth={w.thick ? 1.5 : 0.9}
                    data-wall-id={w.id}
                  />
                ))}
              </g>
            )}

            {/* 指北标 */}
            <text
              x={210}
              y={14}
              textAnchor="end"
              fontSize={8}
              fontWeight={600}
              fill="var(--color-faint)"
            >
              N↑
            </text>
          </svg>
        ) : (
          <div
            className={`flex ${svgHeightCls} items-center justify-center px-3 text-center text-[11px] text-muted`}
          >
            暂无体块/分区，生成后自动同步
          </div>
        )}

        {geometry.hasAnyGeometry && !geometry.hasContentGeometry && (
          <div className="pointer-events-none absolute inset-x-0 bottom-1.5 flex justify-center">
            <span className="rounded-full border border-line bg-surface/90 px-2 py-0.5 text-[10px] text-muted">
              暂无体块/分区，生成后自动同步
            </span>
          </div>
        )}
      </div>

      {/* 底栏：楼层切换与深化入口 */}
      <div className={`${isRail ? 'mt-1.5' : 'mt-2'} flex items-center justify-between gap-1`}>
        <div className="flex items-center gap-0.5" role="group" aria-label="快捷楼层切换">
          {quickFloors.map((f) => {
            const isCurrent = f === activeFloor;
            return (
              <button
                key={f}
                type="button"
                aria-pressed={isCurrent}
                onClick={() => patchSpatialSync(projectId, { activeFloor: f })}
                className={`num rounded-md ${isRail ? 'px-1' : 'px-1.5'} py-0.5 text-[10px] transition-colors ${
                  isCurrent
                    ? 'bg-accent font-semibold text-surface'
                    : 'text-muted hover:bg-surface-2 hover:text-ink'
                }`}
              >
                {f}F
              </button>
            );
          })}
        </div>
        <a
          href={projectPath(projectId, 'deepen')}
          className="whitespace-nowrap text-[10px] font-medium text-muted transition-colors hover:text-ink"
        >
          点击放大深化 ↗
        </a>
      </div>
    </aside>
  );
}
