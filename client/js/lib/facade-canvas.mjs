// 表皮 Canvas 预览：与体块同一个等距视角，可旋转缩放。
//
// 只画表皮面片，不画体块 —— 叠在一起看不出鳍片层次。
// 明暗按面法向算，不是按高度：高度上色会让相邻面糊成一片。
import { buildFacadeFaces, FACADE_DEFAULTS } from './facade.mjs';

const COS30 = Math.cos(Math.PI / 6);

function project(x, y, z, view, center) {
  const dx = x - center.x;
  const dz = z - center.z;
  const cos = Math.cos(view.rot);
  const sin = Math.sin(view.rot);
  const rx = dx * cos - dz * sin;
  const rz = dx * sin + dz * cos;
  return { x: (rx - rz) * COS30, y: (rx + rz) * 0.5 - y, depth: rx + rz };
}

// 面法向定亮度。比「按高度上色」靠谱：相邻面不会糊成一片。
function shadeOf(face) {
  const [a, b, c] = face;
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  const lx = -0.5, ly = -0.35, lz = 0.79;
  return 0.25 + 0.75 * Math.abs((nx * lx + ny * ly + nz * lz) / len);
}

export function drawFacade(canvas, { blocks, site, view, params }) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = 900;
  const H = 620;
  if (canvas.width !== W * dpr) {
    canvas.width = W * dpr;
    canvas.height = H * dpr;
  }
  canvas.style.aspectRatio = W + ' / ' + H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { faces: 0 };

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#f7f4ec';
  ctx.fillRect(0, 0, W, H);

  const faces = buildFacadeFaces(blocks, params);
  if (!faces.length) {
    ctx.fillStyle = '#8a8577';
    ctx.font = '13px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('还没有体块，先做分区。', W / 2, H / 2);
    return { faces: 0 };
  }

  // 用面片的实际范围做包围盒，缩放到画布
  const pts = faces.flat();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pts) {
    const q = project(p.x, p.y, p.z, view, { x: (site?.w || 40) / 2, z: (site?.d || 25) / 2 });
    if (q.x < minX) minX = q.x;
    if (q.x > maxX) maxX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.y > maxY) maxY = q.y;
  }
  const pad = 50;
  const s = Math.min((W - pad * 2) / Math.max(1, maxX - minX), (H - pad * 2) / Math.max(1, maxY - minY));
  const cx = (W - (maxX - minX) * s) / 2 - minX * s;
  const cy = (H - (maxY - minY) * s) / 2 - minY * s;
  const center = { x: (site?.w || 40) / 2, z: (site?.d || 25) / 2 };

  const drawable = faces.map((f) => {
    const proj = f.map((p) => {
      const q = project(p.x, p.y, p.z, view, center);
      return { x: q.x * s + cx, y: q.y * s + cy };
    });
    let depth = 0;
    for (const p of f) depth += p.x + p.y - p.z * 0.5;
    return { proj, depth: depth / f.length, shade: shadeOf(f) };
  });
  // 画家算法：远的先画
  drawable.sort((a, b) => a.depth - b.depth);

  for (const d of drawable) {
    const k = d.shade;
    const r = Math.round(158 * k + 30);
    const g = Math.round(96 * k + 26);
    const b = Math.round(58 * k + 22);
    ctx.beginPath();
    ctx.moveTo(d.proj[0].x, d.proj[0].y);
    for (let i = 1; i < d.proj.length; i += 1) ctx.lineTo(d.proj[i].x, d.proj[i].y);
    ctx.closePath();
    ctx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')';
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,30,25,0.18)';
    ctx.lineWidth = 0.4;
    ctx.stroke();
  }

  // 左下角信息
  ctx.fillStyle = '#8a8577';
  ctx.font = '12px "SF Mono", monospace';
  ctx.textAlign = 'left';
  const p = { ...FACADE_DEFAULTS, ...(params || {}) };
  ctx.fillText(faces.length + ' 面 · ' + p.style + ' · sp ' + p.sp + 'm · dmax ' + p.dmax + 'm · wdir ' + p.wdir + '°', 16, H - 14);

  return { faces: faces.length };
}

export function attachFacade(canvas, getState) {
  let drag = null;
  const onDown = (e) => {
    drag = { x: e.clientX, rot: getState().view.rot };
    canvas.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    if (!drag) return;
    const st = getState();
    st.view.rot = drag.rot + (e.clientX - drag.x) * 0.01;
    drawFacade(canvas, st);
  };
  const onUp = () => { drag = null; };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  return () => {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
  };
}
