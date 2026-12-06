# 自动化运行总结：archai × tarot（2026-12-04 ~ 12-06）

**一句话**：52 小时 16 分、162 个任务，两个仓库的测试从 315 / 3012 涨到 386 / 3353，失败从 1 条清到 0；修掉 5 个真缺陷，产出 68 篇文档、28 个测试文件、24 个代码与脚本文件；还剩 5 件需要人或下一轮。

> 统计口径：`~/数据/_agent_ops/reports/` 下 162 份 `.md` 报告与 162 份补丁逐条汇总。`INDEX.md` 只收录到第 93 条（12-05 22:03），其后 69 条没有回灌，因此本报告不使用索引的截断合计。
> 本文件只做总结，不改代码、测试，也不改 `README.md` 与 `docs/接手说明.md` 的计数（本次没有新增测试套件或模块）。

## 一、跑了多久、多少任务

- 起止：2026-12-04 14:07:28（首条 smoke）→ 2026-12-06 18:23:34（最后一条 tarot 提交），共 **52 小时 16 分**，约 2 天 4 小时。串行执行，平均 19 分钟一条。
- 任务：**162 条**（archai 83 / tarot 79）。其中 152 条产生实际文件改动，10 条空补丁（4 条早期骨架任务 + 6 条 NODIFF 的索引、统计与复核任务）。
- 判定：**PASS 143**、NODIFF 6、REGRESSION 3、STILL_FAILING 1、无判定 9（早期 smoke 与骨架任务，未进入判定）。
- 改动量：209 个文件次，**+14,085 / −373 行**，涉及 139 个唯一文件。
- 任务结构：纯文档 73 条（archai 30 / tarot 43），代码与测试 79 条（archai 47 / tarot 32）。文档任务集中在后一天，前半程以代码骨架、测试与缺陷修复为主。

## 二、两个项目各自的测试变化

| 项目 | 起点 | 终点 | 变化 | 测试文件 |
|---|---|---|---|---|
| archai | 315 passed（44 个文件） | 386 passed（58 个文件） | **+71** | +14 |
| tarot | 3012 PASS / 1 FAIL | 3353 PASS / 0 FAIL | **+341 通过，−1 失败** | 114 个套件（115 个 `tests/*.js`，含 `_nohang.js`） |

- archai 的 315 是 12-04 19:11 第一次带测试的基线（`a03-api-error-envelope`）；386 是 12-06 17:53 的终点（`aa83-doc-check-test` 新增 3 条）。
- tarot 起点自带 1 条历史失败，最终清零；3353 是 12-06 的 `npm test` 实测总计行。
- 增量来自新增测试文件或既有文件里的新用例，不是把期望值改松凑绿；唯一的例外是 `aa00` 把一条期望从 `0 mm` 改成 `±0 mm`，对应 `aa04` 的等值文案规格变更，报告里已写明理由。

### 三次回归与一次卡住

| 时间 | 任务 | 测试变化 | 修回 |
|---|---|---|---|
| 12-04 23:07 | `t07-tarot-archive-render` | 3180/0 → 3115/2 | `at00-fix-regression` 改 7 个文件（+530/−181）→ 3215/0 |
| 12-05 02:30 | `aa04-tolerance-format` | 337/0 → 336/1 | `aa00-fix-tolerance-regression` 改测试期望 → 339/0 |
| 12-05 03:00 | `aa05-deepen-cli-test` | 1 failed 未消（同一条 tolerance） | 由 `aa00` 一并收掉 |
| 12-05 10:07 | `at16-esc-single-quote` | 3336/0 → 3335/1 | `at00a-fix-esc` → 3336/0 |

三次回归都是本轮提交自己引入的，不是仓库原有失败；全部在当天或次日修回，最终两个仓库都是 0 FAIL。

## 三、修了哪些真缺陷

| # | 项目 | 缺陷 | 修法与测试 | 状态 |
|---|---|---|---|---|
| 1 | tarot | **#78 存档字段类型错会静默吞进度** | `save.js` 加字段级 `repair()` / `fix()`，坏类型换默认值并记 `repairs`；`CURRENT_VERSION` 升 2，v1→v2 补齐 `world` / `schedule`。`save-type-guard-test` 与 `save-version-guard-test` 覆盖 | 主体已修，票未关（读侧 `catch` 与 `note.restore` 仍是留白） |
| 2 | tarot | **#77 `esc()` 缺单引号/反引号转义** | `app.js` 的正则由 `[&<>"]` 扩到含 `'` 与反引号；`at16` 先引入 1 条回归，`at00a` 修回，`at17` 补 `esc-quote-test` 12 条 | 已修，issue 仍未关（`innerHTML` 54 处未逐处复审） |
| 3 | tarot | **#79 viewport 禁用缩放** | `index.html` 去掉 `maximum-scale=1` 与 `user-scalable=no`；`viewport-zoom-test` 6 条 | 已修 |
| 4 | archai | **`formatDelta` 输出 `-0`** | `tolerance.ts` 用 `Object.is(rounded, -0)` 归零。`aa04` 先暴露等值文案差异并打挂 1 条测试，`aa00` 改期望，`aa42` 才在实现里落修复；`tolerance.test.ts` 11 条覆盖 | 已修 |
| 5 | archai | **回校 API 装配断路** | `BackcheckModule` 建好后没进 `AppModule`，controller 不生效；`aa61` 建模块、`aa65` 注册，`/api/v1/backcheck` 才可达 | 部分：`aa66` 的 smoke 脚本仍打 `/backcheck`（缺 `/api/v1`），404 的坑没消，已记进 `docs/gaps.md` |

另有一项安全收口只到「部分」：tarot **#75 安全头**的 7 条头早在 11-23 就在站点的 `_headers` 文件里，本轮 `at18` 只补了复核注释、`at19` 加了 5 条静态断言；线上 `curl -sI` 复核没做，CSP 仍带 `style-src 'unsafe-inline'`，COOP/COEP/CORP 仍缺。

## 四、产出了哪些文档与代码

| | archai | tarot |
|---|---|---|
| 新增文档 | 28 篇 `docs/*.md` | 39 篇 `docs/*.md` + 根目录 `AGENT_SMOKE.md` |
| 新增测试 | 16 个文件 | 12 个文件 |
| 新增代码/脚本 | 16 个 TS 模块、6 个 `.mjs`、1 份 JSON schema、2 个包 README | 2 个 JS 模块（`prng.js`、`archive-map.js`） |
| 唯一改动文件 | 74 | 65 |

**archai 的文档**按主题分：

- 深化链：`deepen-flow.md`、`deepen-parity.md`、`deepen-adapter.md`、`deepen-cli.md`、`schemas/README.md`
- 回校与容差：`backcheck-api.md`、`backcheck-e2e.md`、`tolerance.md`
- 阶段与状态：`stage-status.md`、`typecheck-status.md`
- 工程与架构：`build-pipeline.md`、`test-layout.md`、`vitest-config.md`、`tsconfig.md`、`eslint-rules.md`、`knip-setup.md`、`db-schema.md`、`project-flow.md`、`api-error-codes.md`、`adapter-usage.md`、`massing.md`
- LoRA 数据集：`lora/caption-spec.md`、`dataset-prep.md`、`runbook.md`、`train-config.md`
- 交接：`agent-ops.md`、`gaps.md`

**archai 的代码**：`deepen.ts` / `deepen-adapter.ts` / `deepen-check.ts` / `deepen-roundtrip.ts`、`stage/status.ts`、`geometry/tolerance.ts`、`geometry/backcheck.ts`、`backcheck` 的 controller/module/types、`common/error-envelope.ts` 与 `api-exception.filter.ts`、`lora/caption-template.ts` / `dataset-audit.ts` / `inference-request.ts`，以及 `scripts/check-docs.mjs`、`deepen-export.mjs`、`deepen-schema-export.mjs`、`verify-deepen.mjs`、`lora/caption.mjs`、`lora/manifest.mjs`、`smoke-backcheck.mjs`。

**tarot 的文档**按主题分：

- 状态与交接：`status-2026-12-05.md`、`fixed-issues.md`、`gaps.md`、`DOC-INDEX.md`、`agent-ops-log.md`、`codebase-stats.md`
- 存档：`save-api.md`、`save-flow.md`、`save-repair.md`
- 安全：`security-headers.md`
- 战斗与随机：`prng.md`、`battle-rng-audit.md`、`battle-rng-final.md`
- 地图与场景：`archive-map.md`、`map2d.md`、`scene-isometric.md`、`texture.md`、`fx.md`、`worldview.md`
- 测试体系：`test-categories.md`、`test-naming.md`、`test-runner.md`、`test-timing.md`、`test-suites-overview.md`、`test-targets.md`、`test-sanity.md`、`doc-coverage.md`
- 重构与规模：`appjs-refactor.md`、`flowjs-refactor.md`、`refactor-candidates.md`、`css-scale.md`、`content-scale.md`、`html-scale.md`
- 内容与部署：`chapter-flow.md`、`flow.md`、`battle-rules.md`、`audio.md`、`note-system.md`、`preload.md`、`assets.md`、`deploy.md`

**tarot 的代码**：`prng.js`、`archive-map.js`；对既有文件的实质修改集中在 `save.js`（字段级修复）、`app.js`（`esc()`）、`index.html`（viewport）、站点的 `_headers`（安全头注释）。

## 五、遗留的 5 件事

两个仓库各自有一份完整的「最该补的五件事」（archai `docs/gaps.md`、tarot `docs/gaps.md`）。下面按「影响面 × 阻塞链」从两份清单里挑出跨仓库前五，其余放在各自文档。

| # | 项目 | 事情 | 现状 / 为什么卡 | 卡住谁 |
|---|---|---|---|---|
| 1 | archai | 统一 `archai-deepen/1` 契约（#45） | 同一版本号有四份描述；bridge 输出喂 TS 校验器缺 6 个必填，Python 读 TS 产物 `KeyError` | #46、#47、#44 |
| 2 | archai | 第九阶段「深化」与三态（#46） | 阶段只有 8 个，深化在界面上走不到；`needs-human` 没有触发规则就是死开关 | #47、#41、#44 |
| 3 | archai | SketchUp 执行端 + Windows 通道（#42 / #43） | 仓库里没有 `.rb`、没有 worker；SSRF 会把 `10.10.0.0/24` 判成内网，要单独窄通道；`#43` 的 Windows 环境事实尚未实测 | #44 第一轮实测 |
| 4 | tarot | #78 尾款：读侧静默失败 | `SAVE.read()` 的 catch 仍 `return null`；`note.restore()` 只判 `entries` 存在；仍可能静默丢进度 | #77 手动注入验收、导出/导入白名单 |
| 5 | tarot | #82 / #83 / #85 后端第一份契约 | 平台、账号形式、表结构三项待用户拍板；三张票依赖方向互相打架 | #84、#86、#87、#89 |

其余未进前五：

- archai #47 回校六项判据（含 SketchUp 读回、需重画比例）、#41 / #44 转人工与第一轮实测。
- tarot #76 图片 URL 版本戳（已确认是纯 bug，换图老用户看不见）、#75 线上复核、#13 剧情选项（等作者给文本）。

## 六、口径、未验证与风险

- `INDEX.md` 自 `aa47` 之后没有再生成，只覆盖前 93 条；下次运行前应先重建索引，否则任何按索引统计的人都会少算 69 条。
- 测试数字取自每条报告里的 `npm test` 尾巴，串行任务的首尾相接（上一条的「改后」= 下一条的「基线」），首尾已交叉核对。本报告写完后重跑了 archai 全量（58 个文件 / 386 passed）；tarot 全量没有重跑。
- 未验证：tarot 真机（放大、CSP 下的抽牌/战斗/three.js/Web Audio）、`curl -sI` 线上头、SketchUp 与 Windows 侧执行、1.3.0 安装包、`gh issue list` 的当前状态（文档里 37 open / 74 closed 是 12-06 的快照）。
- 风险：后一天测试数基本没涨，新增内容以文档为主；`check-docs` 只校验标题与路径，不校验文档说法是否与代码一致。文档越多，下一轮越容易出现「文档说已修、代码没修」的漂移。
- 下一步的最小顺序：archai 从 #45 开始，tarot 先收 #78 尾款与 #76；两边都做完后再重跑一次全量测试并重建 `INDEX.md`。
