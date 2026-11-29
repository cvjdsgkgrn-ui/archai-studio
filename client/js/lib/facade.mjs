// 前端表皮几何：与服务端 services/facade.mjs 同一套算法，用于 Canvas 实时预览。
//
// 为什么要在前端再实现一遍：参数滑块一拖就要重画，走服务端会有一次网络往返，
// 拖起来会顿。规则与后端保持逐字一致，改一处必须同步另一处 —— 测试里有对拍。
//
// 一条规矩：这是**预览**，导出仍以服务端为准。

export const FACADE_DEFAULTS = Object.freeze({
  style: 'fin',
  sp: 1.55,
  dmax: 1.2,
  wdir: 32,
  lw: 21,
  lz: 26,
  dmin: 0.08,
  bh: 0.85,
  bo: 0.5,
  eaveZ: 0.78,
  eaveOut: 2.3,
  eaveP: 1.8,
  lipZone: 0.16,
  lip: 0.42,
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function wave(x, y, z, p) {
  const rad = (p.wdir * Math.PI) / 180;
  const s = x * Math.cos(rad) + y * Math.sin(rad);
  const v = 0.5 + 0.5 * Math.sin((2 * Math.PI * s) / p.lw + (2 * Math.PI * z) / p.lz);
  return clamp(v, 0, 1);
}

function depthAt(x, y, zRel, height, p) {
  let d;
  if (p.style === 'eave') {
    const tw = p.eaveZ;
    const t = clamp(zRel / Math.max(height, 0.01), 0, 1);
    if (t <= tw) {
      d = p.dmin + 0.06 * (1 - t / tw);
    } else {
      const u = (t - tw) / (1 - tw);
      d = p.dmin + p.eaveOut * Math.pow(u, p.eaveP);
      if (u > 1 - p.lipZone) {
        const k = (u - (1 - p.lipZone)) / p.lipZone;
        d += p.lip * k * k;
      }
    }
  } else {
    d = p.dmin + (p.dmax - p.dmin) * wave(x, y, zRel, p);
  }
  if (zRel < p.bh) d = Math.max(d, p.bo);
  return d;
}

function topRatio(x, y, p) {
  if (p.style !== 'fin') return 1;
  const rad = (p.wdir * Math.PI) / 180;
  const s = x * Math.cos(rad) + y * Math.sin(rad);
  const v = 0.5 + 0.5 * Math.sin((2 * Math.PI * s) / (p.lw * 1.15));
  return p.topLow + (1 - p.topLow) * v;
}

function footprintOf(block, index) {
  const insets = Array.isArray(block.insets) && block.insets[index]
    ? block.insets[index]
    : { n: 0, s: 0, e: 0, w: 0 };
  const w = Math.max(0.5, (Number(block.mW) || 0) - (Number(insets.w) || 0) - (Number(insets.e) || 0));
  const d = Math.max(0.5, (Number(block.mD) || 0) - (Number(insets.n) || 0) - (Number(insets.s) || 0));
  const ox = (Number(block.ox) || 0) + (Number(insets.w) || 0);
  const oy = (Number(block.oy) || 0) + (Number(insets.n) || 0);
  return { w, d, ox, oy };
}

function floorsOf(block) {
  const heights = Array.isArray(block.heights) && block.heights.length
    ? block.heights
    : Array.from({ length: block.layers || 1 }, () => block.floorH || 3.6);
  let top = 0;
  return heights.map((h, i) => {
    const bottom = top;
    top += h;
    return { index: i, height: h, bottom, top };
  });
}

const SEG = 1.1;

// 返回面片数组，每个面片是 [{x,y,z}, ...]。
export function buildFacadeFaces(blocks, params) {
  const p = { ...FACADE_DEFAULTS, topLow: 0.55, ...(params || {}) };
  const out = [];

  for (const block of Array.isArray(blocks) ? blocks : []) {
    const floors = floorsOf(block);
    const base = Number(block.baseElev) || 0;
    const totalH = Number(block.mH) || floors.reduce((s, f) => s + f.height, 0);

    for (const floor of floors) {
      const fp = footprintOf(block, floor.index);
      for (const face of ['S', 'N', 'E', 'W']) {
        const isNS = face === 'S' || face === 'N';
        const span = isNS ? fp.w : fp.d;
        const count = Math.max(1, Math.floor(span / p.sp));
        const nx = face === 'E' ? 1 : face === 'W' ? -1 : 0;
        const ny = face === 'N' ? 1 : face === 'S' ? -1 : 0;

        for (let i = 0; i < count; i += 1) {
          const t0 = (i / count) * span;
          const t1 = ((i + 1) / count) * span;
          const at = (t) => (isNS
            ? { x: fp.ox + t, y: face === 'S' ? fp.oy : fp.oy + fp.d }
            : { x: face === 'W' ? fp.ox : fp.ox + fp.w, y: fp.oy + t });

          const a0 = at(t0);
          const a1 = at(t1);
          const zBottom = base + floor.bottom;
          const zTopA = base + Math.min(floor.top, totalH * topRatio(a0.x, a0.y, p));
          const zTopB = base + Math.min(floor.top, totalH * topRatio(a1.x, a1.y, p));
          if (zTopA <= zBottom + 0.05 && zTopB <= zBottom + 0.05) continue;

          const zs = [];
          for (let z = zBottom; z < Math.max(zTopA, zTopB); z += SEG) zs.push(z);
          zs.push(Math.max(zTopA, zTopB));

          for (let k = 0; k < zs.length - 1; k += 1) {
            const zb = zs[k];
            const zt = zs[k + 1];
            const dA = depthAt(a0.x, a0.y, zb - base, totalH, p);
            const dB = depthAt(a1.x, a1.y, zb - base, totalH, p);
            const dAt = depthAt(a0.x, a0.y, zt - base, totalH, p);
            const dBt = depthAt(a1.x, a1.y, zt - base, totalH, p);

            const outA = { x: a0.x + nx * dA, y: a0.y + ny * dA, z: zb };
            const outB = { x: a1.x + nx * dB, y: a1.y + ny * dB, z: zb };
            const outAt = { x: a0.x + nx * dAt, y: a0.y + ny * dAt, z: zt };
            const outBt = { x: a1.x + nx * dBt, y: a1.y + ny * dBt, z: zt };

            out.push([outA, outB, outBt, outAt]);
            out.push([outAt, outBt, { x: a1.x, y: a1.y, z: zt }, { x: a0.x, y: a0.y, z: zt }]);
          }
        }
      }
    }
  }
  return out;
}
