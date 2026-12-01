// 楼层标高与地下/半地下判定：把「楼面标高 + 层高」接到 ±0.000 上。
// 判定口径见 docs/research/2026-11-16-basement-standards.md（GB 50352-2019 第 2.0.15/2.0.16 条）：
// 埋深 > 净高 1/2 为地下室，> 净高 1/3 且 ≤ 1/2 为半地下室，其余算地上。
import { round } from '../schemas/common.js';

/** 楼板厚度只影响「净高 = 层高 − 楼板厚」，默认 0.2 m；需要精确时由项目给。 */
export const DEFAULT_SLAB = 0.2;

export type LevelKind = 'above' | 'semi' | 'under';

export interface SiteVertical {
  drop?: number | null;
  datum?: string | null;
  lowSide?: string | null;
}

export interface SiteLike {
  vertical?: SiteVertical | null;
}

/**
 * 保守侧的室外地坪标高：±0.000 取高侧时为 0；取低侧时高侧在 +drop，
 * 高侧埋深更大，所以用它判「是不是地下」才从严。
 */
export function outdoorGround(site: SiteLike = {}): number {
  const vertical = site?.vertical;
  const drop = Number(vertical?.drop) || 0;
  return vertical?.datum === 'low' ? round(drop, 2) : 0;
}

export function classifyLevel(embedDepth: number, netHeight: number): LevelKind {
  if (!(netHeight > 0)) return 'above';
  if (embedDepth > netHeight / 2) return 'under';
  if (embedDepth > netHeight / 3) return 'semi';
  return 'above';
}

const LEVEL_LABEL: Record<LevelKind, string> = { above: '地上', semi: '半地下', under: '地下' };

export interface FloorLevel {
  index: number;
  elevation: number;
  height: number;
  netHeight: number;
  embedDepth: number;
  embedRatio: number;
  level: LevelKind;
  label: string;
  top: number;
}

export interface BlockLike {
  heights?: readonly number[] | null;
  floorH?: number | null;
  slabThickness?: number | null;
  baseElev?: number | null;
}

/** 逐层标高：楼面、层高、净高、相对室外地坪的埋深、判定结果。 */
export function levelsOf(block: BlockLike = {}, site: SiteLike = {}): FloorLevel[] {
  const heights =
    Array.isArray(block.heights) && block.heights.length
      ? block.heights
      : [Number(block.floorH) || 3.6];
  const slab = Number.isFinite(Number(block.slabThickness))
    ? Number(block.slabThickness)
    : DEFAULT_SLAB;
  const ground = outdoorGround(site);
  let elevation = Number(block.baseElev) || 0;
  return heights.map((height, index) => {
    const netHeight = round(Math.max(1.2, Number(height) - slab), 2);
    const embedDepth = round(ground - elevation, 2);
    const level = classifyLevel(embedDepth, netHeight);
    const floor: FloorLevel = {
      index,
      elevation: round(elevation, 2),
      height: round(Number(height), 2),
      netHeight,
      embedDepth,
      embedRatio: netHeight > 0 ? round(embedDepth / netHeight, 2) : 0,
      level,
      label: LEVEL_LABEL[level],
      top: round(elevation + Number(height), 2),
    };
    elevation = floor.top;
    return floor;
  });
}

export interface LevelSummary {
  above: number;
  semi: number;
  under: number;
  deepest: number;
}

/** 一个体块的楼层构成：地上 / 半地下 / 地下 各几层，最深处在哪。 */
export function summarizeLevels(levels: readonly FloorLevel[] = []): LevelSummary {
  const count = (kind: LevelKind): number => levels.filter((level) => level.level === kind).length;
  // 最深处 = 埋深的最大值；地上层埋深为负，不参与。
  const deepest = levels.reduce((max, level) => Math.max(max, level.embedDepth), 0);
  return {
    above: count('above'),
    semi: count('semi'),
    under: count('under'),
    deepest: round(deepest, 2),
  };
}
