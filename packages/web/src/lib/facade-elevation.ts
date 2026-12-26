// 第 8 阶段：立面 / 剖面投影与建筑客装材质控制引擎
// - 直接消费第 6 阶段三维体块（Massing）与第 7 阶段参数化平面构件（FloorPlanModel）
// - 正交投影生成四向建筑立面（南/北/东/西）与 A-A / B-B 建筑剖面
// - 计算实测窗墙比（WWR）、标高线与轴号投影，并导出分图层 AutoCAD DXF（R12 / AC1009）
import {
  OPENING_KIND_META,
  buildInitialFloorPlanModel,
  deriveFloorLevels,
  wallLengthM,
  type FloorLevelInfo,
  type FloorPlanModel,
} from './floor-plan-model.js';
import type { Massing, MassingBlock, Project, StyleRecord } from './types.js';

export type ElevationView =
  | 'south'
  | 'north'
  | 'east'
  | 'west'
  | 'section-aa'
  | 'section-bb';

export type FacadeShadingStyle = 'none' | 'louver-v' | 'louver-h' | 'fin' | 'eave';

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
  { label: string; short: string; isSection: boolean; code: string }
> = {
  south: { label: '南立面（主立面）', short: '南立面', isSection: false, code: 'SOUTH ELEVATION' },
  north: { label: '北立面', short: '北立面', isSection: false, code: 'NORTH ELEVATION' },
  east: { label: '东立面', short: '东立面', isSection: false, code: 'EAST ELEVATION' },
  west: { label: '西立面', short: '西立面', isSection: false, code: 'WEST ELEVATION' },
  'section-aa': { label: 'A-A 横剖面', short: 'A-A 剖面', isSection: true, code: 'SECTION A-A' },
  'section-bb': { label: 'B-B 纵剖面', short: 'B-B 剖面', isSection: true, code: 'SECTION B-B' },
};

export const SHADING_STYLE_META: Record<FacadeShadingStyle, string> = {
  none: '无附加遮阳',
  'louver-v': '竖向格栅',
  'louver-h': '水平遮阳百叶',
  fin: '竖向肋片',
  eave: '深挑檐线条',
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
  isCut: boolean;
}

interface ProjectedOpening {
  id: string;
  kind: 'door' | 'window';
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
  stairs: ProjectedStair[];
  facadeAreaM2: number;
  openingAreaM2: number;
  wwrPct: number;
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
  const levels = deriveFloorLevels(massing);
  const plan = floorPlan ?? buildInitialFloorPlanModel(undefined, massing, 8, 8);
  const rawBlocks: MassingBlock[] =
    massing && massing.blocks.length > 0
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

  const bb = getBlockBounds(rawBlocks);
  const midX = (bb.minX + bb.maxX) / 2;
  const midY = (bb.minY + bb.maxY) / 2;

  const mapU = (x: number, y: number): number => {
    switch (view) {
      case 'south':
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
        isCut,
      };
    })
    .sort((a, b) => a.depthOrder - b.depthOrder);

  // 投影轴网线
  const targetOrientation =
    view === 'south' || view === 'north' || view === 'section-aa' ? 'vertical' : 'horizontal';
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
    // 垂直于当前视图的墙投影宽度过窄，跳过以免重叠成细竖线
    if (u1 - u0 < 0.25) continue;
    const lv = levelByFloor.get(wall.floor) ?? levels[0]!;
    const z0 = lv.elev + op.sillHeightM;
    const z1 = z0 + op.heightM;
    openings.push({
      id: op.id,
      kind: OPENING_KIND_META[op.kind].category,
      u0,
      u1,
      z0,
      z1,
    });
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
  const maxHeightM =
    Math.round(Math.max(...blocks.map((b) => b.z1 + b.roofHeight), 4.5) * 100) / 100;

  // 若用户在平面图尚未开满各层窗洞，按体块模数补充示意窗窗墙比仅以真实开洞 + 目标基线统计
  const facadeAreaM2 = Math.round(
    blocks.reduce((sum, b) => sum + (b.u1 - b.u0) * (b.z1 - b.z0), 0) * 10,
  ) / 10;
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
    stairs,
    facadeAreaM2,
    openingAreaM2,
    wwrPct,
  };
}

// ── 立面 / 剖面分图层 AutoCAD DXF（R12 / AC1009）生成器 ──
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

/** 导出立面/剖面分图层 AutoCAD .DXF（单位：米，Z 向上与 CAD 坐标系完全一致）。 */
export function buildElevationDxf(
  proj: ElevationProjection,
  spec: FacadeMaterialSpec,
): string {
  const layerEntries = ELEVATION_DXF_LAYERS.map((l) =>
    ['0', 'LAYER', '2', l.name, '70', '0', '62', String(l.color), '6', 'CONTINUOUS'].join('\n'),
  ).join('\n');

  const entities: string[] = [];
  const pad = Math.max(3, proj.spanM * 0.14);

  // 1) 地坪线 ±0.000
  entities.push(dxfElevLine('A-ELEV-GROUND', proj.minU - pad, 0, proj.maxU + pad, 0));

  // 2) 楼层标高线
  for (const lv of proj.levels) {
    entities.push(dxfElevLine('A-ELEV-LEVEL', proj.minU - pad * 0.85, lv.elev, proj.maxU + pad * 0.4, lv.elev));
    entities.push(
      dxfElevText(
        'A-ELEV-LEVEL',
        proj.minU - pad * 0.85,
        lv.elev + 0.18,
        0.42,
        `${lv.label} ${lv.elev === 0 ? '±0.000' : `+${lv.elev.toFixed(3)}`}`,
      ),
    );
  }
  entities.push(
    dxfElevLine('A-ELEV-LEVEL', proj.minU - pad * 0.85, proj.maxHeightM, proj.maxU + pad * 0.4, proj.maxHeightM),
  );
  entities.push(
    dxfElevText('A-ELEV-LEVEL', proj.minU - pad * 0.85, proj.maxHeightM + 0.18, 0.42, `ROOF +${proj.maxHeightM.toFixed(3)}`),
  );

  // 3) 投影轴线
  for (const g of proj.gridLines) {
    entities.push(dxfElevLine('A-ELEV-GRID', g.u, -1.6, g.u, proj.maxHeightM + 1.2));
    entities.push(dxfElevText('A-ELEV-GRID', g.u - 0.25, -2.2, 0.55, g.label));
  }

  // 4) 体块轮廓、屋面与分格遮阳
  for (const b of proj.blocks) {
    entities.push(...dxfElevRect('A-ELEV-OUTLINE', b.u0, b.z0, b.u1, b.z1));
    if (b.roofType === 'gable' || b.roofType === 'hip') {
      const mid = (b.u0 + b.u1) / 2;
      entities.push(dxfElevLine('A-ELEV-OUTLINE', b.u0, b.z1, mid, b.z1 + b.roofHeight));
      entities.push(dxfElevLine('A-ELEV-OUTLINE', mid, b.z1 + b.roofHeight, b.u1, b.z1));
    } else if (b.roofType === 'shed') {
      entities.push(dxfElevLine('A-ELEV-OUTLINE', b.u0, b.z1, b.u1, b.z1 + b.roofHeight));
      entities.push(dxfElevLine('A-ELEV-OUTLINE', b.u1, b.z1, b.u1, b.z1 + b.roofHeight));
    } else if (b.roofHeight > 0.05) {
      entities.push(...dxfElevRect('A-ELEV-OUTLINE', b.u0, b.z1, b.u1, b.z1 + b.roofHeight));
    }

    // 剖面楼板线
    if (ELEVATION_VIEW_META[proj.view].isSection) {
      for (const lv of proj.levels) {
        if (lv.elev > b.z0 + 0.1 && lv.elev < b.z1 - 0.1) {
          entities.push(...dxfElevRect('A-ELEV-SLAB', b.u0, lv.elev - 0.18, b.u1, lv.elev));
        }
      }
    } else if (spec.shadingStyle !== 'none') {
      const step = Math.max(0.8, spec.moduleM);
      if (spec.shadingStyle === 'louver-v' || spec.shadingStyle === 'fin') {
        for (let u = b.u0 + step; u < b.u1 - 0.2; u += step) {
          entities.push(dxfElevLine('A-ELEV-SHADE', u, b.z0, u, b.z1));
        }
      } else {
        for (const lv of proj.levels) {
          if (lv.elev >= b.z0 && lv.elev <= b.z1) {
            entities.push(dxfElevLine('A-ELEV-SHADE', b.u0 - 0.25, lv.elev, b.u1 + 0.25, lv.elev));
          }
        }
      }
    }
  }

  // 5) 门窗投影洞口
  for (const op of proj.openings) {
    entities.push(...dxfElevRect('A-ELEV-OPEN', op.u0, op.z0, op.u1, op.z1));
    if (op.kind === 'window') {
      const mid = (op.u0 + op.u1) / 2;
      entities.push(dxfElevLine('A-ELEV-OPEN', mid, op.z0, mid, op.z1));
    }
  }

  // 6) 剖面楼梯折跑
  for (const st of proj.stairs) {
    entities.push(...dxfElevRect('A-ELEV-SLAB', st.u0, st.z0, st.u1, st.z1));
    const stepH = (st.z1 - st.z0) / Math.max(1, st.flights);
    for (let i = 0; i < st.flights; i++) {
      const za = st.z0 + i * stepH;
      const zb = za + stepH;
      if (i % 2 === 0) {
        entities.push(dxfElevLine('A-ELEV-SLAB', st.u0, za, st.u1, zb));
      } else {
        entities.push(dxfElevLine('A-ELEV-SLAB', st.u1, za, st.u0, zb));
      }
    }
  }

  // 7) 图签标注
  entities.push(
    dxfElevText(
      'A-ANNO',
      proj.minU,
      -3.4,
      0.65,
      `${ELEVATION_VIEW_META[proj.view].code} · H=${proj.maxHeightM.toFixed(2)}m · WWR=${proj.wwrPct}%`,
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
