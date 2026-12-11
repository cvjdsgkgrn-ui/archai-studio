# 模块 API 测试缺口

## 统计

| 指标 | 命令 | 结果 |
| --- | --- | --- |
| 模块数 | `ls -d packages/api/src/modules/*/ \| wc -l` | **20** |
| API 测试文件数 | `ls tests/api/*.test.ts 2>/dev/null \| wc -l` | **21** |

## 结论：还没有 API 测试的 module

只有 **2 个**：`ai`、`db`。

这两个模块本身没有 `*.controller.ts`，不存在 HTTP 入口，因此谈不上"API 测试"这一层：

- `ai`：`ai.config.ts` / `ai.module.ts` / `ai.providers.ts` / `ai.service.ts` / `ai.tokens.ts`，覆盖来自 `tests/api/ai-service.test.ts`（服务级，直接调 service，不走 HTTP）。
- `db`：`db.module.ts` / `db.tokens.ts`，覆盖来自 `tests/api/db-migration.test.ts`（迁移级，直接开库断言）。

其余 18 个模块都有至少一条测试真的发出 HTTP 请求并打到自己的 controller。

## 模块 → 覆盖它的测试文件（对账表）

| module | controller 路由 | 覆盖的 tests/api 文件 |
| --- | --- | --- |
| agent | `agent/run`、`agent/tools` | `agent-e2e`、`agent-arithmetic`、`agent-executor` |
| ai | 无 controller | `ai-service`（服务级） |
| asset | `assets/*` | `three-modules-e2e` |
| attachment | `attachments/*` | `three-modules-e2e` |
| backcheck | `backcheck` | `backcheck-controller` |
| case | `cases/*` | `case-e2e` |
| chain | `projects/:id/chain`、`chain/:id` | `style-memo-e2e`、`zoning-e2e`、`case-e2e`、`image-debate-e2e`、`three-modules-e2e`（均只 GET） |
| db | 无 controller | `db-migration`（迁移级） |
| debate | `debates/*` | `image-debate-e2e` |
| image | `images/*` | `image-dedupe`、`image-debate-e2e` |
| massing | `massings/*` | `massing-e2e` |
| memo | `memoranda/*` | `style-memo-e2e` |
| meta | `meta`、`health` | `meta-static-e2e`、`meta` |
| package | `projects/:id/package` | `package-e2e` |
| project | `projects` | `project-e2e`、`project-repository` |
| settings | `settings` | `three-modules-e2e` |
| static | `GET /`、`/assets/*`、SPA 回退 | `meta-static-e2e` |
| style | `styles/*` | `style-memo-e2e` |
| update | `update/check` | `package-e2e` |
| zoning | `zonings/*` | `zoning-e2e` |

21 个文件的对账：18 个按上表挂到具体模块，另 3 个是全局/横切测试，不属于任何单一模块——

- `api-exception-filter.test.ts`
- `error-envelope.test.ts`
- `localhost-guard-e2e.test.ts`

## 判断时的两个坑

1. **文件名 ≠ 模块名**。按 `模块名 + .test.ts` 去匹配会误判 `chain` 和 `update`：`chain.controller.ts` 的三个端点由 `style-memo-e2e` 等 5 个文件覆盖，`update/check` 藏在 `package-e2e.test.ts:92`。这两个都不算缺口。
2. **模块有 controller 才算有 API 层**。`ai`、`db` 没有 controller，它们的测试只能落到 service / migration 层；`static` 虽无 controller，但通过 `GET /`、`/assets/*`、SPA 回退在 HTTP 层被验证。

## 已知的端点级缺口（不影响上面的模块结论）

`chain` 模块只有 GET 被测，另外两个端点目前没有用例：

- `POST projects/:id/chain`（追加记录）
- `DELETE chain/:id`（删除记录）

这两条是模块内最值得补的用例：写入路径只被 service 级测试（`agent-executor`、`agent-arithmetic`）间接覆盖，HTTP 层未验证。
