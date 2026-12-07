import { describe, expect, it } from 'vitest';
import { fitView, screenToWorld, zoomAt, clampScale } from './site-view.js';

const rectBounds = { minX: 0, minY: 0, maxX: 60, maxY: 40, width: 60, height: 40 };

describe('场地视口坐标（Y 向上）', () => {
  it('fitView 把世界包围盒放进视口，上边对应世界 maxY', () => {
    const view = fitView(rectBounds, { width: 800, height: 600 }, 48)!;
    expect(view.scale).toBeCloseTo(11.7333, 3);
    const left = (800 - 60 * view.scale) / 2;
    const top = (600 - 40 * view.scale) / 2;
    const topLeft = screenToWorld(left, top, view);
    expect(topLeft.x).toBeCloseTo(0, 5);
    expect(topLeft.y).toBeCloseTo(40, 5);
    const bottomRight = screenToWorld(left + 60 * view.scale, top + 40 * view.scale, view);
    expect(bottomRight.x).toBeCloseTo(60, 5);
    expect(bottomRight.y).toBeCloseTo(0, 5);
  });

  it('screenToWorld 屏幕向下，世界 Y 变小', () => {
    const view = fitView(rectBounds, { width: 800, height: 600 }, 48)!;
    expect(screenToWorld(300, 200, view).y).toBeGreaterThan(screenToWorld(300, 300, view).y);
  });

  it('zoomAt 保持锚点下的世界坐标不动', () => {
    const view = fitView(rectBounds, { width: 800, height: 600 }, 48)!;
    const before = screenToWorld(400, 300, view);
    const zoomed = zoomAt(view, 400, 300, 2);
    const after = screenToWorld(400, 300, zoomed);
    expect(after.x).toBeCloseTo(before.x, 5);
    expect(after.y).toBeCloseTo(before.y, 5);
    expect(zoomed.scale).toBeCloseTo(view.scale * 2, 6);
  });

  it('缩放夹在 0.2–400 像素/米，不给 0 或无穷', () => {
    expect(clampScale(0)).toBe(0.2);
    expect(clampScale(1e9)).toBe(400);
    expect(clampScale(12)).toBe(12);
  });

  it('视口未量出尺寸时 fitView 返回 null，不把视图打到 0', () => {
    expect(fitView(rectBounds, { width: 0, height: 0 })).toBeNull();
  });
});
