// 场地环境模型（乔木/针叶树/灌木/水景/广场/道路/路灯）与建筑效果图氛围渲染配置引擎
// - 纯 TypeScript 零 three.js 依赖，供 MassingViewer 3D 场景构建、GLB 导出与一键渲染图生成复用
import type { FacadeMaterialSpec } from './facade-elevation.js';
import type { Massing, MassingBlock, Project } from './types.js';

export type SiteEnvItemKind =
  | 'tree-broadleaf'
  | 'tree-conifer'
  | 'shrub'
  | 'water'
  | 'plaza'
  | 'road'
  | 'lamp';

export type SiteEnvPresetId = 'park' | 'urban-plaza' | 'waterfront';

export type RenderAtmosphere =
  | 'default'
  | 'daylight'
  | 'golden-hour'
  | 'dusk-blue'
  | 'overcast'
  | 'clay-model';

export interface SiteEnvItem {
  id: string;
  kind: SiteEnvItemKind;
  x: number;
  y: number;
  scale: number;
  width?: number;
  depth?: number;
  rotDeg?: number;
}

export interface SiteEnvironmentSpec {
  version: 1;
  enabled: boolean;
  preset?: SiteEnvPresetId;
  atmosphere: RenderAtmosphere;
  items: SiteEnvItem[];
}

const SITE_ENV_KIND_META: Record<
  SiteEnvItemKind,
  { label: string; short: string; defaultScale: number; defaultWidth?: number; defaultDepth?: number }
> = {
  'tree-broadleaf': { label: '阔叶乔木', short: '乔木', defaultScale: 1.0 },
  'tree-conifer': { label: '针叶乔木', short: '针叶树', defaultScale: 1.05 },
  shrub: { label: '低矮灌木丛', short: '灌木', defaultScale: 0.9 },
  water: { label: '镜面水景', short: '水景', defaultScale: 1, defaultWidth: 14, defaultDepth: 6 },
  plaza: { label: '入口石材广场', short: '广场', defaultScale: 1, defaultWidth: 18, defaultDepth: 10 },
  road: { label: '车行道 / 滨水路', short: '道路', defaultScale: 1, defaultWidth: 40, defaultDepth: 6 },
  lamp: { label: '庭院路灯', short: '路灯', defaultScale: 1.0 },
};

export const SITE_ENV_PRESETS: Record<SiteEnvPresetId, { label: string; hint: string }> = {
  park: { label: '生态林荫', hint: '四周乔木林带 + 南侧草坪灌木 + 入口步道' },
  'urban-plaza': { label: '城市前广场', hint: '南侧城市道路 + 石材集散广场 + 阵列行道树与路灯' },
  waterfront: { label: '滨水景观', hint: '南侧镜面水景带 + 亲水平台 + 错落乔木与灌木' },
};

export interface RenderAtmosphereConfig {
  label: string;
  skyHex: string;
  fogHex: string;
  fogDensity: number;
  sunHex: string;
  sunIntensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  groundHex: string;
  suggestedHour: number;
  promptDesc: string;
}

export const RENDER_ATMOSPHERE_META: Record<RenderAtmosphere, RenderAtmosphereConfig> = {
  default: {
    label: '工作台默认',
    skyHex: '#f0ece1',
    fogHex: '#f0ece1',
    fogDensity: 0,
    sunHex: '#ffffff',
    sunIntensity: 2.0,
    hemiSkyHex: '#ffffff',
    hemiGroundHex: '#9aa6b8',
    hemiIntensity: 1.9,
    groundHex: '#f5f2e9',
    suggestedHour: 14,
    promptDesc: '明快建筑方案推敲光线',
  },
  daylight: {
    label: '晴朗日景',
    skyHex: '#cfe6fb',
    fogHex: '#dcebfa',
    fogDensity: 0.0022,
    sunHex: '#fff9eb',
    sunIntensity: 2.8,
    hemiSkyHex: '#e0f2fe',
    hemiGroundHex: '#9ca3af',
    hemiIntensity: 1.35,
    groundHex: '#dce5d5',
    suggestedHour: 10.5,
    promptDesc: '清澈晴朗上午自然光、通透蓝天与清晰建筑投影',
  },
  'golden-hour': {
    label: '黄金时刻',
    skyHex: '#f6d2ad',
    fogHex: '#f5cfa8',
    fogDensity: 0.0032,
    sunHex: '#ffb870',
    sunIntensity: 3.0,
    hemiSkyHex: '#fde68a',
    hemiGroundHex: '#78716c',
    hemiIntensity: 1.05,
    groundHex: '#dfd8c8',
    suggestedHour: 16.8,
    promptDesc: '落日黄金时刻低角度暖光、长影层次与温暖漫反射',
  },
  'dusk-blue': {
    label: '蓝调黄昏',
    skyHex: '#24344d',
    fogHex: '#2b3e5c',
    fogDensity: 0.0038,
    sunHex: '#93c5fd',
    sunIntensity: 1.25,
    hemiSkyHex: '#60a5fa',
    hemiGroundHex: '#1e293b',
    hemiIntensity: 0.95,
    groundHex: '#334155',
    suggestedHour: 18.2,
    promptDesc: '黄昏蓝调天空、建筑室内暖光透出与夜景氛围灯',
  },
  overcast: {
    label: '阴天柔和',
    skyHex: '#dfe5ec',
    fogHex: '#e2e8f0',
    fogDensity: 0.0028,
    sunHex: '#f8fafc',
    sunIntensity: 1.65,
    hemiSkyHex: '#f1f5f9',
    hemiGroundHex: '#94a3b8',
    hemiIntensity: 1.75,
    groundHex: '#dde2e5',
    suggestedHour: 13.5,
    promptDesc: '北欧柔和阴天漫射光、低反差素雅质感与细腻灰调',
  },
  'clay-model': {
    label: '素白模型',
    skyHex: '#f7f5f0',
    fogHex: '#f7f5f0',
    fogDensity: 0.0012,
    sunHex: '#ffffff',
    sunIntensity: 2.35,
    hemiSkyHex: '#ffffff',
    hemiGroundHex: '#cbd5e1',
    hemiIntensity: 1.5,
    groundHex: '#f1ede4',
    suggestedHour: 14.5,
    promptDesc: '建筑竞赛手工白模摄影质感、细腻微影与纸板肌理',
  },
};

export function buildInitialSiteEnvironment(
  project: { site_data?: Record<string, unknown> } | Project | null | undefined,
): SiteEnvironmentSpec {
  const saved = project?.site_data?.siteEnvironment as Partial<SiteEnvironmentSpec> | undefined;
  if (saved && saved.version === 1 && Array.isArray(saved.items)) {
    return {
      version: 1,
      enabled: Boolean(saved.enabled),
      preset: saved.preset,
      atmosphere: saved.atmosphere && saved.atmosphere in RENDER_ATMOSPHERE_META ? saved.atmosphere : 'default',
      items: saved.items,
    };
  }
  return {
    version: 1,
    enabled: false,
    atmosphere: 'default',
    items: [],
  };
}

/** 校验场地布景坐标是否避开所有建筑体块底面轮廓（带安全退距）。 */
export function isPointClearOfBlocks(
  x: number,
  y: number,
  blocks: MassingBlock[],
  clearance = 2.4,
): boolean {
  for (const b of blocks) {
    if (
      x >= b.ox - clearance &&
      x <= b.ox + b.mW + clearance &&
      y >= b.oy - clearance &&
      y <= b.oy + b.mD + clearance
    ) {
      return false;
    }
  }
  return true;
}

/** 根据场地尺寸与建筑体块轮廓自动生成避让建筑的场地环境模型（树/广场/水景/道路/路灯）。 */
export function generateSiteEnvironmentPreset(
  siteW: number,
  siteD: number,
  blocks: MassingBlock[],
  preset: SiteEnvPresetId,
): SiteEnvironmentSpec {
  const w = Math.max(20, Number(siteW) || 80);
  const d = Math.max(20, Number(siteD) || 60);
  const items: SiteEnvItem[] = [];
  let seq = 1;
  const nextId = (prefix: string) => `env_${prefix}_${seq++}`;

  const tryPlacePoint = (kind: SiteEnvItemKind, x: number, y: number, scale = 1) => {
    const cx = Math.max(1.5, Math.min(w - 1.5, Math.round(x * 10) / 10));
    const cy = Math.max(1.5, Math.min(d - 1.5, Math.round(y * 10) / 10));
    if (!isPointClearOfBlocks(cx, cy, blocks, kind === 'shrub' ? 1.8 : 2.6)) return;
    items.push({ id: nextId(kind), kind, x: cx, y: cy, scale });
  };

  // 1) 南侧道路 / 广场 / 水景基座
  if (preset === 'urban-plaza') {
    items.push({
      id: nextId('road'),
      kind: 'road',
      x: Math.round((w / 2) * 10) / 10,
      y: Math.round((d - 3.2) * 10) / 10,
      scale: 1,
      width: Math.round((w - 2) * 10) / 10,
      depth: 5.5,
      rotDeg: 0,
    });
    items.push({
      id: nextId('plaza'),
      kind: 'plaza',
      x: Math.round((w / 2) * 10) / 10,
      y: Math.round((d - 10.5) * 10) / 10,
      scale: 1,
      width: Math.round(Math.min(w * 0.55, 32) * 10) / 10,
      depth: 8.5,
      rotDeg: 0,
    });
  } else if (preset === 'waterfront') {
    items.push({
      id: nextId('water'),
      kind: 'water',
      x: Math.round((w / 2) * 10) / 10,
      y: Math.round((d - 4.8) * 10) / 10,
      scale: 1,
      width: Math.round((w - 6) * 10) / 10,
      depth: 7.5,
      rotDeg: 0,
    });
    items.push({
      id: nextId('plaza'),
      kind: 'plaza',
      x: Math.round((w / 2) * 10) / 10,
      y: Math.round((d - 11.2) * 10) / 10,
      scale: 1,
      width: Math.round(Math.min(w * 0.45, 24) * 10) / 10,
      depth: 4.8,
      rotDeg: 0,
    });
  } else {
    // 生态林荫：南侧轻质广场 + 一方镜面小水景
    items.push({
      id: nextId('plaza'),
      kind: 'plaza',
      x: Math.round((w * 0.5) * 10) / 10,
      y: Math.round((d - 7.5) * 10) / 10,
      scale: 1,
      width: Math.round(Math.min(w * 0.36, 20) * 10) / 10,
      depth: 7,
      rotDeg: 0,
    });
    items.push({
      id: nextId('water'),
      kind: 'water',
      x: Math.round((w * 0.22) * 10) / 10,
      y: Math.round((d - 7.5) * 10) / 10,
      scale: 1,
      width: Math.round(Math.min(w * 0.2, 12) * 10) / 10,
      depth: 5.5,
      rotDeg: 0,
    });
  }

  // 2) 沿场地四周边线布置乔木、针叶树、灌木与路灯（自动跳过建筑碰撞点）
  const stepX = Math.max(7.5, w / 8);
  const stepY = Math.max(7.5, d / 6);

  // 北侧与东西两侧乔木带
  for (let i = 0; i <= Math.floor(w / stepX); i++) {
    const x = 3.5 + i * stepX;
    if (x > w - 3.5) break;
    const isConifer = preset === 'park' ? i % 3 === 1 : preset === 'waterfront' ? i % 4 === 0 : false;
    tryPlacePoint(isConifer ? 'tree-conifer' : 'tree-broadleaf', x, 3.2 + (i % 2) * 1.4, 0.9 + (i % 3) * 0.14);
    if (preset === 'park') {
      tryPlacePoint('shrub', x + 2.2, 5.2, 0.85);
    }
  }

  for (let j = 1; j < Math.floor(d / stepY); j++) {
    const y = 3.5 + j * stepY;
    if (y > d - 7) break;
    tryPlacePoint(j % 2 === 0 ? 'tree-broadleaf' : 'tree-conifer', 3.2 + (j % 2) * 1.1, y, 0.92 + (j % 3) * 0.12);
    tryPlacePoint(j % 2 === 1 ? 'tree-broadleaf' : 'tree-conifer', w - 3.2 - (j % 2) * 1.1, y, 0.95 + (j % 2) * 0.15);
  }

  // 南侧行道树与庭院路灯
  const southTreeY = preset === 'urban-plaza' ? d - 7.2 : preset === 'waterfront' ? d - 9.8 : d - 3.4;
  for (let i = 0; i <= Math.floor(w / (stepX * 1.1)); i++) {
    const x = 5 + i * stepX * 1.1;
    if (x > w - 5) break;
    tryPlacePoint('tree-broadleaf', x, southTreeY, 0.95 + (i % 2) * 0.12);
    if (i % 2 === 0) {
      tryPlacePoint('lamp', x + 3.2, southTreeY + 0.8, 1);
    }
  }

  const defaultAtmosphere: RenderAtmosphere =
    preset === 'waterfront' ? 'golden-hour' : preset === 'urban-plaza' ? 'daylight' : 'daylight';

  return {
    version: 1,
    enabled: true,
    preset,
    atmosphere: defaultAtmosphere,
    items,
  };
}

/** 手动新增单个场地环境构件（自动寻找未与建筑重叠的安全位置）。 */
export function createSiteEnvItem(
  kind: SiteEnvItemKind,
  siteW: number,
  siteD: number,
  blocks: MassingBlock[],
  existingCount: number,
): SiteEnvItem {
  const meta = SITE_ENV_KIND_META[kind];
  const w = Math.max(20, Number(siteW) || 80);
  const d = Math.max(20, Number(siteD) || 60);

  // 沿场地边缘螺旋采样寻找空位
  const candidates: [number, number][] = [
    [w * 0.15 + ((existingCount * 7.3) % (w * 0.7)), d - 4.5],
    [4 + ((existingCount * 6.1) % (w - 8)), 4],
    [4, 6 + ((existingCount * 5.7) % (d - 12))],
    [w - 4, 6 + ((existingCount * 5.7) % (d - 12))],
    [w * 0.5, d - 6],
  ];

  let chosen = candidates[0]!;
  for (const pt of candidates) {
    if (isPointClearOfBlocks(pt[0], pt[1], blocks, 2.2)) {
      chosen = pt;
      break;
    }
  }

  return {
    id: `env_${kind}_${Date.now().toString(36)}_${existingCount + 1}`,
    kind,
    x: Math.round(chosen[0] * 10) / 10,
    y: Math.round(chosen[1] * 10) / 10,
    scale: meta.defaultScale,
    ...(meta.defaultWidth ? { width: meta.defaultWidth } : {}),
    ...(meta.defaultDepth ? { depth: meta.defaultDepth } : {}),
    rotDeg: 0,
  };
}

/** 结合体块、五立面材质与场地环境模型，组装一键照片级效果图 AI 深化提示词。 */
export function buildArchitecturalRenderPrompt(
  projectName: string,
  massing: Massing,
  envSpec: SiteEnvironmentSpec,
  facadeSpec?: Partial<FacadeMaterialSpec>,
): string {
  const atm = RENDER_ATMOSPHERE_META[envSpec.atmosphere];
  const treeCount = envSpec.items.filter(
    (i) => i.kind === 'tree-broadleaf' || i.kind === 'tree-conifer',
  ).length;
  const hasWater = envSpec.items.some((i) => i.kind === 'water');
  const hasPlaza = envSpec.items.some((i) => i.kind === 'plaza');

  const envParts = [
    treeCount > 0 ? `${treeCount} 棵周边乔木绿化` : '场地周边基础绿化',
    hasWater ? '前景镜面水景倒影' : null,
    hasPlaza ? '入口石材集散广场与人行尺度配景' : null,
  ]
    .filter(Boolean)
    .join('、');

  const matText = facadeSpec?.exteriorWallName
    ? `外立面主材采用「${facadeSpec.exteriorWallName}」搭配「${facadeSpec.accentName ?? '金属遮阳线条'}」，屋顶与露台采用「${facadeSpec.terraceFinishName ?? facadeSpec.roofName ?? '金属压顶'}」`
    : '外立面采用现代建筑质感幕墙与立面遮阳分格';

  return `请基于项目「${projectName}」当前三维体块「${massing.name}」（${massing.blocks.length} 个体块，总建面 ${Math.round(massing.total_floor_area)}㎡）及已布置的场地环境模型（${envParts}），按「${atm.label}：${atm.promptDesc}」光线氛围，生成一套可直接用于方案汇报的建筑效果图渲染方案与照片级出图提示词（${matText}），并给出最佳人视点/鸟瞰构图机位与材质反光参数建议。`;
}
