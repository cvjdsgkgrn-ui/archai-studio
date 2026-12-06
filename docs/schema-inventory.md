# Schema 清单

`packages/core/src/schemas/*.ts`，共 13 个文件。职责一句话取自各文件头注释。

| # | 文件 | 职责 |
|---|---|---|
| 1 | `agent.ts` | Agent 域：能力档位是结构性约束，不是提示词约定。 |
| 2 | `case.ts` | 案例域：抓取或手录的参考项目，含正文、图片与两维分类。 |
| 3 | `common.ts` | 通用基础类型与校验规则：所有域共用，改一处全站生效。 |
| 4 | `deepen-adapter.ts` | 深化指令桥接适配：把 `bridge/archai_bridge/deepen.py` 的产物投影成本项目契约。 |
| 5 | `deepen-check.ts` | 深化指令的引用完整性校核：构件 id 必须在整条指令内唯一。 |
| 6 | `deepen-roundtrip.ts` | 深化指令的稳定序列化：按 schema 校验收紧后以确定键序重新输出，用于逐字节比对。 |
| 7 | `deepen.ts` | 深化指令域：交给外部建模软件（SketchUp / Rhino / Revit）的执行契约。 |
| 8 | `enums.ts` | 各域枚举：全应用唯一来源，前端、后端、Agent 工具参数共用。 |
| 9 | `massing.ts` | 体块域：分区抬起成立的米制灰盒。 |
| 10 | `project.ts` | 项目域：项目是全部产物的根。 |
| 11 | `records.ts` | 思维链、素材、备忘录、附件：四个跟随项目的小域。 |
| 12 | `style.ts` | 风格域：六维语义打分，分数只是提示不是结论。 |
| 13 | `zoning.ts` | 分区域：分区是「0–100 归一化矩形 + 真实基地换算」的产物。 |
