// 分区图渲染：细胞式多边形 + 流线 + 入口 + 疏散。
//
// 画法要点（都为了「可读」而不是「好看」）：
//   分区   Power Diagram 多边形，按功能区着色，画圆角
//   流线   从圆心出发的平滑曲线（Catmull-Rom 转贝塞尔），不是折线
//   入口   主入口/次入口/后勤/地库，用箭头+标签标在边界
//   疏散   楼梯落在流线交叉与最不利点，标出服务半径
//
// 不给中间产物：只输出最终这一张。

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Catmull-Rom → 贝塞尔，让流线是曲线而不是折线
function smoothPath(points) {
  if (points.length < 2) return '';
  let d = 'M' + points[0].x.toFixed(1) + ',' + points[0].y.toFixed(1);
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ' C' + c1x.toFixed(1) + ',' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1) + ' ' + p2.x.toFixed(1) + ',' + p2.y.toFixed(1);
  }
  return d;
}

function roundPolyPath(poly, radius = 3.2, samples = 5) {
  const n = poly.length;
  if (n < 3) return '';
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const prev = poly[(i - 1 + n) % n];
    const cur = poly[i];
    const next = poly[(i + 1) % n];
    const d1 = Math.hypot(prev.x - cur.x, prev.y - cur.y);
    const d2 = Math.hypot(next.x - cur.x, next.y - cur.y);
    const r = Math.min(radius, d1 * 0.3, d2 * 0.3);
    if (r < 0.5) { pts.push(cur); continue; }
    const v1 = { x: (prev.x - cur.x) / d1, y: (prev.y - cur.y) / d1 };
    const v2 = { x: (next.x - cur.x) / d2, y: (next.y - cur.y) / d2 };
    const p1 = { x: cur.x + v1.x * r, y: cur.y + v1.y * r };
    const p2 = { x: cur.x + v2.x * r, y: cur.y + v2.y * r };
    for (let k = 0; k <= samples; k += 1) {
      const t = k / samples;
      const mt = 1 - t;
      pts.push({
        x: mt * mt * p1.x + 2 * mt * t * cur.x + t * t * p2.x,
        y: mt * mt * p1.y + 2 * mt * t * cur.y + t * t * p2.y,
      });
    }
  }
  return 'M' + pts.map((p) => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' L') + ' Z';
}

const ZONE_STYLE = {
  public:      { fill: '#f5e7dd', stroke: '#b8604a' },
  performance: { fill: '#ebd9cd', stroke: '#8f3325' },
  backstage:   { fill: '#e5e8d8', stroke: '#5c6b3f' },
  admin:       { fill: '#e0e6ea', stroke: '#46606f' },
  service:     { fill: '#e6e3dc', stroke: '#6b6558' },
};

// 把一条流线拆成 去程段 与 回程段：方向与已走过段相反的算回程
function splitRetrace(pts) {
  const legs = [];
  const seen = [];
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    let back = false;
    for (const s2 of seen) {
      if (ux * s2.x + uy * s2.y < -0.75) { back = true; break; }
    }
    if (!back) seen.push({ x: ux, y: uy });
    legs.push({ a, b, back });
  }
  return legs;
}
export function renderPlan(diagram, opts = {}) {
  const { box, cells, nodes, flows, flow, entries, stairs, evac } = diagram;
  const flowList = flows || (flow ? [{ id: 'main', points: flow, color: '#a8402f', width: 2.6, label: '流线' }] : []);
  const W = box.w;
  const H = box.h;
  const pad = 34;
  const SC = 13;           // 每米像素
  const vw = W * SC + pad * 2;
  const vh = H * SC + pad * 2;
  const X = (x) => pad + x * SC;
  // 建筑坐标 y 向北；SVG y 向下
  const Y = (y) => vh - pad - y * SC;

  const o = [];
  o.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + vw + ' ' + vh + '" width="' + vw + '" height="' + vh + '">');
  o.push('<rect width="' + vw + '" height="' + vh + '" fill="#f6f3ea"/>');

  // 场地
  o.push('<rect x="' + X(0) + '" y="' + Y(H) + '" width="' + W*SC + '" height="' + H*SC + '" fill="#fffdf7" stroke="#cfc8b6" stroke-width="1.6"/>');

  // 分区
  const byId = new Map((nodes || cells).map((n) => [n.id, n]));
  for (const c of cells) {
    const n = byId.get(c.id);
    if (!n) continue;
    const st = ZONE_STYLE[n.kind] || ZONE_STYLE.public;
    const scaled = c.poly.map((p) => ({ x: X(p.x), y: Y(p.y) }));
    o.push('<path d="' + roundPolyPath(scaled) + '" fill="' + st.fill + '" stroke="' + st.stroke + '" stroke-width="1.5" stroke-opacity="0.85"/>');
  }

  // 多条流线：一条连续曲线，宽度按人流性质
  for (const f of flowList) {
    const pts = (f.points || []).map((p) => ({ x: X(p.x), y: Y(p.y) }));
    if (pts.length < 2) continue;
    const wpx = Math.max(1.4, (f.width || 3) * 0.85);
    const col = f.color || '#a8402f';
    // 低张力 Catmull-Rom → 三次贝塞尔：张力 0.18，拐弯柔和但不过冲。
    // 折线横平竖直太生硬，弹簧曲线又会甩出场地，0.18 是两者之间。
    const T = 0.18;
    let d = 'M' + pts[0].x.toFixed(1) + ',' + pts[0].y.toFixed(1);
    for (let i2 = 0; i2 < pts.length - 1; i2 += 1) {
      const q0 = pts[i2 - 1] || pts[i2];
      const q1 = pts[i2];
      const q2 = pts[i2 + 1];
      const q3 = pts[i2 + 2] || q2;
      const c1x = q1.x + (q2.x - q0.x) * T;
      const c1y = q1.y + (q2.y - q0.y) * T;
      const c2x = q2.x - (q3.x - q1.x) * T;
      const c2y = q2.y - (q3.y - q1.y) * T;
      d += ' C' + c1x.toFixed(1) + ',' + c1y.toFixed(1)
         + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1)
         + ' ' + q2.x.toFixed(1) + ',' + q2.y.toFixed(1);
    }
    o.push('<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + wpx.toFixed(1) + '" stroke-opacity="0.62" stroke-linejoin="round" stroke-linecap="round"/>');
    const last = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    const ang = Math.atan2(last.y - prev.y, last.x - prev.x);
    o.push('<circle cx="' + last.x.toFixed(1) + '" cy="' + last.y.toFixed(1) + '" r="2.8" fill="' + col + '"/>');
    const t1 = ang + 2.5;
    const t2 = ang - 2.5;
    o.push('<path d="M' + (last.x + Math.cos(t1) * 7).toFixed(1) + ',' + (last.y + Math.sin(t1) * 7).toFixed(1) + ' L' + last.x.toFixed(1) + ',' + last.y.toFixed(1) + ' L' + (last.x + Math.cos(t2) * 7).toFixed(1) + ',' + (last.y + Math.sin(t2) * 7).toFixed(1) + '" fill="none" stroke="' + col + '" stroke-width="1.3" stroke-opacity="0.85"/>');
  }
  // 分区标签
  for (const c of cells) {
    const n = byId.get(c.id);
    if (!n) continue;
    const cx = X(c.centroid.x);
    const cy = Y(c.centroid.y);
    const size = Math.min(15, Math.max(9.5, Math.sqrt(c.area) * 0.75));
    o.push('<text x="' + cx.toFixed(1) + '" y="' + (cy + 4).toFixed(1) + '" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="' + size.toFixed(1) + '" fill="#2b2b26">' + esc(n.label) + '</text>');
    if (c.area > 120) {
      o.push('<text x="' + cx.toFixed(1) + '" y="' + (cy + 4 + size * 0.85).toFixed(1) + '" text-anchor="middle" font-family="monospace" font-size="' + (size * 0.62).toFixed(1) + '" fill="#8a8577">' + Math.round(c.area) + '㎡</text>');
    }
  }

  // 入口
  for (const e of entries || []) {
    const x = X(e.x);
    const y = Y(e.y);
    const isMain = e.kind === 'entry-main';
    const color = isMain ? '#a8402f' : (e.kind === 'service' || e.kind === 'parking-ramp' ? '#6b6558' : '#3a3a32');
    o.push('<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (isMain ? 5.5 : 4) + '" fill="' + color + '"/>');
    o.push('<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (isMain ? 10 : 7.5) + '" fill="none" stroke="' + color + '" stroke-width="1" stroke-opacity="0.55"/>');
    o.push('<text x="' + x.toFixed(1) + '" y="' + (y + (e.y > H * 0.5 ? 20 : -13)).toFixed(1) + '" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="10.5" fill="' + color + '" font-weight="' + (isMain ? '600' : '400') + '">' + esc(e.label) + '</text>');
  }

  // 楼梯 + 服务半径
  for (const s of stairs || []) {
    const x = X(s.x);
    const y = Y(s.y);
    o.push('<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (evac && evac.limit ? evac.limit * SC : 0) + '" fill="#2b6a4a" fill-opacity="0.045" stroke="#2b6a4a" stroke-width="0.8" stroke-opacity="0.3" stroke-dasharray="4 4"/>');
  }
  for (const s of stairs || []) {
    const x = X(s.x);
    const y = Y(s.y);
    o.push('<rect x="' + (x - 6).toFixed(1) + '" y="' + (y - 6).toFixed(1) + '" width="12" height="12" rx="1.5" fill="#2b6a4a" stroke="#fff" stroke-width="1.3"/>');
    o.push('<text x="' + x.toFixed(1) + '" y="' + (y + 3.4).toFixed(1) + '" text-anchor="middle" font-family="monospace" font-size="8" fill="#fff">' + esc(s.label || '梯') + '</text>');
  }

  // 标题与图例
  o.push('<text x="' + pad + '" y="' + (pad - 12) + '" font-family="Georgia, serif" font-size="15" fill="#1e1e19">功能分区 · 由流线与关系强度推导</text>');
  const ly = vh - 12;
  let lx = pad;
  const legend = flowList.map((f) => [f.color || '#a8402f', f.label || '流线']).concat([['#2b6a4a', '疏散楼梯']]);
  for (const [c, t] of legend) {
    o.push('<rect x="' + lx + '" y="' + (ly - 8) + '" width="9" height="9" fill="' + c + '"/>');
    o.push('<text x="' + (lx + 13) + '" y="' + ly + '" font-family="PingFang SC, sans-serif" font-size="10" fill="#6b6558">' + t + '</text>');
    lx += 78;
  }
  if (evac) {
    o.push('<text x="' + (vw - pad) + '" y="' + ly + '" text-anchor="end" font-family="monospace" font-size="9.5" fill="#8a8577">' + esc(evac.rule) + ' · 最不利点 ' + (evac.worst || 0) + 'm / 限值 ' + evac.limit + 'm</text>');
  }
  o.push('</svg>');
  return o.join('\n');
}
