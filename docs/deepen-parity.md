# archai-deepen/1 双端字段对账

同一份版本号 `archai-deepen/1`，两侧字段形状不同。本文只做逐字段对账，不改代码、不改设计。

- TS 契约：`packages/core/src/schemas/deepen.ts`，导出物 `docs/schemas/archai-deepen-1.json`（draft-07，`additionalProperties: false`）
- Python 产物：`bridge/archai_bridge/deepen.py` 的 `project()`
- 取数方式：Python 侧用一份最小 geo 实跑 `project()` 取真实 key，不是照代码猜；TS 侧取导出 JSON 的属性路径

类型写法：`string[a..b]` 为长度约束，`const` 为字面量锁定，`int` 整数，`num` 浮点，`obj` 对象，`arr` 数组，`—` 为不存在。单位写法：`mm`、`m²`、`%`、`—` 为无量纲。

**对账概览**：顶层必填 6 个字段，两侧同名只有 1 个（且类型不同）；构件层 3 个字段对上 2 个，缺 `qty`；Python 侧另有 9 个顶层键在 TS 契约里没有对应。

## 1. 顶层

| TS 字段 | PY 字段 | 类型（TS / PY） | 单位（TS / PY） | 等价 | 说明 |
|---|---|---|---|---|---|
| `version` | `schema` | string(const `archai-deepen/1`) / string（同值） | — / — | 否（仅值相同） | 键名不同：按 `version` 取读到的是 undefined |
| `projectId` | —（由 `project` 对象承载） | string[1..40] / — | — / — | 否（缺失） | PY 无顶层 `projectId`，只有透传的 `project` 字典 |
| `units` | `units` | string（enum `mm`,`m`）/ obj{length,area,angle,upAxis} | 声明层 / 声明层 | 否（类型冲突） | TS 是标量；PY 是 4 键对象，`length` 恒为 `mm`，没有 `m` 分支 |
| `datum` | — | obj{level:const, elevation:num} / — | — / — | 否（缺失） | 见第 2 节 |
| `tolerance` | — | obj（4 个 const）/ — | %,%,%,mm / — | 否（缺失） | 见第 3 节 |
| `blocks` | — | arr / — | — / — | 否（缺失） | PY 把体块层级拍平成 `levels` + `components` |
| — | `provenance` | — / string（`from-massing` / `unverified`） | — / — | 否（多余） | 无 TS 对应 |
| — | `project` | — / obj（透传，实跑为 `{id,name}`） | — / — | 否（多余） | 无 TS 对应 |
| — | `source` | — / obj（透传，实跑为 `{geometry,massingId}`） | — / — | 否（多余） | 无 TS 对应 |
| — | `site` | — / obj{width,depth,area} | — / mm,mm,m² | 否（多余） | 同一对象内混用 mm 与 m² |
| — | `levels` | — / arr | — / mm | 否（多余） | 见第 6 节 |
| — | `components` | — / arr | — / mm | 否（多余） | 见第 5 节 |
| — | `summary` | — / obj | — / 个,个,个,m² | 否（多余） | 见第 6 节 |
| — | `steps` | — / arr | — / — | 否（多余） | 见第 6 节 |

## 2. datum（TS 独有）

| 字段 | 类型（TS / PY） | 单位（TS / PY） | 等价 | 说明 |
|---|---|---|---|---|
| `datum.level` | string(const `±0.000`) / — | — / — | 否（缺失） | PY 的 `levels[].name` 只在源 Level 无名称时才回退成 `±0.000`；实跑中源层名「首层」被沿用，该字面量不保证出现 |
| `datum.elevation` | num（有限，`-100000..100000`）/ — | 未声明 / — | 否（缺失） | 契约文本只写「该层标高数值」，字段名无单位后缀；范围暗示 mm（±100 m），但未写明。PY 侧量在 `levels[].elevation`（int mm），无 datum 容器 |

注：`datum.elevation` 的区间校验是 zod `.refine()`，导出 JSON 无法表达，结构通过不等于数值通过。

## 3. tolerance（TS 独有）

| 字段 | 类型（TS / PY） | 单位（TS / PY） | 等价 | 说明 |
|---|---|---|---|---|
| `tolerance.areaPct` | num(const `5`) / — | % / — | 否（缺失） | PY 产物里没有任何容差字段 |
| `tolerance.heightPct` | num(const `5`) / — | % / — | 否（缺失） | 同上 |
| `tolerance.coveragePct` | num(const `5`) / — | % / — | 否（缺失） | 同上 |
| `tolerance.elevationMm` | num(const `50`) / — | mm / — | 否（缺失） | 同上；读端拿不到「允许多少误差」 |

## 4. blocks / floors（TS 独有容器）

| 字段 | 类型（TS / PY） | 单位（TS / PY） | 等价 | 说明 |
|---|---|---|---|---|
| `blocks[].id` | string[1..40] / — | — / — | 否（缺失） | PY 只把 blockId 编进 `components[].id` 前缀和 `components[].source.blockId` |
| `blocks[].name` | string[1..80] / — | — / — | 否（近似） | PY 只有 `components[].name`（`<label> 楼板 n` / `<label>`），无独立体块名 |
| `blocks[].floors` | arr / — | — / — | 否（缺失） | PY 无层容器：逐层楼板直接展开进顶层 `components` |
| `blocks[].floors[].level` | string[1..20]（`±0.000` / `+3.600` 写法）/ PY `levels[].name` | — / — | 否（需 join） | PY 用 `levelId` 外键指向 `levels[]`，标签不在构件上，得先 join 才能还原 |
| `blocks[].floors[].heightMm` | num / — | mm / — | 否（缺失） | PY 无「层高」：`elevation` 是楼板底绝对标高，`thickness` 是板厚，都不是层高；层高只能由相邻 `bottom` 差派生 |
| 层序 | arr 顺序 = 建造顺序 / components 顺序 = 体块→层 | — / — | 部分 | PY 的顺序只编码在 id 的 `.slab.<index>` 里，不是字段 |

## 5. components（同名、形状不同）

| 字段 | 类型（TS / PY） | 单位（TS / PY） | 等价 | 说明 |
|---|---|---|---|---|
| `components[].id` | string[1..80] / string | — / — | 否 | 位置不同（TS 四层嵌套，PY 顶层平铺）；PY 命名 `<blockId>.slab.<index>`、`<blockId>.mass` |
| `components[].type` | string[1..40] / string | — / — | 否（收窄） | PY 实跑只出现 `slab`、`mass` 两个值；TS 侧是自由字符串 |
| `components[].qty` | int（≥0）/ — | 个 / — | 否（缺失） | PY 不报数量，用「一物一条」展开；同层多块楼板会被拆成多条记录 |
| `—`（PY 独有 10 项：`name`、`archaiLevelId`、`elevation`、`width`、`depth`、`thickness`(slab)、`heightZ`(mass)、`origin`[x,y,z]、`source`{blockId,zoneId,floor}、`levelId`） | — / string,int,int,int,int,int,int,arr,int… | — / 长度 mm，其余无量纲 | 否（多余） | 全是几何与溯源字段，TS 侧无对应；`thickness` 与 `heightZ` 按 type 互斥出现，不是同一字段 |

## 6. Python 独有聚合

| 字段 | 类型（TS / PY） | 单位（TS / PY） | 等价 | 说明 |
|---|---|---|---|---|
| `levels[].id` / `.name` / `.elevation` / `.kind` / `.archaiLevelId` | — / string,string,int,string,string | — / mm | 否（多余） | 全局标高表；`kind` 取 `ground`/`above`/`below`，无 TS 对应 |
| `site.width` / `.depth` / `.area` | — / int,int,num | — / mm,mm,m² | 否（多余） | 前两项 mm、第三项 m²，同对象混用单位 |
| `summary.componentCount` / `.massCount` / `.slabCount` / `.grossFloorArea` | — / int,int,int,num | — / 个,个,个,m² | 否（多余） | `grossFloorArea` = 楼板宽×深求和 /1e6，2 位小数 |
| `steps[].type` / `.actions` | — / string,string[] | — / — | 否（多余） | 建模动作模板，不是数据 |
| `provenance` / `project` / `source` | — / string,obj,obj | — / — | 否（多余） | 溯源与透传，TS 侧无对应 |

## 7. 读端行为

- TS 读 PY 产物：`version`、`projectId`、`datum`、`tolerance`、`blocks` 五个必填全部缺失，zod parse 直接失败；PY 多出的 9 个顶层键被 zod 默认 strip 静默丢弃，不报错。
- PY 读 TS 产物：`render_markdown()` 直接取 `deepen["levels"]`、`deepen["components"]`、`deepen["schema"]`、`deepen["summary"]`、`deepen["units"]["length"]`，缺一个就是 KeyError，不存在降级路径。
- 数值层面真正能对上的只有两条：长度都用 mm（PY 全部为整数，`round()` 取整到毫米），面积都用 m²（只有 `site.area`、`summary.grossFloorArea`）。

**结论：现在不能直接对接——顶层 6 个必填字段只对上 1 个且类型冲突，`datum`/`tolerance`/`blocks` 在 Python 侧整体缺失、构件层缺 `qty` 而几何字段反向多余，必须先统一 `version`↔`schema`、`projectId`↔`project`、`units` 形状、`blocks`→`components` 的容器关系并补齐 `datum` 与 `tolerance` 才算得上互通。**
