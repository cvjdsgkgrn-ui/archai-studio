import {
  boundsOfPoints,
  polygonArea,
  polygonSelfIntersects,
  signedPolygonArea,
  type SiteLayer,
  type XY,
} from '@archai/core';

export interface SiteSetbacksValue {
  north: number;
  south: number;
  east: number;
  west: number;
}

export type SitePresetShape = 'rect' | 'l-shape' | 'trapezoid';

export function num(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function format(value: number, digits = 4): string {
  return String(Math.round(value * 10 ** digits) / 10 ** digits);
}

/** 按网格步长捕捉世界坐标（step <= 0 时不捕捉）。 */
export function snapPointToGrid(point: XY, step: number): XY {
  if (!Number.isFinite(step) || step <= 0) return point;
  const roundTo = (v: number) => Math.round(Math.round(v / step) * step * 1000) / 1000;
  return { x: roundTo(point.x), y: roundTo(point.y) };
}

/** 净用地面积（总用地扣除内洞，不小于 0）。 */
export function computeNetSiteArea(
  boundary: readonly XY[],
  holes: readonly (readonly XY[])[],
): number {
  const gross = polygonArea(boundary);
  const holesArea = holes.reduce((acc, ring) => acc + polygonArea(ring), 0);
  return Math.max(0, gross - holesArea);
}

/**
 * 按东/西/南/北四向规划退线计算场地内缩可建包络多边形。
 * - 轴对齐矩形时严格等于四边分别内缩对应米数；
 * - 斜边按外法向量在四向上的正投影加权内缩，相邻偏置线求交并校验不自交、不翻转。
 * - 若四向退线全为 0 或退线过深导致可建区退化，返回 null。
 */
export function computeSetbackPolygon(
  boundary: readonly XY[],
  setbacks: SiteSetbacksValue,
): XY[] | null {
  if (boundary.length < 3 || polygonSelfIntersects(boundary)) return null;
  const hasAny =
    setbacks.north > 0 || setbacks.south > 0 || setbacks.east > 0 || setbacks.west > 0;
  if (!hasAny) return null;

  const signed = signedPolygonArea(boundary);
  if (Math.abs(signed) < 1e-6) return null;
  const isCCW = signed > 0;
  const n = boundary.length;

  interface OffsetLine {
    p: XY;
    dx: number;
    dy: number;
  }

  const lines: OffsetLine[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = boundary[i]!;
    const b = boundary[(i + 1) % n]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len = Math.hypot(ex, ey);
    if (len < 1e-6) continue;
    // CCW 时向左 (-ey, ex) 为内法向；CW 时向右 (ey, -ex) 为内法向。
    const inx = isCCW ? -ey / len : ey / len;
    const iny = isCCW ? ex / len : -ex / len;
    const onx = -inx;
    const ony = -iny;
    const dist =
      Math.max(0, onx) * Math.max(0, setbacks.east) +
      Math.max(0, -onx) * Math.max(0, setbacks.west) +
      Math.max(0, ony) * Math.max(0, setbacks.north) +
      Math.max(0, -ony) * Math.max(0, setbacks.south);
    lines.push({
      p: { x: a.x + inx * dist, y: a.y + iny * dist },
      dx: ex / len,
      dy: ey / len,
    });
  }

  if (lines.length < 3) return null;

  const result: XY[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const prev = lines[(i - 1 + lines.length) % lines.length]!;
    const curr = lines[i]!;
    const denom = prev.dx * curr.dy - prev.dy * curr.dx;
    if (Math.abs(denom) < 1e-6) {
      result.push({
        x: Math.round(curr.p.x * 1000) / 1000,
        y: Math.round(curr.p.y * 1000) / 1000,
      });
      continue;
    }
    const rx = curr.p.x - prev.p.x;
    const ry = curr.p.y - prev.p.y;
    const t = (rx * curr.dy - ry * curr.dx) / denom;
    result.push({
      x: Math.round((prev.p.x + t * prev.dx) * 1000) / 1000,
      y: Math.round((prev.p.y + t * prev.dy) * 1000) / 1000,
    });
  }

  if (result.length < 3 || polygonSelfIntersects(result)) return null;
  const insetSigned = signedPolygonArea(result);
  // 若绕向翻转说明退线超过场地宽度/进深，已退化为无效包络。
  if (insetSigned === 0 || Math.sign(insetSigned) !== Math.sign(signed)) return null;
  const insetArea = Math.abs(insetSigned);
  const grossArea = Math.abs(signed);
  if (insetArea < 0.1 || insetArea >= grossArea) return null;

  // 验证每个顶点的偏置线方向未反转（防止矩形一边退线过深形成负向折返）。
  for (let i = 0; i < result.length; i += 1) {
    const a = result[i]!;
    const b = result[(i + 1) % result.length]!;
    const dot = (b.x - a.x) * lines[i]!.dx + (b.y - a.y) * lines[i]!.dy;
    if (dot <= 1e-4) return null;
  }

  return result;
}

/** 快速生成常用地块边界（单位米，原点在左下角）。 */
export function buildPresetBoundary(
  shape: SitePresetShape,
  rawWidth: number,
  rawDepth: number,
): XY[] {
  const w = Math.max(8, Math.round(rawWidth * 10) / 10);
  const d = Math.max(8, Math.round(rawDepth * 10) / 10);
  if (shape === 'l-shape') {
    const cutW = Math.round(w * 0.45 * 10) / 10;
    const cutD = Math.round(d * 0.45 * 10) / 10;
    return [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: d - cutD },
      { x: w - cutW, y: d - cutD },
      { x: w - cutW, y: d },
      { x: 0, y: d },
    ];
  }
  if (shape === 'trapezoid') {
    const inset = Math.round(w * 0.14 * 10) / 10;
    return [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w - inset, y: d },
      { x: inset * 0.5, y: d },
    ];
  }
  return [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: d },
    { x: 0, y: d },
  ];
}

const VECTOR_UNIT_LABEL: Record<string, string> = {
  unitless: '未声明',
  m: '米',
  mm: '毫米',
  cm: '厘米',
  dm: '分米',
  km: '千米',
  inch: '英寸',
  ft: '英尺',
  mile: '英里',
  yard: '码',
  pt: '磅',
  pc: '派卡',
  px: '像素',
};

export function vectorUnitLabel(units: string): string {
  return VECTOR_UNIT_LABEL[units] ?? units;
}

export function vectorLayerSummary(layer: SiteLayer): string {
  const count = layer.entityCount || layer.vectors.length;
  const unit = layer.vectorSource ? vectorUnitLabel(layer.vectorSource.units) : '未知单位';
  return `${layer.kind} · ${unit} · ${count} 实体`;
}

export function pdfPageSummary(layer: SiteLayer): string {
  return `pdf · 第 ${layer.page}/${layer.pageCount} 页 · ${layer.width}×${layer.height}px · ${
    layer.calibration ? '已配准' : '未配准'
  }`;
}

function attachmentFileUrl(id: number): string {
  return `/api/v1/attachments/${id}/file`;
}

export async function readAttachmentFile(id: number, name: string): Promise<File> {
  const response = await fetch(attachmentFileUrl(id));
  if (!response.ok) throw new Error(`原 PDF 读取失败（HTTP ${response.status}）`);
  const blob = await response.blob();
  return new File([blob], name, { type: 'application/pdf' });
}

/** 读取图片真实像素尺寸；上传前拿不到尺寸就没法给图层算初始比例。 */
export async function readImageSize(file: File): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('图片无法解码，换一张 PNG / JPG / WebP 试试'));
      image.src = url;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('图片尺寸为 0');
    return { width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function newLayerId(): string {
  const suffix =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `base-${Date.now().toString(36)}-${suffix}`;
}

export function layerBounds(draft: XY[]) {
  return (
    boundsOfPoints(draft) ?? {
      minX: 0,
      minY: 0,
      maxX: 80,
      maxY: 60,
      width: 80,
      height: 60,
    }
  );
}

/**
 * 纯前端生成场地红线 SVG：世界坐标 Y 向上，SVG Y 向下，用 translate(0, minY+maxY) scale(1,-1) 翻转，
 * 这样 viewBox 仍保持世界坐标，形状上下不翻；文字不进 flip 组，按翻转后的 Y 单独定位。
 */
export function buildSiteSvg({
  draft,
  holes,
  northAngle,
  setbackPolygon = null,
}: {
  draft: XY[];
  holes: XY[][];
  northAngle: number;
  setbackPolygon?: XY[] | null;
}): string | null {
  if (draft.length < 3) return null;
  const bounds = layerBounds(draft);
  const pad = 10;
  const width = bounds.width + pad * 2;
  const height = bounds.height + pad * 2;
  const points = draft.map((point) => `${format(point.x)} ${format(point.y)}`).join(' ');
  const ringPoints = (ring: XY[]) =>
    ring.map((point) => `${format(point.x)} ${format(point.y)}`).join(' ');
  const flip = `translate(0,${format(bounds.minY + bounds.maxY)}) scale(1,-1)`;
  const screenY = (worldY: number) => bounds.minY + bounds.maxY - worldY;

  const grid: string[] = [];
  const cols = Math.floor((bounds.maxX - bounds.minX) / 10);
  const rows = Math.floor((bounds.maxY - bounds.minY) / 10);
  for (let i = 0; i <= cols; i += 1) {
    const x = bounds.minX + i * 10;
    grid.push(
      `<line x1="${format(x)}" y1="${format(bounds.minY)}" x2="${format(x)}" y2="${format(
        bounds.maxY,
      )}" />`,
    );
  }
  for (let j = 0; j <= rows; j += 1) {
    const y = bounds.minY + j * 10;
    grid.push(
      `<line x1="${format(bounds.minX)}" y1="${format(y)}" x2="${format(
        bounds.maxX,
      )}" y2="${format(y)}" />`,
    );
  }

  const holesSvg = holes
    .filter((ring) => ring.length >= 3)
    .map(
      (ring) =>
        `<polygon points="${ringPoints(ring)}" transform="${flip}" fill="none" stroke="#111" stroke-width="0.25" />`,
    )
    .join('');

  const setbackSvg =
    setbackPolygon && setbackPolygon.length >= 3
      ? `<polygon points="${ringPoints(setbackPolygon)}" transform="${flip}" fill="rgba(180,83,9,0.06)" stroke="#b45309" stroke-width="0.3" stroke-dasharray="1.6 1" />`
      : '';

  const barX = bounds.minX + 10;
  const barY = bounds.minY + 10;
  const scaleBar =
    `<g transform="${flip}" stroke="#111" stroke-width="0.3">` +
    `<line x1="${format(barX)}" y1="${format(barY)}" x2="${format(barX + 20)}" y2="${format(
      barY,
    )}" />` +
    `<line x1="${format(barX)}" y1="${format(barY - 2)}" x2="${format(barX)}" y2="${format(
      barY + 2,
    )}" />` +
    `<line x1="${format(barX + 20)}" y1="${format(barY - 2)}" x2="${format(
      barX + 20,
    )}" y2="${format(barY + 2)}" />` +
    `</g>` +
    `<text x="${format(barX + 10)}" y="${format(
      screenY(barY) + 5,
    )}" text-anchor="middle" font-family="sans-serif" font-size="4" fill="#111">20 m</text>`;

  const northX = bounds.maxX - 12;
  const northY = bounds.maxY - 12;
  const northRad = (northAngle * Math.PI) / 180;
  const northLabelX = northX + 12 * Math.sin(northRad);
  const northLabelY = screenY(northY + 12 * Math.cos(northRad));
  const northArrow =
    `<g transform="${flip}"><g transform="rotate(${format(-northAngle)} ${format(
      northX,
    )} ${format(northY)})">` +
    `<line x1="${format(northX)}" y1="${format(northY - 2)}" x2="${format(
      northX,
    )}" y2="${format(northY + 6)}" stroke="#111" stroke-width="0.3" />` +
    `<polygon points="${format(northX)} ${format(northY + 9)} ${format(
      northX - 1.5,
    )} ${format(northY + 5)} ${format(northX + 1.5)} ${format(northY + 5)}" fill="#111" />` +
    `</g></g>` +
    `<text x="${format(northLabelX)}" y="${format(
      northLabelY,
    )}" text-anchor="middle" font-family="sans-serif" font-size="4" fill="#111">N</text>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${format(bounds.minX - pad)} ${format(
      bounds.minY - pad,
    )} ${format(width)} ${format(height)}">` +
    `<g transform="${flip}" stroke="#ddd" stroke-width="0.15">${grid.join('')}</g>` +
    setbackSvg +
    holesSvg +
    `<polygon points="${points}" transform="${flip}" fill="none" stroke="#111" stroke-width="0.4" />` +
    scaleBar +
    northArrow +
    `</svg>`
  );
}

export function downloadSiteSvg(params: {
  projectId: number;
  draft: XY[];
  holes: XY[][];
  northAngle: number;
  setbackPolygon?: XY[] | null;
}): boolean {
  const svg = buildSiteSvg(params);
  if (!svg) return false;
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `site-${params.projectId}.svg`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  return true;
}
