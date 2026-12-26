/** 阶段 2 环境分析与视口模式纯计算（不依赖 three.js，便于单测）。 */

export type RenderStyle = 'solid' | 'wireframe' | 'sketch';
export type ClipAxis = 'none' | 'x' | 'y' | 'z';
export type SolarTerm = 'winter' | 'dahan' | 'equinox' | 'summer';

export const SOLAR_TERMS: Record<SolarTerm, { label: string; declinationDeg: number }> = {
  winter: { label: '冬至', declinationDeg: -23.44 },
  dahan: { label: '大寒', declinationDeg: -20.14 },
  equinox: { label: '春分', declinationDeg: 0 },
  summer: { label: '夏至', declinationDeg: 23.44 },
};

export interface SunState {
  elevationDeg: number;
  /** 从正北顺时针计数的方位角（0°=北, 90°=东, 180°=南, 270°=西）。 */
  azimuthDeg: number;
  /** 场景坐标（X=东, Y=上, Z=南）。 */
  x: number;
  y: number;
  z: number;
  isDaylight: boolean;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * 计算指定纬度、节气与真太阳时（小时，如 9.5 表示 09:30）的太阳位置。
 * 场景约定：+X 为东、+Y 为上、+Z 为南（北半球正午太阳位于 +Z，阴影投向 -Z）。
 */
export function computeSunPosition(
  latitudeDeg: number,
  term: SolarTerm,
  hour: number,
  distance = 120,
): SunState {
  const lat = Math.max(-66, Math.min(66, latitudeDeg)) * DEG_TO_RAD;
  const dec = SOLAR_TERMS[term].declinationDeg * DEG_TO_RAD;
  const clampedHour = Math.max(5, Math.min(19, hour));
  const hourAngle = (clampedHour - 12) * 15 * DEG_TO_RAD;

  const sinAlt = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle);
  const elevationRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const elevationDeg = round1(elevationRad * RAD_TO_DEG);

  // 水平方向分量：east = +X，south = +Z
  const east = -Math.cos(dec) * Math.sin(hourAngle);
  const south = Math.sin(lat) * Math.cos(dec) * Math.cos(hourAngle) - Math.cos(lat) * Math.sin(dec);
  const up = sinAlt;

  let azimuthDeg = Math.atan2(east, -south) * RAD_TO_DEG;
  if (azimuthDeg < 0) azimuthDeg += 360;

  // 若太阳低于地平线，抬高到 1° 避免阴影相机退化
  const safeUp = Math.max(up, Math.sin(1 * DEG_TO_RAD));
  const norm = Math.hypot(east, safeUp, south) || 1;

  return {
    elevationDeg,
    azimuthDeg: round1(azimuthDeg % 360),
    x: round2((east / norm) * distance),
    y: round2((safeUp / norm) * distance),
    z: round2((south / norm) * distance),
    isDaylight: elevationDeg > 0.5,
  };
}

/** 格式化 9.5 → "09:30"。 */
export function formatSolarHour(hour: number): string {
  const h = Math.floor(hour);
  const m = Math.round((hour - h) * 60);
  const hh = String(m === 60 ? h + 1 : h).padStart(2, '0');
  const mm = String(m === 60 ? 0 : m).padStart(2, '0');
  return `${hh}:${mm}`;
}

export interface ClipPlaneSpec {
  normal: [number, number, number];
  constant: number;
  valueMeters: number;
}

/** 生成 3D 剖切平面参数：保留沿轴坐标 ≤ valueMeters 的一侧。 */
export function computeClipPlaneSpec(
  axis: ClipAxis,
  ratio: number,
  siteW: number,
  siteD: number,
  maxH: number,
): ClipPlaneSpec | null {
  if (axis === 'none') return null;
  const r = Math.max(0.05, Math.min(1, ratio));
  if (axis === 'x') {
    const val = round1(r * siteW);
    return { normal: [-1, 0, 0], constant: val, valueMeters: val };
  }
  if (axis === 'y') {
    const val = round1(r * Math.max(4, maxH));
    return { normal: [0, -1, 0], constant: val, valueMeters: val };
  }
  const val = round1(r * siteD);
  return { normal: [0, 0, -1], constant: val, valueMeters: val };
}
