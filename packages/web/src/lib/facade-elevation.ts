// 第 8 阶段：五立面（四向立面 + 第五立面屋顶与露台）/ 剖面投影与建筑客装材质控制引擎
// - 直接消费第 6 阶段三维体块（Massing）与第 7 阶段参数化平面构件（FloorPlanModel）
// - 正交投影生成四向建筑立面（南/北/东/西）、第五立面（屋顶与露台平面）及 A-A / B-B 建筑剖面
// - 计算实测窗墙比（WWR）、屋面与露台面积、标高线与轴号投影，并导出分图层 AutoCAD DXF（R12 / AC1009）
import {
  OPENING_KIND_META,
  buildInitialFloorPlanModel,
  resolveFloorLevels,
  wallLengthM,
  type FloorLevelInfo,
  type FloorPlanModel,
  type OpeningKind,
} from './floor-plan-model.js';
import type { Massing, MassingBlock, Project, StyleRecord } from './types.js';

export type ElevationView =
  | 'south'
  | 'north'
  | 'east'
  | 'west'
  | 'roof'
  | 'section-aa'
  | 'section-bb';

export type FacadeShadingStyle = 'none' | 'louver-v' | 'louver-h' | 'fin' | 'eave';

export type RoofFinishStyle = 'gravel' | 'green' | 'terrace' | 'solar' | 'pitched-tile';

export type TerraceCanopyStyle = 'none' | 'pergola' | 'skylight' | 'pavilion';

export interface FacadeMaterialSpec {
  version: 1;
  presetId: string;
  presetName: string;
  exteriorWallName: string;
  exteriorWallColor: string;
  accentName: string;
  accentColor: string;
  frameName: string;
  frameColor: string;
  glazingColor: string;
  roofName: string;
  roofColor: string;
  roofFinish: RoofFinishStyle;
  terraceCanopy: TerraceCanopyStyle;
  canopyHeightM: number;
  roofSlopePct: number;
  terraceFinishName: string;
  interiorFloorName: string;
  interiorWallName: string;
  interiorCeilingName: string;
  moduleM: number;
  shadingStyle: FacadeShadingStyle;
  parapetHeightM: number;
  targetWwrPct: number;
}

export const ELEVATION_VIEW_META: Record<
  ElevationView,
  { label: string; short: string; isSection: boolean; isRoofPlan: boolean; code: string }
> = {
  south: { label: '南立面（主立面）', short: '南立面', isSection: false, isRoofPlan: false, code: 'SOUTH ELEVATION' },
  north: { label: '北立面', short: '北立面', isSection: false, isRoofPlan: false, code: 'NORTH ELEVATION' },
  east: { label: '东立面', short: '东立面', isSection: false, isRoofPlan: false, code: 'EAST ELEVATION' },
  west: { label: '西立面', short: '西立面', isSection: false, isRoofPlan: false, code: 'WEST ELEVATION' },
  roof: {
    label: '第五立面（屋顶与露台平面）',
    short: '第五立面（屋顶）',
    isSection: false,
    isRoofPlan: true,
    code: 'ROOF PLAN (5TH FACADE)',
  },
  'section-aa': { label: 'A-A 横剖面', short: 'A-A 剖面', isSection: true, isRoofPlan: false, code: 'SECTION A-A' },
  'section-bb': { label: 'B-B 纵剖面', short: 'B-B 剖面', isSection: true, isRoofPlan: false, code: 'SECTION B-B' },
};

export const SHADING_STYLE_META: Record<FacadeShadingStyle, string> = {
  none: '无附加遮阳',
  'louver-v': '竖向格栅',
  'louver-h': '水平遮阳百叶',
  fin: '竖向肋片',
  eave: '深挑檐线条',
};

export const ROOF_FINISH_META: Record<RoofFinishStyle, string> = {
  gravel: '平屋面 · 浅灰保护层',
  green: '种植屋面 · 屋顶花园',
  terrace: '上人露台 · 木/石铺装',
  solar: '光伏屋面 · 太阳能阵列',
  'pitched-tile': '坡屋面 · 金属瓦/铝镁锰',
};

export const TERRACE_CANOPY_META: Record<TerraceCanopyStyle, string> = {
  none: '无屋顶构架',
  pergola: '露台格栅花架',
  skylight: '屋顶采光天窗',
  pavilion: '露台雨棚 / 退台顶盖',
};

export const FACADE_PRESETS: readonly FacadeMaterialSpec[] = [
  {
    version: 1,
    presetId: 'modern-minimal',
    presetName: '现代极简 · 清水混凝土',
    exteriorWallName: '浅灰清水混凝土板',
    exteriorWallColor: '#e2e8f0',
    accentName: '阳极氧化浅铝线条',
    accentColor: '#94a3b8',
    frameName: '炭黑断桥铝合金',
    frameColor: '#1e293b',
    glazingColor: '#bae6fd',
    roofName: '深灰金属压顶',
    roofColor: '#475569',
    roofFinish: 'terrace',
    terraceCanopy: 'pavilion',
    canopyHeightM: 2.8,
    roofSlopePct: 2,
    terraceFinishName: '浅灰烧面花岗岩架空铺装',
    interiorFloorName: '浅灰微水泥自流平',
    interiorWallName: '哑光素白艺术漆',
    interiorCeilingName: '无主灯石膏平顶 + 暗槽',
    moduleM: 2.4,
    shadingStyle: 'fin',
    parapetHeightM: 1.1,
    targetWwrPct: 38,
  },
  {
    version: 1,
    presetId: 'regional-courtyard',
    presetName: '地域转译 · 粉墙黛瓦木格栅',
    exteriorWallName: '暖白肌理石灰岩',
    exteriorWallColor: '#f5f0e6',
    accentName: '原木防腐竖向格栅',
    accentColor: '#b47b44',
    frameName: '深古铜铝合金框',
    frameColor: '#44372c',
    glazingColor: '#cfe8f3',
    roofName: '青灰铝镁锰坡檐',
    roofColor: '#3f4b56',
    roofFinish: 'pitched-tile',
    terraceCanopy: 'pergola',
    canopyHeightM: 2.7,
    roofSlopePct: 3,
    terraceFinishName: '青石板 + 防腐木廊架露台',
    interiorFloorName: '哑光青石板 / 暖胡桃木',
    interiorWallName: '稻草肌理夯土白墙',
    interiorCeilingName: '木纹格栅吊顶',
    moduleM: 1.8,
    shadingStyle: 'louver-v',
    parapetHeightM: 0.9,
    targetWwrPct: 32,
  },
  {
    version: 1,
    presetId: 'eco-timber',
    presetName: '自然木构 · 生态深檐',
    exteriorWallName: '浅米砂岩干挂',
    exteriorWallColor: '#efe7d6',
    accentName: '碳化雪松木遮阳檐',
    accentColor: '#9a6b3e',
    frameName: '暖棕木铝复合窗',
    frameColor: '#5c4632',
    glazingColor: '#d7f0f5',
    roofName: '浅灰种植屋面女儿墙',
    roofColor: '#64748b',
    roofFinish: 'green',
    terraceCanopy: 'pergola',
    canopyHeightM: 2.8,
    roofSlopePct: 2,
    terraceFinishName: '屋顶轻质种植土 + 碳化木步道',
    interiorFloorName: '浅枫木实木复合地板',
    interiorWallName: '亚麻质感吸音墙板',
    interiorCeilingName: '胶合木梁外露吊顶',
    moduleM: 2.0,
    shadingStyle: 'eave',
    parapetHeightM: 1.0,
    targetWwrPct: 40,
  },
  {
    version: 1,
    presetId: 'industrial-loft',
    presetName: '工业 Loft · 红砖钢构',
    exteriorWallName: '陶土红砖 / 耐候板',
    exteriorWallColor: '#c97b63',
    accentName: '炭黑工字钢肋片',
    accentColor: '#334155',
    frameName: '极窄黑钢窗框',
    frameColor: '#0f172a',
    glazingColor: '#cbd5e1',
    roofName: '深炭压型钢板收边',
    roofColor: '#1e293b',
    roofFinish: 'gravel',
    terraceCanopy: 'skylight',
    canopyHeightM: 1.8,
    roofSlopePct: 2,
    terraceFinishName: '细石混凝土保护层 + 钢结构天窗',
    interiorFloorName: '灰白水磨石地坪',
    interiorWallName: '清水红砖 + 灰泥墙面',
    interiorCeilingName: '机电管线裸顶喷深灰',
    moduleM: 1.5,
    shadingStyle: 'louver-h',
    parapetHeightM: 1.2,
    targetWwrPct: 35,
  },
  {
    version: 1,
    presetId: 'parametric-tech',
    presetName: '先锋公建 · 穿孔铝板幕墙',
    exteriorWallName: '银灰蜂窝铝板',
    exteriorWallColor: '#d8e1ec',
    accentName: '香槟银穿孔遮阳板',
    accentColor: '#64748b',
    frameName: '隐藏式幕墙明框',
    frameColor: '#334155',
    glazingColor: '#93c5fd',
    roofName: '流线型金属檐口',
    roofColor: '#334155',
    roofFinish: 'solar',
    terraceCanopy: 'skylight',
    canopyHeightM: 2.2,
    roofSlopePct: 2,
    terraceFinishName: '金属屋面 + 光伏采光一体化天窗',
    interiorFloorName: '浅灰环氧磨石',
    interiorWallName: '穿孔铝板吸音墙面',
    interiorCeilingName: '折面蜂窝铝板吊顶',
    moduleM: 3.0,
    shadingStyle: 'louver-h',
    parapetHeightM: 1.3,
    targetWwrPct: 48,
  },
];

export function matchPresetFromStyleLeading(leading: string[]): FacadeMaterialSpec {
  const joined = leading.join(' ');
  if (/地域|中式|传统|岭南|文脉|古典/.test(joined)) {
    return { ...FACADE_PRESETS[1]! };
  }
  if (/生态|自然|木|绿|亲生物|乡村/.test(joined)) {
    return { ...FACADE_PRESETS[2]! };
  }
  if (/工业|复古|红砖|粗野|loft/i.test(joined)) {
    return { ...FACADE_PRESETS[3]! };
  }
  if (/先锋|科技|未来|参数|高技/.test(joined)) {
    return { ...FACADE_PRESETS[4]! };
  }
  return { ...FACADE_PRESETS[0]! };
}

export function buildInitialFacadeSpec(
  project: Project | undefined,
  latestStyle: StyleRecord | null,
): FacadeMaterialSpec {
  const saved = project?.site_data?.facadeSpec as Partial<FacadeMaterialSpec> | undefined;
  const fallback = matchPresetFromStyleLeading(latestStyle?.leading ?? []);
  if (saved && saved.version === 1 && typeof saved.exteriorWallColor === 'string') {
    return { ...fallback, ...saved, version: 1 };
  }
  return fallback;
}

interface ProjectedBlock {
  id: string;
  label: string;
  u0: number;
  u1: number;
  z0: number;
  z1: number;
  roofHeight: number;
  roofType: 'flat' | 'shed' | 'gable' | 'hip';
  depthOrder: number;
  depthRank: number;
  floorElevs: number[];
  steppedTiers?: Array<{ u0: number; u1: number; z0: number; z1: number }>;
  isCut: boolean;
}

interface ProjectedOpening {
  id: string;
  kind: 'door' | 'window';
  rawKind?: OpeningKind;
  isSuggested?: boolean;
  u0: number;
  u1: number;
  z0: number;
  z1: number;
}

interface ProjectedRoofBulkhead {
  id: string;
  label: string;
  u0: number;
  u1: number;
  z0: number;
  z1: number;
}

interface ProjectedStair {
  id: string;
  label: string;
  u0: number;
  u1: number;
  z0: number;
  z1: number;
  flights: number;
}

interface ProjectedGridLine {
  id: string;
  label: string;
  u: number;
}

export interface ElevationProjection {
  view: ElevationView;
  minU: number;
  maxU: number;
  spanM: number;
  maxHeightM: number;
  levels: FloorLevelInfo[];
  gridLines: ProjectedGridLine[];
  blocks: ProjectedBlock[];
  openings: ProjectedOpening[];
  suggestedOpenings: ProjectedOpening[];
  roofBulkheads: ProjectedRoofBulkhead[];
  stairs: ProjectedStair[];
  facadeAreaM2: number;
  openingAreaM2: number;
  wwrPct: number;
}

interface RoofProjectedBlock {
  id: string;
  label: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  elev: number;
  roofType: 'flat' | 'shed' | 'gable' | 'hip';
  roofHeight: number;
  areaM2: number;
  isTerrace: boolean;
}

interface RoofProjectedCanopy {
  id: string;
  blockId: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  style: Exclude<TerraceCanopyStyle, 'none'>;
  heightM: number;
}

interface RoofProjectedStair {
  id: string;
  label: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface RoofPlanProjection {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  spanX: number;
  spanY: number;
  maxHeightM: number;
  gridXLines: ProjectedGridLine[];
  gridYLines: ProjectedGridLine[];
  blocks: RoofProjectedBlock[];
  canopies: RoofProjectedCanopy[];
  roofStairs: RoofProjectedStair[];
  totalRoofAreaM2: number;
  terraceAreaM2: number;
  canopyAreaM2: number;
}

export const ELEVATION_DXF_LAYERS = [
  { name: 'A-ELEV-GROUND', color: 7 },
  { name: 'A-ELEV-OUTLINE', color: 7 },
  { name: 'A-ELEV-SHADE', color: 8 },
  { name: 'A-ELEV-OPEN', color: 4 },
  { name: 'A-ELEV-SLAB', color: 3 },
  { name: 'A-ELEV-GRID', color: 1 },
  { name: 'A-ELEV-LEVEL', color: 2 },
  { name: 'A-ANNO', color: 7 },
] as const;

export const ROOF_DXF_LAYERS = [
  { name: 'A-ROOF-OUTLINE', color: 7 },
  { name: 'A-ROOF-PARAPET', color: 8 },
  { name: 'A-ROOF-RIDGE', color: 2 },
  { name: 'A-ROOF-TERRACE', color: 3 },
  { name: 'A-ROOF-CANOPY', color: 4 },
  { name: 'A-ROOF-STAIR', color: 6 },
  { name: 'A-ELEV-GRID', color: 1 },
  { name: 'A-ANNO', color: 7 },
] as const;

function resolveRawBlocks(massing: Massing | null, levels: FloorLevelInfo[]): MassingBlock[] {
  return massing && massing.blocks.length > 0
    ? massing.blocks
    : [
        {
          id: 'fallback_block',
          label: '示意主楼',
          mW: 24,
          mD: 16,
          ox: 0,
          oy: 0,
          layers: levels.length,
          floorH: 4.2,
          heights: levels.map((l) => l.floorHeight),
          mH: levels.reduce((s, l) => s + l.floorHeight, 0),
          baseElev: 0,
          color: '#cbd8ec',
          note: '',
        },
      ];
}

function getBlockBounds(blocks: MassingBlock[]) {
  if (!blocks.length) {
    return { minX: 0, maxX: 24, minY: 0, maxY: 16 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const b of blocks) {
    minX = Math.min(minX, b.ox);
    maxX = Math.max(maxX, b.ox + b.mW);
    minY = Math.min(minY, b.oy);
    maxY = Math.max(maxY, b.oy + b.mD);
  }
  return { minX, maxX, minY, maxY };
}

/** 将三维体块与参数化平面构件正交投影为立面图或建筑剖面图。 */
export function projectElevationView(
  massing: Massing | null,
  floorPlan: FloorPlanModel | null,
  view: ElevationView,
  spec: FacadeMaterialSpec,
): ElevationProjection {
  const plan = floorPlan ?? buildInitialFloorPlanModel(undefined, massing, 8, 8);
  const levels = resolveFloorLevels(massing, plan.customLevels);
  const rawBlocks = resolveRawBlocks(massing, levels);

  const bb = getBlockBounds(rawBlocks);
  const midX = (bb.minX + bb.maxX) / 2;
  const midY = (bb.minY + bb.maxY) / 2;

  const mapU = (x: number, y: number): number => {
    switch (view) {
      case 'south':
      case 'roof':
      case 'section-aa':
        return x;
      case 'north':
        return bb.maxX - (x - bb.minX);
      case 'west':
      case 'section-bb':
        return y;
      case 'east':
        return bb.maxY - (y - bb.minY);
    }
  };

  const depthOf = (x: number, y: number): number => {
    switch (view) {
      case 'south':
      case 'roof':
        return -y; // y 越大（越靠南）越靠前，depthOrder 越大越晚绘制（遮挡后方）
      case 'north':
        return y;
      case 'east':
        return -x;
      case 'west':
        return x;
      case 'section-aa':
        return -Math.abs(y - midY);
      case 'section-bb':
        return -Math.abs(x - midX);
    }
  };

  const blocks: ProjectedBlock[] = rawBlocks
    .map((b) => {
      const uA = mapU(b.ox, b.oy);
      const uB = mapU(b.ox + b.mW, b.oy + b.mD);
      const u0 = Math.min(uA, uB);
      const u1 = Math.max(uA, uB);
      const z0 = Number(b.baseElev) || 0;
      const z1 = z0 + Math.max(3, Number(b.mH) || 4.2);
      const roofType = b.roof?.type ?? 'flat';
      const roofHeight = roofType === 'flat' ? spec.parapetHeightM : Math.max(0.6, b.roof?.height ?? 2.0);
      const isCut =
        view === 'section-aa'
          ? midY >= b.oy - 0.1 && midY <= b.oy + b.mD + 0.1
          : view === 'section-bb'
            ? midX >= b.ox - 0.1 && midX <= b.ox + b.mW + 0.1
            : false;
      const floorElevs = levels
        .map((lv) => lv.elev)
        .filter((ev) => ev > z0 + 0.25 && ev < z1 - 0.25);

      let steppedTiers: Array<{ u0: number; u1: number; z0: number; z1: number }> | undefined;
      if (Array.isArray(b.insets) && b.insets.some((ins) => ins && (ins.n || ins.s || ins.e || ins.w))) {
        const layers = Math.max(1, Number(b.layers) || 1);
        const heights =
          Array.isArray(b.heights) && b.heights.length >= layers
            ? b.heights
            : Array.from({ length: layers }, () => Math.max(3, Number(b.floorH) || 4.0));
        let curZ = z0;
        const tiers: Array<{ u0: number; u1: number; z0: number; z1: number }> = [];
        for (let i = 0; i < layers; i += 1) {
          const ins = b.insets[i] ?? { n: 0, s: 0, e: 0, w: 0 };
          const x0 = b.ox + (Number(ins.w) || 0);
          const x1 = b.ox + b.mW - (Number(ins.e) || 0);
          const y0 = b.oy + (Number(ins.n) || 0);
          const y1 = b.oy + b.mD - (Number(ins.s) || 0);
          const tuA = mapU(x0, y0);
          const tuB = mapU(x1, y1);
          const fh = Math.max(2.2, Number(heights[i]) || 3.6);
          tiers.push({
            u0: Math.min(tuA, tuB),
            u1: Math.max(tuA, tuB),
            z0: curZ,
            z1: curZ + fh,
          });
          curZ += fh;
        }
        steppedTiers = tiers;
      }

      return {
        id: b.id,
        label: b.label,
        u0,
        u1,
        z0,
        z1,
        roofHeight,
        roofType,
        depthOrder: depthOf(b.ox + b.mW / 2, b.oy + b.mD / 2),
        depthRank: 1,
        floorElevs,
        ...(steppedTiers ? { steppedTiers } : {}),
        isCut,
      };
    })
    .sort((a, b) => a.depthOrder - b.depthOrder);

  if (blocks.length > 1) {
    const minD = blocks[0]!.depthOrder;
    const maxD = blocks[blocks.length - 1]!.depthOrder;
    const spanD = maxD - minD;
    blocks.forEach((b, idx) => {
      b.depthRank = spanD > 1e-4 ? (b.depthOrder - minD) / spanD : idx / (blocks.length - 1);
    });
  }

  // 投影轴网线
  const targetOrientation =
    view === 'south' || view === 'north' || view === 'roof' || view === 'section-aa'
      ? 'vertical'
      : 'horizontal';
  const gridLines: ProjectedGridLine[] = plan.axes
    .filter((a) => a.orientation === targetOrientation)
    .map((a) => ({
      id: a.id,
      label: a.label,
      u: targetOrientation === 'vertical' ? mapU(a.coord, bb.minY) : mapU(bb.minX, a.coord),
    }))
    .sort((a, b) => a.u - b.u);

  // 投影平面图中的门窗洞口到当前立面/剖面
  const wallById = new Map(plan.walls.map((w) => [w.id, w]));
  const levelByFloor = new Map(levels.map((l) => [l.floor, l]));
  const openings: ProjectedOpening[] = [];
  for (const op of plan.openings ?? []) {
    const wall = wallById.get(op.wallId);
    if (!wall) continue;
    const len = wallLengthM(wall);
    if (len < 0.2) continue;
    const ux = (wall.x2 - wall.x1) / len;
    const uy = (wall.y2 - wall.y1) / len;
    const xA = wall.x1 + ux * (op.offsetM - op.widthM / 2);
    const yA = wall.y1 + uy * (op.offsetM - op.widthM / 2);
    const xB = wall.x1 + ux * (op.offsetM + op.widthM / 2);
    const yB = wall.y1 + uy * (op.offsetM + op.widthM / 2);
    const uA = mapU(xA, yA);
    const uB = mapU(xB, yB);
    const u0 = Math.min(uA, uB);
    const u1 = Math.max(uA, uB);
    if (u1 - u0 < 0.25) continue;
    const lv = levelByFloor.get(wall.floor) ?? levels[0]!;
    const z0 = lv.elev + op.sillHeightM;
    const z1 = z0 + op.heightM;
    openings.push({
      id: op.id,
      kind: OPENING_KIND_META[op.kind].category,
      rawKind: op.kind,
      isSuggested: false,
      u0,
      u1,
      z0,
      z1,
    });
  }

  // 出屋面楼梯间塔楼轮廓（平屋面立面/剖面增加真实天际线起伏）
  const maxFloor = levels.length;
  const roofBulkheads: ProjectedRoofBulkhead[] = [];
  if (view !== 'roof') {
    for (const s of plan.stairs) {
      if (s.endFloor < maxFloor) continue;
      const uA = mapU(s.x - s.width / 2, s.y - s.depth / 2);
      const uB = mapU(s.x + s.width / 2, s.y + s.depth / 2);
      const bu0 = Math.min(uA, uB);
      const bu1 = Math.max(uA, uB);
      const hostBlock = [...blocks]
        .reverse()
        .find((b) => b.roofType === 'flat' && bu0 >= b.u0 - 0.2 && bu1 <= b.u1 + 0.2);
      if (!hostBlock) continue;
      roofBulkheads.push({
        id: `bh_${s.id}`,
        label: s.label,
        u0: bu0,
        u1: bu1,
        z0: hostBlock.z1,
        z1: hostBlock.z1 + 2.6,
      });
    }
  }

  // 参数化示意立面分窗：仅对「当前无实测门窗洞口重叠」的楼层段补齐，绝不污染 proj.openings / wwrPct 统计
  const suggestedOpenings: ProjectedOpening[] = [];
  const isSectionView = view === 'section-aa' || view === 'section-bb';
  if (!isSectionView && view !== 'roof') {
    const wwrRatio = Math.max(0.2, Math.min(0.68, spec.targetWwrPct / 100));
    const isRibbonPreset = spec.presetId === 'parametric-tech';
    const frontBlockId = blocks[blocks.length - 1]?.id;

    for (const b of blocks) {
      const span = b.u1 - b.u0;
      if (span < 4.5) continue;
      const zStops = [b.z0, ...b.floorElevs, b.z1];
      for (let fi = 0; fi < zStops.length - 1; fi += 1) {
        const fz0 = zStops[fi]!;
        const fz1 = zStops[fi + 1]!;
        const fh = fz1 - fz0;
        if (fh < 2.6) continue;

        const hasReal = openings.some(
          (o) =>
            o.u1 > b.u0 + 0.4 &&
            o.u0 < b.u1 - 0.4 &&
            o.z1 > fz0 + 0.4 &&
            o.z0 < fz1 - 0.4,
        );
        if (hasReal) continue;

        const margin = Math.max(0.9, Math.min(1.8, span * 0.06));
        const usable = span - margin * 2;
        if (usable < 2.2) continue;

        const isGround = fi === 0 && fz0 < 0.5;
        const isMainEntryFace = isGround && b.id === frontBlockId && view === 'south' && span >= 9;
        const bayTarget = Math.max(2.6, Math.min(5.2, spec.moduleM * (spec.moduleM < 2.2 ? 2 : 1.5)));
        const bayCount = Math.max(1, Math.floor(usable / bayTarget));
        const bayPitch = usable / bayCount;
        const entryIdx = isMainEntryFace ? Math.floor(bayCount / 2) : -1;

        for (let bi = 0; bi < bayCount; bi += 1) {
          const bayCenter = b.u0 + margin + (bi + 0.5) * bayPitch;
          if (bi === entryIdx) {
            const dw = Math.min(3.4, bayPitch * 0.72);
            const dh = Math.min(fh - 0.7, 3.0);
            suggestedOpenings.push({
              id: `sug_${b.id}_f${fi}_e`,
              kind: 'door',
              rawKind: 'double-door',
              isSuggested: true,
              u0: Math.round((bayCenter - dw / 2) * 100) / 100,
              u1: Math.round((bayCenter + dw / 2) * 100) / 100,
              z0: fz0,
              z1: Math.round((fz0 + dh) * 100) / 100,
            });
            continue;
          }

          if (isRibbonPreset && !isGround) {
            const ww = bayPitch * 0.92;
            const sill = fz0 + Math.max(0.85, fh * 0.24);
            const head = fz1 - Math.max(0.55, fh * 0.16);
            suggestedOpenings.push({
              id: `sug_${b.id}_f${fi}_r${bi}`,
              kind: 'window',
              rawKind: 'window',
              isSuggested: true,
              u0: Math.round((bayCenter - ww / 2) * 100) / 100,
              u1: Math.round((bayCenter + ww / 2) * 100) / 100,
              z0: Math.round(sill * 100) / 100,
              z1: Math.round(head * 100) / 100,
            });
            continue;
          }

          const sill = isGround ? fz0 + 0.12 : fz0 + Math.max(0.85, fh * 0.22);
          const head = fz1 - Math.max(0.52, fh * 0.14);
          const winH = Math.max(1.2, head - sill);
          const widthFraction = Math.max(0.38, Math.min(0.78, (wwrRatio * fh) / winH));
          const ww = Math.max(1.1, bayPitch * widthFraction);
          suggestedOpenings.push({
            id: `sug_${b.id}_f${fi}_w${bi}`,
            kind: 'window',
            rawKind: isGround ? 'french-window' : 'window',
            isSuggested: true,
            u0: Math.round((bayCenter - ww / 2) * 100) / 100,
            u1: Math.round((bayCenter + ww / 2) * 100) / 100,
            z0: Math.round(sill * 100) / 100,
            z1: Math.round(head * 100) / 100,
          });
        }
      }
    }
  }

  // 剖面模式下投影楼梯间梯段
  const stairs: ProjectedStair[] = [];
  if (view === 'section-aa' || view === 'section-bb') {
    for (const s of plan.stairs) {
      const uA = mapU(s.x - s.width / 2, s.y - s.depth / 2);
      const uB = mapU(s.x + s.width / 2, s.y + s.depth / 2);
      const startLv = levelByFloor.get(s.startFloor) ?? levels[0]!;
      const endLv = levelByFloor.get(s.endFloor) ?? levels[levels.length - 1]!;
      stairs.push({
        id: s.id,
        label: s.label,
        u0: Math.min(uA, uB),
        u1: Math.max(uA, uB),
        z0: startLv.elev,
        z1: endLv.elev + endLv.floorHeight,
        flights: Math.max(1, s.endFloor - s.startFloor + 1),
      });
    }
  }

  const minU = Math.min(...blocks.map((b) => b.u0), 0);
  const maxU = Math.max(...blocks.map((b) => b.u1), 24);
  const spanM = Math.round(Math.max(1, maxU - minU) * 100) / 100;
  const canopyAdd = spec.terraceCanopy !== 'none' ? Math.max(0, spec.canopyHeightM) : 0;
  const bulkheadTop = roofBulkheads.length > 0 ? Math.max(...roofBulkheads.map((bh) => bh.z1)) : 0;
  const maxHeightM =
    Math.round(
      Math.max(
        ...blocks.map((b) =>
          b.roofType === 'flat' ? b.z1 + Math.max(b.roofHeight, canopyAdd) : b.z1 + b.roofHeight,
        ),
        bulkheadTop,
        4.5,
      ) * 100,
    ) / 100;

  const facadeAreaM2 =
    Math.round(blocks.reduce((sum, b) => sum + (b.u1 - b.u0) * (b.z1 - b.z0), 0) * 10) / 10;
  const rawOpeningArea = openings.reduce((sum, o) => sum + (o.u1 - o.u0) * (o.z1 - o.z0), 0);
  const openingAreaM2 = Math.round(rawOpeningArea * 10) / 10;
  const wwrPct =
    facadeAreaM2 > 0
      ? Math.min(95, Math.round((rawOpeningArea / facadeAreaM2) * 1000) / 10)
      : 0;

  return {
    view,
    minU,
    maxU,
    spanM,
    maxHeightM,
    levels,
    gridLines,
    blocks,
    openings,
    suggestedOpenings,
    roofBulkheads,
    stairs,
    facadeAreaM2,
    openingAreaM2,
    wwrPct,
  };
}

/** 投影第五立面（屋顶与露台平面图）：含退台露台、屋脊/找坡线、露台构架/采光天窗与出屋面楼梯间。 */
export function projectRoofPlan(
  massing: Massing | null,
  floorPlan: FloorPlanModel | null,
  spec: FacadeMaterialSpec,
): RoofPlanProjection {
  const plan = floorPlan ?? buildInitialFloorPlanModel(undefined, massing, 8, 8);
  const levels = resolveFloorLevels(massing, plan.customLevels);
  const rawBlocks = resolveRawBlocks(massing, levels);
  const bb = getBlockBounds(rawBlocks);

  const rawTops = rawBlocks.map((b) => {
    const z0 = Number(b.baseElev) || 0;
    const z1 = z0 + Math.max(3, Number(b.mH) || 4.2);
    const roofType = b.roof?.type ?? 'flat';
    const roofHeight = roofType === 'flat' ? spec.parapetHeightM : Math.max(0.6, b.roof?.height ?? 2.0);
    return { b, z1, roofType, roofHeight };
  });

  const highestElev = Math.max(...rawTops.map((t) => t.z1), 0);

  // 低标高体块先绘制、高标高体块后绘制，退台屋面自然成为上人露台
  const blocks: RoofProjectedBlock[] = rawTops
    .map(({ b, z1, roofType, roofHeight }) => {
      const areaM2 = Math.round(b.mW * b.mD * 10) / 10;
      const isSteppedLower = z1 < highestElev - 0.5;
      const isTerrace =
        roofType === 'flat' &&
        (isSteppedLower || spec.roofFinish === 'terrace' || spec.roofFinish === 'green');
      return {
        id: b.id,
        label: b.label,
        x0: b.ox,
        y0: b.oy,
        x1: b.ox + b.mW,
        y1: b.oy + b.mD,
        elev: Math.round(z1 * 100) / 100,
        roofType,
        roofHeight,
        areaM2,
        isTerrace,
      };
    })
    .sort((a, b) => a.elev - b.elev);

  // 屋顶构架 / 露台雨棚 / 采光天窗
  const canopies: RoofProjectedCanopy[] = [];
  if (spec.terraceCanopy !== 'none') {
    for (const b of blocks) {
      if (b.roofType !== 'flat') continue;
      const w = b.x1 - b.x0;
      const d = b.y1 - b.y0;
      if (w < 4 || d < 4) continue;
      const marginX = Math.max(1.2, w * 0.22);
      const marginY = Math.max(1.2, d * 0.24);
      canopies.push({
        id: `canopy_${b.id}`,
        blockId: b.id,
        x0: Math.round((b.x0 + marginX) * 100) / 100,
        y0: Math.round((b.y0 + marginY) * 100) / 100,
        x1: Math.round((b.x1 - marginX) * 100) / 100,
        y1: Math.round((b.y1 - marginY) * 100) / 100,
        style: spec.terraceCanopy,
        heightM: spec.canopyHeightM,
      });
    }
  }

  // 出屋面楼梯间（通至顶层的楼梯间投影）
  const maxFloor = levels.length;
  const roofStairs: RoofProjectedStair[] = plan.stairs
    .filter((s) => s.endFloor >= maxFloor)
    .map((s) => ({
      id: s.id,
      label: `${s.label}（出屋面）`,
      x0: s.x - s.width / 2,
      y0: s.y - s.depth / 2,
      x1: s.x + s.width / 2,
      y1: s.y + s.depth / 2,
    }));

  const gridXLines: ProjectedGridLine[] = plan.axes
    .filter((a) => a.orientation === 'vertical')
    .map((a) => ({ id: a.id, label: a.label, u: a.coord }))
    .sort((a, b) => a.u - b.u);

  const gridYLines: ProjectedGridLine[] = plan.axes
    .filter((a) => a.orientation === 'horizontal')
    .map((a) => ({ id: a.id, label: a.label, u: a.coord }))
    .sort((a, b) => a.u - b.u);

  const spanX = Math.round(Math.max(1, bb.maxX - bb.minX) * 100) / 100;
  const spanY = Math.round(Math.max(1, bb.maxY - bb.minY) * 100) / 100;
  const canopyAdd = spec.terraceCanopy !== 'none' ? Math.max(0, spec.canopyHeightM) : 0;
  const maxHeightM =
    Math.round(
      Math.max(
        ...blocks.map((b) =>
          b.roofType === 'flat' ? b.elev + Math.max(b.roofHeight, canopyAdd) : b.elev + b.roofHeight,
        ),
        4.5,
      ) * 100,
    ) / 100;

  const totalRoofAreaM2 =
    Math.round(blocks.reduce((sum, b) => sum + b.areaM2, 0) * 10) / 10;
  const terraceAreaM2 =
    Math.round(blocks.filter((b) => b.isTerrace).reduce((sum, b) => sum + b.areaM2, 0) * 10) / 10;
  const canopyAreaM2 =
    Math.round(
      canopies.reduce((sum, c) => sum + (c.x1 - c.x0) * (c.y1 - c.y0), 0) * 10,
    ) / 10;

  return {
    minX: bb.minX,
    maxX: bb.maxX,
    minY: bb.minY,
    maxY: bb.maxY,
    spanX,
    spanY,
    maxHeightM,
    gridXLines,
    gridYLines,
    blocks,
    canopies,
    roofStairs,
    totalRoofAreaM2,
    terraceAreaM2,
    canopyAreaM2,
  };
}

// ── 立面 / 剖面 / 第五立面分图层 AutoCAD DXF（R12 / AC1009）生成器 ──
function dxfElevLine(layer: string, x1: number, z1: number, x2: number, z2: number): string {
  return [
    '0', 'LINE',
    '8', layer,
    '10', x1.toFixed(4),
    '20', z1.toFixed(4),
    '30', '0.0',
    '11', x2.toFixed(4),
    '21', z2.toFixed(4),
    '31', '0.0',
  ].join('\n');
}

function dxfElevRect(layer: string, u0: number, z0: number, u1: number, z1: number): string[] {
  return [
    dxfElevLine(layer, u0, z0, u1, z0),
    dxfElevLine(layer, u1, z0, u1, z1),
    dxfElevLine(layer, u1, z1, u0, z1),
    dxfElevLine(layer, u0, z1, u0, z0),
  ];
}

function dxfElevText(layer: string, x: number, z: number, height: number, text: string): string {
  return [
    '0', 'TEXT',
    '8', layer,
    '10', x.toFixed(4),
    '20', z.toFixed(4),
    '30', '0.0',
    '40', height.toFixed(3),
    '1', text,
  ].join('\n');
}

function buildElevationDxfEntities(
  proj: ElevationProjection,
  spec: FacadeMaterialSpec,
  ox = 0,
  oy = 0,
): string[] {
  const entities: string[] = [];
  const pad = Math.max(3, proj.spanM * 0.14);
  const tx = (u: number) => u + ox;
  const ty = (z: number) => z + oy;

  // 1) 地坪线 ±0.000
  entities.push(dxfElevLine('A-ELEV-GROUND', tx(proj.minU - pad), ty(0), tx(proj.maxU + pad), ty(0)));

  // 2) 楼层标高线
  for (const lv of proj.levels) {
    entities.push(
      dxfElevLine('A-ELEV-LEVEL', tx(proj.minU - pad * 0.85), ty(lv.elev), tx(proj.maxU + pad * 0.4), ty(lv.elev)),
    );
    entities.push(
      dxfElevText(
        'A-ELEV-LEVEL',
        tx(proj.minU - pad * 0.85),
        ty(lv.elev + 0.18),
        0.42,
        `${lv.label} ${lv.elev === 0 ? '±0.000' : `+${lv.elev.toFixed(3)}`}`,
      ),
    );
  }
  entities.push(
    dxfElevLine(
      'A-ELEV-LEVEL',
      tx(proj.minU - pad * 0.85),
      ty(proj.maxHeightM),
      tx(proj.maxU + pad * 0.4),
      ty(proj.maxHeightM),
    ),
  );
  entities.push(
    dxfElevText(
      'A-ELEV-LEVEL',
      tx(proj.minU - pad * 0.85),
      ty(proj.maxHeightM + 0.18),
      0.42,
      `ROOF +${proj.maxHeightM.toFixed(3)}`,
    ),
  );

  // 3) 投影轴线
  for (const g of proj.gridLines) {
    entities.push(dxfElevLine('A-ELEV-GRID', tx(g.u), ty(-1.6), tx(g.u), ty(proj.maxHeightM + 1.2)));
    entities.push(dxfElevText('A-ELEV-GRID', tx(g.u - 0.25), ty(-2.2), 0.55, g.label));
  }

  // 4) 体块轮廓、屋面、露台构架与分格遮阳
  for (const b of proj.blocks) {
    entities.push(...dxfElevRect('A-ELEV-OUTLINE', tx(b.u0), ty(b.z0), tx(b.u1), ty(b.z1)));
    if (b.roofType === 'gable' || b.roofType === 'hip') {
      const mid = (b.u0 + b.u1) / 2;
      entities.push(dxfElevLine('A-ELEV-OUTLINE', tx(b.u0), ty(b.z1), tx(mid), ty(b.z1 + b.roofHeight)));
      entities.push(dxfElevLine('A-ELEV-OUTLINE', tx(mid), ty(b.z1 + b.roofHeight), tx(b.u1), ty(b.z1)));
    } else if (b.roofType === 'shed') {
      entities.push(dxfElevLine('A-ELEV-OUTLINE', tx(b.u0), ty(b.z1), tx(b.u1), ty(b.z1 + b.roofHeight)));
      entities.push(dxfElevLine('A-ELEV-OUTLINE', tx(b.u1), ty(b.z1), tx(b.u1), ty(b.z1 + b.roofHeight)));
    } else {
      if (b.roofHeight > 0.05) {
        entities.push(...dxfElevRect('A-ELEV-OUTLINE', tx(b.u0), ty(b.z1), tx(b.u1), ty(b.z1 + b.roofHeight)));
        entities.push(
          dxfElevLine(
            'A-ELEV-OUTLINE',
            tx(b.u0 - 0.1),
            ty(b.z1 + b.roofHeight + 0.08),
            tx(b.u1 + 0.1),
            ty(b.z1 + b.roofHeight + 0.08),
          ),
        );
      }
      // 平屋面露台构架 / 采光天窗 / 雨棚
      if (spec.terraceCanopy !== 'none' && b.u1 - b.u0 >= 4) {
        const inset = Math.max(1.2, (b.u1 - b.u0) * 0.22);
        const cU0 = b.u0 + inset;
        const cU1 = b.u1 - inset;
        const cZ0 = b.z1;
        const cZ1 = b.z1 + Math.max(0.8, spec.canopyHeightM);
        entities.push(...dxfElevRect('A-ELEV-SHADE', tx(cU0), ty(cZ0), tx(cU1), ty(cZ1)));
        if (spec.terraceCanopy === 'skylight') {
          const mid = (cU0 + cU1) / 2;
          entities.push(dxfElevLine('A-ELEV-OPEN', tx(cU0), ty(cZ0), tx(mid), ty(cZ1)));
          entities.push(dxfElevLine('A-ELEV-OPEN', tx(mid), ty(cZ1), tx(cU1), ty(cZ0)));
        }
      }
    }

    // 剖面楼板线 / 立面层间腰线
    if (ELEVATION_VIEW_META[proj.view].isSection) {
      for (const lv of proj.levels) {
        if (lv.elev > b.z0 + 0.1 && lv.elev < b.z1 - 0.1) {
          entities.push(...dxfElevRect('A-ELEV-SLAB', tx(b.u0), ty(lv.elev - 0.18), tx(b.u1), ty(lv.elev)));
        }
      }
    } else {
      for (const fe of b.floorElevs) {
        entities.push(dxfElevLine('A-ELEV-SLAB', tx(b.u0), ty(fe), tx(b.u1), ty(fe)));
        entities.push(dxfElevLine('A-ELEV-SLAB', tx(b.u0), ty(fe - 0.18), tx(b.u1), ty(fe - 0.18)));
      }
      if (spec.shadingStyle !== 'none') {
        const step = Math.max(0.8, spec.moduleM);
        if (spec.shadingStyle === 'louver-v' || spec.shadingStyle === 'fin') {
          for (let u = b.u0 + step; u < b.u1 - 0.2; u += step) {
            entities.push(dxfElevLine('A-ELEV-SHADE', tx(u), ty(b.z0), tx(u), ty(b.z1)));
          }
        } else {
          for (const lv of proj.levels) {
            if (lv.elev >= b.z0 && lv.elev <= b.z1) {
              entities.push(dxfElevLine('A-ELEV-SHADE', tx(b.u0 - 0.25), ty(lv.elev), tx(b.u1 + 0.25), ty(lv.elev)));
            }
          }
        }
      }
    }
  }

  // 5) 门窗投影洞口（含竖向分梃与上亮子横梃）
  for (const op of proj.openings) {
    entities.push(...dxfElevRect('A-ELEV-OPEN', tx(op.u0), ty(op.z0), tx(op.u1), ty(op.z1)));
    const ow = op.u1 - op.u0;
    const oh = op.z1 - op.z0;
    if (op.kind === 'window') {
      const mullions = ow >= 2.2 ? 2 : ow >= 1.1 ? 1 : 0;
      for (let mi = 1; mi <= mullions; mi += 1) {
        const mu = op.u0 + (ow * mi) / (mullions + 1);
        entities.push(dxfElevLine('A-ELEV-OPEN', tx(mu), ty(op.z0), tx(mu), ty(op.z1)));
      }
      if (oh >= 1.6) {
        entities.push(dxfElevLine('A-ELEV-OPEN', tx(op.u0), ty(op.z1 - 0.45), tx(op.u1), ty(op.z1 - 0.45)));
      }
    }
  }

  // 6) 剖面楼梯折跑
  for (const st of proj.stairs) {
    entities.push(...dxfElevRect('A-ELEV-SLAB', tx(st.u0), ty(st.z0), tx(st.u1), ty(st.z1)));
    const stepH = (st.z1 - st.z0) / Math.max(1, st.flights);
    for (let i = 0; i < st.flights; i++) {
      const za = st.z0 + i * stepH;
      const zb = za + stepH;
      if (i % 2 === 0) {
        entities.push(dxfElevLine('A-ELEV-SLAB', tx(st.u0), ty(za), tx(st.u1), ty(zb)));
      } else {
        entities.push(dxfElevLine('A-ELEV-SLAB', tx(st.u1), ty(za), tx(st.u0), ty(zb)));
      }
    }
  }

  // 7) 图签标注
  entities.push(
    dxfElevText(
      'A-ANNO',
      tx(proj.minU),
      ty(-3.4),
      0.65,
      `${ELEVATION_VIEW_META[proj.view].code} · H=${proj.maxHeightM.toFixed(2)}m · WWR=${proj.wwrPct}%`,
    ),
  );

  return entities;
}

function wrapElevationDxf(entities: string[]): string {
  const layerEntries = ELEVATION_DXF_LAYERS.map((l) =>
    ['0', 'LAYER', '2', l.name, '70', '0', '62', String(l.color), '6', 'CONTINUOUS'].join('\n'),
  ).join('\n');

  return [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER',
    '1', 'AC1009',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE',
    '2', 'LAYER',
    '70', String(ELEVATION_DXF_LAYERS.length),
    layerEntries,
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    ...entities,
    '0', 'ENDSEC',
    '0', 'EOF',
    '',
  ].join('\n');
}

/** 导出立面/剖面分图层 AutoCAD .DXF（单位：米，Z 向上与 CAD 坐标系完全一致）。 */
export function buildElevationDxf(
  proj: ElevationProjection,
  spec: FacadeMaterialSpec,
): string {
  return wrapElevationDxf(buildElevationDxfEntities(proj, spec, 0, 0));
}

/** 导出四向立面 + A-A/B-B 双剖面 2×3 合图 AutoCAD .DXF（GB/T 50104 确定性排布）。 */
export function buildMultiViewElevationDxf(
  massing: Massing | null,
  floorPlan: FloorPlanModel | null,
  spec: FacadeMaterialSpec,
  projectName?: string,
): string {
  const views: ElevationView[] = ['south', 'north', 'east', 'west', 'section-aa', 'section-bb'];
  const projections = views.map((v) => projectElevationView(massing, floorPlan, v, spec));
  const maxSpan = Math.max(...projections.map((p) => p.spanM), 24);
  const maxH = Math.max(...projections.map((p) => p.maxHeightM), 6);
  const colPitch = maxSpan + 18;
  const rowPitch = maxH + 14;
  const framePad = Math.max(4, maxSpan * 0.16);
  const entities: string[] = [];

  const headerTitle = `${projectName?.trim() ? `${projectName.trim()} · ` : ''}4 ELEVATIONS + 2 SECTIONS · GB/T 50104`;
  entities.push(dxfElevText('A-ANNO', -framePad, 2 * rowPitch + maxH + 6.5, 1.0, headerTitle));

  for (let i = 0; i < projections.length; i += 1) {
    const p = projections[i]!;
    const col = i % 2;
    const row = 2 - Math.floor(i / 2); // South/North 在最上行，A-A/B-B 在最下行
    const ox = col * colPitch - p.minU;
    const oy = row * rowPitch;

    entities.push(
      ...dxfElevRect(
        'A-ANNO',
        col * colPitch - framePad,
        oy - 4.8,
        col * colPitch + maxSpan + framePad * 0.65,
        oy + maxH + 4.2,
      ),
    );
    entities.push(...buildElevationDxfEntities(p, spec, ox, oy));
  }

  return wrapElevationDxf(entities);
}

/** 导出第五立面（屋顶与露台平面图）分图层 AutoCAD .DXF（R12 / AC1009，单位：米）。 */
export function buildRoofPlanDxf(
  roof: RoofPlanProjection,
  spec: FacadeMaterialSpec,
): string {
  const layerEntries = ROOF_DXF_LAYERS.map((l) =>
    ['0', 'LAYER', '2', l.name, '70', '0', '62', String(l.color), '6', 'CONTINUOUS'].join('\n'),
  ).join('\n');

  const entities: string[] = [];
  const flipY = (y: number) => roof.maxY - (y - roof.minY);
  const pad = Math.max(2.4, Math.max(roof.spanX, roof.spanY) * 0.12);

  // 1) 双向轴网
  for (const gx of roof.gridXLines) {
    entities.push(dxfElevLine('A-ELEV-GRID', gx.u, roof.minY - pad * 0.7, gx.u, roof.maxY + pad * 0.7));
    entities.push(dxfElevText('A-ELEV-GRID', gx.u - 0.25, roof.minY - pad * 0.95, 0.52, gx.label));
  }
  for (const gy of roof.gridYLines) {
    const cadY = flipY(gy.u);
    entities.push(dxfElevLine('A-ELEV-GRID', roof.minX - pad * 0.7, cadY, roof.maxX + pad * 0.7, cadY));
    entities.push(dxfElevText('A-ELEV-GRID', roof.minX - pad * 0.95, cadY - 0.2, 0.52, gy.label));
  }

  // 2) 屋面轮廓、女儿墙压顶与屋脊/找坡线
  for (const b of roof.blocks) {
    const yBottom = flipY(b.y1);
    const yTop = flipY(b.y0);
    entities.push(...dxfElevRect('A-ROOF-OUTLINE', b.x0, yBottom, b.x1, yTop));

    if (b.roofType === 'flat') {
      const parapetW = 0.35;
      if (b.x1 - b.x0 > parapetW * 4 && yTop - yBottom > parapetW * 4) {
        entities.push(
          ...dxfElevRect(
            b.isTerrace ? 'A-ROOF-TERRACE' : 'A-ROOF-PARAPET',
            b.x0 + parapetW,
            yBottom + parapetW,
            b.x1 - parapetW,
            yTop - parapetW,
          ),
        );
      }
      // 屋面排水找坡对角分水线
      const midX = (b.x0 + b.x1) / 2;
      const midY = (yBottom + yTop) / 2;
      entities.push(dxfElevLine('A-ROOF-RIDGE', b.x0 + 0.5, yBottom + 0.5, midX, midY));
      entities.push(dxfElevLine('A-ROOF-RIDGE', b.x1 - 0.5, yBottom + 0.5, midX, midY));
      entities.push(dxfElevLine('A-ROOF-RIDGE', b.x0 + 0.5, yTop - 0.5, midX, midY));
      entities.push(dxfElevLine('A-ROOF-RIDGE', b.x1 - 0.5, yTop - 0.5, midX, midY));
    } else if (b.roofType === 'gable') {
      const midY = (yBottom + yTop) / 2;
      entities.push(dxfElevLine('A-ROOF-RIDGE', b.x0, midY, b.x1, midY));
    } else if (b.roofType === 'hip') {
      const inset = Math.min((b.x1 - b.x0) * 0.25, (yTop - yBottom) * 0.35);
      const midY = (yBottom + yTop) / 2;
      entities.push(dxfElevLine('A-ROOF-RIDGE', b.x0 + inset, midY, b.x1 - inset, midY));
      entities.push(dxfElevLine('A-ROOF-RIDGE', b.x0, yBottom, b.x0 + inset, midY));
      entities.push(dxfElevLine('A-ROOF-RIDGE', b.x0, yTop, b.x0 + inset, midY));
      entities.push(dxfElevLine('A-ROOF-RIDGE', b.x1, yBottom, b.x1 - inset, midY));
      entities.push(dxfElevLine('A-ROOF-RIDGE', b.x1, yTop, b.x1 - inset, midY));
    }

    entities.push(
      dxfElevText(
        'A-ANNO',
        b.x0 + 0.8,
        yTop - 1.1,
        0.48,
        `${b.isTerrace ? 'TERRACE' : 'ROOF'} +${b.elev.toFixed(2)} i=${spec.roofSlopePct}%`,
      ),
    );
  }

  // 3) 露台构架 / 采光天窗 / 雨棚
  for (const c of roof.canopies) {
    const yBottom = flipY(c.y1);
    const yTop = flipY(c.y0);
    entities.push(...dxfElevRect('A-ROOF-CANOPY', c.x0, yBottom, c.x1, yTop));
    if (c.style === 'pergola') {
      const step = Math.max(0.6, spec.moduleM * 0.45);
      for (let x = c.x0 + step; x < c.x1 - 0.2; x += step) {
        entities.push(dxfElevLine('A-ROOF-CANOPY', x, yBottom, x, yTop));
      }
    } else if (c.style === 'skylight') {
      entities.push(dxfElevLine('A-ROOF-CANOPY', c.x0, yBottom, c.x1, yTop));
      entities.push(dxfElevLine('A-ROOF-CANOPY', c.x0, yTop, c.x1, yBottom));
    }
  }

  // 4) 出屋面楼梯间
  for (const st of roof.roofStairs) {
    const yBottom = flipY(st.y1);
    const yTop = flipY(st.y0);
    entities.push(...dxfElevRect('A-ROOF-STAIR', st.x0, yBottom, st.x1, yTop));
  }

  // 5) 图签
  entities.push(
    dxfElevText(
      'A-ANNO',
      roof.minX,
      roof.minY - pad * 1.45,
      0.65,
      `ROOF PLAN (5TH FACADE) · AREA=${roof.totalRoofAreaM2}m2 · TERRACE=${roof.terraceAreaM2}m2`,
    ),
  );

  return [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER',
    '1', 'AC1009',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE',
    '2', 'LAYER',
    '70', String(ROOF_DXF_LAYERS.length),
    layerEntries,
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    ...entities,
    '0', 'ENDSEC',
    '0', 'EOF',
    '',
  ].join('\n');
}
