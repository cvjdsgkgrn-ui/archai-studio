# 自动化运行总结：archai × tarot（INDEX 口径，2026-12-04 ~ 12-05）

**一句话**：31 小时 56 分、93 条任务（archai 48 / tarot 45）；archai 测试 315 → 376（+61），tarot 3012 PASS / 1 FAIL → 3353 PASS / 0 FAIL（+341 / −1）；3 次回归全部修回，1 条卡住由后续任务收掉。

> 统计口径：本文件每个数字都取自 `~/数据/_agent_ops/reports/INDEX.md`，`L7`–`L99` 指该文件的行号。INDEX 没有的字段（文档篇数、测试文件数、代码行数、唯一文件数、issue 计数）一律不写入本报告。
> 本文件只做总结，不改代码、测试，也不改 `README.md` 与 `docs/接手说明.md` 的计数（本次没有新增测试套件或模块）。

## 一、跑了多久、多少任务

- 起止：2026-12-04 14:07（L7，首条 `005-smoke`）→ 2026-12-05 22:03（L99，`aa47-report-index`），共 **31 小时 56 分**（1 天 7 小时 56 分）。串行执行，93 条任务、92 个间隔，平均 **20.8 分钟**一条。
- 任务：**93 条**（archai **48** / tarot **45**），与 INDEX 表尾「共 93 条」一致。
- 判定：**PASS 77**、NODIFF 3（L24、L78、L99）、REGRESSION 3（L25、L33、L60）、STILL_FAILING 1（L35）、无判定 9（L7–L15）；77 + 3 + 3 + 1 + 9 = 93。
- 无测试尾巴：**12 条**（NODIFF 3 + 无判定 9）。

## 二、两个项目各自的测试变化

| 项目 | 起点 | 终点 | 变化 |
|---|---|---|---|
| archai | 315 passed（L16） | 376 passed（L99） | **+61** |
| tarot | 3012 PASS / 1 FAIL（L17） | 3353 PASS / 0 FAIL（L68 首达，L98 末次） | **+341 / −1** |

- archai 的 315 是 12-04 19:10 `a03-api-error-envelope` 第一次带测试的基线（L16）。376 在 12-05 20:49 `aa45-adapter-test` 首次达到（L95），L97、L99 保持 376；INDEX 的终点即 376。
- tarot 起点自带 1 条失败（L17），L68（12-05 12:34 `at19-headers-test`）起稳定在 3353 / 0，直到 L98 不再变化。
- 两个增量都是末值减首值：376 − 315 = 61，3353 − 3012 = 341；失败 1 → 0 即 −1。

### 三次回归与一次卡住

| 时间 | 任务 | 测试变化 | 修回 |
|---|---|---|---|
| 12-04 23:07（L25） | `t07-tarot-archive-render` | 3180/0 → 3115/2 | L28 `at00-fix-regression` → 3215/0 |
| 12-05 02:30（L33） | `aa04-tolerance-format` | 337/0 → 336/1 | L37 `aa00-fix-tolerance-regression` → 339/0 |
| 12-05 03:00（L35） | `aa05-deepen-cli-test` | 336/1 → 338/1，`STILL_FAILING` | 同一条 tolerance，由 `aa00`（L37）一并收掉 |
| 12-05 10:07（L60） | `at16-esc-single-quote` | 3336/0 → 3335/1 | L62 `at00a-fix-esc` → 3336/0 |

三条 REGRESSION 的基线都等于上一条的「改后」，所以回归由当轮提交引入；分别在 L28、L37、L62 修回。`aa05` 不是新回归，是同一条 tolerance 未消。INDEX 内两个项目的测试链逐条首尾相接，**断点 0 处**（脚本校验：上一条「改后」= 下一条「基线」）。

## 三、修了哪些真缺陷

下表是缺陷清单，编号只为条目序号，不是统计字段（INDEX 没有缺陷计数）。

| # | 项目 | 缺陷 | 修法与测试 | 状态 |
|---|---|---|---|---|
| 1 | tarot | **#78 存档字段类型错会静默吞进度** | `save.js` 加字段级 `repair()` / `fix()`，坏类型换默认值并记 `repairs`；`CURRENT_VERSION` 升 2，v1→v2 补齐 `world` / `schedule`。`save-type-guard-test` 与 `save-version-guard-test` 覆盖 | 主体已修，票未关（读侧 `catch` 与 `note.restore` 仍是留白） |
| 2 | tarot | **#77 `esc()` 缺单引号/反引号转义** | `app.js` 的正则由 `[&<>"]` 扩到含 `'` 与反引号；`at16` 先引入 1 条回归，`at00a` 修回，`at17` 补 `esc-quote-test` | 已修，issue 仍未关（`innerHTML` 未逐处复审） |
| 3 | tarot | **#79 viewport 禁用缩放** | `index.html` 去掉 `maximum-scale=1` 与 `user-scalable=no`；`viewport-zoom-test` 覆盖 | 已修 |
| 4 | archai | **`formatDelta` 输出 `-0`** | `tolerance.ts` 用 `Object.is(rounded, -0)` 归零。`aa04` 先暴露等值文案差异并打挂 1 条测试，`aa00` 改期望，`aa42` 才在实现里落修复；`tolerance.test.ts` 覆盖 | 已修 |
| 5 | archai | **回校 API 装配断路** | `BackcheckModule` 建好后没进 `AppModule`，controller 不生效；`aa61` 建模块、`aa65` 注册，`/api/v1/backcheck` 才可达 | 部分：`aa66` 的 smoke 脚本仍打 `/backcheck`（缺 `/api/v1`），404 的坑没消，已记进 `docs/gaps.md` |

另有一项安全收口只到「部分」：tarot **#75 安全头**早在 11-23 就在站点的 `_headers` 文件里，本轮 `at18` 只补了复核注释、`at19` 加了静态断言；线上 `curl -sI` 复核没做，CSP 仍带 `style-src 'unsafe-inline'`，COOP/COEP/CORP 仍缺。

## 四、产出了哪些文档与代码

INDEX 不记录产出物数量，本节只列清单、不计数。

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

## 五、遗留事项

两个仓库各自有一份「最该补的五件事」（archai `docs/gaps.md`、tarot `docs/gaps.md`）。下面按「影响面 × 阻塞链」挑出 5 项，其余放在各自文档；这 5 项是本文件的列举，不是 INDEX 统计。

| # | 项目 | 事情 | 现状 / 为什么卡 | 卡住谁 |
|---|---|---|---|---|
| 1 | archai | 统一 `archai-deepen/1` 契约（#45） | 同一版本号有四份描述；bridge 输出喂 TS 校验器缺必填字段，Python 读 TS 产物 `KeyError` | #46、#47、#44 |
| 2 | archai | 第九阶段「深化」与三态（#46） | 阶段清单里没有「深化」，界面上走不到；`needs-human` 没有触发规则就是死开关 | #47、#41、#44 |
| 3 | archai | SketchUp 执行端 + Windows 通道（#42 / #43） | 仓库里没有 `.rb`、没有 worker；SSRF 会把 `10.10.0.0/24` 判成内网，要单独窄通道；`#43` 的 Windows 环境事实尚未实测 | #44 第一轮实测 |
| 4 | tarot | #78 尾款：读侧静默失败 | `SAVE.read()` 的 catch 仍 `return null`；`note.restore()` 只判 `entries` 存在；仍可能静默丢进度 | #77 手动注入验收、导出/导入白名单 |
| 5 | tarot | #82 / #83 / #85 后端第一份契约 | 平台、账号形式、表结构三项待用户拍板；三张票依赖方向互相打架 | #84、#86、#87、#89 |

其余未进前五：

- archai #47 回校六项判据（含 SketchUp 读回、需重画比例）、#41 / #44 转人工与第一轮实测。
- tarot #76 图片 URL 版本戳（已确认是纯 bug，换图老用户看不见）、#75 线上复核、#13 剧情选项（等作者给文本）。

## 六、数字来源与修正对照

| 数字 | 取值 | INDEX 来源（行号） |
|---|---|---|
| 任务条数 | 93 | 表尾 L101「共 93 条」；数据行 L7–L99 |
| archai 任务 | 48 | L7–L99 第 3 列计数 |
| tarot 任务 | 45 | 同上 |
| 起 | 2026-12-04 14:07 | L7 |
| 止 | 2026-12-05 22:03 | L99 |
| 总时长 | 31 小时 56 分 | L7 → L99 |
| 平均间隔 | 20.8 分钟 | 31.93 小时 / 92 个间隔 |
| PASS | 77 | 第 5 列计数 |
| NODIFF | 3 | L24、L78、L99 |
| REGRESSION | 3 | L25、L33、L60 |
| STILL_FAILING | 1 | L35 |
| 无判定 | 9 | L7–L15 |
| 无测试尾巴 | 12 | NODIFF 3 + 无判定 9 |
| archai 起点 | 315 passed（12-04 19:10） | L16 |
| archai 终点 | 376 passed | L99（另 L95 首达、L97 保持） |
| archai 增量 | +61 | 376 − 315 |
| tarot 起点 | 3012 PASS / 1 FAIL | L17 |
| tarot 终点 | 3353 PASS / 0 FAIL | L68 首达、L98 末次 |
| tarot 增量 | +341 / −1 | 3353 − 3012；1 → 0 |
| t07 | 3180/0 → 3115/2，修回 3215/0 | L25、L28 |
| aa04 | 337/0 → 336/1 | L33 |
| aa05 | 336/1 → 338/1 | L35 |
| aa00 | → 339/0 | L37 |
| at16 | 3336/0 → 3335/1，修回 3336/0 | L60、L62 |

INDEX 没有的字段（文档篇数、测试文件数、代码行数与增删行、唯一改动文件数、issue 计数）不在本报告出现；需要时另建一份按 `.md` 报告或 `git diff --stat` 统计的附录。

口径缺口：`~/数据/_agent_ops/reports/` 实测有任务报告 165 份（`ls *.md` 共 166 份，含 `INDEX.md`），INDEX 只收录 93 条，**72 条未回灌**。本报告按 INDEX 写，因此这 72 条的内容不在统计内。

## 七、口径、未验证与风险

- `INDEX.md` 自 `aa47`（L99）之后没有再生成。任何按索引统计的人都会少算 72 条，下次运行前应先重建索引。
- 测试数字全部取自 INDEX 的 `npm test` 尾巴（L16、L99、L17、L68、L98），本次**没有重跑** archai 或 tarot 全量。
- 未验证：tarot 真机（放大、CSP 下的抽牌/战斗/three.js/Web Audio）、`curl -sI` 线上头、SketchUp 与 Windows 侧执行、1.3.0 安装包、`gh issue list` 的当前状态（文档里的 issue 计数是 12-06 快照，未经核对）。
- 风险：12-05 12:34 之后 tarot 测试数固定在 3353，20:49 之后 archai 固定在 376，新增内容以文档为主；`check-docs` 只校验标题与路径，不校验文档说法是否与代码一致。文档越多，下一轮越容易出现「文档说已修、代码没修」的漂移。
- 下一步的最小顺序：archai 从 #45 开始，tarot 先收 #78 尾款与 #76；两边都做完后再重跑一次全量测试并重建 `INDEX.md`。

## 八、本次自动化的数字

一屏速览。小时、任务、测试三项按 `~/数据/_agent_ops/reports/INDEX.md` 数，行号指该文件；「提交」一项 INDEX 没有对应字段，按下表如实标注，不估。

| 指标 | 数值 | 来源 / 怎么数的 |
|---|---|---|
| 跑了多久 | **31 小时 56 分**（1916 分钟，1 天 7 小时 56 分） | L7 `12-04 14:07` → L99 `12-05 22:03`；92 个间隔，平均 20.8 分钟一条 |
| 任务 | **93 条**（archai 48 / tarot 45） | 数据行 L7–L99 逐行计数；与表尾 L101「共 93 条」一致 |
| 提交 | **INDEX 无提交字段，无法计数** | 表头仅 6 列（日期 / 时间 / 项目 / 任务 / 判定 / 测试变化），没有 commit 列 |
| 测试增长（archai） | **315 → 376，+61** | L16（12-04 19:10）→ L99；376 在 L95 首达，L97、L99 保持 |
| 测试增长（tarot） | **3012 PASS / 1 FAIL → 3353 PASS / 0 FAIL，+341 / −1** | L17 起点 → L68（12-05 12:34）首达 3353/0，L98 末次保持 |
| 测试增长（合计，派生） | **+402 passed，−1 failed** | 61 + 341；失败 1 → 0 |

三条注：

- 只有带测试尾巴的条目能进测试统计：93 条里 12 条没有数字（NODIFF 3 条 L24 / L78 / L99，无判定 9 条 L7–L15），实际参与测试统计的是 81 条。
- 提交数改用旁证、不计入上表：`git log` 统计 archai 在 INDEX 窗口内 **42 个提交**；窗口之后仓库还在跑，另有 **47 个提交**（`aa48`–`aa96`，12-05 23:11 → 12-06 20:29），全程 **89 个**。tarot 仓库不在本工作区，未核对，所以「提交总数」给不出；93 条任务也不等于 93 个提交。连带提醒：上表 93 条 / 31 小时 56 分只是被 INDEX 覆盖的那一段，全程跨度要更长，INDEX 数不出。
- 测试数字是 INDEX 里 `npm test` 尾巴的抄录，本次没有重跑 archai 或 tarot 全量（同第七节）。
