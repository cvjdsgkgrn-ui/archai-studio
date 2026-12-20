// 多边形体块几何工具：耳切三角化、绕向归一、逐层退台缩放。
// 零外部依赖，供 massing（OBJ/轴测/GFA）、dxf、Three.js 共享同一口径。
import { clamp, round } from '../schemas/common.js';
import { boundsOfPoints, polygonArea, signedPolygonArea, type XY } from '../site/geometry.js';

const EPS = 1e-7;

/** 清理相邻重复点并统一为 (x, y) 逆时针（有向面积 > 0），保证 OBJ/Three.js 法线朝外。 */
export function ensureCcw(pts: readonly XY[]): XY[] {
  const dedup: XY[] = [];
  for (const p of pts) {
    const last = dedup[dedup.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-4) {
      dedup.push({ x: p.x, y: p.y });
    }
  }
  if (dedup.length > 1) {
    const first = dedup[0]!;
    const last = dedup[dedup.length - 1]!;
    if (Math.hypot(first.x - last.x, first.y - last.y) <= 1e-4) dedup.pop();
  }
  if (dedup.length < 3) return dedup;
  return signedPolygonArea(dedup) < 0 ? dedup.reverse() : dedup;
}

function cross2d(a: XY, b: XY, c: XY): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function pointInTriangle(p: XY, a: XY, b: XY, c: XY): boolean {
  const c1 = cross2d(a, b, p);
  const c2 = cross2d(b, c, p);
  const c3 = cross2d(c, a, p);
  return c1 >= -EPS && c2 >= -EPS && c3 >= -EPS;
}

/**
 * 耳切法（Ear Clipping）将任意简单多边形（含 L 形、U 形等凹多边形）三角化。
 * 返回基于输入数组索引的三元组 [a, b, c]，每个三角形在 (x, y) 平面内保持 CCW 绕向。
 * 调用方应先经 ensureCcw 归一绕向。
 */
export function triangulatePolygon(pts: readonly XY[]): [number, number, number][] {
  const n = pts.length;
  if (n < 3) return [];
  if (n === 3) return [[0, 1, 2]];

  const indices = Array.from({ length: n }, (_, i) => i);
  const triangles: [number, number, number][] = [];
  let guard = n * n;

  while (indices.length > 3 && guard > 0) {
    guard -= 1;
    let earFound = false;
    const m = indices.length;

    for (let i = 0; i < m; i += 1) {
      const prevIdx = indices[(i - 1 + m) % m]!;
      const currIdx = indices[i]!;
      const nextIdx = indices[(i + 1) % m]!;
      const a = pts[prevIdx]!;
      const b = pts[currIdx]!;
      const c = pts[nextIdx]!;

      // 必须是凸角（CCW 下叉积 > 0）
      if (cross2d(a, b, c) <= EPS) continue;

      // 其余任何未消去顶点都不能落在该三角形内
      let containsOther = false;
      for (let j = 0; j < m; j += 1) {
        const testIdx = indices[j]!;
        if (testIdx === prevIdx || testIdx === currIdx || testIdx === nextIdx) continue;
        if (pointInTriangle(pts[testIdx]!, a, b, c)) {
          containsOther = true;
          break;
        }
      }
      if (containsOther) continue;

      triangles.push([prevIdx, currIdx, nextIdx]);
      indices.splice(i, 1);
      earFound = true;
      break;
    }

    if (!earFound) {
      // 退化/近共线兜底：切掉叉积最大的角，避免死循环
      let bestI = 0;
      let bestCross = -Infinity;
      for (let i = 0; i < m; i += 1) {
        const a = pts[indices[(i - 1 + m) % m]!]!;
        const b = pts[indices[i]!]!;
        const c = pts[indices[(i + 1) % m]!]!;
        const cr = cross2d(a, b, c);
        if (cr > bestCross) {
          bestCross = cr;
          bestI = i;
        }
      }
      const prevIdx = indices[(bestI - 1 + m) % m]!;
      const currIdx = indices[bestI]!;
      const nextIdx = indices[(bestI + 1) % m]!;
      triangles.push([prevIdx, currIdx, nextIdx]);
      indices.splice(bestI, 1);
    }
  }

  if (indices.length === 3) {
    triangles.push([indices[0]!, indices[1]!, indices[2]!]);
  }
  return triangles;
}

/**
 * 逐层退台 / 悬挑的多边形仿射映射：
 * 将基多边形从外接框 [ox, ox+mW] × [oy, oy+mD] 映射到收进后的目标外接框
 * [ox+w, ox+mW-e] × [oy+n, oy+mD-s]。
 *
 * 相比逐边内偏，仿射映射在 L 形/凹多边形的内凹角与窄翼上绝不自交，
 * 保持顶点数与拓扑稳定，且对矩形严格退化为矩形 footprintOf 公式。
 */
export function insetPolygon(
  poly: readonly XY[],
  bounds: { ox: number; oy: number; mW: number; mD: number },
  inset: { n: number; s: number; e: number; w: number },
): XY[] {
  const n = Number(inset.n) || 0;
  const s = Number(inset.s) || 0;
  const e = Number(inset.e) || 0;
  const w = Number(inset.w) || 0;
  if (n === 0 && s === 0 && e === 0 && w === 0) {
    return poly.map((p) => ({ x: round(p.x, 2), y: round(p.y, 2) }));
  }

  const baseW = Math.max(0.5, Number(bounds.mW) || 0.5);
  const baseD = Math.max(0.5, Number(bounds.mD) || 0.5);
  const baseOx = Number(bounds.ox) || 0;
  const baseOy = Number(bounds.oy) || 0;

  const targetW = Math.max(0.5, baseW - w - e);
  const targetD = Math.max(0.5, baseD - n - s);
  const targetOx = baseOx + w;
  const targetOy = baseOy + n;

  return poly.map((p) => ({
    x: round(targetOx + ((p.x - baseOx) / baseW) * targetW, 2),
    y: round(targetOy + ((p.y - baseOy) / baseD) * targetD, 2),
  }));
}

/** 归一化体块多边形（米制），夹紧到基地外接框 [0, width] × [0, depth]。无效或退化时返回 undefined。 */
export function normalizeBlockPolygon(
  raw: unknown,
  site: { width: number; depth: number },
): XY[] | undefined {
  if (!Array.isArray(raw) || raw.length < 3) return undefined;
  const pts: XY[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const x = Number((item as Record<string, unknown>).x);
    const y = Number((item as Record<string, unknown>).y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    pts.push({
      x: round(clamp(x, 0, site.width), 2),
      y: round(clamp(y, 0, site.depth), 2),
    });
  }
  const clean = ensureCcw(pts);
  if (clean.length < 3) return undefined;
  const b = boundsOfPoints(clean);
  if (!b || polygonArea(clean) < 0.25) return undefined;
  return clean;
}
