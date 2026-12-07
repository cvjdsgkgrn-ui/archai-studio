// 场地多边形几何：纯函数，不依赖 DOM 或框架。
//
// 坐标约定与 ArchAI 的场地数据一致：x 向东、y 向北（向上），单位米。
// 多边形按“开放环”存储：首点不在末尾重复；渲染/导出时再闭合。
import { round } from '../schemas/common.js';

export interface XY {
  x: number;
  y: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

const EPS = 1e-9;

function samePoint(a: XY, b: XY): boolean {
  return Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS;
}

/**
 * 归一化多边形：圆整、去掉连续重复点与末尾闭合点。
 * 不重新排序、不抽稀——形状是用户画的，算法不替用户改。
 */
export function normalizePolygon(points: readonly XY[], digits = 3): XY[] {
  const cleaned: XY[] = [];
  for (const point of points) {
    const next = { x: round(point.x, digits), y: round(point.y, digits) };
    if (!cleaned.length || !samePoint(cleaned[cleaned.length - 1]!, next)) cleaned.push(next);
  }
  if (cleaned.length > 1 && samePoint(cleaned[0]!, cleaned[cleaned.length - 1]!)) cleaned.pop();
  return cleaned;
}

/** 有向面积（逆时针为正）。用于判断绕向，不用于展示。 */
export function signedPolygonArea(points: readonly XY[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** 面积绝对值，单位㎡。 */
export function polygonArea(points: readonly XY[]): number {
  return Math.abs(signedPolygonArea(points));
}

/** 周长，单位 m；自动闭合最后一段。 */
export function polygonPerimeter(points: readonly XY[]): number {
  if (points.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return sum;
}

/** 轴对齐包围盒。空数组返回 null，调用方必须处理，不能拿 NaN 去画布。 */
export function boundsOfPoints(points: readonly XY[]): Bounds | null {
  if (!points.length) return null;
  let minX = points[0]!.x;
  let minY = points[0]!.y;
  let maxX = minX;
  let maxY = minY;
  for (const point of points) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/** 多边形质心；退化多边形退回顶点平均值。 */
export function polygonCentroid(points: readonly XY[]): XY | null {
  if (!points.length) return null;
  const area = signedPolygonArea(points);
  if (Math.abs(area) < EPS) {
    const sum = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), {
      x: 0,
      y: 0,
    });
    return { x: round(sum.x / points.length, 3), y: round(sum.y / points.length, 3) };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const cross = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  return { x: round(cx / (6 * area), 3), y: round(cy / (6 * area), 3) };
}

function pointOnSegment(point: XY, a: XY, b: XY): boolean {
  const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
  if (Math.abs(cross) > 1e-7) return false;
  const dot = (point.x - a.x) * (point.x - b.x) + (point.y - a.y) * (point.y - b.y);
  return dot <= 1e-7;
}

/** 射线法；边界上的点算在内部，避免顶点拖动时出现“点在界外”的抖动。 */
export function pointInPolygon(point: XY, polygon: readonly XY[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (pointOnSegment(point, a, b)) return true;
    const intersects =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y || EPS) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** 外环内且不在任何洞里。 */
export function pointInSite(
  point: XY,
  boundary: readonly XY[],
  holes: readonly (readonly XY[])[] = [],
): boolean {
  if (!pointInPolygon(point, boundary)) return false;
  return !holes.some((hole) => pointInPolygon(point, hole));
}

function orientation(a: XY, b: XY, c: XY): number {
  const value = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (Math.abs(value) <= 1e-9) return 0;
  return value > 0 ? 1 : -1;
}

function segmentsIntersect(a: XY, b: XY, c: XY, d: XY): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && pointOnSegment(c, a, b)) return true;
  if (o2 === 0 && pointOnSegment(d, a, b)) return true;
  if (o3 === 0 && pointOnSegment(a, c, d)) return true;
  if (o4 === 0 && pointOnSegment(b, c, d)) return true;
  return false;
}

/**
 * 自交检测。相邻边共享端点不算自交；隔一条边的交叉才算。
 * O(n²)，但场地顶点通常 < 100，够用且比“抽稀到凸包”那种笨办法可靠。
 */
export function polygonSelfIntersects(points: readonly XY[]): boolean {
  if (points.length < 4) return false;
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % n]!;
    for (let j = i + 1; j < n; j += 1) {
      // 相邻边（含首尾边）共享端点，跳过
      if (j === i || j === i + 1 || (i === 0 && j === n - 1)) continue;
      const c = points[j]!;
      const d = points[(j + 1) % n]!;
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

/** 点到线段的最近点；用于双击边线插入顶点。 */
export function closestPointOnSegment(point: XY, a: XY, b: XY): XY {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq <= EPS) return { x: a.x, y: a.y };
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return { x: round(a.x + t * dx, 3), y: round(a.y + t * dy, 3) };
}

/** 矩形转 4 点多边形；旧项目迁移与默认场地共用。 */
export function rectToPolygon(x: number, y: number, width: number, depth: number): XY[] {
  return [
    { x: round(x, 3), y: round(y, 3) },
    { x: round(x + width, 3), y: round(y, 3) },
    { x: round(x + width, 3), y: round(y + depth, 3) },
    { x: round(x, 3), y: round(y + depth, 3) },
  ];
}

/** 场地外扩一圈，作为默认出图范围。 */
export function expandBounds(bounds: Bounds, margin: number): Bounds {
  return {
    minX: round(bounds.minX - margin, 3),
    minY: round(bounds.minY - margin, 3),
    maxX: round(bounds.maxX + margin, 3),
    maxY: round(bounds.maxY + margin, 3),
    width: round(bounds.width + margin * 2, 3),
    height: round(bounds.height + margin * 2, 3),
  };
}

/** 出图范围默认取场地包围盒外扩 10 m。 */
export function defaultExtent(boundary: readonly XY[], margin = 10): XY[] {
  const bounds = boundsOfPoints(boundary);
  if (!bounds) return [];
  const expanded = expandBounds(bounds, margin);
  return rectToPolygon(expanded.minX, expanded.minY, expanded.width, expanded.height);
}
