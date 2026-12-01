// 间距、日照、消防的可复核提示：只算「看得见的问题」，不改几何、不下合规结论。
// 取舍与依据见 docs/adr/0003-zoning-hints.md 与 docs/research/2026-11-16-hints.md。
import { round } from '../schemas/common.js';

/**
 * 冬至日正午太阳高度角：h = 90° − |纬度| − 23.44°。
 * 这是天文几何，不是规范值；各地取大寒日还是冬至日、要几小时日照，由地方标准定。
 */
export const OBLIQUITY = 23.44;

export function winterNoonAltitude(latitude: number): number | null {
  const lat = Math.abs(Number(latitude));
  if (!Number.isFinite(lat) || lat >= 66.5) return null;
  return round(90 - lat - OBLIQUITY, 2);
}

/** 影长系数：1 / tan(h)。北纬 31.3°（长三角）约 1.41，即 1 m 高投影 1.41 m。 */
export function shadowFactor(latitude: number): number | null {
  const altitude = winterNoonAltitude(latitude);
  if (altitude === null || altitude <= 0) return null;
  return round(1 / Math.tan((altitude * Math.PI) / 180), 2);
}

export interface HintSite {
  width?: number;
  depth?: number;
  latitude?: number;
  setbacks?: { north?: number; south?: number; east?: number; west?: number } | null;
}

export interface HintBlock {
  ox?: number;
  oy?: number;
  mW?: number;
  mD?: number;
  mH?: number;
  baseElev?: number;
}

export interface SolarHint {
  ok: boolean;
  skipped?: string;
  latitude: number;
  altitude?: number | null;
  factor?: number;
  tallest?: number;
  shadowLength?: number;
  northGap?: number;
  message?: string;
}

/** 日照提示：按最高体块算冬至正午的理论影长，与北侧可用间距比较。 */
export function solarHint({
  site = {},
  blocks = [],
  latitude = 31.3,
}: { site?: HintSite; blocks?: readonly HintBlock[]; latitude?: number } = {}): SolarHint {
  const factor = shadowFactor(latitude);
  if (factor === null) {
    return { ok: true, skipped: '纬度超出范围或无有效纬度，跳过日照提示', latitude };
  }
  const heights = blocks.map((block) => (Number(block.baseElev) || 0) + (Number(block.mH) || 0));
  const tallest = Math.max(0, ...heights);
  if (!tallest) {
    return { ok: true, skipped: '没有体块高度，跳过日照提示', latitude };
  }
  const shadow = round(tallest * factor, 1);
  // 北侧间距 = 最靠北的体块到北红线的距离 + 北退线；拿实际几何，不拿退线顶替。
  const northEdge = blocks.length ? Math.min(...blocks.map((block) => Number(block.oy) || 0)) : 0;
  const northGap = round(northEdge + (Number(site?.setbacks?.north) || 0), 1);
  const short = shadow > northGap;
  return {
    ok: !short,
    latitude,
    altitude: winterNoonAltitude(latitude),
    factor,
    tallest,
    shadowLength: shadow,
    northGap,
    message: short
      ? `日照提示：最高体块 ${round(tallest, 1)} m，冬至正午理论影长约 ${shadow} m，北侧现有间距 ${northGap} m，可能遮挡北侧用地；这是几何估算，不替代日照分析。`
      : `日照提示：最高体块 ${round(tallest, 1)} m，冬至正午理论影长约 ${shadow} m，小于北侧间距 ${northGap} m。`,
  };
}

/**
 * 消防车道：GB 50016-2014 第 7.1.8 条要求车道净宽与净高≥4 m、距外墙≥5 m；
 * 这里只检查基地内「退线后是否留得下 4 m 宽的通道」，不做环形车道判定。
 */
export const FIRE_LANE_WIDTH = 4;

export interface FireHint {
  ok: boolean;
  skipped?: string;
  widest?: number;
  required?: number;
  message?: string;
}

export function fireAccessHint({
  site = {},
  blocks = [],
}: { site?: HintSite; blocks?: readonly HintBlock[] } = {}): FireHint {
  const width = Number(site.width) || 0;
  const depth = Number(site.depth) || 0;
  if (!width || !depth || !blocks.length) {
    return { ok: true, skipped: '缺基地尺寸或体块，跳过消防车道提示' };
  }
  // 每条边取「最靠边的那个体块」到红线的距离；任一边够宽就能通车。
  let widest = 0;
  for (const side of ['west', 'north', 'east', 'south'] as const) {
    const edge = Math.min(
      ...blocks.map((block) => {
        const ox = Number(block.ox) || 0;
        const oy = Number(block.oy) || 0;
        const mW = Number(block.mW) || 0;
        const mD = Number(block.mD) || 0;
        if (side === 'west') return ox;
        if (side === 'north') return oy;
        if (side === 'east') return width - (ox + mW);
        return depth - (oy + mD);
      }),
    );
    widest = Math.max(widest, round(Math.max(0, edge), 1));
  }
  const short = widest < FIRE_LANE_WIDTH;
  return {
    ok: !short,
    widest,
    required: FIRE_LANE_WIDTH,
    message: short
      ? `消防提示：最宽的临边空隙 ${round(widest, 1)} m，小于消防车道净宽 ${FIRE_LANE_WIDTH} m；可能需要借用市政道路或调整布局。`
      : `消防提示：最宽临边空隙 ${round(widest, 1)} m，够 ${FIRE_LANE_WIDTH} m 消防车道；是否成环、转弯半径与登高面仍需人工确认。`,
  };
}

/** 明确「留给人」的项：写清为什么模型给不出可复核结论。 */
export const HUMAN_ONLY: readonly { item: string; why: string }[] = [
  {
    item: '相邻建筑的防火间距',
    why: 'GB 50016 第 5.2.2 条按耐火等级与高层/多层分级，需要周边建筑的高度、耐火等级、使用性质，任务书通常不给。',
  },
  {
    item: '日照是否满足当地标准',
    why: '各地取大寒日或冬至日、要求的小时数不同；且需周边既有建筑的实测高度与窗位。',
  },
  {
    item: '消防车道是否成环、转弯半径、登高操作场地',
    why: '依赖总图与市政道路开口，需要道路红线与现场条件。',
  },
  {
    item: '退线之外的地方规划条件（容积率上限、限高、覆盖率）',
    why: '在规划条件通知书里，任务书只有部分信息。',
  },
];

export interface ConstraintHints {
  solar: SolarHint;
  fire: FireHint;
  messages: (string | undefined)[];
  conflicts: (string | undefined)[];
  humanOnly: readonly { item: string; why: string }[];
}

export function constraintHints({
  site = {},
  blocks = [],
}: { site?: HintSite; blocks?: readonly HintBlock[] } = {}): ConstraintHints {
  const solar = solarHint({ site, blocks, latitude: Number(site.latitude) || 31.3 });
  const fire = fireAccessHint({ site, blocks });
  const messages = [solar, fire].filter((hint) => !hint.skipped).map((hint) => hint.message);
  return {
    solar,
    fire,
    messages,
    conflicts: [solar, fire].filter((hint) => hint.ok === false).map((hint) => hint.message),
    humanOnly: HUMAN_ONLY,
  };
}
