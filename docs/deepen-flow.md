# 深化链路：massing → deepen schema → JSON → SketchUp → 回校

> **现状更新（2027-01-01）**：下表中的断点 1–6 及 **Mac → Windows 局域网直派（`http://192.168.31.89:8765`）** 已全部打通并完成真实端到端验证——`@archai/core` 新增 `buildDeepenGeometry` / `renderDeepenGeometryMarkdown` / `fromPythonShape` 导出 / `evaluateModelBackcheck`（六项判据两列对照）/ `evaluateEscalation`（双阈值与连续 2 轮熔断）；`scripts/deepen-export.mjs` 支持 `--from-bridge`；`archai_export` 同步落盘 `<stem>.deepen.json`；Mac API 新增 `GET /deepen/geometry`、`POST /deepen/verify-model`、`GET /deepen/worker-status`、`POST /deepen/dispatch` 与 `POST /settings/worker/test`（窄客户端 `worker-client.ts` 与 `net-guard.ts` 隔离）；Windows 侧 `bridge/worker/win_worker.py` 与 SketchUp Pro 2022 Ruby 2.7 插件均已完成 **LAN 直派闭环**：`headless`（`2,762 ms`）与 `sketchup`（`1,097 ms`，probe `105 ms`）均 6/6 `PASS`（0 mm 偏差 / 0 警告）、`overview.stages.deepen = done`，注入 `+120 mm` 触发 `needs-human` 并写思维链、复交恢复 `done`，并在真实浏览器 UI 中核验「在线 / SketchUp 2022 就绪」绿色徽章与六项对照表（见 [deepen-pilot-report.md](deepen-pilot-report.md)）。

本文记录历史架构与现状：一条深化指令从哪里来、经过哪些文件、各环节状态。契约字段以 `packages/core/src/schemas/deepen.ts` 与 `deepen-geometry.ts` 为准。

状态记号：**已实现** = 有代码、有测试或可跑入口；**部分实现** = 两端各自有代码但没接成一条链，或缺关键出口；**未实现** = 仓库里没有可执行代码，只有调研或设计。

## 链路总览

```text
projects / zonings / massings (SQLite)
        │
        ▼
source.load_project(project_id)                 [Python, bridge/archai_bridge/source.py]
        │  Node one-shot：deriveBlocks / normalizeBlocks / floorsOf / footprintOf / deriveLevels
        ▼
geo { site, blocks[], levels[] }  （米）
        │
        ├─► deepen.project(geo)                 [Python, bridge/archai_bridge/deepen.py]
        │       │
        │       ├─► archai_deepen  ──► JSON 文本（含几何，mm，Z-up）
        │       ├─► archai_export  ──► DXF / IFC / 3dm + .deepen.md
        │       ├─► grasshopper    ──► .gh2 + .deepen.json（Rhino 包）
        │       └─► fromPythonShape ──► TS 契约（丢几何）
        │                                   │
        │                                   └─► deepen-export.mjs ──► 规范化 JSON
        │
        └─► （TS 契约无坐标）──► SketchUp 读端？  ← 未实现
```

| #   | 环节           | 当前实现 / 入口                                                                              | 产物                                 | 状态                                           |
| --- | -------------- | -------------------------------------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------- |
| 1   | massing 算体块 | `bridge/archai_bridge/source.py` 的 `load_project` + `packages/core/src/geometry/massing.ts` | `geo{site, blocks[], levels[]}`，米  | **已实现**                                     |
| 2   | deepen schema  | `bridge/archai_bridge/deepen.py`、`packages/core/src/schemas/deepen.ts`、`deepen-adapter.ts` | bridge 形态 / 契约形态               | **部分实现**：两端都有，适配器未接线           |
| 3   | 导出 JSON      | `archai_deepen`、`scripts/deepen-export.mjs`、`scripts/deepen-schema-export.mjs`             | JSON 文本 / 规范化文件 / JSON Schema | **部分实现**：无通用 `.deepen.json` 落盘       |
| 4   | SketchUp 侧读  | 无                                                                                           | —                                    | **未实现**：只有调研文档                       |
| 5   | SketchUp 建模  | 无                                                                                           | —                                    | **未实现**                                     |
| 6   | 回校           | `bridge/archai_bridge/verify.py`、`archai_verify`、`bridge/selfcheck.py`                     | IFC / DXF 判定表                     | **部分实现**：只有 IFC/DXF 分支，没有 SketchUp |

## 1. massing 算体块（已实现）

`source.load_project(project_id)` 是整条链路的唯一取数口：

- 从 SQLite 读 `projects`、最新一份非空 `zonings`、最新一份非空 `massings`。
- 有 `massings.blocks` 就用存下来的体块；没有就从分区派生。
- 把 `{zoning, blocks, brief}` 通过 stdin 喂给 Node one-shot（`source.py` 的 `NODE_ONESHOT`），调用 `@archai/core` 的 `deriveBlocks` / `normalizeBlocks` / `floorsOf` / `footprintOf` / `gfaOf` / `deriveLevels`。
- Python 侧不重算尺寸、层高、层数，只读库和转发。这条纪律写在 `source.py` 文件头。

返回的 `geo` 结构：

| 字段       | 内容                                                                                                                                                                                           | 单位   |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `project`  | `{id, name}`                                                                                                                                                                                   | —      |
| `source`   | `{zoningId, massingId, geometry}`；`geometry` 为 `massing.blocks` 或 `derived-from-zoning`                                                                                                     | —      |
| `site`     | `{width, depth, area}`                                                                                                                                                                         | m / m² |
| `blocks[]` | 体块字段 `mW` / `mD` / `ox` / `oy` / `layers` / `floorH` / `heights` / `baseElev` / `insets` / `slabThickness`，外加逐层 `floors[]`（`index / height / bottom / top / width / depth / x / y`） | m      |
| `levels[]` | `{id, name, elevation}`，有存盘标高就用存盘，否则由 `deriveLevels` 生成                                                                                                                        | m      |

这一层是整条链路里唯一允许算几何的地方。后面的 deepen 投影、导出、回校都只做单位换算、容器映射和比对，不重新推导尺寸。

## 2. deepen schema（部分实现：两种形态，未接线）

`archai-deepen/1` 在仓库里有两种物理形态，字段形状不同：

### 2.1 契约形态（TS）

`packages/core/src/schemas/deepen.ts` 的 `DeepenInstructionSchema`：

- 顶层：`version`（字面量 `archai-deepen/1`）、`projectId`、`units`（`mm` / `m`）、`datum`、`tolerance`、`blocks`。
- `datum`：`level` 固定 `±0.000`，`elevation` 为有限数并在 ±100000 内。
- `tolerance`：`areaPct` / `heightPct` / `coveragePct` 固定 `5`，`elevationMm` 固定 `50`，模型无权放宽。
- `blocks[]` → `floors[]` → `components[]`：体块只报 `id` / `name`，楼层只报 `level` / `heightMm`，构件只报 `id` / `type` / `qty`。

契约里**没有任何宽度、深度、原点、构件标高字段**。这是 ADR-0010 的决定：深化指令是语义模型的派生视图，几何仍由 massing 算。`docs/schemas/archai-deepen-1.json` 是它的 draft-07 JSON Schema 导出物，`additionalProperties: false`；`datum.elevation` 的区间由 zod `.refine()` 校验，JSON Schema 表达不了，文件里有 `$comment` 说明。

### 2.2 bridge 形态（Python）

`bridge/archai_bridge/deepen.py` 的 `project(geo)`：

- 顶层：`schema`、`units{length, area, angle, upAxis}`、`provenance`、`project`、`source`、`site`、`levels[]`、`components[]`、`summary`、`steps[]`。
- `levels[]`：按构件实际标高求并集；能对上 archai 原 Level 就沿用 id，对不上按 `F1`、`F2` 补。
- `components[]`：每个体块一条 `mass`，每层一条 `slab`；带 `width` / `depth` / `thickness` 或 `heightZ` / `origin` / `elevation` / `source`。
- 长度全部由米转成整数毫米，Z 轴向上；id 稳定为 `<blockId>.mass`、`<blockId>.slab.<index>`。

这份产物**带几何**，也是 `archai_export` 和 `verify.py` 实际吃的输入。

### 2.3 适配器

`packages/core/src/schemas/deepen-adapter.ts` 的 `fromPythonShape` 把 bridge 形态转成契约形态：

- `blocks` 按 `components[].source.blockId` 分组；块名取该块 `mass` 构件的 `name`。
- `floors` 按 `levels[].elevation` 升序；层高由相邻楼面标高差派生，顶层用 `mass.heightZ` 封顶。
- 构件按 `levelId` 归层，`qty` 恒为 `1`，几何字段（宽、深、高、原点、构件标高）全部丢弃。
- `datum` / `tolerance` / `version` 由适配器补常量；缺 `schema`、`project.id`、`units.length`、`levels`、`components`、`levelId`、`source.blockId` 或 mass 的 `name` / `heightZ` 时抛中文错误，不静默补默认值。

已有单测覆盖典型转换、缺 `levels` 抛错、空 `components`、输出能过 `DeepenInstructionSchema`。

### 2.4 这一段的缺口

- 两种形态共用同一个版本字符串 `archai-deepen/1`，但顶层六个必填字段没有一个做到键名和类型同时对齐；唯一同值的是 `version` ↔ `schema`（键名仍不同）。直接对接会失败：`deepen-export.mjs` 吃 bridge 形态会报 6 处缺字段（实测见第 7 节）。
- `deepen-adapter.ts` 只被单测直接 import，`packages/core/src/index.ts` 只 re-export 了 `deepen.js`，包入口拿不到适配器；也没有 CLI 包装它。所以今天没有“项目 → 契约 JSON”的一条命令。
- 契约形态按设计不含几何。下游若只拿到契约 JSON，位置和尺寸不可恢复，必须另取 massing 几何；这条取数路径目前没有实现。

## 3. 导出 JSON（部分实现）

| 出口        | 入口                                                      | 产物                                                           | 状态                                     |
| ----------- | --------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------- |
| JSON Schema | `scripts/deepen-schema-export.mjs`                        | `docs/schemas/archai-deepen-1.json`                            | 已实现；`--check` 可当漂移闸门           |
| 指令文本    | MCP 工具 `archai_deepen(project_id, with_markdown=False)` | JSON 字符串（返回给调用方，不落盘）                            | 已实现                                   |
| 规范化      | `scripts/deepen-export.mjs <file.json> [--check]`         | 键序稳定的 JSON；`--check` 只校验                              | 已实现，但只吃契约形态                   |
| 文件落盘    | `archai_export` / `grasshopper.write_package`             | `archai_export` 额外写 `.deepen.md`；`.deepen.json` 只在 Grasshopper 包里 | 部分实现；没有通用的 `.deepen.json` 写盘 |

今天要得到一份**契约形态**的 JSON 文件，只能自己串三步：

```ts
const bridge = JSON.parse(await readFile('deepen.json', 'utf8')); // archai_deepen 的默认输出
const instruction = fromPythonShape(bridge); // 深层路径导入适配器
await writeFile('deepen-instruction.json', JSON.stringify(instruction, null, 2));
```

然后再跑 `node scripts/deepen-export.mjs deepen-instruction.json --check`。`deepen-export` 会把未声明的额外字段静默丢掉，所以它的 stdout 才是权威副本；但把必填字段名拼错会因缺字段而报错，不是“悄悄消失”。

## 4. SketchUp 侧读（未实现）

仓库里没有任何 SketchUp 可执行代码：没有 `.rb` 扩展、没有扩展加载器、没有 job/result 协议。唯一相关文件是调研 `docs/research/2026-11-17-sketchup-api.md`，该文档自己注明“本机无 SketchUp，所有结论来自官方文档与第三方源码，没有一条是本地实测”。

调研里与实现直接相关的结论：

- **单位**：SketchUp Ruby API 的长度恒为英寸；archai 的毫米要 `to_l` 或乘 `39.3700787`，读回用 `to_m`。
- **建组**：`Entities` 没有 `add_component`；组件定义走 `definitions.add` + `add_instance`，组走 `add_group` 建空组再 `group.entities.add_face`。
- **属性**：用 `set_attribute` 把 `componentId`、`kind`、`block_id`、`level`、`elev` 写进属性字典；回校要靠这些字段认构件。
- **读回**：递归遍历 `entities`，用 `definition.bounds` 取局部宽/深/高；注意 `Geom::BoundingBox#width` 是 X、`#height` 是 Y、`#depth` 是 Z，建筑语义的“高”不能直接读 `height`。构件原点建议定在底面，否则底面标高要靠矩阵推。
- **`model.bounds` 不能当覆盖率分母**：它包含隐藏对象和游离几何；分母要用 archai 自己算的楼层轮廓/场地面积，SketchUp 包围盒只做健康检查。
- **主线程**：所有 SketchUp API 调用必须在主线程；常驻收指令用 `TCPServer` + `UI.start_timer` 轮询，或更简单的共享目录 `*.job.json` 轮询（每 0.5 s），不要做 eval 型接口。
- **版本**：调研建议只支持 SketchUp 2024+（Ruby 3.2）；SketchUp Pro 才能导出 IFC/DXF，Web 与 iPad 不支持扩展。

实现前必须先定的输入口径，仓库里还没有定：

- 读端吃**契约形态**：只有“哪个体块、哪一层、几个什么构件”，没有坐标和尺寸；必须另接一条 massing 几何通道，否则构件只能落在默认原点、用默认尺寸。
- 读端吃**bridge 形态**：有完整几何，但是 `levels[] + 平铺 components[]`，要自己处理毫米、Z-up、`source.blockId` 和 `levelId` 外键。

“落地”包含读 JSON、建几何、写属性三步，目前三步都没有代码。现有 DXF/IFC/3dm 出口是给 CAD / Revit / Rhino 的几何载体，不解决 SketchUp 读深化指令的问题。

## 5. 回校（部分实现：IFC / DXF 有，SketchUp 没有）

| 分支     | 入口                        | 读什么                                                                   | 判定                                                                      | 状态                                 |
| -------- | --------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ------------------------------------ |
| IFC      | `verify.py` 的 `verify_ifc` | `ifcopenshell` 读世界坐标包围盒，按 `Pset_Archai.componentId` 逐构件匹配 | 尺寸/标高绝对容差 50 mm；缺失、多出、超差计入“需重画”，任一行 fail 或比例 > 30% 判 fail | 已实现，针对 bridge 产出的 IFC       |
| DXF      | `verify.py` 的 `verify_dxf` | `ezdxf` 读 `LWPOLYLINE`                                                  | 构件数、轮廓、闭合、z=0、顶点数、图层、范围、audit 共九行聚合校验         | 已实现；2D 平面无 id，不做逐构件匹配 |
| SketchUp | 无                          | —                                                                        | —                                                                         | 未实现                               |

入口与调用：

- MCP 工具 `archai_verify(project_id, fmt='ifc'|'dxf', stem='')` 从 `outbox/export/<stem>.<fmt>` 读回，文件不存在时返回“先跑 archai_export”。
- `bridge/selfcheck.py` 是唯一的端到端闸门：`load_project` → `deepen.project` → 导出 DXF/IFC/3dm → `verify_ifc` + `verify_dxf`，有 fail 就非零退出。
- 回校结果只以 Markdown + JSON 返回，不落盘、不进 SQLite；ADR-0010 明确深化产物不入库，报告要自己关联轮次。

这一段的缺口：

- 没有 SketchUp 读回分支，也没有 `verify_sketchup`。`verify_ifc` 依赖 `Pset_Archai.componentId`；没有证据表明 SketchUp 原生 IFC 导出会保留这个属性。插件不在建构件时写属性、导出时再映射，`verify_ifc` 就认不出构件，所以“SketchUp 导出 IFC 再跑 verify_ifc”不是现成捷径。
- `verify_ifc` 文件头写了“命名、属性缺失只警告”，但代码目前只检查 `componentId` 与几何；没有 `componentId` 时回退到 `element.Name` 或 `#id`，没有独立的命名/属性完整性检查。
- 另一条 `POST /api/v1/backcheck` 是**人工判据对照**（`backcheckRows`，5% 或 50 mm），不是模型读回；core 与 controller 已实现，前端表单/表格按 `docs/backcheck-e2e.md` 仍未实现。两条回校不要混用。

## 6. 今天能跑的最短路径

以下命令都要在 Node ≥ 22.18 下执行。本机默认 PATH 的 `node` 是 v20.20.2，直接跑前三条会失败；本次用 `/opt/homebrew/bin/node`（v26.12.1），或先把 PATH 前置到它。

```bash
# 1. 契约文件校验；Node 需 >= 22.18
node scripts/deepen-export.mjs tests/fixtures/deepen-sample.json --check

# 2. JSON Schema 漂移闸门
node scripts/deepen-schema-export.mjs --check

# 3. 深化相关单测（3 个文件 / 9 条）
npx vitest run tests/unit/deepen-export.test.ts tests/unit/deepen-adapter.test.ts tests/unit/deepen-roundtrip.test.ts

# 4. bridge 全链路；需要 bridge 依赖、SQLite 里存在项目 3
PYTHONPATH=bridge .venv/bin/python -m bridge.selfcheck 3
```

前三条本次已实跑，输出见第 7 节；第 4 条依赖 Python 环境和本机数据库，本次未复跑。

## 7. 验证记录（2026-12-06）

本机默认 PATH 的 `node` 是 v20.20.2，低于脚本要求的 22.18，会按预期报“加载 schema 失败”并退出 2。以下用 `/opt/homebrew/bin/node`（v26.12.1）执行。

```text
$ /opt/homebrew/bin/node scripts/deepen-export.mjs tests/fixtures/deepen-sample.json --check
✓ tests/fixtures/deepen-sample.json 通过（2 个体块 / 4 层）
exit=0

$ /opt/homebrew/bin/node scripts/deepen-schema-export.mjs --check
✓ JSON Schema 与 deepen.ts 一致

$ /opt/homebrew/bin/node node_modules/vitest/vitest.mjs run \
    tests/unit/deepen-export.test.ts tests/unit/deepen-adapter.test.ts tests/unit/deepen-roundtrip.test.ts

 ✓ tests/unit/deepen-roundtrip.test.ts (3 tests)
 ✓ tests/unit/deepen-adapter.test.ts (4 tests)
 ✓ tests/unit/deepen-export.test.ts (2 tests)

 Test Files  3 passed (3)
      Tests  9 passed (9)
```

契约 CLI 拒收 bridge 形态的实测（说明第 2.4 节的断点）：

```text
$ /opt/homebrew/bin/node scripts/deepen-export.mjs /tmp/bridge-shape.json --check
deepen-export: /tmp/bridge-shape.json 不符合 archai-deepen/1（6 处）：
  version: Invalid input: expected "archai-deepen/1"
  projectId: Invalid input: expected string, received undefined
  units: Invalid option: expected one of "mm"|"m"
  datum: Invalid input: expected object, received undefined
  tolerance: Invalid input: expected object, received undefined
  blocks: Invalid input: expected array, received undefined
exit=1
```

## 8. 缺口清单（按链路顺序）

1. **统一出口**：`fromPythonShape` 没有 CLI / 生产入口，今天没有“项目 → 契约 JSON”的一条命令。
2. **通用落盘**：`archai_export` 的 JSON 侧只写 `.deepen.md`；`.deepen.json` 只在 Grasshopper 包里，不是通用产物。
3. **SketchUp 读端**：没有 `.rb`、没有 job 协议、没有属性写入；读端输入口径（契约形态还是 bridge 形态）也没定。
4. **SketchUp 回校**：`verify.py` 只有 IFC/DXF；IFC 分支依赖 `Pset_Archai.componentId`，SketchUp 原生导出不保证带。
5. **报告留存**：回校结果只返回，不落盘、不入库，没有自动按轮次追溯“这一版发出去的是什么、读回了什么”的机制。

相关文档：`docs/deepen-parity.md`（逐字段对账）、`docs/deepen-adapter.md`（适配器映射与丢弃）、`docs/deepen-cli.md`（两个 CLI）、`docs/adapter-usage.md`（调用位置）、`docs/research/2026-11-17-sketchup-api.md`（SketchUp 调研）、`docs/backcheck-e2e.md`（人工判据回校现状）、`docs/adr/0010-deepen-schema-projection.md`（设计决定）。
