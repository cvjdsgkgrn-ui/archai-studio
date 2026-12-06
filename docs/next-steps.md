# 下一步工单草案（gaps.md 前三条）

- 来源：`docs/gaps.md` 第 1–3 条；写于 2026-12-06。
- 顺序：W1 → W2 → W3。W1 是 W2 与 W3 的前置；W3 的真机建模验收依赖 #43 的 Windows 环境事实。
- 口径：契约字段以 #45 / #46 正文为准，本草案不改设计，只把「下一步」拆到文件与验收命令。
- 约束：不 commit / 不 push；不改数据库结构；不碰体块、分区、OBJ、DXF、IFC 的现有输出；任何命令必须自己退出。

## W1 统一 `archai-deepen/1` 与生产出口（#45）

**目标**：按 #45 的字段表冻结一份主 schema；用纯函数从 `blocks + levels` 投影出 `model/deepen.json` 与 `model/deepen.md`；成果包里能看到这两件，且两端不再各造一份。

**先校正三个过期事实**

- #45 正文写的 `package.mjs` / `buildPackageZip` 是旧 Node 服务；当前入口是 `packages/api/src/modules/package/package.service.ts` 的 `packageProject`，测试骨架是 `tests/api/package-e2e.test.ts`。不要新建 `package.mjs`。
- #45 写的「现有 161 项测试」是旧仓数字；2026-12-06 实测 `npm test` 是 59 个文件 / 395 项。
- `scripts/deepen-export.mjs` 需要 Node ≥ 22.18；本机 PATH 里的 `node` 是 20.20.2，验收统一加 `PATH="$HOME/.local/bin:$PATH"`（22.23.4）。

### W1-A 契约与投影

| 文件                                            | 动作                                                                                                                                                                                                                                                             |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/schemas/deepen.ts`           | 换成 #45 的主 schema：`schema` / `provenance` / `upAxis` / `units{length,area}` / `levels[]` / `components[]` / `steps`；`components` 只允许 `mass` 与 `slab`，长度为整数毫米，`origin` 是底面形心，稳定 id 为 `<blockId>.<type>[.<n>]`；不额外加 #45 没有的键。 |
| `packages/core/src` 下新建 `geometry/deepen.ts` | 纯函数 `projectDeepen(blocks, levels)`：标高走 `resolveBlockLevels`，轮廓走 `footprintOf(block, i)`，层高走 `floorsOf(block)`；不读 `baseElev`；同输入同输出。                                                                                                   |
| `tests/unit/deepen-projection.test.ts`（新建）  | 覆盖 #45 测试条目的 1–7：单位、id 形态、mass/slab 粒度、整数长度、两次逐字节一致、退台轮廓、`provenance: 'unverified'`。                                                                                                                                         |

**验收**

```bash
PATH="$HOME/.local/bin:$PATH" npx vitest run tests/unit/deepen-projection.test.ts
PATH="$HOME/.local/bin:$PATH" npm run typecheck
```

期望：两条都 exit 0。**W1-A 不要改 `package.service.ts` 或前端。**

### W1-B 包入口与校验器

| 文件                                          | 动作                                                                                                                                                                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/index.ts`                  | 导出 `projectDeepen` 与新的 `DeepenInstruction` 类型；`renderDeepenMarkdown` 等 W1-C 建好 `export/deepen-md.ts` 后再补一行导出，W1-B 不要引用还不存在的模块。                                                                         |
| `packages/core/src/schemas/deepen-adapter.ts` | **删除**（连同 `tests/unit/deepen-adapter.test.ts`）：新契约直接由 `projectDeepen` 生成，不再保留 bridge → 旧契约的第二套适配。若 bridge 侧还要转换，改成调 `packages/core/dist`，不要在这里复刻一套。                                |
| `scripts/deepen-export.mjs`                   | 只做 #45 校验，不引入 `projectDeepen`：Node 22 直吃 `.ts` 只能处理无内部 `.js` 导入的单文件，实测 `deepen-adapter.ts` 会 `ERR_MODULE_NOT_FOUND`；帮助文本与输出文案从「体块 / 层」改成「构件 / 层」；`--check` 退出码保持 0 / 1 / 2。 |
| `tests/fixtures/deepen-sample.json`           | 按 #45 形态重写：至少 1 个体块、1 个退台层、1 个 slab，保留为 CLI 与 W3 Ruby 测试共用的同一份夹具；同步改 `tests/unit/deepen-export.test.ts` 里的 `VALID` 常量。                                                                      |

**删模块的连带**：`docs/deepen-adapter.md` 与 `docs/adapter-usage.md` 里引用 `fromPythonShape` 的段落要同一单处理（改写成 `projectDeepen`，或删掉整篇），否则文档会指向不存在的模块。

**验收**

```bash
PATH="$HOME/.local/bin:$PATH" npx vitest run tests/unit/deepen-export.test.ts tests/unit/deepen-roundtrip.test.ts
PATH="$HOME/.local/bin:$PATH" node scripts/deepen-export.mjs tests/fixtures/deepen-sample.json --check
```

期望：CLI 输出 `✓ ... 通过（N 个构件 / M 层）` 且 exit 0。旧的 `tests/fixtures/deepen-sample.json` 是语义形态，必须先换成 #45 形态，否则这条 CLI 会按设计报错，不是回归。不要给 `deepen-export.mjs` 加 `--from-bridge`：它只吃单文件 TS，直吃 `projectDeepen` 会因内部 `.js` 导入失败。

### W1-C 进包与文档

| 文件                                                  | 动作                                                                                                                                                                                                                                                              |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src` 下新建 `export/deepen-md.ts`      | `renderDeepenMarkdown(instruction, projectName)`：只吃同一份对象，不另算数字；标题、单位、标高表、构件表、动作模板。                                                                                                                                              |
| `packages/core/src/index.ts`                          | 补一行 `export * from './export/deepen-md.js';`，让 W1-B 之后新加的作业单渲染器进入包入口。                                                                                                                                                                       |
| `packages/api/src/modules/package/package.service.ts` | `packageProject` 里调 `projectDeepen` + `renderDeepenMarkdown`；新增 `model/deepen.json`、`model/deepen.md` 与清单两行；没体块时把「深化指令」写进 `missing`；不写库。                                                                                            |
| `docs/deepen-flow.md`                                 | §2.1 删掉「契约里没有任何宽度…这是 ADR-0010 的决定」这句错误归因，改成「当前 TS 契约尚无几何字段；ADR-0010 后果段与 #45 要求有，二者由本单对齐」；§2.3 从「适配器 `fromPythonShape`」改成「`projectDeepen` 投影」；§2.4 / §3 的状态从「部分实现」改为「已实现」。 |
| `docs/schemas/archai-deepen-1.json`                   | 用 `node scripts/deepen-schema-export.mjs` 重新生成，不手改。                                                                                                                                                                                                     |

**验收**

```bash
PATH="$HOME/.local/bin:$PATH" npx vitest run tests/api/package-e2e.test.ts
PATH="$HOME/.local/bin:$PATH" node scripts/deepen-schema-export.mjs --check
PATH="$HOME/.local/bin:$PATH" npm run knip
PATH="$HOME/.local/bin:$PATH" npx prettier --check docs/deepen-flow.md docs/schemas/archai-deepen-1.json
```

期望：zip 测试断言 `model/deepen.json` 与 `model/deepen.md` 存在、清单有名字、无体块时 `missing` 点名；schema 闸门输出 `✓ JSON Schema 与 deepen.ts 一致`；`knip` 不报未使用导出。

**W1 不做**：DXF / `.3dm` / IFC 的新写出；`properties.json` 改版；OBJ 的米制 / Y-up 改动；数据库迁移；第九阶段与前端。

## W2 第九阶段「深化」与三态（#46）

**目标**：阶段条出现第 9 项；`done / pending / needs-human` 三态从后端贯通到导航；两条 `deepen` 接口与页面可用；旧项目显示 `7 / 9`。

**先校正两处旧前端事实**

- #46 的 `.stage-item.is-active .done` 是旧前端 CSS；当前是 `packages/web/src/components/StageNav.tsx` 的 Tailwind 分支。
- 当前 overview 的 `latest` 还是 `{ massing: null }`，不能照抄 #46 的「读 `latest.massing.blocks`」。要么在 repository 里查最新 massing 行，要么把 massing 服务接进 controller；二选一，但**不要用 `counts.massings_filled` 冒充投影**。

### W2-A 阶段定义与判定

| 文件                                                     | 动作                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/stages.ts`                            | 加第 9 项 `deepen`，index 9，label 深化；`done` 文案写「有体块，且能投影出至少一个构件」。                                                                                                                                                                                                          |
| `packages/core/src/stage/status.ts`                      | 补 `statusOf(complete: boolean): StageStatus`（只在这里写 `'done'` / `'pending'` 字面量）；`done` 保持数组首位。                                                                                                                                                                                    |
| `packages/api/src/modules/project/project.repository.ts` | `stageDone` 返回 `Record<string, StageStatus>`；加可选第三参 `deepenStatus?: StageStatus`；`deepen` 默认读最新 massing 的 `blocks` / `levels` 跑 `projectDeepen`，有构件才 `done`；其余八项布尔 → `statusOf`。同时加 `latestMassing(projectId)`，供判定与 W2-B 两条接口共用，避免三处各写一遍取数。 |

**顺序约束**：W2-A 与 W2-C 的 `StageNav` 必须同一提交。只改后端、不改 `StageNav`，`Boolean('pending')` 会把八个阶段全显示成完成；中间态不能上线。

**验收**

```bash
PATH="$HOME/.local/bin:$PATH" npx vitest run tests/unit/stages.test.ts tests/unit/stage-status.test.ts tests/api/project-repository.test.ts tests/api/meta.test.ts
```

测试要改三处：`8 → 9`、`true/false → done/pending`、补「无体块 → pending」「有体块 → done」「传 `needs-human` 只影响 deepen」。#46 的 2b 提醒：`Object.keys` 的循环断言会把第九项带进来，不能再用「所有 counts 设 1」让 deepen 变 done，必须补体块数据。

### W2-B 两条接口

| 文件                                                     | 动作                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/api/src/modules/project/project.controller.ts` | 加 `GET projects/:id/deepen` 与 `GET projects/:id/deepen.md`；直接用 `repo.latestMassing(id)` + `projectDeepen` / `renderDeepenMarkdown`，不新建 `@Injectable` service、不加 provider；md 走 `Content-Type: text/markdown; charset=utf-8` + RFC 5987 文件名（照 `package.controller.ts` 的 `attachment()` 写法）。 |
| `tests/api/deepen-e2e.test.ts`（新建）                   | 覆盖 #46 的 6–9：有体块返回指令与文本、重复调用一致、无体块不 500、md 的内容类型与下载头、接口与成果包内容一致。                                                                                                                                                                                                   |

**验收**

```bash
PATH="$HOME/.local/bin:$PATH" npx vitest run tests/api/deepen-e2e.test.ts
```

### W2-C 前端页面与三态

| 文件                                                     | 动作                                                                                                                                                                                                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/web/src` 下新建 `views/stages/DeepenStage.tsx` | 生成 / 刷新预览、指令摘要、作业单下载、离线提示条（「当前未经 AI 审视，指令完整可用」）；不是占位。                                                                                                                                                 |
| `packages/web/src/views/ProjectView.tsx`                 | `STAGE_VIEWS` 注册 `deepen: DeepenStage`。                                                                                                                                                                                                          |
| `packages/web/src/components/StageNav.tsx`               | props 从 `done: Record<string, boolean>` 改为 `statuses: Record<string, StageStatus>`；`done` 实心 ✓、`needs-human` 空心圈且激活时也显示、`pending` 留空；底部显示 `N / 9 步已有产物`，`N = countCompleted(statuses)`，`needs-human` 占位但不得分。 |

**验收**

```bash
PATH="$HOME/.local/bin:$PATH" npm run build
```

期望：exit 0；手动走查 `projects/1/deepen` 不出现「阶段还没有界面」。

### W2-D 文案与计数

- `README.md` 的 `## 八个阶段` 标题与走查段的「八阶段」改「九阶段」；`npm test` 的 383 项按当次实测更新（2026-12-06 基线是 395，W2 新增用例后会更大）。
- `docs/stage-status.md` 把「`countCompleted` 还没有生产消费者」改成「已由 overview / `StageNav` 消费」，并补第九阶段的 done 判据。
- 本仓当前没有 `docs/接手说明.md`；若你们的交付约定要求它存在，按同一计数新建，不要只在 README 改一处。

验收：`PATH="$HOME/.local/bin:$PATH" npx prettier --check README.md docs/stage-status.md`。

## W3 SketchUp 读取端 + 文件投递通道（#42 前置切片；#43 待测）

**目标**：先把「Mac 写 job → SketchUp timer 读 → 建几何 → 写 result」这条最短链路跑通。**不做端口、不做 eval、不做 Windows worker 队列**——研究结论（`docs/research/2026-11-17-sketchup-api.md` §3.5）明确建议先走共享目录；#43 的 Windows 环境事实没回来之前，worker 的鉴权与端口都是空谈。

### W3-A 纯规划层（Ruby，可在没有 SketchUp 的机器上测）

| 文件                                            | 动作                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bridge/sketchup/deepen_loader.rb`（新建）      | 读 #45 的 `archai-deepen/1`；校验 `schema` / `upAxis` / `units.length`；mm → inch 只在 planning 层转一次；`plan_component` 返回 `{origin, width, depth, heightZ}`，明确 width → X、depth → Y、heightZ → Z；属性 dict 写 `componentId` / `kind` / `block_id` / `level` / `elev`；不引用 `Sketchup` 常量。 |
| `bridge/sketchup/test_deepen_loader.rb`（新建） | 用 `tests/fixtures/deepen-sample.json` 断言：1000 mm = 39.3700787 in；mass 的 X / Y / Z 映射；slab 数量与层数一致；属性键齐全；错 schema 被拒。                                                                                                                                                          |

**验收**

```bash
ruby -c bridge/sketchup/deepen_loader.rb
ruby bridge/sketchup/test_deepen_loader.rb
```

期望：两条都 exit 0；测试不加载 SketchUp。

### W3-B 扩展入口 + Mac 投递 CLI

| 文件                                       | 动作                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bridge/sketchup/archai_deepen.rb`（新建） | `UI.start_timer(0.5, true)` 轮询 `ARCHAI_DEEPEN_DIR` 下的 `*.job.json`；有同名 `.result.json` 就跳过（幂等）；`model.start_operation(name, true)` + `commit_operation` / `abort_operation`；`add_group` + `add_face([pt1..pt4])`，不用 edge-array 重载；`rescue Exception` 回传 `{ok:false,error,backtrace}`；结果先写 `.tmp` 再 rename；不 eval、不监听端口。 |
| `scripts/deepen-job.mjs`（新建）           | Mac 侧：`--out <dir> --job-id <id> --input <deepen.json>` 原子写 `<id>.job.json`；`--await <result.json> --timeout <s>` 每 0.5s 轮询，`ok:true` exit 0、`ok:false` exit 1、超时 exit 2；`--help` exit 0。                                                                                                                                                      |

**验收**

```bash
ruby -c bridge/sketchup/archai_deepen.rb
PATH="$HOME/.local/bin:$PATH" node scripts/deepen-job.mjs --help
tmp="$(mktemp -d)"
PATH="$HOME/.local/bin:$PATH" node scripts/deepen-job.mjs --out "$tmp" --job-id smoke --input tests/fixtures/deepen-sample.json
test -f "$tmp/smoke.job.json"
printf '%s' '{"ok":true,"jobId":"smoke"}' > "$tmp/smoke.result.json"
PATH="$HOME/.local/bin:$PATH" node scripts/deepen-job.mjs --await "$tmp/smoke.result.json" --timeout 2
```

期望：`--help` exit 0；`smoke.job.json` 存在；`--await` exit 0。`ruby -c bridge/sketchup/archai_deepen.rb` 只验语法，不验 SketchUp API。

**真机验收（#43 回来后才做）**

1. Windows 上装 SketchUp 2024+，把 `bridge/sketchup/` 放进 Plugins；设置 `ARCHAI_DEEPEN_DIR`。
2. Mac 投一个 `smoke.job.json`；SketchUp 里应出现 `b1.mass` / `b1.slab.0` 等组，组属性含五个键；同目录出现 `smoke.result.json`。
3. 再投同 job id：应直接复用 `.result.json`，不重复建。

**W3 不做**：TCP / WEBrick、eval、Windows worker 队列 / 鉴权 / 崩溃恢复、SketchUp 读回与六项判据（#47）、墙柱。

## 交接顺序与全局风险

- **W1 完成前不要开 W2**：`projectDeepen` 还不存在，W2-A 的 import 会直接红。
- **W3 可在 W1-A 之后并行**，但 `deepen-sample.json` 要等 W1 的新 schema 落地才能当夹具；真机验收必须等 #43。
- **README 的 383 项已经过期**：2026-12-06 实测 59 个文件 / 395 项。任何新增测试后重新取数，不要沿用 383。
- **全仓 doc 检查基线本来就是红的**：`node scripts/check-docs.mjs` 有 7 处历史路径问题，`node scripts/lint-docs.mjs` 有 76 处历史文本问题。不要拿全仓绿灯当验收；只验自己改的文件，别顺手改无关文档。

## 附：写作基线（2026-12-06）

```text
✓ tests/unit/stage-status.test.ts (7 tests)
✓ tests/unit/deepen-adapter.test.ts (4 tests)
✓ tests/unit/stages.test.ts (2 tests)
✓ tests/unit/deepen-export.test.ts (2 tests)
Test Files  4 passed (4)
Tests  15 passed (15)

✓ tests/fixtures/deepen-sample.json 通过（2 个体块 / 4 层）
exit=0

Test Files  59 passed (59)
Tests  395 passed (395)
```

基线说明：这组数字只证明 W1–W3 引用的现有入口与测试命令当前可用，不代表本草案已经实现。
