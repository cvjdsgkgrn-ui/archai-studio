# 项目生命周期：创建 → 分区 → 体块 → 素材 → 深化

本文按 `packages/api/src/modules/project` 的六个文件 + 五个阶段真实落库入口整理，方法名逐条对应代码（校对日 2026-12-06）。

**一句话**：`projects` 是全库的根，所有产物靠 `project_id` 外键挂在它下面。五步不是状态机字段——`projects.status` 只在新项目写入时被设成 `'active'`，之后没有任何接口改它；"走到第几步"完全由 `ProjectRepository.stageDone()` 按各表记录数推导。

## 1. 全链路

```
POST /projects
  └─ ProjectController.create
       └─ ProjectRepository.create            → projects（status=active, archived=0）

POST /projects/:pid/zonings
  └─ ZoningController.create
       └─ ZoningService.create               → zonings（strategy='rule', revision=1）
            └─ planZones / buildSvg（@archai/core）

POST /projects/:pid/massings
  └─ MassingController.create
       └─ MassingService.create              → massings（zoning_id 快照 + rules/levels）
            ├─ ZoningService.get(zoningId)   ← 没传 zoningId 时用该项目最新一版
            └─ deriveBlocks / normalizeBlocks / attachLevels / buildRules（core）

POST /projects/:pid/assets
  └─ AssetController.create
       └─ AssetService.create                → assets（平表，不挂阶段）

深化：GET /massings/:id/{obj,axo,section,dxf,ifc,rules,facade}   → 无落库，纯出库
      POST /backcheck                                            → 无落库，只回判

每一阶段成功后都会追加一条思维链：
  ChainService.append(projectId, {kind, title, body, refType, refId}) → chain_entries
```

思维链不是单独一步，而是横切五步的旁路写入。`chain_entries` 的 `seq` 在每个项目内自增，`list()` 按 `seq, id` 升序读出。

## 2. 模块六个文件各自管什么

| 文件 | 职责 | 关键导出 |
| --- | --- | --- |
| `project.controller.ts` | 只做参数解析与转发，路径/状态码/文案对齐 legacy `routes.mjs` | `ProjectController`（`@Controller('projects')`） |
| `project.repository.ts` | 全部业务规则：校验顺序、截断长度、计数 SQL、阶段判定 | `ProjectRepository`、`Project`、`ProjectRow` |
| `project.module.ts` | 装配：controller + repo provider，并 `exports` provider 给别的模块用 | `ProjectModule` |
| `project.providers.ts` | 从 `DB_HANDLE` 拿 drizzle 实例，工厂构造仓储 | `projectRepositoryProvider` |
| `project.tokens.ts` | 两个字符串令牌，避免数据库类型泄漏到装配层 | `PROJECT_REPO`、`DB_HANDLE` |
| `chain.service.ts` | 思维链追加/列表/删除；放在 project 目录但由 chain 模块装配 | `ChainService`、`CHAIN_KINDS` |

值得记住的装配事实：`chain.service.ts` 虽然物理上在 `modules/project/` 里，但实例由 `ChainModule` 的 `chainServiceProvider` 创建（注入 `DB_HANDLE`），`ZoningModule`、`MassingModule`、`AssetModule`、`StyleModule`、`DebateModule`、`CaseModule`、`AttachmentModule`、`PackageModule`、`AgentModule` 都 `imports: [ChainModule]` 后注入使用。所以它不属于项目域，只是被项目域托管。

## 3. 五个阶段的方法对照

| 步骤 | 入口 | Controller 方法 | Service/仓储方法 | 落库表 | 思维链 kind |
| --- | --- | --- | --- | --- | --- |
| 创建 | `POST /projects` | `ProjectController.create` | `ProjectRepository.create` → `get` | `projects` | 无 |
| 分区 | `POST /projects/:pid/zonings` | `ZoningController.create` | `ZoningService.create` → `get` | `zonings` | `zoning` |
| 体块 | `POST /projects/:pid/massings` | `MassingController.create` | `MassingService.create` → `get` | `massings` | `model` |
| 素材 | `POST /projects/:pid/assets` | `AssetController.create` | `AssetService.create` → `get`(private) | `assets` | `asset` |
| 深化 | `GET /massings/:id/*`、`POST /backcheck` | `MassingController.obj`/`axo`/`section`/`rules`/`dxf`/`ifc`/`exportSummary`/`facade`/`facadeObj`、`BackcheckController.run` | `MassingService.exports`/`get`/`siteFor`(private)、core `backcheckRows` | 无 | 无 |

## 4. 逐步细节

### 4.1 创建

`ProjectController.create(@Body() body)` 把 snake_case 映射成仓储入参：`body.name / body.brief / body.site / body.site_data → siteData`。仓储侧：

- 校验顺序照抄 legacy，**顺序变了错误文案就变**：先类型（三项任一不是字符串 → `项目名称、任务书、基地信息都必须是文本`），再空（`项目名称不能为空`），再长度（`项目名称不超过 80 字`）。
- `brief`、`site` 各截 20000 字；`site_data` 走 `JSON.stringify`，非对象不报错。
- 默认 `status='active'`、`archived=0`、`created_at=updated_at`。
- 返回前过 `decorate()`：`site_data` 从 TEXT 解回对象，坏 JSON 静默退成 `{}`（不抛错，避免一条脏行打断列表）。

侧路：归档没有独立接口，走 `PATCH /projects/:id` 的 `body.archived`（truthy → 1）；`list()` 默认 `COALESCE(archived,0)=0`，`?archived=1|true` 才全量。

### 4.2 分区

`ZoningController.create` → `ZoningService.create(projectId, {site, brief, siteData, name})`：

- `planZones({brief, site, siteData})` 出 `zones` 与 `info`，`buildSvg` 出图；`strategy='rule'`、`revision=1`、`site_w/site_d/site_area` 落列。
- 关键一条：`info.vertical` 会被**合并进这一版分区自己的 `site_data`**，体块阶段从分区的 `site_data` 读同一份高差/地下层，不重复推导。
- 追加 `chain.append(kind='zoning', title='生成分区', refType='zoning', refId=新区块 id)`。

同名阶段方法还有 `update` / `remove` / `duplicate` / `saveConcept`（不规则形态只存 polygon 证据，体块仍按外接矩形算）与 `GET /zonings/:id/svg`。

### 4.3 体块

`MassingController.create` → `MassingService.create(projectId, {zoningId, blocks, name, brief})`：

- `brief` 是历史签名遗留，核心算法不读，保留入参只是避免前端 400。
- 未传 `zoningId` → 查该项目 `MAX(id)` 的 zoning；一版分区都没有 → `400 还没有分区，请先在「分区」里生成一版`。
- 分区 `project_id` 与本项目不符 → `400 这个分区属于别的项目…`；分区只有广场/绿地、抬不出体块 → `400 这个分区里没有可建体量…`（早先会静默存一份 0 体块记录，已改成显式报错）。
- 传了 `blocks` 就 `assertBlocksInput` + `normalizeBlocks`；没传就 `deriveBlocks(zoning)`。
- 落库前 `attachLevels` 自动挂 Level（改标高整层联动），再 `buildRules` 出 `rules`；`zoning_id` 作为快照写入，分区被删后 `siteFor` 回退到 `rules.site`。
- 追加 `chain.append(kind='model', title='生成体块', …)`。

### 4.4 素材

`AssetController.create` → `AssetService.create(projectId, {name, kind, path, url, note, tags})`：

- 名称必填（trim 后为空 → `素材名称不能为空`），`kind` 必须命中 `ASSET_KINDS`（`image / model / drawing / reference / link`），非法值直接 400 而不是静默改成"参考资料"。
- 截断：`name` 120、`path` 1000、`url` 1000、`note` 600、`tags` 最多 12 个。
- 素材是平表，**不挂 zoning/massing**：登记的是"以后要复用的文件/链接/参考"，不是某一步的产物。
- 追加 `chain.append(kind='asset', title='登记素材', …)`。

### 4.5 深化

深化在本仓库没有写入型 API，链路是"出库 → 外部建模 → 回校"，所以这一段只有读接口：

- 服务层聚合：`MassingService.exports(id)` 一次算出 `obj`（逐层出块，口径与 GFA 一致）、`objEnvelope`（保 8 点 6 面）、`axo`、`section`（南北剖）、`sectionEw`（东西剖）、`rules`。它**没有独立 HTTP 路由**，由下面三个控制器方法复用：
  - `MassingController.obj`（`?mode=envelope` 切 `objEnvelope`）
  - `MassingController.axo`
  - `MassingController.section`（`?dir=ew` 切 `sectionEw`）
- 其余单出：`rules`、`dxf`、`ifc`、`exportSummary`（面数/标高范围/楼板数摘要）、`facade`（`?style=fin|eave|louver`）、`facadeObj`。几何一律来自 `MassingService.get(id).blocks`，基地尺寸由私有 `siteFor(massing)` 决定（先看关联分区，分区没了退 `rules.site` 快照）。
- 回校：`POST /backcheck` → `BackcheckController.run` 校验 `criteria` 非空后调 core 的 `backcheckRows`，返回逐行 `{verdict, …}` 与 `summary.pass`；`warnCount` 是占位值，当前 core `verdict` 只有 `ok | fail`，故恒为 0。

契约形态（`deepen` schema / bridge / SketchUp / 回校细节）不在 API 层，见 `docs/deepen-flow.md`、`docs/deepen-cli.md`。

## 5. 仓储契约细节（改这里等于改契约）

| 方法 | 实际行为 | 容易踩的点 |
| --- | --- | --- |
| `list({includeArchived})` | 三条相关子查询出 `case_count / zoning_count / image_count` | 子查询里必须写全表名 `projects.id`；Drizzle 会把 `${projects.id}` 渲染成裸 `id`，在相关子查询里被绑到内层表，条件退化成 `c.project_id = c.id` |
| `get(id)` | 单行 + `decorate` | 不存在 → `404 项目不存在` |
| `create(input)` | 见 4.1 | 类型校验用 `badRequest`，`update` 里同样的文案用 `new HttpError(400, …)`，两处构造 |
| `update(id, patch)` | 只改给了的字段（`name/brief/site/site_data/archived`） | `site_data` 传非对象（且非 null）→ `400 基地数据必须是对象`；传 `null` 会静默成 `{}`，这是有意为之的"显式清空" |
| `update` 的副作用 | `brief` 实质变化时**直接手写一条** `chain_entries`（`kind='brief'`，`title='任务书更新'`，body 截 500） | 绕过 `ChainService.append`，`seq` 自己算 `MAX(seq)+1`；与 `ChainService.append` 是两套并行实现 |
| `remove(id)` | 先 `get` 再 `delete`，靠外键级联清子表 | 返回 `{ok: true, deleted: <project.id>}` —— 字段名叫 `deleted`，值是 **id**，不是条数 |
| `counts(id)` | 一条 SQL 出 14 个计数：`cases/images/debates/zonings/massings/styles/assets/attachments/memos` + `debates_resolved/zonings_filled/massings_filled/styles_filled` + `chain` | "filled" 口径是 `TRIM(列) NOT IN ('', '[]')`，不是 `IS NOT NULL` |
| `stageDone(project, counts)` | 8 个布尔：`brief/cases/debate/zoning/massing/style/chain/assets` | 前端只读这 8 个键，改口径等于改全站显示；与 `packages/core/src/stages.ts` 的 `done` 描述成对维护 |
| `overview`（controller 内拼装） | `{project, counts, latest, stages}` | `latest` 四个键 **硬编码为 null**（`zoning/massing/debate/style`），P4 才接仓储；不能删键，前端按固定形状读，少键会 TypeError |
| `touch(id)` | 只刷 `updated_at` | **当前无调用方**（各阶段 service 自己写了 `touchProject`），属预留或死代码 |

`ProjectRow.site_data` 是 `string | Record`，`Project` 用 `Omit` 把它改成 `Record<string, unknown>`，`decorate` 是唯一的转换点。

## 6. 两套词表要对齐

`stageDone` 的键名与 `CHAIN_KINDS` 的键名**不是同一套**，改名时必须三处同步（repo 判定、chain 词表、前端展示）：

| 阶段 | `stages` 键 | `chain_entries.kind` | `CHAIN_KINDS` label |
| --- | --- | --- | --- |
| 任务书 | `brief` | `brief` | 任务书 |
| 案例 | `cases` | `case` | 案例 |
| 辩论 | `debate` | `debate` | 辩论 |
| 分区 | `zoning` | `zoning` | 分区 |
| 体块 | `massing` | `model` | 体块 |
| 风格 | `style` | `style` | 风格 |
| 素材 | `assets` | `asset` | 素材 |
| 思维链 | `chain` | ——（无对应 kind） | —— |
| 深化 | ——（无键） | ——（无 kind） | —— |

`CHAIN_KINDS` 只有 8 个键（上表除"深化"外的全部 + `note`）。`append` 收到未知 kind 会**落回 `note`**，不抛错——前端传脏值不该让整条记录写不进去。

## 7. 缺口与风险

1. **`overview.latest` 恒为 null**：`zoning/massing/debate/style` 四个最新产物键还是占位，概览页读不到"最近一版"。
2. **`remove.deleted` 返回 id**：语义与字段名相反，任何按"删除条数"消费它的调用方都会拿到项目 id。
3. **`seq` 双实现**：`ProjectRepository.update` 手写 `MAX(seq)+1` 插链，与 `ChainService.append` 各算各的；同一项目并发两次写会撞 `seq`（若表上无唯一约束则静默重复）。
4. **深化不落链、不落库**：出库与回校都是无状态的，`chain_entries` 里看不到"哪一版体块被深化过、回校是否通过"，只能靠外部 JSON 文件追踪。
5. **`ProjectRepository.touch()` 无人调用**：真正的 `updated_at` 刷新散落在各 service 的私有 `touchProject` 里，改刷新策略要找 N 处。
6. **`status` 只写不改**：`create` 写入 `'active'` 后没有任何接口能改，项目"状态"实际是死字段，判断进度只能看 `stageDone`。
7. **素材不挂阶段**：`assets` 只有 `project_id`，无法反查某个素材服务的是哪一版分区/体块；要做"素材→深化"追溯得另加关联。
8. **`backcheck.warnCount` 恒 0**：core `verdict` 只有 `ok | fail`，`warning` 档是占位，前端若按三档配色会有一档永远空。

## 8. 自查命令

```bash
# 五步入口一览
grep -nE "@(Get|Post|Patch|Delete)\(" packages/api/src/modules/{zoning,massing,asset,project}/*.controller.ts

# 阶段判定与计数口径
grep -n "stageDone\|_filled\|TRIM" packages/api/src/modules/project/project.repository.ts

# 思维链 kind 全集
grep -n "key:" packages/api/src/modules/project/chain.service.ts

# 深化相关（应只在 core / CLI 命中，api 层无写入）
grep -rn "deepen" packages/api/src packages/core/src/schemas | head
```
