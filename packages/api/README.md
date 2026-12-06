# @archai/api

ArchAI Studio 的后端服务：NestJS 11 + Fastify 5，TypeScript ESM（`"type": "module"`，源码内相对导入带 `.js` 后缀）。业务路由统一挂在 `/api/v1` 下，只监听 `127.0.0.1`。

## 入口与装配

| 文件 | 作用 |
| --- | --- |
| `src/main.ts` | 进程入口。`bootstrap(port = Number(process.env.ARCHAI_PORT ?? 4399))`：创建 FastifyAdapter（`trustProxy: false`）→ `configureAppBeforeInit` → `app.init()` → `configureAppAfterInit` → `listen(port, '127.0.0.1')`。设 `ARCHAI_NO_AUTOSTART=1` 时只导出 `bootstrap`，不自动启动（e2e 用）。 |
| `src/configure-app.ts` | 唯一一份应用装配，`main.ts` 与 e2e 测试共用，避免「测试里的装配」和线上不是一份。导出 `API_PREFIX = 'api/v1'`。 |
| `src/app.module.ts` | 根模块，导入 19 个模块（清单见下）。 |

装配被故意拆成 `before init` / `after init` 两段，顺序写反的表现都是「接口 404 但不报错」：

- `before init`：`mountLocalhostGuard`（Host / Origin 守卫，先于任何业务路由）→ `app.setGlobalPrefix('api/v1')` → `app.useGlobalFilters(new ApiExceptionFilter(), new LegacyShapeExceptionFilter())`。前缀与过滤器必须在 `init` 前，因为路由表在 `init` 时才建立。
- `after init`：Swagger（`SwaggerModule.setup('docs', ...)`，标题 `ArchAI Studio API`，版本 `2.0.0-dev`）与静态托管（`mountStatic`）。静态要挂 Fastify 通配路由，且必须避开 Nest 自己在 `init` 时注册的 notFoundHandler。

## src 目录

```
src/
├── main.ts               # 进程入口 / bootstrap
├── app.module.ts         # 根模块
├── configure-app.ts      # 前后两段装配
├── config.ts             # 路径与运行配置
├── common/               # 过滤器、错误信封、守卫、工具
├── db/                   # SQLite 打开与迁移
└── modules/              # 20 个模块目录（19 个 Nest 模块 + static 助手）
```

## 模块清单

`packages/api/src/modules` 共 20 个目录；其中 19 个是 Nest 模块并已导入 `AppModule`，`static` 不是模块。下表路由均省略全局前缀 `/api/v1`。

| 目录 | 模块类 | 主要路由 / 导出 | 职责 |
| --- | --- | --- | --- |
| `db` | `DbModule` | 无 controller；导出 `CONFIG`、`PATHS`、`DB_OPEN_RESULT`、`DB_HANDLE` | `@Global()` 基础设施：进程内一份 SQLite 连接，打开时跑迁移，供其余模块注入。 |
| `meta` | `MetaModule` | `GET health`、`GET meta` | 健康检查与运行元信息。 |
| `project` | `ProjectModule` | `GET/POST projects`、`GET/PATCH/DELETE projects/:id`、`GET projects/:id/overview` | 项目 CRUD 与概览。 |
| `zoning` | `ZoningModule` | `GET/POST projects/:id/zonings`、`GET/PATCH/DELETE zonings/:id`、`POST zonings/:id/duplicate`、`GET zonings/:id/svg` | 用地 / 分区数据与其 SVG 输出。 |
| `chain` | `ChainModule` | `GET/POST projects/:id/chain`、`DELETE chain/:id` | 项目链条记录。 |
| `massing` | `MassingModule` | `GET/POST projects/:id/massings`、`GET/PATCH/DELETE massings/:id`、`GET massings/:id/{obj,axo,section,rules,dxf,ifc,export-summary,facade,facade.obj}` | 体量模型 CRUD 与各种导出（OBJ / 轴测 / 剖面 / 规则 / DXF / IFC / 立面）。 |
| `settings` | `SettingsModule` | `GET settings`、`PUT settings` | 应用设置读写。 |
| `asset` | `AssetModule` | `GET/POST projects/:id/assets`、`PATCH/DELETE assets/:id` | 项目资产。 |
| `attachment` | `AttachmentModule` | `GET/POST projects/:id/attachments`、`GET attachments/:id/file`、`GET attachments/:id/text`、`DELETE attachments/:id` | 附件上传、下载与文本抽取（`pdftext.ts`）。 |
| `style` | `StyleModule` | `GET/POST projects/:id/styles`、`DELETE styles/:id` | 项目风格条目。 |
| `memo` | `MemoModule` | `GET/POST projects/:id/memoranda`、`POST projects/:id/memoranda/ask`、`PATCH/DELETE memoranda/:id` | 设计备忘录与问答。 |
| `case` | `CaseModule` | `GET/POST projects/:id/cases`、`POST projects/:id/cases/fetch`、`GET/PATCH/DELETE cases/:id`、`POST cases/:id/classify` | 案例库 CRUD、抓取与分类。 |
| `image` | `ImageModule` | `GET cases/:id/images`、`GET cases/:id/storyboard`、`PATCH/DELETE images/:id`、`POST images/:id/cache`、`GET images/:id/file` | 案例图像、故事板、缓存与文件读取。 |
| `debate` | `DebateModule` | `GET/POST projects/:id/debates`、`GET/DELETE debates/:id` | 方案辩论记录（`debate-dims.ts` 提供维度）。 |
| `ai` | `AiModule` | 无 controller；`imports: [SettingsModule]`，提供并导出 `aiServiceProvider` | AI 服务装配，只供其他模块注入，不暴露路由。 |
| `agent` | `AgentModule` | `GET agent/tools`、`POST agent/run` | Agent 工具清单与执行入口（`agent.runner.ts`、`agent-tool.executor.ts`）。 |
| `package` | `PackageModule` | `GET backup`、`GET projects/:id/package` | 备份与项目打包产物。 |
| `update` | `UpdateModule` | `GET update/check` | 版本更新检查。 |
| `backcheck` | `BackcheckModule` | `POST backcheck` | 回检（`backcheck.types.ts` 定义入参/结果类型）。 |
| `static` | —（非 Nest 模块） | `GET/HEAD /*`（`init` 后挂） | `mountStatic` 托管前端产物：优先 `packages/web/dist`，缺 `index.html` 时回落 `client/`；`/api`、`/docs` 永不回退 HTML，带扩展名但文件不存在时返回真 404。 |

各模块内部结构一致：`*.module.ts` 声明依赖，`*.controller.ts` 放路由，`*.service.ts` 放业务，`*.providers.ts` / `*.tokens.ts` 做依赖注入装配，`*.ports.ts` 定义可替换的外部端口（如 `case`、`image`、`debate`）。

## 全局过滤器

`configureAppBeforeInit` 一次性注册两个 `@Catch()` 全捕获过滤器：

```ts
app.useGlobalFilters(new ApiExceptionFilter(), new LegacyShapeExceptionFilter());
```

Nest 对全局过滤器**倒序**匹配（后注册的先执行），所以实际优先级是 `LegacyShapeExceptionFilter` > `ApiExceptionFilter`：

| 过滤器 | 文件 | 职责 | 现状 |
| --- | --- | --- | --- |
| `LegacyShapeExceptionFilter` | `src/common/legacy-exception.filter.ts` | 任意异常 → legacy 形状 `{ error, code, details? }`；识别 `HttpError.statusCode`、任意 `err.status`（400–599，如 AiError 的 401/402/429）、Nest 内置异常 `getStatus()`；500 打印 `[error]` 日志。 | 注册在后，优先级最高且全捕获，**当前所有异常都由它处理**，保住前端契约。 |
| `ApiExceptionFilter` | `src/common/api-exception.filter.ts` | `ApiError` → 目标信封；`HttpException` → `{ error: { code: 'http_<status>', message } }`；其他 → `{ error: { code: 'internal', message: 'Internal error' } }`，原始 message 与堆栈只进日志。 | 已注册但被前者全捕获，处于待命状态，是后续迁移的入口；迁移前不会抢走 `HttpError` / 未知异常的处理。 |

## 错误信封用法

### 线上实际响应：legacy 形状

```json
{ "error": "图纸不存在", "code": "not_found", "details": { "id": 42 } }
```

- `error`：字符串。前端所有提示读的都是它，换成 Nest 默认的 `{ statusCode, message }` 会让 toast 变成 `undefined` 且不报错。
- `code`：字符串，程序分支依据。
- `details`：仅当异常带 `details` 时出现。

状态码与文案的判定顺序：

1. `HttpError` → 用其 `statusCode`；
2. 否则任意异常的 `status` 在 400–599 → 用该值；
3. 否则 Nest 异常的 `getStatus()`；
4. 都没有 → 500。

`message`：已知错误透传原 message；未知且 5xx 固定为 `服务器内部错误`。`code`：异常自带 `code`，否则 500 为 `internal`、其余为 `error`。

### 目标信封：`{ error: { code, message, field?, detail? } }`

```json
{ "error": { "code": "not_found", "message": "图纸不存在", "field": "zoningId", "detail": { "id": 42 } } }
```

定义在 `src/common/error-envelope.ts`：

- `ERROR_CODES` 目前 4 个：`invalid_input`(400)、`not_found`(404)、`conflict`(409)、`internal`(500)。
- `new ApiError(code, message, { status?, field?, detail? })`：`status` 显式传入优先，否则查 `DEFAULT_STATUS`，code 未登记时回退 400（避免把调用方错误误报成服务端故障）。
- `toEnvelope(err)`：只有 `ApiError` 的 `code` / `message` / `field` / `detail` 会外泄；其他异常一律折成 `{ code: 'internal', message: 'Internal error' }`，堆栈只进日志。

注意两个形状的字段名不同：legacy 是 `details`（复数、顶层），目标信封是 `detail`（单数、在 `error` 内）。

### 写法约定

1. 当前业务代码抛 `HttpError`（快捷函数 `badRequest` / `notFound` 在 `src/common/http-error.ts`）；需要附带结构化信息时挂在 `details` 上，legacy 过滤器只转发这个字段。
2. 新代码可以抛 `ApiError`，但在现行过滤器顺序下会被 legacy 过滤器拍平成 `{ error, code }`，`field` / `detail` 会丢失——迁移完成前不要依赖这两个字段。
3. 调用方只按 `code` 分支，不解析 `message` 文案。
4. 不主动抛 `internal`（它只用于兜底）；不要把原始异常 message、堆栈、SQL 或内部路径放进 `detail(s)`。
5. 新增 code 必须同步 `DEFAULT_STATUS` 与 `docs/api-error-codes.md`。

完整的错误码对照、前端处理方式与迁移影响见 [`docs/api-error-codes.md`](../../docs/api-error-codes.md)。

## 常用命令

```bash
npm run dev     # tsx watch src/main.ts（开发热重载）
npm run build   # tsc -b，产物到 dist/
npm run start   # node dist/main.js
```
