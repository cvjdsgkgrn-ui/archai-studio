// 场地地形基础：高程点 CSV 解析、DXF Z 高程提取、高差/坡度统计与 IDW 高程插值。
//
// 纯函数、无 DOM、零外部依赖；所有坐标均为场地米制世界坐标（Y 向上，Z 为米制标高）。
import type { SiteLayer, Terrain } from '../schemas/site.js';
import type { XY } from './geometry.js';
import { vectorToWorld } from './layer.js';

const MAX_SPOT_LEVELS = 5000;
const MAX_CONTOURS = 5000;
const MAX_CONTOUR_POINTS = 5000;
const EPS = 1e-9;

export type TerrainSpotLevel = Terrain['spotLevels'][number];
export type TerrainContour = Terrain['contours'][number];

export interface TerrainStats {
  spotCount: number;
  contourCount: number;
  minElevation: number | null;
  maxElevation: number | null;
  relief: number;
  maxSpan: number;
  avgSlopePercent: number | null;
  slopeGrade: 'flat' | 'gentle' | 'moderate' | 'steep' | 'unknown';
  warnings: string[];
}

export interface CsvSpotParseResult {
  spotLevels: TerrainSpotLevel[];
  skipped: number;
  warnings: string[];
}

export interface VectorTerrainExtractResult {
  contours: TerrainContour[];
  spotLevels: TerrainSpotLevel[];
  skippedZero: number;
  warnings: string[];
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** 汇总地形标高范围、高差 ΔZ、估算平均坡度与常见总图风险提示。 */
export function summarizeTerrain(terrain: Terrain | null | undefined): TerrainStats {
  const spots = terrain?.spotLevels ?? [];
  const contours = terrain?.contours ?? [];
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const trackXY = (x: number, y: number): void => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };

  for (const spot of spots) {
    if (!Number.isFinite(spot.z)) continue;
    minZ = Math.min(minZ, spot.z);
    maxZ = Math.max(maxZ, spot.z);
    trackXY(spot.x, spot.y);
  }

  for (const contour of contours) {
    if (!Number.isFinite(contour.elevation)) continue;
    minZ = Math.min(minZ, contour.elevation);
    maxZ = Math.max(maxZ, contour.elevation);
    for (const pt of contour.points) trackXY(pt.x, pt.y);
  }

  if (!Number.isFinite(minZ) || !Number.isFinite(maxZ)) {
    return {
      spotCount: spots.length,
      contourCount: contours.length,
      minElevation: null,
      maxElevation: null,
      relief: 0,
      maxSpan: 0,
      avgSlopePercent: null,
      slopeGrade: 'unknown',
      warnings: [],
    };
  }

  const relief = Math.max(0, maxZ - minZ);
  const maxSpan =
    Number.isFinite(minX) && Number.isFinite(minY)
      ? Math.hypot(maxX - minX, maxY - minY)
      : 0;
  const avgSlopePercent = maxSpan > 0.5 ? (relief / maxSpan) * 100 : null;

  let slopeGrade: TerrainStats['slopeGrade'] = 'unknown';
  if (avgSlopePercent !== null) {
    if (avgSlopePercent < 2) slopeGrade = 'flat';
    else if (avgSlopePercent < 5) slopeGrade = 'gentle';
    else if (avgSlopePercent < 10) slopeGrade = 'moderate';
    else slopeGrade = 'steep';
  }

  const warnings: string[] = [];
  if (relief >= 3) {
    warnings.push(
      `场地高差达 ${round3(relief)} m，总图排布需考虑台地、挡土墙或半地下室消化高差。`,
    );
  }
  if (avgSlopePercent !== null && avgSlopePercent >= 8) {
    warnings.push(
      `估算平均坡度 ${Math.round(avgSlopePercent * 10) / 10}%，无障碍坡道（≤8.33%）与车行出入口需专门放坡处理。`,
    );
  }

  return {
    spotCount: spots.length,
    contourCount: contours.length,
    minElevation: round3(minZ),
    maxElevation: round3(maxZ),
    relief: round3(relief),
    maxSpan: round3(maxSpan),
    avgSlopePercent: avgSlopePercent === null ? null : Math.round(avgSlopePercent * 10) / 10,
    slopeGrade,
    warnings,
  };
}

/**
 * 解析高程点 CSV / TSV / 空格分隔文本。
 * 支持 `x,y,z` 以及带编号列的 `id,x,y,z`；自动跳过表头与 `#` 注释行。
 */
export function parseSpotLevelsCsv(
  text: string,
  options: { maxPoints?: number } = {},
): CsvSpotParseResult {
  const maxPoints = Math.max(1, Math.min(MAX_SPOT_LEVELS, options.maxPoints ?? MAX_SPOT_LEVELS));
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = clean.split('\n');
  const spotLevels: TerrainSpotLevel[] = [];
  const warnings: string[] = [];
  let skipped = 0;
  let truncated = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!.trim();
    if (!line || line.startsWith('#')) continue;
    const cols = line
      .split(/[\t,;]+|\s+/)
      .map((cell) => cell.trim())
      .filter(Boolean);
    if (cols.length < 3) {
      skipped += 1;
      continue;
    }

    const n0 = Number(cols[0]);
    const n1 = Number(cols[1]);
    const n2 = Number(cols[2]);
    let x: number;
    let y: number;
    let z: number;

    if (Number.isFinite(n0) && Number.isFinite(n1) && Number.isFinite(n2)) {
      x = n0;
      y = n1;
      z = n2;
    } else if (cols.length >= 4) {
      const n3 = Number(cols[3]);
      if (Number.isFinite(n1) && Number.isFinite(n2) && Number.isFinite(n3)) {
        x = n1;
        y = n2;
        z = n3;
      } else {
        skipped += 1;
        continue;
      }
    } else {
      skipped += 1;
      continue;
    }

    if (spotLevels.length >= maxPoints) {
      truncated += 1;
      continue;
    }
    spotLevels.push({ x: round3(x), y: round3(y), z: round3(z) });
  }

  if (truncated > 0) {
    warnings.push(`高程点超过 ${maxPoints} 个上限，已截断 ${truncated} 个。`);
  }
  if (spotLevels.length === 0) {
    warnings.push('未解析出有效的高程点，请确认每行为 x, y, z 数值。');
  }
  return { spotLevels, skipped, warnings };
}

/**
 * 从已加载几何的矢量底图（如 DXF 地形图）中按 Z 标高提取等高线与高程点。
 * 默认跳过 z=0 的平面图元，避免把普通二维道路/建筑线误当成等高线。
 */
export function extractTerrainFromVectorLayer(
  layer: SiteLayer,
  options: { elevationScale?: number; includeZero?: boolean } = {},
): VectorTerrainExtractResult {
  const elevationScale =
    options.elevationScale ?? layer.vectorSource?.unitScale ?? layer.transform.scale;
  const includeZero = options.includeZero ?? false;
  const visibleNames = layer.vectorLayers.length
    ? new Set(layer.vectorLayers.filter((item) => item.visible).map((item) => item.name))
    : null;

  const contours: TerrainContour[] = [];
  const spotLevels: TerrainSpotLevel[] = [];
  const warnings: string[] = [];
  let skippedZero = 0;
  let truncatedContours = 0;
  let truncatedSpots = 0;

  for (const entity of layer.vectors) {
    if (visibleNames && !visibleNames.has(entity.layer)) continue;
    if (entity.elevation === null || !Number.isFinite(entity.elevation)) continue;
    if (!includeZero && Math.abs(entity.elevation) < EPS) {
      skippedZero += 1;
      continue;
    }
    const elev = round3(entity.elevation * elevationScale);
    if (!Number.isFinite(elev)) continue;

    if (entity.type === 'point') {
      const pt = entity.points[0];
      if (!pt) continue;
      if (spotLevels.length >= MAX_SPOT_LEVELS) {
        truncatedSpots += 1;
        continue;
      }
      const world = vectorToWorld(pt, layer);
      spotLevels.push({ x: round3(world.x), y: round3(world.y), z: elev });
    } else if ((entity.type === 'line' || entity.type === 'polyline') && entity.points.length >= 2) {
      if (contours.length >= MAX_CONTOURS) {
        truncatedContours += 1;
        continue;
      }
      const rawPoints =
        entity.closed && entity.points.length >= 3
          ? [...entity.points, entity.points[0]!]
          : entity.points;
      const worldPoints = rawPoints
        .slice(0, MAX_CONTOUR_POINTS)
        .map((pt) => {
          const w = vectorToWorld(pt, layer);
          return { x: round3(w.x), y: round3(w.y) };
        });
      if (worldPoints.length >= 2) {
        contours.push({ elevation: elev, points: worldPoints });
      }
    }
  }

  if (truncatedContours > 0) {
    warnings.push(`等高线超过 ${MAX_CONTOURS} 条上限，已截断 ${truncatedContours} 条。`);
  }
  if (truncatedSpots > 0) {
    warnings.push(`高程点超过 ${MAX_SPOT_LEVELS} 个上限，已截断 ${truncatedSpots} 个。`);
  }
  if (contours.length === 0 && spotLevels.length === 0) {
    warnings.push(
      skippedZero > 0
        ? `可见矢量图层中仅有 ${skippedZero} 条 Z=0 的平面图元，未检测到非零地形高程。`
        : '可见矢量图层中未检测到带 Z 高程的图元。',
    );
  }

  return { contours, spotLevels, skippedZero, warnings };
}

/**
 * 反距离加权（IDW, p=2）估算任意点的高程，用于画布悬停实时读数。
 * 综合高程点与等高线采样顶点，最多取最近 8 个样本。
 */
export function interpolateElevation(
  point: XY,
  terrain: Terrain | null | undefined,
): number | null {
  if (!terrain) return null;
  const samples: { d2: number; z: number }[] = [];

  for (const spot of terrain.spotLevels) {
    const dx = spot.x - point.x;
    const dy = spot.y - point.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < EPS) return spot.z;
    samples.push({ d2, z: spot.z });
  }

  for (const contour of terrain.contours) {
    // 稀疏抽样超长等高线，避免鼠标移动时遍历数万顶点。
    const step = Math.max(1, Math.floor(contour.points.length / 40));
    for (let i = 0; i < contour.points.length; i += step) {
      const pt = contour.points[i]!;
      const dx = pt.x - point.x;
      const dy = pt.y - point.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < EPS) return contour.elevation;
      samples.push({ d2, z: contour.elevation });
    }
  }

  if (!samples.length) return null;
  samples.sort((a, b) => a.d2 - b.d2);
  const k = Math.min(8, samples.length);
  let weightedSum = 0;
  let weightTotal = 0;
  for (let i = 0; i < k; i += 1) {
    const w = 1 / samples[i]!.d2;
    weightedSum += w * samples[i]!.z;
    weightTotal += w;
  }
  return weightTotal > EPS ? round3(weightedSum / weightTotal) : null;
}
