// 深化指令桥接适配：把 bridge/archai_bridge/deepen.py 的产物投影成本项目契约。
//
// Python 侧是「levels[] + 平铺 components[]」两个数组，靠 components[].levelId 与
// components[].source.blockId 两个外键关联；本项目是 blocks → floors → components
// 三层嵌套。这里只换容器与键名，不重算几何：
//   - blocks 按 source.blockId 分组，块名取该块 mass 构件的 name；
//   - floors 按 levelId 分组并按标高升序排列，层高由相邻楼面标高差派生，
//     顶层屋面板用 mass.heightZ 封顶；
//   - 构件按 bridge 的「一物一条」记 qty = 1，几何字段（宽深高原点）全部丢弃；
//   - datum 与 tolerance 是契约常量，bridge 不产出，这里直接补齐。
import { DeepenInstructionSchema, type DeepenInstruction } from './deepen.js';

const VERSION = 'archai-deepen/1' as const;

type JsonObject = Record<string, unknown>;

interface BridgeLevel {
  id: string;
  name: string;
  elevation: number;
}

interface BridgeComponent {
  id: string;
  type: string;
  name: string | null;
  levelId: string;
  blockId: string;
  heightZ: number | null;
}

function fail(detail: string): never {
  throw new Error(`深化数据转换失败：${detail}`);
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function objectOf(value: unknown, path: string): JsonObject {
  if (!isObject(value)) fail(`${path} 缺失或不是对象`);
  return value;
}

function arrayOf(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(`${path} 缺失或不是数组`);
  return value;
}

/** 必填字符串：去首尾空白后不能为空，且不能超过契约上限。 */
function stringOf(object: JsonObject, key: string, path: string, maxLength: number): string {
  const value = object[key];
  if (typeof value !== 'string' || value.trim() === '') {
    fail(`${path} 缺失，应为非空字符串`);
  }
  const text = value.trim();
  if (text.length > maxLength) fail(`${path} 长度 ${text.length} 超过上限 ${maxLength}`);
  return text;
}

/** 标识类字段：bridge 里 project.id / blockId / levelId 可能是数字，统一转成字符串。 */
function identifierOf(object: JsonObject, key: string, path: string, maxLength: number): string {
  const value = object[key];
  if (typeof value !== 'string' && typeof value !== 'number') {
    fail(`${path} 缺失，应为字符串或数字标识`);
  }
  const text = String(value).trim();
  if (text === '') fail(`${path} 是空标识`);
  if (text.length > maxLength) fail(`${path} 长度 ${text.length} 超过上限 ${maxLength}`);
  return text;
}

function numberOf(object: JsonObject, key: string, path: string): number {
  const value = object[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`${path} 缺失，应为有限数字`);
  }
  return value;
}

function optionalNumberOf(object: JsonObject, key: string, path: string): number | null {
  const value = object[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`${path} 存在但不是有限数字`);
  }
  return value;
}

function optionalStringOf(object: JsonObject, key: string): string | null {
  const value = object[key];
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text === '' ? null : text;
}

/** 解析 levels[] 并建成 levelId → 楼层信息的索引；重复 id 直接报错。 */
function parseLevels(input: unknown): Map<string, BridgeLevel> {
  const raw = arrayOf(input, 'levels');
  const levels = new Map<string, BridgeLevel>();

  raw.forEach((item, index) => {
    const path = `levels[${index}]`;
    const object = objectOf(item, path);
    const id = identifierOf(object, 'id', `${path}.id`, 40);
    if (levels.has(id)) fail(`${path}.id 与前面的楼层重复：${id}`);
    const name = stringOf(object, 'name', `${path}.name`, 20);
    const elevation = numberOf(object, 'elevation', `${path}.elevation`);
    levels.set(id, { id, name, elevation });
  });

  return levels;
}

/** 解析 components[] 并保留分组所需的字段；几何字段不搬运。 */
function parseComponents(input: unknown): BridgeComponent[] {
  return arrayOf(input, 'components').map((item, index) => {
    const path = `components[${index}]`;
    const object = objectOf(item, path);
    const id = stringOf(object, 'id', `${path}.id`, 80);
    const type = stringOf(object, 'type', `${path}.type`, 40);
    const name = optionalStringOf(object, 'name');
    const levelId = identifierOf(object, 'levelId', `${path}.levelId`, 40);
    // 标高以 levels[].elevation 为准，构件自带的 elevation 只是同一数值的副本，
    // 输出用不到，所以不强制 bridge 给出。
    const source = objectOf(object.source, `${path}.source`);
    const blockId = identifierOf(source, 'blockId', `${path}.source.blockId`, 40);
    const heightZ = optionalNumberOf(object, 'heightZ', `${path}.heightZ`);

    return { id, type, name, levelId, blockId, heightZ };
  });
}

/**
 * 把 bridge（Python）的深化产物转成本项目 `DeepenInstruction`。
 *
 * 缺 `schema` / `project.id` / `units.length` / `levels` / `components`，
 * 或某个构件缺 `levelId` / `source.blockId`、mass 构件缺 `name` / `heightZ` 时，
 * 抛中文错误，不静默补默认值——少一个字段就会少读一层数据，读端看不出自己丢了什么。
 */
export function fromPythonShape(input: unknown): DeepenInstruction {
  const root = objectOf(input, 'root');

  const schema = stringOf(root, 'schema', 'root.schema', 64);
  if (schema !== VERSION) {
    fail(`root.schema 为 "${schema}"，只接受 "${VERSION}"`);
  }

  const project = objectOf(root.project, 'root.project');
  const projectId = identifierOf(project, 'id', 'root.project.id', 40);

  const units = objectOf(root.units, 'root.units');
  const unitLength = stringOf(units, 'length', 'root.units.length', 8);
  if (unitLength !== 'mm' && unitLength !== 'm') {
    fail(`root.units.length 为 "${unitLength}"，只接受 "mm" 或 "m"`);
  }
  // bridge 的数值都按 units.length 声明；本项目 heightMm 恒为毫米，m 输入在这里换算。
  const scale = unitLength === 'm' ? 1000 : 1;

  const levelById = parseLevels(root.levels);
  const components = parseComponents(root.components);

  // 按 source.blockId 分组，保留 components 里首次出现的块序。
  const blockOrder: string[] = [];
  const blockComponents = new Map<string, BridgeComponent[]>();
  for (const component of components) {
    const existing = blockComponents.get(component.blockId);
    if (existing) {
      existing.push(component);
    } else {
      blockOrder.push(component.blockId);
      blockComponents.set(component.blockId, [component]);
    }
  }

  const blocks = blockOrder.map((blockId) => {
    const list = blockComponents.get(blockId);
    if (!list) fail(`体块 "${blockId}" 的构件列表为空`);

    const mass = list.find((component) => component.type === 'mass');
    if (!mass) fail(`体块 "${blockId}" 缺少 mass 构件，无法确定块名与顶层高度`);
    if (!mass.name) fail(`体块 "${blockId}" 的 mass 构件缺少 name，无法生成 blocks[].name`);
    if (mass.name.length > 80) {
      fail(`体块 "${blockId}" 的名称长度 ${mass.name.length} 超过上限 80`);
    }

    const massLevel = levelById.get(mass.levelId);
    if (!massLevel) {
      fail(`体块 "${blockId}" 的 mass 构件引用了不存在的 levelId "${mass.levelId}"`);
    }

    // 同一块内按 levelId 归层；楼层顺序按标高升序（建造顺序）。
    const floorComponents = new Map<string, BridgeComponent[]>();
    for (const component of list) {
      const level = levelById.get(component.levelId);
      if (!level) {
        fail(`体块 "${blockId}" 的构件 "${component.id}" 引用了不存在的 levelId "${component.levelId}"`);
      }
      const existing = floorComponents.get(component.levelId);
      if (existing) {
        existing.push(component);
      } else {
        floorComponents.set(component.levelId, [component]);
      }
    }

    const floorEntries = [...floorComponents.entries()].map(([levelId, floorList]) => {
      const level = levelById.get(levelId);
      if (!level) fail(`体块 "${blockId}" 找不到楼层 "${levelId}"`);
      return { level, components: floorList };
    });
    floorEntries.sort((a, b) => a.level.elevation - b.level.elevation);

    const floors = floorEntries.map((entry, index) => {
      const next = floorEntries[index + 1];
      let heightMm: number;

      if (next) {
        heightMm = Math.round((next.level.elevation - entry.level.elevation) * scale);
      } else {
        // 顶层：用 mass 的顶标高封顶，而不是把板厚当层高。
        if (mass.heightZ === null) {
          fail(`体块 "${blockId}" 的 mass 构件缺少 heightZ，无法推算顶层高度`);
        }
        heightMm = Math.round((massLevel.elevation + mass.heightZ - entry.level.elevation) * scale);
      }

      if (heightMm <= 0) {
        fail(`体块 "${blockId}" 的楼层 "${entry.level.name}" 层高为 ${heightMm}mm，必须大于 0`);
      }

      return {
        level: entry.level.name,
        heightMm,
        components: entry.components.map((component) => ({
          id: component.id,
          type: component.type,
          qty: 1,
        })),
      };
    });

    return { id: blockId, name: mass.name, floors };
  });

  const result: DeepenInstruction = {
    version: VERSION,
    projectId,
    units: unitLength,
    datum: { level: '±0.000', elevation: 0 },
    tolerance: { areaPct: 5, heightPct: 5, coveragePct: 5, elevationMm: 50 },
    blocks,
  };

  // 最后过一遍契约校验：上面漏掉的长度、数值边界在这里统一兜底。
  return DeepenInstructionSchema.parse(result);
}
