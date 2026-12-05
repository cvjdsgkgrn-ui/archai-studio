# 深化适配器：`fromPythonShape` 的字段映射与丢弃

`fromPythonShape`（`packages/core/src/schemas/deepen-adapter.ts`）把 bridge（Python，`bridge/archai_bridge/deepen.py`）的 `archai-deepen/1` 产物投影成本项目契约 `DeepenInstruction`（`packages/core/src/schemas/deepen.ts`）。两边同名不同形：bridge 是 `levels[] + 平铺 components[]` 两个数组靠外键关联，契约是 `blocks → floors → components` 三层嵌套。适配器只换容器与键名，**不重算几何**。

## 能映射的字段

| bridge 输入 | 契约输出 | 处理方式 |
|---|---|---|
| `schema` | `version` | 必须等于 `archai-deepen/1`，否则抛错 |
| `project.id` | `projectId` | 数字或字符串统一 `String().trim()`，上限 40 字符 |
| `units.length` | `units` | 只接受 `mm` / `m`；同时作为长度换算比例 |
| `levels[].id` | （仅内部索引键） | 不落盘；`components[].levelId` 靠它解析。重复 id 抛错 |
| `levels[].name` | `floors[].level` | 去空白，上限 20 字符 |
| `levels[].elevation` | `floors[].heightMm` | 相邻楼面标高差 × 比例，四舍五入到整毫米 |
| `components[].source.blockId` | `blocks[].id` | 分组键兼块 id，上限 40；空标识抛错 |
| `mass` 构件的 `name` | `blocks[].name` | 上限 80；体块缺 mass 或缺 name 抛错 |
| `mass` 构件的 `heightZ` | 顶层 `heightMm` | 只作中间量：`mass 基准标高 + heightZ - 该层标高`，本身不进输出 |
| `components[].levelId` | `floors` 的分组 | 必须能在 `levels` 中解析到，否则抛错 |
| `components[].id` | `components[].id` | 原样保留，上限 80 |
| `components[].type` | `components[].type` | 原样保留，上限 40，不做枚举校验 |
| —（bridge 没有数量概念） | `components[].qty` | 恒为 `1`，一物一条，不按类型聚合 |

顺序规则：`blocks` 按 `blockId` 在 `components` 中首次出现的顺序；`floors` 按 `levels[].elevation` 升序，作为契约要求的“建造顺序”的近似。

## 适配器补齐的常量

bridge 不产出这三个字段，由适配器直接写死：

- `datum`：`{ level: '±0.000', elevation: 0 }`
- `tolerance`：`{ areaPct: 5, heightPct: 5, coveragePct: 5, elevationMm: 50 }`
- `version`：`'archai-deepen/1'`

也就是说容差与正负零基准无法从 bridge 侧配置，改了 bridge 也不会生效。

## 必须丢弃的字段及后果

### 1. 几何：`width` / `depth` / `thickness` / `origin` / 构件 `elevation`

契约里没有任何尺寸与坐标字段（ADR-0010：几何仍由 massing 算），所以这些值全部丢弃；`heightZ` 仅在算顶层高度时借用一次。

后果：输出只有“哪个体块、哪一层、要几个什么构件”，**位置和尺寸不可恢复**。只拿这份 JSON 去建模，构件只能落在默认原点、用默认尺寸，多个体块会叠在一起；楼板厚度也完全丢失（bridge 默认 0.2 m 的假设不随数据传递）。需要几何时必须回 massing 侧取，不能从深化指令反推。

楼层绝对标高也只以“相邻差值”进入 `heightMm`，输出里没有 `elevation` 字段；`datum` 又固定为 `±0.000 / 0`，所以若 bridge 项目的正负零不是绝对 0，基准信息一并丢失，只能从 `heightMm` 累加还原相对标高。

### 2. 溯源：`provenance` / `source` / `archaiLevelId`（levels 与 components 两处）/ `source.zoneId` / `source.floor`

后果：

- `provenance`（`from-massing` / `unverified`）丢失后，下游无法区分“已验证的 massing 几何”和“未验证输入”，会把两者同等对待。
- `archaiLevelId` 丢失后，无法反查 archai 原始 `Level`；跨系统对账只能靠 `name + elevation` 模糊匹配。
- `zoneId` / `source.floor` 丢失后，不能按分区或楼层索引回模型对象，只剩构件 id 字符串里的 `.slab.1` 这类线索。
- `level.kind`（`ground` / `above` / `below`）丢失后，地上、地下、屋面层不可区分，排序只剩标高。

### 3. 说明性内容：`project` 除 `id` 外的字段 / `site` / `summary` / `steps` / `units.area` / `units.angle` / `units.upAxis` / 非 mass 构件的 `name`

后果：

- `site`（场地宽深、面积）与 `summary.grossFloorArea` 丢弃后，深化侧无法复核面积类指标；`grossFloorArea` 也无法从输出复算，因为构件已无几何。
- `summary` 的 `componentCount` / `massCount` / `slabCount` 可由 `blocks` 重新数出来，属于可恢复损失。
- `steps`（建模动作模板：建底面、沿 Z 拉伸、挂 level、写属性集）不再随数据走，外部脚本得自己知道怎么建。
- `units.upAxis` 丢弃后，Z-up 变成契约的隐含约定；下游若按 Y-up 读，模型会躺倒。
- 非 mass 构件的 `name` 丢弃后，作业单里只剩 `id + type`，人读性下降。

### 4. 整条消失的楼层

`floors` 只从 `components` 分组产生，**没有任何构件引用的 `level` 不会出现在输出里**。

后果：空标准层或纯标高控制层在深化侧不存在，深化层数可能少于建筑层数。bridge 自身按构件标高生成 `levels`，正常不会触发；手写或第三方输入会。

### 5. 数量语义

`qty` 恒为 1，不按 `(type)` 合并。后果：清单条数等于 bridge 的构件条数，总数不会算错，但拿不到“同类构件合并后的数量”；按 `qty` 汇总工程量时得到的是 1:1 明细而非汇总值。

## 会抛错而不是降级的情况

适配器不静默补默认值，以下情况直接抛 `深化数据转换失败：…`：

- 缺 `schema` / `project.id` / `units.length` / `levels` / `components`，或 `units.length` 不是 `mm` / `m`
- `levels[].id` 重复；构件引用了不存在的 `levelId`
- 某个体块没有 `mass` 构件（没有它就无法确定块名与顶层高度）
- `mass` 缺 `name` 或缺 `heightZ`（且该层是顶层，需要封顶）
- 算出的 `heightMm <= 0`
- 任一被映射的字符串超过契约长度上限

`components: []` 是合法输入，输出 `blocks: []`，不伪造体块。

## 未校验的静默风险

1. **`components[].elevation` 与 `levelId` 不一致时不报错**。适配器只信 `levelId`，构件自带的 `elevation` 读都不读。实测：一个 `elevation: 3600` 但 `levelId: 'L1'` 的楼板，会被塞进 `±0.000` 层，该层高被算成 7200，另一层 `L2` 因为无人引用而整条消失。bridge 自身由 `elevation` 反推 `levelId`，内部一致；手改或换生产方就会出现这种静默错层。
2. **`units.length` 只信声明**。真实 bridge 产物固定写 `mm`；若同一批 mm 数值被标成 `m`，所有长度会被放大 1000 倍，适配器无法识别。
3. **顶层封顶假设 mass 位于体块最低层**。`massLevel.elevation + heightZ` 是“从 mass 基准起算”的顶标高；若 mass 挂在中高层，封顶会偏大，甚至算出负层高后抛错。
4. **同一 `blockId` 下有多个 mass 时只认第一个**。`list.find(type === 'mass')` 决定块名与封顶高度；其余 mass 的 `heightZ` 丢弃，退台、双塔体块的顶标高会按第一个 mass 算错。
5. **构件 id 不查重**。同一块内重复 id 会原样进入契约，下游按 id 建对象时可能互相覆盖。

## 调用示例

```ts
import { readFile, writeFile } from 'node:fs/promises';
import { fromPythonShape } from './packages/core/dist/schemas/deepen-adapter.js'; // 在仓库根运行，先 build core

const bridge = JSON.parse(await readFile('deepen.json', 'utf8')); // bridge/archai_bridge/deepen.py 的产物
const instruction = fromPythonShape(bridge); // 缺字段即抛中文错误，不补默认值
await writeFile('deepen-instruction.json', JSON.stringify(instruction, null, 2)); // 已过一遍 DeepenInstructionSchema
```

`packages/core/src/index.ts` 只 re-export 了 `deepen.js`，`@archai/core` 的 `exports` 也只有 `.` 一个入口，所以适配器目前只能走深层路径调用，包入口拿不到。

输入按 `unknown` 处理，不要先 `as` 成 bridge 类型——校验发生在运行时，类型断言只会把编译错误推迟成线上抛错。
