// 表皮轴测预览：把面片投影成 SVG。按面法向做明暗，才有立体感。
import { buildFacadeAll } from './facade.mjs';

function iso(x, y, z) {
  const k = 0.86;
  return [(x - y) * k, (x + y) * 0.5 * k - z];
}

// 用面片实际朝向定亮度。比「按高度上色」靠谱：高度上色会把相邻面混成一片，看不出鳍片。
function shade(face) {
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

export function facadeSvg(blocks, site, params, name) {
  const built = buildFacadeAll(blocks, params);
  const title = name || '表皮';
  const W = 1400, H = 900, pad = 70;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const part of built.parts) {
    for (const f of part.faces) {
      for (const pt of f) {
        const [px, py] = iso(pt.x, pt.y, pt.z);
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }
  if (!Number.isFinite(minX)) { minX = 0; maxX = 1; minY = 0; maxY = 1; }
  const s = Math.min((W - pad * 2) / Math.max(1, maxX - minX), (H - pad * 2) / Math.max(1, maxY - minY));
  const cx = (W - (maxX - minX) * s) / 2 - minX * s;
  const cy = (H - (maxY - minY) * s) / 2 - minY * s;
  const P = function (pt) {
    const xy = iso(pt.x, pt.y, pt.z);
    return [(xy[0] * s + cx).toFixed(1), (xy[1] * s + cy).toFixed(1)];
  };

  const ordered = [];
  for (const part of built.parts) {
    for (const f of part.faces) {
      let depth = 0;
      for (const pt of f) depth += pt.x + pt.y - pt.z * 0.5;
      ordered.push({ f: f, depth: depth / f.length });
    }
  }
  ordered.sort(function (a, b) { return a.depth - b.depth; });

  const polys = ordered.map(function (item) {
    const pts = item.f.map(P).map(function (xy) { return xy[0] + ',' + xy[1]; }).join(' ');
    const k = shade(item.f);
    const r = Math.round(158 * k + 30);
    const g = Math.round(96 * k + 26);
    const b = Math.round(58 * k + 22);
    return '<polygon points="' + pts + '" fill="rgb(' + r + ',' + g + ',' + b + ')" stroke="rgba(30,30,25,0.18)" stroke-width="0.3"/>';
  });

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">',
    '<rect width="' + W + '" height="' + H + '" fill="#f2efe6"/>',
    '<text x="' + pad + '" y="46" font-family="Georgia,serif" font-size="24" fill="#1e1e19">' + title + ' · ' + built.params.style + '</text>',
    '<text x="' + pad + '" y="72" font-family="monospace" font-size="12.5" fill="#6f6d61">'
      + built.totalFaces + ' faces · sp ' + built.params.sp + 'm · dmax ' + built.params.dmax + 'm · wdir ' + built.params.wdir + '° · ' + built.blocks + ' blocks</text>',
    '<g>' + polys.join('') + '</g>',
    '</svg>',
  ].join('\n');
}
