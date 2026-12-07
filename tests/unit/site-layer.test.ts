import { describe, expect, it } from 'vitest';
import {
  calibrateLayerByTwoPoints,
  imageToWorld,
  layerWorldBounds,
  rotateLayerAroundImagePoint,
  visibleVectorWorldBounds,
  worldToImage,
} from '../../packages/core/src/site/layer.js';

const identity = {
  width: 100,
  height: 80,
  transform: { scale: 1, rotation: 0, tx: 0, ty: 0 },
};

describe('底图图层坐标变换', () => {
  it('像素 y 向下、世界 y 向上：左上角不动，图像向右下落在世界负 y', () => {
    expect(imageToWorld({ x: 0, y: 0 }, identity)).toEqual({ x: 0, y: 0 });
    expect(imageToWorld({ x: 10, y: 20 }, identity)).toEqual({ x: 10, y: -20 });
  });

  it('worldToImage 是 imageToWorld 的逆变换', () => {
    const layer = { ...identity, transform: { scale: 2.5, rotation: 37, tx: 12, ty: -8 } };
    const source = { x: 43, y: 67 };
    const world = imageToWorld(source, layer);
    const back = worldToImage(world, layer);
    expect(back.x).toBeCloseTo(source.x, 9);
    expect(back.y).toBeCloseTo(source.y, 9);
  });

  it('rotation=90° 顺时针：图像右边缘转向世界 -Y', () => {
    const layer = { ...identity, transform: { scale: 1, rotation: 90, tx: 0, ty: 0 } };
    expect(imageToWorld({ x: 1, y: 0 }, layer).x).toBeCloseTo(0, 9);
    expect(imageToWorld({ x: 1, y: 0 }, layer).y).toBeCloseTo(-1, 9);
    expect(imageToWorld({ x: 0, y: 1 }, layer).x).toBeCloseTo(-1, 9);
  });

  it('两点配准不给方位角时只改比例，第一点的世界位置不动', () => {
    const layer = { ...identity, transform: { scale: 1, rotation: 30, tx: 4, ty: 7 } };
    const result = calibrateLayerByTwoPoints(layer, {
      points: [
        { x: 10, y: 10 },
        { x: 40, y: 50 },
      ],
      distance: 100,
      bearing: null,
    });
    expect(result).not.toBeNull();
    const before = imageToWorld({ x: 10, y: 10 }, layer);
    const after = imageToWorld({ x: 10, y: 10 }, { ...layer, transform: result!.transform });
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    expect(result!.transform.rotation).toBeCloseTo(30, 9);
    const pixelLength = Math.hypot(30, 40);
    expect(result!.transform.scale).toBeCloseTo(100 / pixelLength, 9);
  });

  it('给方位角时同时求比例和旋转，第二点落在给定方位', () => {
    const layer = identity;
    for (const [bearing, expected] of [
      [0, { x: 10, y: 10 }],
      [90, { x: 30, y: -10 }],
      [180, { x: 10, y: -30 }],
      [270, { x: -10, y: -10 }],
    ] as const) {
      const result = calibrateLayerByTwoPoints(layer, {
        points: [
          { x: 10, y: 10 },
          { x: 20, y: 10 },
        ],
        distance: 20,
        bearing,
      });
      const calibrated = { ...layer, transform: result!.transform };
      const second = imageToWorld({ x: 20, y: 10 }, calibrated);
      expect(second.x).toBeCloseTo(expected.x, 9);
      expect(second.y).toBeCloseTo(expected.y, 9);
    }
  });

  it('退化输入返回 null，不产生 NaN transform', () => {
    expect(
      calibrateLayerByTwoPoints(identity, {
        points: [
          { x: 10, y: 10 },
          { x: 10, y: 10 },
        ],
        distance: 10,
        bearing: null,
      }),
    ).toBeNull();
    expect(
      calibrateLayerByTwoPoints(identity, {
        points: [
          { x: 10, y: 10 },
          { x: 20, y: 10 },
        ],
        distance: 0,
        bearing: null,
      }),
    ).toBeNull();
  });

  it('旋转围绕指定像素点进行，锚点不动', () => {
    const layer = { ...identity, transform: { scale: 2, rotation: 10, tx: 5, ty: 6 } };
    const anchor = { x: 20, y: 30 };
    const before = imageToWorld(anchor, layer);
    const transform = rotateLayerAroundImagePoint(layer, anchor, 75);
    const after = imageToWorld(anchor, { ...layer, transform });
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    expect(transform.rotation).toBe(75);
  });

  it('旋转后的图层包围盒覆盖四个角，而不是只用左上角', () => {
    const layer = { ...identity, transform: { scale: 1, rotation: 45, tx: 10, ty: 10 } };
    const bounds = layerWorldBounds(layer);
    expect(bounds.width).toBeGreaterThan(100);
    expect(bounds.height).toBeGreaterThan(80);
  });

  it('只看可见 CAD 图层的包围盒；整层关闭时返回 null，不让 fit 缩放到空白', () => {
    const layer = {
      ...identity,
      vectors: [
        {
          type: 'polyline' as const,
          layer: 'A-ON',
          points: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
          closed: false,
          elevation: null,
        },
        {
          type: 'polyline' as const,
          layer: 'A-OFF',
          points: [{ x: 1000, y: 0 }, { x: 1010, y: 0 }],
          closed: false,
          elevation: null,
        },
      ],
      vectorLayers: [
        { name: 'A-ON', color: 3, visible: true, entityCount: 1 },
        { name: 'A-OFF', color: 5, visible: false, entityCount: 1 },
      ],
    };
    expect(visibleVectorWorldBounds(layer)).toMatchObject({
      minX: 0,
      maxX: 10,
      width: 10,
    });
    expect(
      visibleVectorWorldBounds({
        ...layer,
        vectorLayers: layer.vectorLayers.map((item) => ({ ...item, visible: false })),
      }),
    ).toBeNull();
  });
});
