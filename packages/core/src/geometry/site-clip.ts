// 不规则场地红线与内洞裁剪：纯几何，零外部依赖。
//
// 坐标约定：
// - 场地 boundary / holes：世界米制坐标，X 向东、Y 向北（向上）。
// - 分区 zone（x/y/w/h 与 polygon）：0–100 归一化坐标，X 自西向东、Y 自北向南（向下）。
// 本模块负责两套坐标的精确互转，以及矩形分区对任意简单多边形（含凹多边形）与内洞的裁剪。
import { clamp, round } from '../schemas/common.js';
import type { Zone } from '../schemas/zoning.js';
import {
  boundsOfPoints,
  closestPointOnSegment,
  pointInPolygon,
  pointInSite,
  polygonArea,
  type Bounds,
  type XY,
} from '../site/geometry.js';

const EPS = 1e-6;
const MIN_ZONE_NORM_AREA = 25; // 小于包围盒 0.25% 的碎块直接丢弃

export interface NormalizedSite {
  bounds: Bounds;
  boundary: XY[];
  holes: XY[][];
  isAxisAlignedRect: boolean;
}

function isRectBoundary(normBoundary: readonly XY[]): boolean {
  if (normBoundary.length !== 4) return false;
  const tol = 0.05;
  let hasTL = false;
  let hasTR = false;
  let hasBR = false;
  let hasBL = false;
  for (const p of normBoundary) {
    const left = Math.abs(p.x) <= tol;
    const right = Math.abs(p.x - 100) <= tol;
    const top = Math.abs(p.y) <= tol;
    const bottom = Math.abs(p.y - 100) <= tol;
    if (left && top) hasTL = true;
    else if (right && top) hasTR = true;
    else if (right && bottom) hasBR = true;
    else if (left && bottom) hasBL = true;
    else return false;
  }
  return hasTL && hasTR && hasBR && hasBL;
}

/**
 * 将世界坐标（米、Y 向上）的场地边界与内洞映射到分区 0–100 归一化坐标（Y 向下）。
 * 以 boundary 外接框为基准，自动兼容非零原点（DXF / SVG 导入或拖移后的场地）。
 */
export function normalizeSiteToZoning(
  boundary: readonly XY[],
  holes: readonly (readonly XY[])[] = [],
): NormalizedSite | null {
  if (boundary.length < 3) return null;
  const bounds = boundsOfPoints(boundary);
  if (!bounds || bounds.width <= EPS || bounds.height <= EPS) return null;

  const toNorm = (p: XY): XY => ({
    x: round(((p.x - bounds.minX) / bounds.width) * 100, 3),
    y: round(((bounds.maxY - p.y) / bounds.height) * 100, 3),
  });

  const normBoundary = boundary.map(toNorm);
  const normHoles = holes
    .filter((ring) => ring.length >= 3)
    .map((ring) => ring.map(toNorm));

  return {
    bounds,
    boundary: normBoundary,
    holes: normHoles,
    isAxisAlignedRect: normHoles.length === 0 && isRectBoundary(normBoundary),
  };
}

function clipHalfPlane(
  pts: readonly XY[],
  inside: (p: XY) => boolean,
  intersect: (a: XY, b: XY) => XY,
): XY[] {
  if (!pts.length) return [];
  const out: XY[] = [];
  let prev = pts[pts.length - 1]!;
  let prevIn = inside(prev);
  for (const curr of pts) {
    const currIn = inside(curr);
    if (currIn) {
      if (!prevIn) out.push(intersect(prev, curr));
      out.push(curr);
    } else if (prevIn) {
      out.push(intersect(prev, curr));
    }
    prev = curr;
    prevIn = currIn;
  }
  return out;
}

function cleanPolygon(pts: readonly XY[]): XY[] {
  const dedup: XY[] = [];
  for (const p of pts) {
    const last = dedup[dedup.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-4) {
      dedup.push({ x: round(p.x, 2), y: round(p.y, 2) });
    }
  }
  if (dedup.length > 1) {
    const first = dedup[0]!;
    const last = dedup[dedup.length - 1]!;
    if (Math.hypot(first.x - last.x, first.y - last.y) <= 1e-4) dedup.pop();
  }
  if (dedup.length < 3) return [];

  // 去掉共线冗余顶点，保持多边形简洁
  const out: XY[] = [];
  const n = dedup.length;
  for (let i = 0; i < n; i += 1) {
    const a = dedup[(i - 1 + n) % n]!;
    const b = dedup[i]!;
    const c = dedup[(i + 1) % n]!;
    const cross = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    if (cross > 1e-4) out.push(b);
  }
  return out.length >= 3 ? out : dedup;
}

interface NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Sutherland–Hodgman 裁剪：将任意简单多边形（含凹多边形）裁剪到轴对齐矩形内。
 * 因为裁剪窗口（矩形）是凸的，对凹多边形同样精确。
 */
export function clipPolygonToRect(polygon: readonly XY[], rect: NormRect): XY[] {
  if (polygon.length < 3 || rect.w <= EPS || rect.h <= EPS) return [];
  const left = rect.x;
  const right = rect.x + rect.w;
  const top = rect.y;
  const bottom = rect.y + rect.h;

  let pts = [...polygon];
  // 1. x >= left
  pts = clipHalfPlane(
    pts,
    (p) => p.x >= left - EPS,
    (a, b) => {
      const dx = b.x - a.x;
      const t = Math.abs(dx) <= EPS ? 0 : (left - a.x) / dx;
      return { x: left, y: a.y + t * (b.y - a.y) };
    },
  );
  // 2. x <= right
  pts = clipHalfPlane(
    pts,
    (p) => p.x <= right + EPS,
    (a, b) => {
      const dx = b.x - a.x;
      const t = Math.abs(dx) <= EPS ? 0 : (right - a.x) / dx;
      return { x: right, y: a.y + t * (b.y - a.y) };
    },
  );
  // 3. y >= top
  pts = clipHalfPlane(
    pts,
    (p) => p.y >= top - EPS,
    (a, b) => {
      const dy = b.y - a.y;
      const t = Math.abs(dy) <= EPS ? 0 : (top - a.y) / dy;
      return { x: a.x + t * (b.x - a.x), y: top };
    },
  );
  // 4. y <= bottom
  pts = clipHalfPlane(
    pts,
    (p) => p.y <= bottom + EPS,
    (a, b) => {
      const dy = b.y - a.y;
      const t = Math.abs(dy) <= EPS ? 0 : (bottom - a.y) / dy;
      return { x: a.x + t * (b.x - a.x), y: bottom };
    },
  );

  return cleanPolygon(pts);
}

function rectOverlapsHole(rect: NormRect, hole: readonly XY[]): boolean {
  const overlap = clipPolygonToRect(hole, rect);
  return overlap.length >= 3 && polygonArea(overlap) > 0.5;
}

function pickHoleFreeCandidate(
  rect: NormRect,
  sitePoly: readonly XY[],
  holes: readonly (readonly XY[])[],
  depth = 0,
): { poly: XY[]; area: number; avoided: boolean } {
  const hitIndex = holes.findIndex((hole) => rectOverlapsHole(rect, hole));
  if (hitIndex < 0 || depth >= 4) {
    const poly = clipPolygonToRect(sitePoly, rect);
    return { poly, area: polygonArea(poly), avoided: depth > 0 };
  }

  const holeBounds = boundsOfPoints(holes[hitIndex]!);
  if (!holeBounds) {
    const poly = clipPolygonToRect(sitePoly, rect);
    return { poly, area: polygonArea(poly), avoided: depth > 0 };
  }

  const candidates: NormRect[] = [];
  if (holeBounds.minX - rect.x >= 1) {
    candidates.push({ x: rect.x, y: rect.y, w: holeBounds.minX - rect.x, h: rect.h });
  }
  if (rect.x + rect.w - holeBounds.maxX >= 1) {
    candidates.push({
      x: holeBounds.maxX,
      y: rect.y,
      w: rect.x + rect.w - holeBounds.maxX,
      h: rect.h,
    });
  }
  if (holeBounds.minY - rect.y >= 1) {
    candidates.push({ x: rect.x, y: rect.y, w: rect.w, h: holeBounds.minY - rect.y });
  }
  if (rect.y + rect.h - holeBounds.maxY >= 1) {
    candidates.push({
      x: rect.x,
      y: holeBounds.maxY,
      w: rect.w,
      h: rect.y + rect.h - holeBounds.maxY,
    });
  }

  let best: { poly: XY[]; area: number; avoided: boolean } = {
    poly: [],
    area: 0,
    avoided: true,
  };
  for (const cand of candidates) {
    const res = pickHoleFreeCandidate(cand, sitePoly, holes, depth + 1);
    if (res.area > best.area) best = res;
  }
  return best;
}

/**
 * 将一组 0–100 归一化分区裁剪到不规则场地红线内并避让内洞。
 * - 若场地本身是无洞轴对齐矩形，原样返回，保证旧基准逐字节一致。
 * - 被裁剪的分区附带精确 polygon、更新后的紧致外接框 (x,y,w,h) 与真实多边形面积 (m²)。
 */
export function clipZonesToSite<T extends Zone>(
  zones: readonly T[],
  boundary: readonly XY[],
  holes: readonly (readonly XY[])[] = [],
): {
  zones: T[];
  clippedCount: number;
  droppedCount: number;
  holeAvoidedCount: number;
} {
  const norm = normalizeSiteToZoning(boundary, holes);
  if (!norm || norm.isAxisAlignedRect) {
    return {
      zones: [...zones],
      clippedCount: 0,
      droppedCount: 0,
      holeAvoidedCount: 0,
    };
  }

  const bboxArea = norm.bounds.width * norm.bounds.height;
  const result: T[] = [];
  let clippedCount = 0;
  let droppedCount = 0;
  let holeAvoidedCount = 0;

  for (const zone of zones) {
    const rect: NormRect = { x: zone.x, y: zone.y, w: zone.w, h: zone.h };
    const rectArea = rect.w * rect.h;
    const { poly, area: polyNormArea, avoided } = pickHoleFreeCandidate(
      rect,
      norm.boundary,
      norm.holes,
    );

    if (poly.length < 3 || polyNormArea < MIN_ZONE_NORM_AREA) {
      droppedCount += 1;
      continue;
    }

    const pBounds = boundsOfPoints(poly);
    if (!pBounds) {
      droppedCount += 1;
      continue;
    }

    const w = clamp(round(pBounds.width, 2), 1, 100);
    const h = clamp(round(pBounds.height, 2), 1, 100);
    const x = clamp(round(pBounds.minX, 2), 0, 100 - w);
    const y = clamp(round(pBounds.minY, 2), 0, 100 - h);
    const realArea = round((polyNormArea / 10000) * bboxArea, 1);

    const shapeChanged =
      avoided ||
      poly.length !== 4 ||
      Math.abs(polyNormArea - rectArea) > 1 ||
      Math.abs(x - zone.x) > 0.1 ||
      Math.abs(y - zone.y) > 0.1 ||
      Math.abs(w - zone.w) > 0.1 ||
      Math.abs(h - zone.h) > 0.1;

    if (avoided) holeAvoidedCount += 1;
    if (shapeChanged) clippedCount += 1;

    result.push({
      ...zone,
      x,
      y,
      w,
      h,
      area: realArea,
      ...(shapeChanged ? { polygon: poly } : { polygon: undefined }),
    });
  }

  return { zones: result, clippedCount, droppedCount, holeAvoidedCount };
}

/**
 * 判断单个分区是否超出场地边界或侵入内洞（支持多边形分区与普通矩形分区）。
 * 以 boundary 外接框对齐原点，修复非零原点场地的误报。
 */
export function zoneExceedsSite(
  zone: Pick<Zone, 'x' | 'y' | 'w' | 'h' | 'polygon'>,
  boundary: readonly XY[],
  holes: readonly (readonly XY[])[] = [],
): boolean {
  if (boundary.length < 3) return false;
  const bounds = boundsOfPoints(boundary);
  if (!bounds || bounds.width <= EPS || bounds.height <= EPS) return false;

  const toWorld = (p: XY): XY => ({
    x: bounds.minX + (p.x / 100) * bounds.width,
    y: bounds.maxY - (p.y / 100) * bounds.height,
  });

  const pts =
    zone.polygon && zone.polygon.length >= 3
      ? zone.polygon
      : [
          { x: zone.x, y: zone.y },
          { x: zone.x + zone.w, y: zone.y },
          { x: zone.x + zone.w, y: zone.y + zone.h },
          { x: zone.x, y: zone.y + zone.h },
        ];

  // 对贴边顶点容许 0.05 m 圆整误差（含凹多边形内凹角），避免把合法裁剪顶点误判越界。
  const edgeTolM = 0.05;
  const nearBoundaryEdge = (world: XY): boolean => {
    for (let i = 0; i < boundary.length; i += 1) {
      const a = boundary[i]!;
      const b = boundary[(i + 1) % boundary.length]!;
      const c = closestPointOnSegment(world, a, b);
      if (Math.hypot(world.x - c.x, world.y - c.y) <= edgeTolM) return true;
    }
    return false;
  };
  const strictlyInsideHole = (world: XY): boolean =>
    holes.some((hole) => {
      if (!pointInPolygon(world, hole)) return false;
      // 贴在洞边界上的顶点允许，只有真正落入洞内的才算侵入
      for (let i = 0; i < hole.length; i += 1) {
        const a = hole[i]!;
        const b = hole[(i + 1) % hole.length]!;
        const c = closestPointOnSegment(world, a, b);
        if (Math.hypot(world.x - c.x, world.y - c.y) <= edgeTolM) return false;
      }
      return true;
    });

  return !pts.every((p) => {
    const world = toWorld(p);
    if (strictlyInsideHole(world)) return false;
    return pointInSite(world, boundary, holes) || nearBoundaryEdge(world);
  });
}
