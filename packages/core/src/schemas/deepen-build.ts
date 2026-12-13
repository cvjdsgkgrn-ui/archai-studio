// 深化指令装配：把体块与标高实体压成一条 archai-deepen/1 指令。
// ADR-0010：这是语义模型的派生视图，几何仍由 massing 算；本文件只回答
// 「哪个体块、哪一层、要几个什么构件」，不复制任何尺寸。
// ADR-0004：出 mass、柱网 column 与逐层 slab；不造 wall（需要分区边界几何，本轮不做）。
import { DeepenInstructionSchema, type DeepenInstruction } from './deepen.js';
import { normalizeHeights, type MassingBlock } from '../geometry/massing.js';

/** 容差四个字面量与 deepen.ts 一致：模型无权放宽自己的容差。 */
const TOLERANCE = { areaPct: 5, heightPct: 5, coveragePct: 5, elevationMm: 50 } as const;

/**
 * 柱网默认值（米）：ADR-0004 的默认柱距 8m × 8m。
 * 8m × 8m 是产品约定（用户指定），不是几何推导出来的经验值；
 * 前端深化页可传 columnGrid 覆盖它，覆盖值不改变下面的排布算法。
 */
const DEFAULT_COLUMN_GRID = { x: 8, y: 8 } as const;

/** 米 → 毫米。round 掉浮点尾巴，避免 3.6000000000000005 这种值进契约。 */
function toMm(metres: number): number {
  return Math.round(metres * 1000);
}

/**
 * 楼面标高的默认写法：与 datum.level 同款（±0.000 / +3.600），数值按毫米拆。
 * 只在 levels 里找不到匹配标高时才用。
 */
function formatLevel(elevationMm: number): string {
  if (elevationMm === 0) return '±0.000';
  const sign = elevationMm > 0 ? '+' : '-';
  const abs = Math.abs(elevationMm);
  return `${sign}${Math.floor(abs / 1000)}.${String(abs % 1000).padStart(3, '0')}`;
}

/** 找 elevation 最接近 targetMm 的 level 名；levels 为空返回 null。 */
function nearestLevelName(
  levels: readonly { name: string; elevation: number }[],
  targetMm: number,
): string | null {
  let best: { name: string; elevation: number } | null = null;
  let bestGap = Infinity;
  for (const level of levels) {
    const gap = Math.abs(level.elevation - targetMm);
    if (gap < bestGap) {
      bestGap = gap;
      best = level;
    }
  }
  return best ? best.name : null;
}

/**
 * 装配一条深化指令。
 * 层数/层高走 normalizeHeights，与 buildObjPerFloor 遍历体块的口径一致：
 * heights 长度即层数，缺项按 floorH 补齐。
 */
export function buildDeepenInstruction(input: {
  projectId: number;
  blocks: readonly MassingBlock[];
  levels: readonly { name: string; elevation: number }[];
  /** 柱距（米），缺省 8m × 8m。x/y 必须为正数。 */
  columnGrid?: { x: number; y: number };
}): DeepenInstruction {
  const grid = input.columnGrid ?? DEFAULT_COLUMN_GRID;
  // 正负零：取 elevation 绝对值最小的一层。schema 把 datum.level 锁成 '±0.000'，
  // 所以那层的 name 不落库，只采用它的 elevation 数值。
  let datumLevel: { name: string; elevation: number } | null = null;
  for (const level of input.levels) {
    if (!datumLevel || Math.abs(level.elevation) < Math.abs(datumLevel.elevation)) datumLevel = level;
  }

  const blocks = input.blocks.map((block) => {
    const heights = normalizeHeights(block.heights, Math.max(1, block.layers), block.floorH);
    // 柱数按柱网排布算：ceil(max(1, mW) / gridX) × ceil(max(1, mD) / gridY)。
    // - ceil：让 8m 边界恰好落柱，16m 出 2 根而不是 1.99 截断成 1 根；
    // - max(1, ..)：保证极小体块（跨度不足一个柱距、甚至为 0）至少有一根柱。
    const columnsX = Math.ceil(Math.max(1, block.mW) / grid.x);
    const columnsY = Math.ceil(Math.max(1, block.mD) / grid.y);
    const columnCount = columnsX * columnsY;
    // 标高在毫米下累加，避免逐层 +3.6 的二进制误差滚到第 40 层。
    let cursorMm = toMm(Number(block.baseElev) || 0);
    const floors = heights.map((height, index) => {
      const elevationMm = cursorMm;
      cursorMm += toMm(height);
      const component = {
        // 一个体块 = 一个 mass 构件，挂在它的首层（mass 是整块实体，逐层重复会建 N 份）。
        id: `${block.id}_mass`,
        type: 'mass',
        qty: 1,
      };
      // 柱是通高构件，和 mass 一样只挂首层（逐层重复会建 N 份同位置的柱）。
      // 截面（默认 0.6×0.6）与柱高属于类型参数，当前 schema 不承载，只报总柱数。
      const column = { id: `${block.id}_col_grid`, type: 'column', qty: columnCount };
      // 楼板逐层可推导：ADR-0004 写明 slab 能从每层 footprint 直接推出，不需要新增任何输入，
      // 所以每层都挂一块，id 带层序号（L1/L2…）避免同一体块内重名。
      // 只写 type 与 qty：schema 的构件只有 id/type/qty 三个字段，板厚属于类型参数（默认 0.2m），
      // 当前 schema 不承载它，不要硬塞进 id 或 qty。
      const slab = { id: `${block.id}_slab_L${index + 1}`, type: 'slab', qty: 1 };
      return {
        level: nearestLevelName(input.levels, elevationMm) ?? formatLevel(elevationMm),
        heightMm: toMm(height),
        components: [...(index === 0 ? [component, column] : []), slab],
      };
    });
    return { id: block.id, name: block.label, floors };
  });

  return DeepenInstructionSchema.parse({
    version: 'archai-deepen/1',
    projectId: String(input.projectId),
    units: 'mm',
    datum: { level: '±0.000', elevation: datumLevel ? datumLevel.elevation : 0 },
    tolerance: TOLERANCE,
    blocks,
  });
}
