// 等距体块渲染：可旋转、可缩放、可点选。纯 Canvas，无依赖。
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

function shade(hex, amount) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '#c3ccd4'));
  if (!m) return hex;
  const n = Number.parseInt(m[1], 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp(((n >> 16) & 255) + amount);
  const g = clamp(((n >> 8) & 255) + amount);
  const b = clamp((n & 255) + amount);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function polygon(ctx, points, fill, stroke = '#45453d', width = 1) {
  if (!points.length) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

export function drawIso(canvas, { site, blocks, view, selectedId }) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = 900;
  const H = 620;
  if (canvas.width !== W * dpr) {
    canvas.width = W * dpr;
    canvas.height = H * dpr;
  }
  canvas.style.aspectRatio = `${W} / ${H}`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#f7f4ec';
  ctx.fillRect(0, 0, W, H);

  if (!blocks?.length) {
    ctx.fillStyle = '#8a8577';
    ctx.font = '13px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('还没有体块。先从分区生成。', W / 2, H / 2);
    return;
  }

  const center = { x: site.width / 2, z: site.depth / 2 };
  const corners = [];
  for (const b of blocks) {
    for (const [x, y, z] of [
      [b.ox, 0, b.oy], [b.ox + b.mW, 0, b.oy], [b.ox, 0, b.oy + b.mD], [b.ox + b.mW, 0, b.oy + b.mD],
      [b.ox, b.mH, b.oy], [b.ox + b.mW, b.mH, b.oy], [b.ox, b.mH, b.oy + b.mD], [b.ox + b.mW, b.mH, b.oy + b.mD],
    ]) corners.push(project(x, y, z, view, center));
  }
  for (const [x, z] of [[0, 0], [site.width, 0], [0, site.depth], [site.width, site.depth]]) {
    corners.push(project(x, 0, z, view, center));
  }
  const minX = Math.min(...corners.map((p) => p.x));
  const maxX = Math.max(...corners.map((p) => p.x));
  const minY = Math.min(...corners.map((p) => p.y));
  const maxY = Math.max(...corners.map((p) => p.y));
  const pad = 54;
  const fit = Math.min((W - pad * 2) / Math.max(1, maxX - minX), (H - pad * 2) / Math.max(1, maxY - minY)) * view.zoom;
  const ox = W / 2 - ((minX + maxX) / 2) * fit;
  const oy = H / 2 - ((minY + maxY) / 2) * fit;
  const map = (p) => ({ x: p.x * fit + ox, y: p.y * fit + oy, depth: p.depth });

  // 地坪
  const ground = [[0, 0], [site.width, 0], [site.width, site.depth], [0, site.depth]]
    .map(([x, z]) => map(project(x, 0, z, view, center)));
  polygon(ctx, ground, '#eae5d8', '#b0392b', 1.1);
  ctx.save();
  ctx.setLineDash([7, 4]);
  ctx.strokeStyle = '#c9b8a8';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();

  const sorted = [...blocks].sort((a, b) => {
    const da = project(a.ox + a.mW / 2, 0, a.oy + a.mD / 2, view, center).depth;
    const db = project(b.ox + b.mW / 2, 0, b.oy + b.mD / 2, view, center).depth;
    return da - db;
  });

  const hitAreas = [];
  for (const b of sorted) {
    const x0 = b.ox;
    const x1 = b.ox + b.mW;
    const z0 = b.oy;
    const z1 = b.oy + b.mD;
    // 楼面基准标高：普通体块 0，地下体块为负；y=0 是 ±0.000。
    const yb = Number(b.baseElev) || 0;
    const h = yb + b.mH;
    const P = (x, y, z) => map(project(x, y, z, view, center));

    const bottom = [P(x0, yb, z0), P(x1, yb, z0), P(x1, yb, z1), P(x0, yb, z1)];
    const top = [P(x0, h, z0), P(x1, h, z0), P(x1, h, z1), P(x0, h, z1)];
    const faces = [
      { pts: [bottom[0], bottom[1], top[1], top[0]], shade: -22 },
      { pts: [bottom[1], bottom[2], top[2], top[1]], shade: -34 },
      { pts: [bottom[2], bottom[3], top[3], top[2]], shade: -22 },
      { pts: [bottom[3], bottom[0], top[0], top[3]], shade: -30 },
    ];
    faces.forEach((face) => {
      const centerFace = face.pts.reduce((s, p) => ({ x: s.x + p.x / 4, y: s.y + p.y / 4, depth: s.depth + p.depth / 4 }), { x: 0, y: 0, depth: 0 });
      face.depth = centerFace.depth;
    });
    faces.sort((a, b2) => a.depth - b2.depth);
    for (const face of faces) polygon(ctx, face.pts, shade(b.color, face.shade));

    const selected = b.id === selectedId;
    polygon(ctx, top, shade(b.color, 16), selected ? '#a8402f' : '#45453d', selected ? 2.2 : 1);

    // 楼层线（顶面下方两条立面）：按逐层累计标高画，层高不均匀时线间距也不同。
    ctx.strokeStyle = 'rgba(60,60,52,.35)';
    ctx.lineWidth = 0.6;
    const heights = Array.isArray(b.heights) && b.heights.length === b.layers
      ? b.heights
      : Array.from({ length: b.layers }, () => b.floorH);
    let level = yb;
    for (let l = 0; l < heights.length - 1; l += 1) {
      level += heights[l];
      const y = level;
      const a = P(x0, y, z0);
      const c = P(x1, y, z0);
      const d = P(x0, y, z1);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(d.x, d.y); ctx.stroke();
    }

    const big = b.mW * b.mD > (site.width * site.depth) / 110;
    if (big) {
      const anchor = P((x0 + x1) / 2, h, (z0 + z1) / 2);
      ctx.fillStyle = '#23231f';
      ctx.font = '11px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${b.label} · ${b.layers}F`, anchor.x, anchor.y - 10);
    }

    hitAreas.push({ id: b.id, top });
  }
  canvas._hitAreas = hitAreas;
}

function inside(point, poly) {
  let insideFlag = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const xi = poly[i].x; const yi = poly[i].y;
    const xj = poly[j].x; const yj = poly[j].y;
    const intersect = ((yi > point.y) !== (yj > point.y))
      && (point.x < ((xj - xi) * (point.y - yi)) / (yj - yi || 1e-9) + xi);
    if (intersect) insideFlag = !insideFlag;
  }
  return insideFlag;
}

// 绑定旋转、缩放与点选；返回解绑函数。
export function attachIso(canvas, getState, { onSelect } = {}) {
  let dragging = false;
  let last = null;
  let moved = 0;

  const point = (e) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (900 / rect.width),
      y: (e.clientY - rect.top) * (620 / rect.height),
    };
  };

  const down = (e) => {
    dragging = true;
    moved = 0;
    last = { x: e.clientX, y: e.clientY };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };

  const move = (e) => {
    if (!dragging) return;
    const dx = e.clientX - last.x;
    moved += Math.abs(dx) + Math.abs(e.clientY - last.y);
    last = { x: e.clientX, y: e.clientY };
    const state = getState();
    state.view.rot += dx * 0.008;
    drawIso(canvas, state);
  };

  const up = (e) => {
    if (dragging && moved < 3 && onSelect) {
      const p = point(e);
      const hit = [...(canvas._hitAreas || [])].reverse().find((area) => inside(p, area.top));
      onSelect(hit ? hit.id : null);
    }
    dragging = false;
  };

  const wheel = (e) => {
    if (!e.shiftKey && Math.abs(e.deltaY) < 2) return;
    e.preventDefault();
    const state = getState();
    state.view.zoom = Math.min(2.4, Math.max(0.5, state.view.zoom * (e.deltaY > 0 ? 0.94 : 1.06)));
    drawIso(canvas, state);
  };

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });

  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    canvas.removeEventListener('wheel', wheel);
  };
}
