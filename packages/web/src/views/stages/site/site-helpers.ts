import { boundsOfPoints, type SiteLayer, type XY } from '@archai/core';

export function num(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function format(value: number, digits = 4): string {
  return String(Math.round(value * 10 ** digits) / 10 ** digits);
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
}: {
  draft: XY[];
  holes: XY[][];
  northAngle: number;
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
