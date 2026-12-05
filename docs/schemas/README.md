# archai-deepen/1 字段说明

`docs/schemas/archai-deepen-1.json` 是 `archai-deepen/1` 深化指令的 draft-07 契约。它只声明**要建什么、允许多大偏差**，不含任何几何尺寸；带几何的作业单在 `bridge/archai_bridge/deepen.py`，两者不是同一层（差异见 §7）。

## 1. 顶层字段

| 字段 | 类型 | 约束 | 含义 |
|---|---|---|---|
| `version` | string | const `"archai-deepen/1"` | 契约版本。是常量不是区间：没有兼容多版本的空间，换版本等于换契约。 |
| `projectId` | string | 长度 1–40 | 项目标识，用来跟 archai 侧的项目对上。不是显示名。 |
| `units` | string | enum `mm` / `m` | 全文长度单位声明，见 §3。 |
| `datum` | object | required `level` + `elevation`，禁止多余键 | ±0.000 基准声明，见 §4。 |
| `tolerance` | object | 四值全 required 且全 const | 验收容差带宽，见 §5。 |
| `blocks` | array | 元素见 §6 | 深化对象：体块 → 楼层 → 构件三层。 |

根对象是 `additionalProperties: false`，多写一个顶层键整份就不合格。

## 2. datum

| 字段 | 类型 | 约束 | 含义 |
|---|---|---|---|
| `level` | string | const `"±0.000"` | 基准层的写法。固定成带正负号的 `±0.000`，`+0.000`、`-0.000`、`EL 0.000` 这类等价写法都不通过。 |
| `elevation` | number | 无 JSON Schema 区间；zod `.refine()` 卡 `[-100000, 100000]` | ±0.000 这个基准面在绝对坐标系里的标高值。写 `0` 表示绝对零点就是 ±0.000。 |

`elevation` 的量级检查只存在于 zod 层（见文件 `$comment`）：JSON Schema 校验通过，不代表它落在 ±100000 内。

## 3. 单位约定

- `units` 是**整篇一个值**，不是逐字段声明。
- schema 里带 `Mm` 后缀的字段（`floors[].heightMm`、`tolerance.elevationMm`）按命名恒为**毫米**，与 `units` 取什么无关。
- 全文唯一不带后缀的长度字段是 `datum.elevation`，所以 `units` 实际只决定它的单位。
- 后果：`units: "m"` 的文档里，`datum.elevation` 是米，而 `heightMm` 仍是毫米——同一份 JSON 里混了两套数量级。要单一口径就写 `"mm"`。这一点 schema 拦不住，只能靠写端自律。

## 4. ±0.000 基准

`datum.level` 是写法约束，不是数值约束；真正承载位置的是 `datum.elevation`。

需要注意：schema 里**没有**任何「以 datum 为参照的标高字段」——`heightMm` 是层高，不是标高。所以 datum 在这份契约里是一段元数据声明，不是可校验的坐标原点。读端若要拿它和构件标高算高差，得先跟写端约定这些数值是绝对标高还是相对基准；这层换算关系 JSON Schema 表达不了。

## 5. 容差四值

| 字段 | 类型 | 值 | 对应验收项 |
|---|---|---|---|
| `areaPct` | number | const `5` | 面积偏差 ±5% |
| `heightPct` | number | const `5` | 高度偏差 ±5% |
| `coveragePct` | number | const `5` | 覆盖率偏差 ±5% |
| `elevationMm` | number | const `50` | 标高偏差 ±50 mm（绝对值，不带百分比，恒毫米） |

四个全是 `const`，所以「schema 校验通过」等价于「用的就是 5 / 5 / 5 / 50 这套默认带宽」。要放宽只能换 schema 版本，不能在文档里填 6。

度量口径 schema 没写：面积按哪个投影面积、高度指层高还是总高、覆盖率的分母是什么，都只能按字段名和写端约定读，不属于可校验内容。

## 6. blocks → floors → components

| 层 | 字段 | 类型 | 约束 | 含义 |
|---|---|---|---|---|
| block | `id` | string | 1–40 | 体块标识。schema 不校验跨块唯一。 |
| block | `name` | string | 1–80 | 人读名，只做展示，不参与匹配。 |
| block | `floors` | array | 无 `minItems`，可为空 | 楼层列表。 |
| floor | `level` | string | 1–20 | 楼层标高名，如 `±0.000`、`+3.600`。是字符串不是数字，用来跟图纸层名对齐。 |
| floor | `heightMm` | number | 恒毫米 | 该层层高。注意是层高，不是标高，也不是累计高度。 |
| floor | `components` | array | 无 `minItems`，可为空 | 该层构件。 |
| component | `id` | string | 1–80 | 构件标识。 |
| component | `type` | string | 1–40，**不枚举** | 构件类型，开放取值。 |
| component | `qty` | integer | 0 – 2^53-1 | 数量。`0` 合法，但业务上等于「这层不建这个构件」。 |

三层对象都是 `additionalProperties: false`，多给一个键就整份不合格。空数组合法，所以「结构通过」不代表「有东西」。schema 也不校验 id 唯一、`level` 唯一、`qty` 与 `type` 的搭配是否讲得通。

## 7. 与 bridge/archai_bridge/deepen.py 的差异

一句话：`project()` 的产出**不满足**本 schema，是「几何超集 + 不同键名」，中间需要一层适配。

| 维度 | `docs/schemas/archai-deepen-1.json` | `bridge/archai_bridge/deepen.py` |
|---|---|---|
| 版本键 | `version` = `"archai-deepen/1"` | `schema` = `"archai-deepen/1"` |
| 项目 | `projectId` 字符串，1–40 | `project` 对象，整块透传，无 id 约束 |
| 单位 | `units` 是字符串 `mm` / `m` | `units` 是对象 `{length, area, angle, upAxis}` = `mm` / `m2` / `deg` / `Z` |
| 基准 | `datum {level, elevation}` 显式 | 无 `datum`；0 即 ±0.000，`_level_name(0)` 直接输出 `±0.000` |
| 容差 | `tolerance` 四值，全 const | 无 `tolerance` |
| 结构 | `blocks[].floors[].components[]` 三层嵌套 | `levels[]` + `components[]` 两个平级数组，靠 `levelId` 外键关联 |
| 楼层 | `floors[].level` 层名 + `heightMm` 层高 | 无 `floors`；`levels[]` 给 `id / name / elevation / kind / archaiLevelId`，不给层高 |
| 构件字段 | 只有 `id / type / qty` | 还有 `name / width / depth / thickness / heightZ / elevation / origin / source / levelId / archaiLevelId` |
| 构件类型 | `type` 开放字符串 | 实际只产出 `mass` 和 `slab` 两种（`_raw_components` 里硬编码） |
| 额外块 | 无 | `provenance / project / source / site / summary / steps` |
| 多余键 | 每层 `additionalProperties: false`，多键即拒 | 无此约束 |

两条实质结论：

1. 把 `project()` 的返回值直接丢给按本 schema 的校验器会被拒：根缺 `version`、`projectId`、`datum`、`tolerance`、`blocks`，`units` 类型不对（对象 vs 字符串），版本键名也不对。要过校验必须先做投影。
2. 两份是不同抽象层，不能互相替代：schema 只到「块 / 层 / 构件 + 数量 + 容差」，`deepen.py` 到「每个构件的宽深高、原点、所属 level」。schema 记不了几何，`deepen.py` 做不了验收。

## 8. 校验边界

**能管**：类型、`enum` / `const`、字符串长度、`qty` 为整数、`required`、各层禁止多余键。

**不能管**：`datum.elevation` 的 ±100000（只在 zod 层）、块 id 与 `level` 的唯一性、数组非空、三层结构以外的顺序语义、数值的业务合理性、上面说的容差口径。

结构通过不等于数值通过，这是文件 `$comment` 的原意，读端不要把它当成「已校验」。

## 9. 读端建议

1. 先按 `version` 固定契约，再决定是否需要把 `deepen.py` 输出适配成这一版。
2. 不要拿 `units` 做全局换算，只认 `Mm` 后缀判断毫米。
3. 校验顺序：JSON Schema 管结构 → zod `.refine()` 管 `datum.elevation` 量级 → 业务层管唯一性、非空、容差怎么量。
