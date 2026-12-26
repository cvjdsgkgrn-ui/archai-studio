// 阶段 3 形态与表皮几何纯函数（无 three.js 依赖，便于单元测试）。
// 坐标系与 MassingViewer 一致：+X 为东，+Y 为向上，+Z 为南（对应平面 y）。
import type { Pt3 } from '@archai/core';
import type { MassingRoof, RoofType } from './types.js';

export const ROOF_TYPES: Record<RoofType, string> = {
  flat: '平屋顶',
  shed: '单坡',
  gable: '双坡',
  hip: '四坡',
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function normalizeRotDeg(rotDeg?: number): number {
  const n = Number(rotDeg);
  if (!Number.isFinite(n)) return 0;
  let wrapped = ((n + 180) % 360 + 360) % 360 - 180;
  if (wrapped === -180 && n > 0) wrapped = 180;
  return Math.round(wrapped * 10) / 10;
}

export function normalizeRoof(roof?: Partial<MassingRoof> | null): MassingRoof {
  const rawType = roof?.type;
  const type: RoofType =
    rawType === 'shed' || rawType === 'gable' || rawType === 'hip' || rawType === 'flat'
      ? rawType
      : 'flat';
  const rawH = Number(roof?.height);
  const height = Number.isFinite(rawH) ? Math.round(clamp(rawH, 0.5, 15) * 10) / 10 : 2.4;
  return { type, height };
}

type V3 = readonly [number, number, number];

function pushTri(out: number[], a: V3, b: V3, c: V3): void {
  out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}

function pushQuad(out: number[], a: V3, b: V3, c: V3, d: V3): void {
  pushTri(out, a, b, c);
  pushTri(out, a, c, d);
}

/**
 * 生成屋顶三角面顶点（Three.js 坐标：x, yUp, z）。
 * 绕向按右手定则外法线 CCW 排列，兼容 FrontSide 与阴影投射。
 */
export function buildRoofTriangles(
  ox: number,
  oy: number,
  w: number,
  d: number,
  baseY: number,
  roof?: Partial<MassingRoof> | null,
): Float32Array {
  const { type, height } = normalizeRoof(roof);
  if (type === 'flat' || height <= 0.05 || w <= 0.1 || d <= 0.1) {
    return new Float32Array(0);
  }

  const x0 = ox;
  const x1 = ox + w;
  const z0 = oy; // 北 (-Z)
  const z1 = oy + d; // 南 (+Z)
  const y0 = baseY;
  const y1 = baseY + height;

  const nw0: V3 = [x0, y0, z0];
  const ne0: V3 = [x1, y0, z0];
  const se0: V3 = [x1, y0, z1];
  const sw0: V3 = [x0, y0, z1];

  const out: number[] = [];

  if (type === 'shed') {
    const nw1: V3 = [x0, y1, z0];
    const ne1: V3 = [x1, y1, z0];
    // 斜坡（北高南低，法线朝南上）
    pushQuad(out, nw1, sw0, se0, ne1);
    // 北山墙（法线朝 -Z）
    pushQuad(out, ne0, nw0, nw1, ne1);
    // 西山墙（法线朝 -X）
    pushTri(out, nw0, sw0, nw1);
    // 东山墙（法线朝 +X）
    pushTri(out, ne0, ne1, se0);
  } else if (type === 'gable') {
    if (w >= d) {
      const zm = oy + d / 2;
      const rw: V3 = [x0, y1, zm];
      const re: V3 = [x1, y1, zm];
      // 南坡
      pushQuad(out, rw, sw0, se0, re);
      // 北坡
      pushQuad(out, re, ne0, nw0, rw);
      // 西山墙
      pushTri(out, nw0, sw0, rw);
      // 东山墙
      pushTri(out, se0, ne0, re);
    } else {
      const xm = ox + w / 2;
      const rn: V3 = [xm, y1, z0];
      const rs: V3 = [xm, y1, z1];
      // 东坡
      pushQuad(out, rs, se0, ne0, rn);
      // 西坡
      pushQuad(out, rn, nw0, sw0, rs);
      // 北山墙
      pushTri(out, ne0, nw0, rn);
      // 南山墙
      pushTri(out, sw0, se0, rs);
    }
  } else {
    // hip（四坡）：沿长轴收进 min(w,d)/2；正方形自动退化为四棱锥
    if (w >= d) {
      const inset = d / 2;
      const zm = oy + d / 2;
      const rw: V3 = [x0 + inset, y1, zm];
      const re: V3 = [x1 - inset, y1, zm];
      const isPyramid = Math.abs(w - d) < 1e-4;
      if (isPyramid) {
        const apex: V3 = [ox + w / 2, y1, zm];
        pushTri(out, sw0, se0, apex);
        pushTri(out, se0, ne0, apex);
        pushTri(out, ne0, nw0, apex);
        pushTri(out, nw0, sw0, apex);
      } else {
        pushQuad(out, rw, sw0, se0, re);
        pushQuad(out, re, ne0, nw0, rw);
        pushTri(out, nw0, sw0, rw);
        pushTri(out, se0, ne0, re);
      }
    } else {
      const inset = w / 2;
      const xm = ox + w / 2;
      const rn: V3 = [xm, y1, z0 + inset];
      const rs: V3 = [xm, y1, z1 - inset];
      pushQuad(out, rs, se0, ne0, rn);
      pushQuad(out, rn, nw0, sw0, rs);
      pushTri(out, ne0, nw0, rn);
      pushTri(out, sw0, se0, rs);
    }
  }

  return new Float32Array(out);
}

/**
 * 异形多边形体块的坡屋顶：
 * - shed（单坡）：沿北(-Z)高南(+Z)低线性倾斜，并补齐四周立面围裙三角面；
 * - gable / hip：以多边形质心为顶点生成贴合多边形轮廓的四坡/棱锥扇面。
 */
export function buildPolygonRoofTriangles(
  polygon: readonly { x: number; y: number }[],
  baseY: number,
  roof?: Partial<MassingRoof> | null,
): Float32Array {
  const { type, height } = normalizeRoof(roof);
  if (type === 'flat' || height <= 0.05 || polygon.length < 3) {
    return new Float32Array(0);
  }

  // 计算 signed area 确保按 CCW（+Z 向南时为顺时针 x*z）绕向输出外法线
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    area2 += a.x * b.y - b.x * a.y;
    cx += a.x;
    cy += a.y;
    if (a.y < minY) minY = a.y;
    if (a.y > maxY) maxY = a.y;
  }
  const n = polygon.length;
  cx /= n;
  cy /= n;
  // 若 polygon 在 (x, y) 平面为 CCW，则在 Three.js (x, z=y) 下顶点顺序翻转才能让法线朝 +Y 外侧
  const ordered = area2 >= 0 ? [...polygon].reverse() : [...polygon];
  const out: number[] = [];

  if (type === 'shed') {
    const span = Math.max(0.01, maxY - minY);
    const yAt = (py: number) => baseY + height * (1 - (py - minY) / span);
    const cTop: V3 = [cx, yAt(cy), cy];
    for (let i = 0; i < n; i += 1) {
      const a = ordered[i]!;
      const b = ordered[(i + 1) % n]!;
      const a0: V3 = [a.x, baseY, a.y];
      const b0: V3 = [b.x, baseY, b.y];
      const a1: V3 = [a.x, yAt(a.y), a.y];
      const b1: V3 = [b.x, yAt(b.y), b.y];
      // 倾斜顶面
      pushTri(out, a1, b1, cTop);
      // 侧立面围裙（连接屋檐 baseY 与倾斜顶边）
      pushQuad(out, a0, b0, b1, a1);
    }
  } else {
    const apex: V3 = [cx, baseY + height, cy];
    for (let i = 0; i < n; i += 1) {
      const a = ordered[i]!;
      const b = ordered[(i + 1) % n]!;
      pushTri(out, [a.x, baseY, a.y], [b.x, baseY, b.y], apex);
    }
  }

  return new Float32Array(out);
}

/** 将 facade.ts 的世界坐标四点面片（z 朝上）转换为 Three.js 三角面顶点数组（y 朝上）。 */
export function facadeQuadsToPositions(faces: readonly [Pt3, Pt3, Pt3, Pt3][]): Float32Array {
  const out = new Float32Array(faces.length * 18);
  let k = 0;
  for (const [a, b, c, d] of faces) {
    // tri 1: a, b, c
    out[k++] = a.x; out[k++] = a.z; out[k++] = a.y;
    out[k++] = b.x; out[k++] = b.z; out[k++] = b.y;
    out[k++] = c.x; out[k++] = c.z; out[k++] = c.y;
    // tri 2: a, c, d
    out[k++] = a.x; out[k++] = a.z; out[k++] = a.y;
    out[k++] = c.x; out[k++] = c.z; out[k++] = c.y;
    out[k++] = d.x; out[k++] = d.z; out[k++] = d.y;
  }
  return out;
}
