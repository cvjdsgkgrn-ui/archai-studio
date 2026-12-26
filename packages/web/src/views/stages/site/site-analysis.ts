import {
  boundsOfPoints,
  polygonCentroid,
  type SiteFeature,
  type Terrain,
  type XY,
} from '@archai/core';

/** Web Mercator 在指定纬度与缩放级别下的地面分辨率（米/像素）。 */
export function mercatorMetersPerPixel(lat: number, zoom: number): number {
  const clampedLat = Math.max(-85, Math.min(85, lat));
  return (156543.03392 * Math.cos((clampedLat * Math.PI) / 180)) / 2 ** zoom;
}

/** 经纬度转 Web Mercator 浮点瓦片坐标。 */
export function latLngToTile(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clampedLat * Math.PI) / 180;
  const n = 2 ** zoom;
  const x = ((lng + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return { x, y };
}

/** Web Mercator 浮点瓦片坐标反算经纬度。 */
export function tileToLatLng(x: number, y: number, zoom: number): { lat: number; lng: number } {
  const n = 2 ** zoom;
  const lng = (x / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  const lat = (latRad * 180) / Math.PI;
  return {
    lat: Math.round(lat * 100000) / 100000,
    lng: Math.round(lng * 100000) / 100000,
  };
}

/** 方位角（0°正北，顺时针）转中文八方位。 */
export function formatCompassDirection(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  const dirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'] as const;
  return dirs[Math.round(normalized / 45) % 8] ?? '北';
}

export interface SiteSolarSummary {
  latitude: number;
  summerNoonAltDeg: number;
  equinoxNoonAltDeg: number;
  winterNoonAltDeg: number;
  winterShadowRatio: number;
  mainDaylightSide: string;
}

/** 根据纬度与北向角计算夏至/春秋分/冬至正午高度角与冬至日照间距系数。 */
export function computeSiteSolarSummary(latitude: number, northAngle: number): SiteSolarSummary {
  const lat = Math.max(-66, Math.min(66, latitude));
  const absLat = Math.abs(lat);
  const clampAlt = (v: number) => Math.max(5, Math.min(90, Math.round(v * 10) / 10));
  const summerNoonAltDeg = clampAlt(90 - Math.abs(absLat - 23.44));
  const equinoxNoonAltDeg = clampAlt(90 - absLat);
  const winterNoonAltDeg = clampAlt(90 - (absLat + 23.44));
  const winterShadowRatio =
    Math.round((1 / Math.tan((winterNoonAltDeg * Math.PI) / 180)) * 100) / 100;
  // 北半球最佳采光面为真南（180°），南半球为真北（0°），叠加场地北向角换算到画布朝向。
  const idealAzimuth = lat >= 0 ? 180 + northAngle : northAngle;
  return {
    latitude: Math.round(lat * 100) / 100,
    summerNoonAltDeg,
    equinoxNoonAltDeg,
    winterNoonAltDeg,
    winterShadowRatio,
    mainDaylightSide: `${formatCompassDirection(idealAzimuth)}向`,
  };
}

export interface TerrainDrainageSummary {
  from: XY;
  to: XY;
  dropMeters: number;
  slopePercent: number;
  azimuthDeg: number;
  directionLabel: string;
}

/** 根据地形高程点估算主排水坡向（由最高点指向最低点）。 */
export function computeTerrainDrainage(terrain: Terrain | null): TerrainDrainageSummary | null {
  const spots = terrain?.spotLevels ?? [];
  if (spots.length < 2) return null;
  let high = spots[0]!;
  let low = spots[0]!;
  for (const s of spots) {
    if (s.z > high.z) high = s;
    if (s.z < low.z) low = s;
  }
  const drop = high.z - low.z;
  const dist = Math.hypot(low.x - high.x, low.y - high.y);
  if (drop < 0.2 || dist < 1) return null;
  const azimuthDeg =
    Math.round((((Math.atan2(low.x - high.x, low.y - high.y) * 180) / Math.PI + 360) % 360) * 10) /
    10;
  return {
    from: { x: high.x, y: high.y },
    to: { x: low.x, y: low.y },
    dropMeters: Math.round(drop * 100) / 100,
    slopePercent: Math.round((drop / dist) * 1000) / 10,
    azimuthDeg,
    directionLabel: `${formatCompassDirection(azimuthDeg + 180)} → ${formatCompassDirection(azimuthDeg)}`,
  };
}

/**
 * 基于场地红线、内洞与地形高程自动识别候选场地要素：
 * 1) 每个内洞 → 保留物候选（古树/现状建筑/水体保护区）；
 * 2) 最长红线边中点 → 主入口/临街焦点候选；
 * 3) 地形最高点（高差 ≥ 1m）→ 制高观景点候选；
 * 4) 异形多边形（顶点 ≥ 5）几何质心 → 核心空间节点候选。
 */
export function autoDetectSiteFeatures(
  boundary: readonly XY[],
  holes: readonly (readonly XY[])[],
  terrain: Terrain | null,
  existing: readonly SiteFeature[] = [],
): SiteFeature[] {
  if (boundary.length < 3) return [];
  const candidates: SiteFeature[] = [];
  const nearExisting = (x: number, y: number, kind: SiteFeature['kind']) =>
    existing.some((f) => f.kind === kind && Math.hypot(f.x - x, f.y - y) < 2.5);

  // 1) 内洞 → 保留物候选
  holes.forEach((ring, idx) => {
    if (ring.length < 3) return;
    const c = polygonCentroid(ring);
    const b = boundsOfPoints(ring);
    if (!c || !b) return;
    if (nearExisting(c.x, c.y, 'preserved')) return;
    const radius = Math.round((Math.max(b.width, b.height) / 2 + 1) * 10) / 10;
    candidates.push({
      id: `auto-preserved-hole-${idx + 1}`,
      kind: 'preserved',
      name: `内洞保留物 #${idx + 1}`,
      x: Math.round(c.x * 100) / 100,
      y: Math.round(c.y * 100) / 100,
      radius,
      note: '由场地内洞自动识别，建议补充具体保留对象（如古树、现状构筑物或保护水体）',
      action: '周边退让保护',
    });
  });

  // 2) 最长红线边中点 → 主入口/临街焦点
  let longestLen = 0;
  let longestMid: XY | null = null;
  let longestAzimuth = 180;
  for (let i = 0; i < boundary.length; i += 1) {
    const a = boundary[i]!;
    const b = boundary[(i + 1) % boundary.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > longestLen) {
      longestLen = len;
      longestMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      longestAzimuth =
        Math.round((((Math.atan2(b.y - a.y, a.x - b.x) * 180) / Math.PI + 360) % 360) * 10) / 10;
    }
  }
  if (longestMid && !nearExisting(longestMid.x, longestMid.y, 'focal')) {
    candidates.push({
      id: 'auto-focal-longest-edge',
      kind: 'focal',
      name: '主临街焦点（最长边）',
      x: Math.round(longestMid.x * 100) / 100,
      y: Math.round(longestMid.y * 100) / 100,
      radius: 4,
      azimuth: longestAzimuth,
      note: `自动识别最长红线边（约 ${Math.round(longestLen * 10) / 10} m），适合作为主入口或城市展示面焦点`,
    });
  }

  // 3) 地形最高点 → 制高观景点
  const drainage = computeTerrainDrainage(terrain);
  if (drainage && drainage.dropMeters >= 1 && !nearExisting(drainage.from.x, drainage.from.y, 'viewpoint')) {
    candidates.push({
      id: 'auto-viewpoint-peak',
      kind: 'viewpoint',
      name: '制高观景点',
      x: Math.round(drainage.from.x * 100) / 100,
      y: Math.round(drainage.from.y * 100) / 100,
      radius: 5,
      azimuth: drainage.azimuthDeg,
      note: `地形相对高点（高差 ${drainage.dropMeters} m），视线朝向低处 ${formatCompassDirection(drainage.azimuthDeg)}`,
    });
  }

  // 4) 异形地块（>=5 顶点）质心 → 空间核心焦点
  if (boundary.length >= 5) {
    const centroid = polygonCentroid(boundary);
    if (centroid && !nearExisting(centroid.x, centroid.y, 'focal')) {
      candidates.push({
        id: 'auto-focal-centroid',
        kind: 'focal',
        name: '异形地块核心节点',
        x: Math.round(centroid.x * 100) / 100,
        y: Math.round(centroid.y * 100) / 100,
        radius: 5,
        note: '异形场地几何重心，适合组织中庭、广场或公共核',
      });
    }
  }

  return candidates;
}
