// 标高实体：把「每块自己记 baseElev」改成「构件引用一个 Level」。
// 取舍见 docs/adr/0005-levels-as-entities.md：改一个 Level 标高，引用它的构件整层跟着动。
import { round, clamp } from '../util.mjs';

// 自动生成的命名：±0.000 叫「标高 1」，往上按 +3.600 累加。
export function levelName(elevation) {
  return elevation === 0 ? '±0.000' : `${elevation > 0 ? '+' : '−'}${Math.abs(elevation).toFixed(3)}`;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

// 归类：按埋深正负给一个粗标签；精确的半地下/地下判定仍在 levels.mjs 里按净高算。
function kindOf(elevation) {
  if (elevation > 0) return 'above';
  if (elevation === 0) return 'ground';
  return 'below';
}

// 从体块的 baseElev 推导出一组 Level：同标高合并成一个。
export function deriveLevels(blocks = []) {
  const seen = new Map();
  for (const block of blocks) {
    const elevation = round(num(block?.baseElev), 2);
    if (!seen.has(elevation)) {
      seen.set(elevation, {
        id: `L${seen.size + 1}`,
        name: levelName(elevation),
        elevation,
        kind: kindOf(elevation),
        note: '由体块基准标高自动生成',
      });
    }
  }
  return [...seen.values()].sort((a, b) => a.elevation - b.elevation);
}

// 规范化外部传入的 Level 列表：id 稳定、标高夹紧、名称缺省自动补。
export function normalizeLevels(input, fallbackBlocks = []) {
  const list = Array.isArray(input) ? input : [];
  if (!list.length) return deriveLevels(fallbackBlocks);

  const used = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const elevation = round(clamp(num(item.elevation), -60, 60), 2);
    let id = String(item.id || `L${out.length + 1}`).slice(0, 12);
    while (used.has(id)) id = `${id}-${out.length + 1}`;
    used.add(id);
    out.push({
      id,
      name: String(item.name || levelName(elevation)).slice(0, 20),
      elevation,
      kind: kindOf(elevation),
      note: String(item.note || '').slice(0, 120),
    });
  }
  return out.length ? out.sort((a, b) => a.elevation - b.elevation) : deriveLevels(fallbackBlocks);
}

// 构件解析自己的楼面标高：有 levelId 且 Level 存在就用 Level 的值，否则用自己的 baseElev。
// 返回新的体块数组（不改原对象），同时带 levelId / levelName，便于 rules 与前端显示。
export function resolveBlockLevels(blocks = [], levels = []) {
  const byId = new Map(levels.map((level) => [level.id, level]));
  return blocks.map((block) => {
    const level = block.levelId ? byId.get(String(block.levelId)) : null;
    if (!level) {
      // 没有引用就这样：标高以自己的 baseElev 为准，levelId 留空（不假装挂上了）。
      return { ...block, levelId: '', levelName: '' };
    }
    return {
      ...block,
      baseElev: level.elevation,
      levelId: level.id,
      levelName: level.name,
    };
  });
}

// 把 Level 挂到体块上：按 baseElev 找同标高的 Level，找不到就新建一个。
export function attachLevels(blocks = [], levels = []) {
  const resolved = resolveBlockLevels(blocks, levels);
  const working = levels.length ? [...levels] : deriveLevels(blocks);
  const byElevation = new Map(working.map((level) => [level.elevation, level]));
  const next = resolved.map((block) => {
    if (block.levelId) return block;  // 已经挂上了
    const elevation = round(num(block.baseElev), 2);
    let level = byElevation.get(elevation);
    if (!level) {
      level = {
        id: `L${working.length + 1}`,
        name: levelName(elevation),
        elevation,
        kind: kindOf(elevation),
        note: '按体块基准标高补充',
      };
      working.push(level);
      byElevation.set(elevation, level);
    }
    return { ...block, levelId: level.id, levelName: level.name };
  });
  return {
    blocks: next,
    levels: working.sort((a, b) => a.elevation - b.elevation),
  };
}

// 改一个 Level 的标高，返回新的 levels 与「跟着动了哪些块」。
export function setLevelElevation(levels = [], blocks = [], levelId = '', elevation = 0) {
  const target = levels.find((level) => level.id === levelId);
  if (!target) return { levels, blocks, moved: [] };
  const nextLevels = levels.map((level) => (level.id === levelId
    ? { ...level, elevation: round(clamp(num(elevation), -60, 60), 2), kind: kindOf(round(clamp(num(elevation), -60, 60), 2)) }
    : level));
  const moved = blocks.filter((block) => String(block.levelId || '') === String(levelId)).map((block) => block.id);
  const nextBlocks = resolveBlockLevels(blocks, nextLevels);
  return { levels: nextLevels.sort((a, b) => a.elevation - b.elevation), blocks: nextBlocks, moved };
}
