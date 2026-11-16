// 构件类型：从「一个 block」到「有类型的构件」。
// 取值与理由见 docs/adr/0004-component-types.md；这是最小集，不铺开成族库。
import { round } from '../util.mjs';

// 类型注册表：name 是稳定的机器名，label 给人看。
// 每个类型声明自己的类型参数（typeParams）与实例参数（instanceParams），
// 参数表里的字段顺序就是导出顺序，保证同输入同输出。
export const COMPONENT_TYPES = {
  mass: {
    label: '体量',
    ifcLike: 'IfcBuildingElementProxy',
    note: '概念阶段的整块体量，没有细分到墙/板/柱；现有体块默认映射到这里',
    typeParams: {
      material: { label: '材质', type: 'string', default: '' },
      fireRating: { label: '耐火等级', type: 'string', default: '' },
    },
    instanceParams: {
      width: { label: '宽', type: 'number', unit: 'm', required: true },
      depth: { label: '深', type: 'number', unit: 'm', required: true },
      floors: { label: '层数', type: 'number', unit: '层', required: true },
      elevation: { label: '楼面标高', type: 'number', unit: 'm', required: false },
      height: { label: '总高', type: 'number', unit: 'm', required: false },
    },
  },
  slab: {
    label: '楼板',
    ifcLike: 'IfcSlab',
    note: '按层生成的水平构件；厚度来自 slabThickness，标高来自 levels',
    typeParams: {
      thickness: { label: '板厚', type: 'number', unit: 'm', default: 0.2, min: 0.1, max: 0.6 },
      material: { label: '材质', type: 'string', default: '' },
      fireRating: { label: '耐火等级', type: 'string', default: '' },
    },
    instanceParams: {
      width: { label: '宽', type: 'number', unit: 'm', required: true },
      depth: { label: '深', type: 'number', unit: 'm', required: true },
      elevation: { label: '楼面标高', type: 'number', unit: 'm', required: true },
    },
  },
  wall: {
    label: '墙',
    ifcLike: 'IfcWall',
    note: '需新增：现在的体块没有墙这一层，只能从体块外轮廓推导',
    typeParams: {
      thickness: { label: '墙厚', type: 'number', unit: 'm', default: 0.2, min: 0.1, max: 0.6 },
      material: { label: '材质', type: 'string', default: '' },
      fireRating: { label: '耐火等级', type: 'string', default: '' },
    },
    instanceParams: {
      length: { label: '长度', type: 'number', unit: 'm', required: true },
      height: { label: '高度', type: 'number', unit: 'm', required: true },
      elevation: { label: '底标高', type: 'number', unit: 'm', required: true },
    },
  },
  column: {
    label: '柱',
    ifcLike: 'IfcColumn',
    note: '需新增：柱网还不存在，先把类型与参数定下来，几何留给后续',
    typeParams: {
      sectionWidth: { label: '截面宽', type: 'number', unit: 'm', default: 0.6, min: 0.2, max: 2 },
      sectionDepth: { label: '截面深', type: 'number', unit: 'm', default: 0.6, min: 0.2, max: 2 },
      material: { label: '材质', type: 'string', default: '' },
      fireRating: { label: '耐火等级', type: 'string', default: '' },
    },
    instanceParams: {
      height: { label: '柱高', type: 'number', unit: 'm', required: true },
      elevation: { label: '底标高', type: 'number', unit: 'm', required: true },
    },
  },
};

export const COMPONENT_TYPE_KEYS = Object.keys(COMPONENT_TYPES);

// 现有 block 只有 volume / support 两档，统一先映射到 mass；
// 细分到 slab / wall / column 需要几何信息，不在这一步猜。
export function typeForBlock(block = {}) {
  const explicit = String(block.componentType || '');
  if (COMPONENT_TYPES[explicit]) return explicit;
  return 'mass';
}

function applyDefaults(type, params = {}) {
  const def = COMPONENT_TYPES[type];
  if (!def) return {};
  const out = {};
  for (const [key, spec] of Object.entries(def.typeParams)) {
    const raw = params[key];
    if (raw === undefined || raw === null || raw === '') {
      out[key] = spec.default ?? '';
      continue;
    }
    if (spec.type === 'number') {
      const value = Number(raw);
      const min = spec.min ?? -Infinity;
      const max = spec.max ?? Infinity;
      out[key] = Number.isFinite(value) ? round(Math.min(max, Math.max(min, value)), 3) : (spec.default ?? 0);
    } else {
      out[key] = String(raw).slice(0, 60);
    }
  }
  return out;
}

// 把一个 block 变成构件：类型 + 类型参数 + 实例参数 + 溯源。
export function toComponent(block = {}, index = 0) {
  const type = typeForBlock(block);
  const def = COMPONENT_TYPES[type];
  const instance = {};
  for (const [key, spec] of Object.entries(def.instanceParams)) {
    if (key === 'width') instance.w = round(Number(block.mW) || 0, 2);
    else if (key === 'depth') instance.d = round(Number(block.mD) || 0, 2);
    else if (key === 'floors') instance.floors = Number(block.layers) || 1;
    else if (key === 'elevation') instance.elevation = round(Number(block.baseElev) || 0, 2);
    else if (key === 'height') instance.height = round(Number(block.mH) || 0, 2);
    else if (key === 'length') instance.length = round(Number(block.mW) || 0, 2);
    else if (spec.required) instance[key] = null;
  }
  return {
    id: String(block.id || `c${index + 1}`),
    name: String(block.label || `构件 ${index + 1}`).slice(0, 30),
    type,
    typeLabel: def.label,
    ifcLike: def.ifcLike,
    typeParams: applyDefaults(type, block.typeParams),
    instanceParams: instance,
    // 溯源：这个构件是从哪个体块/分区来的，方便在 BIM 侧对回原图。
    source: {
      blockId: String(block.id || ''),
      zoneId: String(block.zone_id || ''),
      kind: block.kind || 'volume',
      // 挂在哪一个标高上：属性集要靠它对出 Level 名与标高值。
      levelId: String(block.levelId || ''),
    },
  };
}

// 类型清单：给前端与 /meta 用，带参数定义（含单位与默认值）。
export function listComponentTypes() {
  return COMPONENT_TYPE_KEYS.map((key) => ({
    key,
    ...COMPONENT_TYPES[key],
  }));
}

// 汇总：这套体块里有哪些类型、各几个。
export function componentSummary(blocks = []) {
  const counts = {};
  for (const block of blocks) {
    const type = typeForBlock(block);
    counts[type] = (counts[type] || 0) + 1;
  }
  return {
    total: blocks.length,
    byType: Object.entries(counts).map(([type, count]) => ({
      type,
      label: COMPONENT_TYPES[type]?.label || type,
      count,
    })),
  };
}
