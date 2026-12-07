import type { XY } from '@archai/core';

/** 屏幕像素/米；世界 Y 向上，屏幕 Y 向下。 */
export interface SiteView {
  x: number;
  y: number;
  scale: number;
}

export interface SiteViewport {
  width: number;
  height: number;
}

export interface SiteBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

const MIN_SCALE = 0.2;
const MAX_SCALE = 400;

export function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
}

/**
 * 把世界包围盒放进视口。
 *
 * x 轴与屏幕同向，y 轴相反：屏幕顶部对应世界 maxY。
 * 返回 null 表示视口还没量出尺寸，调用方应保持当前视图。
 */
export function fitView(bounds: SiteBounds, size: SiteViewport, margin = 48): SiteView | null {
  if (size.width <= 0 || size.height <= 0) return null;
  const width = Math.max(1, bounds.width);
  const height = Math.max(1, bounds.height);
  const scale = clampScale(
    Math.min((size.width - margin * 2) / width, (size.height - margin * 2) / height),
  );
  return {
    x: (size.width - width * scale) / 2 - bounds.minX * scale,
    y: (size.height - height * scale) / 2 + bounds.maxY * scale,
    scale,
  };
}

/** 屏幕坐标（相对视口左上角）转世界坐标，Y 向上。 */
export function screenToWorld(x: number, y: number, view: SiteView): XY {
  return {
    x: (x - view.x) / view.scale,
    y: -(y - view.y) / view.scale,
  };
}

/** 以屏幕锚点为中心缩放，保证锚点下的世界坐标不动。 */
export function zoomAt(view: SiteView, anchorX: number, anchorY: number, factor: number): SiteView {
  const nextScale = clampScale(view.scale * factor);
  if (nextScale === view.scale) return view;
  return {
    x: anchorX - (anchorX - view.x) * (nextScale / view.scale),
    y: anchorY - (anchorY - view.y) * (nextScale / view.scale),
    scale: nextScale,
  };
}
