# 0012 bridge：Python + MCP 承接深化出口，几何真源留在 Node

- **状态**：提议（2026-11-28，承接 ADR-0010 与地图 #35）
- **背景**：ADR-0010 定下了「深化 schema 是现有语义模型的派生视图」，#45 / #46 / #47 三张规格把指令形态、阶段接缝、回校口径写完了，但一行实现都没有。要落地就得回答一个工程问题：**导出与回校的代码写在哪、用什么写。**

  三个候选都不干净：(a) 全写进 Node 主仓——DXF 手写没问题，但 IFC 读回要 IfcOpenShell、`.3dm` 要 rhino3dm，两者都是 pip 包，一进主仓就破了「零第三方依赖」；(b) 全写 Python——几何要重算，就和 `massing.mjs` 变成两套算法；(c) 只在 Windows 侧写——本机 Mac 连验证都做不了，等于把判断权交出去。

## 决定

**Python + MCP 放在 `bridge/`，几何与语义仍由 Node 算。** 三条边界：

1. **几何只算一次。** `massing.mjs` 的 `deriveBlocks` / `normalizeBlocks` / `footprintOf` / `floorsOf` / `gfaOf` 是唯一实现。bridge 起一个 Node 一次性进程（`--input-type=module -e`），把分区或体块喂进去，拿回**已展开的逐层轮廓与累计标高**。Python 只做「米 → 毫米」「Y-up → Z-up」「改名字」，不做任何尺寸推导。
2. **依赖只进 `bridge/requirements.txt`。** `ifcopenshell` / `ezdxf` / `rhino3dm` / `mcp` 钉死版本，主仓 `package.json` 一个都不加；没装这些依赖的机器 `npm test` 照常 163/163。
3. **接口是 MCP 的四个工具**，不是另一套 HTTP API：`archai_projects` / `archai_deepen` / `archai_export` / `archai_verify`。Agent 直接读库、出指令、导三件、读回校验，人在旁边看判定表。

## 后果

- 好处：几何与屏幕所见永远一致（同一次 Node 调用）；回校能逐构件对（`componentId` 写进 IFC Pset 与 `.3dm` UserString）；DXF 完全没有第三方依赖也照样出。
- 代价：多一次 Node 进程启动（约 60 ms），且**必须能找得到 node**。MCP 客户端常以精简 env 启动，PATH 里没有 `~/.local/bin`，所以 `source.py` 里加了 `ARCHAI_NODE` 与四处已知落点的兜底——这一条是在真实 stdio 握手时踩出来的，不是预防性设计。
- 边界要说清：**bridge 不驱动任何建模软件。** SketchUp 没有无头模式、本机没有 Rhino / AutoCAD / Revit，所以「读回」这一步在 IFC 与 DXF 上是机器验的，在 `.3dm` 上只能同源自校 + 人开 Rhino 复验。Revit 打开会不会丢属性仍然**未取得**，不能靠推断结票。
- 回校只做本机能确定的部分：#47 的六项判据里，分区面积与覆盖率需要读回的分区边界，而 DXF / IFC 里没有那层语义，所以当前只实现「构件数 + 逐构件尺寸/标高 + 需重画比例」。缺的项如实缺着，不拿别的东西顶。

## 不做

- 不在 bridge 里重写 `footprintOf` / `floorsOf`。曾经在 Python 侧写过一份，第二次改退台时两边就分叉了；现已删掉，改成 Node 出展开结果。
- 不把深化指令或回校报告写进 SQLite：与 ADR-0010 一致，点一次现算一次。
- 不做 Windows worker、不做队列、不做端口服务：那是地图 #35 里 #42 / #43 / #44 三张票的范围，本 ADR 只管 Mac 这一侧。
