// 底图图层的相似变换：像素坐标 ↔ 场地米制坐标。
//
// 约定：图像像素 (px, py) 以左上角为原点、py 向下；
// 世界坐标 (x, y) 以项目原点为原点、y 向上。
// world = T + s * R(rotation) * (px, -py)，rotation 顺时针为正。
//
// 这些函数刻意不碰 DOM：上传、加载图片、点击换算都在前端，
// 但矩阵和配准算法留在这里，便于用纯函数测试而不是靠浏览器试。
import type {
  LayerCalibration,
  SiteLayer,
  SiteVectorEntity,
  SiteVectorLayer,
} from '../schemas/site.js';
import { boundsOfPoints, type Bounds, type XY } from './geometry.js';

const DEG = Math.PI / 180;
const EPS = 1e-9;

export interface LayerTransform {
  scale: number;
  rotation: number;
  tx: number;
  ty: number;
}

export interface LayerLike {
  width: number;
  height: number;
  transform: LayerTransform;
  /** DXF 等矢量底图；坐标系是源图单位、y 向上，不经过图像 y 翻转。 */
  vectors?: SiteVectorEntity[];
}

export interface CalibrationResult {
  transform: LayerTransform;
  calibration: LayerCalibration;
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function normalizeRotation(value: number): number {
  if (!finite(value)) return 0;
  return ((value % 360) + 360) % 360;
}

/** 图像像素 -> 世界坐标。 */
export function imageToWorld(point: XY, layer: LayerLike): XY {
  const { scale, rotation, tx, ty } = layer.transform;
  const angle = rotation * DEG;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    x: tx + scale * (cos * point.x - sin * point.y),
    y: ty + scale * (-sin * point.x - cos * point.y),
  };
}

/** 世界坐标 -> 图像像素。imageToWorld 的逆变换。 */
export function worldToImage(point: XY, layer: LayerLike): XY {
  const { scale, rotation, tx, ty } = layer.transform;
  if (!(scale > EPS)) return { x: 0, y: 0 };
  const angle = rotation * DEG;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = point.x - tx;
  const dy = point.y - ty;
  return {
    x: (cos * dx - sin * dy) / scale,
    y: (-sin * dx - cos * dy) / scale,
  };
}

/**
 * 矢量源坐标 -> 世界坐标。
 *
 * 与 imageToWorld 的差别只在 y 轴：DXF 的 y 向上，所以不再做 -py 的翻转。
 * world = T + s * R(clockwise) * (x, y)。
 */
export function vectorToWorld(point: XY, layer: LayerLike): XY {
  const { scale, rotation, tx, ty } = layer.transform;
  const angle = rotation * DEG;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    x: tx + scale * (cos * point.x + sin * point.y),
    y: ty + scale * (-sin * point.x + cos * point.y),
  };
}

/** 世界坐标 -> 矢量源坐标。 */
export function worldToVector(point: XY, layer: LayerLike): XY {
  const { scale, rotation, tx, ty } = layer.transform;
  if (!(scale > EPS)) return { x: 0, y: 0 };
  const angle = rotation * DEG;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = point.x - tx;
  const dy = point.y - ty;
  return {
    x: (cos * dx - sin * dy) / scale,
    y: (sin * dx + cos * dy) / scale,
  };
}

/** 矢量实体的世界包围盒；不含空实体。 */
export function vectorWorldBounds(vectors: SiteVectorEntity[], layer: LayerLike): Bounds | null {
  const points = vectors.flatMap((entity) => entity.points.map((point) => vectorToWorld(point, layer)));
  return boundsOfPoints(points);
}

/**
 * 只算“当前真正会画出来”的矢量包围盒。
 *
 * CAD 图层可以逐个关闭；如果 fit 仍把隐藏图层的包围盒算进去，
 * 用户会看到画面被缩放去一个什么都没有的区域。没有声明图层时，
 * 实体全部按 0 层绘制，与 SiteCanvas 的过滤规则一致。
 */
export function visibleVectorWorldBounds(layer: LayerLike & { vectorLayers?: SiteVectorLayer[] }): Bounds | null {
  if (!layer.vectors?.length) return null;
  const visible = layer.vectorLayers?.length
    ? new Set(layer.vectorLayers.filter((item) => item.visible).map((item) => item.name))
    : null;
  const vectors = visible
    ? layer.vectors.filter((entity) => visible.has(entity.layer))
    : layer.vectors;
  return vectorWorldBounds(vectors, layer);
}


/** 图像四角在世界中的位置；用于视口适配与命中范围。 */
export function layerWorldCorners(layer: LayerLike): XY[] {
  const { width, height } = layer;
  return [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ].map((point) => imageToWorld(point, layer));
}

export function layerWorldBounds(layer: LayerLike): Bounds {
  const vectorBounds = layer.vectors?.length
    ? vectorWorldBounds(layer.vectors, layer)
    : null;
  if (vectorBounds) return vectorBounds;
  return (
    boundsOfPoints(layerWorldCorners(layer)) ?? {
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
      width: 0,
      height: 0,
    }
  );
}

/**
 * 两点配准：把源图上的两个像素点映射到世界。
 *
 * - 第一个点保持它当前所在的世界位置，作为锚点；
 * - distance 是两点真实距离（米）；
 * - bearing 是从北顺时针的基线方位角；为空时保留现有旋转，只改比例。
 *   给方位角时，第二点会落在锚点 + distance * (sin(bearing), cos(bearing))。
 *
 * 返回值包含完整 transform 以及可持久化的 calibration；输入退化时返回 null，
 * 由调用方给出用户能看懂的提示，不在纯函数里拼 UI 文案。
 */
export function calibrateLayerByTwoPoints(
  layer: LayerLike,
  input: { points: [XY, XY]; distance: number; bearing: number | null },
): CalibrationResult | null {
  const [first, second] = input.points;
  const vx = second.x - first.x;
  const vy = second.y - first.y;
  const pixelLength = Math.hypot(vx, vy);
  if (!finite(pixelLength) || pixelLength <= EPS) return null;
  if (!finite(input.distance) || input.distance <= 0) return null;
  if (input.bearing !== null && !finite(input.bearing)) return null;

  const current = layer.transform;
  const anchor = imageToWorld(first, layer);
  const scale = input.distance / pixelLength;

  let angle: number;
  if (input.bearing === null) {
    angle = normalizeRotation(current.rotation) * DEG;
  } else {
    // 已知世界向量 w；解 A(θ) * s * v = w。
    // A = [[c, -sin],[-sin, -c]]，代入后得到下面两式：
    //   c*vx - sin*vy = wx/s
    //  -sin*vx - c*vy = wy/s
    // bearing 的向量按约定是 (sin, cos)。
    const wx = input.distance * Math.sin(input.bearing * DEG);
    const wy = input.distance * Math.cos(input.bearing * DEG);
    const ax = wx / scale;
    const ay = wy / scale;
    const denominator = vx * vx + vy * vy;
    const cos = (ax * vx - ay * vy) / denominator;
    const sin = -(ay * vx + ax * vy) / denominator;
    angle = Math.atan2(sin, cos);
  }

  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const tx = anchor.x - scale * (cos * first.x - sin * first.y);
  const ty = anchor.y - scale * (-sin * first.x - cos * first.y);
  const transform: LayerTransform = {
    scale,
    rotation: normalizeRotation(angle / DEG),
    tx,
    ty,
  };

  return {
    transform,
    calibration: {
      points: [{ ...first }, { ...second }],
      distance: input.distance,
      bearing: input.bearing,
    },
  };
}

/** 只改旋转、保持第一个像素点的世界位置不动。 */
export function rotateLayerAroundImagePoint(
  layer: LayerLike,
  imagePoint: XY,
  rotation: number,
): LayerTransform {
  const anchor = imageToWorld(imagePoint, layer);
  const angle = normalizeRotation(rotation) * DEG;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    scale: layer.transform.scale,
    rotation: normalizeRotation(rotation),
    tx: anchor.x - layer.transform.scale * (cos * imagePoint.x - sin * imagePoint.y),
    ty: anchor.y - layer.transform.scale * (-sin * imagePoint.x - cos * imagePoint.y),
  };
}

/** 给新导入的图片算出“按场地大小居中放置”的初始变换。 */
export function fitLayerIntoBounds(
  imageSize: { width: number; height: number },
  target: Bounds,
  padding = 0.8,
): LayerTransform {
  const width = Math.max(1, imageSize.width);
  const height = Math.max(1, imageSize.height);
  const scale = Math.min(
    (Math.max(target.width, 0.01) * padding) / width,
    (Math.max(target.height, 0.01) * padding) / height,
  );
  const centerX = (target.minX + target.maxX) / 2;
  const centerY = (target.minY + target.maxY) / 2;
  return {
    scale,
    rotation: 0,
    tx: centerX - (width * scale) / 2,
    ty: centerY + (height * scale) / 2,
  };
}

/** 类型守卫：只有带真实像素尺寸的图片底图（含 PDF 当前页渲染图）才参与配准。 */
export function isRasterLayer(layer: SiteLayer): boolean {
  return (
    (layer.kind === 'raster' || layer.kind === 'pdf') &&
    layer.width > 1 &&
    layer.height > 1 &&
    Boolean(layer.url)
  );
}

/** 类型守卫：按独立矢量资产渲染的底图（DXF / SVG）。 */
export function isVectorLayer(layer: SiteLayer): boolean {
  return layer.kind === 'dxf' || layer.kind === 'svg';
}
