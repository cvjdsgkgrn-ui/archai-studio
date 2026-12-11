# archai 当前最该补的五件事

- 依据：`docs/` 下现有文档 + 2026-12-06 的 `gh issue list`（open：#35、#41–#47）。
- 排序：按依赖链，不按工作量。第 1 件是深化产物侧的共同前提；第 2–4 件可在第 1 件之后并行；第 5 件要等第 2–4 件的产出才能校准。
- 边界：本文只列缺口与依赖，不重新设计字段；契约以 #45 / #46 / #47 的正文为准。

| #   | 要补的                              | 对应票   | 当前状态                | 前置                              |
| --- | ----------------------------------- | -------- | ----------------------- | --------------------------------- |
| 1   | 统一 `archai-deepen/1` 与生产出口   | #45      | ready-for-agent，无阻塞 | —                                 |
| 2   | 第九阶段「深化」与三态              | #46      | ready-for-agent         | #45                               |
| 3   | SketchUp 执行端 + Windows 通道/环境 | #42、#43 | grilling / task         | #43 需 Windows 侧 DSH；#42 无阻塞 |
| 4   | 回校六项判据与 SketchUp 读回        | #47      | ready-for-agent         | #45                               |
| 5   | 转人工触发/留痕 + 第一轮实测        | #41、#44 | grilling / task         | #41 无阻塞；#44 等 #42/#43        |

## 1. 统一 `archai-deepen/1`：先消掉四份描述的冲突，再给一条生产出口

**是什么**

同一个版本号下现在有四份描述：

- **ADR-0010**：带 `width` / `depth` / `heightZ` / `elevation`，长度用毫米、Z-up、稳定 id，落在 `model/deepen.json`。
- **TS 契约** `DeepenInstructionSchema`：`version` / `projectId` / `units`（标量）/ `datum` / `tolerance` / `blocks → floors → components`；构件只有 `id` / `type` / `qty`，没有几何。
- **bridge** `deepen.py` 的 `project()`：带几何，但顶层是 `schema` / `levels[] + components[]`，另有 `site` / `summary` / `steps` 等 9 个 TS 没有的键。
- **#45 规格**：带几何的 `components[]`（`origin` / `width` / `depth` / `heightZ` / `elevation` / `expectations`）+ `levels[]` + `steps`，并明确「schema 是 components / properties / levels 的投影，不是第二套模型」。

要补的是：按 #45 冻结一份主 schema，写一个纯函数投影模块，给出一条「项目 → deepen.json」的生产出口；bridge 与 TS 都从同一份语义模型派生。

其中一处文档冲突必须先消掉：`docs/deepen-flow.md` §2.1 说「契约里没有任何宽度、深度、原点、构件标高字段。这是 ADR-0010 的决定」，但 ADR-0010 的后果段明确列了 `width` / `depth` / `heightZ` / `elevation`。这两句不对齐，实现者会按不同文档做出第三套。

**为什么重要**

- **两端今天不能直接对接。** 把 bridge 输出直接喂 TS 校验器会报 6 处必填字段缺失（`deepen-flow.md` §2.4 有实测）；反过来，Python 的 `render_markdown()` 读 TS 产物会因缺 `levels` / `components` / `schema` / `summary` / `units.length` 直接 `KeyError`（`deepen-parity.md` §7）。
- **它是深化、导出、回校三件事的共同输入。** #46 的预览与成果包、#47 的冻结指令快照，都要吃同一份对象；不统一，两处会各自造格式，回校的期望值来源随之分裂。
- **今天没有可交付的单一出口。** `fromPythonShape` 只被单测直接 import，`packages/core` 包入口没有它；`.deepen.json` 只在 Grasshopper 包里，不是成果包的通用产物。要得到一份契约 JSON，只能手串「`archai_deepen` → `fromPythonShape` → 写文件」三步。
- **「带几何」与「不带几何」两个版本各缺一半。** 契约形态按设计不含几何，读端只能把构件落在默认原点、默认尺寸；bridge 形态带几何，却没有生产出口。两个问题必须一起解。

**依赖谁**

- **上游**：#45（本件的规格与实现票，当前无阻塞）定主 schema、字段、稳定 id、单位与轴序；现有落点是 `bridge/archai_bridge/deepen.py`、`packages/core/src/schemas/deepen-adapter.ts` 的 `fromPythonShape`、`package.mjs` 的 `buildPackageZip`。
- **下游**：#46（第九阶段预览、成果包清单）、#47（回校期望值与冻结快照）、#44（实测输入）。
- **文档回写**：实现后要把 ADR-0010 与 `docs/deepen-flow.md` 的表述对齐；本次只指出，不改设计。

**依据**

- `docs/deepen-flow.md` §2.4、§3、§8.1–8.2
- `docs/deepen-parity.md` 结论段；`docs/schemas/README.md` §7
- `docs/adr/0010-deepen-schema-projection.md`；issue #45

## 2. 第九阶段「深化」与三态：让入口存在，让「卡住」可见

**是什么**

现在阶段定义只有八项，深化只能从成果包或脚本里拿。要补的是 #46 的第九阶段：

- `key = deepen`、序号 9、一条路由、一个页面；页面里有生成/刷新预览、指令摘要、作业单 Markdown 下载、离线提示条。
- 成果包清单增加 `model/deepen.json` 与 `model/deepen.md`；没做体块时按现有规则点名缺件。
- 旧项目按事实显示为 `7 / 9`，不特殊处理。
- 阶段完成判定从布尔升成 `done` / `pending` / `needs-human` 三态；`done` 只进分子，`needs-human` 占位但不得分，分母始终是阶段总数。

第九阶段的 `done` 判据是「有体块，且能投影出至少一个构件」，不是「建对了」；后者要等 #47 的回校报告。这个弱点 #46 自己写进了正文。

**为什么重要**

- **没有第九阶段，用户在界面上走不到深化。** 深化的 JSON / Markdown 现在只是成果包里的文件或脚本输出，不是产品步骤。
- **两态会把「还没到」和「到了但过不去」显示成同一个空勾。** 三态是「AI 先做、人兜底」在界面上可读的前提；否则用户看不出哪一步在等自己。
- **N/M 现在只是契约，不是界面事实。** `docs/stage-status.md` 明确说 `countCompleted` 只有单测引用、还没有生产消费者；接进度展示时要按 `done` 只数完成态的规则接，不要另算一套。
- **「已完成」不能冒充「已建对」。** 第九阶段的 `done` 只证明「生成过」；强判据（回校通过才算完成）要等 #47。规格里必须保留这句，否则下游会把生成物当验收结果。
- **`needs-human` 目前是「装了但点不亮的开关」。** #46 只留入口，触发规则归 #41；交付后它触发不了是有意取舍，不是 bug。谁把它当 bug 修掉，谁就绕过了「人兜底」的判定。

**依赖谁**

- **上游**：#45 的投影模块（预览与成果包都要用它）；现有阶段单一来源、`stageDone`、前端路由与 `StageNav`；测试与走查里硬写的「8 个阶段」要改成从阶段定义派生。
- **下游**：#47（回校判定接入 `needs-human`）、#41（触发规则）、#44（实测走这条页面）。
- **兼容**：旧项目显示 `7 / 9`；不补「不需要深化」这种假设状态。

**依据**

- `docs/stage-status.md`（三态、`countCompleted`、`done` 必须在数组首位）
- issue #46（阶段身份、三态模型、接口、成果包、旧项目兼容）
- `README.md` 的「八个阶段」；`docs/deepen-flow.md` §4–5

## 3. SketchUp 执行端与 Windows 通道：从「一份指令」到「真的建出来」

**是什么**

仓库里没有任何 SketchUp 可执行代码：没有 `.rb` 扩展、没有扩展加载器、没有 job/result 协议、没有建构件时写 `componentId` / `kind` / `block_id` / `level` / `elev` 属性；读端吃契约形态还是 bridge 形态也没定。Windows 侧没有 worker，没有队列、幂等、超时、崩溃恢复、鉴权，`#43` 的软件与网络事实也还没测。

要补的是两半：

- **SU 读端**：读深化指令 → 建几何 → 写属性；输入口径先定（契约形态只有语义，必须另接 massing 几何通道；bridge 形态有完整几何但要自己处理毫米、Z-up、`source.blockId`、`levelId`）。
- **Windows worker**：只监听 WG 地址 + 令牌，按 JSON 确定性执行，不在 worker 里调 LLM；队列、幂等、超时、崩溃恢复、鉴权都要定。

**为什么重要**

- **深化指令今天只是一份文件。** 「AI 先做」要求它能真的驱动建模软件，并在建完后读回；没有执行端，第九阶段就只是导出。
- **SketchUp 没有无头模式**（Trimble 原话），`WEBrick` 自 Ruby 3.0 已移出标准库（SU2024 是 Ruby 3.2.2），所有 API 调用必须在主线程。首期只能「文件投递 + `UI.start_timer` 轮询」，且要有一台开着 SU、有人登录的 Windows 机器。夜间批处理是否可行，取决于锁屏时 `-RubyStartup` 是否执行（#43 待测）。
- **SU 读回有三个必踩的坑**：`BoundingBox#width = X`、`#height = Y`、`#depth = Z`，建筑语义的「高」是 Z；单位恒为英寸；`model.bounds` 含隐藏对象与游离线，不能当覆盖率分母。这三条直接决定读回数据的形状。
- **通道不能直接走现有 `safeFetch`。** 现有 SSRF 守卫（`net-guard` / legacy `net.mjs`）把 `10.0.0.0/8` 判为内网直接拦，而 WG 网段是 `10.10.0.0/24`；桥接要单独一个只认 WG 地址 + 令牌的受限客户端，且不得放宽现有 SSRF 名单。
- **三条执行路径的失败模式不同**：纯 Node 写 DXF/IFC、调 SketchUp、调 Python 写 `.3dm`（`rhino3dm` 钉 `==8.35.0`）。#44 要求分别记耗时与失败率，不能平均成一个数。

**依赖谁**

- **上游 #43**（Windows 环境事实）：SU / CAD / Revit / Rhino 版本与许可、Ruby、Python、WG 固定 IP、`8xxx–9xxx` 端口占用、`mcp-sketchup` / `mcp-autocad` 能否恢复。必须由 Windows 侧 DSH 执行，Mac 查不到；#35 已记录 relay 请求尚无回复。
- **上游 #42**（worker 边界与通道）：进程、队列、幂等、超时、崩溃恢复、鉴权，以及绕开 SSRF 名单的那条窄客户端。#42 的阻塞票 #38 已关闭，当前可做。
- **输入**：#45 的 payload；#36 的研究结论已定「无无头、文件投递 + timer」；#37 已定 DXF/IFC/.3dm 的零依赖边界。
- **下游**：#44（实测三条路径）、#47（SketchUp 读回分支）。

**依据**

- `docs/deepen-flow.md` §4–5；`docs/research/2026-11-17-sketchup-api.md`
- issue #35 的「Decisions so far」与「本机环境事实」
- issue #42、#43、#44

## 4. 回校六项判据与 SketchUp 读回：让「建得对不对」有数字

**是什么**

#47 定义了六项判据：分区面积、层高、楼面标高、构件数与类型分布、覆盖率、需重画比例。面积 / 覆盖率 / 层高用 5% 相对误差，标高用 ±50 mm 绝对容差，需重画比例 >30% 判失败；报告两列并排（冻结指令快照 vs 当前分区），任一不过即失败；阈值放设置页，报告头部写本次阈值快照。

当前代码只有：

- `verify.py` 的 `verify_ifc` / `verify_dxf`，没有 `verify_sketchup`。`verify_ifc` 依赖 `Pset_Archai.componentId`，而 SketchUp 原生 IFC 导出不保证保留这个属性。
- `POST /api/v1/backcheck` 是人工填判据的容差判定（`pct` 5% / `abs` 50 mm，只有 `ok` / `fail`），不是模型读回；`BackcheckView.tsx` 的表单与表格未实现；`scripts/smoke-backcheck.mjs` 还漏了 `/api/v1`，实测 404。
- 报告只返回、不落盘、不进 SQLite（#47 明确）。代价是无法按轮次自动追溯「这一版发出去什么、读回什么」；这是已记录的取舍，不是实现遗漏。

**为什么重要**

- **没有六项判据，第九阶段的 `done` 只能证明「生成过」，不能证明「建对了」。** #46 自己把这个弱点写进了规格。
- **没有 SketchUp 读回分支，主线执行目标就没有验收。** 现有回校只在 IFC/DXF 上做；SketchUp 是主线，却只能靠「导出 IFC 再跑 verify_ifc」碰运气，而这条路径依赖插件写进去的 `componentId`。
- **没有前端，用户只能 curl。** `BackcheckView.tsx` 不存在，`scripts/smoke-backcheck.mjs` 的 404 还会让第一次接入的人以为接口不存在。
- **阈值可改会带来「同一模型不同设置判定不同」的确定性缺口。** #47 的补偿是把阈值快照写进报告头部；这条必须和阈值设置一起实现，不能只做一半。
- **六项不是五项。** 第六项「需重画比例」是从逐构件比对聚合出来的；报告与文档要说明这个拆分，避免和地图原文的「五项硬指标」打架。

**依赖谁**

- **上游 #47**（六项判据、匹配键、两列并排、阈值分组、报告形态；当前 blocked by #45）；#45（冻结指令快照）；#42 / #43（读回数据从 Windows 传回）。
- **底座**：现有 `packages/core/src/geometry/tolerance.ts` 的 `withinPct` / `withinAbs` / `formatDelta`，`backcheckRows`，`BackcheckController`。
- **下游**：#41（总判定与需重画比例是转人工的输入）、#44（误差数字）。

**依据**

- `docs/backcheck-api.md`；`docs/backcheck-e2e.md`；`docs/tolerance.md`
- `docs/deepen-flow.md` §5、§8.4
- issue #47

## 5. 转人工触发、计时与留痕 + 第一轮实测：让「人兜底」真的能发生

**是什么**

#35 定了双阈值：时间——单构件/单块深化 > 15 分钟，或整轮 > 2 小时；质量——回校误差 > 5%（任一指标），或 > 30% 构件需重画；任一触发即转人工。

但下面这些还没定（#41）：

- 计时点：从「指令下发」到「读回完成」；中途失败重试算一轮还是两轮；排队等待算不算；用 Mac 下发时刻还是 Windows 执行时刻，两边时钟差怎么处理。
- 触发动作：只把阶段变「待人工」，还是同时生成一份人工作业单（把差异清单变成照着做的那几条）。
- 思维链条目写什么：触发原因、差异清单、模型文件路径，够不够人以后回看时明白为什么放弃自动。
- 待人工之后：人建完怎么回到「完成」——重新回校，还是人点一下「已人工完成」；后者会不会让「回校通过才算完成」名存实亡。
- 连续失败：同一项目连续两轮触发，要不要直接停掉自动深化、只给人作业单。

同时 #44 还没跑：没有真实项目的耗时与误差，15 分钟 / 2 小时和 5% / 30% 只是拍脑袋的数。`#44` 要求记两样因为研究结论才变重要的数字：SU 轮询间隔带来的固定延迟；三条执行路径（纯 Node DXF/IFC、SU、Python `.3dm`）各自的耗时与失败率。

**为什么重要**

- **「AI 先做、人兜底」是这张地图的产品前提。** 没有触发规则，`needs-human` 永远是 `pending` 的另一种写法，界面上的第三态是死开关。
- **没有计时点与留痕，事后无法回答「为什么这一轮放弃了自动」。** #35 要求转人工时写一条思维链条目（触发原因 + 差异清单）；#41 要把字段定到能落库。
- **没有 #44 的第一组数字，阈值可能两个方向都错。** 太松会让 AI 建到一半才炸；太紧会让本来能自动的轮次频繁转人工。
- **三条执行路径不能平均成一个数。** SU 轮询有固定延迟，DXF/IFC 是纯 Node，`.3dm` 要 Python；混在一起算，真正的瓶颈会被掩盖。

**依赖谁**

- **上游 #41**（触发与留痕的状态图 + 每步落库字段；blockedBy #40 已关闭，当前可做）。
- **上游 #47**（总判定与需重画比例）、#46（`needs-human` 的显示与完成口径）、#42（worker 时间戳 / 重试语义）。
- **上游 #44**（第一组实测；它又依赖 #42 / #43 / #45 / #46 / #47）。#44 当前被 #42 / #43 阻塞，其余前置 #37 / #39 / #40 已关闭。
- **下游**：无；它是这条链的收口，做完才能回答「值不值得让 AI 建」。

**依据**

- issue #35 的「已定口径」第 8–11 条
- issue #41、#44
- `docs/deepen-flow.md` §5 的「报告留存」缺口

## 附：已记录、但不进前五的两个交付缺口

- **1.3.0 还没有安装包。** `docs/release-1.3.0.md` 明确写「只出源码版，没有重新出安装包」，`docs/latest.json` 仍停在 1.1.2，否则 1.1.2 用户会收到「有新版本」提示、点进去却是 404；桌面版只验证了 `Electron 45 + ARCHAI_SMOKE=1` 启动，打包产物本身没验。它不阻塞深化链，但决定新版本能不能到达用户。
- **README 的技术栈描述与 1.3.0 不符。** README 仍写「零第三方依赖 / Node 原生 / `server/src/stages.mjs`」，而 1.3.0 已是 NestJS + React + Zod + Drizzle；测试计数 383 与当前一致，但路径与技术栈会让接手的人按旧结构找文件。
