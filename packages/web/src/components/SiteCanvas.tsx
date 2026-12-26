import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  boundsOfPoints,
  closestPointOnSegment,
  defaultExtent,
  dxfAciToHex,
  imageToWorld,
  isRasterLayer,
  isVectorLayer,
  layerWorldBounds,
  polygonArea,
  polygonCentroid,
  polygonPerimeter,
  visibleVectorWorldBounds,
  worldToImage,
  type SiteContextBuilding,
  type SiteEnvironment,
  type SiteFeature,
  type SiteFeatureKind,
  type SiteLayer,
  type Terrain,
  type XY,
} from '@archai/core';
import { isAgentDrawerOpen } from '../lib/agent-stage-prompts.js';
import { fitView, screenToWorld, zoomAt as zoomViewAt } from '../lib/site-view.js';

interface View {
  x: number;
  y: number;
  scale: number;
}

interface Size {
  width: number;
  height: number;
}

type Drag =
  | { mode: 'pan'; clientX: number; clientY: number; viewX: number; viewY: number }
  | { mode: 'vertex'; index: number }
  | null;

export interface SiteCanvasProps {
  boundary: XY[];
  holes?: XY[][];
  setbackPolygon?: XY[] | null;
  showSetbacks?: boolean;
  showDimensions?: boolean;
  snapStep?: number;
  measureMode?: boolean;
  measurePoints?: XY[];
  contextBuildings?: SiteContextBuilding[];
  drawBuildingMode?: boolean;
  buildingDraftPoints?: XY[];
  selectedBuildingId?: string | null;
  features?: SiteFeature[];
  featurePickKind?: SiteFeatureKind | null;
  selectedFeatureId?: string | null;
  showEnvOverlay?: boolean;
  environment?: SiteEnvironment | null;
  extent?: XY[] | null;
  layers?: SiteLayer[];
  terrain?: Terrain | null;
  showTerrain?: boolean;
  spotPickMode?: boolean;
  activeLayerId?: string | null;
  /** 配准模式：点击底图上两个源像素点，由外层记录并计算。 */
  calibration?: { layerId: string; points: XY[] } | null;
  northAngle: number;
  selectedIndex?: number | null;
  readOnly?: boolean;
  fitRequest?: number;
  className?: string;
  onSelect?: (index: number | null) => void;
  onBeforeEdit?: () => void;
  onChange?: (boundary: XY[]) => void;
  onCursor?: (point: XY | null) => void;
  onAddSpotLevel?: (point: XY) => void;
  onMeasurePoint?: (point: XY) => void;
  onAddBuildingPoint?: (point: XY) => void;
  onSelectBuilding?: (id: string | null) => void;
  onAddFeaturePoint?: (point: XY) => void;
  onSelectFeature?: (id: string | null) => void;
  onCalibrationPoint?: (point: XY) => void;
}

const FIT_MARGIN = 48;

const FEATURE_COLORS: Record<SiteFeatureKind, string> = {
  viewpoint: '#d97706',
  focal: '#2563eb',
  preserved: '#059669',
  renovatable: '#0284c7',
};

function pointsAttr(points: readonly XY[]): string {
  return points.map((p) => `${p.x},${p.y}`).join(' ');
}

function snapCoord(point: XY, step: number): XY {
  if (!Number.isFinite(step) || step <= 0) return point;
  const roundTo = (v: number) => Math.round(Math.round(v / step) * step * 1000) / 1000;
  return { x: roundTo(point.x), y: roundTo(point.y) };
}

interface VectorPathGroup {
  name: string;
  color: string;
  linePath: string;
  pointPath: string;
}

function buildVectorGroups(layer: SiteLayer): VectorPathGroup[] {
  const colorByLayer = new Map(layer.vectorLayers.map((item) => [item.name, item.color]));
  const visibleLayers = new Set(
    layer.vectorLayers.filter((item) => item.visible).map((item) => item.name),
  );
  const groups = new Map<string, VectorPathGroup>();
  for (const entity of layer.vectors) {
    if (layer.vectorLayers.length && !visibleLayers.has(entity.layer)) continue;
    const name = entity.layer || '0';
    let group = groups.get(name);
    if (!group) {
      group = { name, color: dxfAciToHex(colorByLayer.get(name) ?? 7), linePath: '', pointPath: '' };
      groups.set(name, group);
    }
    if (entity.type === 'point') {
      group.pointPath += `M${entity.points[0]!.x} ${entity.points[0]!.y}l0.01 0`;
      continue;
    }
    const points =
      entity.closed && entity.points.length > 1
        ? [...entity.points, entity.points[0]!]
        : entity.points;
    group.linePath += `M${points.map((point) => `${point.x} ${point.y}`).join('L')}`;
  }
  return [...groups.values()];
}

function gridStep(scale: number): number {
  const target = 26 / scale;
  const candidates = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
  return candidates.find((step) => step >= target) ?? 1000;
}

export function SiteCanvas({
  boundary,
  holes = [],
  setbackPolygon = null,
  showSetbacks = true,
  showDimensions = true,
  snapStep = 0,
  measureMode = false,
  measurePoints = [],
  contextBuildings = [],
  drawBuildingMode = false,
  buildingDraftPoints = [],
  selectedBuildingId = null,
  features = [],
  featurePickKind = null,
  selectedFeatureId = null,
  showEnvOverlay = false,
  environment = null,
  extent,
  layers = [],
  terrain = null,
  showTerrain = true,
  spotPickMode = false,
  activeLayerId = null,
  calibration = null,
  northAngle,
  selectedIndex = null,
  readOnly = false,
  fitRequest = 0,
  className = '',
  onSelect,
  onBeforeEdit,
  onChange,
  onCursor,
  onAddSpotLevel,
  onMeasurePoint,
  onAddBuildingPoint,
  onSelectBuilding,
  onAddFeaturePoint,
  onSelectFeature,
  onCalibrationPoint,
}: SiteCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [view, setView] = useState<View>({ x: 24, y: 24, scale: 8 });
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const viewRef = useRef(view);
  const dragRef = useRef<Drag>(null);
  const fittedRef = useRef(false);
  const fitRef = useRef<() => void>(() => {});

  viewRef.current = view;

  const displayExtent = extent && extent.length >= 3 ? extent : defaultExtent(boundary);
  const extentBounds = boundsOfPoints(displayExtent);
  const boundaryBounds = boundsOfPoints(boundary);
  const visibleLayers = useMemo(
    () =>
      layers
        .filter((layer) => layer.visible && (layer.url || layer.assetId))
        .sort((a, b) => a.zIndex - b.zIndex),
    [layers],
  );
  const vectorGroupsByLayer = useMemo(() => {
    const groups = new Map<string, VectorPathGroup[]>();
    for (const layer of visibleLayers) {
      if (isVectorLayer(layer)) groups.set(layer.id, buildVectorGroups(layer));
    }
    return groups;
  }, [visibleLayers]);
  const contourPath = useMemo(() => {
    if (!showTerrain || !terrain?.contours.length) return '';
    let d = '';
    for (const contour of terrain.contours) {
      if (contour.points.length < 2) continue;
      d += `M${contour.points.map((point) => `${point.x} ${point.y}`).join('L')}`;
    }
    return d;
  }, [showTerrain, terrain]);
  const visibleSpots = useMemo(
    () => (showTerrain && terrain?.spotLevels.length ? terrain.spotLevels : []),
    [showTerrain, terrain],
  );
  const fitBounds = useMemo(() => {
    const points = [
      ...displayExtent,
      ...contextBuildings.flatMap((b) => b.polygon),
      ...visibleLayers.flatMap((layer) => {
        const bounds =
          isVectorLayer(layer) ? visibleVectorWorldBounds(layer) : layerWorldBounds(layer);
        if (!bounds) return [];
        return [
          { x: bounds.minX, y: bounds.minY },
          { x: bounds.maxX, y: bounds.maxY },
        ];
      }),
    ];
    return (
      boundsOfPoints(points) ??
      extentBounds ??
      boundaryBounds ?? {
        minX: 0,
        minY: 0,
        maxX: 80,
        maxY: 60,
        width: 80,
        height: 60,
      }
    );
  }, [boundaryBounds, contextBuildings, displayExtent, extentBounds, visibleLayers]);

  useEffect(() => {
    const node = svgRef.current;
    if (!node) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setSize({ width: Math.max(1, rect.width), height: Math.max(1, rect.height) });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const fit = useCallback(() => {
    const next = fitView(fitBounds, size, FIT_MARGIN);
    if (next) setView(next);
  }, [fitBounds, size]);
  fitRef.current = fit;

  useEffect(() => {
    if (fittedRef.current || !size.width || !size.height) return;
    fittedRef.current = true;
    fitRef.current();
  }, [size.height, size.width]);

  useEffect(() => {
    if (fitRequest > 0) fitRef.current();
  }, [fitRequest]);

  const toWorld = useCallback((clientX: number, clientY: number): XY => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return screenToWorld(clientX - rect.left, clientY - rect.top, viewRef.current);
  }, []);

  const zoomAt = useCallback((clientX: number, clientY: number, deltaY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = Math.exp(-deltaY * 0.0015);
    setView(zoomViewAt(viewRef.current, clientX - rect.left, clientY - rect.top, factor));
  }, []);

  useEffect(() => {
    const node = svgRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAt(event.clientX, event.clientY, event.deltaY);
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const interactivePickMode = Boolean(
    !calibration && (measureMode || drawBuildingMode || featurePickKind || (!readOnly && spotPickMode)),
  );

  const handleBackgroundDown = (event: ReactPointerEvent<SVGElement>) => {
    if (event.button !== 0) return;
    if (!calibration && drawBuildingMode && onAddBuildingPoint) {
      event.stopPropagation();
      onAddBuildingPoint(snapCoord(toWorld(event.clientX, event.clientY), snapStep));
      return;
    }
    if (!calibration && featurePickKind && onAddFeaturePoint) {
      event.stopPropagation();
      onAddFeaturePoint(snapCoord(toWorld(event.clientX, event.clientY), snapStep));
      return;
    }
    if (!calibration && measureMode && onMeasurePoint) {
      event.stopPropagation();
      onMeasurePoint(snapCoord(toWorld(event.clientX, event.clientY), snapStep));
      return;
    }
    if (!readOnly && !calibration && spotPickMode && onAddSpotLevel) {
      event.stopPropagation();
      onAddSpotLevel(toWorld(event.clientX, event.clientY));
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      mode: 'pan',
      clientX: event.clientX,
      clientY: event.clientY,
      viewX: viewRef.current.x,
      viewY: viewRef.current.y,
    };
    onSelect?.(null);
    onSelectBuilding?.(null);
    onSelectFeature?.(null);
  };

  const handleVertexDown = (index: number) => (event: ReactPointerEvent<SVGCircleElement>) => {
    if (readOnly || interactivePickMode || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { mode: 'vertex', index };
    onBeforeEdit?.();
    onSelect?.(index);
  };

  const handleLayerDown =
    (layer: SiteLayer) => (event: ReactPointerEvent<SVGImageElement>) => {
      if (readOnly || calibration?.layerId !== layer.id || !onCalibrationPoint) return;
      event.stopPropagation();
      const world = toWorld(event.clientX, event.clientY);
      const image = worldToImage(world, layer);
      if (image.x < 0 || image.y < 0 || image.x > layer.width || image.y > layer.height) return;
      onCalibrationPoint(image);
    };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rawPoint = toWorld(event.clientX, event.clientY);
    const point = snapStep > 0 ? snapCoord(rawPoint, snapStep) : rawPoint;
    onCursor?.(point);
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode === 'pan') {
      setView({
        x: drag.viewX + event.clientX - drag.clientX,
        y: drag.viewY + event.clientY - drag.clientY,
        scale: viewRef.current.scale,
      });
      return;
    }
    if (drag.mode === 'vertex' && onChange) {
      const next = boundary.map((p, i) => (i === drag.index ? { x: point.x, y: point.y } : p));
      onChange(next);
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
  };

  const handleDoubleClick = (event: ReactMouseEvent<SVGPolygonElement>) => {
    if (readOnly || interactivePickMode || !onChange) return;
    const point = toWorld(event.clientX, event.clientY);
    let nearest: { index: number; distance: number; point: XY } | null = null;
    for (let i = 0; i < boundary.length; i += 1) {
      const a = boundary[i]!;
      const b = boundary[(i + 1) % boundary.length]!;
      const candidate = closestPointOnSegment(point, a, b);
      const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y);
      if (!nearest || distance < nearest.distance)
        nearest = { index: i, distance, point: candidate };
    }
    if (!nearest) return;
    const threshold = 14 / viewRef.current.scale;
    if (nearest.distance > threshold) return;
    const inserted = snapStep > 0 ? snapCoord(nearest.point, snapStep) : nearest.point;
    onBeforeEdit?.();
    onChange([
      ...boundary.slice(0, nearest.index + 1),
      inserted,
      ...boundary.slice(nearest.index + 1),
    ]);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isAgentDrawerOpen()) return;
      if (readOnly || selectedIndex === null || !onChange) return;
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (boundary.length <= 3) return;
      event.preventDefault();
      onBeforeEdit?.();
      const next = boundary.filter((_, index) => index !== selectedIndex);
      onChange(next);
      onSelect?.(Math.min(selectedIndex, next.length - 1));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [boundary, onChange, onSelect, readOnly, selectedIndex]);

  const gridLines = useMemo<{ step: number; vertical: number[]; horizontal: number[] }>(() => {
    if (!size.width || !size.height) return { step: 0, vertical: [], horizontal: [] };
    const current = view;
    const step = gridStep(current.scale);
    const minX = -current.x / current.scale;
    const maxX = (size.width - current.x) / current.scale;
    const minY = (current.y - size.height) / current.scale;
    const maxY = current.y / current.scale;
    const startX = Math.floor(minX / step) * step;
    const startY = Math.floor(minY / step) * step;
    const vertical: number[] = [];
    const horizontal: number[] = [];
    for (let x = startX; x <= maxX + step && vertical.length < 400; x += step) vertical.push(x);
    for (let y = startY; y <= maxY + step && horizontal.length < 400; y += step) horizontal.push(y);
    return { step, vertical, horizontal };
  }, [size.height, size.width, view]);

  const axisTicks = useMemo(() => {
    if (!gridLines.step) return { x: [] as number[], y: [] as number[] };
    const period = gridLines.step * 2;
    const pick = (values: number[]) =>
      values.filter((m) => Number.isInteger(m) && m % period === 0);
    return { x: pick(gridLines.vertical), y: pick(gridLines.horizontal) };
  }, [gridLines]);

  const scaleBar = useMemo(() => {
    const candidates = [1, 2, 5, 10, 20, 50, 100, 200];
    const maxPixels = Math.min(180, size.width * 0.35);
    const fitting = candidates.filter(
      (value) => value * view.scale >= 48 && value * view.scale <= maxPixels,
    );
    const meters = fitting.length
      ? fitting[fitting.length - 1]!
      : (candidates.find((value) => value * view.scale <= maxPixels) ?? 1);
    return { meters, pixels: meters * view.scale };
  }, [size.width, view.scale]);

  const edgeLabels = useMemo(() => {
    if (!showDimensions || boundary.length < 3) return [];
    const labels: Array<{ x: number; y: number; text: string }> = [];
    for (let i = 0; i < boundary.length; i += 1) {
      const a = boundary[i]!;
      const b = boundary[(i + 1) % boundary.length]!;
      const worldLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (worldLen * view.scale < 36) continue;
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      labels.push({
        x: view.x + midX * view.scale,
        y: view.y - midY * view.scale,
        text: `${Math.round(worldLen * 10) / 10} m`,
      });
    }
    return labels;
  }, [boundary, showDimensions, view.scale, view.x, view.y]);

  const measureReadout = useMemo(() => {
    if (measurePoints.length !== 2) return null;
    const [p1, p2] = measurePoints as [XY, XY];
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy);
    const angle = Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360 * 10) / 10;
    return {
      midX: view.x + ((p1.x + p2.x) / 2) * view.scale,
      midY: view.y - ((p1.y + p2.y) / 2) * view.scale,
      text: `${Math.round(dist * 100) / 100} m · ${angle}°`,
    };
  }, [measurePoints, view.scale, view.x, view.y]);

  const envVectors = useMemo(() => {
    if (!showEnvOverlay || !boundaryBounds) return null;
    const cx = (boundaryBounds.minX + boundaryBounds.maxX) / 2;
    const cy = (boundaryBounds.minY + boundaryBounds.maxY) / 2;
    const r = Math.max(boundaryBounds.width, boundaryBounds.height) * 0.68 + 8;
    const dirVec = (azDeg: number) => {
      const rad = ((azDeg + northAngle) * Math.PI) / 180;
      return { x: Math.sin(rad), y: Math.cos(rad) };
    };
    const summerFrom = dirVec(environment?.summerWindDeg ?? 135);
    const winterFrom = dirVec(environment?.winterWindDeg ?? 315);
    const southDir = dirVec(180);
    const eastSun = dirVec(115);
    const westSun = dirVec(245);
    return {
      cx,
      cy,
      r,
      summerStart: { x: cx + summerFrom.x * r * 1.15, y: cy + summerFrom.y * r * 1.15 },
      summerEnd: { x: cx + summerFrom.x * r * 0.72, y: cy + summerFrom.y * r * 0.72 },
      winterStart: { x: cx + winterFrom.x * r * 1.15, y: cy + winterFrom.y * r * 1.15 },
      winterEnd: { x: cx + winterFrom.x * r * 0.72, y: cy + winterFrom.y * r * 0.72 },
      sunEast: { x: cx + eastSun.x * r, y: cy + eastSun.y * r },
      sunSouth: { x: cx + southDir.x * r, y: cy + southDir.y * r },
      sunWest: { x: cx + westSun.x * r, y: cy + westSun.y * r },
    };
  }, [boundaryBounds, environment?.summerWindDeg, environment?.winterWindDeg, northAngle, showEnvOverlay]);

  return (
    <svg
      ref={svgRef}
      className={`block h-full w-full touch-none select-none bg-surface ${className}`}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => onCursor?.(null)}
      role="img"
      aria-label="项目场地无限画布"
    >
      <rect
        x={0}
        y={0}
        width={size.width || 1}
        height={size.height || 1}
        fill="transparent"
        className={interactivePickMode ? 'cursor-crosshair' : undefined}
        onPointerDown={handleBackgroundDown}
        onDoubleClick={() => onSelect?.(null)}
      />

      <g transform={`translate(${view.x} ${view.y}) scale(${view.scale} ${-view.scale})`}>
        {gridLines.vertical.map((x) => (
          <line
            key={`gx-${x}`}
            x1={x}
            y1={view.y / view.scale}
            x2={x}
            y2={(view.y - size.height) / view.scale}
            stroke="var(--color-grid)"
            strokeWidth={1 / view.scale}
          />
        ))}
        {gridLines.horizontal.map((y) => (
          <line
            key={`gy-${y}`}
            x1={(0 - view.x) / view.scale}
            y1={y}
            x2={(size.width - view.x) / view.scale}
            y2={y}
            stroke="var(--color-grid)"
            strokeWidth={1 / view.scale}
          />
        ))}

        {visibleLayers.map((layer) => {
          const calibrating = calibration?.layerId === layer.id;
          const active = activeLayerId === layer.id;
          const { scale, rotation, tx, ty } = layer.transform;
          const vectorGroups = vectorGroupsByLayer.get(layer.id) ?? [];
          return (
            <g key={layer.id}>
              {isRasterLayer(layer) ? (
                <g transform={`translate(${tx} ${ty}) rotate(${-rotation}) scale(${scale} ${-scale})`}>
                  {failedImages[layer.url] ? (
                    <>
                      <rect
                        x={0}
                        y={0}
                        width={layer.width}
                        height={layer.height}
                        fill="rgba(180, 120, 40, 0.08)"
                        stroke="var(--color-warning)"
                        strokeWidth={1.5}
                        vectorEffect="non-scaling-stroke"
                        strokeDasharray="6 4"
                        pointerEvents="none"
                      />
                      <text
                        x={layer.width / 2}
                        y={layer.height / 2}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize={Math.max(14, Math.min(layer.width, layer.height) * 0.035)}
                        fill="var(--color-warning)"
                        pointerEvents="none"
                      >
                        底图文件无法加载：{layer.name || '未命名底图'}
                      </text>
                    </>
                  ) : (
                    <image
                      href={layer.url}
                      x={0}
                      y={0}
                      width={layer.width}
                      height={layer.height}
                      opacity={layer.opacity}
                      preserveAspectRatio="none"
                      pointerEvents={calibrating ? 'all' : 'none'}
                      onPointerDown={handleLayerDown(layer)}
                      onLoad={() =>
                        setFailedImages((prev) => {
                          if (!prev[layer.url]) return prev;
                          const next = { ...prev };
                          delete next[layer.url];
                          return next;
                        })
                      }
                      onError={() =>
                        setFailedImages((prev) =>
                          prev[layer.url] ? prev : { ...prev, [layer.url]: true },
                        )
                      }
                    />
                  )}
                  {active ? (
                    <rect
                      x={0}
                      y={0}
                      width={layer.width}
                      height={layer.height}
                      fill="none"
                      stroke="var(--color-cali)"
                      strokeWidth={1.5}
                      vectorEffect="non-scaling-stroke"
                      strokeDasharray="5 4"
                      pointerEvents="none"
                    />
                  ) : null}
                </g>
              ) : null}

              {isVectorLayer(layer) && vectorGroups.length ? (
                <g transform={`translate(${tx} ${ty}) rotate(${-rotation}) scale(${scale})`}>
                  {vectorGroups.map((group) => (
                    <g key={`${layer.id}-${group.name}`}>
                      {group.linePath ? (
                        <path
                          d={group.linePath}
                          fill="none"
                          stroke={group.color}
                          strokeWidth={1.2}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          vectorEffect="non-scaling-stroke"
                          opacity={layer.opacity}
                          pointerEvents="none"
                        />
                      ) : null}
                      {group.pointPath ? (
                        <path
                          d={group.pointPath}
                          fill="none"
                          stroke={group.color}
                          strokeWidth={2.2}
                          strokeLinecap="round"
                          vectorEffect="non-scaling-stroke"
                          opacity={layer.opacity}
                          pointerEvents="none"
                        />
                      ) : null}
                    </g>
                  ))}
                </g>
              ) : null}

              {active && !isRasterLayer(layer) ? (
                (() => {
                  const bounds = layerWorldBounds(layer);
                  return (
                    <rect
                      x={bounds.minX}
                      y={bounds.minY}
                      width={Math.max(bounds.width, 0.01)}
                      height={Math.max(bounds.height, 0.01)}
                      fill="none"
                      stroke="var(--color-cali)"
                      strokeWidth={1.5 / view.scale}
                      strokeDasharray={`${5 / view.scale} ${4 / view.scale}`}
                      pointerEvents="none"
                    />
                  );
                })()
              ) : null}
            </g>
          );
        })}

        {/* 周边建筑轮廓 */}
        {contextBuildings.map((b) => {
          const isSel = b.id === selectedBuildingId;
          return (
            <polygon
              key={`ctx-bldg-${b.id}`}
              points={pointsAttr(b.polygon)}
              fill={isSel ? 'rgba(37, 99, 235, 0.16)' : 'rgba(100, 116, 139, 0.18)'}
              stroke={isSel ? 'var(--color-accent)' : '#64748b'}
              strokeWidth={(isSel ? 1.8 : 1.2) / view.scale}
              className="cursor-pointer"
              onPointerDown={(e) => {
                if (interactivePickMode) return;
                e.stopPropagation();
                onSelectBuilding?.(b.id);
              }}
            />
          );
        })}

        {/* 正在描摹的周边建筑草图 */}
        {buildingDraftPoints.length > 0 ? (
          <g pointerEvents="none">
            <polyline
              points={pointsAttr(buildingDraftPoints)}
              fill="rgba(37, 99, 235, 0.08)"
              stroke="var(--color-accent)"
              strokeDasharray={`${4 / view.scale} ${3 / view.scale}`}
              strokeWidth={1.5 / view.scale}
            />
            {buildingDraftPoints.map((pt, idx) => (
              <circle
                key={`bldg-draft-${idx}`}
                cx={pt.x}
                cy={pt.y}
                r={4.5 / view.scale}
                fill="var(--color-accent)"
                stroke="var(--color-surface)"
                strokeWidth={1.2 / view.scale}
              />
            ))}
          </g>
        ) : null}

        {/* 自然环境分析叠加：日照轨迹 + 冬夏季风向 */}
        {envVectors ? (
          <g pointerEvents="none">
            <path
              d={`M ${envVectors.sunEast.x} ${envVectors.sunEast.y} Q ${envVectors.sunSouth.x} ${envVectors.sunSouth.y} ${envVectors.sunWest.x} ${envVectors.sunWest.y}`}
              fill="none"
              stroke="#d97706"
              strokeWidth={1.5 / view.scale}
              strokeDasharray={`${6 / view.scale} ${4 / view.scale}`}
              opacity={0.78}
            />
            <circle
              cx={envVectors.sunSouth.x}
              cy={envVectors.sunSouth.y}
              r={5 / view.scale}
              fill="#f59e0b"
              stroke="var(--color-surface)"
              strokeWidth={1.2 / view.scale}
            />
            {/* 夏季风箭头（青绿） */}
            <line
              x1={envVectors.summerStart.x}
              y1={envVectors.summerStart.y}
              x2={envVectors.summerEnd.x}
              y2={envVectors.summerEnd.y}
              stroke="#0d9488"
              strokeWidth={2 / view.scale}
            />
            <circle
              cx={envVectors.summerEnd.x}
              cy={envVectors.summerEnd.y}
              r={3.5 / view.scale}
              fill="#0d9488"
            />
            {/* 冬季风箭头（灰蓝） */}
            <line
              x1={envVectors.winterStart.x}
              y1={envVectors.winterStart.y}
              x2={envVectors.winterEnd.x}
              y2={envVectors.winterEnd.y}
              stroke="#475569"
              strokeWidth={2 / view.scale}
              strokeDasharray={`${4 / view.scale} ${2 / view.scale}`}
            />
            <circle
              cx={envVectors.winterEnd.x}
              cy={envVectors.winterEnd.y}
              r={3.5 / view.scale}
              fill="#475569"
            />
          </g>
        ) : null}

        {calibration
          ? (() => {
              const layer = layers.find((candidate) => candidate.id === calibration.layerId);
              if (!layer) return null;
              const points = calibration.points.map((point) => imageToWorld(point, layer));
              return (
                <>
                  {points.length === 2 ? (
                    <line
                      x1={points[0]!.x}
                      y1={points[0]!.y}
                      x2={points[1]!.x}
                      y2={points[1]!.y}
                      stroke="var(--color-cali)"
                      strokeDasharray={`${5 / view.scale} ${4 / view.scale}`}
                      strokeWidth={1.2 / view.scale}
                      pointerEvents="none"
                    />
                  ) : null}
                  {points.map((world, index) => (
                    <circle
                      key={`calibration-${index}`}
                      cx={world.x}
                      cy={world.y}
                      r={6 / view.scale}
                      fill="var(--color-cali)"
                      stroke="var(--color-surface)"
                      strokeWidth={1.2 / view.scale}
                      pointerEvents="none"
                    />
                  ))}
                </>
              );
            })()
          : null}

        {contourPath ? (
          <path
            d={contourPath}
            fill="none"
            stroke="rgba(154, 107, 58, 0.72)"
            strokeWidth={1}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        ) : null}

        {visibleSpots.length ? (
          <g pointerEvents="none">
            {visibleSpots.slice(0, 500).map((spot, index) => {
              const arm = 3.5 / view.scale;
              return (
                <g key={`spot-${index}`}>
                  <line
                    x1={spot.x - arm}
                    y1={spot.y}
                    x2={spot.x + arm}
                    y2={spot.y}
                    stroke="#8c5a2b"
                    strokeWidth={1.1}
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1={spot.x}
                    y1={spot.y - arm}
                    x2={spot.x}
                    y2={spot.y + arm}
                    stroke="#8c5a2b"
                    strokeWidth={1.1}
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
          </g>
        ) : null}

        {displayExtent.length >= 3 ? (
          <polygon
            points={pointsAttr(displayExtent)}
            fill="none"
            stroke="var(--color-faint)"
            strokeDasharray={`${6 / view.scale} ${4 / view.scale}`}
            strokeWidth={1 / view.scale}
            pointerEvents="none"
          />
        ) : null}

        {holes.map((hole, index) => (
          <polygon
            key={`hole-${index}`}
            points={pointsAttr(hole)}
            fill="var(--color-surface)"
            stroke="var(--color-faint)"
            strokeDasharray={`${5 / view.scale} ${4 / view.scale}`}
            strokeWidth={1.2 / view.scale}
            pointerEvents="none"
          />
        ))}

        {showSetbacks && setbackPolygon && setbackPolygon.length >= 3 ? (
          <polygon
            points={pointsAttr(setbackPolygon)}
            fill="rgba(180, 100, 20, 0.06)"
            stroke="var(--color-warning)"
            strokeDasharray={`${5 / view.scale} ${3 / view.scale}`}
            strokeWidth={1.3 / view.scale}
            pointerEvents="none"
          />
        ) : null}

        <polygon
          points={pointsAttr(boundary)}
          fill="rgba(28, 27, 24, 0.06)"
          stroke="var(--color-ink)"
          strokeWidth={1.5 / view.scale}
          vectorEffect="non-scaling-stroke"
          className={readOnly ? 'cursor-grab' : 'cursor-crosshair'}
          pointerEvents={calibration ? 'none' : 'auto'}
          onPointerDown={handleBackgroundDown}
          onDoubleClick={handleDoubleClick}
        />

        {/* 场地要素（景点 / 焦点 / 保留物 / 可改造物） */}
        {features.map((f) => {
          const color = FEATURE_COLORS[f.kind];
          const isSel = f.id === selectedFeatureId;
          const r = f.radius && f.radius > 0 ? f.radius : 0;
          return (
            <g
              key={`feat-${f.id}`}
              className="cursor-pointer"
              onPointerDown={(e) => {
                if (interactivePickMode) return;
                e.stopPropagation();
                onSelectFeature?.(f.id);
              }}
            >
              {r > 0 ? (
                <circle
                  cx={f.x}
                  cy={f.y}
                  r={r}
                  fill={color}
                  fillOpacity={isSel ? 0.14 : 0.07}
                  stroke={color}
                  strokeDasharray={`${4 / view.scale} ${3 / view.scale}`}
                  strokeWidth={(isSel ? 1.5 : 1) / view.scale}
                />
              ) : null}
              <circle
                cx={f.x}
                cy={f.y}
                r={(isSel ? 6.5 : 5) / view.scale}
                fill={color}
                stroke="var(--color-surface)"
                strokeWidth={1.5 / view.scale}
              />
            </g>
          );
        })}

        {measurePoints.length > 0 ? (
          <g pointerEvents="none">
            {measurePoints.length === 2 ? (
              <line
                x1={measurePoints[0]!.x}
                y1={measurePoints[0]!.y}
                x2={measurePoints[1]!.x}
                y2={measurePoints[1]!.y}
                stroke="var(--color-accent)"
                strokeDasharray={`${5 / view.scale} ${3 / view.scale}`}
                strokeWidth={1.6 / view.scale}
              />
            ) : null}
            {measurePoints.map((pt, idx) => (
              <circle
                key={`measure-${idx}`}
                cx={pt.x}
                cy={pt.y}
                r={5 / view.scale}
                fill="var(--color-accent)"
                stroke="var(--color-surface)"
                strokeWidth={1.4 / view.scale}
              />
            ))}
          </g>
        ) : null}

        {!readOnly && !calibration && !interactivePickMode
          ? boundary.map((point, index) => {
              const selected = index === selectedIndex;
              return (
                <circle
                  key={`${index}-${point.x}-${point.y}`}
                  cx={point.x}
                  cy={point.y}
                  r={(selected ? 6 : 4.5) / view.scale}
                  fill={selected ? 'var(--color-ink)' : 'var(--color-surface)'}
                  stroke="var(--color-ink)"
                  strokeWidth={1.2 / view.scale}
                  className="cursor-move"
                  onPointerDown={handleVertexDown(index)}
                />
              );
            })
          : null}
      </g>

      <g transform={`translate(${Math.max(32, size.width - 44)} 38)`} pointerEvents="none">
        <g transform={`rotate(${northAngle})`}>
          <line x1={0} y1={20} x2={0} y2={-18} stroke="var(--color-ink)" strokeWidth={1.4} />
          <path d="M0 -22 L-4.5 -12 L0 -15 L4.5 -12 Z" fill="var(--color-ink)" />
        </g>
        <text x={0} y={34} textAnchor="middle" fontSize={10} fill="var(--color-faint)">
          N
        </text>
      </g>

      {/* 屏幕空间标注层：轴刻度、边长、周边建筑标签、场地要素名称、环境图例与测距读数 */}
      <g pointerEvents="none">
        {axisTicks.x.map((m) => (
          <text
            key={`tick-x-${m}`}
            x={view.x + m * view.scale}
            y={Math.max(32, size.height - 6)}
            textAnchor="middle"
            fontSize={9}
            fill="var(--color-faint)"
          >
            {Math.round(m)}
          </text>
        ))}
        {axisTicks.y.map((m) => (
          <text
            key={`tick-y-${m}`}
            x={8}
            y={view.y - m * view.scale}
            textAnchor="end"
            fontSize={9}
            fill="var(--color-faint)"
          >
            {Math.round(m)}
          </text>
        ))}
        {edgeLabels.map((label, index) => (
          <g key={`edge-len-${index}`} transform={`translate(${label.x} ${label.y})`}>
            <rect
              x={-22}
              y={-8}
              width={44}
              height={15}
              rx={4}
              fill="var(--color-surface)"
              stroke="var(--color-line)"
              strokeWidth={0.8}
              opacity={0.92}
            />
            <text x={0} y={3} textAnchor="middle" fontSize={9} fill="var(--color-muted)">
              {label.text}
            </text>
          </g>
        ))}
        {contextBuildings.map((b) => {
          const c = polygonCentroid(b.polygon);
          if (!c) return null;
          const sx = view.x + c.x * view.scale;
          const sy = view.y - c.y * view.scale;
          return (
            <text
              key={`ctx-lbl-${b.id}`}
              x={sx}
              y={sy + 3}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={600}
              fill="#475569"
            >
              {b.name} · {b.height}m
            </text>
          );
        })}
        {features.map((f) => {
          const sx = view.x + f.x * view.scale;
          const sy = view.y - f.y * view.scale - 9;
          return (
            <text
              key={`feat-lbl-${f.id}`}
              x={sx}
              y={sy}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={600}
              fill={FEATURE_COLORS[f.kind]}
            >
              {f.name}
            </text>
          );
        })}
        {envVectors ? (
          <>
            <text
              x={view.x + envVectors.summerStart.x * view.scale}
              y={view.y - envVectors.summerStart.y * view.scale - 6}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={600}
              fill="#0d9488"
            >
              夏风
            </text>
            <text
              x={view.x + envVectors.winterStart.x * view.scale}
              y={view.y - envVectors.winterStart.y * view.scale - 6}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={600}
              fill="#475569"
            >
              冬风
            </text>
            <text
              x={view.x + envVectors.sunSouth.x * view.scale}
              y={view.y - envVectors.sunSouth.y * view.scale + 14}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={600}
              fill="#d97706"
            >
              主采光日照面
            </text>
          </>
        ) : null}
        {measureReadout ? (
          <g transform={`translate(${measureReadout.midX} ${measureReadout.midY - 14})`}>
            <rect
              x={-52}
              y={-9}
              width={104}
              height={18}
              rx={5}
              fill="var(--color-accent)"
              opacity={0.95}
            />
            <text
              x={0}
              y={3.5}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={600}
              fill="var(--color-surface)"
            >
              {measureReadout.text}
            </text>
          </g>
        ) : null}
        {visibleSpots.slice(0, 120).map((spot, index) => {
          const zText = Math.round(spot.z * 100) / 100;
          return (
            <text
              key={`spot-label-${index}`}
              x={view.x + spot.x * view.scale + 5}
              y={view.y - spot.y * view.scale - 4}
              fontSize={9}
              fill="#7c4f24"
            >
              {zText >= 0 ? `+${zText}` : zText}
            </text>
          );
        })}
      </g>

      <g transform={`translate(18 ${Math.max(32, size.height - 28)})`} pointerEvents="none">
        <line x1={0} y1={0} x2={scaleBar.pixels} y2={0} stroke="var(--color-faint)" strokeWidth={1.2} />
        <line x1={0} y1={-3} x2={0} y2={3} stroke="var(--color-faint)" strokeWidth={1.2} />
        <line
          x1={scaleBar.pixels}
          y1={-3}
          x2={scaleBar.pixels}
          y2={3}
          stroke="var(--color-faint)"
          strokeWidth={1.2}
        />
        <text x={0} y={-8} fontSize={10} fill="var(--color-faint)">
          {scaleBar.meters} m
        </text>
      </g>

      <g transform={`translate(18 24)`} pointerEvents="none">
        <text fontSize={10} fill="var(--color-faint)">
          面积 {Math.round(polygonArea(boundary) * 10) / 10} ㎡ · 周长{' '}
          {Math.round(polygonPerimeter(boundary) * 10) / 10} m
          {gridLines.step ? ` · 网格 ${gridLines.step} m · Y↑` : ''}
        </text>
      </g>
    </svg>
  );
}
