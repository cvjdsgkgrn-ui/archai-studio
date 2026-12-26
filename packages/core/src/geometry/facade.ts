// 参数化表皮：在体块外面套一层鳍片，外挑深度由同一个世界坐标波纹场控制。
//
// 这套逻辑来自 2026-11-27 那轮 Grasshopper 实验（课设材料已移出仓库，现见 ~/数据/设计作业/301-B-昆曲文化剧场/301-B-mass/表皮参数说明.md），
// 这里把它从「一次性 Python 脚本」变成「应用内的确定性服务」：
// 同样的参数永远出同样的表皮，能进页面、能导出、能被 Agent 调用。
//
// 一条规矩：表皮是**派生视图**，不改体块。宽深高全部来自 footprintOf / floorsOf。
import { footprintOf, floorsOf, type MassingBlock } from './massing.js';
import { ensureCcw } from './polygon-prism.js';
import type { XY } from '../site/geometry.js';

/** 默认参数：与那轮实验收敛后的值一致，改一个数字就能看出差别。 */
export const FACADE_DEFAULTS = Object.freeze({
  style: 'fin', // fin 竖向鳍片 / eave 挑檐 / louver 横向百叶
  sp: 1.55, // 鳍片间距 m
  fw: 0.2, // 鳍片厚度 m
  dmin: 0.08, // 最小外挑 m
  dmax: 1.2, // 最大外挑 m
  wdir: 32, // 波纹方向（度，世界坐标，全场共用）
  lw: 21, // 水平波长 m
  lz: 26, // 竖向波长 m
  topLow: 0.55, // 顶部锯齿最低比
  bh: 0.85, // 基座高 m
  bo: 0.5, // 基座外挑 m
  // 仅 eave 用
  eaveZ: 0.78, // 檐口起始高度比
  eaveOut: 2.3, // 挑出 m
  eaveP: 1.8, // 挑出曲线指数（>1 = 先缓后急）
  lipZone: 0.16, // 檐口反翘区占比
  lip: 0.42, // 反翘高度 m
});

export type FacadeStyle = 'fin' | 'eave' | 'louver';

export interface FacadeParams {
  style: FacadeStyle;
  sp: number;
  fw: number;
  dmin: number;
  dmax: number;
  wdir: number;
  lw: number;
  lz: number;
  topLow: number;
  bh: number;
  bo: number;
  eaveZ: number;
  eaveOut: number;
  eaveP: number;
  lipZone: number;
  lip: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, d: number): number => (Number.isFinite(Number(v)) ? Number(v) : d);

export function normalizeParams(input?: Partial<FacadeParams> | null): FacadeParams {
  const p = (input ?? {}) as Partial<FacadeParams>;
  const style: FacadeStyle = ['fin', 'eave', 'louver'].includes(String(p.style))
    ? (p.style as FacadeStyle)
    : (FACADE_DEFAULTS.style as FacadeStyle);
  return {
    style,
    sp: clamp(num(p.sp, FACADE_DEFAULTS.sp), 0.3, 6),
    fw: clamp(num(p.fw, FACADE_DEFAULTS.fw), 0.04, 1),
    dmin: clamp(num(p.dmin, FACADE_DEFAULTS.dmin), 0, 3),
    dmax: clamp(num(p.dmax, FACADE_DEFAULTS.dmax), 0, 6),
    wdir: clamp(num(p.wdir, FACADE_DEFAULTS.wdir), 0, 360),
    lw: clamp(num(p.lw, FACADE_DEFAULTS.lw), 2, 120),
    lz: clamp(num(p.lz, FACADE_DEFAULTS.lz), 2, 120),
    topLow: clamp(num(p.topLow, FACADE_DEFAULTS.topLow), 0.2, 1),
    bh: clamp(num(p.bh, FACADE_DEFAULTS.bh), 0, 6),
    bo: clamp(num(p.bo, FACADE_DEFAULTS.bo), 0, 3),
    eaveZ: clamp(num(p.eaveZ, FACADE_DEFAULTS.eaveZ), 0.4, 0.98),
    eaveOut: clamp(num(p.eaveOut, FACADE_DEFAULTS.eaveOut), 0, 6),
    eaveP: clamp(num(p.eaveP, FACADE_DEFAULTS.eaveP), 0.5, 5),
    lipZone: clamp(num(p.lipZone, FACADE_DEFAULTS.lipZone), 0, 0.5),
    lip: clamp(num(p.lip, FACADE_DEFAULTS.lip), 0, 3),
  };
}

/**
 * 全局波纹场：把世界坐标投影到 wdir 方向，再叠竖向相位。
 * 关键在**用世界坐标而非局部坐标** —— 这样每一栋的波纹方向一致，
 * 远处看像整片场地被一层布罩住；各算各的会变成一堆方向乱掉的刺。
 */
/** 若体块存在 rotDeg，将局部坐标 (x, y) 绕体块中心旋转到世界坐标用于波纹场采样。 */
function toWorldXY(block: MassingBlock, x: number, y: number): XY {
  const rotDeg = Number(block.rotDeg) || 0;
  if (Math.abs(rotDeg) < 0.01) return { x, y };
  const rad = (rotDeg * Math.PI) / 180;
  const cx = num(block.ox, 0) + num(block.mW, 0) / 2;
  const cy = num(block.oy, 0) + num(block.mD, 0) / 2;
  const dx = x - cx;
  const dy = y - cy;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: cx + dx * c + dy * s,
    y: cy - dx * s + dy * c,
  };
}

function wave(x: number, y: number, z: number, p: FacadeParams): number {
  const rad = (p.wdir * Math.PI) / 180;
  const s = x * Math.cos(rad) + y * Math.sin(rad);
  const v = 0.5 + 0.5 * Math.sin((2 * Math.PI * s) / p.lw + (2 * Math.PI * z) / p.lz);
  return clamp(v, 0, 1);
}

/** 某个高度处的外挑量。 */
function depthAt(x: number, y: number, zRel: number, height: number, p: FacadeParams): number {
  let d: number;
  if (p.style === 'eave') {
    // 墙与檐分开：墙段几乎垂直，檐段按指数曲线挑出，顶部再反翘
    const tw = p.eaveZ;
    const t = clamp(zRel / Math.max(height, 0.01), 0, 1);
    if (t <= tw) {
      d = p.dmin + 0.06 * (1 - t / tw); // 侧脚，6 cm
    } else {
      const u = (t - tw) / (1 - tw);
      d = p.dmin + p.eaveOut * Math.pow(u, p.eaveP);
      if (u > 1 - p.lipZone) {
        const k = (u - (1 - p.lipZone)) / p.lipZone;
        d += p.lip * k * k; // 反翘：二次曲线，末端上翘
      }
    }
  } else {
    d = p.dmin + (p.dmax - p.dmin) * wave(x, y, zRel, p);
  }
  // 基座压边：贴地的一圈强制加厚，避免鳍片戳地像牙签
  if (zRel < p.bh) d = Math.max(d, p.bo);
  return d;
}

/** 顶部高度：fin 用锯齿让天际线「溶解」，eave 保持平齐只留反翘。 */
function topRatio(x: number, y: number, p: FacadeParams): number {
  if (p.style !== 'fin') return 1;
  const rad = (p.wdir * Math.PI) / 180;
  const s = x * Math.cos(rad) + y * Math.sin(rad);
  const v = 0.5 + 0.5 * Math.sin((2 * Math.PI * s) / (p.lw * 1.15));
  return p.topLow + (1 - p.topLow) * v;
}

export interface Pt3 {
  x: number;
  y: number;
  z: number;
}

type Quad = [Pt3, Pt3, Pt3, Pt3];

/** 一条面片：[p0,p1,p2,p3] 四点多边形 */
function quad(a: Pt3, b: Pt3, c: Pt3, d: Pt3): Quad {
  return [a, b, c, d];
}

/** 生成一个立面的鳍片。face: 'S'|'N'|'E'|'W' */
function finsForFace(
  block: MassingBlock,
  floor: ReturnType<typeof floorsOf>[number],
  face: 'S' | 'N' | 'E' | 'W',
  p: FacadeParams,
  out: Quad[],
): void {
  const fp = footprintOf(block, floor.index);
  const base = num(block.baseElev, 0);
  // 相对这一层的顶高（用于顶部锯齿）
  const totalH = num(block.mH, floorsOf(block).reduce((s, f) => s + f.height, 0));

  const isNS = face === 'S' || face === 'N';
  const span = isNS ? fp.w : fp.d;
  const count = Math.max(1, Math.floor(span / p.sp));

  for (let i = 0; i < count; i += 1) {
    const t0 = (i / count) * span;
    const t1 = ((i + 1) / count) * span;

    // 世界坐标下的四角：沿墙面走 t，向外（法向）挑 d
    const nx = face === 'E' ? 1 : face === 'W' ? -1 : 0;
    const ny = face === 'N' ? 1 : face === 'S' ? -1 : 0;

    const at = (t: number): { x: number; y: number } => {
      if (isNS) return { x: fp.ox + t, y: face === 'S' ? fp.oy : fp.oy + fp.d };
      return { x: face === 'W' ? fp.ox : fp.ox + fp.w, y: fp.oy + t };
    };

    const a0 = at(t0);
    const a1 = at(t1);
    const w0 = toWorldXY(block, a0.x, a0.y);
    const w1 = toWorldXY(block, a1.x, a1.y);
    const zBottom = base + floor.bottom;

    // 顶点高度按顶部锯齿裁剪
    const zTopA = base + Math.min(floor.top, totalH * topRatio(w0.x, w0.y, p));
    const zTopB = base + Math.min(floor.top, totalH * topRatio(w1.x, w1.y, p));
    if (zTopA <= zBottom + 0.05 && zTopB <= zBottom + 0.05) continue;

    // 竖向按 1.1 m 细分，让外挑沿高度连续变化
    const seg = 1.1;
    const zs: number[] = [];
    for (let z = zBottom; z < Math.max(zTopA, zTopB); z += seg) zs.push(z);
    zs.push(Math.max(zTopA, zTopB));

    for (let k = 0; k < zs.length - 1; k += 1) {
      const zb = zs[k]!;
      const zt = zs[k + 1]!;
      const dA = depthAt(w0.x, w0.y, zb - base, totalH, p);
      const dB = depthAt(w1.x, w1.y, zb - base, totalH, p);
      const dAt = depthAt(w0.x, w0.y, zt - base, totalH, p);
      const dBt = depthAt(w1.x, w1.y, zt - base, totalH, p);

      // 内侧贴墙、外侧挑出：形成一片有厚度的鳍片
      const inA: Pt3 = { x: a0.x, y: a0.y, z: zb };
      const inB: Pt3 = { x: a1.x, y: a1.y, z: zb };
      const outA: Pt3 = { x: a0.x + nx * dA, y: a0.y + ny * dA, z: zb };
      const outB: Pt3 = { x: a1.x + nx * dB, y: a1.y + ny * dB, z: zb };
      const outAt: Pt3 = { x: a0.x + nx * dAt, y: a0.y + ny * dAt, z: zt };
      const outBt: Pt3 = { x: a1.x + nx * dBt, y: a1.y + ny * dBt, z: zt };

      // 外侧面
      out.push(quad(outA, outB, outBt, outAt));
      // 顶面
      out.push(quad(outAt, outBt, { x: a1.x, y: a1.y, z: zt }, { x: a0.x, y: a0.y, z: zt }));
      // 内侧点保留在作用域里，与旧实现同：inA / inB 参与构造但不单独出面
      void inA;
      void inB;
    }
  }
}

export interface FacadeResult {
  style: FacadeStyle;
  params: FacadeParams;
  faces: Quad[];
  facesCount: number;
  fins: number;
}

/** 沿多边形单条外墙边 (p0 -> p1) 生成鳍片；CCW 绕向下外法线为 (dy/L, -dx/L)。 */
function finsForEdge(
  block: MassingBlock,
  floor: ReturnType<typeof floorsOf>[number],
  p0: XY,
  p1: XY,
  p: FacadeParams,
  out: Quad[],
): void {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const span = Math.hypot(dx, dy);
  if (span < 0.05) return;

  const base = num(block.baseElev, 0);
  const totalH = num(block.mH, floorsOf(block).reduce((s, f) => s + f.height, 0));
  const ux = dx / span;
  const uy = dy / span;
  const nx = uy;
  const ny = -ux;
  const count = Math.max(1, Math.floor(span / p.sp));

  for (let i = 0; i < count; i += 1) {
    const t0 = (i / count) * span;
    const t1 = ((i + 1) / count) * span;
    const a0 = { x: p0.x + ux * t0, y: p0.y + uy * t0 };
    const a1 = { x: p0.x + ux * t1, y: p0.y + uy * t1 };
    const w0 = toWorldXY(block, a0.x, a0.y);
    const w1 = toWorldXY(block, a1.x, a1.y);
    const zBottom = base + floor.bottom;
    const zTopA = base + Math.min(floor.top, totalH * topRatio(w0.x, w0.y, p));
    const zTopB = base + Math.min(floor.top, totalH * topRatio(w1.x, w1.y, p));
    if (zTopA <= zBottom + 0.05 && zTopB <= zBottom + 0.05) continue;

    const seg = 1.1;
    const zs: number[] = [];
    for (let z = zBottom; z < Math.max(zTopA, zTopB); z += seg) zs.push(z);
    zs.push(Math.max(zTopA, zTopB));

    for (let k = 0; k < zs.length - 1; k += 1) {
      const zb = zs[k]!;
      const zt = zs[k + 1]!;
      const dA = depthAt(w0.x, w0.y, zb - base, totalH, p);
      const dB = depthAt(w1.x, w1.y, zb - base, totalH, p);
      const dAt = depthAt(w0.x, w0.y, zt - base, totalH, p);
      const dBt = depthAt(w1.x, w1.y, zt - base, totalH, p);

      const outA: Pt3 = { x: a0.x + nx * dA, y: a0.y + ny * dA, z: zb };
      const outB: Pt3 = { x: a1.x + nx * dB, y: a1.y + ny * dB, z: zb };
      const outAt: Pt3 = { x: a0.x + nx * dAt, y: a0.y + ny * dAt, z: zt };
      const outBt: Pt3 = { x: a1.x + nx * dBt, y: a1.y + ny * dBt, z: zt };

      out.push(quad(outA, outB, outBt, outAt));
      out.push(quad(outAt, outBt, { x: a1.x, y: a1.y, z: zt }, { x: a0.x, y: a0.y, z: zt }));
    }
  }
}

/** 给一个体块生成表皮面片：矩形体块走四向立面，多边形体块沿每条实际外墙边生成。 */
export function buildFacade(block: MassingBlock, params?: Partial<FacadeParams> | null): FacadeResult {
  const p = normalizeParams(params);
  const out: Quad[] = [];
  const floors = floorsOf(block);
  for (const floor of floors) {
    const fp = footprintOf(block, floor.index);
    if (fp.polygon && fp.polygon.length >= 3) {
      const ccw = ensureCcw(fp.polygon);
      for (let i = 0; i < ccw.length; i += 1) {
        finsForEdge(block, floor, ccw[i]!, ccw[(i + 1) % ccw.length]!, p, out);
      }
    } else {
      for (const face of ['S', 'N', 'E', 'W'] as const) {
        finsForFace(block, floor, face, p, out);
      }
    }
  }
  return {
    style: p.style,
    params: p,
    faces: out,
    facesCount: out.length,
    // 每条鳍片 2 面 × 细分段数，粗算一个等效鳍片数给页面显示
    fins: Math.round(out.length / 2),
  };
}

export interface FacadeAllResult {
  params: FacadeParams;
  parts: { blockId: string; label: string; style: FacadeStyle; params: FacadeParams; faces: Quad[]; facesCount: number; fins: number }[];
  totalFaces: number;
  blocks: number;
}

/** 全项目：多体块一起算，波场仍是同一套（世界坐标），所以跨栋连续。 */
export function buildFacadeAll(
  blocks: readonly MassingBlock[],
  params?: Partial<FacadeParams> | null,
): FacadeAllResult {
  const p = normalizeParams(params);
  const parts = (Array.isArray(blocks) ? blocks : []).map((b) => ({
    blockId: b.id,
    label: b.label || b.id,
    ...buildFacade(b, p),
  }));
  const totalFaces = parts.reduce((s, x) => s + x.facesCount, 0);
  return { params: p, parts, totalFaces, blocks: parts.length };
}

/** OBJ 导出：只出面片，坐标米制，与体块 OBJ 同一套约定。 */
export function facadeToObj(
  blocks: readonly MassingBlock[],
  params?: Partial<FacadeParams> | null,
  name = 'facade',
): { obj: string; faces: number; params: FacadeParams } {
  const built = buildFacadeAll(blocks, params);
  const lines = ['# ArchAI facade', '# style: ' + built.params.style, 'o ' + name];
  let v = 1;
  for (const part of built.parts) {
    lines.push('g ' + (part.label || part.blockId).replace(/\s+/g, '_'));
    const idx: string[] = [];
    for (const f of part.faces) {
      const ids: number[] = [];
      for (const pt of f) {
        lines.push('v ' + pt.x.toFixed(4) + ' ' + pt.y.toFixed(4) + ' ' + pt.z.toFixed(4));
        ids.push(v);
        v += 1;
      }
      idx.push('f ' + ids.join(' '));
    }
    lines.push(...idx);
  }
  return { obj: lines.join('\n') + '\n', faces: built.totalFaces, params: built.params };
}

/** 摘要：给页面与 Agent 看，不返回几万个点。 */
export function facadeSummary(
  blocks: readonly MassingBlock[],
  params?: Partial<FacadeParams> | null,
): {
  style: FacadeStyle;
  blocks: number;
  totalFaces: number;
  perBlock: { label: string; faces: number; fins: number }[];
  params: FacadeParams;
} {
  const built = buildFacadeAll(blocks, params);
  return {
    style: built.params.style,
    blocks: built.blocks,
    totalFaces: built.totalFaces,
    perBlock: built.parts.map((x) => ({ label: x.label, faces: x.facesCount, fins: x.fins })),
    params: built.params,
  };
}