# agent(archai) 最近 40 条提交清单

> 可审清单：逐条说明每个 `agent(archai)` 提交改了什么。只统计下面这一条命令的输出，不混入其他提交。

## 一、口径

- 仓库：`archai` 当前工作区；分支 `agent/agent-ops`；HEAD `1dced08`；采样时间 2026-12-06。
- 命令：`git log --oneline --grep="agent(archai)" | head -40`，输出 40 条，全部以 `[PASS]` 结尾。
- 每条「做了什么」由该提交的 `--name-status` 与 `--numstat` 反查，行数是真实 diff（+新增 / −删除），不是估算。

## 二、边界（审计前先看）

- 仓库里标题含 `agent(archai)` 的提交共 88 条，`head -40` 只取**最近 40 条**，更早的 48 条不在本清单。需要全量时去掉 `head -40` 重跑。
- 只覆盖标题匹配 `agent(archai)` 的提交；不含 tarot 仓库、不含无提交的任务、不含其他提交前缀。
- 窗口内任务号有两处断档（aa55、aa71）。命令输出即如此，本清单不补、不猜；要查原因需看运行器日志。
- `[PASS]` 是提交标题里的运行判定，本清单只转录，没有逐条重跑这些提交当时的测试。

## 三、命令原始输出

```text
1dced08 agent(archai): aa95-test-count-trend [PASS]
6ebf3b9 agent(archai): aa94-envelope-usage-doc [PASS]
206f9bf agent(archai): aa93-web-components-doc [PASS]
ecb944d agent(archai): aa92-modules-list-doc [PASS]
6a0a5be agent(archai): aa91-schema-list-doc [PASS]
efad404 agent(archai): aa90-api-contract-doc [PASS]
fc289f6 agent(archai): aa89-lint-doc-test [PASS]
a4b22f5 agent(archai): aa88-lint-doc-script [PASS]
c0504d3 agent(archai): aa87-runner-doc [PASS]
45216ed agent(archai): aa86-doc-links-retry [PASS]
0605f9f agent(archai): aa85-report-index-refresh [PASS]
f22eeb5 agent(archai): aa84-final-report [PASS]
b86077a agent(archai): aa83-doc-check-test [PASS]
94999df agent(archai): aa82-consistency-check [PASS]
f33b23a agent(archai): aa81-project-flow-doc [PASS]
2d35a50 agent(archai): aa80-db-schema-doc [PASS]
f5f9f3d agent(archai): aa79-build-pipeline-doc [PASS]
dbcc7bd agent(archai): aa78-test-layout-doc [PASS]
6a3b361 agent(archai): aa77-tsconfig-doc [PASS]
20a3d24 agent(archai): aa76-knip-doc [PASS]
37d8cf2 agent(archai): aa75-eslint-doc [PASS]
d485fdf agent(archai): aa74-vitest-config-doc [PASS]
2c67c71 agent(archai): aa73-core-readme [PASS]
d110231 agent(archai): aa72-api-readme [PASS]
14fc4ed agent(archai): aa70-gap-list [PASS]
17cd477 agent(archai): aa69-deepen-flow-doc [PASS]
4449e33 agent(archai): aa68-backcheck-e2e-doc [PASS]
cff8596 agent(archai): aa67-backcheck-400-doc [PASS]
5c2856c agent(archai): aa66-smoke-backcheck [PASS]
7be9856 agent(archai): aa65-appmodule-wire [PASS]
7cfe5a0 agent(archai): aa64-tolerance-doc-ext [PASS]
fd26ec4 agent(archai): aa63-deepen-cli-doc [PASS]
69ef1df agent(archai): aa62-backcheck-test [PASS]
488d512 agent(archai): aa61-backcheck-module [PASS]
79856ee agent(archai): aa60-adapter-usage-doc [PASS]
83bbce5 agent(archai): aa59-backcheck-doc [PASS]
9a4343f agent(archai): aa58-backcheck-controller [PASS]
5aab1f2 agent(archai): aa57-exports-doc [PASS]
a8f2a31 agent(archai): aa56-typecheck-doc [PASS]
d667111 agent(archai): aa54-stage-doc [PASS]
```

## 四、逐条说明

按命令输出顺序排列，第一条最新。

| # | 提交 | 任务 | 类型 | 改动（行数） | 做了什么 |
| --- | --- | --- | --- | --- | --- |
| 1 | `1dced08` | aa95 | 文档 | 新增 `docs/test-count-trend.md`（+52） | 用一条固定 grep 命令采集 archai 报告里的「Tests … passed」行（近 15 条，2026-12-06 采样），整理成测试数变化趋势；不引入其他口径。 |
| 2 | `6ebf3b9` | aa94 | 文档 | 新增 `docs/error-envelope-usage.md`（+68） | 用固定 grep 盘点 `packages/api/src` 中 toEnvelope 的使用点，说明哪些请求路径不经过统一错误信封（@Res 直写、Fastify 层、业务层整体）。 |
| 3 | `206f9bf` | aa93 | 文档 | 新增 `docs/web-components.md`（+37） | 清点 Web 端页面与组件文件，记录统计时间与统计口径。 |
| 4 | `ecb944d` | aa92 | 文档 | 新增 `docs/api-modules.md`（+40） | 按 20 个模块目录清点 API 模块，按文件名匹配 controller / service，形成模块清单。 |
| 5 | `6a0a5be` | aa91 | 文档 | 新增 `docs/schema-inventory.md`（+19） | 列出 `packages/core/src/schemas` 下 13 个 schema 文件及职责（取自文件头注释）。 |
| 6 | `efad404` | aa90 | 文档 | 新增 `docs/api-contracts.md`（+124） | 对 API 模块做静态存在性统计（不解析装饰器、不推断路由与方法），列出模块与 controller / service 文件对照。 |
| 7 | `fc289f6` | aa89 | 测试 | 新增 `tests/unit/lint-docs.test.ts`（+100）；修改 `README.md`（+2/−2） | 给 lint-docs 补单测（标题、代码块语言、段落空行等规则）；README 测试计数 386 项 / 58 文件改为 395 项 / 59 文件。 |
| 8 | `a4b22f5` | aa88 | 脚本 | 新增 `scripts/lint-docs.mjs`（+202） | 新增 docs 文本规范体检：首行标题、块间空行、围栏代码块语言标注。 |
| 9 | `c0504d3` | aa87 | 文档 | 新增 `docs/agent-runner.md`（+282） | 记录 `~/数据/_agent_ops` 串行任务机的调度链（daemon.sh、run_task.py、extract.py、status.sh）与换机复现步骤。 |
| 10 | `45216ed` | aa86 | 脚本 | 新增 `scripts/check-doc-links.mjs`（+210） | 扫描 docs 下 Markdown 的行内相对链接，检查目标文件是否存在并列出失效链接。 |
| 11 | `0605f9f` | aa85 | 文档 | 修改 `docs/AGENT-OPS-REPORT.md`（+68/−39） | 把总结报告切换到 INDEX 口径：31 小时 56 分、93 条任务，数字带行号；删除 INDEX 没有的统计字段。 |
| 12 | `f22eeb5` | aa84 | 文档 | 新增 `docs/AGENT-OPS-REPORT.md`（+106） | 首版自动化运行总结：耗时、任务数、两仓库测试变化、3 次回归修复与遗留项。 |
| 13 | `b86077a` | aa83 | 测试 | 新增 `tests/unit/check-docs.test.ts`（+53）；修改 `scripts/check-docs.mjs`（+34/−25）、`docs/test-layout.md`（+4/−4）、`README.md`（+2/−2） | 给 docs 体检脚本补单测并扩展规则；测试计数 383→386 项、57→58 文件，同步 test-layout 与 README。 |
| 14 | `94999df` | aa82 | 脚本 | 新增 `scripts/check-docs.mjs`（+136） | 新增 docs 一致性体检：首行标题、未完成占位词、packages 与 site 路径存在性。 |
| 15 | `f33b23a` | aa81 | 文档 | 新增 `docs/project-flow.md`（+177） | 按 project 模块六个文件与五个阶段落库入口，整理「创建 → 分区 → 体块 → 素材 → 深化」生命周期。 |
| 16 | `2d35a50` | aa80 | 文档 | 新增 `docs/db-schema.md`（+338） | 记录 SQLite + Drizzle 库结构，标注 SCHEMA_VERSION = 2。 |
| 17 | `f5f9f3d` | aa79 | 文档 | 新增 `docs/build-pipeline.md`（+84） | 说明 npm run build 顺序、clean 删除范围、hooks:install 安装内容。 |
| 18 | `dbcc7bd` | aa78 | 文档 | 新增 `docs/test-layout.md`（+32） | 统计 tests 分层：api 21、unit 36、合计 57 个测试文件（2026-12-06 口径）。 |
| 19 | `6a3b361` | aa77 | 文档 | 新增 `docs/tsconfig.md`（+222） | 逐个说明 tsconfig 配置项与继承关系；只读核对，未改配置文件。 |
| 20 | `20a3d24` | aa76 | 文档 | 新增 `docs/knip-setup.md`（+62） | 说明 knip 只扫 packages 新架构，用于拦截无人使用的导出，并处于 verify 链 typecheck → lint → knip → test 中。 |
| 21 | `37d8cf2` | aa75 | 文档 | 新增 `docs/eslint-rules.md`（+234） | 按 flat config 说明 ESLint 规则与 boundaries 分层约束，附实测版本。 |
| 22 | `d485fdf` | aa74 | 文档 | 新增 `docs/vitest-config.md`（+99） | 说明 Vitest 测试目录、环境、覆盖率与运行方式。 |
| 23 | `2c67c71` | aa73 | 文档 | 新增 `packages/core/README.md`（+135） | 写 core 包定位：纯算法层、数据契约与导出格式，无 IO，Agent 只能调用不能改写。 |
| 24 | `d110231` | aa72 | 文档 | 新增 `packages/api/README.md`（+126） | 写 api 包定位：NestJS 11 + Fastify 5、TypeScript ESM、路由挂 /api/v1、只监听 127.0.0.1。 |
| 25 | `14fc4ed` | aa70 | 文档 | 新增 `docs/gaps.md`（+185） | 按依赖链列出最该补的五件事，依据现有 docs 与 open issue #35、#41–#47；只列缺口不改契约。 |
| 26 | `17cd477` | aa69 | 文档 | 新增 `docs/deepen-flow.md`（+228） | 记录深化指令的来源、经过文件与断点；契约字段以 deepen schema 为准，不新增字段。 |
| 27 | `4449e33` | aa68 | 文档 | 新增 `docs/backcheck-e2e.md`（+253） | 串联「表单填判据 → POST /backcheck → 界面逐行结论」的端到端链路。 |
| 28 | `cff8596` | aa67 | 文档 | 修改 `docs/backcheck-api.md`（+91/−13） | 把 400 一节的「三种情况」按实测改为四种输入：只有 criteria 为空返回 400；缺 label、expected 非数字、kind 非法均为 201 静默降级。 |
| 29 | `5c2856c` | aa66 | 脚本 | 新增 `scripts/smoke-backcheck.mjs`（+45） | 对本地 API 发一次 POST /backcheck，打印状态码与响应体；服务未启动时提示并以 0 退出。 |
| 30 | `7be9856` | aa65 | 代码 | 修改 `packages/api/src/app.module.ts`（+2） | 把 BackcheckModule 注册进 AppModule，使回校接口真正可达（此前只建模块未装配）。 |
| 31 | `7cfe5a0` | aa64 | 文档 | 修改 `docs/tolerance.md`（+65） | 补三个算例：面积 +5.00% 边界判合格、层高 +5.28% 判不合格、标高 ±49 mm 与 ±51 mm 双档。 |
| 32 | `fd26ec4` | aa63 | 文档 | 新增 `docs/deepen-cli.md`（+146） | 说明 deepen-export 与 verify-deepen 两个离线校验脚本，共用同一份 zod schema，只读文件、校验、打印。 |
| 33 | `69ef1df` | aa62 | 测试 | 新增 `tests/api/backcheck-controller.test.ts`（+79）；修改 `README.md`（+3/−3） | 给回校 controller 补接口测试；测试计数 380→383 项、56→57 文件。 |
| 34 | `488d512` | aa61 | 代码 | 新增 `packages/api/src/modules/backcheck/backcheck.module.ts`（+7） | 新建 Backcheck 空模块壳，为 controller 与后续装配做准备。 |
| 35 | `79856ee` | aa60 | 文档 | 新增 `docs/adapter-usage.md`（+44） | 说明 fromPythonShape 的调用位置：把 bridge 的 archai-deepen/1 产物转成本项目 DeepenInstruction。 |
| 36 | `83bbce5` | aa59 | 文档 | 新增 `docs/backcheck-api.md`（+154） | 按现有实现写 POST /backcheck 契约：入参、逐行结论与汇总字段。 |
| 37 | `9a4343f` | aa58 | 代码 | 新增 `packages/api/src/modules/backcheck/backcheck.controller.ts`（+27） | 新增回校 controller：只做入参非空校验与响应包装，逐行判定复用 core 的 backcheckRows。 |
| 38 | `5aab1f2` | aa57 | 文档 | 新增 `docs/archive-map-exports.md`（+31） | 记录 archive-map.js 的导出清单；该文件在 tarot 工作树，检查也在 tarot 侧执行。 |
| 39 | `a8f2a31` | aa56 | 文档 | 新增 `docs/typecheck-status.md`（+18） | 记录一次 npm run typecheck 的执行时间、命令与输出尾部，作为类型检查现状快照。 |
| 40 | `d667111` | aa54 | 文档 | 新增 `docs/stage-status.md`（+71） | 说明阶段状态是三态（pending、done、needs-human），countCompleted 只数 done，构成「N/M 步」的 N。 |

## 五、汇总

- 40 条提交；45 个文件次（36 次新增、9 次修改），去重后 39 个文件；合计 **+4,497 / −88 行**。
- 类型分布（按提交计）：文档 30、脚本 4、测试 3、代码 3。
- 测试计数被其中 3 条改动过：`69ef1df` 380→383 项（56→57 文件）、`b86077a` 383→386 项（57→58 文件）、`fc289f6` 386→395 项（58→59 文件）。
- 代码改动只有 3 条，全在回校链路：`9a4343f` controller → `488d512` module → `7be9856` 装配。审计时优先看这三条。
- 4 个脚本（`a4b22f5`、`45216ed`、`94999df`、`5c2856c`）在本窗口内都只新增文件，没有 package.json 改动；它们是否已被 npm scripts 或 CI 引用，需另行核对。

## 六、遗留不一致（只记录，不在本次修改）

- 实际 `tests/` 下 `.test.ts` 为 **59 个**（api 21 + unit 38，命令 `ls tests/api/*.test.ts tests/unit/*.test.ts | wc -l`）。
- `README.md` 第 41 行仍写 `npm test # 383 项`，与同文件第 243 行的 395 项不一致；第 236 行的「59 个测试文件」与实际一致。
- `docs/test-layout.md` 仍写 58 个（api 21 + unit 37），与实际 59 个（unit 38）不一致，是 `fc289f6` 加测试后漏更。
- 以上都不是本次新增文档造成的；本次只新建一个 md，测试套件数与模块数不变，因此没有改 README 与接手说明的计数。

## 七、怎么复核

- 单条改动概览：`git show --stat <hash>`。
- 单条逐行看：`git show <hash>`。
- 反查某文件由谁改过：`git log --oneline -- <path>`。
- 回校链路建议按 `9a4343f` → `488d512` → `7be9856` 顺序看，能拼出 controller → module → AppModule 的完整装配过程。
